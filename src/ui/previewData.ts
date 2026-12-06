/** 結果画面・シェア画像の確認用プレビューのデータ（sim で全自動に回した本物のデータ＋ランクの差し替え） */
import { generateLeague, startGame } from '../sim/team';
import type { GameState, OwnerEvaluation, SeasonReach } from '../sim/types';
import { playYear, type YearResult } from '../sim/year';
import { GM_RANKS, type GmRankKey } from './gmRank';

export const PREVIEW_KEYS = Object.keys(GM_RANKS) as GmRankKey[];

/** 数年を全自動で一瞬で回し、最後の年の結果（YearResult）と開始前の state を返す */
export function simulatePreview(seed: string, teamId: string, years = 5): { before: GameState; result: YearResult } {
  let state = startGame(generateLeague(seed), teamId);
  let before = state;
  let result: YearResult | null = null;
  for (let i = 0; i < years; i++) {
    before = state;
    result = playYear(state, { autoPlayerTeam: true, ignoreGameOver: true });
    state = result.state;
  }
  return { before, result: result as YearResult };
}

const REACH_ORDER: SeasonReach[] = ['missedPostseason', 'csFirst', 'csFinal', 'japanSeries', 'champion'];

/** 指定したGMランクの条件になるように、履歴・状態・最終年の評価を書き換えたコピーを返す */
export function applyRankKey(result: YearResult, key: GmRankKey): YearResult {
  const base = result.state.owner.history;
  const n = key.startsWith('win') ? Number(key.slice(3)) : key === 'fired' ? 2 : 5;
  const mk = (year: number, rank: number, reached: SeasonReach): OwnerEvaluation => {
    const src = (base[(year - 1) % Math.max(1, base.length)] ?? result.evaluation) as OwnerEvaluation;
    const wins = Math.max(45, 95 - rank * 7);
    return { ...src, year, rank, reached, wins, losses: 143 - wins, ties: 0, champion: reached === 'champion', achieved: REACH_ORDER.indexOf(reached) >= 1 || rank <= 3 };
  };
  const history: OwnerEvaluation[] = [];
  for (let y = 1; y <= n; y++) {
    const last = y === n;
    let rank = 6;
    let reached: SeasonReach = 'missedPostseason';
    if (key.startsWith('win')) { if (last) { rank = 1; reached = 'champion'; } }
    else if (key === 'jsLost') { if (last) { rank = 1; reached = 'japanSeries'; } }
    else if (key === 'aClassCs') { if (last) { rank = 3; reached = 'csFinal'; } }
    else if (key === 'flash') { rank = y === 2 ? 3 : last ? 4 : 5; }
    else if (key === 'backToStart') { rank = y === 2 ? 3 : last ? 6 : 5; }
    else if (key === 'neverA') { rank = 5; }
    else if (key === 'fired') { rank = 6; }
    history.push(mk(y, rank, reached));
  }
  const status = key.startsWith('win') ? 'cleared' : key === 'fired' ? 'fired' : 'timeUp';
  const lastEv = history[history.length - 1] as OwnerEvaluation;
  return {
    ...result,
    evaluation: lastEv,
    state: { ...result.state, owner: { ...result.state.owner, status, history } },
  };
}
