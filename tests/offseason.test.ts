import { describe, expect, it } from 'vitest';
import { RETIREMENT } from '../src/data/balance';
import { summarizeRoster, validateTeam } from '../src/sim/constraints';
import { advanceYear, retirementProbability } from '../src/sim/offseason';
import { generatePlayer, calcOverall } from '../src/sim/player';
import { performanceZ } from '../src/sim/appraisal';
import { playSeason } from '../src/sim/year';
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
  const season = playSeason(newGame('ret')).season;
  const none = { batting: {}, pitching: {} };
  /** 一軍で十分に出場し、成績も悪くない選手（シーズンの実成績から探す） */
  const good = (() => {
    const g = newGame('ret');
    for (const t of g.teams) for (const p of t.players) {
      const ab = season.batting[p.id]?.ab ?? 0;
      if (p.kind === 'batter' && ab >= 400 && calcOverall(p) >= RETIREMENT.lowOverall && (performanceZ(p, season) ?? -9) > RETIREMENT.poorZ) return p;
    }
    throw new Error('no good batter');
  })();
  it('42歳を超えたら必ず1。37歳以下は成績や能力に関わらず0。範囲は0〜1', () => {
    expect(retirementProbability({ ...mk(30), age: 43 }, season)).toBe(1);
    expect(retirementProbability({ ...mk(30), age: RETIREMENT.forceAge })).toBe(1);
    for (let a = 18; a <= 37; a++) expect(retirementProbability({ ...mk(25), age: a }, none)).toBe(0);
    for (let a = 18; a <= 50; a++) {
      const p = retirementProbability({ ...mk(25), age: a }, none);
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(1);
    }
  });
  it('38〜42歳でも、一軍で出場し成績が悪くなければ引退しない。出場がない・総合力が低いと確率が付き、年齢とともに上がる', () => {
    for (let a = 38; a <= 42; a++) expect(retirementProbability({ ...good, age: a }, season)).toBe(0);
    const at = (age: number, p: Player, st = none) => retirementProbability({ ...p, age }, st);
    expect(at(38, good)).toBeGreaterThan(0); // 出場なし
    expect(at(40, good)).toBeGreaterThan(at(38, good));
    const weak = { ...good, abilities: { ...good.abilities } } as Player;
    for (const k of Object.keys(weak.abilities)) (weak.abilities as unknown as Record<string, number>)[k] = 10;
    expect(at(39, weak, season)).toBeGreaterThan(0); // 出場していても総合力が低い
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
      expect(r.player.age).toBeGreaterThanOrEqual(RETIREMENT.poorMinAge);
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
