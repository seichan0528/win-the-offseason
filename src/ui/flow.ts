/**
 * オフの遷移（UI の画面遷移と同じ順序で sim API を呼ぶ純粋関数）。
 * summary → release → draft → fa → contracts → ready。テストからも使う。
 */
import { autoRenewPlayerTeam } from '../sim/contracts';
import { finishDraft, type DraftState } from '../sim/draftFlow';
import { openFaMarket } from '../sim/fa';
import { advanceToRelease, finishFaPhase, finishOffseason, finishRelease } from '../sim/offseasonFlow';
import type { Retirement, ExpiredContract } from '../sim/offseason';
import type { GameState, PoolEntry, SeasonResult } from '../sim/types';

export interface ReleaseEntry { retired: Retirement[]; expired: ExpiredContract[] }

/** シーズンのまとめ → 戦力外 */
export function enterRelease(g: GameState): { game: GameState } & ReleaseEntry {
  const r = advanceToRelease(g);
  return { game: r.state, retired: r.retired, expired: r.expiredContracts };
}

/** 戦力外 → ドラフト（auto: 自球団もおまかせで戦力外を決める） */
export function enterDraft(g: GameState, auto = false): { game: GameState; released: PoolEntry[] } {
  const r = finishRelease(g, { autoPlayerTeam: auto });
  return { game: r.state, released: r.released };
}

/** ドラフト → FA市場を開く */
export function enterFa(d: DraftState): GameState {
  return openFaMarket(finishDraft(d), {});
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
