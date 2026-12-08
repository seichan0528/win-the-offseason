import { describe, expect, it } from 'vitest';
import { SEASON, STATS } from '../src/data/balance';
import { cloneRng, createRng } from '../src/sim/rng';
import { absenceReason } from '../src/sim/career';
import { applyServiceDays, getLastSeasonStats, selectFirstTeam, simulateSeason, teamStrength, winProbability } from '../src/sim/season';
import { simulatePostseason, playSeries } from '../src/sim/postseason';
import { playSeason, playYear } from '../src/sim/year';
import { generateLeague } from '../src/sim/team';
import { cpuMs, cpuMsBest, machineSlowdown, newGame } from './helpers';

const league = generateLeague('season');

describe('selectFirstTeam / teamStrength', () => {
  it('一軍は支配下のみ、構成人数が揃う', () => {
    for (const t of league.teams) {
      const ft = selectFirstTeam(t);
      const all = [...ft.lineup, ...ft.bench, ...ft.rotation, ...ft.bullpen, ...(ft.closer ? [ft.closer] : [])];
      expect(all.every((p) => p.squad === 'regular')).toBe(true);
      expect(new Set(all.map((p) => p.id)).size).toBe(all.length);
      expect(ft.lineup).toHaveLength(9);
      expect(ft.rotation).toHaveLength(6);
      expect(ft.closer).not.toBeNull();
      expect(teamStrength(t)).toBeGreaterThan(20);
    }
  });
  it('勝率関数：対称で戦力差に単調', () => {
    expect(winProbability(50, 50)).toBeCloseTo(0.5);
    expect(winProbability(60, 50)).toBeGreaterThan(winProbability(55, 50));
    expect(winProbability(60, 50) + winProbability(50, 60)).toBeCloseTo(1);
  });
});

describe('simulateSeason', () => {
  const r = simulateSeason(league.teams, 1, createRng('x'));
  it('全チーム143試合、勝敗合計が一致、月ごと6回の順位表', () => {
    expect(r.monthly).toHaveLength(6);
    for (const row of r.final) {
      expect(row.games).toBe(SEASON.games);
      expect(row.wins + row.losses + row.ties).toBe(143); // 引き分けを含めて143試合
      expect(row.pct).toBeCloseTo(row.wins / (row.wins + row.losses), 10); // 勝率は 勝÷(勝+敗)
    }
    expect(r.final.reduce((s, x) => s + x.ties, 0) % 2).toBe(0); // 引き分けは両チームに付く
    expect(r.final.reduce((s, x) => s + x.wins, 0)).toBe(r.final.reduce((s, x) => s + x.losses, 0));
    expect(r.monthly[0]!.every((x) => x.games < 143 && x.games > 10)).toBe(true);
    for (const lg of ['east', 'west'] as const) {
      expect(r.final.filter((x) => x.league === lg).map((x) => x.rank).sort()).toEqual([1, 2, 3, 4, 5, 6]);
    }
  });
  it('引き分け：1球団あたり年平均2〜3試合程度（0〜数試合）。ゲーム差は（勝差＋負差）÷2で .5 も出る。順位は勝率順', () => {
    let total = 0;
    let n = 0;
    let maxTies = 0;
    let half = false;
    for (let i = 0; i < 30; i++) {
      const res = simulateSeason(league.teams, 1, createRng(`ties${i}`));
      for (const row of res.final) {
        total += row.ties;
        n++;
        maxTies = Math.max(maxTies, row.ties);
        if (row.gamesBehind % 1 !== 0) half = true;
        const top = res.final.filter((x) => x.league === row.league).sort((a, b) => a.rank - b.rank)[0]!;
        expect(row.gamesBehind).toBe((top.wins - row.wins + (row.losses - top.losses)) / 2);
      }
      for (const lg of ['east', 'west'] as const) {
        const rows = res.final.filter((x) => x.league === lg).sort((a, b) => a.rank - b.rank);
        for (let k = 1; k < rows.length; k++) expect(rows[k - 1]!.pct).toBeGreaterThanOrEqual(rows[k]!.pct);
      }
    }
    expect(total / n).toBeGreaterThan(1.8);
    expect(total / n).toBeLessThan(3.4);
    expect(maxTies).toBeLessThanOrEqual(10);
    expect(half).toBe(true);
    expect(SEASON.tieRate).toBeGreaterThan(0);
  });
  it('戦力が高いほど勝率が高い傾向（相関が正）', () => {
    const xs = r.final.map((x) => r.strength[x.teamId]!);
    const ys = r.final.map((x) => x.pct);
    const mx = xs.reduce((a, b) => a + b) / 12;
    const my = ys.reduce((a, b) => a + b) / 12;
    const cov = xs.reduce((s, x, i) => s + (x - mx) * (ys[i]! - my), 0);
    expect(cov).toBeGreaterThan(0);
  });
  it('個人成績が妥当な範囲', () => {
    for (const b of Object.values(r.batting)) {
      expect(b.avg).toBeGreaterThanOrEqual(0.15);
      expect(b.avg).toBeLessThanOrEqual(0.355);
      expect(b.hr).toBeLessThanOrEqual(b.hits);
      expect(b.hr).toBeGreaterThanOrEqual(0);
    }
    for (const p of Object.values(r.pitching)) {
      expect(p.era).toBeGreaterThanOrEqual(1);
      expect(p.era).toBeLessThanOrEqual(7.5);
      expect(p.wins).toBeGreaterThanOrEqual(0);
      expect(p.losses).toBeGreaterThanOrEqual(0);
    }
    expect(Object.values(r.batting).length).toBe(12 * 13);
    for (const lg of ['east', 'west'] as const) {
      const a = r.awards[lg];
      expect(a.mvp).not.toBeNull();
      expect(a.battingAvg).not.toBeNull();
      expect(a.saves).not.toBeNull();
    }
  });
  it('育成選手は一軍成績を持たない', () => {
    for (const t of league.teams) {
      for (const p of t.players) if (p.squad === 'development') expect(r.batting[p.id] ?? r.pitching[p.id]).toBeUndefined();
    }
  });
  it('同一シードで再現、異なるシードで異なる', () => {
    const f = (s: string) => simulateSeason(league.teams, 1, createRng(s));
    expect(f('a')).toEqual(f('a'));
    expect(f('a').final).not.toEqual(f('b').final);
  });
  it('速度：1シーズン50ms以内', () => {
    simulateSeason(league.teams, 1, createRng('w'));
    const ms = cpuMsBest(() => simulateSeason(league.teams, 1, createRng('t')));
    console.log(`simulateSeason: ${ms.toFixed(1)}ms`);
    expect(ms).toBeLessThan(50 * machineSlowdown());
  });
});

describe('postseason', () => {
  const season = simulateSeason(league.teams, 1, createRng('ps'));
  it('CS上位3球団と日本一が決まる', () => {
    const p = simulatePostseason(season, cloneRng(createRng('p')));
    for (const lg of ['east', 'west'] as const) {
      expect(p.csTeams[lg]).toHaveLength(3);
      const rank1 = season.final.find((r) => r.league === lg && r.rank === 1)!.teamId;
      expect(p.csTeams[lg][0]).toBe(rank1);
      expect(p.finalStage[lg].teamA).toBe(rank1);
      expect(p.finalStage[lg].winsA).toBeGreaterThanOrEqual(1);
    }
    expect([p.japanSeries.teamA, p.japanSeries.teamB]).toContain(p.champion);
    const js = p.japanSeries;
    expect(Math.max(js.winsA, js.winsB)).toBe(4);
    expect(Math.min(js.winsA, js.winsB)).toBeLessThan(4);
  });
  it('playSeries：先取数・アドバンテージ・再現', () => {
    const s = { a: 50, b: 50 };
    const r = playSeries(createRng('q'), 'a', 'b', s, 4, 1);
    expect(Math.max(r.winsA, r.winsB)).toBe(4);
    expect(playSeries(createRng('q'), 'a', 'b', s, 4, 1)).toEqual(r);
    expect(playSeries(createRng('q'), 'a', 'b', { a: 99, b: 1 }, 4).winner).toBe('a');
  });
});

describe('playSeason / playYear', () => {
  const g = newGame('py');
  it('登録日数が加算され、育成は加算されない。入力は不変', () => {
    const snap = JSON.stringify(g);
    const r = playSeason(g);
    expect(JSON.stringify(g)).toBe(snap);
    expect(r.state.year).toBe(1);
    const stat = (id: string) => id in r.season.batting || id in r.season.pitching;
    let counted = 0;
    for (const t of r.state.teams) {
      for (const p of t.players) {
        const before = g.teams.find((x) => x.id === t.id)!.players.find((x) => x.id === p.id)!;
        if (stat(p.id)) {
          expect(p.faRights.serviceDays).toBeGreaterThan(before.faRights.serviceDays);
          counted++;
        } else {
          expect(p.faRights.serviceDays).toBe(before.faRights.serviceDays);
        }
      }
    }
    expect(counted).toBe(12 * 28);
  });
  it('playYear（全自動）：year+1、再現性、10年回せる、1年200ms以内', () => {
    const r = playYear(g, { autoPlayerTeam: true });
    expect(r.state.year).toBe(2);
    expect(r.state.phase).toBe('ready');
    expect(playYear(g, { autoPlayerTeam: true })).toEqual(r);
    let s = g;
    const champs = new Set<string>();
    // 1年ごとの CPU 時間を測り、中央値で判定する（並列テスト実行中の CPU 競合による外れ値の年に引きずられない）
    const per: number[] = [];
    for (let i = 0; i < 10; i++) {
      per.push(
        cpuMs(() => {
          const y = playYear(s, { autoPlayerTeam: true, ignoreGameOver: true });
          s = y.state;
          champs.add(y.postseason.champion);
        }),
      );
    }
    const ms = [...per].sort((a, b) => a - b)[Math.floor(per.length / 2)] as number;
    console.log(`playYear avg: ${ms.toFixed(1)}ms`);
    // 1年全体（シーズン＋ドラフト＋FA＋契約更改＋成長）は CPU 時間（JIT・GC スレッド込み）で測る。シーズン単体の50ms基準は別テスト
    // 他のプロセスで CPU が混んでいるときは、その分だけ上限を緩める（空いていれば200ms）
    const slow = machineSlowdown();
    console.log(`machine slowdown: ${slow.toFixed(1)}`);
    expect(ms).toBeLessThan(200 * slow);
    expect(s.year).toBe(11);
    expect(champs.size).toBeGreaterThan(1);
  });
});

describe('直近シーズン成績の取得API（一軍・二軍）', () => {
  const g = newGame('stats');
  it('開始時は前年成績（year=0）が入る。一軍の主力は一軍成績、育成は二軍成績のみ', () => {
    expect(g.lastSeasonStats.year).toBe(0);
    for (const t of g.teams) {
      const ft = selectFirstTeam(t);
      for (const p of [...ft.lineup, ...ft.rotation]) {
        const s = getLastSeasonStats(g, p.id);
        expect(s.first?.kind).toBe(p.kind);
        expect(s.first?.level).toBe('first');
        expect(s.farm).toBeNull();
      }
      for (const p of t.players) {
        if (p.squad !== 'development') continue;
        const s = getLastSeasonStats(g, p.id);
        expect(s.first).toBeNull();
        if (s.farm) {
          expect(s.farm.kind).toBe(p.kind);
          expect(s.farm.level).toBe('farm');
          expect(absenceReason(g, p.id)).toBeNull(); // 成績のある選手に理由は付かない
        } else {
          expect(['injury', 'development_noplay']).toContain(absenceReason(g, p.id)?.kind); // 出場なしには理由が付く
        }
      }
    }
  });
  it('一軍出場が少ない選手（打数・投球回が閾値未満）には一軍が少なければ二軍も付く', () => {
    const r = simulateSeason(g.teams, 1, createRng('farm'));
    for (const [id, l] of Object.entries(r.batting)) expect(id in r.farmBatting).toBe(l.ab < STATS.farm.minAb);
    for (const [id, l] of Object.entries(r.pitching)) expect(id in r.farmPitching).toBe(l.ip < STATS.farm.minIp);
    // 一軍に出ていない選手は全員二軍成績を持つ
    for (const t of g.teams) for (const p of t.players) {
      if (!(p.id in r.batting) && !(p.id in r.pitching)) expect(p.id in r.farmBatting || p.id in r.farmPitching || p.id in r.absences).toBe(true);
    }
    // 二軍成績は FA 登録日数・表彰に影響しない（farm のみの選手は登録日数が増えない）
    const teams = applyServiceDays(g.teams, r);
    for (const t of teams) for (const p of t.players) {
      const before = g.teams.flatMap((x) => x.players).find((x) => x.id === p.id)!;
      if (!(p.id in r.batting) && !(p.id in r.pitching)) expect(p.faRights.serviceDays).toBe(before.faRights.serviceDays);
    }
  });
  it('二軍の出場量はばらつき、HR・打数・投球回が現実的な範囲に収まる', () => {
    const ab: number[] = [];
    const hr: number[] = [];
    const spIp: number[] = [];
    const rpIp: number[] = [];
    let regulars = 0;
    for (let y = 0; y < 5; y++) {
      const r = simulateSeason(g.teams, 1 + y, createRng(`farmdist${y}`));
      for (const t of g.teams) {
        let reg = 0;
        for (const p of t.players) {
          const b = r.farmBatting[p.id];
          if (b) {
            ab.push(b.ab);
            hr.push(b.hr);
            if (b.ab >= 300) reg++;
          }
          const q = r.farmPitching[p.id];
          if (q && p.kind === 'pitcher') (p.pitcherRole === 'starter' ? spIp : rpIp).push(q.ip);
        }
        regulars += reg;
      }
    }
    const mean = (a: number[]): number => a.reduce((x, y) => x + y, 0) / a.length;
    expect(Math.max(...ab)).toBeLessThanOrEqual(400);
    expect(mean(ab)).toBeGreaterThan(130);
    expect(mean(ab)).toBeLessThan(260);
    expect(Math.min(...ab)).toBeLessThan(100); // 控え・育成は少ない
    expect(regulars / (5 * g.teams.length)).toBeLessThan(5); // 300打数以上は1球団数人
    expect(Math.max(...hr)).toBeLessThanOrEqual(25);
    expect(hr.filter((x) => x >= 10).length / hr.length).toBeLessThan(0.08);
    expect(hr.filter((x) => x <= 5).length / hr.length).toBeGreaterThan(0.7);
    expect(Math.max(...spIp)).toBeLessThanOrEqual(120);
    expect(mean(spIp)).toBeLessThan(90);
    expect(Math.max(...rpIp)).toBeLessThanOrEqual(70);
    expect(mean(rpIp)).toBeLessThan(40);
  });
  it('二軍成績は同一シードで再現し、新人（未所属）は成績なし', () => {
    expect(simulateSeason(g.teams, 1, createRng('farm2'))).toEqual(simulateSeason(g.teams, 1, createRng('farm2')));
    expect(getLastSeasonStats(g, 'nobody')).toEqual({ first: null, farm: null });
  });
  it('シーズン後は当年成績（一軍・二軍）に置き換わり、再現性がある', () => {
    const r = playSeason(g);
    expect(r.state.lastSeasonStats.year).toBe(1);
    expect(r.state.lastSeasonStats.batting).toEqual(r.season.batting);
    expect(r.state.lastSeasonStats.farmBatting).toEqual(r.season.farmBatting);
    expect(r.state.lastSeasonStats.farmPitching).toEqual(r.season.farmPitching);
    const y = playYear(g);
    expect(y.state.lastSeasonStats.year).toBe(1);
  });
});
