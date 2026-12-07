import { describe, expect, it } from 'vitest';
import { DRAFT, SCOUTING, STARTING } from '../src/data/balance';
import { SCOUT_QUOTES } from '../src/data/scouting';
import { scoutingReport } from '../src/sim/scouting';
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

describe('ドラフト候補の分布（1ドラフト約100人）と寸評の一致', () => {
  const many = (opts: Parameters<typeof generateDraftCandidates>[2], n: number) =>
    Array.from({ length: n }, (_, i) => generateDraftCandidates(createRng(`dist${i}`), 1, opts).candidates);
  const count = (ds: ReturnType<typeof many>, f: (o: number) => boolean) => ds.reduce((s, d) => s + d.filter((p) => f(calcOverall(p))).length, 0) / ds.length;

  it('現在総合力：ランクS〜Aが5〜7人、ランクBが約20人。全員がランクD（45）以上。開始時は即戦力がさらに多い', () => {
    const normal = many({}, 120);
    const sa = count(normal, (o) => o >= 75);
    const b = count(normal, (o) => o >= 65 && o < 75);
    expect(sa).toBeGreaterThanOrEqual(5);
    expect(sa).toBeLessThanOrEqual(7.5);
    expect(b).toBeGreaterThan(16);
    expect(b).toBeLessThan(24);
    for (const d of normal) for (const p of d) expect(calcOverall(p)).toBeGreaterThanOrEqual(DRAFT.minOverall);
    const start = many({ tierBoost: STARTING.draftBoost }, 120);
    expect(count(start, (o) => o >= 75)).toBeGreaterThan(sa + 2);
    for (const d of start) for (const p of d) expect(calcOverall(p)).toBeGreaterThanOrEqual(DRAFT.minOverall);
  });
  it('寸評は将来の伸びと約60%一致する（伸びしろ大→「数年後が楽しみ」系、小→「完成度」「即戦力」系）。残りは見誤り', () => {
    const grow = new Set(SCOUT_QUOTES.growing.map((x) => `「${x}」`));
    let big = 0;
    let bigOk = 0;
    let small = 0;
    let smallOk = 0;
    for (const d of many({}, 60)) {
      for (const p of d) {
        if (p.gem || p.quickStudy) continue; // 原石・見るたびに上手くなる候補の文言は固定（別テスト）
        const gap = calcPotentialOverall(p) - calcOverall(p);
        const truth = gap >= SCOUTING.bigGap || (p.growthType === 'late' && gap >= SCOUTING.smallGap + 2) ? 'big' : gap <= SCOUTING.smallGap && p.growthType !== 'late' ? 'small' : 'mid';
        const g = grow.has(scoutingReport(p).quote);
        if (truth === 'big') {
          big++;
          if (g) bigOk++;
        } else if (truth === 'small') {
          small++;
          if (!g) smallOk++;
        }
      }
    }
    expect(big).toBeGreaterThan(300);
    expect(small).toBeGreaterThan(300);
    expect(bigOk / big).toBeGreaterThan(0.52);
    expect(bigOk / big).toBeLessThan(0.68);
    expect(smallOk / small).toBeGreaterThan(0.52);
    expect(smallOk / small).toBeLessThan(0.68);
  });
});
