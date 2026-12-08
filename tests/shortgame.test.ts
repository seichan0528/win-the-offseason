import { describe, expect, it } from 'vitest';
import { AWAKENING, BUDGET, FA, GROWTH, OWNER, STARTING } from '../src/data/balance';
import { summarizeRoster } from '../src/sim/constraints';
import { advanceToDraft } from '../src/sim/offseasonFlow';
import { startDraft } from '../src/sim/draftFlow';
import { openFaMarket } from '../src/sim/fa';
import { calcOverall } from '../src/sim/player';
import { growPlayer } from '../src/sim/growth';
import { createRng } from '../src/sim/rng';
import { playYear } from '../src/sim/year';
import { autoOffseason, newGame } from './helpers';

const seeds = ['sg1', 'sg2', 'sg3', 'sg4'];

describe('最大5シーズン制', () => {
  it('5年目の終了で日本一でなければ timeUp。それまでは続行（おまかせ運用）', () => {
    let s = autoOffseason(newGame('end'));
    let ended = 0;
    for (let i = 1; i <= OWNER.maxYears + 2 && !ended; i++) {
      const r = playYear(s, { autoPlayerTeam: true });
      s = r.state;
      if (s.owner.status !== 'playing') {
        ended = i;
        expect(['timeUp', 'cleared', 'fired']).toContain(s.owner.status);
        if (s.owner.status === 'timeUp') expect(i).toBe(OWNER.maxYears);
        expect(r.offseason).toBeUndefined(); // 終了時はオフ処理に進まない
      } else expect(i).toBeLessThan(OWNER.maxYears);
    }
    expect(ended).toBeGreaterThan(0);
    expect(ended).toBeLessThanOrEqual(OWNER.maxYears);
  });
});

describe('開始時のオフの補強（案A：1〜2年目のAクラスを狙える）', () => {
  it('プレイヤー球団の開始時の年俸総額は低め（補強余地）で、予算内。最下位の構図は変えない', () => {
    for (const seed of seeds) {
      const g = newGame(seed);
      const me = g.teams.find((t) => t.id === g.playerTeamId)!;
      const ratio = summarizeRoster(me.players).payroll / me.budget;
      expect(ratio).toBeLessThanOrEqual(STARTING.playerPayrollRatio.max + 0.02);
      expect(me.budget).toBe(BUDGET.player);
    }
  });
  it('開始時の自由契約プールに即戦力級が数人いる。FA市場の宣言上限は開始時のほうが広い', () => {
    for (const seed of seeds) {
      const g = newGame(seed);
      const sv = STARTING.poolVets;
      expect(g.freeAgentPool.length).toBeGreaterThanOrEqual(sv.a[0] + sv.b[0] + sv.c[0]);
      expect(g.freeAgentPool.length).toBeLessThanOrEqual(sv.a[1] + sv.b[1] + sv.c[1] + 1);
      for (const e of g.freeAgentPool) {
        expect(calcOverall(e.player)).toBeGreaterThanOrEqual(sv.cOverall[0] - 10);
        expect(e.player.contract.yearsLeft).toBe(0);
      }
      const m = openFaMarket(g).fa!;
      expect(m.entries.length).toBeLessThanOrEqual(STARTING.faCap);
    }
    expect(STARTING.faCap).toBeGreaterThan(FA.declare.maxPerYear);
  });
  it('開始時のドラフトは即戦力（S・A層）が多い（通常の年より）', () => {
    const tiers = (d: ReturnType<typeof startDraft>) => d.candidates.filter((c) => c.draftTier === 'S' || c.draftTier === 'A').length;
    let first = 0;
    let later = 0;
    for (const seed of seeds.concat(['sg5', 'sg6', 'sg7', 'sg8'])) {
      const g = newGame(seed);
      const st = advanceToDraft(g).state;
      first += tiers(startDraft(st));
      // 2年目以降のドラフトは通常（同じ状態で前年成績がある扱い）
      later += tiers(startDraft({ ...st, lastSeasonStats: { ...st.lastSeasonStats, year: 1 } }));
    }
    expect(first).toBeGreaterThan(later);
  });
  it('開始時から在籍する若手（プロ1〜3年目）にも、まれに覚醒の素質持ちがいる（非公開のフィールド）', () => {
    let n = 0;
    let young = 0;
    for (const seed of ['t1', 't2', 't3', 't4', 't5', 't6']) {
      for (const t of newGame(seed).teams) {
        for (const p of t.players) {
          if (p.proYears <= STARTING.youngTalent.maxProYears) young++;
          if (p.hiddenCeiling !== undefined) {
            n++;
            expect(p.proYears).toBeLessThanOrEqual(STARTING.youngTalent.maxProYears);
          }
        }
      }
    }
    expect(n).toBeGreaterThan(0);
    expect(n / young).toBeLessThan(0.12);
  });
});

describe('覚醒の時期・若手の成長', () => {
  it('覚醒はプロ1〜4年目が中心', () => {
    expect(AWAKENING.minProYears).toBe(1);
    expect(AWAKENING.maxProYears).toBeLessThanOrEqual(4);
  });
  it('成長期の伸びが大きい（GROWTH.growthSpeed）：若手は同じ条件で1年に潜在へより近づく', () => {
    const young = newGame('gr').teams[0]!.players.find((p) => p.age <= 21 && p.squad === 'regular')!;
    expect(GROWTH.growthSpeed).toBeGreaterThan(1);
    let sum = 0;
    for (let i = 0; i < 100; i++) sum += calcOverall(growPlayer(young, createRng(`g${i}`))) - calcOverall(young);
    expect(sum / 100).toBeGreaterThan(0);
  });
});
