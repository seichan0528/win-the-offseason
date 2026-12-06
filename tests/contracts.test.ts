import { describe, expect, it } from 'vitest';
import { CONTRACTS, ROSTER_LIMIT } from '../src/data/balance';
import { summarizeRoster, validateTeam } from '../src/sim/constraints';
import { agePool, keepScore, poolAsking, processTeamContracts, runContractPhase, shouldRenew, signFromPool } from '../src/sim/contracts';
import { advanceYear } from '../src/sim/offseason';
import { generatePlayer } from '../src/sim/player';
import { createRng } from '../src/sim/rng';
import { playSeason, playYear } from '../src/sim/year';
import { newGame } from './helpers';
import type { GameState, Player } from '../src/sim/types';

const g = newGame('ct');
const season = playSeason(g);
const off = advanceYear(season.state);

describe('processTeamContracts', () => {
  it('契約満了選手は更改か戦力外になり、予算・枠の制約を満たす（AI球団）', () => {
    const ai = off.state.teams.find((t) => t.id !== g.playerTeamId)!;
    const before = ai.players.filter((p) => p.contract.yearsLeft === 0);
    expect(before.length).toBeGreaterThan(0);
    const snap = JSON.stringify(ai);
    const r = processTeamContracts(createRng('r'), ai, 1, season.season);
    expect(JSON.stringify(ai)).toBe(snap);
    expect(r.renewed.length + r.released.length).toBe(before.length);
    expect(validateTeam(r.team)).toEqual([]);
    for (const p of r.team.players) expect(p.contract.yearsLeft).toBeGreaterThan(0);
    for (const e of r.released) expect(e.player.contract.yearsLeft).toBe(0);
    expect(r.renewed.length).toBeGreaterThan(0);
    expect(r.released.length).toBeGreaterThan(0);
  });
  it('能力・年齢で判断が分かれる', () => {
    const rng = createRng('sr');
    const mk = (age: number) => generatePlayer(rng, { id: 'a', origin: 'pro', age });
    const ps = Array.from({ length: 300 }, () => mk(24));
    const old = Array.from({ length: 300 }, () => mk(38));
    const rate = (xs: Player[]) => xs.filter((p) => shouldRenew(p)).length / xs.length;
    expect(rate(ps)).toBeGreaterThan(rate(old));
    const best = [...ps].sort((a, b) => keepScore(b) - keepScore(a));
    expect(shouldRenew(best[0]!)).toBe(true);
    expect(shouldRenew(best[best.length - 1]!)).toBe(false);
  });
  it('予算超過の球団では、年俸総額を増やす更改はできない（悪化させない）', () => {
    const ai = off.state.teams.find((t) => t.id !== g.playerTeamId)!;
    const pay = (t: typeof ai) => t.players.reduce((s, p) => s + p.contract.salary, 0);
    const exp = ai.players.filter((p) => p.contract.yearsLeft === 0);
    const tight = { ...ai, budget: 1 };
    const r = processTeamContracts(createRng('r'), tight, 1, season.season);
    expect(r.renewed.length + r.released.length).toBe(exp.length);
    expect(pay(r.team)).toBeLessThanOrEqual(pay(ai));
  });
});

describe('runContractPhase', () => {
  it('プレイヤー球団は自動処理されない（autoPlayerTeam=false）。AIは満了者なし', () => {
    const r = runContractPhase(off.state, season.season);
    const me = r.state.teams.find((t) => t.id === g.playerTeamId)!;
    const meBefore = off.state.teams.find((t) => t.id === g.playerTeamId)!;
    expect(me).toEqual(meBefore);
    for (const t of r.state.teams) {
      if (t.id === g.playerTeamId) continue;
      expect(t.players.some((p) => p.contract.yearsLeft === 0)).toBe(false);
      expect(validateTeam(t)).toEqual([]);
    }
  });
  it('autoPlayerTeam=true ならプレイヤー球団も処理される', () => {
    const r = runContractPhase(off.state, season.season, { autoPlayerTeam: true });
    const me = r.state.teams.find((t) => t.id === g.playerTeamId)!;
    expect(me.players.some((p) => p.contract.yearsLeft === 0)).toBe(false);
  });
  it('AIがプールから獲得し、選手は重複せず、プールから消える', () => {
    const r = runContractPhase(off.state, season.season);
    expect(r.released.length).toBeGreaterThan(0);
    expect(r.signings.length).toBeGreaterThan(0);
    const all = r.state.teams.flatMap((t) => t.players.map((p) => p.id));
    expect(new Set(all).size).toBe(all.length);
    for (const s of r.signings) {
      expect(r.state.freeAgentPool.some((e) => e.player.id === s.playerId)).toBe(false);
      expect(all).toContain(s.playerId);
    }
    expect(r.state.teams.every((t) => summarizeRoster(t.players).regularCount <= ROSTER_LIMIT)).toBe(true);
  });
  it('再現性・入力不変', () => {
    const snap = JSON.stringify(off.state);
    const a = runContractPhase(off.state, season.season);
    expect(JSON.stringify(off.state)).toBe(snap);
    expect(runContractPhase(off.state, season.season)).toEqual(a);
  });
});

describe('プール', () => {
  const r = runContractPhase(off.state, season.season);
  const pool = r.state.freeAgentPool;
  it('売れ残りは一定期間後に引退扱いで消える', () => {
    expect(pool.length).toBeGreaterThan(0);
    let s: GameState = r.state;
    const first = new Set(pool.map((e) => e.player.id));
    const retiredIds: string[] = [];
    for (let i = 0; i <= CONTRACTS.poolMaxOffseasons; i++) {
      const a = agePool(s);
      retiredIds.push(...a.retired.map((x) => x.player.id));
      s = a.state;
    }
    expect(retiredIds.length).toBeGreaterThan(0);
    for (const e of s.freeAgentPool) expect(first.has(e.player.id) && e.offseasons > CONTRACTS.poolMaxOffseasons).toBe(false);
  });
  it('プレイヤーが獲得：提示不足は拒否、枠・予算超過は拒否、条件を満たせば成功', () => {
    const e = pool.find((x) => x.player.squad === 'regular')!;
    const ask = poolAsking(e.player);
    expect(signFromPool(r.state, g.playerTeamId, e.player.id, { salary: Math.round(ask.salary * 0.3), years: 1 }).reason).toBe('offer_too_low');
    expect(signFromPool(r.state, 'nope', e.player.id, ask).reason).toBe('not_found');
    expect(signFromPool(r.state, g.playerTeamId, 'zzz', ask).reason).toBe('not_in_pool');
    // 予算ぎりぎり（年俸総額=予算）のプレイヤー球団 → 獲得は拒否される
    const tight: GameState = {
      ...r.state,
      teams: r.state.teams.map((t) => (t.id === g.playerTeamId ? { ...t, budget: summarizeRoster(t.players).payroll } : t)),
    };
    const over = signFromPool(tight, g.playerTeamId, e.player.id, ask);
    expect(over.ok).toBe(false);
    expect(over.reason).toBe('constraint');
    // 予算を十分に増やせば成功し、プールから消える
    const rich: GameState = { ...r.state, teams: r.state.teams.map((t) => (t.id === g.playerTeamId ? { ...t, budget: 600000, players: t.players.slice(0, 40) } : t)) };
    const ok = signFromPool(rich, g.playerTeamId, e.player.id, ask);
    expect(ok.ok).toBe(true);
    expect(ok.state.freeAgentPool.some((x) => x.player.id === e.player.id)).toBe(false);
    expect(ok.state.teams.find((t) => t.id === g.playerTeamId)!.players.some((p) => p.id === e.player.id)).toBe(true);
  });
});

describe('playYear（おまかせ）', () => {
  it('10年回しても全球団で契約満了が残らず、AIの制約が保たれる', () => {
    let s = g;
    for (let i = 0; i < 10; i++) s = playYear(s, { autoPlayerTeam: true, ignoreGameOver: true }).state;
    expect(s.year).toBe(11);
    for (const t of s.teams) {
      expect(t.players.some((p) => p.contract.yearsLeft === 0)).toBe(false);
      if (t.id !== g.playerTeamId) expect(validateTeam(t)).toEqual([]);
    }
    expect(s.freeAgentPool.every((e) => e.offseasons <= CONTRACTS.poolMaxOffseasons)).toBe(true);
  });
});
