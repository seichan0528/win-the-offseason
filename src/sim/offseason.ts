import { PLAYER_DEFAULTS, RETIREMENT, STATS } from '../data/balance';
import { performanceZ } from './appraisal';
import type { StatsLike } from './contracts';
import { applyAnnualGrowth, type GrowthOptions } from './growth';
import { calcOverall } from './player';
import { cloneRng, nextFloat } from './rng';
import type { GameState, Player } from './types';

export interface Retirement {
  player: Player;
  teamId: string;
  /** 引退した年度（処理前の state.year） */
  year: number;
}

export interface ExpiredContract {
  teamId: string;
  playerId: string;
}

export interface OffseasonResult {
  state: GameState;
  /** 引退者（将来の殿堂・ニュース用。年齢・能力は引退時点） */
  retired: Retirement[];
  /** 契約年数が0になった選手（契約更改の対象。交渉は未実装） */
  expiredContracts: ExpiredContract[];
}

/**
 * 引退確率（0〜1）。age は判定時の年齢。stats は直近シーズンの成績（省略すると「成績なし」＝出場が少ない扱い）。
 *   ・age ≥ RETIREMENT.forceAge（42歳を超えた）は必ず引退
 *   ・37歳以下は引退しない
 *   ・38歳以上は、成績が芳しくない（総合力が低い／一軍の出場が少ない／成績が期待より悪い）ときだけ、base + (age-38)×perYear
 */
export function retirementProbability(p: Player, stats?: StatsLike): number {
  if (p.age >= RETIREMENT.forceAge) return 1;
  if (p.age < RETIREMENT.poorMinAge) return 0;
  const first = p.kind === 'batter' ? stats?.batting[p.id] : stats?.pitching[p.id];
  const played = p.kind === 'batter' ? (first as { ab: number } | undefined)?.ab !== undefined && (first as { ab: number }).ab >= STATS.farm.minAb : first !== undefined && (first as { ip: number }).ip >= STATS.farm.minIp;
  const z = performanceZ(p, stats);
  const poor = calcOverall(p) < RETIREMENT.lowOverall || !played || (z !== null && z <= RETIREMENT.poorZ);
  if (!poor) return 0;
  return Math.min(1, RETIREMENT.base + (p.age - RETIREMENT.poorMinAge) * RETIREMENT.perYear);
}

/**
 * 1年を進める（入力 state は変更しない）。処理順（変更時は順序の意味に注意）：
 *   1. 成長・衰え：全選手の年齢+1、能力更新、year+1（applyAnnualGrowth）
 *   2. 引退判定：成長後の年齢・能力・成長型で確率判定し、球団から外す（全球団）
 *   3. 契約消化：残り契約年数-1（下限0）。0になった選手を契約満了として返す
 *      （引退者は除外）
 * 引退で空いた枠は補充しない（AI・プレイヤーとも。プレイヤーはドラフトで埋める）。
 * FA登録日数はシーズン未実装のため触らない。
 */
export function advanceYear(state: GameState, opts: GrowthOptions = {}): OffseasonResult {
  const endedYear = state.year;
  const grown = applyAnnualGrowth(state, opts); // 1
  const rng = cloneRng(grown.rng);
  const retired: Retirement[] = [];
  const expiredContracts: ExpiredContract[] = [];

  const teams = grown.teams.map((team) => {
    const kept: Player[] = [];
    for (const p of team.players) {
      // 2. 引退（確率が0または1のときも乱数を消費して消費回数を一定に保つ）
      const roll = nextFloat(rng);
      if (roll < retirementProbability(p, state.lastSeasonStats)) {
        retired.push({ player: p, teamId: team.id, year: endedYear });
        continue;
      }
      // 3. 契約消化
      const yearsLeft = Math.max(0, p.contract.yearsLeft - 1);
      if (yearsLeft === 0) expiredContracts.push({ teamId: team.id, playerId: p.id });
      const morale = p.morale + Math.max(-PLAYER_DEFAULTS.moraleRecoveryPerYear, Math.min(PLAYER_DEFAULTS.moraleRecoveryPerYear, PLAYER_DEFAULTS.morale - p.morale));
      kept.push({ ...p, morale, yearsWithTeam: p.yearsWithTeam + 1, proYears: p.proYears + 1, contract: { ...p.contract, yearsLeft } });
    }
    return { ...team, players: kept };
  });

  return {
    state: { ...grown, teams, rng: { s: rng.s } },
    retired,
    expiredContracts,
  };
}
