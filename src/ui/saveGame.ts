/**
 * セーブ（localStorage）。画面の切り替えのたびに自動で保存し、ページを再読み込みしても続きから再開できるようにする。
 * - 保存するのは「フロント」か「オフの各段階」だけ。シーズン経過・オーナー評価・結果の途中でリロードしたときは、
 *   シーズン開始前（フロント）から再開する（シーズンは乱数の状態が保存されているので、同じ結果が再現される）。
 * - 保存に失敗しても（容量超過・Artifact 内で localStorage が使えない等）ゲームは止めない。
 * - 形式が違う・壊れているセーブは使わない。sim のデータ構造を変えたら SAVE_VERSION を上げる。
 */
import type { Run } from './App';

export const SAVE_VERSION = 1;

/** セーブ機能を使うか（2026-12-06 ユーザー指示で一時停止中。true に戻すと再開） */
export const SAVE_ENABLED = false;
const KEY = 'zero-kara-nihonichi-save';

export type SavedScreen = 'home' | 'step';
export interface SaveData { v: number; screen: SavedScreen; run: Run }

export interface Storage { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

function defaultStorage(): Storage | null {
  if (!SAVE_ENABLED) return null;
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

const PHASES = ['summary', 'draft', 'release', 'fa', 'contracts', 'ready'];

/** セーブとして使えるか（最低限の形の検査）。使えなければ null */
export function validateSave(x: unknown): SaveData | null {
  const d = x as Partial<SaveData> | null;
  if (!d || d.v !== SAVE_VERSION || (d.screen !== 'home' && d.screen !== 'step') || !d.run) return null;
  const g = d.run.game as Partial<Run['game']> | undefined;
  if (!g || !Array.isArray(g.teams) || g.teams.length === 0 || typeof g.playerTeamId !== 'string' || !PHASES.includes(g.phase as string)) return null;
  if (!g.teams.some((t) => t.id === g.playerTeamId) || !g.owner || !g.rng) return null;
  if (!Array.isArray(d.run.retired) || !Array.isArray(d.run.expired)) return null;
  // 段階と画面の対応：'ready' に「段階の画面」はない
  const screen: SavedScreen = g.phase === 'ready' ? 'home' : d.screen;
  return { ...d, screen } as SaveData;
}

export function writeSave(run: Run, screen: SavedScreen, store: Storage | null = defaultStorage()): boolean {
  if (!store) return false;
  try {
    store.setItem(KEY, JSON.stringify({ v: SAVE_VERSION, screen, run } satisfies SaveData));
    return true;
  } catch {
    return false;
  }
}

export function readSave(store: Storage | null = defaultStorage()): SaveData | null {
  if (!store) return null;
  try {
    const raw = store.getItem(KEY);
    return raw ? validateSave(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function clearSave(store: Storage | null = defaultStorage()): void {
  try {
    store?.removeItem(KEY);
  } catch {
    /* 無視 */
  }
}
