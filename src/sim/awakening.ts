/**
 * 覚醒する選手。ドラフト候補の一部が持つ隠れた素質（Player.hiddenCeiling）が、入団後の毎年のオフ（成長処理）に確率で開花する。
 * 覚醒すると潜在が素質の値まで上がり、その年の能力も大きく伸びる。全球団の選手に同じ仕組みが働く。
 */
import { AWAKENING } from '../data/balance';
import { calcOverall, calcPotentialOverall } from './player';
import { nextFloat, type RngState } from './rng';
import type { GameState, Player, SeasonStats } from './types';

export interface AwakeningRecord {
  playerId: string;
  name: Player['name'];
  teamId: string;
  /** 覚醒した年度（次のシーズンの年度） */
  year: number;
  draftYear?: number;
  draftRound?: number;
  /** 育成指名だったか（「育成3位→一軍の主力へ」の演出用） */
  draftedAs?: Player['squad'];
  overallBefore: number;
  overallAfter: number;
  potentialBefore: number;
  potentialAfter: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** 一軍・二軍のどちらかで出場した選手か（前シーズンの成績がある） */
function hasPlayed(p: Player, s: SeasonStats): boolean {
  return p.id in s.batting || p.id in s.pitching || p.id in (s.farmBatting ?? {}) || p.id in (s.farmPitching ?? {});
}

/** 覚醒の確率（素質持ちで未覚醒、プロ年数が範囲内、出場している選手のみ。若いほど高い） */
export function awakeningChance(p: Player, stats: SeasonStats): number {
  if (p.hiddenCeiling === undefined || p.awakenedYear !== undefined) return 0;
  if (p.proYears < AWAKENING.minProYears || p.proYears > AWAKENING.maxProYears) return 0;
  if (!hasPlayed(p, stats)) return 0;
  const f = (AWAKENING.ageFactor.find((b) => p.age <= b.maxAge) ?? AWAKENING.ageFactor[AWAKENING.ageFactor.length - 1]!).factor;
  return clamp(AWAKENING.perYear * f, 0, 1);
}

/**
 * 成長処理の後に呼ぶ。覚醒するなら、潜在を素質の値まで引き上げ、現在能力を（潜在との差）×boostFraction だけ一気に伸ばす。
 * 乱数は素質持ちで条件を満たす選手だけが消費する。入力は変更しない。
 */
export function maybeAwaken(
  p: Player,
  rng: RngState,
  state: Pick<GameState, 'lastSeasonStats' | 'year'>,
  teamId: string,
): { player: Player; record: AwakeningRecord | null } {
  const chance = awakeningChance(p, state.lastSeasonStats);
  if (chance <= 0 || nextFloat(rng) >= chance) return { player: p, record: null };
  const ceiling = p.hiddenCeiling as number;
  const potBefore = calcPotentialOverall(p);
  const delta = ceiling - potBefore;
  if (delta <= 0) return { player: { ...p, awakenedYear: state.year }, record: null };
  const up = (o: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, clamp(Math.round(v + delta), 1, 100)]));
  const potential = up(p.potential as unknown as Record<string, number>);
  const abilities = Object.fromEntries(
    Object.entries(p.abilities as unknown as Record<string, number>).map(([k, v]) => [
      k,
      clamp(Math.round(v + ((potential[k] as number) - v) * AWAKENING.boostFraction), 1, potential[k] as number),
    ]),
  );
  const next = { ...p, potential, abilities, awakenedYear: state.year } as unknown as Player;
  return {
    player: next,
    record: {
      playerId: p.id,
      name: p.name,
      teamId,
      year: state.year,
      draftYear: p.draftYear,
      draftRound: p.draftRound,
      draftedAs: p.draftedAs,
      overallBefore: calcOverall(p),
      overallAfter: calcOverall(next),
      potentialBefore: potBefore,
      potentialAfter: calcPotentialOverall(next),
    },
  };
}

/** 覚醒した選手の一覧（既定は全球団）。UI のニュース用 */
export function awakenedPlayers(state: GameState, teamId?: string): { player: Player; teamId: string }[] {
  const out: { player: Player; teamId: string }[] = [];
  for (const t of state.teams) {
    if (teamId && t.id !== teamId) continue;
    for (const p of t.players) if (p.awakenedYear !== undefined) out.push({ player: p, teamId: t.id });
  }
  return out;
}
