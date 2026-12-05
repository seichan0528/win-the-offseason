import { describe, expect, it } from 'vitest';
import { RETIREMENT } from '../src/data/balance';
import { summarizeRoster, validateTeam } from '../src/sim/constraints';
import { advanceYear, retirementProbability } from '../src/sim/offseason';
import { generatePlayer } from '../src/sim/player';
import { createRng } from '../src/sim/rng';
import { cpuMsBest, newGame, machineSlowdown } from './helpers';
import type { GrowthType, Player } from '../src/sim/types';

const mk = (age: number, growthType?: GrowthType): Player => {
  const rng = createRng(`mk${age}${growthType}`);
  for (let i = 0; i < 500; i++) {
    const p = generatePlayer(rng, { id: 'x', origin: 'pro', age });
    if (!growthType || p.growthType === growthType) return p;
  }
  throw new Error('no player');
};

describe('retirementProbability', () => {
  it('30歳未満は0、forceAge以上は1、範囲は0〜1', () => {
    expect(retirementProbability(mk(29))).toBe(0);
    expect(retirementProbability({ ...mk(30), age: RETIREMENT.forceAge })).toBe(1);
    for (let a = 19; a <= 45; a++) {
      const p = retirementProbability({ ...mk(25), age: a });
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(1);
    }
  });
  it('年齢が上がるほど、能力が低いほど、早熟ほど高い', () => {
    const base = mk(30, 'normal');
    const at = (age: number, p: Player = base) => retirementProbability({ ...p, age });
    expect(at(38)).toBeGreaterThan(at(33));
    expect(at(33)).toBeGreaterThanOrEqual(at(31));
    const weak = { ...base, abilities: { ...base.abilities } } as Player;
    for (const k of Object.keys(weak.abilities)) (weak.abilities as unknown as Record<string, number>)[k] = 10;
    expect(at(35, weak)).toBeGreaterThan(at(35));
    expect(retirementProbability({ ...base, age: 34, growthType: 'early' })).toBeGreaterThan(
      retirementProbability({ ...base, age: 34, growthType: 'late' }),
    );
  });
});

describe('advanceYear', () => {
  const g = newGame('off');
  const res = advanceYear(g);

  it('年度+1、入力不変、再現性', () => {
    const snap = JSON.stringify(g);
    const r = advanceYear(g);
    expect(JSON.stringify(g)).toBe(snap);
    expect(r.state.year).toBe(2);
    expect(advanceYear(g)).toEqual(r);
    expect(advanceYear(newGame('off2'))).not.toEqual(r);
  });
  it('引退者は球団から外れ、記録に残る', () => {
    expect(res.retired.length).toBeGreaterThan(0);
    const all = new Set(res.state.teams.flatMap((t) => t.players.map((p) => p.id)));
    for (const r of res.retired) {
      expect(all.has(r.player.id)).toBe(false);
      expect(r.year).toBe(1);
      expect(r.player.age).toBeGreaterThanOrEqual(RETIREMENT.minAge);
    }
  });
  it('契約年数が1減り、0になった選手が契約満了として返る', () => {
    const before = new Map(g.teams.flatMap((t) => t.players).map((p) => [p.id, p.contract.yearsLeft] as const));
    const expired = new Set(res.expiredContracts.map((e) => e.playerId));
    for (const p of res.state.teams.flatMap((t) => t.players)) {
      const old = before.get(p.id);
      if (old === undefined) throw new Error('unexpected new player');
      expect(p.contract.yearsLeft).toBe(Math.max(0, old - 1));
      expect(expired.has(p.id)).toBe(p.contract.yearsLeft === 0);
    }
    expect(res.expiredContracts.length).toBeGreaterThan(0);
  });
  it('引退の空き枠は補充されず、全球団の制約は悪化しない', () => {
    for (const t of res.state.teams) {
      const before = g.teams.find((x) => x.id === t.id)!;
      const retiredReg = res.retired.filter((r) => r.teamId === t.id && r.player.squad === 'regular').length;
      expect(summarizeRoster(t.players).regularCount).toBe(before.players.filter((p) => p.squad === "regular").length - retiredReg);
      expect(summarizeRoster(t.players).payroll).toBeLessThanOrEqual(summarizeRoster(before.players).payroll);
      if (t.id !== g.playerTeamId) expect(validateTeam(t)).toEqual([]);
    }
    const ids = res.state.teams.flatMap((t) => t.players.map((p) => p.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(res.state.nextPlayerId).toBe(g.nextPlayerId);
    expect(ids.length).toBe(g.teams.flatMap((t) => t.players).length - res.retired.length);
  });
  it('10年連続で回しても制約が保たれる', () => {
    let s = g;
    for (let i = 0; i < 10; i++) s = advanceYear(s).state;
    expect(s.year).toBe(11);
    for (const t of s.teams) {
      if (t.id === g.playerTeamId) continue;
      expect(validateTeam(t)).toEqual([]);
    }
  });
  it('速度：1年分のオフ処理が50ms以内', () => {
    advanceYear(g);
    expect(cpuMsBest(() => advanceYear(g))).toBeLessThan(50 * machineSlowdown());
  });
});
