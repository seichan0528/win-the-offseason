import {
  ABILITY_MAX,
  ABILITY_MIN,
  ARCHETYPE_BIAS,
  BATTER_ARCHETYPE_WEIGHTS,
  CURRENT_GAP_NOISE_SD,
  DEVELOPMENT,
  PITCHER_ARCHETYPE_WEIGHTS,
  PITCHER_ROLE_BIAS,
  PITCHER_ROLE_WEIGHTS,
  POSITION_BIAS,
  POTENTIAL_SPREAD_SD,
  BATTER_OVERALL_WEIGHTS,
  BATTER_POSITION_WEIGHTS,
  DECLINE_PER_YEAR,
  FA_RIGHTS,
  GROWTH_CURVE,
  GROWTH_START_AGE,
  GROWTH_TYPE_WEIGHTS,
  INITIAL_GAP_MEAN,
  INITIAL_GAP_SD,
  ORIGIN_CONFIG,
  PERSONALITY_WEIGHTS,
  PLAYER_DEFAULTS,
  PITCHER_OVERALL_WEIGHTS,
  PITCHER_RATIO,
  POTENTIAL_MAX,
  POTENTIAL_MIN,
  PRO_AGE_BANDS,
  RANK_THRESHOLDS,
  SALARY,
} from '../data/balance';
import { FAMILY_NAMES, GIVEN_NAMES } from '../data/names';
import { chance, nextInt, nextNormal, pick, pickWeighted, type RngState } from './rng';
import type {
  AgeOrigin,
  Batter,
  BatterAbilities,
  BatterArchetype,
  BatterPosition,
  DraftTier,
  GrowthType,
  Pitcher,
  PitcherAbilities,
  PitcherArchetype,
  PitcherRole,
  Player,
  Rank,
  Squad,
} from './types';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const clampAbility = (v: number): number => clamp(Math.round(v), ABILITY_MIN, ABILITY_MAX);

export function calcBatterOverall(a: BatterAbilities): number {
  const w = BATTER_OVERALL_WEIGHTS;
  return a.contact * w.contact + a.power * w.power + a.speed * w.speed + a.defense * w.defense + a.arm * w.arm;
}

export function calcPitcherOverall(a: PitcherAbilities): number {
  const w = PITCHER_OVERALL_WEIGHTS;
  return a.velocity * w.velocity + a.control * w.control + a.breaking * w.breaking + a.stamina * w.stamina;
}

/** 総合力（小数のまま。表示は rankFromOverall を使う） */
export function calcOverall(p: Player): number {
  return p.kind === 'batter' ? calcBatterOverall(p.abilities) : calcPitcherOverall(p.abilities);
}

export function rankFromOverall(overall: number): Rank {
  for (const t of RANK_THRESHOLDS) {
    if (overall >= t.min) return t.rank;
  }
  return 'G';
}

export function playerRank(p: Player): Rank {
  return rankFromOverall(calcOverall(p));
}

/** 年齢と成長型から、潜在能力に対する現在の総合力を決める（gap は 18歳時の差） */
export function currentOverallTarget(potential: number, age: number, growthType: GrowthType, gap: number): number {
  const curve = GROWTH_CURVE[growthType];
  const progress = clamp((age - GROWTH_START_AGE) / (curve.growthEndAge - GROWTH_START_AGE), 0, 1);
  const decline = Math.max(0, age - curve.declineStartAge) * DECLINE_PER_YEAR;
  return potential - gap * (1 - progress) - decline;
}

/** 総合力の目安から年俸（万円）を決める。ノイズなし */
export function marketSalary(overall: number): number {
  const c = SALARY.curve;
  let raw = (c[c.length - 1] as readonly [number, number])[1];
  if (overall <= (c[0] as readonly [number, number])[0]) raw = (c[0] as readonly [number, number])[1];
  else {
    for (let i = 1; i < c.length; i++) {
      const [x1, y1] = c[i] as readonly [number, number];
      const [x0, y0] = c[i - 1] as readonly [number, number];
      if (overall <= x1) {
        raw = y0 + ((y1 - y0) * (overall - x0)) / (x1 - x0);
        break;
      }
    }
  }
  return Math.min(SALARY.max, Math.max(SALARY.min, Math.round(raw / SALARY.roundTo) * SALARY.roundTo));
}

export interface GeneratePlayerOptions {
  /** 呼び出し側が一意に採番する */
  id: string;
  origin: AgeOrigin;
  /** 指定しなければ出身ごとの範囲から抽選 */
  age?: number;
  /** 指定しなければ比率で抽選 */
  kind?: 'batter' | 'pitcher';
  /** 指定しなければ支配下 */
  squad?: Squad;
  /** 指定すると野手として生成（kind 省略時） */
  position?: BatterPosition;
  /** 指定すると投手として生成（kind 省略時） */
  pitcherRole?: PitcherRole;
  /** 潜在総合力の平均に加える補正（球団ごとの戦力差用） */
  potentialShift?: number;
  /** 指定すると潜在総合力をこの値にする（ドラフト候補の階層用。乱数は消費しない） */
  potentialOverall?: number;
  /** 指定すると入団時の現在総合力をこの値の周りにする（年齢・成長型による現在値の計算を使わない） */
  currentOverall?: number;
  /** 指定すると成長型を固定（階層ごとの傾向用） */
  growthType?: GrowthType;
  /** ドラフト候補の階層 */
  draftTier?: DraftTier;
}

function generateAge(rng: RngState, origin: AgeOrigin): number {
  const cfg = ORIGIN_CONFIG[origin];
  if (origin === 'pro') {
    const band = pickWeighted(rng, PRO_AGE_BANDS.map((b) => ({ value: b.value, weight: b.weight })));
    return nextInt(rng, band[0], band[1]);
  }
  return nextInt(rng, cfg.ageMin, cfg.ageMax);
}

/** 総合力 base の周りに、能力ごとの補正 + 個体差を乗せた潜在値を作る */
function potentialAbility(rng: RngState, base: number, bias: number): number {
  return clampAbility(base + bias + nextNormal(rng, 0, POTENTIAL_SPREAD_SD));
}

/**
 * 潜在値から、年齢・成長型に応じた現在値を作る。currentOverall 指定時は、その総合力を基準に
 * 潜在の偏り（能力ごとの潜在 - 潜在総合力）の8割を反映する。
 */
function currentAbility(rng: RngState, pot: number, age: number, growthType: GrowthType, gap: number, fixed?: { current: number; potTotal: number }): number {
  const base = fixed ? fixed.current + (pot - fixed.potTotal) * 0.8 : currentOverallTarget(pot, age, growthType, gap);
  const v = base + nextNormal(rng, 0, CURRENT_GAP_NOISE_SD);
  return clamp(Math.round(v), ABILITY_MIN, pot);
}

/** 潜在総合力（calcOverall と同じ重み） */
export function calcPotentialOverall(p: Player): number {
  return p.kind === 'batter' ? calcBatterOverall(p.potential) : calcPitcherOverall(p.potential);
}

/** 支配下70人枠に数える選手か（育成は数えない） */
export function countsTowardRosterLimit(p: Player): boolean {
  return p.squad === 'regular';
}

function archetypeBatterBias(t: BatterArchetype): BatterAbilities {
  const z: BatterAbilities = { contact: 0, power: 0, speed: 0, defense: 0, arm: 0 };
  if (t === 'balanced') return z;
  const fav: Record<Exclude<BatterArchetype, 'balanced'>, (keyof BatterAbilities)[]> = {
    power: ['power'],
    contact: ['contact'],
    speedster: ['speed'],
    defender: ['defense', 'arm'],
  };
  const f = fav[t];
  const others = 5 - f.length;
  for (const k of Object.keys(z) as (keyof BatterAbilities)[]) {
    z[k] = f.includes(k) ? ARCHETYPE_BIAS : -(ARCHETYPE_BIAS * f.length) / others;
  }
  return z;
}

function archetypePitcherBias(t: PitcherArchetype): PitcherAbilities {
  const z: PitcherAbilities = { velocity: 0, control: 0, breaking: 0, stamina: 0 };
  if (t === 'fastball') {
    return { velocity: ARCHETYPE_BIAS, control: -ARCHETYPE_BIAS / 3, breaking: -ARCHETYPE_BIAS / 3, stamina: -ARCHETYPE_BIAS / 3 };
  }
  if (t === 'finesse') {
    return { velocity: -ARCHETYPE_BIAS, control: ARCHETYPE_BIAS / 2, breaking: ARCHETYPE_BIAS / 2, stamina: 0 };
  }
  return z;
}

export function generatePlayer(rng: RngState, opts: GeneratePlayerOptions): Player {
  const { origin } = opts;
  const squad: Squad = opts.squad ?? 'regular';
  const dev = squad === 'development';
  const cfg = ORIGIN_CONFIG[origin];
  const age = opts.age ?? generateAge(rng, origin);
  const kind =
    opts.kind ??
    (opts.position ? 'batter' : opts.pitcherRole ? 'pitcher' : chance(rng, PITCHER_RATIO) ? 'pitcher' : 'batter');

  const name = { family: pick(rng, FAMILY_NAMES), given: pick(rng, GIVEN_NAMES) };
  const growthType = opts.growthType ?? pickWeighted(rng, GROWTH_TYPE_WEIGHTS);
  const personality = pickWeighted(rng, PERSONALITY_WEIGHTS);

  const potMean = cfg.potentialMean + (opts.potentialShift ?? 0) + (dev ? DEVELOPMENT.potentialOffset : 0);
  const potTotal = opts.potentialOverall ?? clamp(Math.round(nextNormal(rng, potMean, cfg.potentialSd)), POTENTIAL_MIN, POTENTIAL_MAX);
  const gap = Math.max(0, nextNormal(rng, INITIAL_GAP_MEAN, INITIAL_GAP_SD));
  const fixedCur = opts.currentOverall === undefined ? undefined : { current: opts.currentOverall, potTotal };

  const common = { id: opts.id, name, age, origin, squad, growthType, personality, morale: PLAYER_DEFAULTS.morale,
    yearsWithTeam: 0,
    // プロ何年目：ドラフト候補（アマ）は1。開始時のプロ在籍・育成選手は年齢と入団年齢から決定的に算出（乱数を消費しない）
    proYears: origin === 'pro' || dev ? Math.max(1, age - cfg.entryAge + 1) : 1,
    ...(opts.draftTier ? { draftTier: opts.draftTier } : {}),
  };

  let base: Omit<Batter, 'contract' | 'faRights'> | Omit<Pitcher, 'contract' | 'faRights'>;
  let overall: number;
  if (kind === 'batter') {
    const position = opts.position ?? pickWeighted(rng, BATTER_POSITION_WEIGHTS);
    const archetype = pickWeighted(rng, BATTER_ARCHETYPE_WEIGHTS);
    const ab = archetypeBatterBias(archetype);
    const pb: Partial<BatterAbilities> = {};
    for (const rule of Object.values(POSITION_BIAS)) {
      if ((rule.positions as readonly string[]).includes(position)) {
        for (const k of ['contact', 'power', 'speed', 'defense', 'arm'] as const) {
          const d = (rule as Partial<Record<typeof k, number>>)[k];
          if (d !== undefined) pb[k] = (pb[k] ?? 0) + d;
        }
      }
    }
    const bias = (k: keyof BatterAbilities): number => ab[k] + (pb[k] ?? 0);
    const potential: BatterAbilities = {
      contact: potentialAbility(rng, potTotal, bias('contact')),
      power: potentialAbility(rng, potTotal, bias('power')),
      speed: potentialAbility(rng, potTotal, bias('speed')),
      defense: potentialAbility(rng, potTotal, bias('defense')),
      arm: potentialAbility(rng, potTotal, bias('arm')),
    };
    const abilities: BatterAbilities = {
      contact: currentAbility(rng, potential.contact, age, growthType, gap, fixedCur),
      power: currentAbility(rng, potential.power, age, growthType, gap, fixedCur),
      speed: currentAbility(rng, potential.speed, age, growthType, gap, fixedCur),
      defense: currentAbility(rng, potential.defense, age, growthType, gap, fixedCur),
      arm: currentAbility(rng, potential.arm, age, growthType, gap, fixedCur),
    };
    base = { ...common, kind: 'batter', position, archetype, abilities, potential };
    overall = calcBatterOverall(abilities);
  } else {
    const pitcherRole = opts.pitcherRole ?? pickWeighted(rng, PITCHER_ROLE_WEIGHTS);
    const archetype = pickWeighted(rng, PITCHER_ARCHETYPE_WEIGHTS);
    const ab = archetypePitcherBias(archetype);
    const rb = PITCHER_ROLE_BIAS[pitcherRole];
    const potential: PitcherAbilities = {
      velocity: potentialAbility(rng, potTotal, ab.velocity + rb.velocity),
      control: potentialAbility(rng, potTotal, ab.control + rb.control),
      breaking: potentialAbility(rng, potTotal, ab.breaking + rb.breaking),
      stamina: potentialAbility(rng, potTotal, ab.stamina + rb.stamina),
    };
    const abilities: PitcherAbilities = {
      velocity: currentAbility(rng, potential.velocity, age, growthType, gap, fixedCur),
      control: currentAbility(rng, potential.control, age, growthType, gap, fixedCur),
      breaking: currentAbility(rng, potential.breaking, age, growthType, gap, fixedCur),
      stamina: currentAbility(rng, potential.stamina, age, growthType, gap, fixedCur),
    };
    base = { ...common, kind: 'pitcher', position: 'P', pitcherRole, archetype, abilities, potential };
    overall = calcPitcherOverall(abilities);
  }

  const contractYears = dev
    ? nextInt(rng, DEVELOPMENT.contractYearsMin, DEVELOPMENT.contractYearsMax)
    : nextInt(rng, cfg.contractYearsMin, cfg.contractYearsMax);
  let salary: number;
  if (origin === 'pro') {
    salary = marketSalary(overall * Math.exp(nextNormal(rng, 0, SALARY.noiseSd)));
    if (dev) salary = clamp(Math.round((salary * DEVELOPMENT.salaryFactor) / SALARY.roundTo) * SALARY.roundTo, DEVELOPMENT.minSalary, DEVELOPMENT.maxSalary);
  } else {
    salary = dev ? DEVELOPMENT.rookieSalary : SALARY.rookie[origin];
  }

  // 一軍登録日数：育成は一軍に出られないので 0
  let serviceDays = 0;
  if (origin === 'pro' && !dev) {
    const proYears = Math.max(0, age - cfg.entryAge);
    const ratio = clamp((overall - 30) / 50, 0, 1);
    const maxDays = FA_RIGHTS.annualDaysMin + (FA_RIGHTS.annualDaysMax - FA_RIGHTS.annualDaysMin) * ratio;
    for (let i = 0; i < proYears; i++) {
      serviceDays += nextInt(rng, 0, Math.round(maxDays));
    }
  }

  // 在籍年数：プロ在籍は一軍登録日数から決定的に推定（乱数を消費しない）
  const yearsWithTeam =
    origin === 'pro' && !dev ? Math.min(Math.max(0, age - cfg.entryAge), Math.floor(serviceDays / FA_RIGHTS.annualDaysMax)) : 0;

  return {
    ...base,
    yearsWithTeam,
    contract: { salary, yearsLeft: contractYears },
    faRights: { serviceDays, acquired: serviceDays >= FA_RIGHTS.requiredDays },
  } as Player;
}

/** 同一 rng から n 人を連番IDで生成する。idPrefix + 連番（1始まり） */
export function generatePlayers(
  rng: RngState,
  count: number,
  opts: { idPrefix: string; origin: AgeOrigin; squad?: Squad },
): Player[] {
  const out: Player[] = [];
  for (let i = 1; i <= count; i++) {
    out.push(generatePlayer(rng, { id: `${opts.idPrefix}${i}`, origin: opts.origin, squad: opts.squad }));
  }
  return out;
}
