import { BUDGET, OWNER } from '../data/balance';
import type {
  FinanceReport,
  GameState,
  OwnerEvaluation,
  OwnerGoal,
  OwnerState,
  PostseasonResult,
  SeasonReach,
  SeasonResult,
} from './types';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

const REACH_LEVEL: Record<SeasonReach, number> = { missedPostseason: 0, csFirst: 1, csFinal: 2, japanSeries: 3, champion: 4 };

function goalText(kind: OwnerGoal['kind'], value: number): string {
  switch (kind) {
    case 'maxDebt':
      return `借金${value}以内`;
    case 'rank':
      return value === 3 ? 'Aクラス（リーグ3位以内）' : `リーグ${value}位以内`;
    case 'cs':
      return 'CS進出';
    case 'csFinal':
      return 'CSファイナルステージ進出';
    case 'japanSeries':
      return '日本シリーズ進出';
    case 'improve':
      return '前年度より成績向上';
    case 'champion':
      return '日本一';
  }
}

/** その年のオーナー目標（シーズン開始前に提示する） */
export function goalForYear(year: number): OwnerGoal {
  const rows = OWNER.goals;
  const row = rows.find((g) => year >= g.fromYear && year <= g.toYear) ?? (rows[rows.length - 1] as (typeof rows)[number]);
  const value = row.value;
  return { year, kind: row.kind, value, text: goalText(row.kind, value) };
}

export function initialOwnerState(): OwnerState {
  return { status: 'playing', goal: goalForYear(1), consecutiveMisses: 0, warning: false, history: [], finance: [] };
}

function reachOf(teamId: string, post: PostseasonResult): SeasonReach {
  if (post.champion === teamId) return 'champion';
  const js = post.japanSeries;
  if (js.teamA === teamId || js.teamB === teamId) return 'japanSeries';
  const inFinal = Object.values(post.finalStage).some((s) => s.teamA === teamId || s.teamB === teamId);
  if (inFinal) return 'csFinal';
  const inCs = Object.values(post.csTeams).some((ids) => ids.includes(teamId));
  return inCs ? 'csFirst' : 'missedPostseason';
}

/** シーズン・ポストシーズン後の評価（状態は変更しない） */
export function evaluateSeason(
  state: GameState,
  season: SeasonResult,
  post: PostseasonResult,
  opts: { firingEnabled?: boolean } = {},
): OwnerEvaluation {
  const goal = state.owner.goal;
  const row = season.final.find((r) => r.teamId === state.playerTeamId)!;
  const debt = row.losses - row.wins;
  const reached = reachOf(state.playerTeamId, post);
  const champion = reached === 'champion';
  let goalGap: number;
  switch (goal.kind) {
    case 'maxDebt':
      goalGap = debt - goal.value;
      break;
    case 'rank':
      goalGap = row.rank - goal.value;
      break;
    case 'cs':
      goalGap = REACH_LEVEL.csFirst - REACH_LEVEL[reached];
      break;
    case 'csFinal':
      goalGap = REACH_LEVEL.csFinal - REACH_LEVEL[reached];
      break;
    case 'japanSeries':
      goalGap = REACH_LEVEL.japanSeries - REACH_LEVEL[reached];
      break;
    case 'champion':
      goalGap = REACH_LEVEL.champion - REACH_LEVEL[reached];
      break;
    case 'improve':
      goalGap = 0; // 下で前年比から決める
      break;
  }
  const prev = state.lastSeasonRecords.find((r) => r.teamId === state.playerTeamId);
  // improve：前年より勝率が上がったか（引き分けを含めない勝率で判定。前年＝開始年は生成された前年成績）
  if (goal.kind === 'improve') goalGap = prev ? Math.round((prev.pct - row.pct) * 1000 + (row.pct > prev.pct ? 0 : 1)) : 0;
  const achieved = goal.kind === 'improve' ? !prev || row.pct > prev.pct : goalGap <= 0;
  // 前年比（開始年は生成された前年の順位表）。未達でも大幅に向上していれば連続未達に数えず続投（据え置き）
  const prevWins = prev?.wins ?? row.wins;
  const prevRank = prev?.rank ?? row.rank;
  const winsDelta = row.wins - prevWins;
  const rankDelta = prevRank - row.rank;
  const retainedByImprovement = !achieved && (winsDelta >= OWNER.improvement.winsGain || rankDelta >= OWNER.improvement.rankGain);
  const misses = achieved ? 0 : retainedByImprovement ? state.owner.consecutiveMisses : state.owner.consecutiveMisses + 1;
  let statusAfter: OwnerEvaluation['statusAfter'] = 'playing';
  if (champion) statusAfter = 'cleared';
  // 最終年（5年目）は日本一以外すべて期限切れ扱い（解任より期限切れを優先）
  else if (state.year >= OWNER.maxYears) statusAfter = 'timeUp';
  else if ((opts.firingEnabled ?? OWNER.firingEnabled) && misses >= OWNER.fireAfterMisses) statusAfter = 'fired';
  return {
    year: state.year,
    goal,
    achieved,
    rank: row.rank,
    wins: row.wins,
    ties: row.ties ?? 0,
    losses: row.losses,
    pct: row.pct,
    debt,
    reached,
    goalGap,
    champion,
    statusAfter,
    consecutiveMisses: misses,
    prevWins,
    prevRank,
    winsDelta,
    rankDelta,
    retainedByImprovement,
    warning: !achieved && statusAfter === 'playing' && misses > 0,
  };
}

/** 収入モデル（簡易）：観客動員・グッズ・放映権・ポストシーズン。次年度予算の目標値を返す */
export function computeFinance(
  year: number,
  popularity: number,
  pct: number,
  reached: SeasonReach,
  budgetBefore: number,
  popularityBefore: number,
): FinanceReport {
  const f = OWNER.finance;
  const gate = Math.round(f.gateBase * (f.gatePopularityBase + (popularity / 100) * f.gatePopularitySlope) * (f.gatePctBase + pct * f.gatePctSlope));
  const goods = Math.round(f.goodsBase * (popularity / 100) * f.goodsPopularitySlope);
  const broadcast = f.broadcastBase;
  const sponsor = Math.round(f.sponsorBase + (popularity / 100) * f.sponsorPopularitySlope + pct * f.sponsorPctSlope);
  const concessions = Math.round(gate * f.concessionsPerGate);
  const fanClub = Math.round((popularity / 100) * f.fanClubSlope);
  const post =
    reached === 'champion' ? f.postseasonChampion : reached === 'japanSeries' ? f.postseasonJs : reached === 'missedPostseason' ? 0 : f.postseasonCs;
  const total = gate + goods + broadcast + sponsor + concessions + fanClub + post;
  // 予算は減らない（単調非減少）：収入から決まる目標予算は [下限, 上限] に収め、目標が現予算を上回るときだけ近づく。
  // 下限は基本 floorBase（約35億）、人気が著しく低いとき（lowPopularity 未満）は floorLow（30億）。上限は maxBudget（50億）。
  const floor = popularity < f.lowPopularity ? f.floorLow : f.floorBase;
  const target = clamp(total * f.budgetRatio, floor, Math.min(f.maxBudget, BUDGET.max));
  const next = Math.max(budgetBefore, Math.min(BUDGET.max, Math.round((budgetBefore + (target - budgetBefore) * f.smoothing) / 1000) * 1000));
  return {
    year,
    gate,
    goods,
    broadcast,
    sponsor,
    concessions,
    fanClub,
    postseason: post,
    total,
    budgetBefore,
    budgetAfter: next,
    popularityBefore,
    popularityAfter: popularity,
  };
}

/**
 * 人気の増減＝水準項（(勝率-0.5)×perPct）＋ポストシーズンの実績ボーナス＋前年比の勝率変化項。
 * 勝率が前年より上がれば上がり幅に応じて人気が大きく増え（最大 +maxUp。入場料・予算が増える）、悪化しても下がり幅は小さい（最大 -maxDown）。
 */
export function nextPopularity(current: number, pct: number, reached: SeasonReach, prevPct: number = pct): number {
  const p = OWNER.popularity;
  const delta = pct - prevPct;
  const change = delta >= 0 ? Math.min(p.maxUp, delta * p.changeSlopeUp) : Math.max(-p.maxDown, delta * p.changeSlopeDown);
  const bonus = reached === 'champion' ? p.championBonus : reached === 'japanSeries' ? p.jsBonus : reached === 'missedPostseason' ? 0 : p.csBonus;
  return clamp(Math.round(current + (pct - 0.5) * p.perPct + bonus + change), p.min, p.max);
}

export interface OwnerSettlement {
  state: GameState;
  evaluation: OwnerEvaluation;
  finance: FinanceReport;
}

/**
 * ポストシーズン後のオーナー評価と精算（入力 state は変更しない）：
 *   1. 目標の達成判定・連続未達数・ゲーム状態（cleared / fired / timeUp）
 *   2. プレイヤー球団の人気を成績で増減 → 収入モデルで翌年予算を更新（上限 BUDGET.max）
 *   3. 続行なら翌年の目標を提示（state.year はまだ進めない。年は advanceYear で進む）
 * すでにゲーム終了なら何もしない（evaluation は直近のものを返す）。
 */
export function settleOwner(
  state: GameState,
  season: SeasonResult,
  post: PostseasonResult,
  opts: { firingEnabled?: boolean } = {},
): OwnerSettlement {
  const ev = evaluateSeason(state, season, post, opts);
  const me = state.teams.find((t) => t.id === state.playerTeamId)!;
  const prevRow = state.lastSeasonRecords.find((r) => r.teamId === state.playerTeamId);
  const popularity = nextPopularity(me.popularity, ev.pct, ev.reached, prevRow?.pct ?? ev.pct);
  const finance = computeFinance(state.year, popularity, ev.pct, ev.reached, me.budget, me.popularity);
  const teams = state.teams.map((t) => (t.id === me.id ? { ...t, budget: finance.budgetAfter, popularity } : t));
  const playing = ev.statusAfter === 'playing';
  const owner: OwnerState = {
    status: ev.statusAfter,
    goal: playing ? goalForYear(state.year + 1) : state.owner.goal,
    consecutiveMisses: ev.consecutiveMisses,
    warning: ev.warning,
    history: [...state.owner.history, ev],
    finance: [...state.owner.finance, finance],
  };
  return { state: { ...state, teams, owner }, evaluation: ev, finance };
}
