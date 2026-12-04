/**
 * オフシーズンの流れ（現実のNPBと同じ順。開始時も同じ流れ）：
 *   playSeason → [summary] シーズンのまとめ（analysis.ts）
 *   → advanceToRelease → [release] 戦力外の選択（プレイヤー：releasePlayer、AI：finishRelease）
 *   → finishRelease → [draft] ドラフト（draftFlow.ts：startDraft … finishDraft）
 *   → [release2] 第二次戦力外（releasePlayer）→ finishRelease2
 *   → openFaMarket → [fa] FA＋自由契約プールの獲得（submitFaOffer / signFromPool）
 *   → finishFaPhase（FA確定・AIのプール獲得・AIの契約更改）→ [contracts] 契約更改（renewPlayer / convertToDevelopment / releasePlayer）
 *   → finishOffseason（成長・加齢・プールの経過）→ [ready] 次のシーズンへ
 * 引退・契約年数の消化は advanceToRelease（シーズン終了直後）、成長・加齢は finishOffseason（次のシーズン開始前）。
 * 開始時（lastSeasonStats.year === 0）は引退・契約消化・成長を行わない（生成時点の状態が「今」）。
 * 各段階の入力 state は変更しない。
 */
import { CONTRACTS, PLAYER_DEFAULTS } from '../data/balance';
import { calcOverall, calcPotentialOverall, marketSalary } from './player';
import {
  agePool,
  isRookieProtected,
  keepScore,
  penaltyOf,
  releasePlayer,
  releaseToDevelopment,
  processTeamContracts,
  runAiPoolSigning,
  unresolvedContracts,
  shouldRenew,
  type SigningRecord,
} from './contracts';
import { teamBudget } from './constraints';
import { resolveFaMarket, type FaResolveResult } from './fa';
import { growPlayer, type GrowthOptions } from './growth';
import { retirementProbability, type ExpiredContract, type Retirement } from './offseason';
import { cloneRng, nextFloat } from './rng';
import type { GameState, PoolEntry, Player } from './types';

/** 開始時（前年シーズンは生成されたもの。引退・契約消化・成長は行わない） */
const isInitial = (state: GameState): boolean => state.lastSeasonStats.year === 0;

export interface AdvanceToReleaseResult {
  state: GameState;
  /** 引退者（年齢・能力は引退時点） */
  retired: Retirement[];
  /** 契約年数が0になった選手（契約満了＝FA宣言・契約更改・戦力外の対象） */
  expiredContracts: ExpiredContract[];
}

/**
 * シーズンのまとめ → 戦力外の段階へ（phase 'summary' → 'release'）。
 * シーズン終了直後の処理：引退判定（翌年の年齢・現在の能力で評価）→ 契約年数-1（0なら契約満了）→ モチベーション回復 → year+1。
 * 開始時は何も消化せず phase だけ進める。'summary' 以外では何もしない。
 */
export function advanceToRelease(state: GameState): AdvanceToReleaseResult {
  if (state.phase !== 'summary') return { state, retired: [], expiredContracts: [] };
  if (isInitial(state)) return { state: { ...state, phase: 'release', releaseCount: {} }, retired: [], expiredContracts: [] };
  const rng = cloneRng(state.rng);
  const retired: Retirement[] = [];
  const expiredContracts: ExpiredContract[] = [];
  const teams = state.teams.map((team) => {
    const kept: Player[] = [];
    for (const p of team.players) {
      const roll = nextFloat(rng); // 確率が0/1でも乱数を消費して消費回数を一定に保つ
      if (roll < retirementProbability({ ...p, age: p.age + 1 })) {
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
  return { state: { ...state, teams, year: state.year + 1, rng: { s: rng.s }, phase: 'release', releaseCount: {} }, retired, expiredContracts };
}

/**
 * AI が戦力外にする選手。新人保護中は切らない。第一次と第二次で役割を分ける：
 *   第一次（ドラフト前）：
 *     ・契約満了で、継続評価が基準未満、FA宣言の対象（FA権取得済み）でない選手
 *     ・契約が残っていても、継続評価が CONTRACTS.aiCut.threshold 未満で、ベテラン（minAge 以上）または年俸が相場の overpaidRatio 倍超の選手（評価の低い順に最大 maxFirst 人）
 *   第二次（ドラフト後）：
 *     ・ドラフトで支配下が rosterTarget 人を超えた分を、評価の低い順に（契約満了者は契約更改・FAで扱うので除く）
 *     ・年俸総額が予算を超えている場合は、評価の低い高年俸の選手
 *     合計で最大 maxSecond 人。
 */
export function aiReleaseCandidates(state: GameState, teamId: string, stage: 'first' | 'second' = 'first'): Player[] {
  const team = state.teams.find((t) => t.id === teamId)!;
  const c = CONTRACTS.aiCut;
  const stats = state.lastSeasonStats;
  const cuttable = team.players.filter((p) => !isRookieProtected(p, state.year) && p.squad === 'regular');
  const byScore = (a: Player, b: Player): number => keepScore(a, stats) - keepScore(b, stats) || (a.id < b.id ? -1 : 1);
  if (stage === 'first') {
    const expired = team.players.filter(
      (p) =>
        p.contract.yearsLeft === 0 &&
        !isRookieProtected(p, state.year) &&
        !(p.faRights.acquired && p.squad === 'regular') &&
        !shouldRenew(p, stats),
    );
    const extra = cuttable
      .filter(
        (p) =>
          p.contract.yearsLeft > 0 &&
          keepScore(p, stats) < c.threshold &&
          (p.age >= c.minAge || p.contract.salary > marketSalary(calcOverall(p)) * c.overpaidRatio) &&
          penaltyOf(p).total <= c.maxPenalty,
      )
      .sort(byScore)
      .slice(0, c.maxFirst);
    return [...expired, ...extra];
  }
  const pool = cuttable.filter((p) => p.contract.yearsLeft > 0 && penaltyOf(p).total <= c.maxPenalty * 2).sort(byScore);
  const out: Player[] = [];
  let regular = cuttable.length;
  for (const p of pool) {
    if (out.length >= c.maxSecond || regular <= c.rosterTarget) break;
    out.push(p);
    regular--;
  }
  let payroll = team.players.reduce((s, p) => s + p.contract.salary, 0) - out.reduce((s, p) => s + p.contract.salary, 0);
  if (payroll > teamBudget(team)) {
    const rest = pool.filter((p) => !out.includes(p)).sort((a, b) => b.contract.salary - a.contract.salary);
    for (const p of rest) {
      if (out.length >= c.maxSecond || payroll <= teamBudget(team)) break;
      out.push(p);
      payroll -= p.contract.salary;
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
}

function aiRelease(state: GameState, stage: 'first' | 'second', opts: { autoPlayerTeam?: boolean }, next: GameState['phase']): FinishReleaseResult {
  let cur = state;
  const released: PoolEntry[] = [];
  const toDevelopment: string[] = [];
  for (const t of state.teams) {
    if (t.id === state.playerTeamId && !opts.autoPlayerTeam) continue;
    for (const p of aiReleaseCandidates(state, t.id, stage)) {
      // 若くて潜在のある選手は、戦力外にする代わりに育成で再契約（プールを経由しない）
      if (p.squad === 'regular' && p.age <= CONTRACTS.aiCut.devMaxAge && calcPotentialOverall(p) >= CONTRACTS.developmentKeepPotential) {
        const d = releaseToDevelopment(cur, p.id);
        if (d.ok) {
          cur = d.state;
          toDevelopment.push(p.id);
          continue;
        }
      }
      const r = releasePlayer(cur, p.id); // 上限（CONTRACTS.releaseLimit）に達していれば拒否される
      if (!r.ok) continue;
      cur = r.state;
      released.push(cur.freeAgentPool[cur.freeAgentPool.length - 1]!);
    }
  }
  return { state: { ...cur, phase: next, releaseCount: {} }, released, toDevelopment };
}

/**
 * 第一次戦力外の段階を締める（phase 'release' → 'draft'）。AI 球団の戦力外（契約満了の「切る」判断と、契約が残っていても戦力にならない選手）を
 * 実施して自由契約プールへ入れる。プレイヤー球団は autoPlayerTeam のときだけ同じ判断を適用（手動なら releasePlayer で選んだ結果のまま。0人でもよい）。
 */
export function finishRelease(state: GameState, opts: { autoPlayerTeam?: boolean } = {}): FinishReleaseResult {
  if (state.phase !== 'release') return { state, released: [], toDevelopment: [] };
  return aiRelease(state, 'first', opts, 'draft');
}

/**
 * 第二次戦力外の段階を締める（phase 'release2' → 'fa'）。ドラフトで枠が埋まった・年俸が予算を超えた球団の追加の戦力外を AI が実施する（不要なら0人）。
 * プレイヤーは第一次と同様に releasePlayer で切る（0人でもよい）。第二次で切った選手もその年の自由契約プールに入り、FA段階で獲得できる。
 */
export function finishRelease2(state: GameState, opts: { autoPlayerTeam?: boolean } = {}): FinishReleaseResult {
  if (state.phase !== 'release2') return { state, released: [], toDevelopment: [] };
  return aiRelease(state, 'second', opts, 'fa');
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
  const fa = resolveFaMarket(state, opts);
  const rng = cloneRng(fa.state.rng);
  const ai = runAiPoolSigning(fa.state, rng);
  const renewed: string[] = [];
  const released: PoolEntry[] = [];
  const teams = ai.state.teams.map((t) => {
    if (t.id === state.playerTeamId && !opts.autoPlayerTeam) return t;
    const r = processTeamContracts(rng, t, state.year - 1, state.lastSeasonStats);
    renewed.push(...r.renewed);
    released.push(...r.released);
    return r.team;
  });
  const next: GameState = {
    ...ai.state,
    teams,
    freeAgentPool: [...ai.state.freeAgentPool, ...released],
    rng: { s: rng.s },
    phase: 'contracts',
  };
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
    const r = processTeamContracts(rng, team, cur.year - 1, cur.lastSeasonStats);
    cur = {
      ...cur,
      teams: cur.teams.map((t) => (t.id === team.id ? r.team : t)),
      freeAgentPool: [...cur.freeAgentPool, ...r.released],
      rng: { s: rng.s },
    };
  }
  if (unresolvedContracts(cur).length > 0) return { ok: false, state, reason: 'unresolved_contracts', blockers: offseasonReady({ ...cur, phase: 'contracts' }).blockers, poolRetired: [] };
  if (!isInitial(cur)) {
    const rng = cloneRng(cur.rng);
    cur = {
      ...cur,
      teams: cur.teams.map((t) => ({
        ...t,
        players: t.players.map((p) => (p.draftYear === cur.year ? p : { ...growPlayer(p, rng, opts), proYears: p.proYears + 1 })),
      })),
      rng: { s: rng.s },
    };
  }
  const aged = agePool(cur);
  return { ok: true, state: { ...aged.state, phase: 'ready' }, poolRetired: aged.retired };
}

export type OffseasonStep = 'release' | 'draft' | 'release2' | 'fa' | 'contracts';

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

const STEPS: readonly OffseasonStep[] = ['release', 'draft', 'release2', 'fa', 'contracts'];

/** 「次のシーズンを始めてよいか」。phase と契約満了者から、未了の段階とその理由を返す */
export function offseasonReady(state: GameState): OffseasonReadiness {
  const held = unresolvedContracts(state).length;
  const from = state.phase === 'ready' ? STEPS.length : state.phase === 'summary' ? 0 : STEPS.indexOf(state.phase as OffseasonStep);
  const blockers: OffseasonBlocker[] = [];
  switch (state.phase) {
    case 'summary':
      blockers.push({ step: 'summary', action: 'advanceToRelease', message: 'シーズンのまとめを終えて、戦力外の段階へ進んでください' });
      break;
    case 'release':
      blockers.push({ step: 'release', action: 'finishRelease', message: '戦力外の選択を締め切ってください（誰も切らなくても締め切りが必要です）' });
      break;
    case 'draft':
      blockers.push({ step: 'draft', action: 'finishDraft', message: 'ドラフトが未完了です（指名を終えて確定してください）' });
      break;
    case 'release2':
      blockers.push({ step: 'release2', action: 'finishRelease2', message: '第二次戦力外の選択を締め切ってください（誰も切らなくても締め切りが必要です）' });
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
