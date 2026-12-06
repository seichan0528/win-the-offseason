import { describe, expect, it } from 'vitest';
import { FA, STARTING } from '../src/data/balance';
import { appraise } from '../src/sim/appraisal';
import { poolAsking, poolAskingDevelopment, poolAcceptProbability, poolRoll, signFromPool } from '../src/sim/contracts';
import { interestRange, listFaMarket, openFaMarket } from '../src/sim/fa';
import { calcOverall } from '../src/sim/player';
import { generateLeague, startGame } from '../src/sim/team';
import { advanceToDraft, finishRelease } from '../src/sim/offseasonFlow';
import { runAutoDraft } from '../src/sim/draftFlow';
import type { GameState } from '../src/sim/types';

const rich = (g: GameState): GameState => ({ ...g, teams: g.teams.map((t) => (t.id === g.playerTeamId ? { ...t, budget: 900000, players: t.players.slice(0, 50) } : t)) });
const game = (seed: string): GameState => startGame(generateLeague(seed), 'team-3');

describe('自由契約選手の年俸交渉', () => {
  const g = rich(game('neg1'));
  const e = g.freeAgentPool.find((x) => x.fromTeamId !== g.playerTeamId)!;
  const ask = poolAsking(e.player);
  it('要求額以上は合意（outcome agreed）。極端に低い提示は拒否（rejected・far）', () => {
    const ok = signFromPool(g, g.playerTeamId, e.player.id, ask);
    expect(ok.ok).toBe(true);
    expect(ok.outcome).toBe('agreed');
    const no = signFromPool(g, g.playerTeamId, e.player.id, { salary: Math.round(ask.salary * 0.2), years: 1 });
    expect(no.ok).toBe(false);
    expect(no.reason).toBe('offer_too_low');
    expect(no.outcome).toBe('rejected');
    expect(no.gap).toBe('far');
  });
  it('合意確率：目安以上は100%、70%以上は90%、50〜70%は90→20%の線形、50%未満は0', () => {
    expect(poolAcceptProbability(1)).toBe(1);
    expect(poolAcceptProbability(1.3)).toBe(1);
    expect(poolAcceptProbability(0.99)).toBeCloseTo(0.9);
    expect(poolAcceptProbability(0.7)).toBeCloseTo(0.9);
    expect(poolAcceptProbability(0.6)).toBeCloseTo(0.55);
    expect(poolAcceptProbability(0.5)).toBeCloseTo(0.2);
    expect(poolAcceptProbability(0.49)).toBe(0);
  });
  it('目安の70%以上なら約9割が合意。提示を上げるほど通りやすく（単調）、同じ提示は何度でも同じ結果', () => {
    let n = 0;
    let ok = 0;
    for (const x of g.freeAgentPool) {
      const a = poolAsking(x.player);
      let prev = false;
      for (let r = 0.4; r <= 1.05; r += 0.05) {
        const res = signFromPool(g, g.playerTeamId, x.player.id, { salary: Math.round(a.salary * r), years: 1 });
        const again = signFromPool(g, g.playerTeamId, x.player.id, { salary: Math.round(a.salary * r), years: 1 });
        expect(again.ok).toBe(res.ok);
        if (prev) expect(res.ok).toBe(true);
        prev = res.ok;
        if (r >= 0.99) expect(res.ok).toBe(true);
        if (r < 0.5) expect(res.ok).toBe(false);
      }
    }
    // 多数の選手・年で、70%提示の合意率が約9割
    for (let i = 0; i < 400; i++) {
      const ent = { ...e, player: { ...e.player, id: `x${i}` } };
      n++;
      if (poolRoll(ent, 1) < poolAcceptProbability(0.75)) ok++;
    }
    expect(ok / n).toBeGreaterThan(0.84);
    expect(ok / n).toBeLessThan(0.95);
  });
  it('育成契約での獲得も同じ仕組み。断られても再提示できる', () => {
    const d = poolAskingDevelopment(e.player);
    const low = signFromPool(g, g.playerTeamId, e.player.id, { salary: 1, years: 1, squad: 'development' });
    expect(low.outcome).toBe('rejected');
    const again = signFromPool(g, g.playerTeamId, e.player.id, { ...d, squad: 'development' });
    expect(again.outcome).toBe('agreed');
  });
});

describe('契約更改の査定の帯は金額と一致する', () => {
  it('据え置き表示なのに増額、ダウン表示なのに増額、は起きない', () => {
    const g = game('band1');
    let ups = 0;
    for (const p of g.teams.flatMap((t) => t.players)) {
      const a = appraise(p, g.lastSeasonStats);
      if (p.squad === 'development') continue;
      const rate = a.salary / p.contract.salary - 1;
      if (a.band === 'flat') expect(Math.abs(rate)).toBeLessThanOrEqual(0.02 + 1e-9);
      if (a.band === 'down' || a.band === 'bigDown') expect(rate).toBeLessThan(0);
      if (a.band === 'up' || a.band === 'bigUp') expect(rate).toBeGreaterThan(0);
      if (a.band === 'up') ups++;
    }
    expect(ups).toBeGreaterThan(0);
  });
});

describe('開始時のプールのS・FA宣言の投手/野手・他球団の関心', () => {
  it('S は最大1人。出る確率は約5%（多数シード）。A 1〜2・B 2〜3', () => {
    let withS = 0;
    const n = 300;
    for (let i = 0; i < n; i++) {
      const g = game(`s${i}`);
      const o = g.freeAgentPool.map((e) => calcOverall(e.player));
      const s = o.filter((x) => x >= 85).length;
      expect(s).toBeLessThanOrEqual(1);
      if (s) withS++;
      expect(o.filter((x) => x >= 75 && x < 85).length).toBeGreaterThanOrEqual(1);
      expect(o.filter((x) => x >= 75 && x < 85).length).toBeLessThanOrEqual(2);
      const b = o.filter((x) => x >= 65 && x < 75).length;
      expect(b).toBeGreaterThanOrEqual(2);
      expect(b).toBeLessThanOrEqual(3);
    }
    expect(withS / n).toBeGreaterThan(STARTING.poolVets.sChance * 0.4);
    expect(withS / n).toBeLessThan(STARTING.poolVets.sChance * 2.2);
  });
  it('FA 宣言者は投手と野手がほぼ同数。評価の低い選手の関心は少なく、高い選手は2球団以上が中心', () => {
    let pit = 0;
    let bat = 0;
    let poorMax = 0;
    let goodLow = 0;
    let good = 0;
    for (let i = 0; i < 12; i++) {
      const g = game(`fa${i}`);
      const rel = finishRelease(runAutoDraft(advanceToDraft(g).state).state, { autoPlayerTeam: true }).state;
      for (const r of listFaMarket(openFaMarket(rel))) {
        if (r.player.kind === 'pitcher') pit++;
        else bat++;
        const range = interestRange(r.score);
        if (r.score <= FA.ai.interest.points[0]![0]) poorMax = Math.max(poorMax, r.interest);
        if (r.score >= FA.ai.starScore + 6) {
          good++;
          if (r.interest < 2) goodLow++;
          expect(r.interest).toBeLessThanOrEqual(range.max + 1);
        }
      }
    }
    expect(Math.abs(pit - bat)).toBeLessThanOrEqual(Math.max(4, (pit + bat) * 0.15));
    expect(poorMax).toBeLessThanOrEqual(interestRange(0).max + 1);
    expect(goodLow).toBeLessThanOrEqual(good * 0.35);
  });
});
