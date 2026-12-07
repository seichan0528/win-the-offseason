import { POSTSEASON_EXP } from '../data/balance';
import { applySeasonCareerHighs } from './career';
import { applyPostseasonExperience, experienceMap } from './experience';
import { simulatePostseason } from './postseason';
import type { ContractPhaseResult } from './contracts';
import type { OffseasonResult } from './offseason';
import type { GrowthOptions } from './growth';
import { openFaMarket, type FaResolveResult } from './fa';
import { runAutoDraft, type DraftState } from './draftFlow';
import { advanceToDraft, finishFaPhase, finishOffseason, finishRelease } from './offseasonFlow';
import { applyAutoConvert } from './convert';
import { cloneRng } from './rng';
import { applyServiceDays, simulateSeason } from './season';
import { settleOwner } from './owner';
import type { FinanceReport, GameState, OwnerEvaluation, PostseasonResult, SeasonResult } from './types';

export interface SeasonPlayResult {
  /** オーナー評価（playSeason 内で精算済み。state は予算・人気・オーナー状態が更新されている） */
  evaluation: OwnerEvaluation;
  finance: FinanceReport;
  /** シーズン・ポストシーズン後（年度は据え置き、phase='summary'）。一軍登録日数のみ更新済み */
  state: GameState;
  season: SeasonResult;
  postseason: PostseasonResult;
}

/**
 * シーズン + ポストシーズンを進める（年度は進めない）。
 * 順序：ペナントレース → 個人成績 → CS・日本シリーズ → 一軍登録日数の加算 → オーナー評価と精算（人気・予算・解任判定）。
 * この時点では引退・契約消化・成長は行わない（advanceToDraft / finishOffseason。offseasonFlow.ts の流れ）。
 */
export function playSeason(input: GameState): SeasonPlayResult {
  const state = applyAutoConvert(input); // シーズン開始時の自動コンバート（全球団共通。一軍選出の前）
  const rng = cloneRng(state.rng);
  const season = simulateSeason(state.teams, state.year, rng);
  const postseason = simulatePostseason(season, rng, POSTSEASON_EXP.enabled ? experienceMap(state.teams) : undefined); // 短期決戦の経験の差が勝率に効く（停止中は補正なし）
  const teams = applyPostseasonExperience(applySeasonCareerHighs(applyServiceDays(state.teams, season), season.batting, season.pitching, season.year, season.farmBatting, season.farmPitching), postseason);
  const lastSeasonStats = { year: season.year, batting: season.batting, pitching: season.pitching, farmBatting: season.farmBatting, farmPitching: season.farmPitching, absences: season.absences, mvp: [season.awards.east.mvp, season.awards.west.mvp].filter((x): x is string => !!x) };
  const settled = settleOwner({ ...state, teams, rng: { s: rng.s }, lastSeasonStats }, season, postseason);
  return { state: { ...settled.state, lastSeasonRecords: season.final, phase: 'summary' }, season, postseason, evaluation: settled.evaluation, finance: settled.finance };
}

export interface YearResult extends SeasonPlayResult {
  /** ゲーム終了（cleared / timeUp）のときはオフ処理を行わず省略。手動（autoPlayerTeam なし）のときも省略（phase='summary' で止まる） */
  offseason?: OffseasonResult;
  contracts?: ContractPhaseResult;
  /** FA の結果（autoPlayerTeam のときだけ） */
  fa?: FaResolveResult;
  /** autoPlayerTeam のときだけ実施（プレイヤーが操作する場合は UI が startDraft から進める） */
  draft?: DraftState;
}

/**
 * 1年分の全自動（おまかせ）。新しい順序：
 *   シーズン → ポストシーズン → オーナー評価（playSeason）→ 引退・契約消化（advanceToDraft）
 *   → ドラフト（runAutoDraft。ウェーバー順は今季成績）→ 戦力外（finishRelease）→ FA宣言・入札・確定（openFaMarket / finishFaPhase：AIのプール獲得・契約更改を含む）
 *   → 成長・加齢（finishOffseason）。戻り値の state は次のシーズンの開始時点（phase='ready'）。
 * autoPlayerTeam でないときは playSeason の結果（phase='summary'）で止まる。以降は UI が各段階の関数で進める
 * （advanceToDraft → startDraft… → finishDraft → releasePlayer / releaseToDevelopment → finishRelease → openFaMarket → submitFaOffer/signFromPool → finishFaPhase → renewPlayer… → finishOffseason）。
 * ゲーム終了（cleared / timeUp）ならオフ処理には進まない（ignoreGameOver は分析・テスト用）。
 */
export function playYear(state: GameState, opts: GrowthOptions & { autoPlayerTeam?: boolean; ignoreGameOver?: boolean } = {}): YearResult {
  const played = playSeason(state);
  if (played.state.owner.status !== 'playing' && !opts.ignoreGameOver) return { ...played };
  if (!opts.autoPlayerTeam) return { ...played };
  const auto = { autoPlayerTeam: true };
  const adv = advanceToDraft(played.state);
  const drafted = runAutoDraft(adv.state, played.season);
  const rel = finishRelease(drafted.state, auto);
  const opened = openFaMarket(rel.state, auto);
  const fa = finishFaPhase(opened, auto);
  const fin = finishOffseason(fa.state, { ...opts, autoPlayerTeam: true });
  return {
    ...played,
    state: fin.state,
    offseason: { state: adv.state, retired: adv.retired, expiredContracts: adv.expiredContracts },
    contracts: {
      state: fin.state,
      renewed: fa.renewed,
      released: [...rel.released, ...fa.released],
      signings: fa.poolSignings,
      poolRetired: fin.poolRetired,
    },
    fa: fa.fa,
    draft: drafted.draft,
  };
}

export { offseasonReady, type OffseasonBlocker, type OffseasonReadiness, type OffseasonStep } from './offseasonFlow';
