/**
 * FA（フリーエージェント。企画書4-3）。
 * 流れ（year.ts の playYear）：オフ処理 → openFaMarket（FA宣言）→ 契約更改・戦力外（宣言しなかった選手）
 *   → [プレイヤー：submitFaOffer] → resolveFaMarket（選手が移籍先を決定）→ ドラフト。
 * 宣言した選手は市場にいる間は球団に所属せず、元球団も他球団と同じ立場で提示（残留提示）する。
 * 選手は提示額・球団の強さ・性格・起用の約束・元球団への愛着から効用を計算して移籍先を選ぶ。
 * 枠・予算は constraints.ts（validateTransaction）で検証する。
 */
import { CONTRACTS, FA, ROSTER_COMPOSITION, ROSTER_LIMIT, SALARY, STARTING } from '../data/balance';
import { limitPoolPlayers } from './career';
import { teamBudget, validateTransaction, type Violation } from './constraints';
import { isRecentDraftee, isRookieProtected, keepScore, moveManyToPool, performanceScore, type StatsLike } from './contracts';
import { calcOverall, marketSalary } from './player';
import { cloneRng, createRng, chance, nextFloat, nextInt, nextNormal, shuffle, type RngState } from './rng';
import { teamStrength } from './season';
import type { FaAsk, FaEntry, FaMarket, FaOffer, FaPromise, FaSigning, GameState, Player, Team } from './types';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const roundSal = (v: number): number => Math.round(v / SALARY.roundTo) * SALARY.roundTo;

/** FA選手の要求（相場 + 成績の一部。決定的） */
export function faAsk(p: Player, stats?: StatsLike): FaAsk {
  const eff = calcOverall(p) + performanceScore(p, stats) * CONTRACTS.salaryPerfWeight;
  // 超大物（球界トップクラス）は大型契約：要求額に上乗せ（上限 SALARY.max）、要求年数は mega.years
  const m = SALARY.mega;
  const mega = calcOverall(p) >= m.minOverall;
  const premium = mega ? 1 + (m.multiplier - 1) * clamp((calcOverall(p) - m.minOverall) / (100 - m.minOverall), 0, 1) : 1;
  const salary = Math.min(SALARY.max, Math.max(SALARY.min, roundSal(marketSalary(eff) * FA.askFactor * premium)));
  const base = (FA.askYears.find((b) => p.age <= b.maxAge) ?? FA.askYears[FA.askYears.length - 1]!).years;
  // 希望年数：年齢が高いほど複数年を好む。性格で補正（向上心は短め、お金重視は長め）
  const years = mega ? m.years : clamp(base + FA.askYearsPersonality[p.personality], 1, FA.maxYears);
  return { salary, years };
}

/** FA宣言の確率（FA権取得済みで契約満了の選手向け） */
export function declarationProbability(p: Player, teamStrengthGap: number, stats?: StatsLike): number {
  const d = FA.declare;
  let prob = d.base + d.personality[p.personality];
  const market = marketSalary(calcOverall(p) + performanceScore(p, stats) * CONTRACTS.salaryPerfWeight);
  if (p.contract.salary < market * d.underpaidRatio) prob += d.underpaidBonus;
  if (teamStrengthGap < 0) prob += d.weakTeamBonus;
  prob += (50 - p.morale) * d.moralePerPoint;
  if (p.age >= d.oldAge) prob -= d.oldPenalty;
  if (p.kind === 'pitcher' && p.pitcherRole !== 'reliever') prob += d.pitcherBonus; // 先発・抑えの主力級
  return clamp(prob * d.scale, d.min, d.max);
}

function strengthMap(teams: readonly Team[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of teams) out[t.id] = teamStrength(t);
  return out;
}

const meanOf = (m: Record<string, number>): number => {
  const v = Object.values(m);
  return v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
};

/** 球団内での同ポジション・役割の順位（0=最上位）と目標人数 */
function standingInTeam(team: Team, p: Player): { rank: number; slots: number; count: number } {
  const same = team.players
    .filter((x) =>
      x.squad !== 'regular'
        ? false
        : p.kind === 'batter'
          ? x.kind === 'batter' && x.position === p.position
          : x.kind === 'pitcher' && x.pitcherRole === p.pitcherRole,
    )
    .map(calcOverall)
    .sort((a, b) => b - a);
  const o = calcOverall(p);
  const rank = same.filter((v) => v > o).length;
  const slots = p.kind === 'batter' ? ROSTER_COMPOSITION.batters[p.position] : ROSTER_COMPOSITION.pitchers[p.pitcherRole];
  return { rank, slots, count: same.length };
}

/** AI球団（および「おまかせ」のプレイヤー球団）の入札を生成する。不足ポジション・予算を考慮 */
export function generateAiOffers(state: GameState, market: FaMarket, rng: RngState, teamIds: readonly string[]): FaOffer[] {
  const offers: FaOffer[] = [];
  const entries = [...market.entries].sort((a, b) => b.score - a.score || (a.player.id < b.player.id ? -1 : 1));
  for (const teamId of shuffle(rng, teamIds)) {
    const team = state.teams.find((t) => t.id === teamId)!;
    let planned = team.players.reduce((s, p) => s + p.contract.salary, 0);
    let regular = team.players.filter((p) => p.squad === 'regular').length;
    let bids = 0;
    for (const e of entries) {
      if (bids >= FA.ai.maxBids) break;
      const retention = e.fromTeamId === teamId;
      if (e.player.squad !== 'regular') continue;
      if (!retention && e.score < FA.ai.minScore) continue;
      if (retention && e.score < CONTRACTS.keepThreshold) continue;
      if (regular >= ROSTER_LIMIT) continue;
      const st = standingInTeam(team, e.player);
      const need = st.count < st.slots;
      const improves = st.rank < st.slots;
      if (!retention && !need && !improves) continue;
      const factor = FA.ai.offerFactorMin + nextFloat(rng) * (FA.ai.offerFactorMax - FA.ai.offerFactorMin);
      const salary = Math.max(SALARY.min, roundSal(e.ask.salary * factor));
      if (planned + salary > teamBudget(team)) continue;
      const promise: FaPromise = st.rank === 0 || (need && st.rank < Math.ceil(st.slots / 2)) ? 'starter' : 'none';
      offers.push({ teamId, playerId: e.player.id, salary, years: e.ask.years, promise });
      planned += salary;
      regular++;
      bids++;
    }
  }
  return offers;
}

/** 他球団の関心（入札球団数）の目標範囲。評価値が高いほど多く、低いほど少ない */
export function interestRange(score: number): { min: number; max: number } {
  const pts = FA.ai.interest.points;
  const first = pts[0] as readonly [number, number, number];
  const last = pts[pts.length - 1] as readonly [number, number, number];
  if (score <= first[0]) return { min: first[1], max: first[2] };
  if (score >= last[0]) return { min: last[1], max: last[2] };
  for (let i = 1; i < pts.length; i++) {
    const [x1, lo1, hi1] = pts[i] as readonly [number, number, number];
    const [x0, lo0, hi0] = pts[i - 1] as readonly [number, number, number];
    if (score <= x1) {
      const t = (score - x0) / (x1 - x0);
      return { min: Math.round(lo0 + (lo1 - lo0) * t), max: Math.round(hi0 + (hi1 - hi0) * t) };
    }
  }
  return { min: last[1], max: last[2] };
}

/**
 * 大物の獲得で予算を超える AI 球団は、評価の低い選手を放出（自由契約。違約金は通常どおり）して枠・予算に収める前提で契約する。
 * 収まらなければ null（契約しない）。制約の検証は通常と同じ validateTransaction（収まった状態で必ず通す）。
 */
function makeRoomForStar(state: GameState, teamId: string, signed: Player, score: number): GameState | null {
  if (score < FA.ai.starScore) return null;
  let cur = state;
  const stats = state.lastSeasonStats;
  const cands = (state.teams.find((t) => t.id === teamId)?.players ?? [])
    .filter((p) => p.squad === 'regular' && !isRecentDraftee(p, state.year) && !isRookieProtected(p, state.year) && keepScore(p, stats) < score - FA.ai.starShedMargin)
    .sort((a, b) => keepScore(a, stats) - keepScore(b, stats) || (a.id < b.id ? -1 : 1));
  for (let i = 0; i < FA.ai.starShedMax && i < cands.length; i++) {
    cur = moveManyToPool(cur, teamId, [cands[i] as Player], state.year - 1).state;
    const team = cur.teams.find((t) => t.id === teamId)!;
    if (validateTransaction(team, { add: [signed] }).length === 0) return cur;
  }
  return null;
}

/**
 * AI の入札数を、選手の評価に応じた関心の目標（interestRange）に近づける。多すぎれば抽選で取り下げ（元球団の残留提示は残す）、
 * 少なすぎれば枠・予算に収まる球団が追加で入札する。teamIds は入札する AI 球団。入力の offers は変更しない。
 */
export function adjustAiInterest(state: GameState, market: FaMarket, offers: readonly FaOffer[], rng: RngState, teamIds: readonly string[]): FaOffer[] {
  let out = [...offers];
  const planned = new Map<string, number>();
  const regular = new Map<string, number>();
  for (const id of teamIds) {
    const t = state.teams.find((x) => x.id === id)!;
    planned.set(id, t.players.reduce((s, p) => s + p.contract.salary, 0) + out.filter((o) => o.teamId === id).reduce((s, o) => s + o.salary, 0));
    regular.set(id, t.players.filter((p) => p.squad === 'regular').length + out.filter((o) => o.teamId === id).length);
  }
  const entries = [...market.entries].sort((a, b) => b.score - a.score || (a.player.id < b.player.id ? -1 : 1));
  const targets = new Map<string, number>();
  for (const e of entries) {
    const r = interestRange(e.score);
    targets.set(e.player.id, nextInt(rng, r.min, r.max));
  }
  // 1) 多すぎる入札を先に取り下げて、球団の予算・枠を空ける
  for (const e of entries) {
    const target = targets.get(e.player.id) as number;
    const mine = out.filter((o) => o.playerId === e.player.id);
    if (mine.length <= target) continue;
    const removable = shuffle(rng, mine.filter((o) => o.teamId !== e.fromTeamId));
    const drop = removable.slice(0, mine.length - target);
    for (const o of drop) {
      planned.set(o.teamId, (planned.get(o.teamId) as number) - o.salary);
      regular.set(o.teamId, (regular.get(o.teamId) as number) - 1);
    }
    out = out.filter((o) => !drop.includes(o));
  }
  // 2) 少ない選手には、枠・予算に収まる球団が追加で入札する（評価の高い選手から）
  for (const e of entries) {
    const target = targets.get(e.player.id) as number;
    const bidding = new Set(out.filter((o) => o.playerId === e.player.id).map((o) => o.teamId));
    if (bidding.size >= target || e.player.squad !== 'regular') continue;
    for (const teamId of shuffle(rng, teamIds)) {
      if (bidding.size >= target) break;
      if (bidding.has(teamId)) continue;
      const team = state.teams.find((t) => t.id === teamId)!;
      if ((regular.get(teamId) as number) >= ROSTER_LIMIT || out.filter((o) => o.teamId === teamId).length >= FA.ai.maxBids) continue;
      const factor = FA.ai.offerFactorMin + nextFloat(rng) * (FA.ai.offerFactorMax - FA.ai.offerFactorMin);
      const salary = Math.max(SALARY.min, roundSal(e.ask.salary * factor));
      const limit = teamBudget(team) * (e.score >= FA.ai.starScore ? 1 + FA.ai.starOverBudget : 1);
      if ((planned.get(teamId) as number) + salary > limit) continue;
      const st = standingInTeam(team, e.player);
      out.push({ teamId, playerId: e.player.id, salary, years: e.ask.years, promise: st.rank === 0 ? 'starter' : 'none' });
      planned.set(teamId, (planned.get(teamId) as number) + salary);
      regular.set(teamId, (regular.get(teamId) as number) + 1);
      bidding.add(teamId);
    }
  }
  return out;
}

/**
 * FA市場を開く（FA宣言）。FA権取得済みで契約満了の選手が、性格・年齢・年俸満足度・チーム状況に応じた確率で宣言し、
 * 球団から外れて市場に入る（自球団・他球団とも。宣言しなかった選手は通常の契約更改へ）。
 * AI球団の入札もここで作成する（関心度の表示に使う）。autoPlayerTeam なら、プレイヤー球団も AI と同じ入札をする。
 */
export function openFaMarket(state: GameState, opts: { autoPlayerTeam?: boolean } = {}): GameState {
  if (state.fa) return state; // すでに開いている
  const rng = cloneRng(state.rng);
  const strength = strengthMap(state.teams);
  const mean = meanOf(strength);
  // 宣言者を決める：FA権取得済み・契約満了・総合力が FA.declare.minOverall 以上の選手が、宣言確率で宣言する。
  // リーグ全体で多すぎる場合は FA.declare.maxPerYear 人まで（抽選。残りは残留＝契約更改へ）
  const declared: { teamId: string; player: Player }[] = [];
  for (const t of state.teams) {
    const gap = (strength[t.id] as number) - mean;
    for (const p of t.players) {
      const eligible = p.faRights.acquired && p.contract.yearsLeft === 0 && p.squad === 'regular' && calcOverall(p) >= FA.declare.minOverall;
      if (eligible && chance(rng, declarationProbability(p, gap, state.lastSeasonStats))) declared.push({ teamId: t.id, player: p });
    }
  }
  // 開始時（前年成績が生成されたもの）は補強の余地を残すため上限を広げる（STARTING.faCap）
  const cap = state.lastSeasonStats.year === 0 ? STARTING.faCap : FA.declare.maxPerYear;
  // 投手と野手がほぼ同数になるように、多いほうを抽選で間引く（差は kindBalanceTol まで）。そのうえで上限を超えるときは、同じ比率を保って抽選
  const tol = FA.declare.kindBalanceTol;
  const shuffled = shuffle(rng, declared);
  const pit = shuffled.filter((d) => d.player.kind === 'pitcher');
  const bat = shuffled.filter((d) => d.player.kind === 'batter');
  let nPit = Math.min(pit.length, bat.length + tol);
  let nBat = Math.min(bat.length, pit.length + tol);
  while (nPit + nBat > cap) {
    if (nPit >= nBat) nPit--;
    else nBat--;
  }
  const picked = [...pit.slice(0, nPit), ...bat.slice(0, nBat)];
  const chosen = new Set(picked.map((d) => d.player.id));
  const entries: FaEntry[] = [];
  const teams = state.teams.map((t) => {
    const stay: Player[] = [];
    for (const p of t.players) {
      if (chosen.has(p.id)) entries.push({ player: p, fromTeamId: t.id, ask: faAsk(p, state.lastSeasonStats), score: keepScore(p, state.lastSeasonStats) });
      else stay.push(p);
    }
    return { ...t, players: stay };
  });
  const market: FaMarket = { year: state.year, entries, offers: [], strength };
  const base: GameState = { ...state, teams, fa: market, phase: 'fa' };
  // 自球団の入札は、手動なら submitFaOffer、おまかせなら autoSignPlayerTeam（finishFaPhase）で行う。ここでは AI 球団だけ
  const aiTeams = teams.filter((t) => t.id !== state.playerTeamId).map((t) => t.id);
  void opts;
  market.offers = adjustAiInterest(base, market, generateAiOffers(base, market, rng, aiTeams), rng, aiTeams);
  return { ...base, fa: { ...market }, rng: { s: rng.s } };
}

/** 選手が提示を評価する効用（ノイズなし。大きいほど魅力的）。UIの「脈あり」表示や bot の判断に使える */
export function faUtility(entry: FaEntry, offer: FaOffer, strength: Record<string, number>): number {
  const u = FA.utility;
  const w = u.weights[entry.player.personality];
  const mean = meanOf(strength);
  const salaryTerm = (Math.min(u.salaryRatioMax, offer.salary / entry.ask.salary) - 1) * u.salaryScale * w.salary;
  // 契約年数：希望年数（entry.ask.years）に満たないと不安、長すぎても少し減点
  const yd = offer.years - entry.ask.years;
  const yearsTerm = yd < 0 ? yd * u.shortYearPenalty : -yd * u.longYearPenalty;
  const teamTerm = ((strength[offer.teamId] ?? mean) - mean) * u.teamScale * w.team;
  const promiseTerm = offer.promise === 'starter' ? u.promiseBonus * w.promise : 0;
  const incumbent =
    offer.teamId === entry.fromTeamId ? (entry.player.personality === 'loyal' ? u.loyalIncumbentBonus : u.incumbentBonus) : 0;
  return salaryTerm + yearsTerm + teamTerm + promiseTerm + incumbent;
}

/**
 * 残留交渉の残留確率（0〜FA.retention.max）。自球団のFA宣言選手に、希望（ask）に対して salary・years を提示したときの確率。
 * 希望額ちょうどで 30%、1.5倍で 70%、上限 95%。希望の80%未満は 0。希望年数に満たないと減。性格 loyal（チーム愛）は +10%。純粋関数。
 */
export function retentionProbability(player: Pick<Player, 'personality'>, ask: FaAsk, offer: { salary: number; years: number }): number {
  const c = FA.retention;
  const r = offer.salary / ask.salary;
  if (r < c.minRatio) return 0;
  const slopeHigh = (c.atHigh - c.atAsk) / (c.highRatio - 1);
  let p = r < 1 ? ((r - c.minRatio) / (1 - c.minRatio)) * c.atAsk : c.atAsk + (r - 1) * slopeHigh;
  p -= Math.max(0, ask.years - offer.years) * c.shortYearPenalty;
  if (player.personality === 'loyal') p += c.loyalBonus;
  return clamp(p, 0, c.max);
}

/** 残留判定の乱数値（0〜1）。ゲームシード・年・選手で固定 */
export function retentionRoll(state: GameState, playerId: string): number {
  return nextFloat(createRng(`${state.seed}:retain:${state.fa?.year ?? state.year}:${playerId}`));
}

/** 現在の提示で残留が決まるか（UI の見込み表示は retentionProbability、確定判定はこれ）。提示が自球団のものでなければ false */
export function retentionSucceeds(state: GameState, entry: FaEntry, offer: FaOffer): boolean {
  if (offer.teamId !== state.playerTeamId || entry.fromTeamId !== state.playerTeamId) return false;
  return retentionRoll(state, entry.player.id) < retentionProbability(entry.player, entry.ask, offer);
}

/** 脈あり度の目安（真の効用値やノイズは見せない） */
export type FaInterest = 'high' | 'medium' | 'low';

const normCdf = (x: number): number => {
  // Abramowitz-Stegun 近似
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
};

/**
 * この条件（年俸・年数・起用の約束・提示球団の戦力）で来てくれそうか、の目安。
 * 現在の他球団の最良の提示との比較と、選手の判断のぶれ（noiseSd）を織り込んだ受諾確率を
 * high / medium / low の3段階にぼかして返す。市場にいない選手は low。
 * offer は state.fa の提示とは独立（提示前の試算に使える。teamId はプレイヤー球団を指定）。
 */
export function faOfferInterest(state: GameState, offer: FaOffer): FaInterest {
  const m = state.fa;
  const entry = m?.entries.find((e) => e.player.id === offer.playerId);
  if (!m || !entry) return 'low';
  const u = FA.utility;
  const mine = faUtility(entry, offer, m.strength);
  const others = m.offers.filter((o) => o.playerId === offer.playerId && o.teamId !== offer.teamId).map((o) => faUtility(entry, o, m.strength));
  const bar = Math.max(u.acceptMin, ...others);
  const p = normCdf((mine - bar) / (u.noiseSd * Math.SQRT2));
  return p >= u.hintHigh ? 'high' : p >= u.hintMedium ? 'medium' : 'low';
}

export interface FaActionResult {
  ok: boolean;
  state: GameState;
  reason?: 'no_market' | 'not_in_market' | 'bad_offer' | 'constraint';
  violations?: Violation[];
}

/** 提示を出す（同じ球団×選手の提示は置き換え）。いま枠・予算に収まらない提示は拒否 */
export function submitFaOffer(state: GameState, offer: FaOffer): FaActionResult {
  const m = state.fa;
  if (!m) return { ok: false, state, reason: 'no_market' };
  const entry = m.entries.find((e) => e.player.id === offer.playerId);
  if (!entry) return { ok: false, state, reason: 'not_in_market' };
  if (offer.years < 1 || offer.years > FA.maxYears || offer.salary < SALARY.min) return { ok: false, state, reason: 'bad_offer' };
  const team = state.teams.find((t) => t.id === offer.teamId);
  if (!team) return { ok: false, state, reason: 'bad_offer' };
  const signed = { ...entry.player, contract: { salary: offer.salary, yearsLeft: Math.floor(offer.years) } };
  const v = validateTransaction(team, { add: [signed] });
  if (v.length > 0) return { ok: false, state, reason: 'constraint', violations: v };
  const offers = [...m.offers.filter((o) => !(o.teamId === offer.teamId && o.playerId === offer.playerId)), { ...offer, years: Math.floor(offer.years) }];
  return { ok: true, state: { ...state, fa: { ...m, offers } } };
}

export function withdrawFaOffer(state: GameState, teamId: string, playerId: string): GameState {
  const m = state.fa;
  if (!m) return state;
  return { ...state, fa: { ...m, offers: m.offers.filter((o) => !(o.teamId === teamId && o.playerId === playerId)) } };
}

export interface FaMarketRow {
  player: Player;
  fromTeamId: string;
  ask: FaAsk;
  score: number;
  /** 他球団（プレイヤー球団を除く）の入札数＝関心度 */
  interest: number;
  /** プレイヤー球団の提示（あれば） */
  myOffer: FaOffer | null;
  /** プレイヤー球団の提示に対する選手の反応（ノイズなしの効用。0以上で受諾圏、他球団の提示との比較は含まない） */
  myUtility: number | null;
  /** 自球団の元選手か */
  ownPlayer: boolean;
  /** プレイヤー球団の提示がある場合の脈あり度の目安（ぼかし表示用） */
  myInterest: FaInterest | null;
}

/** UI向け：FA市場の一覧（評価の高い順） */
export function listFaMarket(state: GameState): FaMarketRow[] {
  const m = state.fa;
  if (!m) return [];
  return [...m.entries]
    .sort((a, b) => b.score - a.score || (a.player.id < b.player.id ? -1 : 1))
    .map((e) => {
      const mine = m.offers.find((o) => o.playerId === e.player.id && o.teamId === state.playerTeamId) ?? null;
      return {
        player: e.player,
        fromTeamId: e.fromTeamId,
        ask: e.ask,
        score: e.score,
        interest: m.offers.filter((o) => o.playerId === e.player.id && o.teamId !== state.playerTeamId).length,
        myOffer: mine,
        myUtility: mine ? faUtility(e, mine, m.strength) : null,
        ownPlayer: e.fromTeamId === state.playerTeamId,
        myInterest: mine ? faOfferInterest(state, mine) : null,
      };
    });
}

export interface FaResolveResult {
  state: GameState;
  signings: FaSigning[];
  /** FA宣言したがどの球団とも契約が成立せず、元球団に戻った選手（宣言残留。FA.stayYears 年・現年俸と要求額の低い方） */
  stayedAfterDeclaring: string[];
  /** 宣言残留もできず（元球団の枠・予算に収まらない例外）自由契約プールへ入った選手。通常は空 */
  unsigned: string[];
}

/**
 * 結果確定：評価の高い選手から順に、提示のうち効用（+ノイズ）が最大かつ受諾ライン以上で、
 * 枠・予算の検証を通る球団へ移籍（元球団なら残留）。合意できなければ自由契約プールへ。
 * 移籍した選手は在籍年数・FA権がリセットされる。autoPlayerTeam なら、プレイヤー球団の提示は AI と同じ判断で補う。
 */
export function resolveFaMarket(state: GameState, opts: { autoPlayerTeam?: boolean } = {}): FaResolveResult {
  const m = state.fa;
  if (!m) return { state, signings: [], stayedAfterDeclaring: [], unsigned: [] };
  const rng = cloneRng(state.rng);
  let cur: GameState = state;
  let offers = [...m.offers];
  if (opts.autoPlayerTeam) {
    const has = new Set(offers.filter((o) => o.teamId === state.playerTeamId).map((o) => o.playerId));
    const auto = generateAiOffers(state, m, rng, [state.playerTeamId]).filter((o) => !has.has(o.playerId));
    offers = [...offers, ...auto];
  }
  const signings: FaSigning[] = [];
  const unsigned: string[] = [];
  const stayed: string[] = [];
  const unsignedEntries: FaEntry[] = [];
  const pool = [...state.freeAgentPool];
  const entries = [...m.entries].sort((a, b) => b.score - a.score || (a.player.id < b.player.id ? -1 : 1));
  for (const e of entries) {
    // 残留交渉：自球団の宣言選手へのプレイヤーの提示（手動の提示のみ。AI・おまかせの自動提示は従来の効用判定）。成立すれば他球団の入札より先に契約
    const mine = m.offers.find((o) => o.playerId === e.player.id && o.teamId === state.playerTeamId);
    if (mine && retentionSucceeds(state, e, mine)) {
      const team = cur.teams.find((t) => t.id === mine.teamId)!;
      const signed: Player = { ...e.player, faRights: { serviceDays: 0, acquired: false }, contract: { salary: mine.salary, yearsLeft: mine.years } };
      if (validateTransaction(team, { add: [signed] }).length === 0) {
        cur = { ...cur, teams: cur.teams.map((t) => (t.id === team.id ? { ...t, players: [...t.players, signed] } : t)) };
        signings.push({ teamId: mine.teamId, playerId: e.player.id, salary: mine.salary, years: mine.years, promise: mine.promise, retained: true });
        continue;
      }
    }
    const ranked = offers
      .filter((o) => o.playerId === e.player.id)
      .map((o) => ({ o, u: faUtility(e, o, m.strength) + nextNormal(rng, 0, FA.utility.noiseSd) }))
      .sort((a, b) => b.u - a.u);
    let done = false;
    for (const { o, u } of ranked) {
      if (u < FA.utility.acceptMin) break;
      const team = cur.teams.find((t) => t.id === o.teamId)!;
      const retained = o.teamId === e.fromTeamId;
      const signed: Player = {
        ...e.player,
        yearsWithTeam: retained ? e.player.yearsWithTeam : 0,
        ...(retained ? {} : { departedFrom: { teamId: e.fromTeamId, year: m.year, reason: 'fa' as const } }),
        faRights: { serviceDays: 0, acquired: false },
        contract: { salary: o.salary, yearsLeft: o.years },
      };
      if (validateTransaction(team, { add: [signed] }).length > 0) {
        const room = o.teamId !== state.playerTeamId ? makeRoomForStar(cur, o.teamId, signed, e.score) : null;
        if (!room) continue;
        pool.push(...room.freeAgentPool.slice(cur.freeAgentPool.length)); // 放出された選手は自由契約プールへ
        cur = room;
      }
      cur = { ...cur, teams: cur.teams.map((t) => (t.id === team.id ? { ...t, players: [...t.players, signed] } : t)) };
      signings.push({ teamId: o.teamId, playerId: e.player.id, salary: o.salary, years: o.years, promise: o.promise, retained });
      done = true;
      break;
    }
    if (!done) unsignedEntries.push(e);
  }
  // 宣言残留：契約が成立しなかった選手は元球団に戻る（締め切り後、全移籍が確定してから枠・予算を検証）
  for (const e of unsignedEntries) {
    const team = cur.teams.find((t) => t.id === e.fromTeamId);
    const base = Math.min(e.player.contract.salary, e.ask.salary);
    const back = (salary: number): Player => ({
      ...e.player,
      faRights: { serviceDays: 0, acquired: false },
      contract: { salary, yearsLeft: FA.stayYears },
    });
    const fits = (p: Player): boolean => !!team && validateTransaction(team, { add: [p] }).length === 0;
    const signed = [back(base), back(SALARY.min)].find(fits);
    if (team && signed) {
      cur = { ...cur, teams: cur.teams.map((t) => (t.id === team.id ? { ...t, players: [...t.players, signed] } : t)) };
      stayed.push(e.player.id);
    } else {
      unsigned.push(e.player.id);
      pool.push({ player: e.player, fromTeamId: e.fromTeamId, releasedYear: m.year - 1, offseasons: 0, score: e.score });
    }
  }
  // 売れ残ってプールに入るランクB以上の選手は、前年の出場なし or 極端に少ない（理由つき）にする
  const unsignedPlayers = unsignedEntries.filter((e) => unsigned.includes(e.player.id)).map((e) => e.player);
  const limited = limitPoolPlayers(cur.lastSeasonStats, unsignedPlayers, m.year);
  const lastSeasonStats = limited.stats;
  const adjusted = new Map(limited.players.map((q) => [q.id, q]));
  const finalPool = pool.map((e) => (adjusted.has(e.player.id) && unsigned.includes(e.player.id) ? { ...e, player: adjusted.get(e.player.id) as Player } : e));
  return { state: { ...cur, fa: null, freeAgentPool: finalPool, lastSeasonStats, rng: { s: rng.s } }, signings, stayedAfterDeclaring: stayed, unsigned };
}
