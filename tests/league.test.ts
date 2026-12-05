import { describe, expect, it } from 'vitest';
import { BUDGET, RIVALS, STARTING, TEAM_STRENGTH } from '../src/data/balance';
import { validateTeam } from '../src/sim/constraints';
import { getLastSeasonStats, selectFirstTeam, simulateSeason, teamStrength } from '../src/sim/season';
import { cpuMs, machineSlowdown } from './helpers';
import { absenceReason } from '../src/sim/career';
import { createRng } from '../src/sim/rng';
import { generateLeague, previewTeams, startGame, startingConditions } from '../src/sim/team';

describe('generateLeague', () => {
  it('12球団・プレイヤー球団なし・同一seedで再現', () => {
    const l = generateLeague('A7K2');
    expect(l.teams).toHaveLength(12);
    expect(generateLeague('A7K2')).toEqual(l);
    expect(generateLeague('B8L3')).not.toEqual(l);
    for (const t of l.teams) expect(validateTeam(t)).toEqual([]);
  });
  it('previewTeams：表示情報と戦力順位（1〜12の順列）', () => {
    const pv = previewTeams(generateLeague('pv'));
    expect(pv).toHaveLength(12);
    expect(pv.map((p) => p.strengthRank).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    for (const p of pv) {
      expect(p.name).toBe(p.city + p.nickname);
      expect(p.budget).toBeGreaterThanOrEqual(BUDGET.aiMin);
      expect(p.payroll).toBeLessThanOrEqual(p.budget);
    }
  });
});

describe('startGame', () => {
  const seeds = ['s1', 's2', 's3', 's4'];
  it('どの球団を選んでも、自球団の戦力がリーグ最下位（全12球団中で最下位、他球団と十分な差）', () => {
    const c = startingConditions();
    for (const seed of seeds) {
      const league = generateLeague(seed);
      for (const t of league.teams) {
        const g = startGame(league, t.id);
        const me = g.teams.find((x) => x.id === t.id)!;
        const others = g.teams.filter((x) => x.id !== t.id);
        expect(g.playerTeamId).toBe(t.id);
        expect(me.budget).toBe(BUDGET.player);
        expect(me.popularity).toBe(c.popularity);
        expect(validateTeam(me)).toEqual([]); // 開始時の年俸総額は予算内
        const mine = teamStrength(me);
        const st = others.map(teamStrength);
        expect(Math.abs(mine - TEAM_STRENGTH.player)).toBeLessThan(0.5);
        // 11球団すべてより弱く、最強の他球団とも、最弱の他球団とも差がある
        expect(mine).toBeLessThan(Math.min(...st) - 5);
        expect(mine).toBeLessThan(Math.min(...st.filter((_, i) => others[i]!.league === me.league)) - 5);
      }
    }
  });
  it('他の11球団の戦力は団子（戦力の散らばりが指定範囲内）：標準偏差<2、最大-最小<6', () => {
    for (const seed of seeds) {
      const league = generateLeague(seed);
      for (const t of league.teams) {
        const g = startGame(league, t.id);
        const st = g.teams.filter((x) => x.id !== t.id).map(teamStrength);
        const mean = st.reduce((a, b) => a + b, 0) / st.length;
        const sd = Math.sqrt(st.reduce((a, b) => a + (b - mean) ** 2, 0) / st.length);
        expect(Math.abs(mean - RIVALS.strengthMean)).toBeLessThan(1);
        expect(sd).toBeLessThan(2);
        expect(Math.max(...st) - Math.min(...st)).toBeLessThan(6);
        // 同リーグ・別リーグの平均も大きくは偏らない
        const lg = (l: string) => g.teams.filter((x) => x.id !== t.id && x.league === l).map(teamStrength);
        const m = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
        expect(Math.abs(m(lg('east')) - m(lg('west')))).toBeLessThan(2.5);
      }
    }
  });
  it('実測：自球団の勝率はおよそ.350（平均）、同リーグ5位と平均10ゲーム以上、自球団はほぼ最下位', () => {
    let n = 0;
    let pct = 0;
    let gap = 0;
    let last = 0;
    for (const seed of seeds) {
      const league = generateLeague(seed);
      for (const t of league.teams) {
        const g = startGame(league, t.id);
        const season = simulateSeason(g.teams, 1, createRng(`m-${seed}-${t.id}`));
        const mine = season.final.find((r) => r.teamId === t.id)!;
        const same = season.final.filter((r) => r.league === mine.league && r.teamId !== t.id).sort((a, b) => b.wins - a.wins);
        pct += mine.pct;
        gap += (same[4]!.wins - mine.wins);
        if (mine.rank === 6) last++;
        n++;
      }
    }
    expect(pct / n).toBeGreaterThan(0.32);
    expect(pct / n).toBeLessThan(0.38);
    expect(gap / n).toBeGreaterThanOrEqual(10);
    expect(last / n).toBeGreaterThan(0.9);
  });
  it('他球団の名前・リーグ・IDは選択に依存しない（選択前一覧と同一）', () => {
    const league = generateLeague('names');
    const base = league.teams.map((t) => [t.id, t.name, t.league]);
    for (const t of league.teams) {
      const g = startGame(league, t.id);
      expect(g.teams.map((x) => [x.id, x.name, x.league])).toEqual(base);
    }
  });
  it('他の11球団は強豪設定：予算35〜60億・予算内', () => {
    const league = generateLeague('rv');
    const g = startGame(league, 'team-4');
    for (const t of g.teams.filter((x) => x.id !== 'team-4')) {
      expect(t.budget).toBeGreaterThanOrEqual(RIVALS.budgetMin);
      expect(t.budget).toBeLessThanOrEqual(RIVALS.budgetMax);
      expect(validateTeam(t)).toEqual([]);
    }
  });
  it('前年成績：一軍の選手に生成され（year=0）、育成選手にはない。プレイヤー球団は前年最下位', () => {
    for (const seed of seeds) {
      const league = generateLeague(seed);
      for (const t of league.teams) {
        const g = startGame(league, t.id);
        expect(g.lastSeasonStats.year).toBe(0);
        expect(g.phase).toBe('summary');
        for (const team of g.teams) {
          const ft = selectFirstTeam(team);
          for (const p of [...ft.lineup, ...ft.rotation, ...ft.bullpen, ...(ft.closer ? [ft.closer] : [])]) {
            expect(getLastSeasonStats(g, p.id).first).not.toBeNull();
          }
          for (const p of team.players.filter((x) => x.squad === 'development')) {
            const s = getLastSeasonStats(g, p.id);
            expect(s.first).toBeNull();
            if (!s.farm) expect(absenceReason(g, p.id)).not.toBeNull(); // 育成は二軍成績のみ（出場なしの選手は理由つき）
          }
        }
        const mine = g.lastSeasonRecords.find((r) => r.teamId === t.id)!;
        expect(g.lastSeasonRecords).toHaveLength(12);
        expect(g.lastSeasonRecords.every((r) => r.teamId === t.id || r.pct > mine.pct)).toBe(true);
      }
    }
    expect(STARTING.prevSeasonMaxTries).toBeGreaterThan(0);
  });
  it('同一 seed+teamId で完全再現、選択が違えば異なる', () => {
    const f = (team: string) => startGame(generateLeague('rep'), team);
    expect(f('team-5')).toEqual(f('team-5'));
    expect(f('team-5')).not.toEqual(f('team-6'));
  });
  it('入力の league を変更しない / 不明な teamId はエラー', () => {
    const l = generateLeague('imm');
    const snap = JSON.stringify(l);
    startGame(l, 'team-1');
    expect(JSON.stringify(l)).toBe(snap);
    expect(() => startGame(l, 'nope')).toThrow();
  });
  it('速度：generateLeague + startGame が100ms以内', () => {
    generateLeague('warm');
    startGame(generateLeague('warm2'), 'team-2');
    // 並列実行時のばらつきを避けるため3回の最速で判定
    // 壁時計は並列ワーカーの競合で揺らぐので CPU 時間で測る
    let best = Infinity;
    for (let i = 0; i < 3; i++) best = Math.min(best, cpuMs(() => startGame(generateLeague(`speed-${i}`), 'team-2')));
    expect(best).toBeLessThan(100 * machineSlowdown()); // 開始時1回の処理。単体の実測は generateLeague+startGame で中央値約60ms未満（team.test と同じ理由で上限100ms）
  });
});
