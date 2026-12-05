import { LEAGUE, POSTSEASON } from '../data/balance';
import { experienceEdge } from './experience';
import { winProbability } from './season';
import { nextFloat, type RngState } from './rng';
import type { LeagueId, PostseasonResult, SeasonResult, SeriesResult } from './types';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** 先に winsNeeded 勝した方が勝者。advantageA は A の開始時勝ち数（1位のアドバンテージ） */
export function playSeries(
  rng: RngState,
  teamA: string,
  teamB: string,
  strength: Readonly<Record<string, number>>,
  winsNeeded: number,
  advantageA = 0,
  /** 短期決戦の経験による A の1試合の勝率補正（experience.ts の experienceEdge。省略は0） */
  edge = 0,
): SeriesResult {
  const p = clamp(winProbability(strength[teamA] as number, strength[teamB] as number, POSTSEASON.homeAdvantage) + edge, 0.05, 0.95);
  let a = advantageA;
  let b = 0;
  while (a < winsNeeded && b < winsNeeded) {
    if (nextFloat(rng) < p) a++;
    else b++;
  }
  return { teamA, teamB, winsA: a, winsB: b, winner: a >= winsNeeded ? teamA : teamB, ...(edge !== 0 ? { experienceEdge: edge } : {}) };
}

/**
 * CS（各リーグ上位3球団）→ 日本シリーズ。
 * ファーストステージ：2位 vs 3位（先に2勝）。ファイナル：1位 vs 勝者（先に4勝、1位に1勝のアドバンテージ）。
 * 日本シリーズ：両リーグ優勝球団（先に4勝）。
 */
export function simulatePostseason(season: SeasonResult, rng: RngState, experience?: Readonly<Record<string, number>>): PostseasonResult {
  const edgeOf = (a: string, b: string): number => (experience ? experienceEdge(experience[a] ?? 0, experience[b] ?? 0) : 0);
  const csTeams = {} as Record<LeagueId, string[]>;
  const firstStage = {} as Record<LeagueId, SeriesResult>;
  const finalStage = {} as Record<LeagueId, SeriesResult>;
  for (const lg of LEAGUE.leagues) {
    const top = season.final
      .filter((r) => r.league === lg && r.rank <= POSTSEASON.csTeamsPerLeague)
      .sort((a, b) => a.rank - b.rank)
      .map((r) => r.teamId);
    csTeams[lg] = top;
    firstStage[lg] = playSeries(rng, top[1] as string, top[2] as string, season.strength, POSTSEASON.firstStageWins, 0, edgeOf(top[1] as string, top[2] as string));
    finalStage[lg] = playSeries(
      rng,
      top[0] as string,
      firstStage[lg].winner,
      season.strength,
      POSTSEASON.finalStageWins,
      POSTSEASON.finalStageAdvantage,
      edgeOf(top[0] as string, firstStage[lg].winner),
    );
  }
  const [l1, l2] = LEAGUE.leagues;
  const japanSeries = playSeries(rng, finalStage[l1].winner, finalStage[l2].winner, season.strength, POSTSEASON.japanSeriesWins, 0, edgeOf(finalStage[l1].winner, finalStage[l2].winner));
  const teamsIn = new Set(Object.values(csTeams).flat());
  const used = experience ? Object.fromEntries([...teamsIn].map((id) => [id, experience[id] ?? 0])) : undefined;
  return { year: season.year, csTeams, firstStage, finalStage, japanSeries, champion: japanSeries.winner, ...(used ? { experience: used } : {}) };
}
