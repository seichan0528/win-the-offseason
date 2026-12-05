/**
 * キャリアハイ（過去のシーズンの一軍成績のベスト）と、前年に出場がなかった理由。
 *   careerHigh：打者は打率・本塁打・打点・盗塁、投手は勝利・防御率・セーブ・ホールドなどを総合したベストシーズンの成績。
 *   開始時のプロ在籍選手（支配下で一軍級の総合力）は、年齢・能力・プロ年数から過去のベストシーズンを決定的に生成する。
 *   以降は毎シーズン終了時に更新する（playSeason）。
 */
import { ABSENCE, CAREER } from '../data/balance';
import { INJURY_PARTS } from '../data/injuries';
import { calcOverall } from './player';
import { createRng, nextInt, type RngState } from './rng';
import { batterLine, pitcherLine } from './season';
import type { Absence, BattingLine, CareerHigh, GameState, PitchingLine, Player, Team } from './types';

/** ベストシーズンの評価値（打者：打率・本塁打・打点・盗塁、投手：勝利・防御率・セーブ・ホールド） */
export function seasonScore(kind: 'batter' | 'pitcher', line: BattingLine | PitchingLine): number {
  if (kind === 'batter') {
    const b = line as BattingLine;
    return b.ab < CAREER.minAb ? -Infinity : (b.avg - 0.24) * 400 + b.hr * 0.8 + b.rbi * 0.25 + b.sb * 0.4;
  }
  const q = line as PitchingLine;
  return q.ip < CAREER.minIp ? -Infinity : (4 - q.era) * (q.ip / 10) + q.wins * 0.6 + q.saves * 0.5 + q.holds * 0.3;
}

/** 選手の過去のベストシーズン（記録がなければ null）。UI 用 */
export function careerHigh(state: Pick<GameState, 'teams'>, playerId: string): CareerHigh | null {
  for (const t of state.teams) {
    const p = t.players.find((x) => x.id === playerId);
    if (p) return p.careerHigh ?? null;
  }
  return null;
}

/**
 * 開始時のプロ在籍選手の過去のベストシーズンを生成する（決定的。rng を消費する）。
 * 対象は、支配下でプロ2年目以上、総合力が CAREER.minOverall 以上の選手。最大 CAREER.maxSeasons 年ぶんのシーズンを、
 * 現在の能力から作った成績のうち最も良いものとする。年度は「前年＝0、その前＝-1…」。
 */
export function generateStartingCareerHighs(rng: RngState, teams: readonly Team[]): Team[] {
  return teams.map((t) => ({
    ...t,
    players: t.players.map((p) => {
      if (p.squad !== 'regular' || p.proYears < 2 || calcOverall(p) < CAREER.minOverall) return p;
      const seasons = Math.min(p.proYears - 1, CAREER.maxSeasons);
      let best: CareerHigh | null = null;
      let bestScore = -Infinity;
      for (let k = 0; k < seasons; k++) {
        const line = p.kind === 'batter' ? batterLine(rng, p, true) : pitcherLine(rng, p, p.pitcherRole === 'starter' ? 'starter' : p.pitcherRole === 'closer' ? 'closer' : 'reliever', 0.5, 71);
        const score = seasonScore(p.kind, line);
        if (score > bestScore) {
          bestScore = score;
          best = { year: 0 - k, kind: p.kind, line };
        }
      }
      return best ? { ...p, careerHigh: best } : p;
    }),
  }));
}

/** シーズン終了時の更新：今季の一軍成績がキャリアハイを上回れば更新する（入力は変更しない） */
export function applySeasonCareerHighs(
  teams: readonly Team[],
  batting: Record<string, BattingLine>,
  pitching: Record<string, PitchingLine>,
  year: number,
): Team[] {
  return teams.map((t) => ({
    ...t,
    players: t.players.map((p): Player => {
      const line = p.kind === 'batter' ? batting[p.id] : pitching[p.id];
      if (!line) return p;
      const s = seasonScore(p.kind, line);
      if (s === -Infinity) return p;
      const cur = p.careerHigh ? seasonScore(p.careerHigh.kind, p.careerHigh.line) : -Infinity;
      return s > cur ? { ...p, careerHigh: { year, kind: p.kind, line } } : p;
    }),
  }));
}

export type AbsenceKind = Absence['kind'] | 'rookie' | 'other';

/**
 * 前年に一軍・二軍とも成績がない理由（成績がある選手は null）。UI 用。
 *   rookie：新人（今回のドラフト・入団前）／ injury：故障（部位つき。label 例「右肘のけが」）／ development_noplay：育成で出場機会なし／ other：理由の記録なし
 */
export function absenceReason(state: GameState, playerId: string): { kind: AbsenceKind; label: string; part?: string } | null {
  const s = state.lastSeasonStats;
  if (playerId in s.batting || playerId in s.pitching || playerId in (s.farmBatting ?? {}) || playerId in (s.farmPitching ?? {})) return null;
  const rec = s.absences?.[playerId];
  if (rec) return rec;
  // 自由契約プールの選手（ランクS・Aの選手は、二軍も含めて出場なしなら必ず「けが」。部位は選手ごとに決定的）
  const pooled = state.freeAgentPool.find((e) => e.player.id === playerId);
  if (pooled && calcOverall(pooled.player) >= ABSENCE.poolStarOverall) {
    const part = INJURY_PARTS[nextInt(createRng(`injury|${playerId}`), 0, INJURY_PARTS.length - 1)] as string;
    return { kind: 'injury', part, label: `${part}のけが` };
  }
  for (const t of state.teams) {
    const p = t.players.find((x) => x.id === playerId);
    if (!p) continue;
    if (p.draftYear !== undefined && p.draftYear >= state.year) return { kind: 'rookie', label: '新人（入団前）' };
    return { kind: 'other', label: '出場なし' };
  }
  return null;
}
