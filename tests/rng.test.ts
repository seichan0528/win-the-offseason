import { describe, expect, it } from 'vitest';
import {
  chance, cloneRng, createRng, forkRng, nextFloat, nextInt, nextNormal, pick, pickWeighted,
  restoreRng, serializeRng, shuffle,
} from '../src/sim/rng';

const seq = (seed: string, n = 20) => {
  const r = createRng(seed);
  return Array.from({ length: n }, () => nextFloat(r));
};

describe('rng', () => {
  it('同一シードで同一列', () => expect(seq('A7K2')).toEqual(seq('A7K2')));
  it('異なるシードで異なる列', () => expect(seq('A7K2')).not.toEqual(seq('A7K3')));
  it('nextFloat は [0,1)', () => {
    const r = createRng('x');
    for (let i = 0; i < 10000; i++) {
      const v = nextFloat(r);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
  it('nextInt は範囲内で両端に届く', () => {
    const r = createRng('int');
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) seen.add(nextInt(r, 3, 6));
    expect([...seen].sort()).toEqual([3, 4, 5, 6]);
    expect(() => nextInt(r, 5, 4)).toThrow();
  });
  it('JSON経由で保存・復元すると続きが一致する', () => {
    const r = createRng('save');
    for (let i = 0; i < 7; i++) nextFloat(r);
    const restored = restoreRng(JSON.parse(JSON.stringify(serializeRng(r))));
    expect(Array.from({ length: 10 }, () => nextFloat(restored))).toEqual(
      Array.from({ length: 10 }, () => nextFloat(r)),
    );
  });
  it('cloneRng は元に影響しない', () => {
    const r = createRng('c');
    const c = cloneRng(r);
    nextFloat(c);
    expect(c.s).not.toBe(r.s);
  });
  it('nextNormal の平均・標準偏差が概ね正しい', () => {
    const r = createRng('n');
    const xs = Array.from({ length: 20000 }, () => nextNormal(r, 50, 10));
    const m = xs.reduce((a, b) => a + b, 0) / xs.length;
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
    expect(m).toBeGreaterThan(49.5);
    expect(m).toBeLessThan(50.5);
    expect(sd).toBeGreaterThan(9.5);
    expect(sd).toBeLessThan(10.5);
  });
  it('pick / pickWeighted', () => {
    const r = createRng('p');
    expect(['a', 'b']).toContain(pick(r, ['a', 'b']));
    expect(() => pick(r, [])).toThrow();
    const counts = { a: 0, b: 0, c: 0 };
    for (let i = 0; i < 6000; i++) {
      counts[pickWeighted(r, [{ value: 'a' as const, weight: 1 }, { value: 'b' as const, weight: 5 }, { value: 'c' as const, weight: 0 }])]++;
    }
    expect(counts.c).toBe(0);
    expect(counts.b).toBeGreaterThan(counts.a * 3);
    expect(() => pickWeighted(r, [{ value: 'x', weight: 0 }])).toThrow();
  });
  it('shuffle は順列で、元配列を変更しない', () => {
    const src = [1, 2, 3, 4, 5, 6, 7, 8];
    const out = shuffle(createRng('s'), src);
    expect(src).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect([...out].sort()).toEqual(src);
    expect(out).toEqual(shuffle(createRng('s'), src));
  });
  it('chance と forkRng', () => {
    const r = createRng('f');
    expect(chance(r, 0)).toBe(false);
    expect(chance(r, 1)).toBe(true);
    const a = forkRng(createRng('f'), 'draft');
    const b = forkRng(createRng('f'), 'fa');
    expect(a.s).not.toBe(b.s);
    expect(forkRng(createRng('f'), 'draft')).toEqual(a);
  });
});
