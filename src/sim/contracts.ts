import { APPRAISAL, AUTO_MANAGER, CONTRACTS, DEVELOPMENT, DRAFT_FLOW, PLAYER_DEFAULTS, POOL_CAP, RENEWAL, ROSTER_COMPOSITION, ROSTER_LIMIT, SALARY } from '../data/balance';
import { appraise, type ClubAppraisal } from './appraisal';
import { limitPoolPlayers } from './career';
import { summarizeRoster, teamBudget, validateSummaryChange, validateTransaction, type RosterSummary, type Violation } from './constraints';
import { calcOverall, calcPotentialOverall, marketSalary } from './player';
import { cloneRng, createRng, nextFloat, nextInt, shuffle, type RngState } from './rng';
import type { Retirement } from './offseason';
import type { BattingLine, DeadMoney, GameState, PitchingLine, PoolEntry, Player, SeasonResult, Team } from './types';

/** 成績の参照元（SeasonResult または GameState.lastSeasonStats） */
export type StatsLike = Pick<SeasonResult, 'batting' | 'pitching'> & Partial<Pick<SeasonResult, 'farmBatting' | 'farmPitching'>> & { mvp?: readonly string[] };

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const roundSal = (v: number): number => Math.round(v / SALARY.roundTo) * SALARY.roundTo;

/** 一軍・二軍の成績の参照元の型（二軍は省略可） */
type StatsSource = Pick<SeasonResult, 'batting' | 'pitching'> & Partial<Pick<SeasonResult, 'farmBatting' | 'farmPitching'>>;

function lineScore(p: Player, src: { b?: BattingLine; p?: PitchingLine }): number {
  const c = CONTRACTS.perf;
  if (p.kind === 'batter') {
    const b = src.b;
    if (!b || b.ab === 0) return 0;
    return (b.avg - c.batterAvgBase) * c.batterAvg + b.hr * c.batterHr + b.sb * c.batterSb;
  }
  const l = src.p;
  if (!l) return 0;
  return (c.pitcherEraBase - l.era) * c.pitcherEra + l.wins * c.pitcherWin + l.saves * c.pitcherSave + l.holds * c.pitcherHold;
}

/**
 * 成績に基づく評価補正（成績がなければ 0）。一軍成績 + 二軍成績 × CONTRACTS.perf.farmWeight（一軍より低い重み）を
 * ±clamp に収める。二軍成績がある選手（育成・一軍出場が少ない選手）も評価に反映される。
 */
export function performanceScore(p: Player, season: StatsSource | undefined): number {
  const c = CONTRACTS.perf;
  if (!season) return 0;
  const first = lineScore(p, { b: season.batting[p.id], p: season.pitching[p.id] });
  const farm = lineScore(p, { b: season.farmBatting?.[p.id], p: season.farmPitching?.[p.id] });
  return clamp(first + farm * c.farmWeight, -c.clamp, c.clamp);
}

/**
 * 新人の保護（自動の契約判断のみ。AI球団・autoPlayerTeam の processTeamContracts が対象。
 * プレイヤーの手動操作 releasePlayer / renewPlayer / convertToDevelopment には適用しない）：
 * ドラフト入団（draftYear）後 DRAFT_FLOW.rookieProtectionOffseasons 回のオフは戦力外にしない。
 * year は現在の state.year（オフ中は advanceYear 後の年度）。残りのオフ数（今のオフを含む）を返す。0 なら保護なし。
 * 入団した年度のうちは満期の3回が残っている（3）。
 */
export function rookieProtectionLeft(p: Player, year: number): number {
  if (p.draftYear === undefined) return 0;
  const n = DRAFT_FLOW.rookieProtectionOffseasons;
  if (year <= p.draftYear) return n;
  return Math.max(0, p.draftYear + n - year + 1);
}

export function isRookieProtected(p: Player, year: number): boolean {
  return rookieProtectionLeft(p, year) > 0;
}

/** 年俸だけが変わる差し替えの後の集計値（構成人数は変わらない） */
function withSalaryChange(sum: RosterSummary, from: Player, to: Player): RosterSummary {
  return { ...sum, payroll: sum.payroll - from.contract.salary + to.contract.salary };
}

/** 保護中の契約満了選手を自動更改（現年俸ベース。予算に収まらなければ現年俸のまま） */
export function autoRenewProtected(team: Team, year: number, pred: (p: Player, year: number) => boolean = isRookieProtected): { team: Team; renewed: string[] } {
  const renewed: string[] = [];
  const budget = teamBudget(team);
  let summary = summarizeRoster(team.players);
  const next = new Map<string, Player>();
  for (const p of team.players) {
    if (p.contract.yearsLeft !== 0 || !pred(p, year)) continue;
    const rate = (salary: number): Player => ({ ...p, contract: { salary, yearsLeft: DRAFT_FLOW.protectedRenewYears } });
    const raised = rate(roundSal(p.contract.salary * DRAFT_FLOW.protectedRenewFactor));
    const after = withSalaryChange(summary, p, raised);
    const chosen = validateSummaryChange(summary, after, budget).length === 0 ? raised : rate(p.contract.salary);
    summary = chosen === raised ? after : withSalaryChange(summary, p, chosen);
    next.set(p.id, chosen);
    renewed.push(p.id);
  }
  if (next.size === 0) return { team, renewed };
  return { team: { ...team, players: team.players.map((x) => next.get(x.id) ?? x) }, renewed };
}

/** 継続評価値：総合力 + 成績 + 若手の伸びしろ − 高齢のペナルティ */
export function keepScore(p: Player, season?: StatsLike): number {
  const overall = calcOverall(p);
  const youth = p.age <= CONTRACTS.youthAge ? Math.max(0, calcPotentialOverall(p) - overall) * CONTRACTS.youthPotentialWeight : 0;
  const old = Math.max(0, p.age - CONTRACTS.agePenaltyStart) * CONTRACTS.agePenaltyPerYear;
  return overall + performanceScore(p, season) + youth - old;
}

/** 契約更改を行うか（AI判断） */
export function shouldRenew(p: Player, season?: StatsLike): boolean {
  if (p.squad === 'development') {
    return p.age <= CONTRACTS.developmentKeepMaxAge && calcPotentialOverall(p) >= CONTRACTS.developmentKeepPotential;
  }
  return keepScore(p, season) >= CONTRACTS.keepThreshold;
}

/**
 * おまかせ用の更改判断（見える情報だけ：総合力・成績・年齢。潜在値は見ない）。
 * 支配下は総合力＋成績評価−高齢ペナルティが基準以上、育成は若い（23歳以下）か総合力が一定以上なら残す。
 */
export function shouldRenewVisible(p: Player, season?: StatsLike): boolean {
  const overall = calcOverall(p);
  if (p.squad === 'development') return p.age <= 23 || overall >= 45;
  const old = Math.max(0, p.age - CONTRACTS.agePenaltyStart) * CONTRACTS.agePenaltyPerYear;
  const youth = p.age <= CONTRACTS.youthAge ? 3 : 0;
  return overall + performanceScore(p, season) + youth - old >= CONTRACTS.keepThreshold - 4;
}

function renewYears(rng: RngState, p: Player): number {
  if (p.squad === 'development') return nextInt(rng, CONTRACTS.developmentRenewYears.min, CONTRACTS.developmentRenewYears.max);
  const band = CONTRACTS.renewYears.find((b) => p.age <= b.maxAge)!;
  return nextInt(rng, band.min, band.max);
}

/** AI 球団の更改年俸：プレイヤーと同じ球団査定（成績連動。appraisal.ts） */
export function desiredSalary(_rng: RngState, p: Player, season?: StatsLike): number {
  return appraise(p, season).salary;
}

export interface TeamContractResult {
  team: Team;
  renewed: string[];
  released: PoolEntry[];
}

/**
 * 1球団の契約満了選手（yearsLeft === 0）を AI と同じ判断で処理する。
 * 更改：希望年俸で constraints 検証→通らなければ減額して再検証→それでも通らなければ戦力外。
 * 戦力外：自由契約プールへ。入力 team は変更しない。
 */
export function processTeamContracts(
  rng: RngState,
  team: Team,
  year: number,
  season?: StatsLike,
  /** true：おまかせの自球団の判断（見える情報だけ。功労者は減俸でも残す。AUTO_MANAGER.renew）。AI 球団は false */
  playerMode = false,
): TeamContractResult {
  // 新人の保護中は自動更改（戦力外にしない）。残りを通常の判断で処理する
  const auto = autoRenewProtected(team, year + 1);
  team = auto.team;
  const expired = team.players.filter((p) => p.contract.yearsLeft === 0);
  // 評価の高い選手から順に更改（予算が尽きたら下位が戦力外になる）
  const scores = new Map(expired.map((p) => [p.id, keepScore(p, season)] as const));
  const ordered = [...expired].sort((a, b) => (scores.get(b.id) as number) - (scores.get(a.id) as number) || (a.id < b.id ? -1 : 1));
  const renewed: string[] = [...auto.renewed];
  const released: PoolEntry[] = [];
  // 構成人数・年俸総額は差分で追跡し、選手配列は最後に1回だけ作る（O(n²) を避ける）
  const budget = teamBudget(team);
  let summary = summarizeRoster(team.players);
  const replaced = new Map<string, Player>();
  const removed = new Set<string>();
  for (const p of ordered) {
    let ok = false;
    const veteran = playerMode && p.squad === 'regular' && p.yearsWithTeam >= AUTO_MANAGER.renew.veteranYears && calcOverall(p) >= AUTO_MANAGER.renew.veteranMinOverall;
    if (playerMode ? shouldRenewVisible(p, season) || veteran : shouldRenew(p, season)) {
      const want = desiredSalary(rng, p, season);
      const years = renewYears(rng, p);
      for (const f of veteran ? [...CONTRACTS.fallbackSalaryFactors, ...AUTO_MANAGER.renew.fallbackFactors] : CONTRACTS.fallbackSalaryFactors) {
        let salary = Math.max(p.squad === 'development' ? DEVELOPMENT.minSalary : SALARY.min, roundSal(want * f));
        if (p.squad === 'development') salary = clamp(salary, DEVELOPMENT.minSalary, DEVELOPMENT.maxSalary);
        const next: Player = { ...p, contract: { salary, yearsLeft: years } };
        const after = withSalaryChange(summary, p, next);
        if (validateSummaryChange(summary, after, budget).length === 0) {
          summary = after;
          replaced.set(p.id, next);
          renewed.push(p.id);
          ok = true;
          break;
        }
      }
    }
    if (!ok) {
      removed.add(p.id);
      summary = {
        regularCount: summary.regularCount - (p.squad === 'regular' ? 1 : 0),
        developmentCount: summary.developmentCount - (p.squad === 'regular' ? 0 : 1),
        payroll: summary.payroll - p.contract.salary,
      };
      released.push({ player: p, fromTeamId: team.id, releasedYear: year, offseasons: 0, score: scores.get(p.id) as number });
    }
  }
  const cur: Team = { ...team, players: team.players.filter((x) => !removed.has(x.id)).map((x) => replaced.get(x.id) ?? x) };
  return { team: cur, renewed, released };
}

export interface SigningRecord {
  teamId: string;
  playerId: string;
  salary: number;
  years: number;
}

/** プール選手の要求（これ以上を提示すれば獲得できる） */
export function poolAsking(p: Player): { salary: number; years: number } {
  // 育成選手として自由契約になった選手でも、支配下で獲得するなら能力相応の相場（旧実装は育成の契約年俸をそのまま要求額にしていた：不具合）
  const salary = Math.max(SALARY.min, roundSal(marketSalary(calcOverall(p)) * CONTRACTS.poolAskingFactor));
  return { salary, years: p.age <= 27 ? 2 : 1 };
}

/** プール選手の育成契約での要求（支配下相場 × DEVELOPMENT.salaryFactor、育成年俸の範囲内） */
export function poolAskingDevelopment(p: Player): { salary: number; years: number } {
  // 育成の契約でも、能力が高い選手は育成の上限まで要求する（旧実装は現在の契約年俸＝新人年俸のまま）
  const salary = clamp(roundSal(marketSalary(calcOverall(p)) * DEVELOPMENT.salaryFactor), DEVELOPMENT.minSalary, DEVELOPMENT.maxSalary);
  return { salary, years: 1 };
}

export interface SignOffer {
  salary: number;
  years: number;
  /** 契約区分。省略時は選手の現在の区分。'development' なら育成契約で獲得する（元球団でも可。支配下は元球団だと拒否） */
  squad?: 'regular' | 'development';
}

export interface SignResult {
  ok: boolean;
  state: GameState;
  reason?: 'not_found' | 'not_in_pool' | 'offer_too_low' | 'constraint' | 'former_team';
  violations?: Violation[];
  /**
   * 年俸交渉の結果。'agreed'＝合意（ok）、'rejected'＝選手が断った（reason は 'offer_too_low'。同じオフ内で再提示できる）。
   * 枠・予算の違反や対象外（not_found など）のときは省略。
   */
  outcome?: 'agreed' | 'rejected';
  /** 断られたとき、あとどのくらいか（'close'＝もう少し・'far'＝かなり足りない。ぼかした目安） */
  gap?: 'close' | 'far';
}

/**
 * 自由契約選手が、目安額に対する提示額の比 ratio（提示額 / 目安額）で合意する確率。
 * 1以上は1、fullRatio〜1未満は acceptHigh、minRatio〜fullRatio未満は acceptHigh→acceptLow の線形、minRatio未満は0。
 */
export function poolAcceptProbability(ratio: number): number {
  const c = CONTRACTS.poolNegotiation;
  if (ratio >= 1) return 1;
  if (ratio >= c.fullRatio) return c.acceptHigh;
  if (ratio < c.minRatio) return 0;
  const t = (ratio - c.minRatio) / (c.fullRatio - c.minRatio);
  return c.acceptLow + (c.acceptHigh - c.acceptLow) * t;
}

/**
 * 選手ごとの固定の乱数（0〜1。選手ID＋年のシードで決まる）。合意は「この値 < 合意確率」で判定するので、
 * 同じ提示は何度出しても同じ結果で（再抽選の抜け道なし）、提示を上げるほど通りやすい。
 */
export function poolRoll(entry: PoolEntry, year: number): number {
  return nextFloat(createRng(`poolneg|${entry.player.id}|${year}`));
}

/**
 * 自由契約プールから獲得する（プレイヤー・AI共通の入口）。
 * 要求額は目安で、提示額が目安以上なら必ず合意、下回る場合は比に応じた確率（poolAcceptProbability。選手ごとの固定乱数 poolRoll で判定）で合意（outcome 'rejected'）。枠・予算は constraints.validateTransaction で検証。
 * 自球団が自由契約にした選手（fromTeamId が自球団）は、プールにいる間は支配下では獲得できない（育成契約は可。offer.squad）
 * （戦力外にして更改より安く再獲得する抜け道の防止。AI・プレイヤー共通）。
 */
export function signFromPool(state: GameState, teamId: string, playerId: string, offer: SignOffer): SignResult {
  const team = state.teams.find((t) => t.id === teamId);
  if (!team) return { ok: false, state, reason: 'not_found' };
  const entry = state.freeAgentPool.find((e) => e.player.id === playerId);
  if (!entry) return { ok: false, state, reason: 'not_in_pool' };
  const squad = offer.squad ?? entry.player.squad;
  if (entry.fromTeamId === teamId && squad === 'regular') return { ok: false, state, reason: 'former_team' };
  const ask = squad === 'development' ? poolAskingDevelopment(entry.player) : poolAsking(entry.player);
  if (offer.years < 1) return { ok: false, state, reason: 'offer_too_low' };
  if (squad === 'development' && offer.salary > DEVELOPMENT.maxSalary) return { ok: false, state, reason: 'offer_too_low' };
  // 要求額は目安：提示額 / 目安額 の比で合意確率が決まる。乱数は選手・年ごとに固定なので、同じ提示は同じ結果（再提示で引き直せない）
  const ratio = offer.salary / ask.salary;
  if (!(poolRoll(entry, state.year) < poolAcceptProbability(ratio))) {
    return { ok: false, state, reason: 'offer_too_low', outcome: 'rejected', gap: ratio >= CONTRACTS.poolNegotiation.closeRatio ? 'close' : 'far' };
  }
  const signed: Player = { ...entry.player, squad, yearsWithTeam: 0, contract: { salary: offer.salary, yearsLeft: Math.floor(offer.years) } };
  const violations = validateTransaction(team, { add: [signed] });
  if (violations.length > 0) return { ok: false, state, reason: 'constraint', violations };
  return {
    ok: true,
    outcome: 'agreed',
    state: {
      ...state,
      teams: state.teams.map((t) => (t.id === teamId ? { ...t, players: [...t.players, signed] } : t)),
      freeAgentPool: state.freeAgentPool.filter((e) => e.player.id !== playerId),
    },
  };
}

/** 支配下の、ポジション別（野手）・役割別（投手）の人数 */
function compositionCounts(team: Team): Map<string, number> {
  const m = new Map<string, number>();
  for (const x of team.players) {
    if (x.squad !== 'regular') continue;
    const k = x.kind === 'batter' ? x.position : `P:${x.pitcherRole}`;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

/** 不足しているポジション・役割か（補強ボーナス用）。comp は compositionCounts(team) */
function hasNeed(comp: Map<string, number>, p: Player): boolean {
  if (p.kind === 'batter') return (comp.get(p.position) ?? 0) < ROSTER_COMPOSITION.batters[p.position];
  return (comp.get(`P:${p.pitcherRole}`) ?? 0) < ROSTER_COMPOSITION.pitchers[p.pitcherRole];
}

/** AI球団がプールから獲得する（空き枠・予算の範囲内。プレイヤー球団は対象外） */
export function runAiPoolSigning(state: GameState, rng: RngState): { state: GameState; signings: SigningRecord[] } {
  let cur = state;
  const signings: SigningRecord[] = [];
  const order = shuffle(rng, state.teams.filter((t) => t.id !== state.playerTeamId).map((t) => t.id));
  for (const teamId of order) {
    for (let n = 0; n < CONTRACTS.aiPoolSignMax; n++) {
      const team = cur.teams.find((t) => t.id === teamId)!;
      const regularCount = team.players.filter((p) => p.squad === 'regular').length;
      const devCount = team.players.length - regularCount;
      const comp = compositionCounts(team);
      const candidates = cur.freeAgentPool
        .filter((e) => (e.player.squad === 'regular' ? regularCount < ROSTER_LIMIT : devCount < ROSTER_COMPOSITION.developmentMin))
        .map((e) => ({ e, v: e.score + (hasNeed(comp, e.player) ? CONTRACTS.poolNeedBonus : 0) }))
        .filter((x) => x.e.player.squad === 'development' || x.v >= CONTRACTS.poolSignMinScore)
        .sort((a, b) => b.v - a.v || (a.e.player.id < b.e.player.id ? -1 : 1));
      let done = false;
      for (const c of candidates) {
        const ask = c.e.player.squad === 'development' ? poolAskingDevelopment(c.e.player) : poolAsking(c.e.player);
        const r = signFromPool(cur, teamId, c.e.player.id, ask);
        if (r.ok) {
          cur = r.state;
          signings.push({ teamId, playerId: c.e.player.id, salary: ask.salary, years: ask.years });
          done = true;
          break;
        }
      }
      if (!done) break;
    }
  }
  return { state: cur, signings };
}

/**
 * 自由契約プールのランク上限を守る（開始時・どの年も）。S・A・B の人数は POOL_CAP（開始時／2年目以降。年ごとに範囲から抽選）まで。
 * 超える分は総合力の高い順に残し、あふれた選手は AI 球団が拾う（枠・予算に空きがあれば）。拾い手がいなければ引退扱いでプールから消える。
 * 返り値の retired は引退扱いになった選手。
 */
export function capPoolRanks(state: GameState): { state: GameState; retired: Retirement[]; pickedUp: string[] } {
  const rng = cloneRng(state.rng);
  const cap = state.lastSeasonStats.year === 0 ? POOL_CAP.start : POOL_CAP.later;
  // 開始時は生成時に人数が決まっている（S は確率）ので上限（範囲の最大）で切るだけ。2年目以降は範囲から抽選
  const start = state.lastSeasonStats.year === 0;
  const draw = (r: readonly [number, number]): number => (start ? r[1] : nextInt(rng, r[0], r[1]));
  const capS = draw(cap.s);
  const capA = draw(cap.a);
  const capB = draw(cap.b);
  const sorted = [...state.freeAgentPool].sort((a, b) => calcOverall(b.player) - calcOverall(a.player) || (a.player.id < b.player.id ? -1 : 1));
  let sCnt = 0;
  let a = 0;
  let b = 0;
  const excess: PoolEntry[] = [];
  for (const e of sorted) {
    const o = calcOverall(e.player);
    if (o >= 85) {
      if (++sCnt > capS) excess.push(e);
    } else if (o >= 75) {
      if (++a > capA) excess.push(e);
    } else if (o >= 65) {
      if (++b > capB) excess.push(e);
    }
  }
  if (excess.length === 0) return { state, retired: [], pickedUp: [] };
  let cur = state;
  const retired: Retirement[] = [];
  const pickedUp: string[] = [];
  const aiIds = state.teams.filter((t) => t.id !== state.playerTeamId).map((t) => t.id);
  for (const e of excess) {
    let done = false;
    for (const teamId of shuffle(rng, aiIds)) {
      if (teamId === e.fromTeamId) continue;
      const ask = poolAsking(e.player);
      const r = signFromPool(cur, teamId, e.player.id, ask);
      if (r.ok) {
        cur = r.state;
        pickedUp.push(e.player.id);
        done = true;
        break;
      }
    }
    if (!done) {
      cur = { ...cur, freeAgentPool: cur.freeAgentPool.filter((x) => x.player.id !== e.player.id) };
      retired.push({ player: e.player, teamId: e.fromTeamId, year: state.year - 1 });
    }
  }
  return { state: { ...cur, rng: { s: rng.s } }, retired, pickedUp };
}

/** プールの経過処理：1オフ経過。上限を超えた選手は引退扱いで消える */
export function agePool(state: GameState): { state: GameState; retired: Retirement[] } {
  const kept: PoolEntry[] = [];
  const retired: Retirement[] = [];
  for (const e of state.freeAgentPool) {
    const n = e.offseasons + 1;
    if (n > CONTRACTS.poolMaxOffseasons) retired.push({ player: e.player, teamId: e.fromTeamId, year: state.year - 1 });
    else kept.push({ ...e, offseasons: n });
  }
  return { state: { ...state, freeAgentPool: kept }, retired };
}

export interface ContractPhaseResult {
  state: GameState;
  renewed: string[];
  released: PoolEntry[];
  signings: SigningRecord[];
  /** プールで売れ残って引退扱いになった選手 */
  poolRetired: Retirement[];
}

/**
 * オフの契約フェーズ（advanceYear の後に呼ぶ。state.year は翌年度、season は終えたシーズンの結果）：
 *   1. AI球団の契約満了選手を更改／戦力外（プレイヤー球団は autoPlayerTeam が true のときだけ同じ判断を適用）
 *   2. AI球団がプールから獲得（今年の戦力外 + 持ち越し）
 *   3. プールの経過処理（売れ残りは引退扱い）
 * 入力 state は変更しない。
 */
export function runContractPhase(
  state: GameState,
  season: SeasonResult | undefined,
  opts: { autoPlayerTeam?: boolean } = {},
): ContractPhaseResult {
  const rng = cloneRng(state.rng);
  const seasonYear = state.year - 1;
  const renewed: string[] = [];
  const released: PoolEntry[] = [];
  const teams = state.teams.map((t) => {
    if (t.id === state.playerTeamId && !opts.autoPlayerTeam) return t; // 手動操作では新人保護は適用しない
    const r = processTeamContracts(rng, t, seasonYear, season);
    renewed.push(...r.renewed);
    released.push(...r.released);
    return r.team;
  });
  let cur: GameState = { ...state, teams, freeAgentPool: [...state.freeAgentPool, ...released] };
  const ai = runAiPoolSigning(cur, rng);
  const aged = agePool(ai.state);
  cur = { ...aged.state, rng: { s: rng.s } };
  return { state: cur, renewed, released, signings: ai.signings, poolRetired: aged.retired };
}

/**
 * プレイヤー球団の契約満了者だけを AI と同じ判断（processTeamContracts：新人保護を含む）で処理する（おまかせ用）。
 * チームの差し替え・自由契約プールへの追加・rng 更新まで完結する。season 省略時は state.lastSeasonStats の成績を使う。
 * 入力 state は変更しない。AI 球団・FA市場には触らない。
 */
export function autoRenewPlayerTeam(state: GameState, season?: StatsLike): { state: GameState; renewed: string[]; released: PoolEntry[] } {
  const rng = cloneRng(state.rng);
  const team = state.teams.find((t) => t.id === state.playerTeamId)!;
  const r = processTeamContracts(rng, team, state.year - 1, season ?? state.lastSeasonStats, true);
  return {
    state: {
      ...state,
      teams: state.teams.map((t) => (t.id === team.id ? r.team : t)),
      freeAgentPool: [...state.freeAgentPool, ...r.released],
      rng: { s: rng.s },
    },
    renewed: r.renewed,
    released: r.released,
  };
}

/* ===== プレイヤー球団向けの契約更改（企画書4-4） ===== */

export interface RenewalDemand {
  salary: number;
  years: number;
}

/**
 * 選手の更改希望（内部データ。UI には球団査定額 clubAppraisal を見せる）。球団の査定額（成績連動：appraisal.ts）と同じ。
 * 旧ロジックは「総合力の相場（べき乗曲線）＋成績補正」で、現年俸と無関係に決まっていたため、年俸が相場とずれた選手（特に予算に合わせて年俸が
 * 圧縮されているプレイヤー球団）で希望額が成績に見合わなくなっていた。現在は現年俸 × 査定帯の増減率。
 */
export function renewalDemand(p: Player, stats?: StatsLike): RenewalDemand {
  const a = appraise(p, stats);
  return { salary: a.salary, years: a.years };
}

/** 受諾ライン（査定額に対する提示額の比率）。選手は基本的に球団査定に従うので 1。査定を下回る提示は保留されやすい（renewPlayer） */
export function renewalAcceptRatio(_p: Player): number {
  return 1;
}

/** UI 用：球団の査定額（提示の目安）と査定帯 */
export function clubAppraisal(state: GameState, playerId: string): ClubAppraisal | null {
  const loc = locate(state, playerId);
  return loc ? appraise(loc.player, state.lastSeasonStats) : null;
}

export interface RenewOffer {
  salary: number;
  years: number;
}

export interface RenewResult {
  ok: boolean;
  state: GameState;
  /** signed=合意 / held=保留（提示が受諾ライン未満。モチベ低下、契約満了のまま） */
  outcome: 'signed' | 'held' | 'not_found' | 'not_expired' | 'bad_offer' | 'constraint';
  demand?: RenewalDemand;
  /** 提示額/希望額 */
  ratio?: number;
  acceptRatio?: number;
  violations?: Violation[];
}

function locate(state: GameState, playerId: string): { team: Team; player: Player } | null {
  for (const team of state.teams) {
    const player = team.players.find((p) => p.id === playerId);
    if (player) return { team, player };
  }
  return null;
}

function replaceIn(state: GameState, teamId: string, next: Player): GameState {
  return { ...state, teams: state.teams.map((t) => (t.id === teamId ? { ...t, players: t.players.map((p) => (p.id === next.id ? next : p)) } : t)) };
}

/** 契約満了の選手（既定はプレイヤー球団）。契約更改画面の対象一覧 */
export function unresolvedContracts(state: GameState, teamId: string = state.playerTeamId): Player[] {
  return state.teams.find((t) => t.id === teamId)?.players.filter((p) => p.contract.yearsLeft === 0) ?? [];
}

/**
 * 年俸・年数を指定して契約更改する（契約満了の選手のみ）。決定的（再提示で乱数を引き直せない）。
 * 受諾ライン未満は「保留」：モチベーションが下がり、契約満了のまま残る（FA宣言確率が上がる）。
 * 枠・予算は constraints で検証（超過する提示は 'constraint' で何も変わらない）。
 */
export function renewPlayer(state: GameState, playerId: string, offer: RenewOffer): RenewResult {
  const loc = locate(state, playerId);
  if (!loc) return { ok: false, state, outcome: 'not_found' };
  const { team, player } = loc;
  if (player.contract.yearsLeft !== 0) return { ok: false, state, outcome: 'not_expired' };
  const years = Math.floor(offer.years);
  if (years < 1 || years > RENEWAL.maxYears || offer.salary < SALARY.min) return { ok: false, state, outcome: 'bad_offer' };
  const ap = appraise(player, state.lastSeasonStats);
  const demand: RenewalDemand = { salary: ap.salary, years: ap.years };
  const ratio = offer.salary / ap.salary;
  const acceptRatio = renewalAcceptRatio(player);
  const dev = player.squad === 'development';
  if (dev && (offer.salary < DEVELOPMENT.minSalary || offer.salary > DEVELOPMENT.maxSalary)) return { ok: false, state, outcome: 'bad_offer', demand };
  const signed: Player = { ...player, contract: { salary: offer.salary, yearsLeft: years } };
  const violations = validateTransaction(team, { replace: [signed] });
  if (violations.length > 0) return { ok: false, state, outcome: 'constraint', demand, ratio, acceptRatio, violations };
  // 保留：査定額以上の提示は基本的に合意。査定を下回るほど保留しやすい。好成績なのに提示が査定すれすれだと、稀に不満で保留。
  // 選手ごと・年ごとに固定の乱数（再提示で引き直せない）と比べるので、提示を上げれば必ず通りやすくなる（単調）。
  const h = APPRAISAL.hold;
  let holdProb = 0;
  if (ratio < 1) holdProb = clamp((1 - ratio) * h.lowOfferSlope + (PLAYER_DEFAULTS.morale - player.morale) * h.moralePerPoint, 0, 1);
  else if ((ap.band === 'up' || ap.band === 'bigUp') && ratio < h.rareHoldRatio) holdProb = h.rareHold;
  holdProb = clamp(holdProb * h.personality[player.personality], 0, 1);
  const u = nextFloat(createRng(`${state.seed}|renew|${state.year}|${player.id}`));
  if (u < holdProb) {
    const held = { ...player, morale: Math.max(0, player.morale - RENEWAL.holdMoralePenalty) };
    return { ok: false, state: replaceIn(state, team.id, held), outcome: 'held', demand, ratio, acceptRatio };
  }
  const cut = offer.salary < player.contract.salary * 0.9;
  const next = cut ? { ...signed, morale: Math.max(0, signed.morale - RENEWAL.cutMoralePenalty) } : signed;
  return { ok: true, state: replaceIn(state, team.id, next), outcome: 'signed', demand, ratio, acceptRatio };
}

/** 戦力外通告：選手を球団から外し、自由契約プールへ（他球団が獲得できる）。契約満了でなくても可 */
export interface ReleaseResult {
  ok: boolean;
  state: GameState;
  reason?: 'not_found' | 'recent_draftee';
  /** 違約金の内訳（契約が残っている選手を切ったとき total>0。翌シーズンの使える予算から一括で引かれる） */
  penalty?: ReleasePenaltyInfo;
}

/** 残り年俸（万円）＝年俸 × 残り契約年数。契約満了（残り0年）なら0 */
export function remainingSalary(p: Player): number {
  return p.contract.salary * p.contract.yearsLeft;
}

/** 戦力外にしたときの違約金の内訳（万円）。契約満了（残り0年）なら全て0 */
export interface ReleasePenaltyInfo {
  playerId: string;
  /** 1年あたりの金額＝年俸 × CONTRACTS.releasePenaltyRatio（total の内訳表示用） */
  annual: number;
  /** 残り契約年数（total の内訳：annual × years） */
  years: number;
  /** 違約金の合計（万円）＝annual × years。切った翌シーズンの予算から一括で引かれる */
  total: number;
}

export function penaltyOf(p: Player): ReleasePenaltyInfo {
  const years = p.contract.yearsLeft;
  const annual = Math.round(p.contract.salary * CONTRACTS.releasePenaltyRatio);
  return { playerId: p.id, annual: years > 0 ? annual : 0, years, total: years > 0 ? annual * years : 0 };
}

/** UI 用：この選手を切ると違約金がいくらか（選手がいなければ null）。total が一括で翌シーズンの予算から引かれる */
export function releasePenalty(state: GameState, playerId: string): ReleasePenaltyInfo | null {
  const loc = locate(state, playerId);
  return loc ? penaltyOf(loc.player) : null;
}

export interface OffseasonPenalties {
  /** 今オフに発生した違約金の一覧（切った年度が state.year のもの） */
  items: DeadMoney[];
  /** 今オフに発生した違約金の翌シーズンの予算からの控除額の合計（万円。一括） */
  newAnnual: number;
  /** 今オフに発生した違約金の総額（newAnnual と同じ。一括なので同額） */
  newTotal: number;
  /** いま予算から引かれている違約金の合計（今年のシーズン分。使える予算＝予算 − これ。constraints.teamBudget） */
  currentAnnual: number;
}

/** UI 用：予算画面で出す違約金の内訳（既定はプレイヤー球団） */
export function offseasonPenalties(state: GameState, teamId: string = state.playerTeamId): OffseasonPenalties {
  const dm = state.teams.find((t) => t.id === teamId)?.deadMoney ?? [];
  const items = dm.filter((d) => d.releasedYear === state.year);
  return {
    items,
    newAnnual: items.reduce((s, d) => s + d.annual, 0),
    newTotal: items.reduce((s, d) => s + d.annual * d.yearsLeft, 0),
    currentAnnual: dm.reduce((s, d) => s + d.annual, 0),
  };
}

/**
 * 選手を球団から外して自由契約プールへ入れる（プレイヤー・AI 共通の入口）。
 * 契約が残っていれば違約金（残り契約年数ぶんの年俸を一括。今季分は含まない）を球団の deadMoney に積み、翌シーズンの使える予算から引く。新人保護の判定はここでは行わない（自動処理側で行う）。
 */
export function moveToPool(state: GameState, teamId: string, player: Player, releasedYear: number = state.year - 1): { state: GameState; entry: PoolEntry; penalty: ReleasePenaltyInfo } {
  const r = moveManyToPool(state, teamId, [player], releasedYear);
  return { state: r.state, entry: r.entries[0] as PoolEntry, penalty: r.penalties[0] as ReleasePenaltyInfo };
}

/** 同じ球団の複数の選手をまとめて自由契約プールへ（moveToPool と同じ処理を、球団・プールの更新を1回で行う。AI の戦力外の高速化） */
export function moveManyToPool(
  state: GameState,
  teamId: string,
  players: readonly Player[],
  releasedYear: number = state.year - 1,
): { state: GameState; entries: PoolEntry[]; penalties: ReleasePenaltyInfo[] } {
  const entries: PoolEntry[] = [];
  // プールに入るランクB以上の選手は、前年の出場なし or 極端に少ない（理由つき）にする（entries の評価値は変更前の成績で算出済み）。キャリアハイ・直近成績も合わせる
  const limited = limitPoolPlayers(state.lastSeasonStats, players, state.year);
  const penalties: ReleasePenaltyInfo[] = [];
  const dead: DeadMoney[] = [];
  for (const [i, player] of players.entries()) {
    const penalty = penaltyOf(player);
    penalties.push(penalty);
    entries.push({
      player: { ...(limited.players[i] as Player), contract: { ...player.contract, yearsLeft: 0 } },
      fromTeamId: teamId,
      releasedYear,
      offseasons: 0,
      score: keepScore(player, state.lastSeasonStats),
    });
    if (penalty.years > 0) dead.push({ playerId: player.id, name: player.name, annual: penalty.total, yearsLeft: 1, releasedYear: state.year });
  }
  const gone = new Set(players.map((p) => p.id));
  return {
    penalties,
    entries,
    state: {
      ...state,
      teams: state.teams.map((t) => (t.id === teamId ? { ...t, deadMoney: [...(t.deadMoney ?? []), ...dead], players: t.players.filter((p) => !gone.has(p.id)) } : t)),
      freeAgentPool: [...state.freeAgentPool, ...entries],
      lastSeasonStats: limited.stats,
    },
  };
}

/** 戦力外の段階か */
const isReleaseStage = (state: GameState): boolean => state.phase === 'release';

/**
 * 今年のドラフトで指名した選手と、前年のドラフトで指名した選手（year はオフ中の state.year）。
 * この選手は戦力外・育成再契約の対象外（プレイヤー・AI 共通）。新人保護（isRookieProtected：入団後3回のオフ、AI・おまかせの自動処理だけ）とは別で、
 * こちらは手動操作にも効く「切れない」規則。1年契約の新人は契約満了でも自動更改される（finishFaPhase）。
 */
export function isRecentDraftee(p: Player, year: number): boolean {
  return p.draftYear !== undefined && year - p.draftYear <= 1;
}

export interface ReleasableEntry {
  player: Player;
  /** 切ったときの違約金の内訳（契約満了なら0） */
  penalty: ReleasePenaltyInfo;
  /** 育成再契約（releaseToDevelopment）ができるか（支配下の選手のみ） */
  canToDevelopment: boolean;
}

/** UI 用：戦力外の候補一覧（今年・前年のドラフトで指名した選手は含まない）。既定はプレイヤー球団 */
export function releasableRoster(state: GameState, teamId: string = state.playerTeamId): ReleasableEntry[] {
  const team = state.teams.find((t) => t.id === teamId);
  if (!team) return [];
  return team.players
    .filter((p) => !isRecentDraftee(p, state.year))
    .map((p) => ({ player: p, penalty: penaltyOf(p), canToDevelopment: p.squad === 'regular' }));
}

/**
 * 戦力外にする（契約の残りに関わらず可。人数上限なし）。自由契約プールへ入り、契約が残っていれば違約金（releasePenalty）。
 * 今年・前年のドラフトで指名した選手は切れない（reason='recent_draftee'）。
 */
export function releasePlayer(state: GameState, playerId: string): ReleaseResult {
  const loc = locate(state, playerId);
  if (!loc) return { ok: false, state, reason: 'not_found' };
  if (isRecentDraftee(loc.player, state.year)) return { ok: false, state, reason: 'recent_draftee' };
  const r = moveToPool(state, loc.team.id, loc.player);
  return { ok: true, state: r.state, penalty: r.penalty };
}

export interface ReleaseToDevelopmentResult {
  ok: boolean;
  state: GameState;
  reason?: 'not_found' | 'not_regular' | 'wrong_phase' | 'recent_draftee' | 'bad_offer' | 'constraint';
  violations?: Violation[];
}

/**
 * 育成再契約（NPB の「自由契約 → 育成で再契約」）：戦力外の段階（release）で、支配下の選手を戦力外にして
 * 同じ球団と育成選手として再契約する。契約の残りの有無を問わない。
 *   ・支配下枠が空き、育成枠を使う（育成上限・予算は constraints で検証）。
 *   ・年俸の既定は poolAskingDevelopment（育成の範囲内）、契約年数の既定は CONTRACTS.devReSignYears（仮置き）。
 *   ・違約金なし（同一球団での契約切替で、残り年俸との差額も発生しない）。自由契約プールは経由しない（他球団に取られない）。
 *   ・モチベーション低下は軽め（CONTRACTS.devReSignMoralePenalty）。今年・前年のドラフトで指名した選手は対象外。
 * 契約更改段階の convertToDevelopment は「契約満了者の育成切替」で、役割が異なる。
 */
export function releaseToDevelopment(state: GameState, playerId: string, offer?: { salary?: number; years?: number }): ReleaseToDevelopmentResult {
  const loc = locate(state, playerId);
  if (!loc) return { ok: false, state, reason: 'not_found' };
  const { team, player } = loc;
  if (!isReleaseStage(state)) return { ok: false, state, reason: 'wrong_phase' };
  if (player.squad !== 'regular') return { ok: false, state, reason: 'not_regular' };
  if (isRecentDraftee(player, state.year)) return { ok: false, state, reason: 'recent_draftee' };
  const ask = poolAskingDevelopment(player);
  const salary = offer?.salary ?? ask.salary;
  const years = Math.floor(offer?.years ?? CONTRACTS.devReSignYears);
  if (years < 1 || salary < DEVELOPMENT.minSalary || salary > DEVELOPMENT.maxSalary) return { ok: false, state, reason: 'bad_offer' };
  const next: Player = {
    ...player,
    squad: 'development',
    morale: Math.max(0, player.morale - CONTRACTS.devReSignMoralePenalty),
    contract: { salary, yearsLeft: years },
  };
  const violations = validateTransaction(team, { replace: [next] });
  if (violations.length > 0) return { ok: false, state, reason: 'constraint', violations };
  return { ok: true, state: replaceIn(state, team.id, next) };
}

export interface PromoteResult {
  ok: boolean;
  state: GameState;
  reason?: 'not_found' | 'not_development' | 'wrong_phase' | 'bad_offer' | 'constraint';
  violations?: Violation[];
}

/** 育成 → 支配下登録の目安の契約（年俸は相場と支配下の最低年俸の大きい方。年数は更改の年齢別） */
export function promotionOffer(p: Player): { salary: number; years: number } {
  const band = CONTRACTS.renewYears.find((b) => p.age <= b.maxAge)!;
  return { salary: Math.max(SALARY.min, roundSal(marketSalary(calcOverall(p)))), years: band.min };
}

/**
 * 育成選手を支配下に登録する（契約更改の段階 phase='contracts'）。年俸は支配下の最低年俸（SALARY.min）以上、年数は1〜RENEWAL.maxYears。
 * 支配下枠70人・予算は constraints で検証（超過なら 'constraint'）。契約が満了していなくても登録できる（新しい契約に置き換える）。
 */
export function promoteToRoster(state: GameState, playerId: string, offer: RenewOffer): PromoteResult {
  const loc = locate(state, playerId);
  if (!loc) return { ok: false, state, reason: 'not_found' };
  const { team, player } = loc;
  if (state.phase !== 'contracts') return { ok: false, state, reason: 'wrong_phase' };
  if (player.squad !== 'development') return { ok: false, state, reason: 'not_development' };
  const years = Math.floor(offer.years);
  if (years < 1 || years > RENEWAL.maxYears || offer.salary < SALARY.min) return { ok: false, state, reason: 'bad_offer' };
  const next: Player = { ...player, squad: 'regular', contract: { salary: offer.salary, yearsLeft: years } };
  const violations = validateTransaction(team, { replace: [next] });
  if (violations.length > 0) return { ok: false, state, reason: 'constraint', violations };
  return { ok: true, state: replaceIn(state, team.id, next) };
}

/**
 * 育成契約へ切り替える（契約満了の支配下選手が対象）。育成の年俸範囲内で提示。
 * 支配下枠は空くが、モチベーションが下がる。育成上限・予算は constraints で検証。
 */
export function convertToDevelopment(state: GameState, playerId: string, offer: RenewOffer): RenewResult {
  const loc = locate(state, playerId);
  if (!loc) return { ok: false, state, outcome: 'not_found' };
  const { team, player } = loc;
  if (player.contract.yearsLeft !== 0 || player.squad !== 'regular') return { ok: false, state, outcome: 'not_expired' };
  const years = Math.floor(offer.years);
  if (years < 1 || years > RENEWAL.maxYears || offer.salary < DEVELOPMENT.minSalary || offer.salary > DEVELOPMENT.maxSalary) {
    return { ok: false, state, outcome: 'bad_offer' };
  }
  const next: Player = { ...player, squad: 'development', morale: Math.max(0, player.morale - RENEWAL.toDevelopmentMoralePenalty), contract: { salary: offer.salary, yearsLeft: years } };
  const violations = validateTransaction(team, { replace: [next] });
  if (violations.length > 0) return { ok: false, state, outcome: 'constraint', violations };
  return { ok: true, state: replaceIn(state, team.id, next), outcome: 'signed' };
}
