/**
 * キャリアハイ（過去のシーズンの一軍成績のベスト）と、前年に出場がなかった理由。
 *   careerHigh：打者は打率・本塁打・打点・盗塁、投手は勝利・防御率・セーブ・ホールドなどを総合したベストシーズンの成績。
 *   開始時のプロ在籍選手（支配下で一軍級の総合力）は、年齢・能力・プロ年数から過去のベストシーズンを決定的に生成する。
 *   以降は毎シーズン終了時に更新する（playSeason）。
 */
import { ABSENCE, CAREER, STATS } from '../data/balance';
import { INJURY_PARTS } from '../data/injuries';
import { calcOverall } from './player';
import { createRng, nextFloat, nextInt, type RngState } from './rng';
import { batterLine, pitcherLine, scaleBatting, scalePitching } from './season';
import type { Absence, BattingLine, CareerHigh, GameState, PitchingLine, Player, SeasonStats, Team } from './types';

/** ベストシーズンの評価値（打者：打率・本塁打・打点・盗塁、投手：勝利・防御率・セーブ・ホールド）。最低出場に満たないシーズンは -Infinity（対象外） */
export function seasonScore(kind: 'batter' | 'pitcher', line: BattingLine | PitchingLine, level: 'first' | 'farm' = 'first'): number {
  const minAb = level === 'first' ? CAREER.minAb : CAREER.farmMinAb;
  const minIp = level === 'first' ? CAREER.minIp : CAREER.farmMinIp;
  if (kind === 'batter') {
    const b = line as BattingLine;
    return b.ab < minAb ? -Infinity : (b.avg - 0.24) * 400 + b.hr * 0.8 + b.rbi * 0.25 + b.sb * 0.4;
  }
  const q = line as PitchingLine;
  return q.ip < minIp ? -Infinity : (4 - q.era) * (q.ip / 10) + q.wins * 0.6 + q.saves * 0.5 + q.holds * 0.3;
}

export type CareerHighResult = CareerHigh & { level: 'first' | 'farm' };

/**
 * 選手の過去のベストシーズン（UI 用）。一軍のキャリアハイがあれば一軍（level='first'）、なければ二軍のキャリアハイ（level='farm'）。
 * どちらもなければ null（新人など）。
 */
export function careerHigh(state: PlayerLookup, playerId: string): CareerHighResult | null {
  const p = findPlayerAnywhere(state, playerId);
  if (!p) return null;
  if (p.careerHigh) return { ...p.careerHigh, level: 'first' };
  if (p.farmCareerHigh) return { ...p.farmCareerHigh, level: 'farm' };
  return null;
}

/** 選手を探す対象：球団に加えて、FA市場（state.fa）と自由契約プール（state.freeAgentPool）も含む */
export type PlayerLookup = Pick<GameState, 'teams'> & Partial<Pick<GameState, 'freeAgentPool' | 'fa'>>;

/** ID から選手を探す（所属球団 → FA市場 → 自由契約プールの順）。見つからなければ undefined */
export function findPlayerAnywhere(state: PlayerLookup, playerId: string): Player | undefined {
  for (const t of state.teams) {
    const p = t.players.find((x) => x.id === playerId);
    if (p) return p;
  }
  return state.fa?.entries.find((e) => e.player.id === playerId)?.player ?? state.freeAgentPool?.find((e) => e.player.id === playerId)?.player;
}

const roleOf = (p: Extract<Player, { kind: 'pitcher' }>): 'starter' | 'reliever' | 'closer' =>
  p.pitcherRole === 'starter' ? 'starter' : p.pitcherRole === 'closer' ? 'closer' : 'reliever';

/**
 * 開始時の過去のベストシーズンを生成する（決定的。rng を消費する）。年度は「前年＝0、その前＝-1…」。
 *   一軍：支配下でプロ2年目以上、総合力が CAREER.minOverall 以上の選手。現在の能力から作った一軍成績（最大 CAREER.maxSeasons 年ぶん）のうち最も良いもの。
 *   二軍：一軍のキャリアハイがない選手（育成・支配下とも）のうちプロ2年目以上（プロ1年目＝新人は除く）。能力から作った二軍成績（一軍用の生成値の縮小）のベスト。
 */
export function generateStartingCareerHighs(rng: RngState, teams: readonly Team[]): Team[] {
  return teams.map((t) => ({ ...t, players: t.players.map((p) => withStartingCareerHigh(rng, p)) }));
}

/** 1人ぶんの開始時のキャリアハイ生成（球団所属の選手にも、開始時の自由契約プールの選手にも使う。rng を消費する） */
export function withStartingCareerHigh(rng: RngState, p: Player): Player {
  if (p.proYears < 2) return p; // 新人は記録なし
  const seasons = Math.min(p.proYears - 1, CAREER.maxSeasons);
  const lineOf = (farm: boolean): BattingLine | PitchingLine => {
    const raw = p.kind === 'batter' ? batterLine(rng, p, true) : pitcherLine(rng, p, roleOf(p), 0.5, 71);
    if (!farm) return raw;
    return p.kind === 'batter' ? scaleBatting(raw as BattingLine, STATS.farm.batterRatio) : scalePitching(raw as PitchingLine, STATS.farm.pitcherRatio);
  };
  const best = (farm: boolean): CareerHigh | null => {
    let out: CareerHigh | null = null;
    let bestScore = -Infinity;
    for (let k = 0; k < seasons; k++) {
      const line = lineOf(farm);
      const score = seasonScore(p.kind, line, farm ? 'farm' : 'first');
      if (score > bestScore) {
        bestScore = score;
        out = { year: 0 - k, kind: p.kind, line };
      }
    }
    return out;
  };
  const first = p.squad === 'regular' && calcOverall(p) >= CAREER.minOverall ? best(false) : null;
  if (first) return { ...p, careerHigh: first };
  const farm = best(true);
  return farm ? { ...p, farmCareerHigh: farm } : p;
}

/**
 * シーズン終了時の更新：今季の一軍成績が一軍のキャリアハイを、二軍成績が二軍のキャリアハイを上回れば更新する（入力は変更しない）。
 * 二軍成績（farmBatting / farmPitching）は省略可。
 */
export function applySeasonCareerHighs(
  teams: readonly Team[],
  batting: Record<string, BattingLine>,
  pitching: Record<string, PitchingLine>,
  year: number,
  farmBatting: Record<string, BattingLine> = {},
  farmPitching: Record<string, PitchingLine> = {},
): Team[] {
  const better = (p: Player, line: BattingLine | PitchingLine | undefined, cur: CareerHigh | undefined, level: 'first' | 'farm'): CareerHigh | null => {
    if (!line) return null;
    const s = seasonScore(p.kind, line, level);
    if (s === -Infinity) return null;
    const c = cur ? seasonScore(cur.kind, cur.line, level) : -Infinity;
    return s > c ? { year, kind: p.kind, line } : null;
  };
  return teams.map((t) => ({
    ...t,
    players: t.players.map((p): Player => {
      const first = better(p, p.kind === 'batter' ? batting[p.id] : pitching[p.id], p.careerHigh, 'first');
      const farm = better(p, p.kind === 'batter' ? farmBatting[p.id] : farmPitching[p.id], p.farmCareerHigh, 'farm');
      if (!first && !farm) return p;
      return { ...p, ...(first ? { careerHigh: first } : {}), ...(farm ? { farmCareerHigh: farm } : {}) } as Player;
    }),
  }));
}

export type AbsenceKind = Absence['kind'] | 'rookie' | 'other';

/**
 * 前年に一軍・二軍とも成績がない理由（成績がある選手は null）。UI 用。
 *   rookie：新人（今回のドラフト・入団前）／ injury：故障（部位つき。label 例「右肘のけが」）／ development_noplay：育成で出場機会なし／ other：理由の記録なし
 */
export function absenceReason(state: GameState, playerId: string): { kind: AbsenceKind; label: string; part?: string; limited?: boolean } | null {
  const s = state.lastSeasonStats;
  const rec = s.absences?.[playerId];
  if (rec) return rec; // 出場なし、または出場が極端に少ない（limited）選手の理由
  if (playerId in s.batting || playerId in s.pitching || playerId in (s.farmBatting ?? {}) || playerId in (s.farmPitching ?? {})) return null;
  // 自由契約プールの選手（ランクS・Aの選手は、二軍も含めて出場なしなら必ず「けが」。部位は選手ごとに決定的）
  const pooled = state.freeAgentPool.find((e) => e.player.id === playerId);
  if (pooled && calcOverall(pooled.player) >= ABSENCE.poolStarOverall) {
    const part = INJURY_PARTS[nextInt(createRng(`injury|${playerId}`), 0, INJURY_PARTS.length - 1)] as string;
    return { kind: 'injury', part, label: `${part}のけが` };
  }
  const p = findPlayerAnywhere(state, playerId);
  if (!p) return null;
  if (p.draftYear !== undefined && p.draftYear >= state.year) return { kind: 'rookie', label: '新人（入団前）' };
  return { kind: 'other', label: '出場なし' };
}

const LIMITED_LABELS = ['のけがで長期離脱', 'の故障で離脱', 'を痛めて離脱'] as const;

/**
 * 自由契約プールに入る（入っている）総合力ランクB以上の選手の前年成績を、「出場なし」か「極端に少ない」（一軍10試合未満・投手10投球回未満程度）にして、
 * 理由（故障の部位つき）を absences に記録する。いい選手が普通に出場していて自由契約、は不自然なため。選手ごとに決定的。
 * 入力は変更しない。対象外（総合力が ABSENCE.poolLimitedOverall 未満）の選手は何もしない。
 */
export function limitStatsForPool(stats: SeasonStats, players: readonly Player[], year: number): SeasonStats {
  const targets = players.filter((p) => calcOverall(p) >= ABSENCE.poolLimitedOverall);
  if (targets.length === 0) return stats;
  const batting = { ...stats.batting };
  const pitching = { ...stats.pitching };
  const farmBatting = { ...stats.farmBatting };
  const farmPitching = { ...stats.farmPitching };
  const absences = { ...(stats.absences ?? {}) };
  for (const p of targets) {
    const rng = createRng(`pool|${p.id}|${year}`);
    const part = INJURY_PARTS[nextInt(rng, 0, INJURY_PARTS.length - 1)] as string;
    const label = `${part}${LIMITED_LABELS[nextInt(rng, 0, LIMITED_LABELS.length - 1)] as string}`;
    const few = nextFloat(rng) < ABSENCE.poolFewRate;
    const firstBat = batting[p.id];
    const firstPit = pitching[p.id];
    delete batting[p.id];
    delete pitching[p.id];
    delete farmBatting[p.id];
    delete farmPitching[p.id];
    if (few) {
      if (p.kind === 'batter') batting[p.id] = scaleBatting(firstBat ?? batterLine(rng, p, true), ABSENCE.poolFewRatio);
      else pitching[p.id] = scalePitching(firstPit ?? pitcherLine(rng, p, p.pitcherRole === 'closer' ? 'closer' : p.pitcherRole === 'starter' ? 'starter' : 'reliever', 0.5, 71), ABSENCE.poolFewRatio);
    }
    absences[p.id] = { kind: 'injury', part, label, ...(few ? { limited: true } : {}) };
  }
  return { ...stats, batting, pitching, farmBatting, farmPitching, absences };
}
