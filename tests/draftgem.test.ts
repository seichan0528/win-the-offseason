import { describe, expect, it } from 'vitest';
import { DRAFT } from '../src/data/balance';
import { SCOUT_QUOTES, SCOUT_SPECIAL } from '../src/data/scouting';
import { generateDraftCandidates } from '../src/sim/draft';
import { growPlayer } from '../src/sim/growth';
import { calcOverall, calcPotentialOverall, playerRank } from '../src/sim/player';
import { createRng } from '../src/sim/rng';
import { scoutingReport } from '../src/sim/scouting';
import type { Player } from '../src/sim/types';

function pool(n: number): Player[] {
  const out: Player[] = [];
  for (let i = 0; i < n; i++) out.push(...generateDraftCandidates(createRng(`gem-${i}`), 1).candidates);
  return out;
}
const all = pool(60);
const gems = all.filter((p) => p.gem);
const potRank = (p: Player): string => playerRank({ ...p, abilities: p.potential } as Player);

describe('原石（低い現在・高い潜在）', () => {
  it('現在ランクDの素材型の一部が原石になり、潜在はS5%/A25%/B70%程度', () => {
    expect(gems.length).toBeGreaterThan(100);
    const share = (r: string): number => gems.filter((p) => potRank(p) === r).length / gems.length;
    expect(share('S')).toBeGreaterThan(0.02);
    expect(share('S')).toBeLessThan(0.09);
    expect(share('A')).toBeGreaterThan(0.18);
    expect(share('A')).toBeLessThan(0.33);
    expect(share('B')).toBeGreaterThan(0.6);
    expect(share('B')).toBeLessThan(0.8);
    for (const p of gems) {
      expect(DRAFT.gem.tiers).toContain(p.draftTier);
      expect(calcOverall(p)).toBeLessThan(66); // 現在は低い（ランクD〜C。生成のぶれを含む）
      expect(calcPotentialOverall(p)).toBeGreaterThanOrEqual(63);
    }
  });
  it('原石のスカウト評は素材を褒める文言（または quickStudy の文言）。原石以外には素材系の文言は付かない', () => {
    for (const p of gems) {
      const q = scoutingReport(p).quote.replace(/[「」]/g, '');
      expect([...SCOUT_QUOTES.gem, ...SCOUT_QUOTES.quick]).toContain(q);
    }
    for (const p of all.filter((x) => !x.gem)) {
      const q = scoutingReport(p).quote.replace(/[「」]/g, '');
      expect(SCOUT_QUOTES.gem as readonly string[]).not.toContain(q);
    }
  });
});

describe('何かを持っている（special）', () => {
  it('文言は special の候補だけ。special の潜在は S10/A30/B60、それ以外の原石は S5/A25/B70', () => {
    const sp = gems.filter((p) => p.special);
    const rest = gems.filter((p) => !p.special);
    expect(sp.length).toBeGreaterThan(40);
    for (const p of all) expect(scoutingReport(p).traits.includes(SCOUT_SPECIAL)).toBe(!!p.special);
    for (const p of sp) expect(p.gem).toBe(true);
    const share = (xs: Player[], r: string): number => xs.filter((p) => potRank(p) === r).length / xs.length;
    expect(share(sp, 'S')).toBeGreaterThan(0.04);
    expect(share(sp, 'S')).toBeLessThan(0.18);
    expect(share(sp, 'A')).toBeGreaterThan(0.2);
    expect(share(sp, 'A')).toBeLessThan(0.42);
    expect(share(sp, 'B')).toBeGreaterThan(0.5);
    expect(share(sp, 'B')).toBeLessThan(0.72);
    expect(share(sp, 'S')).toBeGreaterThan(share(rest, 'S'));
  });
});

describe('見るたびに上手くなる（quickStudy）', () => {
  it('文言と quickStudy は必ず一致する', () => {
    expect(all.some((p) => p.quickStudy)).toBe(true);
    for (const p of all) {
      const q = scoutingReport(p).quote.replace(/[「」]/g, '');
      expect(q === SCOUT_QUOTES.quick[0]).toBe(!!p.quickStudy);
    }
  });
  it('quickStudy は入団後すぐ速く伸びる（平均）。3年を過ぎると通常', () => {
    const base = all.filter((p) => p.quickStudy && !p.hiddenCeiling).slice(0, 80);
    const sum = (mk: (p: Player) => Player): number => {
      let t = 0;
      base.forEach((p, i) => {
        const rng = createRng(`g-${i}`);
        t += calcOverall(growPlayer(mk(p), rng)) - calcOverall(p);
      });
      return t / base.length;
    };
    const quick = sum((p) => ({ ...p, proYears: 1 }));
    const plain = sum((p) => { const { quickStudy: _q, ...r } = p; void _q; return { ...r, proYears: 1 } as Player; });
    expect(quick).toBeGreaterThan(plain);
    const late = sum((p) => ({ ...p, proYears: 5 }));
    const latePlain = sum((p) => { const { quickStudy: _q, ...r } = p; void _q; return { ...r, proYears: 5 } as Player; });
    expect(late).toBeCloseTo(latePlain, 6);
  });
  it('決定的', () => {
    expect(JSON.stringify(generateDraftCandidates(createRng('d1'), 1))).toBe(JSON.stringify(generateDraftCandidates(createRng('d1'), 1)));
  });
});
