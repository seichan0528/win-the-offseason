import { describe, expect, it } from 'vitest';
import { calcOverall, generatePlayer } from '../src/sim/player';
import { applyAnnualGrowth, growPlayer } from '../src/sim/growth';
import { createRng } from '../src/sim/rng';
import { cpuMsBest, newGame, machineSlowdown } from './helpers';
import type { GrowthType, Player } from '../src/sim/types';

function many(age: number, growthType: GrowthType | undefined, n = 400): Player[] {
  const rng = createRng(`g${age}${growthType}`);
  const out: Player[] = [];
  while (out.length < n) {
    const p = generatePlayer(rng, { id: `x${out.length}`, origin: 'pro', age });
    if (!growthType || p.growthType === growthType) out.push(p);
  }
  return out;
}
const meanDelta = (ps: Player[]) => {
  const rng = createRng('grow');
  return ps.reduce((s, p) => s + calcOverall(growPlayer(p, rng)) - calcOverall(p), 0) / ps.length;
};

describe('growPlayer', () => {
  it('年齢+1、能力は1〜潜在の範囲、入力は不変', () => {
    const rng = createRng('gp');
    for (const age of [18, 22, 26, 30, 35]) {
      for (const p of many(age, undefined, 100)) {
        const before = JSON.stringify(p);
        const q = growPlayer(p, rng);
        expect(JSON.stringify(p)).toBe(before);
        expect(q.age).toBe(age + 1);
        for (const k of Object.keys(q.abilities)) {
          const v = (q.abilities as unknown as Record<string, number>)[k]!;
          const pot = (q.potential as unknown as Record<string, number>)[k]!;
          expect(v).toBeGreaterThanOrEqual(1);
          expect(v).toBeLessThanOrEqual(pot);
          expect(Number.isInteger(v)).toBe(true);
        }
        expect(q.potential).toEqual(p.potential);
      }
    }
  });
  it('若手は伸び、高齢は衰える', () => {
    expect(meanDelta(many(19, undefined))).toBeGreaterThan(2);
    expect(meanDelta(many(36, undefined))).toBeLessThan(-1.5);
  });
  it('成長型：25歳→26歳で晩成は早熟より伸びる／33歳→34歳で早熟は晩成より衰える', () => {
    expect(meanDelta(many(25, 'late'))).toBeGreaterThan(meanDelta(many(25, 'early')));
    expect(meanDelta(many(33, 'early'))).toBeLessThan(meanDelta(many(33, 'late')));
  });
  it('同一シードで再現、異なるシードで異なる', () => {
    const p = many(20, undefined, 1)[0]!;
    expect(growPlayer(p, createRng('s'))).toEqual(growPlayer(p, createRng('s')));
    const ps = many(20, undefined, 30);
    const run = (s: string) => ps.map((x) => growPlayer(x, createRng(s)));
    expect(run('s')).not.toEqual(run('t'));
  });
  it('育成方針の口（現状は倍率1で結果不変）', () => {
    const p = many(20, undefined, 1)[0]!;
    expect(growPlayer(p, createRng('s'), { policy: 'batting' })).toEqual(growPlayer(p, createRng('s')));
  });
});

describe('applyAnnualGrowth', () => {
  it('年度+1、全選手の年齢+1、入力 state 不変、再現性', () => {
    const g = newGame('ag');
    const snap = JSON.stringify(g);
    const g2 = applyAnnualGrowth(g);
    expect(JSON.stringify(g)).toBe(snap);
    expect(g2.year).toBe(2);
    expect(g2.rng.s).not.toBe(g.rng.s);
    for (let i = 0; i < g.teams.length; i++) {
      g.teams[i]!.players.forEach((p, j) => expect(g2.teams[i]!.players[j]!.age).toBe(p.age + 1));
    }
    expect(applyAnnualGrowth(g)).toEqual(g2);
  });
  it('速度：全12球団の成長処理が50ms以内', () => {
    const g = newGame('sp');
    applyAnnualGrowth(g);
    const ms = cpuMsBest(() => applyAnnualGrowth(g));
    console.log(`applyAnnualGrowth: ${ms.toFixed(1)}ms`);
    expect(ms).toBeLessThan(50 * machineSlowdown());
  });
});
