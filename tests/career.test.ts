import { describe, expect, it } from 'vitest';
import { ABSENCE, CAREER } from '../src/data/balance';
import { INJURY_PARTS } from '../src/data/injuries';
import { moveManyToPool } from '../src/sim/contracts';
import { openFaMarket } from '../src/sim/fa';
import { findPlayerAnywhere, absenceReason, applySeasonCareerHighs, careerHigh, seasonScore } from '../src/sim/career';
import { calcOverall } from '../src/sim/player';
import { playSeason } from '../src/sim/year';
import { newGame } from './helpers';
import type { BattingLine, GameState } from '../src/sim/types';

const g = newGame('career');
const all = (s: GameState) => s.teams.flatMap((t) => t.players);

describe('前年に出場がなかった理由（absenceReason）', () => {
  it('成績のある選手には付かない。出場なしの選手には故障（部位つき）か育成の出場機会なしの理由が付く。決定的', () => {
    let injuries = 0;
    let noPlay = 0;
    let withStats = 0;
    for (const p of all(g)) {
      const s = g.lastSeasonStats;
      const has = p.id in s.batting || p.id in s.pitching || p.id in s.farmBatting || p.id in s.farmPitching;
      const r = absenceReason(g, p.id);
      if (has) {
        withStats++;
        expect(r).toBeNull();
      } else {
        expect(r).not.toBeNull();
        if (r!.kind === 'injury') {
          injuries++;
          expect(INJURY_PARTS.some((part) => r!.label === `${part}のけが`)).toBe(true);
          expect(r!.part).toBeDefined();
        } else if (r!.kind === 'development_noplay') {
          noPlay++;
          expect(r!.label).toBe('出場無し');
          expect(p.squad).toBe('development');
        }
      }
    }
    expect(withStats).toBeGreaterThan(500);
    expect(injuries).toBeGreaterThan(0);
    expect(noPlay).toBeGreaterThan(0);
    // 一軍の選手（成績のある選手）には付けない：故障は一軍に入らない選手の一部だけ
    expect(injuries / all(g).length).toBeLessThan(ABSENCE.injuryRate * 2);
    expect(absenceReason(g, 'zzz')).toBeNull();
  });
  it('新人（今回のドラフトで入団）は「入団前」', () => {
    const base = playSeason(g).state;
    const rookie = { ...all(base)[0]!, id: 'newbie', draftYear: base.year + 1 };
    const st: GameState = { ...base, year: base.year + 1, teams: base.teams.map((t, i) => (i === 0 ? { ...t, players: [...t.players, rookie] } : t)) };
    expect(absenceReason(st, 'newbie')).toEqual({ kind: 'rookie', label: '入団前' });
  });
  it('シーズン後も同様（成績がない選手に理由が付く）。再現性がある', () => {
    const y = playSeason(g);
    const s = y.state.lastSeasonStats;
    for (const p of all(y.state)) {
      const has = p.id in s.batting || p.id in s.pitching || p.id in s.farmBatting || p.id in s.farmPitching;
      if (!has && p.draftYear !== y.state.year) expect(absenceReason(y.state, p.id)).not.toBeNull();
    }
    expect(playSeason(g).season.absences).toEqual(y.season.absences);
  });
});

describe('自由契約プールの選手の出場なし', () => {
  it('開始時の自由契約プールの即戦力（ランクB以上）は、前年の出場が「なし」か「極端に少ない」で、故障の理由が必ず付く', () => {
    expect(g.freeAgentPool.length).toBeGreaterThan(0);
    let none = 0;
    let few = 0;
    for (const e of g.freeAgentPool) {
      const s = g.lastSeasonStats;
      const p = e.player;
      if (calcOverall(p) < ABSENCE.poolLimitedOverall) continue; // ランクC以下の即戦力級は対象外
      const r = absenceReason(g, p.id)!;
      expect(r.kind).toBe('injury');
      expect(r.part).toBeDefined();
      expect(r.label.startsWith(r.part!)).toBe(true);
      expect(p.id in s.farmBatting || p.id in s.farmPitching).toBe(false); // 二軍も出場なし
      const line = s.batting[p.id] ?? s.pitching[p.id];
      if (!line) none++;
      else {
        few++;
        expect(r.limited).toBe(true);
        if ('ab' in line) expect(line.games).toBeLessThan(10);
        else expect((line as { ip: number }).ip).toBeLessThan(10);
      }
    }
    expect(none + few).toBe(g.freeAgentPool.filter((e) => calcOverall(e.player) >= ABSENCE.poolLimitedOverall).length);
  });
  it('戦力外になってプールに入るランクB以上の選手も、同じ扱い（出場なし or 極端に少ない＋理由）。ランクC以下は変わらない', () => {
    const star = all(g).find((p) => p.squad === 'regular' && calcOverall(p) >= 65 && g.lastSeasonStats.batting[p.id] !== undefined && p.kind === 'batter')!;
    const lowP = all(g).find((p) => p.squad === 'regular' && calcOverall(p) < 60 && g.lastSeasonStats.batting[p.id] !== undefined)!;
    const owner = g.teams.find((t) => t.players.some((x) => x.id === star.id))!;
    const r = moveManyToPool(g, owner.id, [star], g.year);
    const rr = absenceReason(r.state, star.id)!;
    expect(rr.kind).toBe('injury');
    const line = r.state.lastSeasonStats.batting[star.id];
    if (line) expect(line.games).toBeLessThan(10);
    expect(star.id in r.state.lastSeasonStats.farmBatting).toBe(false);
    // 他の選手の成績は変わらない。ランクC以下は変えない
    const owner2 = g.teams.find((t) => t.players.some((x) => x.id === lowP.id))!;
    const r2 = moveManyToPool(g, owner2.id, [lowP], g.year);
    expect(r2.state.lastSeasonStats.batting[lowP.id]).toEqual(g.lastSeasonStats.batting[lowP.id]);
    expect(absenceReason(r2.state, lowP.id)).toBeNull();
    expect(r.state.lastSeasonStats.batting[lowP.id]).toEqual(g.lastSeasonStats.batting[lowP.id]);
    // 決定的
    expect(moveManyToPool(g, owner.id, [star], g.year).state.lastSeasonStats).toEqual(r.state.lastSeasonStats);
  });
  it('ランクS・Aの選手で、プールにいて出場なしなら、必ず「けが」（部位つき・決定的）。Bより下は理由なしにはならない（その他）', () => {
    const star = all(g).find((p) => calcOverall(p) >= 75)!;
    const low = all(g).find((p) => calcOverall(p) < 60 && p.squad === 'regular')!;
    const mk = (p: typeof star, id: string) => ({ ...p, id });
    const st: GameState = {
      ...g,
      freeAgentPool: [
        { player: mk(star, 'poolStar'), fromTeamId: 'team-1', releasedYear: 0, offseasons: 0, score: 60 },
        { player: mk(low, 'poolLow'), fromTeamId: 'team-1', releasedYear: 0, offseasons: 0, score: 40 },
      ],
    };
    const a = absenceReason(st, 'poolStar')!;
    expect(a.kind).toBe('injury');
    expect(INJURY_PARTS.some((part) => a.label === `${part}のけが`)).toBe(true);
    expect(absenceReason(st, 'poolStar')).toEqual(a);
    expect(absenceReason(st, 'poolLow')?.kind).not.toBe('injury'); // B 以下はプールだけでは故障にならない（従来どおり）
  });
});

describe('FA市場・自由契約プールの選手のキャリアハイ・出場なしの理由', () => {
  it('開始時の自由契約プールの即戦力（プロ2年目以上）にも、一軍または二軍のキャリアハイがある', () => {
    let n = 0;
    for (const e of g.freeAgentPool) {
      if (e.player.proYears < 2) continue;
      n++;
      const c = careerHigh(g, e.player.id);
      expect(c).not.toBeNull();
      expect(c!.level).toBe('first'); // 即戦力級（支配下・総合力35以上）は一軍のキャリアハイ
      expect(c!.kind).toBe(e.player.kind);
    }
    expect(n).toBeGreaterThan(0);
  });
  it('FA市場に出た選手も、キャリアハイと出場なしの理由を引ける（球団所属時の記録を保持）', () => {
    const opened = openFaMarket(g);
    expect(opened.fa!.entries.length).toBeGreaterThan(0);
    for (const e of opened.fa!.entries) {
      // 市場に出た選手は teams にいない
      expect(opened.teams.some((t) => t.players.some((p) => p.id === e.player.id))).toBe(false);
      const before = careerHigh(g, e.player.id); // 球団所属時
      expect(before).not.toBeNull();
      expect(careerHigh(opened, e.player.id)).toEqual(before);
      expect(findPlayerAnywhere(opened, e.player.id)?.id).toBe(e.player.id);
    }
  });
  it('戦力外・売れ残りでプールに入った選手もキャリアハイを保持。findPlayerAnywhere は球団・FA市場・プールの順に探す', () => {
    const star = all(g).find((p) => p.careerHigh)!;
    const owner = g.teams.find((t) => t.players.some((x) => x.id === star.id))!;
    const r = moveManyToPool(g, owner.id, [star], g.year);
    expect(r.state.teams.some((t) => t.players.some((p) => p.id === star.id))).toBe(false);
    expect(careerHigh(r.state, star.id)).toEqual(careerHigh(g, star.id));
    expect(findPlayerAnywhere(r.state, star.id)?.id).toBe(star.id);
    expect(absenceReason(r.state, star.id)).not.toBeUndefined();
    expect(findPlayerAnywhere(g, 'zzz')).toBeUndefined();
    expect(careerHigh(g, 'zzz')).toBeNull();
  });
});

describe('キャリアハイ', () => {
  it('開始時：プロ2年目以上の支配下（総合力35以上）には一軍のキャリアハイ、それ以外のプロ2年目以上（育成など）には二軍のキャリアハイ。新人（プロ1年目で記録なし）は null（決定的）', () => {
    let first = 0;
    let farm = 0;
    for (const p of all(g)) {
      const c = careerHigh(g, p.id);
      const hasLast = p.id in g.lastSeasonStats.batting || p.id in g.lastSeasonStats.pitching || p.id in g.lastSeasonStats.farmBatting || p.id in g.lastSeasonStats.farmPitching;
      if (p.proYears < 2) {
        // 新人：前年の成績（一軍・二軍）があれば、その記録だけ。なければ null
        if (!hasLast) expect(c).toBeNull();
        continue;
      }
      // プロ2年目は過去が前年（実成績）だけ。前年に一軍の規定（打数・投球回）を満たさなければ一軍のキャリアハイはなく、二軍や記録なしになりうる
      if (p.proYears === 2 && (c === null || (c.level === 'farm' && p.squad === 'regular' && calcOverall(p) >= CAREER.minOverall))) continue;
      expect(c).not.toBeNull();
      expect(c!.kind).toBe(p.kind);
      expect(c!.year).toBeLessThanOrEqual(0);
      expect(c!.year).toBeGreaterThan(-CAREER.maxSeasons);
      expect(Object.is(c!.year, -0)).toBe(false);
      if (p.squad === 'regular' && calcOverall(p) >= CAREER.minOverall) {
        expect(c!.level).toBe('first');
        first++;
        if (c!.kind === 'batter') expect((c!.line as BattingLine).ab).toBeGreaterThanOrEqual(CAREER.minAb);
      } else {
        expect(c!.level).toBe('farm'); // 一軍がなければ二軍のキャリアハイ
        farm++;
        if (c!.kind === 'batter') expect((c!.line as BattingLine).ab).toBeGreaterThanOrEqual(CAREER.farmMinAb);
      }
      if (c!.kind === 'batter') {
        const b = c!.line as BattingLine;
        expect(b.avg).toBeGreaterThan(0.1);
        expect(b.avg).toBeLessThan(0.45);
      }
    }
    expect(first).toBeGreaterThan(300);
    expect(farm).toBeGreaterThan(20);
    expect(careerHigh(g, 'zzz')).toBeNull();
    expect(newGame('career').teams).toEqual(g.teams); // 再現性
  });
  it('一軍があれば一軍を優先して返し、一軍がなければ二軍を返す', () => {
    const p = all(g).find((x) => x.careerHigh)!;
    const farmLine: BattingLine = { games: 100, ab: 300, hits: 90, hr: 9, rbi: 40, sb: 3, avg: 0.3 };
    const both = { ...g, teams: g.teams.map((t) => ({ ...t, players: t.players.map((x) => (x.id === p.id ? { ...x, farmCareerHigh: { year: 0, kind: x.kind, line: farmLine } } : x)) })) };
    expect(careerHigh(both, p.id)!.level).toBe('first');
    const onlyFarm = { ...g, teams: g.teams.map((t) => ({ ...t, players: t.players.map((x) => (x.id === p.id ? { ...x, careerHigh: undefined, farmCareerHigh: { year: 0, kind: x.kind, line: farmLine } } : x)) })) };
    expect(careerHigh(onlyFarm, p.id)).toEqual({ year: 0, kind: p.kind, line: farmLine, level: 'farm' });
  });
  it('能力の高い選手ほどキャリアハイの評価が高い（現実味のある範囲）', () => {
    const sc = (p: ReturnType<typeof all>[number]) => (p.careerHigh ? seasonScore(p.careerHigh.kind, p.careerHigh.line) : null);
    const batters = all(g).filter((p) => p.kind === 'batter' && p.careerHigh);
    const top = batters.filter((p) => calcOverall(p) >= 70).map(sc).filter((x): x is number => x !== null && isFinite(x));
    const low = batters.filter((p) => calcOverall(p) < 55).map(sc).filter((x): x is number => x !== null && isFinite(x));
    expect(top.length).toBeGreaterThan(5);
    expect(low.length).toBeGreaterThan(5);
    expect(top.reduce((a, b) => a + b, 0) / top.length).toBeGreaterThan(low.reduce((a, b) => a + b, 0) / low.length);
  });
  it('シーズン終了時に、今季の成績がキャリアハイを上回れば更新される。下回れば更新されない', () => {
    const p = all(g).find((x) => x.kind === 'batter' && x.careerHigh)!;
    const better: BattingLine = { games: 143, ab: 550, hits: 220, hr: 60, rbi: 160, sb: 40, avg: 0.4 };
    const worse: BattingLine = { games: 60, ab: 160, hits: 30, hr: 0, rbi: 5, sb: 0, avg: 0.19 };
    const up = applySeasonCareerHighs(g.teams, { [p.id]: better }, {}, 1);
    expect(up.flatMap((t) => t.players).find((x) => x.id === p.id)!.careerHigh).toEqual({ year: 1, kind: 'batter', line: better });
    const same = applySeasonCareerHighs(g.teams, { [p.id]: worse }, {}, 1);
    expect(same.flatMap((t) => t.players).find((x) => x.id === p.id)!.careerHigh).toEqual(p.careerHigh);
    // 打数が少ないシーズンは対象外
    const few = applySeasonCareerHighs(g.teams, { [p.id]: { ...better, ab: CAREER.minAb - 1 } }, {}, 1);
    expect(few.flatMap((t) => t.players).find((x) => x.id === p.id)!.careerHigh).toEqual(p.careerHigh);
  });
  it('二軍のキャリアハイも、二軍成績が上回れば更新される（二軍の最低出場は別）', () => {
    const p = all(g).find((x) => x.kind === 'batter' && x.farmCareerHigh)!;
    const good: BattingLine = { games: 120, ab: 400, hits: 160, hr: 30, rbi: 100, sb: 10, avg: 0.4 };
    const up = applySeasonCareerHighs(g.teams, {}, {}, 1, { [p.id]: good }, {});
    const q = up.flatMap((t) => t.players).find((x) => x.id === p.id)!;
    expect(q.farmCareerHigh).toEqual({ year: 1, kind: 'batter', line: good });
    expect(q.careerHigh).toEqual(p.careerHigh); // 一軍は変わらない
    const few = applySeasonCareerHighs(g.teams, {}, {}, 1, { [p.id]: { ...good, ab: CAREER.farmMinAb - 1 } }, {});
    expect(few.flatMap((t) => t.players).find((x) => x.id === p.id)!.farmCareerHigh).toEqual(p.farmCareerHigh);
    // 一軍の最低出場は打数50（二軍は100）
    const minor = { ...good, ab: 60, hits: 24 };
    const f2 = applySeasonCareerHighs(g.teams, { [p.id]: minor }, {}, 1);
    expect(f2.flatMap((t) => t.players).find((x) => x.id === p.id)!.careerHigh?.year).toBe(1);
  });
  it('playSeason で更新され、一軍成績を残した選手は1年目以降のキャリアハイを持つ', () => {
    const y = playSeason(g);
    const star = all(y.state).find((p) => p.kind === 'batter' && (y.season.batting[p.id]?.ab ?? 0) >= CAREER.minAb)!;
    const c = careerHigh(y.state, star.id)!;
    expect(c).not.toBeNull();
    expect(seasonScore('batter', c.line)).toBeGreaterThanOrEqual(seasonScore('batter', y.season.batting[star.id]!));
  });
});
