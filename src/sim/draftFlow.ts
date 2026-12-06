/**
 * ドラフト会議の進行（全12球団、NPB準拠）。
 *   1位：全球団が一斉入札 → 競合は抽選 → 外れた球団は再入札（全球団確定まで繰り返し）
 *   2位以降（本指名）：ウェーバー。前年勝率の下位から（2位）、3位は逆順…と偶数巡/奇数巡で折り返し
 *   育成ドラフト：同じ候補プールの残りから、同様にウェーバー
 * 指名後の枠・予算は constraints.validateTransaction で検証し、通らない球団は選択終了。
 *
 * 段階的API：startDraft → (pendingAction がプレイヤーの入力待ちなら submitBid / submitPick / autoPlayerAction) → ... → finishDraft。
 * advanceDraft は AI の手番を、プレイヤーの入力待ちか終了まで進める。
 * 簡易化（仮決め）：リーグ間の優先は設けず、12球団を前年勝率で通しで並べる。
 */
import { AUTO_MANAGER, DEVELOPMENT, DRAFT_FLOW, SALARY, STARTING } from '../data/balance';
import { summarizeRoster, teamBudget, validateSummaryChange, type RosterSummary, type Violation } from './constraints';
import { generateDraftCandidates } from './draft';
import { calcOverall, calcPotentialOverall } from './player';
import { cloneRng, nextNormal, pick, type RngState } from './rng';
import { teamStrength } from './season';
import type { GameState, Player, SeasonResult, Team } from './types';

export type DraftPhase = 'first' | 'regular' | 'development' | 'done';
type Squad = 'regular' | 'development';

export interface PickRecord {
  /** 指名巡（1=1位, 2=2位…。育成は育成の巡） */
  round: number;
  /** 1位入札の何回目か（1位以外は 0） */
  bidRound: number;
  pickNo: number;
  teamId: string;
  playerId: string;
  squad: Squad;
  via: 'bid' | 'lottery' | 'waiver';
}

export interface LotteryRecord {
  bidRound: number;
  candidateId: string;
  bidders: string[];
  winner: string;
}

export interface DraftState {
  /** 指名結果が反映されていく。candidates の指名者は契約済みで各球団に加わる */
  game: GameState;
  candidates: Player[];
  /** 未指名の候補ID */
  remaining: string[];
  /** 前年勝率（ウェーバー順用） */
  prevPct: Record<string, number>;
  phase: DraftPhase;
  /** first: 入札の回数 / regular: 巡（2〜）/ development: 巡（1〜） */
  round: number;
  /** 1位が未確定で入札待ちの球団 */
  needFirst: string[];
  /** 現在の巡の指名順と、次の手番の位置 */
  order: string[];
  cursor: number;
  regularActive: string[];
  devActive: string[];
  regularPicks: Record<string, number>;
  devPicks: Record<string, number>;
  picks: PickRecord[];
  lotteries: LotteryRecord[];
  rng: { s: number };
}

export type DraftPending =
  | { kind: 'firstRoundBid'; teamId: string; bidRound: number }
  | { kind: 'pick'; teamId: string; phase: 'regular' | 'development'; round: number }
  | { kind: 'done' };

export interface DraftActionResult {
  ok: boolean;
  draft: DraftState;
  reason?: 'not_your_turn' | 'not_remaining' | 'constraint';
  violations?: Violation[];
}

/** 新人契約（既存の新人年俸定数を使用。契約年数は仮置き） */
export function rookieContract(p: Player, squad: Squad): Player {
  const salary = squad === 'development' ? DEVELOPMENT.rookieSalary : SALARY.rookie[p.origin as Exclude<Player['origin'], 'pro'>];
  const yearsLeft = squad === 'development' ? DRAFT_FLOW.rookieYearsDevelopment : DRAFT_FLOW.rookieYearsRegular;
  return { ...p, squad, contract: { salary, yearsLeft } };
}

const teamOf = (d: DraftState, id: string): Team => d.game.teams.find((t) => t.id === id)!;
const candMaps = new WeakMap<Player[], Map<string, Player>>();
function candOf(d: DraftState, id: string): Player {
  let m = candMaps.get(d.candidates);
  if (!m) {
    m = new Map(d.candidates.map((c) => [c.id, c] as const));
    candMaps.set(d.candidates, m);
  }
  return m.get(id)!;
}

/** 球団の集計値のキャッシュ（ドラフト中の大量判定を速くする。w.game.teams が変わるたびに失効） */
const summaryCache = new WeakMap<Team, RosterSummary>();
function summaryOf(t: Team): RosterSummary {
  let s = summaryCache.get(t);
  if (!s) {
    s = summarizeRoster(t.players);
    summaryCache.set(t, s);
  }
  return s;
}

/** 指名したらどうなるか検証（枠・育成上限・予算。constraints と同じ規則） */
export function checkSigning(d: DraftState, teamId: string, candidateId: string, squad: Squad): Violation[] {
  const team = teamOf(d, teamId);
  const before = summaryOf(team);
  // 契約後の年俸だけ分かればよいので、選手オブジェクトは作らない（大量判定の高速化）
  const cand = candOf(d, candidateId);
  const salary = squad === 'development' ? DEVELOPMENT.rookieSalary : SALARY.rookie[cand.origin as Exclude<Player['origin'], 'pro'>];
  const after: RosterSummary = {
    regularCount: before.regularCount + (squad === 'regular' ? 1 : 0),
    developmentCount: before.developmentCount + (squad === 'development' ? 1 : 0),
    payroll: before.payroll + salary,
  };
  return validateSummaryChange(before, after, teamBudget(team), DRAFT_FLOW.rosterLimit);
}

/**
 * 指名できるか（checkSigning が違反なしと同じ結果を、配列を作らずに判定する高速版）。
 * 指名は人数と年俸総額が増えるだけなので、新しい人数が上限を超える／年俸総額が使える予算を超えるときだけ違反。
 */
function signingFits(d: DraftState, teamId: string, candidateId: string, squad: Squad): boolean {
  const team = teamOf(d, teamId);
  const before = summaryOf(team);
  const cand = candOf(d, candidateId);
  const salary = squad === 'development' ? DEVELOPMENT.rookieSalary : SALARY.rookie[cand.origin as Exclude<Player['origin'], 'pro'>];
  if (squad === 'regular' ? before.regularCount + 1 > DRAFT_FLOW.rosterLimit : before.developmentCount + 1 > DEVELOPMENT.maxCount) return false;
  return before.payroll + salary <= teamBudget(team);
}

function hasSignable(d: DraftState, teamId: string, squad: Squad): boolean {
  return d.remaining.some((id) => signingFits(d, teamId, id, squad));
}

const compositionCache = new WeakMap<readonly Player[], Map<string, number>>();

/** 球団の支配下の、ポジション別・役割別人数（選手配列をキーにキャッシュ。呼び出し側は結果を変更しない） */
function composition(team: Team): Map<string, number> {
  const hit = compositionCache.get(team.players);
  if (hit) return hit;
  const m = new Map<string, number>();
  for (const x of team.players) {
    if (x.squad !== 'regular') continue;
    const k = x.kind === 'batter' ? x.position : `P:${x.pitcherRole}`;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  compositionCache.set(team.players, m);
  return m;
}

function needBonus(comp: Map<string, number>, p: Player): number {
  const key = p.kind === 'batter' ? p.position : `P:${p.pitcherRole}`;
  // 同ポジション・役割が薄いほど加点（目安：平均値未満）
  const avg = p.kind === 'batter' ? 4.4 : 11.7;
  return (comp.get(key) ?? 0) < avg - 1 ? DRAFT_FLOW.aiNeedBonus : 0;
}

const valueCache = new WeakMap<Player, { cur: number; pot: number }>();
function valuesOf(p: Player): { cur: number; pot: number } {
  let v = valueCache.get(p);
  if (!v) {
    v = { cur: calcOverall(p), pot: calcPotentialOverall(p) };
    valueCache.set(p, v);
  }
  return v;
}

/** AIの評価値のノイズを除いた部分（階層・必要ポジション込み） */
function baseValue(comp: Map<string, number>, p: Player, squad: Squad): number {
  const v = valuesOf(p);
  if (squad === 'development') {
    return v.pot + (p.age <= DRAFT_FLOW.devEvalYoungAge ? DRAFT_FLOW.devEvalYoungBonus : 0) + (p.draftTier ? DRAFT_FLOW.devTierBonus[p.draftTier] : 0);
  }
  return v.cur * DRAFT_FLOW.evalCurrentWeight + v.pot * DRAFT_FLOW.evalPotentialWeight + (p.draftTier ? DRAFT_FLOW.tierBonus[p.draftTier] : 0) + needBonus(comp, p);
}

/** おまかせの自球団の評価：見える情報だけ（現在の総合力・若さ・不足ポジション）。真の潜在値・階層は見ない */
function visibleValue(comp: Map<string, number>, p: Player, squad: Squad): number {
  const cfg = AUTO_MANAGER.draft;
  const cur = valuesOf(p).cur;
  const young = p.age <= cfg.youthAge ? cfg.youthBonus : 0;
  return squad === 'development' ? cur + young : cur + young + needBonus(comp, p);
}

/**
 * AIがこの手番で選ぶ候補（なければ null＝選択終了）。mine=true は、おまかせの自球団（visibleValue）。
 * 指名できる候補のうち、ノイズを除いた評価の上位 DRAFT_FLOW.aiShortlist 人にだけスカウトのぶれ（ノイズ）を足して選ぶ（全員にノイズを足すのは重いので）。
 */
function chooseFor(d: DraftState, rng: RngState, teamId: string, squad: Squad, mine = false): string | null {
  const comp = composition(teamOf(d, teamId));
  const list: { id: string; base: number }[] = [];
  for (const id of d.remaining) {
    if (!signingFits(d, teamId, id, squad)) continue;
    list.push({ id, base: mine ? visibleValue(comp, candOf(d, id), squad) : baseValue(comp, candOf(d, id), squad) });
  }
  if (list.length > DRAFT_FLOW.aiShortlist) {
    list.sort((a, b) => b.base - a.base || (a.id < b.id ? -1 : 1));
    list.length = DRAFT_FLOW.aiShortlist;
  }
  let best: { id: string; v: number } | null = null;
  for (const c of list) {
    const v = c.base + nextNormal(rng, 0, DRAFT_FLOW.aiEvalNoiseSd);
    if (!best || v > best.v) best = { id: c.id, v };
  }
  const min = mine ? (squad === 'regular' ? AUTO_MANAGER.draft.minRegular : AUTO_MANAGER.draft.minDev) : squad === 'regular' ? DRAFT_FLOW.aiMinValue : DRAFT_FLOW.devMinValue;
  return best && best.v >= min ? best.id : null;
}

function prevPctFrom(state: GameState, season?: SeasonResult): Record<string, number> {
  const out: Record<string, number> = {};
  if (season) {
    for (const r of season.final) out[r.teamId] = r.pct;
    return out;
  }
  // 前年順位表（開始時は startGame が生成した前年成績）。ウェーバー順は勝率の低い順
  if (state.lastSeasonRecords.length > 0) {
    for (const r of state.lastSeasonRecords) out[r.teamId] = r.pct;
    return out;
  }
  // どちらもなければ戦力から推定
  const st = state.teams.map(teamStrength);
  const mean = st.reduce((a, b) => a + b, 0) / st.length;
  state.teams.forEach((t, i) => (out[t.id] = 0.5 + ((st[i] as number) - mean) * 0.01));
  return out;
}

function copy(d: DraftState): DraftState {
  return {
    ...d,
    game: { ...d.game, teams: [...d.game.teams] },
    remaining: [...d.remaining],
    needFirst: [...d.needFirst],
    order: [...d.order],
    regularActive: [...d.regularActive],
    devActive: [...d.devActive],
    regularPicks: { ...d.regularPicks },
    devPicks: { ...d.devPicks },
    picks: [...d.picks],
    lotteries: [...d.lotteries],
    rng: { ...d.rng },
  };
}

/** 作業用コピー w を直接更新して指名を確定する */
function sign(w: DraftState, teamId: string, candidateId: string, squad: Squad, round: number, bidRound: number, via: PickRecord['via']): void {
  const signed = { ...rookieContract(candOf(w, candidateId), squad), draftYear: w.game.year, draftRound: round, draftedAs: squad };
  w.game.teams = w.game.teams.map((t) => (t.id === teamId ? { ...t, players: [...t.players, signed] } : t));
  w.remaining = w.remaining.filter((id) => id !== candidateId);
  w.picks.push({ round, bidRound, pickNo: w.picks.length + 1, teamId, playerId: candidateId, squad, via });
  if (squad === 'regular') w.regularPicks[teamId] = (w.regularPicks[teamId] ?? 0) + 1;
  else w.devPicks[teamId] = (w.devPicks[teamId] ?? 0) + 1;
}

/** 前年勝率の下位から（asc=true）または上位から */
function buildOrder(w: DraftState, active: readonly string[], asc: boolean): string[] {
  const ids = [...active].sort((a, b) => (w.prevPct[a] ?? 0) - (w.prevPct[b] ?? 0) || (a < b ? -1 : 1));
  return asc ? ids : ids.reverse();
}

function startDevelopment(w: DraftState): void {
  w.phase = 'development';
  w.round = 1;
  w.devActive = w.game.teams
    .filter((t) => t.players.filter((p) => p.squad === 'development').length < DEVELOPMENT.maxCount && hasSignable(w, t.id, 'development'))
    .map((t) => t.id);
  w.order = buildOrder(w, w.devActive, true);
  w.cursor = 0;
  if (w.order.length === 0) w.phase = 'done';
}

function startRegular(w: DraftState): void {
  w.phase = 'regular';
  w.round = 2;
  w.order = buildOrder(w, w.regularActive, true); // 2位は下位から
  w.cursor = 0;
  if (w.order.length === 0) startDevelopment(w);
}

function nextRound(w: DraftState): void {
  w.round++;
  w.cursor = 0;
  if (w.phase === 'regular') {
    if (w.round > DRAFT_FLOW.maxRounds || w.regularActive.length === 0) return startDevelopment(w);
    w.order = buildOrder(w, w.regularActive, w.round % 2 === 0);
  } else {
    if (w.round > DRAFT_FLOW.devMaxRounds || w.devActive.length === 0) {
      w.phase = 'done';
      return;
    }
    w.order = buildOrder(w, w.devActive, w.round % 2 === 1);
  }
}

function endSelection(w: DraftState, teamId: string): void {
  if (w.phase === 'regular') w.regularActive = w.regularActive.filter((t) => t !== teamId);
  else w.devActive = w.devActive.filter((t) => t !== teamId);
}

/** 1位入札の1回分を解決。bids: teamId → candidateId | null（null=入札せず、1位指名なしで終了） */
function resolveBidRound(w: DraftState, rng: RngState, bids: Map<string, string | null>): void {
  const byCand = new Map<string, string[]>();
  for (const t of w.needFirst) {
    const c = bids.get(t) ?? null;
    if (c === null) continue;
    byCand.set(c, [...(byCand.get(c) ?? []), t]);
  }
  const resolved = new Set<string>(w.needFirst.filter((t) => (bids.get(t) ?? null) === null));
  for (const [cand, bidders] of byCand) {
    let winner = bidders[0] as string;
    let via: PickRecord['via'] = 'bid';
    if (bidders.length > 1) {
      winner = pick(rng, bidders);
      via = 'lottery';
      w.lotteries.push({ bidRound: w.round, candidateId: cand, bidders, winner });
    }
    sign(w, winner, cand, 'regular', 1, w.round, via);
    resolved.add(winner);
  }
  w.needFirst = w.needFirst.filter((t) => !resolved.has(t));
  w.round++;
}

function run(w: DraftState, autoPlayer: boolean): void {
  const rng = w.rng as RngState;
  const pid = w.game.playerTeamId;
  for (let guard = 0; guard < 10000; guard++) {
    if (w.phase === 'done') return;
    if (w.phase === 'first') {
      if (w.needFirst.length === 0) {
        w.round = 2;
        startRegular(w);
        continue;
      }
      if (w.needFirst.includes(pid) && !autoPlayer) return;
      const bids = new Map<string, string | null>();
      for (const t of w.needFirst) bids.set(t, chooseFor(w, rng, t, 'regular', autoPlayer && t === pid));
      resolveBidRound(w, rng, bids);
      continue;
    }
    const squad: Squad = w.phase === 'regular' ? 'regular' : 'development';
    if (w.cursor >= w.order.length) {
      nextRound(w);
      continue;
    }
    const t = w.order[w.cursor] as string;
    const active = squad === 'regular' ? w.regularActive : w.devActive;
    if (!active.includes(t)) {
      w.cursor++;
      continue;
    }
    if (t === pid && !autoPlayer) {
      if (hasSignable(w, t, squad)) return;
      endSelection(w, t);
      w.cursor++;
      continue;
    }
    const cap = squad === 'regular' ? DRAFT_FLOW.aiMaxRegularPicks : DRAFT_FLOW.aiMaxDevPicks;
    const done = (squad === 'regular' ? w.regularPicks[t] : w.devPicks[t]) ?? 0;
    const cand = done >= cap ? null : chooseFor(w, rng, t, squad, autoPlayer && t === pid);
    if (cand === null) endSelection(w, t);
    else sign(w, t, cand, squad, w.round, 0, 'waiver');
    w.cursor++;
  }
  throw new Error('draft did not terminate');
}

/** 候補を生成してドラフトを開始。プレイヤーの入力待ち（または終了）まで AI を進めた状態を返す */
export function startDraft(state: GameState, season?: SeasonResult): DraftState {
  const rng = cloneRng(state.rng);
  // 開始時のドラフトは、即戦力のS・A層を多めにする（STARTING.draftBoost）
  const gen = generateDraftCandidates(rng, state.nextPlayerId, state.lastSeasonStats.year === 0 ? { tierBoost: STARTING.draftBoost } : {});
  const game: GameState = { ...state, nextPlayerId: gen.nextPlayerId };
  const d: DraftState = {
    game,
    candidates: gen.candidates,
    remaining: gen.candidates.map((c) => c.id),
    prevPct: prevPctFrom(state, season),
    phase: 'first',
    round: 1,
    needFirst: [],
    order: [],
    cursor: 0,
    regularActive: [],
    devActive: [],
    regularPicks: {},
    devPicks: {},
    picks: [],
    lotteries: [],
    rng: { s: rng.s },
  };
  d.needFirst = game.teams.filter((t) => hasSignable(d, t.id, 'regular')).map((t) => t.id);
  d.regularActive = [...d.needFirst];
  return advanceDraft(d);
}

/** AI の手番をプレイヤーの入力待ち（または終了）まで進める */
export function advanceDraft(d: DraftState, opts: { autoPlayer?: boolean } = {}): DraftState {
  const w = copy(d);
  run(w, opts.autoPlayer ?? false);
  return w;
}

/** いまプレイヤーに求められている入力 */
export function pendingAction(d: DraftState): DraftPending {
  const pid = d.game.playerTeamId;
  if (d.phase === 'done') return { kind: 'done' };
  if (d.phase === 'first') {
    return d.needFirst.includes(pid) ? { kind: 'firstRoundBid', teamId: pid, bidRound: d.round } : { kind: 'done' };
  }
  return { kind: 'pick', teamId: pid, phase: d.phase, round: d.round };
}

/** プレイヤーの1位入札（null=1位指名なしで本指名へ）。ほかの球団の入札もこの回に解決される */
export function submitBid(d: DraftState, candidateId: string | null): DraftActionResult {
  const pid = d.game.playerTeamId;
  if (d.phase !== 'first' || !d.needFirst.includes(pid)) return { ok: false, draft: d, reason: 'not_your_turn' };
  if (candidateId !== null) {
    if (!d.remaining.includes(candidateId)) return { ok: false, draft: d, reason: 'not_remaining' };
    const v = checkSigning(d, pid, candidateId, 'regular');
    if (v.length > 0) return { ok: false, draft: d, reason: 'constraint', violations: v };
  }
  const w = copy(d);
  const rng = w.rng as RngState;
  const bids = new Map<string, string | null>();
  for (const t of w.needFirst) bids.set(t, t === pid ? candidateId : chooseFor(w, rng, t, 'regular'));
  resolveBidRound(w, rng, bids);
  run(w, false);
  return { ok: true, draft: w };
}

/** プレイヤーの指名（null=選択終了）。本指名・育成の両方で使う */
export function submitPick(d: DraftState, candidateId: string | null): DraftActionResult {
  const pid = d.game.playerTeamId;
  const pend = pendingAction(d);
  if (pend.kind !== 'pick') return { ok: false, draft: d, reason: 'not_your_turn' };
  const squad: Squad = pend.phase;
  const w = copy(d);
  if (candidateId === null) {
    endSelection(w, pid);
  } else {
    if (!d.remaining.includes(candidateId)) return { ok: false, draft: d, reason: 'not_remaining' };
    const v = checkSigning(d, pid, candidateId, squad);
    if (v.length > 0) return { ok: false, draft: d, reason: 'constraint', violations: v };
    sign(w, pid, candidateId, squad, w.round, 0, 'waiver');
  }
  w.cursor++;
  run(w, false);
  return { ok: true, draft: w };
}

/** 「おまかせ」の自球団が今の手番で選ぶ候補（見える情報だけ：現在の総合力・若さ・不足ポジション。なければ null＝指名しない） */
export function autoPlayerChoice(d: DraftState): string | null {
  const pend = pendingAction(d);
  if (pend.kind === 'done') return null;
  const squad: Squad = pend.kind === 'firstRoundBid' ? 'regular' : pend.phase;
  return chooseFor(d, cloneRng(d.rng), pend.teamId, squad, true);
}

/** 「おまかせ」：プレイヤーの今の手番を、見える情報だけの判断（autoPlayerChoice）で1回処理する */
export function autoPlayerAction(d: DraftState): DraftState {
  const pend = pendingAction(d);
  if (pend.kind === 'done') return d;
  const rng = cloneRng(d.rng);
  const squad: Squad = pend.kind === 'firstRoundBid' ? 'regular' : pend.phase;
  const choice = chooseFor(d, rng, pend.teamId, squad, true);
  const dd = { ...d, rng: { s: rng.s } };
  return (pend.kind === 'firstRoundBid' ? submitBid(dd, choice) : submitPick(dd, choice)).draft;
}

/** ドラフト終了後の GameState（乱数状態も引き継ぐ）。未完了なら例外 */
export function finishDraft(d: DraftState): GameState {
  if (d.phase !== 'done') throw new Error('draft is not finished');
  return { ...d.game, phase: 'release', rng: { s: d.rng.s } };
}

/** プレイヤーも含め全球団おまかせでドラフトを最後まで実施 */
export function runAutoDraft(state: GameState, season?: SeasonResult): { state: GameState; draft: DraftState } {
  const started = startDraft(state, season);
  const done = advanceDraft(started, { autoPlayer: true });
  return { state: finishDraft(done), draft: done };
}
