import { describe, expect, it } from 'vitest';
import { APPRAISAL, FA, SALARY, STARTING } from '../src/data/balance';
import { appraise, bandOf, performanceZ, titleHolders } from '../src/sim/appraisal';
import { clubAppraisal, poolAsking, poolAskingDevelopment, promoteToRoster, promotionOffer, signFromPool } from '../src/sim/contracts';
import { generateDraftCandidates } from '../src/sim/draft';
import { faAsk } from '../src/sim/fa';
import { computeFinance, nextPopularity } from '../src/sim/owner';
import { calcOverall, marketSalary } from '../src/sim/player';
import { createRng } from '../src/sim/rng';
import { scoutingReport } from '../src/sim/scouting';
import { generateLeague, startGame } from '../src/sim/team';
import { summarizeRoster } from '../src/sim/constraints';
import { newGame } from './helpers';
import type { Batter, BattingLine, GameState, Player } from '../src/sim/types';

const g = newGame('ap');
const me = (s: GameState) => s.teams.find((t) => t.id === s.playerTeamId)!;
const batter = me(g).players.find((p): p is Batter => p.kind === 'batter' && p.squad === 'regular')!;
const stats = (id: string, line: Partial<BattingLine>) => ({
  // 別の選手（タイトルを総取り）を入れて、対象の選手がタイトル保持者にならないようにする
  batting: { rival: { games: 143, ab: 600, hits: 240, hr: 70, rbi: 200, sb: 80, avg: 0.4 }, [id]: { games: 130, ab: 500, hits: 125, hr: 10, rbi: 50, sb: 5, avg: 0.25, ...line } },
  pitching: {},
  farmBatting: {},
  farmPitching: {},
});

describe('球団の査定（成績連動）', () => {
  it('能力相応の期待値より良い成績なら up、大幅に良ければ bigUp、悪ければ down / bigDown、成績なしや育成は flat', () => {
    const a = batter.abilities;
    const expAvg = 0.245 + (a.contact - 50) * 0.0012 + (a.power - 50) * 0.0004 + (a.speed - 50) * 0.0004;
    const at = (z: number) => {
      const avg = expAvg + z * 0.018;
      return stats(batter.id, { avg, hits: Math.round(500 * avg), hr: Math.round(500 * Math.max(0, 0.027 + (a.power - 50) * 0.0009 + (a.contact - 50) * 0.0002)) });
    };
    expect(bandOf(batter, at(5))).toBe('bigUp');
    expect(bandOf(batter, at(1.6))).toBe('up');
    expect(bandOf(batter, at(0))).toBe('flat');
    expect(bandOf(batter, at(-1.6))).toBe('down');
    expect(bandOf(batter, at(-5))).toBe('bigDown');
    expect(bandOf(batter, { batting: {}, pitching: {}, farmBatting: {}, farmPitching: {} })).toBe('flat');
    const dev: Player = { ...batter, squad: 'development' };
    expect(bandOf(dev, at(5))).toBe('flat');
  });
  it('査定額＝現年俸 ×（1＋帯の増減率）。UP は中UP・大幅UP、DOWN は小・中', () => {
    const cur = 10000;
    const p: Player = { ...batter, contract: { salary: cur, yearsLeft: 0 } };
    const mk = (band: keyof typeof APPRAISAL.pct) => Math.round((cur * (1 + APPRAISAL.pct[band])) / SALARY.roundTo) * SALARY.roundTo;
    const a = appraise(p, undefined);
    expect(a.band).toBe('flat');
    expect(a.salary).toBe(cur);
    expect(mk('up')).toBeGreaterThan(mk('flat'));
    expect(mk('bigUp')).toBeGreaterThan(mk('up'));
    expect(mk('down')).toBeLessThan(mk('flat'));
    expect(mk('bigDown')).toBeLessThan(mk('down'));
    expect(APPRAISAL.pct.up).toBeGreaterThanOrEqual(0.2);
    expect(APPRAISAL.pct.bigUp).toBeGreaterThanOrEqual(0.5);
    expect(APPRAISAL.pct.down).toBeLessThanOrEqual(-0.05);
    expect(APPRAISAL.pct.bigDown).toBeLessThanOrEqual(-0.15);
  });
  it('タイトル保持者は大幅アップ。二軍成績は一軍より低い重み', () => {
    const st = stats(batter.id, { hr: 90, rbi: 250, avg: 0.2, hits: 100 });
    expect(titleHolders(st).has(batter.id)).toBe(true);
    expect(bandOf(batter, st)).toBe('bigUp');
    const good = stats(batter.id, { avg: 0.37, hits: 185, hr: 5 });
    const firstZ = performanceZ(batter, good)!;
    const farmZ = performanceZ(batter, { batting: {}, pitching: {}, farmBatting: good.batting, farmPitching: {} })!;
    expect(firstZ).toBeGreaterThan(0);
    expect(farmZ).toBeCloseTo(firstZ * APPRAISAL.farmWeight, 5);
  });
  it('clubAppraisal（UI用）は査定額・年数・帯を返し、選手がいなければ null。renewalDemand（内部）と同じ査定額', () => {
    const r = clubAppraisal(g, batter.id)!;
    expect(r.salary).toBeGreaterThan(0);
    expect(['bigUp', 'up', 'flat', 'down', 'bigDown']).toContain(r.band);
    expect(clubAppraisal(g, 'zzz')).toBeNull();
  });
});

describe('育成 → 支配下登録（promoteToRoster）', () => {
  const st: GameState = { ...g, phase: 'contracts' };
  const dev = me(st).players.find((p) => p.squad === 'development')!;
  it('契約更改の段階で登録でき、支配下枠・予算を検証する。年俸は支配下の最低年俸以上', () => {
    const offer = promotionOffer(dev);
    expect(offer.salary).toBeGreaterThanOrEqual(SALARY.min);
    const rich: GameState = { ...st, teams: st.teams.map((t) => (t.id === st.playerTeamId ? { ...t, budget: 600000 } : t)) };
    const r = promoteToRoster(rich, dev.id, offer);
    expect(r.ok).toBe(true);
    const q = me(r.state).players.find((p) => p.id === dev.id)!;
    expect(q.squad).toBe('regular');
    expect(q.contract.salary).toBe(offer.salary);
    expect(summarizeRoster(me(r.state).players).regularCount).toBe(summarizeRoster(me(rich).players).regularCount + 1);
    expect(promoteToRoster({ ...rich, phase: 'release' }, dev.id, offer).reason).toBe('wrong_phase');
    expect(promoteToRoster(rich, dev.id, { salary: SALARY.min - 50, years: 1 }).reason).toBe('bad_offer');
    expect(promoteToRoster(rich, batter.id, offer).reason).toBe('not_development');
    expect(promoteToRoster(rich, 'zzz', offer).reason).toBe('not_found');
    const tight: GameState = { ...st, teams: st.teams.map((t) => (t.id === st.playerTeamId ? { ...t, budget: summarizeRoster(t.players).payroll } : t)) };
    expect(promoteToRoster(tight, dev.id, offer).reason).toBe('constraint');
    const full: GameState = {
      ...rich,
      teams: rich.teams.map((t) => (t.id === rich.playerTeamId ? { ...t, players: [...t.players, ...t.players.filter((p) => p.squad === 'regular').slice(0, 10).map((p, i) => ({ ...p, id: `ff${i}` }))] } : t)),
    };
    expect(summarizeRoster(me(full).players).regularCount).toBe(70);
    expect(promoteToRoster(full, dev.id, offer).reason).toBe('constraint');
  });
});

describe('スカウト評', () => {
  const cands = generateDraftCandidates(createRng('sc'), 1).candidates;
  it('見出し・長所短所・コメントを返す。決定的で、コメントは「」付き', () => {
    for (const p of cands) {
      const r = scoutingReport(p);
      expect(r.headline.length).toBeGreaterThan(0);
      expect(r.traits.length).toBeGreaterThanOrEqual(0);
      expect(r.traits.length).toBeLessThanOrEqual(3);
      expect(r.quote).toMatch(/^「.+」$/);
      expect(scoutingReport(p)).toEqual(r);
    }
    expect(new Set(cands.map((p) => scoutingReport(p).headline)).size).toBeGreaterThan(20);
  });
  it('上位の階層（SS/S）ほど即戦力のコメントが多く、真の能力値は出さない（ぶれを含む）', () => {
    const pool = Array.from({ length: 100 }, (_, i) => generateDraftCandidates(createRng(`q${i}`), 1).candidates).flat();
    const top = pool.filter((p) => p.draftTier === 'SS' || p.draftTier === 'S');
    const low = pool.filter((p) => p.draftTier === 'C');
    const immediate = (ps: Player[]) => ps.filter((p) => /すぐ一軍|1年目から|即戦力/.test(scoutingReport(p).quote)).length / ps.length;
    expect(immediate(top)).toBeGreaterThan(immediate(low));
    expect(immediate(top)).toBeGreaterThan(0.4);
  });
});

describe('人気（前年比の戦績変化）', () => {
  it('勝率が上がるほど人気が上がり、悪化すれば下がる（上がり幅に応じて +10〜+30）', () => {
    const up10 = nextPopularity(40, 0.45, 'missedPostseason', 0.35) - nextPopularity(40, 0.35, 'missedPostseason', 0.35);
    expect(up10).toBeGreaterThanOrEqual(10);
    expect(up10).toBeLessThanOrEqual(30);
    const up20 = nextPopularity(40, 0.55, 'missedPostseason', 0.35);
    expect(up20 - 40).toBeGreaterThanOrEqual(25);
    expect(nextPopularity(40, 0.35, 'missedPostseason', 0.55)).toBeLessThan(40 - 10);
  });
  it('勝率.350→.450→.550 と上がると入場料・翌年予算が増え、悪化すると減る', () => {
    let pop = 40;
    let bud = 250000;
    let prev = 0.35;
    const gates: number[] = [];
    const buds: number[] = [];
    for (const pct of [0.45, 0.55]) {
      pop = nextPopularity(pop, pct, 'missedPostseason', prev);
      const f = computeFinance(1, pop, pct, 'missedPostseason', bud, pop);
      gates.push(f.gate);
      buds.push(f.budgetAfter);
      bud = f.budgetAfter;
      prev = pct;
    }
    expect(gates[1]).toBeGreaterThan(gates[0]!);
    expect(buds[1]).toBeGreaterThan(buds[0]!);
    const down = computeFinance(1, nextPopularity(50, 0.35, 'missedPostseason', 0.55), 0.35, 'missedPostseason', 250000, 50);
    const keep = computeFinance(1, nextPopularity(50, 0.55, 'missedPostseason', 0.55), 0.55, 'missedPostseason', 250000, 50);
    expect(down.budgetAfter).toBeLessThan(keep.budgetAfter);
  });
});

describe('年俸水準（総合力 → 相場）', () => {
  it('柱（S〜A上位）2〜3億、主力（A）1〜2億、レギュラー級（B）4000万〜1億、控え（C〜D）1000〜4000万の目安に沿う', () => {
    expect(marketSalary(85)).toBeGreaterThanOrEqual(20000);
    expect(marketSalary(90)).toBeLessThanOrEqual(35000);
    expect(marketSalary(78)).toBeGreaterThanOrEqual(10000);
    expect(marketSalary(78)).toBeLessThanOrEqual(20000);
    expect(marketSalary(66)).toBeGreaterThanOrEqual(4000);
    expect(marketSalary(70)).toBeLessThanOrEqual(10000);
    expect(marketSalary(50)).toBeGreaterThanOrEqual(1000);
    expect(marketSalary(60)).toBeLessThanOrEqual(4500);
    for (let o = 26; o <= 100; o++) expect(marketSalary(o)).toBeGreaterThanOrEqual(marketSalary(o - 1));
  });
  it('超大物のFAは大型契約（8億規模・複数年）。通常の選手は上乗せなし', () => {
    const base = newGame('mega').teams[0]!.players.find((p) => p.kind === 'batter')!;
    const star = { ...base, abilities: { contact: 100, power: 100, speed: 100, defense: 100, arm: 100 } } as Player;
    const a = faAsk(star);
    expect(calcOverall(star)).toBeGreaterThanOrEqual(99);
    expect(a.salary).toBeGreaterThanOrEqual(60000);
    expect(a.salary).toBeLessThanOrEqual(SALARY.max);
    expect(a.years).toBe(SALARY.mega.years);
    const normal = { ...base, abilities: { contact: 60, power: 60, speed: 60, defense: 60, arm: 60 } } as Player;
    expect(faAsk(normal).salary).toBeLessThanOrEqual(marketSalary(60) * FA.askFactor + SALARY.roundTo);
  });
  it('自由契約プールの要求額は能力相応（育成の契約年俸のままにならない：不具合の回帰テスト）', () => {
    const ps = me(g).players.filter((p) => p.squad === 'development');
    const strong: Player = { ...ps[0]!, abilities: { ...ps[0]!.abilities, ...(ps[0]!.kind === 'batter' ? { contact: 75, power: 75, speed: 75, defense: 75, arm: 75 } : { velocity: 75, control: 75, breaking: 75, stamina: 75 }) } } as Player;
    expect(strong.contract.salary).toBeLessThan(1000);
    expect(poolAsking(strong).salary).toBeGreaterThanOrEqual(marketSalary(calcOverall(strong)) * 0.8);
    expect(poolAskingDevelopment(strong).salary).toBeGreaterThanOrEqual(strong.contract.salary);
    // 支配下での獲得は相場より安く取れない
    const st: GameState = { ...g, freeAgentPool: [{ player: strong, fromTeamId: 'team-1', releasedYear: 0, offseasons: 0, score: 60 }], teams: g.teams.map((t) => (t.id === g.playerTeamId ? { ...t, budget: 600000 } : t)) };
    expect(signFromPool(st, g.playerTeamId, strong.id, { salary: 300, years: 1, squad: 'regular' }).reason).toBe('offer_too_low');
  });
});

describe('総合力ランクD以上（開始時の支配下）', () => {
  it('全球団（自球団を含む）の支配下は総合力 45 以上。育成は対象外', () => {
    for (const seed of ['d1', 'd2', 'd3']) {
      const league = generateLeague(seed);
      for (const t of ['team-1', 'team-7']) {
        const s = startGame(league, t);
        for (const tm of s.teams) for (const p of tm.players) if (p.squad === 'regular') expect(calcOverall(p)).toBeGreaterThanOrEqual(STARTING.minProOverall - 0.5);
      }
    }
  });
});
