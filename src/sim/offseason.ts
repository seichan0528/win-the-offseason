import { GROWTH_CURVE, PLAYER_DEFAULTS, RETIREMENT } from '../data/balance';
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

/** 引退確率（0〜1）。age はその時点（成長後）の年齢・能力で評価する */
export function retirementProbability(p: Player): number {
  if (p.age >= RETIREMENT.forceAge) return 1;
  if (p.age < RETIREMENT.minAge) return 0;
  const pastDecline = Math.max(0, p.age - GROWTH_CURVE[p.growthType].declineStartAge);
  const weak = Math.max(0, RETIREMENT.lowOverall - calcOverall(p)) / 10;
  const prob =
    pastDecline * RETIREMENT.perYearPastDecline +
    (p.age - RETIREMENT.minAge) * RETIREMENT.agePerYear +
    weak * RETIREMENT.lowOverallPer10;
  return Math.min(1, Math.max(0, prob));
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
      if (roll < retirementProbability(p)) {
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
