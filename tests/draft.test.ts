import { describe, expect, it } from 'vitest';
import { DRAFT } from '../src/data/balance';
import { allocateCounts, generateDraftCandidates } from '../src/sim/draft';
import { calcOverall, calcPotentialOverall } from '../src/sim/player';
import { createRng } from '../src/sim/rng';

describe('generateDraftCandidates', () => {
  it('約100人で、全員に階層があり、アマ出身のみ。IDが連番で一意', () => {
    const { candidates, nextPlayerId } = generateDraftCandidates(createRng('d1'), 1000);
    expect(candidates).toHaveLength(DRAFT.candidateCount);
    expect(candidates.filter((p) => p.origin === 'pro')).toHaveLength(0);
    expect(candidates.every((p) => p.draftTier !== undefined)).toBe(true);
    expect(new Set(candidates.map((p) => p.id)).size).toBe(100);
    expect(nextPlayerId).toBe(1100);
  });
  it('件数指定・端数配分でも合計が一致', () => {
    const a = allocateCounts(37, DRAFT.originWeights);
    expect(Object.values(a).reduce((x, y) => x + y, 0)).toBe(37);
    expect(generateDraftCandidates(createRng('d2'), 1, { count: 37 }).candidates).toHaveLength(37);
  });
  it('同一シードで再現、異なるシードで異なる', () => {
    const f = (s: string) => generateDraftCandidates(createRng(s), 1).candidates;
    expect(f('a')).toEqual(f('a'));
    expect(f('a')).not.toEqual(f('b'));
  });
  it('候補は支配下扱いの未契約新人で、年齢が出身の範囲内', () => {
    for (const p of generateDraftCandidates(createRng('d3'), 1).candidates) {
      expect(p.age).toBeGreaterThanOrEqual(18);
      expect(p.age).toBeLessThanOrEqual(26);
      expect(p.faRights.acquired).toBe(false);
    }
  });
});

describe('ドラフト候補の階層（SS/S/A/B/C）', () => {
  const pool = Array.from({ length: 300 }, (_, i) => generateDraftCandidates(createRng(`t${i}`), 1).candidates).flat();
  const tier = (t: string) => pool.filter((p) => p.draftTier === t);
  it('階層の潜在・現在総合力の平均が設定レンジの中央付近（能力ごとのばらつきがあるので個々はレンジ外もある）', () => {
    for (const t of ['SS', 'S', 'A', 'B', 'C'] as const) {
      const cfg = DRAFT.tiers[t];
      const ps = tier(t);
      const mean = (f: (p: (typeof pool)[number]) => number) => ps.reduce((x, p) => x + f(p), 0) / ps.length;
      expect(Math.abs(mean(calcPotentialOverall) - (cfg.potential[0] + cfg.potential[1]) / 2)).toBeLessThan(4);
      expect(Math.abs(mean(calcOverall) - (cfg.current[0] + cfg.current[1]) / 2)).toBeLessThan(4);
      for (const p of ps) expect(calcOverall(p)).toBeLessThanOrEqual(calcPotentialOverall(p) + 0.5);
    }
  });
  it('階層の出現数：C が最多、SS は稀（1ドラフトあたり平均 約0.25人）。上位階層ほど現在・潜在が高い', () => {
    const n = 300;
    const per = (t: string) => tier(t).length / n;
    expect(per('SS')).toBeLessThan(1);
    expect(per('S')).toBeGreaterThan(2);
    expect(per('S')).toBeLessThan(7);
    expect(per('C')).toBeGreaterThan(per('B'));
    const m = (t: string, f: (p: (typeof pool)[number]) => number) => tier(t).reduce((a, p) => a + f(p), 0) / tier(t).length;
    expect(m('S', calcOverall)).toBeGreaterThan(m('A', calcOverall));
    expect(m('A', calcOverall)).toBeGreaterThan(m('B', calcOverall));
    expect(m('B', calcPotentialOverall)).toBeGreaterThan(m('C', calcPotentialOverall));
    // B は素材型（現在は低く、伸びしろ大）
    expect(m('B', calcPotentialOverall) - m('B', calcOverall)).toBeGreaterThan(m('S', calcPotentialOverall) - m('S', calcOverall));
  });
  it('SS は1年目から一軍トップクラスの現在能力（ほとんどの球団の主力より上）', () => {
    for (const p of tier('SS')) expect(calcOverall(p)).toBeGreaterThanOrEqual(68);
  });
});
