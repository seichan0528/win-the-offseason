/**
 * オフシーズンの流れ（現実のNPBと同じ順。開始時も同じ流れ）：
 *   playSeason → [summary] シーズンのまとめ（analysis.ts）
 *   → advanceToDraft → [draft] ドラフト（draftFlow.ts：startDraft … finishDraft）
 *   → [release] 戦力外の選択（プレイヤー：releasePlayer / releaseToDevelopment、AI：finishRelease）→ finishRelease
 *   → openFaMarket → [fa] FA＋自由契約プールの獲得（submitFaOffer / signFromPool）
 *   → finishFaPhase（FA確定・AIのプール獲得・AIの契約更改）→ [contracts] 契約更改（renewPlayer / convertToDevelopment / promoteToRoster / releasePlayer）
 *   → finishOffseason（成長・加齢・プールの経過）→ [ready] 次のシーズンへ
 * 引退・契約年数の消化は advanceToDraft（シーズン終了直後）、成長・加齢は finishOffseason（次のシーズン開始前）。
 * 開始時（lastSeasonStats.year === 0）は引退・契約消化・成長を行わない（生成時点の状態が「今」）。
 * 各段階の入力 state は変更しない。
 */
import { CONTRACTS, FA, PLAYER_DEFAULTS, ROSTER_LIMIT } from '../data/balance';
import { calcOverall, calcPotentialOverall, marketSalary } from './player';
import {
  agePool,
  capPoolRanks,
  autoRenewProtected,
  isRecentDraftee,
  isRookieProtected,
  keepScore,
  penaltyOf,
  moveManyToPool,
  releaseToDevelopment,
  processTeamContracts,
  runAiPoolSigning,
  unresolvedContracts,
  shouldRenew,
  type SigningRecord,
} from './contracts';
import { teamBudget } from './constraints';
import { autoReleasePlayerTeam, autoSignPlayerTeam } from './autoManager';
import { resolveFaMarket, type FaResolveResult } from './fa';
import { growPlayer, type GrowthOptions } from './growth';
import { retirementProbability, type ExpiredContract, type Retirement } from './offseason';
import { cloneRng, nextFloat } from './rng';
import { maybeAwaken, type AwakeningRecord } from './awakening';
import type { GameState, PoolEntry, Player } from './types';

/** 開始時（前年シーズンは生成されたもの。引退・契約消化・成長は行わない） */
const isInitial = (state: GameState): boolean => state.lastSeasonStats.year === 0;

export interface AdvanceToDraftResult {
  state: GameState;
  /** 引退者（年齢・能力は引退時点） */
  retired: Retirement[];
  /** 契約年数が0になった選手（契約満了＝FA宣言・契約更改・戦力外の対象） */
  expiredContracts: ExpiredContract[];
}

/**
 * シーズンのまとめ → ドラフトの段階へ（phase 'summary' → 'draft'）。
 * シーズン終了直後の処理：引退判定（翌年の年齢・現在の能力で評価）→ 契約年数-1（0なら契約満了）→ モチベーション回復 → year+1。
 * 開始時は何も消化せず phase だけ進める。'summary' 以外では何もしない。
 */
export function advanceToDraft(state: GameState): AdvanceToDraftResult {
  if (state.phase !== 'summary') return { state, retired: [], expiredContracts: [] };
  if (isInitial(state)) return { state: { ...state, phase: 'draft' }, retired: [], expiredContracts: [] };
  const rng = cloneRng(state.rng);
  const retired: Retirement[] = [];
  const expiredContracts: ExpiredContract[] = [];
  const teams = state.teams.map((team) => {
    const kept: Player[] = [];
    for (const p of team.players) {
      const roll = nextFloat(rng); // 確率が0/1でも乱数を消費して消費回数を一定に保つ
      if (roll < retirementProbability({ ...p, age: p.age + 1 }, state.lastSeasonStats)) {
        retired.push({ player: p, teamId: team.id, year: state.year });
        continue;
      }
      const yearsLeft = Math.max(0, p.contract.yearsLeft - 1);
      if (yearsLeft === 0) expiredContracts.push({ teamId: team.id, playerId: p.id });
      const rec = PLAYER_DEFAULTS.moraleRecoveryPerYear;
      const morale = p.morale + Math.max(-rec, Math.min(rec, PLAYER_DEFAULTS.morale - p.morale));
      kept.push({ ...p, morale, yearsWithTeam: p.yearsWithTeam + 1, contract: { ...p.contract, yearsLeft } });
    }
    // 違約金：シーズンを終えたので残り年数-1（0で消える）
    const deadMoney = (team.deadMoney ?? []).map((d) => ({ ...d, yearsLeft: d.yearsLeft - 1 })).filter((d) => d.yearsLeft > 0);
    return { ...team, players: kept, deadMoney };
  });
  return { state: { ...state, teams, year: state.year + 1, rng: { s: rng.s }, phase: 'draft' }, retired, expiredContracts };
}

/**
 * AI が戦力外にする選手（ドラフトの後の1段階）。今年・前年のドラフトで指名した選手（isRecentDraftee）と新人保護中の選手は切らない。
 *   ・契約満了で、継続評価が基準未満、FA宣言の対象（FA権取得済み）でない選手
 *   ・契約が残っていても、継続評価が CONTRACTS.aiCut.threshold 未満で、ベテラン（minAge 以上）または年俸が相場の overpaidRatio 倍超の選手
 *     （違約金が maxPenalty 以内。評価の低い順に最大 maxFirst 人）
 *   ・ドラフトなどで支配下が rosterTarget 人を超えていれば、評価の低い順に（契約満了者を除く。違約金は maxPenalty × 2 以内）、
 *     年俸総額が使える予算を超えていれば年俸の高い低評価の選手を、合計で最大 maxSecond 人
 */
export function aiReleaseCandidates(state: GameState, teamId: string): Player[] {
  const team = state.teams.find((t) => t.id === teamId)!;
  const c = CONTRACTS.aiCut;
  const stats = state.lastSeasonStats;
  const free = (p: Player): boolean => !isRookieProtected(p, state.year) && !isRecentDraftee(p, state.year);
  const cuttable = team.players.filter((p) => free(p) && p.squad === 'regular');
  const scores = new Map<string, number>();
  const score = (p: Player): number => {
    let v = scores.get(p.id);
    if (v === undefined) {
      v = keepScore(p, stats);
      scores.set(p.id, v);
    }
    return v;
  };
  const byScore = (a: Player, b: Player): number => score(a) - score(b) || (a.id < b.id ? -1 : 1);
  const expired = team.players.filter(
    (p) => p.contract.yearsLeft === 0 && free(p) && !(p.faRights.acquired && p.squad === 'regular' && calcOverall(p) >= FA.declare.minOverall) && !shouldRenew(p, stats),
  );
  const extra = cuttable
    .filter(
      (p) =>
        p.contract.yearsLeft > 0 &&
        score(p) < c.threshold &&
        (p.age >= c.minAge || p.contract.salary > marketSalary(calcOverall(p)) * c.overpaidRatio) &&
        penaltyOf(p).total <= c.maxPenalty,
    )
    .sort(byScore)
    .slice(0, c.maxFirst);
  const out: Player[] = [...expired, ...extra];
  const taken = new Set(out.map((p) => p.id));
  // ドラフト後の整理：枠と予算
  const pool = cuttable.filter((p) => !taken.has(p.id) && p.contract.yearsLeft > 0 && penaltyOf(p).total <= c.maxPenalty * 2).sort(byScore);
  let regular = team.players.filter((p) => p.squad === 'regular' && !taken.has(p.id)).length;
  let trimmed = 0;
  for (const p of pool) {
    if (trimmed >= c.maxSecond || regular <= c.rosterTarget) break;
    out.push(p);
    taken.add(p.id);
    regular--;
    trimmed++;
  }
  let payroll = team.players.filter((p) => !taken.has(p.id)).reduce((s, p) => s + p.contract.salary, 0);
  if (payroll > teamBudget(team)) {
    const rest = pool.filter((p) => !taken.has(p.id)).sort((a, b) => b.contract.salary - a.contract.salary);
    for (const p of rest) {
      if (trimmed >= c.maxSecond || payroll <= teamBudget(team)) break;
      out.push(p);
      taken.add(p.id);
      payroll -= p.contract.salary;
      trimmed++;
    }
  }
  // どんな場合でも、70人以下になるまで（ドラフトで枠を超えた分）
  if (regular > ROSTER_LIMIT) {
    // 予算への影響（違約金の一括負担 - 浮く年俸）が小さい選手から（評価の低い順）
    const burden = (p: Player): number => penaltyOf(p).total - p.contract.salary;
    for (const p of cuttable.filter((x) => !taken.has(x.id)).sort((x, y) => burden(x) - burden(y) || byScore(x, y))) {
      if (regular <= ROSTER_LIMIT) break;
      out.push(p);
      taken.add(p.id);
      regular--;
    }
  }
  return out;
}

export interface FinishReleaseResult {
  state: GameState;
  /** この段階で AI（autoPlayerTeam ならプレイヤー球団も）が戦力外にして自由契約プールへ入った選手 */
  released: PoolEntry[];
  /** 戦力外にする代わりに育成選手として再契約した選手のID（若くて潜在のある選手。自由契約プールには入らない） */
  toDevelopment: string[];
  /** false：自球団の支配下が70人を超えていて進めない（state は変わらない）。省略時は true */
  ok?: boolean;
  blockers?: OffseasonBlocker[];
}

/** 支配下が上限を超えているときの未了項目（戦力外の段階） */
export function rosterOverBlocker(state: GameState): OffseasonBlocker | null {
  const t = state.teams.find((x) => x.id === state.playerTeamId);
  const n = t ? t.players.filter((p) => p.squad === 'regular').length : 0;
  return n > ROSTER_LIMIT
    ? { step: 'release', action: 'releasePlayer', message: `支配下が${n}人です。${ROSTER_LIMIT}人以下になるまで戦力外にしてください` }
    : null;
}

/**
 * 戦力外の段階を締める（phase 'release' → 'fa'）。AI 球団の戦力外（aiReleaseCandidates）を実施して自由契約プールへ入れる。
 * プレイヤー球団は autoPlayerTeam のときだけ同じ判断を適用（手動なら releasePlayer / releaseToDevelopment で選んだ結果のまま。0人でもよい。人数上限なし）。
 * 切った選手はその年の自由契約プールに入り、FA段階で獲得できる。
 */
export function finishRelease(state: GameState, opts: { autoPlayerTeam?: boolean } = {}): FinishReleaseResult {
  if (state.phase !== 'release') return { state, released: [], toDevelopment: [] };
  if (!opts.autoPlayerTeam) {
    const b = rosterOverBlocker(state);
    if (b) return { state, released: [], toDevelopment: [], ok: false, blockers: [b] };
  }
  let cur = state;
  const released: PoolEntry[] = [];
  const toDevelopment: string[] = [];
  for (const t of state.teams) {
    if (t.id === state.playerTeamId) continue; // 自球団は手動か、おまかせ（autoReleasePlayerTeam）
    const cut: Player[] = [];
    for (const p of aiReleaseCandidates(state, t.id)) {
      // 若くて潜在のある選手は、戦力外にする代わりに育成で再契約（プールを経由しない）
      if (p.squad === 'regular' && p.age <= CONTRACTS.aiCut.devMaxAge && calcPotentialOverall(p) >= CONTRACTS.developmentKeepPotential) {
        const d = releaseToDevelopment(cur, p.id);
        if (d.ok) {
          cur = d.state;
          toDevelopment.push(p.id);
          continue;
        }
      }
      cut.push(p);
    }
    if (cut.length > 0) {
      const r = moveManyToPool(cur, t.id, cut);
      cur = r.state;
      released.push(...r.entries);
    }
  }
  if (opts.autoPlayerTeam) {
    // おまかせ：枠と予算を空けるための戦力外（自球団専用の判断）
    const before = cur.freeAgentPool.length;
    cur = autoReleasePlayerTeam(cur);
    released.push(...cur.freeAgentPool.slice(before));
  }
  cur = capPoolRanks(cur).state;
  return { state: { ...cur, phase: 'fa' }, released, toDevelopment };
}

export interface FinishFaPhaseResult {
  state: GameState;
  fa: FaResolveResult;
  /** AI 球団のプール獲得 */
  poolSignings: SigningRecord[];
  /** 契約更改の結果（AI球団、autoPlayerTeam ならプレイヤー球団も）。戦力外（予算に収まらない等）はプールへ */
  renewed: string[];
  released: PoolEntry[];
}

/**
 * FA＋自由契約の段階を締める（phase 'fa' → 'contracts'）：
 *   1. FA市場の確定（resolveFaMarket：不成立は元球団へ宣言残留）
 *   2. AI 球団の自由契約プールからの獲得（プレイヤーの signFromPool はこの前に済ませる）
 *   3. AI 球団の契約更改（FA宣言しなかった契約満了者。保留なし。新人保護中は自動更改）。autoPlayerTeam ならプレイヤー球団も
 */
export function finishFaPhase(state: GameState, opts: { autoPlayerTeam?: boolean } = {}): FinishFaPhaseResult {
  // おまかせ：自球団の補強（自由契約プールの獲得とFAの入札）を先に済ませてから、FAを確定する
  const prepared = opts.autoPlayerTeam ? autoSignPlayerTeam(state) : state;
  const fa = resolveFaMarket(prepared, {});
  const rng = cloneRng(fa.state.rng);
  const ai = runAiPoolSigning(fa.state, rng);
  const renewed: string[] = [];
  const released: PoolEntry[] = [];
  const teams = ai.state.teams.map((t) => {
    if (t.id === state.playerTeamId && !opts.autoPlayerTeam) {
      // 手動でも、今年・前年のドラフトで指名した選手（戦力外にできない）は契約満了なら自動で更改する（詰まり防止）
      const a = autoRenewProtected(t, state.year, isRecentDraftee);
      renewed.push(...a.renewed);
      return a.team;
    }
    const r = processTeamContracts(rng, t, state.year - 1, state.lastSeasonStats, t.id === state.playerTeamId);
    renewed.push(...r.renewed);
    released.push(...r.released);
    return r.team;
  });
  const next: GameState = capPoolRanks({
    ...ai.state,
    teams,
    freeAgentPool: [...ai.state.freeAgentPool, ...released],
    rng: { s: rng.s },
    phase: 'contracts',
  }).state;
  return { state: next, fa, poolSignings: ai.signings, renewed, released };
}

export interface FinishOffseasonResult {
  ok: boolean;
  state: GameState;
  /** unresolved_contracts: プレイヤー球団に契約満了のまま（保留・未処理）の選手がいる。合意するか自由契約にするまで進めない */
  reason?: 'unresolved_contracts';
  /** ok=false のとき、未完了の段階と理由（offseasonReady と同じ。UI が表示する） */
  blockers?: OffseasonBlocker[];
  /** プールで売れ残って引退扱いになった選手 */
  poolRetired: Retirement[];
  /** 今オフに覚醒した選手（全球団。UI のニュース用） */
  awakenings: AwakeningRecord[];
}

/**
 * 契約更改の段階を締めて次のシーズンへ（phase 'contracts' → 'ready'）。
 * プレイヤー球団に契約満了の選手（保留・未処理）が残っていると進めない（ok=false。autoPlayerTeam なら先に自動更改する）。
 * 成長・加齢：全選手（今季ドラフトの新人を除く）の能力更新・年齢+1・プロ年数+1。開始時は行わない。続けて自由契約プールの経過。
 */
export function finishOffseason(state: GameState, opts: GrowthOptions & { autoPlayerTeam?: boolean } = {}): FinishOffseasonResult {
  let cur = state;
  if (opts.autoPlayerTeam && unresolvedContracts(cur).length > 0) {
    const rng = cloneRng(cur.rng);
    const team = cur.teams.find((t) => t.id === cur.playerTeamId)!;
    const r = processTeamContracts(rng, team, cur.year - 1, cur.lastSeasonStats, true);
    cur = {
      ...cur,
      teams: cur.teams.map((t) => (t.id === team.id ? r.team : t)),
      freeAgentPool: [...cur.freeAgentPool, ...r.released],
      rng: { s: rng.s },
    };
  }
  if (unresolvedContracts(cur).length > 0) return { ok: false, state, reason: 'unresolved_contracts', blockers: offseasonReady({ ...cur, phase: 'contracts' }).blockers, poolRetired: [], awakenings: [] };
  const awakenings: AwakeningRecord[] = [];
  if (!isInitial(cur)) {
    const rng = cloneRng(cur.rng);
    const ctx = cur;
    cur = {
      ...cur,
      teams: cur.teams.map((t) => ({
        ...t,
        players: t.players.map((p) => {
          if (p.draftYear === ctx.year) return p;
          const grown = { ...growPlayer(p, rng, opts), proYears: p.proYears + 1 };
          const a = maybeAwaken(grown, rng, ctx, t.id); // 成長処理の後に、素質持ちが確率で覚醒
          if (a.record) awakenings.push(a.record);
          return a.player;
        }),
      })),
      rng: { s: rng.s },
    };
  }
  const aged = agePool(cur);
  return { ok: true, state: { ...aged.state, phase: 'ready' }, poolRetired: aged.retired, awakenings };
}

export type OffseasonStep = 'draft' | 'release' | 'fa' | 'contracts';

/** 進行を止めている未完了の項目（UI が理由を表示する）。step='summary' はシーズンのまとめから戦力外の段階へ進んでいない状態 */
export interface OffseasonBlocker {
  step: OffseasonStep | 'summary';
  /** どの関数で締めるか */
  action: string;
  message: string;
}

export interface OffseasonReadiness {
  /** 次のシーズンを始めてよいか（phase が 'ready' で、契約満了・保留の選手が残っていない） */
  ok: boolean;
  /** 未了の段階（現在の phase から先。'summary' / 'release' では全段階） */
  pending: OffseasonStep[];
  /** 契約満了のまま残っているプレイヤー球団の選手数（契約更改が未完了の目安。0 になるまで finishOffseason は通らない） */
  heldContracts: number;
  /** ok=false のとき、必ず1件以上。どの段階の何が未完了か */
  blockers: OffseasonBlocker[];
}

const STEPS: readonly OffseasonStep[] = ['draft', 'release', 'fa', 'contracts'];

/** 「次のシーズンを始めてよいか」。phase と契約満了者から、未了の段階とその理由を返す */
export function offseasonReady(state: GameState): OffseasonReadiness {
  const held = unresolvedContracts(state).length;
  const from = state.phase === 'ready' ? STEPS.length : state.phase === 'summary' ? 0 : STEPS.indexOf(state.phase as OffseasonStep);
  const blockers: OffseasonBlocker[] = [];
  switch (state.phase) {
    case 'summary':
      blockers.push({ step: 'summary', action: 'advanceToDraft', message: 'シーズンのまとめを終えて、ドラフトの段階へ進んでください' });
      break;
    case 'release':
      blockers.push(rosterOverBlocker(state) ?? { step: 'release', action: 'finishRelease', message: '戦力外の選択を締め切ってください（誰も切らなくても締め切りが必要です）' });
      break;
    case 'draft':
      blockers.push({ step: 'draft', action: 'finishDraft', message: 'ドラフトが未完了です（指名を終えて確定してください）' });
      break;
    case 'fa':
      blockers.push({ step: 'fa', action: 'finishFaPhase', message: 'FA・自由契約の段階が未完了です（入札しなくても締め切りが必要です）' });
      break;
    case 'contracts':
      blockers.push({
        step: 'contracts',
        action: 'finishOffseason',
        message: held > 0 ? `契約更改が未完了です：契約満了の選手が${held}人います（合意するまで再提示するか、自由契約にしてください）` : '契約更改を締め切ってください',
      });
      break;
    case 'ready':
      if (held > 0) blockers.push({ step: 'contracts', action: 'renewPlayer / releasePlayer', message: `契約満了の選手が${held}人残っています` });
      break;
  }
  return { ok: blockers.length === 0, pending: STEPS.slice(from), heldContracts: held, blockers };
}
