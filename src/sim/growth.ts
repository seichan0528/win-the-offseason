import { GROWTH, GROWTH_CURVE, DECLINE_PER_YEAR } from '../data/balance';
import { cloneRng, nextNormal, type RngState } from './rng';
import type { Batter, GameState, Pitcher, Player } from './types';

/** 育成方針（今回は口だけ。補正は GROWTH.policyMultiplier、現状すべて1） */
export type TrainingPolicy = 'none' | 'batting' | 'pitching';

export interface GrowthOptions {
  policy?: TrainingPolicy;
}

/**
 * 1能力の翌年値。
 * 成長期：潜在までの残りを残り年数で均等割りした量（currentOverallTarget の線形成長と整合）+ ノイズ
 * 衰え期：DECLINE_PER_YEAR + ノイズ。いずれも [1, 潜在] に収める。
 */
function nextAbility(rng: RngState, cur: number, pot: number, newAge: number, p: Player, mult: number): number {
  const curve = GROWTH_CURVE[p.growthType];
  let v = cur;
  if (newAge <= curve.growthEndAge) {
    const yearsLeft = curve.growthEndAge - newAge + 1;
    const gain = ((pot - cur) / yearsLeft) * mult + nextNormal(rng, 0, GROWTH.gainNoiseSd);
    v = cur + Math.max(GROWTH.minGain, gain);
  }
  if (newAge > curve.declineStartAge) {
    v = cur - Math.max(0, DECLINE_PER_YEAR + nextNormal(rng, 0, GROWTH.declineNoiseSd));
  }
  return Math.min(pot, Math.max(1, Math.round(v)));
}

/** 1人を1年進める（入力は変更しない）。rng は進む */
export function growPlayer(player: Player, rng: RngState, opts: GrowthOptions = {}): Player {
  const newAge = player.age + 1;
  const mult = GROWTH.policyMultiplier[opts.policy ?? 'none'] * GROWTH.growthSpeed * (player.squad === 'development' ? GROWTH.developmentBoost : 1) * (player.quickStudy && player.proYears <= GROWTH.quickStudyYears ? GROWTH.quickStudyMult : 1);
  if (player.kind === 'batter') {
    const a = player.abilities;
    const t = player.potential;
    const abilities = {
      contact: nextAbility(rng, a.contact, t.contact, newAge, player, mult),
      power: nextAbility(rng, a.power, t.power, newAge, player, mult),
      speed: nextAbility(rng, a.speed, t.speed, newAge, player, mult),
      defense: nextAbility(rng, a.defense, t.defense, newAge, player, mult),
      arm: nextAbility(rng, a.arm, t.arm, newAge, player, mult),
    };
    const next: Batter = { ...player, age: newAge, abilities };
    return next;
  }
  const a = player.abilities;
  const t = player.potential;
  const abilities = {
    velocity: nextAbility(rng, a.velocity, t.velocity, newAge, player, mult),
    control: nextAbility(rng, a.control, t.control, newAge, player, mult),
    breaking: nextAbility(rng, a.breaking, t.breaking, newAge, player, mult),
    stamina: nextAbility(rng, a.stamina, t.stamina, newAge, player, mult),
  };
  const next: Pitcher = { ...player, age: newAge, abilities };
  return next;
}

/** 全選手を1年進め、年度を+1した新しい GameState を返す（入力 state は変更しない） */
export function applyAnnualGrowth(state: GameState, opts: GrowthOptions = {}): GameState {
  const rng = cloneRng(state.rng);
  const teams = state.teams.map((t) => ({ ...t, players: t.players.map((p) => growPlayer(p, rng, opts)) }));
  return { ...state, year: state.year + 1, teams, rng: { s: rng.s } };
}
