/**
 * シード付き乱数（mulberry32）。
 * 状態は `{ s: number }` のプレーンオブジェクトで、JSON.stringify でそのままセーブできる。
 * 関数は state を「進めて」値を返す（呼び出し側が所有する状態を更新する）。
 * 分岐させたい場合は cloneRng / forkRng を使う。
 */

export interface RngState {
  /** uint32 */
  s: number;
}

/** 文字列を uint32 にハッシュ（xmur3 風 / FNV-1a + 最終混合） */
export function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/** 文字列シード（例 "A7K2"）または数値から初期化 */
export function createRng(seed: string | number): RngState {
  const s = typeof seed === 'string' ? hashString(seed) : seed >>> 0;
  return { s };
}

export function cloneRng(rng: RngState): RngState {
  return { s: rng.s };
}

/** 保存用（プレーン数値）。復元は restoreRng */
export function serializeRng(rng: RngState): RngState {
  return { s: rng.s >>> 0 };
}

export function restoreRng(data: RngState): RngState {
  return { s: data.s >>> 0 };
}

/** [0, 1) の float。state を1歩進める */
export function nextFloat(rng: RngState): number {
  rng.s = (rng.s + 0x6d2b79f5) >>> 0;
  let t = rng.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** [min, max] の整数（両端含む） */
export function nextInt(rng: RngState, min: number, max: number): number {
  if (max < min) throw new RangeError(`nextInt: max(${max}) < min(${min})`);
  return min + Math.floor(nextFloat(rng) * (max - min + 1));
}

/** [min, max) の float */
export function nextRange(rng: RngState, min: number, max: number): number {
  return min + nextFloat(rng) * (max - min);
}

/** 確率 p で true */
export function chance(rng: RngState, p: number): boolean {
  return nextFloat(rng) < p;
}

/** 正規分布（Box-Muller）。常に2回消費するので再現性が読みやすい */
export function nextNormal(rng: RngState, mean = 0, sd = 1): number {
  const u1 = 1 - nextFloat(rng); // (0,1]
  const u2 = nextFloat(rng);
  return mean + sd * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

export function pick<T>(rng: RngState, items: readonly T[]): T {
  if (items.length === 0) throw new RangeError('pick: empty array');
  return items[Math.floor(nextFloat(rng) * items.length)] as T;
}

/** 重み付き選択。weight は 0 以上。合計 0 はエラー */
export function pickWeighted<T>(
  rng: RngState,
  entries: readonly { readonly value: T; readonly weight: number }[],
): T {
  let total = 0;
  for (const e of entries) {
    if (e.weight < 0) throw new RangeError('pickWeighted: negative weight');
    total += e.weight;
  }
  if (total <= 0) throw new RangeError('pickWeighted: total weight is 0');
  let r = nextFloat(rng) * total;
  for (const e of entries) {
    if (r < e.weight) return e.value;
    r -= e.weight;
  }
  return entries[entries.length - 1]!.value;
}

/** Fisher-Yates。元配列は変更せず新しい配列を返す */
export function shuffle<T>(rng: RngState, items: readonly T[]): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = nextInt(rng, 0, i);
    const tmp = a[i] as T;
    a[i] = a[j] as T;
    a[j] = tmp;
  }
  return a;
}

/** 親の状態を1回消費して、独立した子ストリームを作る（機能ごとに乱数列を分離したい場合用） */
export function forkRng(rng: RngState, label = ''): RngState {
  const base = Math.floor(nextFloat(rng) * 4294967296);
  return { s: (base ^ hashString(label)) >>> 0 };
}
