import { describe, expect, it } from 'vitest';
import { DEVELOPMENT, ORIGIN_CONFIG, RANK_THRESHOLDS } from '../src/data/balance';
import { calcOverall, calcPotentialOverall, countsTowardRosterLimit, generatePlayer, generatePlayers, marketSalary, rankFromOverall } from '../src/sim/player';
import { createRng } from '../src/sim/rng';
import type { AgeOrigin, Player } from '../src/sim/types';

const ORIGINS: AgeOrigin[] = ['highschool', 'university', 'corporate', 'independent', 'pro'];

function abilityValues(p: Player): number[] {
  return Object.values(p.abilities);
}

describe('generatePlayer', () => {
  it('同一シードで完全再現', () => {
    const a = generatePlayers(createRng('A7K2'), 100, { idPrefix: 'p', origin: 'pro' });
    const b = generatePlayers(createRng('A7K2'), 100, { idPrefix: 'p', origin: 'pro' });
    expect(a).toEqual(b);
  });
  it('異なるシードで結果が異なる', () => {
    const a = generatePlayers(createRng('A7K2'), 30, { idPrefix: 'p', origin: 'pro' });
    const b = generatePlayers(createRng('B8L3'), 30, { idPrefix: 'p', origin: 'pro' });
    expect(a).not.toEqual(b);
  });
  it('能力・潜在・契約・年齢が範囲内（全出身）', () => {
    const rng = createRng('range');
    for (const origin of ORIGINS) {
      const cfg = ORIGIN_CONFIG[origin];
      for (let i = 0; i < 500; i++) {
        const p = generatePlayer(rng, { id: `x${i}`, origin });
        for (const v of abilityValues(p)) {
          expect(Number.isInteger(v)).toBe(true);
          expect(v).toBeGreaterThanOrEqual(1);
          expect(v).toBeLessThanOrEqual(100);
        }
        for (const k of Object.keys(p.abilities)) {
          const cur = (p.abilities as unknown as Record<string, number>)[k]!;
          const pot = (p.potential as unknown as Record<string, number>)[k]!;
          expect(cur).toBeLessThanOrEqual(pot);
          expect(pot).toBeLessThanOrEqual(100);
        }
        expect(calcPotentialOverall(p)).toBeGreaterThanOrEqual(calcOverall(p));
        expect(p.age).toBeGreaterThanOrEqual(cfg.ageMin);
        expect(p.age).toBeLessThanOrEqual(cfg.ageMax);
        expect(p.contract.yearsLeft).toBeGreaterThanOrEqual(cfg.contractYearsMin);
        expect(p.contract.yearsLeft).toBeLessThanOrEqual(cfg.contractYearsMax);
        expect(p.contract.salary).toBeGreaterThanOrEqual(440);
        expect(p.name.family.length).toBeGreaterThan(0);
        if (p.kind === 'pitcher') expect(p.position).toBe('P');
        else expect(p.position).not.toBe('P');
      }
    }
  });
  it('kind / age 指定が効く', () => {
    const rng = createRng('opt');
    const p = generatePlayer(rng, { id: 'a', origin: 'pro', kind: 'pitcher', age: 33 });
    expect(p.kind).toBe('pitcher');
    expect(p.age).toBe(33);
  });
  it('アマ出身は FA 権なし、プロ高年齢は FA 権取得者が出る', () => {
    const rng = createRng('fa');
    expect(generatePlayer(rng, { id: 'h', origin: 'highschool' }).faRights).toEqual({ serviceDays: 0, acquired: false });
    const vets = Array.from({ length: 200 }, (_, i) => generatePlayer(rng, { id: `v${i}`, origin: 'pro', age: 36 }));
    expect(vets.some((p) => p.faRights.acquired)).toBe(true);
  });
  it('高校生は平均して現在値が潜在より低い / 総合力が高いほど年俸が高い傾向', () => {
    const rng = createRng('trend');
    const hs = Array.from({ length: 300 }, (_, i) => generatePlayer(rng, { id: `h${i}`, origin: 'highschool' }));
    const gap = hs.reduce((s, p) => s + (calcPotentialOverall(p) - calcOverall(p)), 0) / hs.length;
    expect(gap).toBeGreaterThan(8);
    const pros = Array.from({ length: 500 }, (_, i) => generatePlayer(rng, { id: `p${i}`, origin: 'pro' }));
    const top = pros.filter((p) => calcOverall(p) >= 70);
    const low = pros.filter((p) => calcOverall(p) < 45);
    const avg = (xs: Player[]) => xs.reduce((s, p) => s + p.contract.salary, 0) / xs.length;
    expect(avg(top)).toBeGreaterThan(avg(low));
  });
});

describe('rankFromOverall', () => {
  it('境界値', () => {
    for (const { rank, min } of RANK_THRESHOLDS) {
      expect(rankFromOverall(min)).toBe(rank);
    }
    expect(rankFromOverall(84.99)).toBe('A');
    expect(rankFromOverall(85)).toBe('S');
    expect(rankFromOverall(100)).toBe('S');
    expect(rankFromOverall(24.99)).toBe('G');
    expect(rankFromOverall(0)).toBe('G');
  });
});

describe('marketSalary', () => {
  it('単調増加で上下限内', () => {
    let prev = 0;
    for (let o = 0; o <= 100; o += 5) {
      const s = marketSalary(o);
      expect(s).toBeGreaterThanOrEqual(prev);
      expect(s).toBeGreaterThanOrEqual(440);
      expect(s).toBeLessThanOrEqual(60000);
      prev = s;
    }
  });
});

describe('育成・能力別潜在・投手役割', () => {
  it('育成選手は年俸が範囲内で枠カウント対象外、FA権なし', () => {
    const rng = createRng('dev');
    for (const origin of ORIGINS) {
      for (let i = 0; i < 200; i++) {
        const p = generatePlayer(rng, { id: `d${i}`, origin, squad: 'development' });
        expect(p.squad).toBe('development');
        expect(countsTowardRosterLimit(p)).toBe(false);
        expect(p.contract.salary).toBeGreaterThanOrEqual(DEVELOPMENT.minSalary);
        expect(p.contract.salary).toBeLessThanOrEqual(DEVELOPMENT.maxSalary);
        expect(p.faRights.acquired).toBe(false);
      }
    }
    const reg = generatePlayer(rng, { id: 'r', origin: 'pro' });
    expect(reg.squad).toBe('regular');
    expect(countsTowardRosterLimit(reg)).toBe(true);
  });
  it('育成の年俸は同条件の支配下より平均して安い', () => {
    const avg = (squad: 'regular' | 'development') => {
      const ps = generatePlayers(createRng('cmp'), 400, { idPrefix: 'p', origin: 'pro', squad });
      return ps.reduce((s, p) => s + p.contract.salary, 0) / ps.length;
    };
    expect(avg('development')).toBeLessThan(avg('regular'));
  });
  it('育成生成も同一シードで再現', () => {
    const f = () => generatePlayers(createRng('dv'), 50, { idPrefix: 'p', origin: 'highschool', squad: 'development' });
    expect(f()).toEqual(f());
  });
  it('タイプ別に潜在の偏りが出る', () => {
    const ps = generatePlayers(createRng('arch'), 3000, { idPrefix: 'p', origin: 'pro' });
    const power = ps.filter((p) => p.kind === 'batter' && p.archetype === 'power');
    const contact = ps.filter((p) => p.kind === 'batter' && p.archetype === 'contact');
    const avg = (xs: Player[], f: (p: Player) => number) => xs.reduce((s, p) => s + f(p), 0) / xs.length;
    const pw = (p: Player) => (p.kind === 'batter' ? p.potential.power - p.potential.contact : 0);
    expect(avg(power, pw)).toBeGreaterThan(avg(contact, pw) + 10);
    const fast = ps.filter((p) => p.kind === 'pitcher' && p.archetype === 'fastball');
    const fin = ps.filter((p) => p.kind === 'pitcher' && p.archetype === 'finesse');
    const vc = (p: Player) => (p.kind === 'pitcher' ? p.potential.velocity - p.potential.control : 0);
    expect(avg(fast, vc)).toBeGreaterThan(avg(fin, vc) + 10);
  });
  it('投手役割の比率と能力補正（先発はスタミナ高、抑えは球速高）', () => {
    const ps = generatePlayers(createRng('role'), 4000, { idPrefix: 'p', origin: 'pro' });
    const pit = ps.filter((p) => p.kind === 'pitcher');
    const by = (r: string) => pit.filter((p) => p.kind === 'pitcher' && p.pitcherRole === r);
    expect(by('starter').length).toBeGreaterThan(0);
    expect(by('reliever').length).toBeGreaterThan(0);
    expect(by('closer').length).toBeGreaterThan(0);
    expect(by('starter').length).toBeGreaterThan(by('closer').length);
    const avgSt = (xs: Player[]) => xs.reduce((s, p) => s + (p.kind === 'pitcher' ? p.potential.stamina : 0), 0) / xs.length;
    expect(avgSt(by('starter'))).toBeGreaterThan(avgSt(by('closer')) + 15);
  });
});
