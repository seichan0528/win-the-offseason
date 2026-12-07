import type { GameState } from '../sim/types';
import type { YearResult } from '../sim/year';
import { renderResultCard, renderResultCardLandscape } from './shareImage';

/** 結果画像（縦・横）の生成を、結果画面を開く前に始めておくためのキャッシュ（結果ごとに1回だけ生成） */
const cache = new WeakMap<object, { tall: Promise<Blob>; wide: Promise<Blob> }>();

export function prepareResultImages(before: GameState, result: YearResult): { tall: Promise<Blob>; wide: Promise<Blob> } {
  let c = cache.get(result);
  if (!c) {
    c = { tall: renderResultCard(before, result), wide: renderResultCardLandscape(before, result) };
    c.tall.catch(() => undefined);
    c.wide.catch(() => undefined);
    cache.set(result, c);
  }
  return c;
}
