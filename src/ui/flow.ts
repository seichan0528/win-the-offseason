/**
 * オフの遷移（UI の画面遷移と同じ順序で sim API を呼ぶ純粋関数）。
 * summary → draft → release → fa → contracts → ready。テストからも使う。
 */
import { autoRenewPlayerTeam } from '../sim/contracts';
import { finishDraft, type DraftState } from '../sim/draftFlow';
import { openFaMarket } from '../sim/fa';
import { advanceToDraft, finishFaPhase, finishOffseason, finishRelease } from '../sim/offseasonFlow';
import type { Retirement, ExpiredContract } from '../sim/offseason';
import type { GameState, PoolEntry, SeasonResult } from '../sim/types';

export interface ReleaseEntry { retired: Retirement[]; expired: ExpiredContract[] }

/** シーズンのまとめ → ドラフト */
export function enterDraft(g: GameState): { game: GameState } & ReleaseEntry {
  const r = advanceToDraft(g);
  return { game: r.state, retired: r.retired, expired: r.expiredContracts };
}

/** ドラフト → 戦力外 */
export function enterRelease(d: DraftState): GameState {
  return finishDraft(d);
}

/** 戦力外 → FA市場を開く（auto: 自球団もおまかせで戦力外を決める） */
export function enterFa(g: GameState, auto = false): { game: GameState; released: PoolEntry[] } {
  const r = finishRelease(g, { autoPlayerTeam: auto });
  if (r.ok === false) return { game: g, released: [] }; // 支配下が70人超（r.blockers に理由）
  return { game: openFaMarket(r.state, {}), released: r.released };
}

/** FA・自由契約 → 契約更改（auto: 自球団の入札・契約更改もおまかせ） */
export function enterContracts(g: GameState, auto = false) {
  return finishFaPhase(g, { autoPlayerTeam: auto });
}

/** 契約更改 → 次のシーズン。未処理の契約満了者がいれば ok=false */
export function enterReady(g: GameState, season?: SeasonResult, auto = false) {
  const base = auto ? autoRenewPlayerTeam(g, season).state : g;
  return finishOffseason(base, auto ? { autoPlayerTeam: true } : {});
}
