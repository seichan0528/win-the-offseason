import { describe, expect, it } from 'vitest';
import { CAREER } from '../src/data/balance';
import { findPlayerAnywhere, recentFirstTeamLines, seasonScore } from '../src/sim/career';
import { openFaMarket } from '../src/sim/fa';
import { advanceToDraft } from '../src/sim/offseasonFlow';
import { playSeason } from '../src/sim/year';
import type { GameState, Player } from '../src/sim/types';
import { autoOffseason, newGame } from './helpers';

/** 球団・自由契約プール・FA市場の全選手 */
function everyone(s: GameState): Player[] {
  return [...s.teams.flatMap((t) => t.players), ...s.freeAgentPool.map((e) => e.player), ...(s.fa?.entries.map((e) => e.player) ?? [])];
}

/** キャリアハイが前年のものなら、前年成績（一軍／二軍）と完全に一致する。直近成績は前年のものが前年成績と一致し、件数は上限以内 */
function expectConsistent(s: GameState): void {
  const st = s.lastSeasonStats;
  for (const p of everyone(s)) {
    const first = p.kind === 'batter' ? st.batting[p.id] : st.pitching[p.id];
    const farm = p.kind === 'batter' ? st.farmBatting[p.id] : st.farmPitching[p.id];
    if (p.careerHigh && p.careerHigh.year === st.year) expect(p.careerHigh.line).toEqual(first);
    if (p.farmCareerHigh && p.farmCareerHigh.year === st.year) expect(p.farmCareerHigh.line).toEqual(farm);
    if (p.careerHigh) expect(p.careerHigh.year).toBeLessThanOrEqual(st.year);
    const rf = p.recentFirst ?? [];
    expect(rf.length).toBeLessThanOrEqual(CAREER.recentSeasons);
    const last = rf.find((r) => r.year === st.year);
    if (last) expect(last.line).toEqual(first);
    // 前年の一軍成績があり、キャリアハイの対象になるなら、ベストは前年以上
    if (first && p.careerHigh) expect(seasonScore(p.kind, p.careerHigh.line)).toBeGreaterThanOrEqual(seasonScore(p.kind, first));
    for (let i = 1; i < rf.length; i++) expect(rf[i - 1]!.year).toBeGreaterThan(rf[i]!.year);
  }
}

describe('キャリアハイ・直近成績と前年成績の整合', () => {
  it('開始時：キャリアハイが前年なら前年成績と一致（球団・プール）', () => {
    for (const seed of ['cc-1', 'cc-2', 'cc-3']) expectConsistent(newGame(seed));
  });
  it('毎年（シーズン後・戦力外・FA宣言・自由契約・翌年）でも一致', () => {
    let s = newGame('cc-4');
    for (let y = 0; y < 3; y++) {
      s = autoOffseason(s); // 開始時ドラフト等を通して次のシーズンへ
      const played = playSeason(s);
      expectConsistent(played.state);
      const adv = advanceToDraft(played.state).state;
      expectConsistent(adv);
      expectConsistent(openFaMarket(adv));
      s = played.state;
    }
  });
  it('開始時に直近成績（前年＋過去）を持ち、recentFirstTeamLines は直近3年に絞る', () => {
    const s = newGame('cc-5');
    const p = s.teams.flatMap((t) => t.players).find((x) => (x.recentFirst?.length ?? 0) >= 2) as Player;
    expect(p).toBeTruthy();
    const lines = recentFirstTeamLines(s, p.id);
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines.length).toBeLessThanOrEqual(3);
    expect(lines[0]!.year).toBeLessThanOrEqual(s.lastSeasonStats.year);
    for (const l of lines) expect(l.year).toBeGreaterThan(s.lastSeasonStats.year - 3);
    expect(findPlayerAnywhere(s, p.id)).toBe(p);
  });
  it('シーズン後に今季の一軍成績が先頭に入り、4年分は持たない', () => {
    let s = newGame('cc-6');
    for (let y = 0; y < 4; y++) {
      s = playSeason(s).state;
      s = autoOffseason(s);
    }
    for (const p of everyone(s)) expect((p.recentFirst ?? []).length).toBeLessThanOrEqual(CAREER.recentSeasons);
    const withRecent = s.teams.flatMap((t) => t.players).filter((p) => p.recentFirst?.some((r) => r.year === s.lastSeasonStats.year));
    expect(withRecent.length).toBeGreaterThan(0);
  });
  it('決定的', () => {
    expect(JSON.stringify(newGame('cc-7'))).toBe(JSON.stringify(newGame('cc-7')));
  });
});
