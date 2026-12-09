/** バランス定数。数値はすべて仮置き（docs/game-plan.md に記載なし）。 */
import type { AgeOrigin, BatterPosition, BatterArchetype, DraftTier, GrowthType, Personality, PitcherArchetype, PitcherRole, Rank } from '../sim/types';

/** 能力値の範囲 */
export const ABILITY_MIN = 1;
export const ABILITY_MAX = 100;

/** 総合力 → ランク。下限(以上)で判定。上から順に評価する */
export const RANK_THRESHOLDS: readonly { readonly rank: Rank; readonly min: number }[] = [
  { rank: 'S', min: 85 },
  { rank: 'A', min: 75 },
  { rank: 'B', min: 65 },
  { rank: 'C', min: 55 },
  { rank: 'D', min: 45 },
  { rank: 'E', min: 35 },
  { rank: 'F', min: 25 },
  { rank: 'G', min: 0 },
];

/** 総合力の重み（合計1）。野手 */
export const BATTER_OVERALL_WEIGHTS = {
  contact: 0.3,
  power: 0.25,
  speed: 0.15,
  defense: 0.2,
  arm: 0.1,
} as const;

/** 総合力の重み（合計1）。投手 */
export const PITCHER_OVERALL_WEIGHTS = {
  velocity: 0.25,
  control: 0.3,
  breaking: 0.25,
  stamina: 0.2,
} as const;

/** 野手ポジションの出現比率 */
export const BATTER_POSITION_WEIGHTS = [
  { value: 'C', weight: 2 },
  { value: '1B', weight: 1 },
  { value: '2B', weight: 1 },
  { value: '3B', weight: 1 },
  { value: 'SS', weight: 1 },
  { value: 'LF', weight: 1 },
  { value: 'CF', weight: 1 },
  { value: 'RF', weight: 1 },
] as const;

/** 全選手に占める投手の割合 */
export const PITCHER_RATIO = 0.45;

/** 各能力の潜在値の、潜在総合力まわりのばらつき（標準偏差）。タイプ補正とは別の個体差 */
export const POTENTIAL_SPREAD_SD = 6;
/** 現在能力の、能力ごとの成長差ノイズ（標準偏差） */
export const CURRENT_GAP_NOISE_SD = 2.5;

/** 野手タイプ（伸びしろの偏り）の比率と、得意能力に加える補正。偏りの度合いは ARCHETYPE_BIAS */
export const BATTER_ARCHETYPE_WEIGHTS: readonly { readonly value: BatterArchetype; readonly weight: number }[] = [
  { value: 'power', weight: 20 },
  { value: 'contact', weight: 20 },
  { value: 'speedster', weight: 15 },
  { value: 'defender', weight: 15 },
  { value: 'balanced', weight: 30 },
];
export const PITCHER_ARCHETYPE_WEIGHTS: readonly { readonly value: PitcherArchetype; readonly weight: number }[] = [
  { value: 'fastball', weight: 30 },
  { value: 'finesse', weight: 30 },
  { value: 'balanced', weight: 40 },
];
/** 得意能力に +bias、それ以外に -bias/(得意以外の能力数) を足して総合力をほぼ保つ */
export const ARCHETYPE_BIAS = 12;

/** ポジション補正（潜在値に加算） */
export const POSITION_BIAS = {
  defenseUp: { positions: ['C', 'SS', 'CF'], defense: 6, contact: -3 },
  firstBase: { positions: ['1B'], defense: -8, power: 6, contact: -4 },
  armUp: { positions: ['C', 'RF', '3B'], arm: 4 },
  speedUp: { positions: ['CF', 'SS'], speed: 4 },
} as const;

/** 投手の役割比率と能力補正（潜在値に加算）。総合力の重みは役割によらず共通 */
export const PITCHER_ROLE_WEIGHTS: readonly { readonly value: PitcherRole; readonly weight: number }[] = [
  { value: 'starter', weight: 40 },
  { value: 'reliever', weight: 45 },
  { value: 'closer', weight: 15 },
];
export const PITCHER_ROLE_BIAS: Record<PitcherRole, { velocity: number; control: number; breaking: number; stamina: number }> = {
  starter: { velocity: 0, control: 2, breaking: 2, stamina: 12 },
  reliever: { velocity: 2, control: 0, breaking: 0, stamina: -12 },
  closer: { velocity: 6, control: 0, breaking: 6, stamina: -15 },
};

/** 育成選手（支配下70人枠の外） */
export const DEVELOPMENT = {
  /** 育成の上限人数（仮） */
  maxCount: 30,
  /** 年俸（万円）の下限・上限 */
  minSalary: 240,
  maxSalary: 1000,
  /** 同総合力の支配下相場に対する倍率 */
  salaryFactor: 0.3,
  /** アマ出身の育成新人年俸 */
  rookieSalary: 300,
  /** 潜在総合力の平均に加える補正（育成は低め） */
  potentialOffset: -8,
  /** 契約年数の範囲 */
  contractYearsMin: 1,
  contractYearsMax: 2,
} as const;

/** 出身ごとの設定 */
export interface OriginConfig {
  ageMin: number;
  ageMax: number;
  /** 潜在能力（ピーク時総合力）の平均・標準偏差 */
  potentialMean: number;
  potentialSd: number;
  /** 契約年数の範囲 */
  contractYearsMin: number;
  contractYearsMax: number;
  /** 入団時年齢（プロ年数の計算用） */
  entryAge: number;
}

export const ORIGIN_CONFIG: Record<AgeOrigin, OriginConfig> = {
  highschool: { ageMin: 18, ageMax: 18, potentialMean: 56, potentialSd: 13, contractYearsMin: 1, contractYearsMax: 1, entryAge: 18 },
  university: { ageMin: 22, ageMax: 22, potentialMean: 57, potentialSd: 11, contractYearsMin: 1, contractYearsMax: 1, entryAge: 22 },
  corporate: { ageMin: 23, ageMax: 26, potentialMean: 57, potentialSd: 10, contractYearsMin: 1, contractYearsMax: 1, entryAge: 22 },
  independent: { ageMin: 20, ageMax: 25, potentialMean: 50, potentialSd: 10, contractYearsMin: 1, contractYearsMax: 1, entryAge: 20 },
  pro: { ageMin: 19, ageMax: 38, potentialMean: 58, potentialSd: 13, contractYearsMin: 1, contractYearsMax: 4, entryAge: 19 },
};

/** プロ在籍選手の年齢分布（若手多め）。[ageMin, ageMax, weight] */
export const PRO_AGE_BANDS = [
  { value: [19, 23], weight: 30 },
  { value: [24, 28], weight: 35 },
  { value: [29, 33], weight: 25 },
  { value: [34, 38], weight: 10 },
] as const;

/** 潜在能力の下限・上限 */
export const POTENTIAL_MIN = 20;
export const POTENTIAL_MAX = 99;

/** 成長型の比率 */
export const GROWTH_TYPE_WEIGHTS: readonly { readonly value: GrowthType; readonly weight: number }[] = [
  { value: 'early', weight: 25 },
  { value: 'normal', weight: 50 },
  { value: 'late', weight: 25 },
];

/**
 * 成長型ごとのカーブ。
 * growthEndAge: この年齢で潜在能力に到達。declineStartAge: ここから毎年衰える。
 */
export const GROWTH_CURVE: Record<GrowthType, { growthEndAge: number; declineStartAge: number }> = {
  early: { growthEndAge: 24, declineStartAge: 28 },
  normal: { growthEndAge: 26, declineStartAge: 31 },
  late: { growthEndAge: 29, declineStartAge: 34 },
};
/** 18歳時点の「潜在 - 現在」総合力差の平均・標準偏差（成長が進むほど縮む） */
export const INITIAL_GAP_MEAN = 22;
export const INITIAL_GAP_SD = 5;
/** 成長期の基準年齢 */
export const GROWTH_START_AGE = 18;
/** 衰え開始後の年間低下量（総合力） */
export const DECLINE_PER_YEAR = 2.5;

/** 性格の比率 */
export const PERSONALITY_WEIGHTS: readonly { readonly value: Personality; readonly weight: number }[] = [
  { value: 'ambitious', weight: 25 },
  { value: 'money', weight: 25 },
  { value: 'loyal', weight: 25 },
  { value: 'balanced', weight: 25 },
];

/** 年俸（単位：万円） */
export const SALARY = {
  min: 440,
  /** 年俸の上限（超大物の大型契約。8億円規模） */
  max: 80000,
  /**
   * 総合力 → 年俸相場（万円）の折れ線（総合力, 年俸）。実在球団の上位20人の年俸（3億×3、2.5億、2億、1.6億×2、1.5億×3、…、4000万）を参考にした水準：
   * 柱（S〜A上位）2〜3億、主力（A）1〜2億、レギュラー級（B）4000万〜1億、控え（C〜D）1000〜4000万。
   */
  curve: [
    [25, 500],
    [35, 900],
    [45, 2000],
    [55, 3500],
    [65, 5000],
    [70, 7500],
    [75, 11000],
    [80, 16000],
    [85, 23000],
    [90, 28000],
    [100, 34000],
  ] as readonly (readonly [number, number])[],
  /** 超大物のFA大型契約：総合力が minOverall 以上の選手の要求額に、(multiplier-1)×(総合力-minOverall)/(100-minOverall) を上乗せ（上限 max）、要求年数は years。稀（総合力90超は球界に数人） */
  mega: { minOverall: 90, multiplier: 2.6, years: 4 },
  /** 年俸の丸め単位 */
  roundTo: 50,
  /** 新人（アマ出身）の契約年俸 */
  rookie: { highschool: 600, university: 800, corporate: 900, independent: 500 } as Record<Exclude<AgeOrigin, 'pro'>, number>,
  /** 年俸の個体差（倍率の標準偏差） */
  noiseSd: 0.12,
} as const;

/** FA権 */
export const FA_RIGHTS = {
  /** 取得に必要な一軍登録日数（8年×145日） */
  requiredDays: 1160,
  /** プロ在籍選手の年間一軍登録日数の範囲（総合力が高いほど上限寄り） */
  annualDaysMin: 0,
  annualDaysMax: 143,
} as const;

/** リーグ構成（企画書の未決事項。現案どおり12球団・2リーグで仮決め） */
export const LEAGUE = { leagues: ['east', 'west'], teamsPerLeague: 6 } as const;

/** 支配下枠 */
export const ROSTER_LIMIT = 70;

/** 予算（万円）。承認済み方針 */
export const BUDGET = {
  /** 予算の上限 */
  max: 600000,
  /** プレイヤー球団の開始予算（35億＝人気が著しく低い状態から。以後は減らず、最大50億まで増える。他球団は RIVALS） */
  player: 350000,
  /** AI球団の予算範囲（30〜55億） */
  aiMin: 300000,
  aiMax: 550000,
  /** 開始時の年俸総額 / 予算（プレイヤー球団・AI球団とも予算内） */
  startPayrollRatio: { min: 0.85, max: 0.97 },
} as const;

/** 球団の戦力補正（潜在総合力の平均への加算） */
export const TEAM_STRENGTH = {
  /** 戦力補正0で生成したときの teamStrength の平均（目標戦力→生成時補正への換算に使う。実測値） */
  baseAtZeroShift: 66,
  /**
   * プレイヤー球団（ダントツ最下位）の目標戦力（teamStrength）。生成後に全選手の能力を一律に補正して合わせる。
   * 他球団の平均（RIVALS.strengthMean）との差が約10で、勝率.350前後・同リーグ5位と10ゲーム以上差になる（仮置き・実測で調整）
   */
  player: 58.5,
  /**
   * プレイヤー球団の弱さは「現在能力」だけで表現する（潜在は他球団と同じ分布）：
   * 主力が流出して台頭する選手もいなかった設定。現在総合力が starCap を超える選手は超過分の starCompress 倍だけ能力を下げ（スター級がほぼいない）、
   * 年齢が vetAge 以上の選手は vetDecline だけ追加で能力を下げる（ベテランは衰え気味）。その後、全員を一律に下げて目標戦力に合わせる。
   * 若手は潜在が普通でも現在能力が低い（成長途中）形になる。
   */
  playerStarCap: 66,
  playerStarCompress: 0.8,
  playerVetAge: 31,
  playerVetDecline: 3,
  /** プレイヤー球団の潜在補正：他球団（目標戦力への一律補正を含む）の平均的な潜在と揃えるための補正（実測）。潜在は下げない */
  playerPotentialShift: 1.4,  /** AI（generateLeague の選択前一覧用）：予算が大きいほど強い。予算範囲の両端での補正 */
  aiBudgetSpan: 4,
  /** AI：個体差の標準偏差 */
  aiNoiseSd: 1.5,
} as const;

/** 開始時の前年成績の生成 */
export const STARTING = {
  /** プレイヤー球団に残った「柱」（総合力ランクS・A）の人数と総合力。現在能力の上位から選んで引き上げ、残りの選手で弱さを表現する */
  playerStars: { min: 1, max: 3, overallMin: 75, overallMax: 82, bMin: 2, bMax: 4, bOverallMin: 66, bOverallMax: 72 },
  /**
   * プレイヤー球団のB級（総合力65〜75）の選手は「苦しんでいて結果が出ていない」：開始時の前年成績を能力相応より悪くする
   * （打者：打率-avg・本塁打×hrRatio・打点×rbiRatio、投手：防御率+eraAdd・勝利×winRatio）
   */
  playerSlump: { minOverall: 65, maxOverall: 75, avg: 0.035, hrRatio: 0.65, rbiRatio: 0.7, eraAdd: 1.0, winRatio: 0.7 },
  /** プロ在籍（全球団の支配下）の総合力の下限（ランクD＝45）。開始時の生成で、これ未満の選手は能力を引き上げる。育成選手は対象外 */
  minProOverall: 45,
  /** プレイヤー球団が前年最下位になるまで前年シーズンを引き直す最大回数 */
  prevSeasonMaxTries: 20,
  /**
   * 開始時の補強の余地（最大5シーズン制：開始時のオフの補強で1〜2年目にAクラスを狙えるようにする）：
   *   ・プレイヤー球団の開始時の年俸総額は予算の playerPayrollRatio 倍（他球団より低く、FA・自由契約の補強余地を残す）
   *   ・開始時のFA市場は人数（宣言上限 faCap。通常は FA.declare.maxPerYear）も質（faHolders.minOverall＝総合力70以上）も厚くする
   *   ・開始時の自由契約プールに即戦力級（総合力 poolVets.overall、年齢 poolVets.age）を min〜max 人置く
   *   ・開始時ドラフトは階層ごとの出現率を draftBoost 倍（即戦力のS・A層を多めに）
   */
  playerPayrollRatio: { min: 0.66, max: 0.76 },
  faCap: 14,
  /** 開始時の自由契約プール：ランクA（総合力75以上）1〜2人・ランクB（65〜74）2〜3人（POOL_CAP と同じ）に、ランクCの即戦力級を数人 */
  poolVets: {
    /** ランクS（85以上）が出る確率（出る場合は1人まで。約5%＝20回に1回） */
    sChance: 0.05,
    sOverall: [85, 87] as readonly [number, number],
    a: [1, 2] as readonly [number, number],
    b: [2, 3] as readonly [number, number],
    c: [3, 5] as readonly [number, number],
    aOverall: [75, 80] as readonly [number, number],
    bOverall: [65, 72] as readonly [number, number],
    cOverall: [57, 62] as readonly [number, number],
    age: [27, 33] as readonly [number, number],
  },
  draftBoost: { S: 2, A: 1.5 } as Partial<Record<DraftTier, number>>,
  /** 開始時から在籍する若手（プロ1〜3年目）にも、まれに覚醒の素質持ち（非公開）を置く（確率は1人あたり） */
  youngTalent: { prob: 0.04, maxProYears: 3 },
  /** 開始時の各球団に作る「FA権取得済みの選手」：人数の範囲と年齢帯（中堅〜ベテラン。現在総合力の高い順に選ぶ＝実績相応）。仮置き */
  /** 開始時、プレイヤー球団がA年（2年前）の優勝後のオフに失った元主力を他球団に在籍させる（演出用のデータ。戦力は他球団の目標戦力の範囲内）。仮置き */
  exStars: { min: 2, max: 4, minAge: 26, maxAge: 34, topN: 3, departedYear: -1 },
  /** 球団史（開始前）：A年（2年前＝year -1）は日本一、同年オフに主力が流出（departedYear）、B年（前年＝year 0）はダントツ最下位。A年の成績（仮置き） */
  preHistoryA: { winsMin: 82, winsMax: 92 },
  faHolders: { min: 3, max: 5, minAge: 29, maxAge: 37, minOverall: 70, yearsLeftMax: 2, pitcherShare: 0.4, pitcherMinOverall: 70 },
} as const;

/** 人気（0〜100） */
export const POPULARITY = {
  player: 20,
  aiMin: 40,
  aiMax: 85,
} as const;

/** 開始時の支配下60人の構成（投手30 / 野手30。全球団共通）。ドラフト・開始時FAで70人枠まで埋められるよう、10枠の空きを残す */
export const ROSTER_COMPOSITION = {
  pitchers: { starter: 10, reliever: 16, closer: 4 },
  batters: { C: 4, '1B': 3, '2B': 4, '3B': 4, SS: 4, LF: 4, CF: 4, RF: 3 } as Record<BatterPosition, number>,
  /**
   * 開始時の支配下人数の範囲（球団ごとにランダム）。上の内訳（投手30＋野手30＝60人）が最小で、
   * 超えた分（0〜7人）は extraWeights の比率で各ポジション・役割に上乗せする（控え・二番手の層）。
   */
  startRegularMin: 60,
  startRegularMax: 67,
  extraWeights: { 'P:starter': 2, 'P:reliever': 3, 'P:closer': 0.3, C: 1, '1B': 1, '2B': 1, '3B': 1, SS: 1, LF: 1, CF: 1, RF: 1 } as Record<string, number>,
  /** 開始時の育成人数の範囲 */
  developmentMin: 4,
  developmentMax: 8,
} as const;

/** ドラフト候補 */
export const DRAFT = {
  candidateCount: 100,
  /** 候補の現在総合力の下限（ランクD） */
  minOverall: 45,
  /**
   * 候補の階層（候補ごとに weight で抽選）。potential / current は総合力の一様なレンジ（候補の「見込み」と入団時の現在能力）。
   * SS：数年に1人（1ドラフトあたり約0.25人）の即戦力エース級。S：1年目から一軍戦力（ランクS〜A）。A：ランクBの有望株。
   * B：素材型（ランクC。伸びしろ大・晩成寄り）。C：育成向け（ランクD。伸びしろは小さめ）。全候補の現在総合力は最低でもランクD（45）。
   * 1ドラフト（約100人）あたり、ランクS〜Aが5〜7人、ランクBが約20人。origin は出身区分の比率、growth は成長型の比率。
   */
  tiers: {
    SS: { weight: 0.25, potential: [92, 99], current: [80, 88], origin: { highschool: 10, university: 50, corporate: 30, independent: 10 }, growth: { early: 50, normal: 50, late: 0 } },
    S: { weight: 5, potential: [84, 94], current: [75, 83], origin: { highschool: 15, university: 40, corporate: 35, independent: 10 }, growth: { early: 40, normal: 50, late: 10 } },
    A: { weight: 20, potential: [72, 86], current: [65, 74], origin: { highschool: 30, university: 35, corporate: 20, independent: 15 }, growth: { early: 25, normal: 50, late: 25 } },
    B: { weight: 27, potential: [68, 86], current: [55, 64], origin: { highschool: 60, university: 15, corporate: 10, independent: 15 }, growth: { early: 10, normal: 40, late: 50 } },
    C: { weight: 46.25, potential: [52, 64], current: [47, 56], origin: { highschool: 35, university: 20, corporate: 15, independent: 30 }, growth: { early: 25, normal: 50, late: 25 } },
  } as Record<DraftTier, { weight: number; potential: readonly [number, number]; current: readonly [number, number]; origin: Record<'highschool' | 'university' | 'corporate' | 'independent', number>; growth: Record<GrowthType, number> }>,
  /**
   * 原石：現在の総合力が低い（ランクD：maxCurrent 未満）素材型（tiers に含まれる階層）の候補のうち prob の割合は、潜在がランクS〜Bまで引き上がる。
   * 潜在ランクの内訳は weights（S 5% / A 25% / B 70%）、各ランクの潜在総合力は potential の一様レンジ。スカウト評は「素材は悪くない」系の文言（SCOUT_QUOTES.gem）になる。
   */
  gem: {
    tiers: ['B', 'C'] as readonly DraftTier[],
    maxCurrent: 55,
    prob: 0.12,
    weights: { S: 5, A: 25, B: 70 } as Record<'S' | 'A' | 'B', number>,
    potential: { S: [85, 90], A: [75, 84], B: [65, 74] } as Record<'S' | 'A' | 'B', readonly [number, number]>,
    /** 原石のうち「何かを持っている」（スカウト評の一言。この文言は special の候補だけに付く）の割合と、その潜在ランクの内訳（S 10% / A 30% / B 60%） */
    specialProb: 0.25,
    specialWeights: { S: 10, A: 30, B: 60 } as Record<'S' | 'A' | 'B', number>,
  },
  /**
   * 「見るたびに上手くなる」候補（quickStudy）：入団後 GROWTH.quickStudyYears 年は成長期の伸びに GROWTH.quickStudyMult が掛かる。
   * この文言は quickStudy の候補にだけ付く（必ず一致）。原石は gemProb、それ以外は otherProb の確率。
   */
  quickStudy: { gemProb: 0.5, otherProb: 0.08 },
  /** 出身区分の比率（合計100にしておくと件数がそのまま人数になる） */
  originWeights: { highschool: 35, university: 30, corporate: 20, independent: 15 },
} as const;

/** スカウト評（ドラフト候補の特徴・長所短所・コメント）の基準。仮置き */
export const SCOUTING = {
  /** スカウトの主観のぶれ（能力・総合の見立てに加える標準偏差） */
  noiseSd: 5,
  /** 長所とみなす見立ての下限 / 短所とみなす上限 */
  positiveMin: 62,
  negativeMax: 36,
  /** 高校生で現在と潜在の差がこれ以上なら「線が細い」 */
  rawGap: 22,
  /** コメント：即戦力（見立ての現在総合）/ 完成度 / 伸びしろ（潜在 − 現在） */
  immediateMin: 70,
  polishedMin: 58,
  growingGap: 24,
  /** 寸評と将来の伸びの一致：潜在−現在の差が bigGap 以上（または晩成で差が大きめ）なら「伸びしろ大」、smallGap 以下（早熟・標準）なら「伸びしろ小」。寸評はその方向に quoteAccuracy の確率で一致し、残りは外れる（スカウトの見誤り）。差が中間の選手は性格などのコメント */
  bigGap: 18,
  smallGap: 10,
  quoteAccuracy: 0.62,
} as const;

/** 成長処理 */
export const GROWTH = {
  /** 成長期の年間伸びのばらつき（標準偏差） */
  gainNoiseSd: 1.8,
  /** 衰え期の年間低下のばらつき（標準偏差） */
  declineNoiseSd: 1.2,
  /** 成長期の伸びの全体倍率（最大5シーズン制：若手が5年以内に戦力になるよう早める。潜在は超えない） */
  growthSpeed: 1.8,
  /** 「見るたびに上手くなる」選手（Player.quickStudy）の成長倍率と、その対象になる在籍年数（プロ入り後 quickStudyYears 年目まで） */
  quickStudyMult: 1.7,
  quickStudyYears: 3,
  /** 成長期でも負になりうる下限（不調年） */
  minGain: -1,
  /** 育成選手の成長倍率（成長期の伸び（潜在までの残り÷残り年数）に掛ける。二軍で出場して鍛えられる分。潜在の上限は超えない） */
  developmentBoost: 1.8,
  /** 育成方針による成長倍率（未実装：すべて1） */
  policyMultiplier: { none: 1, batting: 1, pitching: 1 } as Record<'none' | 'batting' | 'pitching', number>,
} as const;

/**
 * 引退（仮置き）。42歳を超えたら（判定時の年齢が forceAge 以上）必ず引退。37歳以下は原則引退しない。
 * 38歳以上は、成績が芳しくない（一軍の出場が少ない／成績が期待より悪い／総合力が低い）場合にだけ、
 * base + (年齢-poorMinAge)×perYear の確率で引退する。成績が良ければ引退しない。
 */
export const RETIREMENT = {
  /** 成績が芳しくないときの引退判定を始める年齢 */
  poorMinAge: 38,
  /** 判定時の年齢がこれ以上なら必ず引退（42歳を超えたら） */
  forceAge: 43,
  /** 成績が芳しくないときの引退確率（38歳）と、1歳ごとの加算 */
  base: 0.3,
  perYear: 0.08,
  /** 「芳しくない」の基準：総合力がこれ未満／一軍出場がない・少ない（打数 CAREER.minAb 未満など）／成績の標準化スコアがこれ以下 */
  lowOverall: 48,
  poorZ: -0.5,
} as const;

/** シーズン（仮置き。リーグ内5球団×25試合 + 交流戦6球団×3試合 = 143試合） */
export const SEASON = {
  games: 143,
  /** 同一リーグの対戦相手ごとの試合数 */
  intraLeaguePerPair: 25,
  /** 他リーグの対戦相手ごとの試合数（交流戦の簡易配分） */
  interleaguePerPair: 3,
  /** 4〜9月 */
  months: 6,
  firstMonth: 4,
  /** 戦力差 → 勝率のロジスティック係数（戦力1点差あたり） */
  strengthScale: 0.06,
  /** 本拠地の勝率補正 */
  homeAdvantage: 0.02,
  /** 1試合が引き分けになる確率（NPB 程度：1球団あたり年平均2〜3試合）。ペナントレースのみ */
  tieRate: 0.0175,
  /** 一軍の構成 */
  firstTeam: { lineup: 9, bench: 4, rotation: 6, bullpen: 8 },
  /** 一軍の人数が足りない枠に入れる総合力（代替選手） */
  replacementOverall: 25,
  /** 戦力の重み（打線・先発・救援（抑え含む））。合計1 */
  strengthWeights: { lineup: 0.45, rotation: 0.3, bullpen: 0.25 },
  /** 一軍登録日数の加算（スタメン・ローテ・抑えは満額、控えは割合） */
  serviceDaysFull: 143,
  serviceDaysBenchRatio: 0.7,
} as const;

/** 個人成績の生成（仮置き） */
export const STATS = {
  batter: {
    gamesMin: 0.9, // 出場率の下限（スタメン）。上限は1
    benchGames: 70,
    abPerGameStarter: 3.9,
    abPerGameBench: 2.4,
    avgBase: 0.245,
    avgPerContact: 0.0012,
    avgPerPower: 0.0004,
    avgPerSpeed: 0.0004,
    avgNoiseSd: 0.018,
    avgMin: 0.15,
    avgMax: 0.35,
    hrBase: 0.0195,
    hrPerPower: 0.00065,
    hrPerContact: 0.00014,
    hrNoiseSd: 0.25,
    rbiPerHr: 1.7,
    rbiPerOtherHit: 0.17,
    rbiNoiseSd: 6,
    sbThreshold: 35,
    sbPerSpeed: 0.45,
    sbNoiseSd: 0.3,
    /** 規定打席（試合数 × この値） */
    qualifyPaPerGame: 3.1,
  },
  pitcher: {
    startsMean: 26,
    startsSd: 1.5,
    startsMin: 18,
    startsMax: 28,
    ipPerStartBase: 5.0,
    ipPerStartStamina: 2.0,
    relieverGames: 55,
    relieverGamesSd: 6,
    relieverIpPerGame: 1.0,
    closerIpPerGame: 0.95,
    eraBase: 3.9,
    eraPerAbility: 0.04,
    eraNoiseSd: 0.45,
    eraMin: 1.0,
    eraMax: 7.5,
    decisionRate: 0.78,
    winPerEraDiff: 0.07,
    winPerTeamPct: 0.8,
    winNoiseSd: 1.2,
    /** ホールド：中継ぎ・抑えの平均と標準偏差（先発は0） */
    relieverHoldMean: 18,
    relieverHoldSd: 6,
    closerHoldMean: 1,
    closerHoldSd: 1.5,
    relieverDecisionMean: 3,
    relieverDecisionSd: 1.5,
    savesPerTeamWin: 0.33,
    savesNoiseSd: 3,
    /** 規定投球回（試合数 × この値） */
    qualifyIpPerGame: 1.0,
  },
  /** 二軍成績（一軍出場がない／少ない選手に付与。二軍は一軍より出場が少ない：一軍用の生成値を比率で縮小） */
  farm: {
    /** 一軍の打数がこれ未満（0含む）なら二軍成績も付与 */
    minAb: 100,
    /** 一軍の投球回がこれ未満（0含む）なら二軍成績も付与 */
    minIp: 30,
    /** 二軍の出場量（一軍の先発・主力相当の生成値に対する比率） */
    /**
     * 出場量の比率（一軍の主力相当の生成値に対する比率）。二軍内の総合力順位で決まる。
     * 上位 regulars 人は regularRatio の範囲、以降は rest の上限→下限へ順位に応じて下がる（±ratioNoise の揺れ）。
     * 野手：一軍フル出場は約530打数なので、0.2〜0.65 で約100〜350打数。
     */
    batterRegulars: 3,
    batterRegularRatio: [0.55, 0.65],
    batterRestRatio: [0.2, 0.5],
    /** 先発型：一軍約150回に対して約30〜100回 */
    starterRegulars: 2,
    starterRegularRatio: [0.5, 0.65],
    starterRestRatio: [0.2, 0.45],
    /** 救援・抑え：一軍約55回に対して約20〜50回 */
    relieverRegulars: 2,
    relieverRegularRatio: [0.65, 0.9],
    relieverRestRatio: [0.35, 0.6],
    ratioNoise: 0.2,
    /** 育成選手は出場を減らす（比率に掛ける）。順位付けでは総合力から引く */
    developmentRatioMult: 0.75,
    developmentPenalty: 6,
    ratioMin: 0.1,
    /** 開始時の過去シーズン（二軍）の出場比率：序列が分からないので範囲から一様に引く */
    historyRatio: { batter: [0.15, 0.6], starter: [0.2, 0.6], reliever: [0.35, 0.85] },
  },
  /** MVP評価：勝率補正の係数 */
  mvpTeamBonus: 40,
} as const;

/** ポストシーズン（仮置き） */
export const POSTSEASON = {
  csTeamsPerLeague: 3,
  /** ファーストステージ：先に N 勝 */
  firstStageWins: 2,
  /** ファイナルステージ：先に N 勝（1位に1勝のアドバンテージ） */
  finalStageWins: 4,
  finalStageAdvantage: 1,
  japanSeriesWins: 4,
  /** 本拠地補正は短期決戦では使わない */
  homeAdvantage: 0,
} as const;

/**
 * 短期決戦の経験（ポストシーズン経験）。仮置き。
 *   選手ごとに経験値（Player.postseasonExp）を持ち、移籍しても残る。球団の経験値は一軍メンバーの平均。
 *   CS・日本シリーズの1試合の勝率に、両チームの経験値の差 × perPoint（最大 ±maxEdge）を足す（ペナントレースには影響しない）。
 *   出場した年は到達段階に応じて一軍メンバーに gain が加わる（ファースト1／ファイナル2／日本シリーズ3／日本一4）。
 *   出場しなかった年（出場球団の控えを含む）は decay 倍に減る。上限は cap。
 */
export const POSTSEASON_EXP = {
  /** 一旦停止中（false）：経験値の更新・保持は続けるが、短期決戦の勝率補正はかけない。UI は postseasonExperienceEnabled() で表示の要否を判断する */
  enabled: false,
  perPoint: 0.006,
  maxEdge: 0.07,
  gain: { csFirst: 1, csFinal: 2, japanSeries: 3, champion: 4 } as Record<'csFirst' | 'csFinal' | 'japanSeries' | 'champion', number>,
  decay: 0.8,
  cap: 12,
  /** 表示：球団の経験値がこれ以上なら「豊富」、これ以上なら「普通」、未満は「不足」 */
  labelHigh: 6,
  labelMid: 2.5,
  /**
   * 開始時：他球団の一軍メンバーの経験値は、戦力順位（強豪ほど高い）に応じて 最下位 lowest 〜 首位 highest（±noiseSd）。控えは 0〜benchMax。
   * プレイヤー球団は主力が流出済みなので 0〜ownMax。流出した元主力は経験を持っていく（exStars の min〜max）。
   */
  start: { highest: 8, lowest: 1, noiseSd: 1.5, benchMax: 2, ownMax: 1, exStars: { min: 8, max: 12 } },
} as const;

/**
 * 覚醒する選手。仮置き。
 *   ドラフト候補の一部（主に B・C 層、まれに A 層）は、表から見えない「覚醒の素質」（Player.hiddenCeiling）を持つ。
 *   入団後、毎年のオフ（成長処理）に、出場していて（一軍・二軍の成績あり）プロ minProYears〜maxProYears 年目の素質持ちが、
 *   perYear × 年齢係数 の確率で覚醒する：潜在が hiddenCeiling まで上がり、その年の能力も 潜在との差の boostFraction だけ一気に伸びる。
 *   スカウト評・AI の指名評価は素質を見ない（scouting.ts の「匂わせ」は hint で、確実なヒントにしない）。
 */
export const AWAKENING = {
  /** 階層ごとの素質持ちの出現率（候補1人あたり）。100人中1〜2人程度 */
  prob: { SS: 0, S: 0, A: 0.01, B: 0.02, C: 0.02 } as Record<'SS' | 'S' | 'A' | 'B' | 'C', number>,
  /** 覚醒後の潜在総合力（一様）。85（ランクS）以上は上側の一部 */
  ceiling: [80, 95] as readonly [number, number],
  minProYears: 1,
  maxProYears: 4,
  perYear: 0.22,
  ageFactor: [
    { maxAge: 22, factor: 1.4 },
    { maxAge: 25, factor: 1 },
    { maxAge: 99, factor: 0.5 },
  ] as readonly { maxAge: number; factor: number }[],
  boostFraction: 0.5,
  /** スカウト評で「化ける可能性」を匂わせる確率（素質持ち／素質なしの誤報）。確実なヒントにしない */
  hint: { withTalent: 0.25, without: 0.03 },
} as const;

/**
 * 「おまかせ」（autoPlayerTeam）の自球団の判断（AI 球団の判断とは別。プレイヤーが見える情報の範囲：総合力・成績・年齢）。仮置き。
 *   release：枠と予算を空けるための戦力外（一軍に入らない、総合力が maxOverall 以下で伸びしろのない選手を、支配下が targetRegular 人になるまで最大 maxCuts 人。違約金が maxPenalty 以内）。
 *   sign：弱点を埋める即戦力を自由契約プールとFAから最大 maxSignings 人。戦力値の上昇が minGain 以上、予算の範囲内。FAは要求額の faFactors 倍を順に提示し、受けてくれそう（脈あり low でない）な条件で入札。
 *   renew：功労者（在籍 veteranYears 年以上・総合力 veteranMinOverall 以上）は減俸（fallbackFactors）でも残す。
 *   draft：ドラフトは見える情報だけで即戦力寄り（真の潜在値や階層は見ない）。
 */
export const AUTO_MANAGER = {
  release: { targetRegular: 62, maxCuts: 12, maxOverall: 52, maxPenalty: 3000, minGrowthRoom: 6 },
  sign: { maxSignings: 15, laterSignings: 1, minGain: 0.2, faFactors: [1.2, 1.4, 1.7] as readonly number[] },
  renew: { veteranYears: 6, veteranMinOverall: 48, fallbackFactors: [0.85, 0.7, 0.55] as readonly number[] },
  /** ドラフト：見える情報だけ（現在の総合力＋若さ＋不足ポジション）で即戦力寄りに選ぶ。指名する最低評価（支配下／育成）と若さの加点 */
  draft: { minRegular: 44, minDev: 30, youthAge: 21, youthBonus: 2 },
} as const;

/**
 * 前年の出場なしの理由（故障・育成で出場機会なし）。仮置き。故障の概念を本格的に入れるのではなく、「一軍に入らない選手のうち一部が前年は出場なし」として理由を付けるだけ。
 * 一軍の選手には付けない（成績を持つ選手に理由は付かない）。
 */
export const ABSENCE = {
  /** 一軍に入らない選手が前年を故障で全休した確率 */
  injuryRate: 0.03,
  /** 一軍に入らない育成選手が前年に出場機会がなかった確率 */
  developmentNoPlayRate: 0.12,
  /** 自由契約プールの選手で、総合力がこれ以上（ランクS・A）の出場なしは、必ず「けが」（部位つき）が理由 */
  poolStarOverall: 75,
  /** 自由契約プールにいる（プールに入る時点の）総合力がこれ以上（ランクB以上）の選手は、前年の出場が「なし」か「極端に少ない」で、理由（故障）を必ず付ける */
  poolLimitedOverall: 65,
  /** そのうち「極端に少ない」ほうにする確率と、そのときの出場量（通常の一軍成績に対する比率。一軍10試合未満・投手10投球回未満程度） */
  poolFewRate: 0.5,
  poolFewRatio: 0.04,
} as const;

/** キャリアハイ（過去のベストシーズン）。開始時のプロ在籍選手の生成と、評価の最低出場。仮置き */
export const CAREER = {
  /** 開始時に一軍のキャリアハイを生成する選手（支配下でプロ2年目以上）の総合力の下限（一軍経験がありそうな選手に広く生成） */
  minOverall: 35,
  /** 過去のシーズンを何年ぶんまで生成するか */
  maxSeasons: 8,
  /** 一軍のベストシーズンの対象とする最低の打数・投球回（出場が少ないシーズンは対象外） */
  minAb: 50,
  minIp: 15,
  /** 二軍のベストシーズンの対象とする最低の打数・投球回（一軍とは別。二軍成績は一軍用の生成値を縮小しているので少なめ） */
  farmMinAb: 60,
  farmMinIp: 15,
  /** 直近の一軍成績（recentFirst）を保持するシーズン数 */
  recentSeasons: 3,
} as const;

/** 契約更改・戦力外・自由契約プール（AI球団の判断。仮置き） */
export const CONTRACTS = {
  /** 継続評価値がこれ以上なら契約更改、未満なら戦力外（支配下） */
  keepThreshold: 50,
  /**
   * AI の戦力外（契約が残っている選手も対象。新人保護は維持）。仮置き。
   * 第一次（ドラフト前）：継続評価が threshold 未満で、ベテラン（minAge 以上）または年俸が相場の overpaidRatio 倍超の選手を、最大 maxFirst 人。
   * 違約金（年俸×残り年数×releasePenaltyRatio）が maxPenalty を超える選手は切らない（高額長期契約は切りにくい）。
   * 第二次（ドラフト後）：ドラフトで支配下が rosterTarget 人を超えたら評価の低い順に（契約満了者を除く）、年俸総額が予算を超えていれば年俸の高い低評価の選手を、合計で最大 maxSecond 人。
   */
  /**
   * 育成再契約（NPB の「自由契約 → 育成で再契約」）：支配下の選手を戦力外にして育成選手として同じ球団と再契約する（プールを経由しない・違約金なし）。年数・モチベ低下は仮置き。
   */
  devReSignYears: 2,
  devReSignMoralePenalty: 5,
  aiCut: { devMaxAge: 24, threshold: 40, minAge: 28, overpaidRatio: 1.5, maxFirst: 2, rosterTarget: 68, maxSecond: 3, maxPenalty: 4000 },
  /**
   * 契約が残っている選手を戦力外にしたときの違約金（ユーザー決定）。今季分は含めず、残り契約年数ぶんの年俸（年俸 × 残り年数 × ratio）を
   * 一括で翌シーズンの使える予算から差し引く。契約満了で切る場合は0。
   */
  releasePenaltyRatio: 1,
  /** 若手（この年齢以下）は伸びしろ（潜在総合力 − 総合力）の一部を評価に加算 */
  youthAge: 25,
  youthPotentialWeight: 0.3,
  /** この年齢を超えると、1歳あたり評価を減らす */
  agePenaltyStart: 33,
  agePenaltyPerYear: 2.5,
  /** 成績評価（一軍成績がある選手のみ） */
  perf: {
    batterAvg: 150,
    batterAvgBase: 0.24,
    batterHr: 0.15,
    batterSb: 0.05,
    pitcherEraBase: 4.0,
    pitcherEra: 4,
    pitcherWin: 0.3,
    pitcherSave: 0.2,
    pitcherHold: 0.1,
    /** 成績評価の上下限 */
    clamp: 10,
    /** 二軍成績の評価への重み（一軍成績に対する倍率。一軍より低い） */
    farmWeight: 0.4,
  },
  /** 育成選手の継続条件：この年齢以下で、潜在総合力がこれ以上 */
  developmentKeepMaxAge: 26,
  developmentKeepPotential: 52,
  /** 更改年俸：相場に成績評価の一部を上乗せ、ばらつき */
  salaryPerfWeight: 0.5,
  salaryNoiseSd: 0.08,
  /** 更改契約年数の範囲（年齢の上限, 最小, 最大） */
  renewYears: [
    { maxAge: 27, min: 2, max: 3 },
    { maxAge: 32, min: 1, max: 2 },
    { maxAge: 99, min: 1, max: 1 },
  ],
  developmentRenewYears: { min: 1, max: 2 },
  /** 予算に収まらない場合の減額率（順に試す） */
  fallbackSalaryFactors: [1, 0.85, 0.7],
  /** AI球団がプールから獲得する際の年俸（相場に対する倍率） */
  poolSalaryFactor: 0.85,
  /** プール選手を獲得する最低評価値 */
  poolSignMinScore: 48,
  /** AI球団が1オフに獲得する人数の上限 */
  aiPoolSignMax: 3,
  /** 評価値への補正：不足ポジション・役割の補強ボーナス */
  poolNeedBonus: 4,
  /** プールに残れるオフ数（これを超えたら引退扱い） */
  poolMaxOffseasons: 1,
  /** プレイヤーが提示すべき最低年俸（相場に対する倍率） */
  poolAskingFactor: 0.85,
  /**
   * 自由契約選手の年俸交渉。要求額（poolAsking）は目安で、選手ごとの受諾ライン（要求額に対する提示額の比率）以上なら合意する。
   * ライン = base + 成績の評価（score-scoreRef）×perScore − プールで過ごしたオフ数×perOffseason − 高齢（ageRef 超）×perAge ± jitter。
   * jitter は選手・年ごとに固定（再提示で引き直せない）。ラインは minLine〜maxLine。要求額以上は常に合意。
   * 評価の高い・若い選手は強気（ラインが 1 に近い）、行き場のない選手（評価が低い・売れ残り・高齢）は低い年俸でも受ける。
   */
  /**
   * 自由契約選手との交渉：提示額 / 目安額 の比で合意率が決まる。
   * 比 >= 1 は必ず合意。fullRatio（0.7）以上 1 未満は合意率 acceptHigh（0.9）。
   * minRatio（0.5）以上 fullRatio 未満は合意率を acceptHigh から acceptLow（0.2）へ線形に下げる。minRatio 未満は拒否。
   * closeRatio 以上で拒否された場合は「惜しい（close）」、それ未満は「遠い（far）」。
   */
  poolNegotiation: { fullRatio: 0.7, minRatio: 0.5, acceptHigh: 0.9, acceptLow: 0.2, closeRatio: 0.7 },
} as const;

/** ドラフト進行（仮置き） */
export const DRAFT_FLOW = {
  /** 本指名の最大巡数（1位の入札含む） */
  maxRounds: 8,
  /** AIの評価：現在総合力と潜在総合力の重み */
  evalCurrentWeight: 0.4,
  evalPotentialWeight: 0.6,
  /** AIの評価への階層ボーナス（本指名）。SS/S は1位で競合しやすい */
  tierBonus: { SS: 25, S: 8, A: 3, B: 0, C: -3 } as Record<DraftTier, number>,
  /** 育成指名の評価への階層ボーナス（C・B は育成向き） */
  devTierBonus: { SS: 0, S: 0, A: 0, B: 2, C: 4 } as Record<DraftTier, number>,
  /** AIが評価ノイズを足して比べる候補の人数（ノイズを除いた評価の上位。処理の高速化） */
  aiShortlist: 30,
  /** AIの評価ノイズ（標準偏差。スカウト精度の暫定代替） */
  aiEvalNoiseSd: 4,
  /** 不足ポジション・役割への補強ボーナス */
  aiNeedBonus: 3,
  /** これ未満の評価しか残っていなければ指名を終える */
  aiMinValue: 45,
  /** AI球団の本指名の最大人数（1位含む） */
  aiMaxRegularPicks: 6,
  /** 育成：評価は潜在重視、若いほど加点 */
  devEvalYoungAge: 19,
  devEvalYoungBonus: 3,
  devMinValue: 46,
  aiMaxDevPicks: 3,
  devMaxRounds: 4,
  /** ドラフトで指名できる支配下の上限（70人枠を超えて指名できる。超えた分は戦力外の段階で70人以下に調整する） */
  rosterLimit: 75,
  /** 新人の契約年数（ユーザー決定：支配下1年・育成3年） */
  rookieYearsRegular: 1,
  rookieYearsDevelopment: 3,
  /** 新人の保護：入団後この回数のオフ（契約更改の時期）は戦力外にできず、契約満了なら自動で更改する */
  rookieProtectionOffseasons: 3,
  /** 保護中の自動更改：現年俸（新人年俸）に対する倍率（予算に収まらなければ現年俸のまま）と契約年数 */
  protectedRenewFactor: 1.1,
  protectedRenewYears: 1,
} as const;

/** 強豪設定：startGame で選んだ球団以外の11球団に適用。互いに近い戦力で競り合う（仮置き） */
export const RIVALS = {
  /** 予算範囲（30〜50億。年俸総額は予算の0.85〜0.97倍＝約26〜48億。上限は BUDGET.max） */
  budgetMin: 300000,
  budgetMax: 500000,
  /** 11球団の目標戦力（teamStrength）の平均。生成後に能力を一律補正して目標に合わせるので、球団ごとの戦力は設計どおりに揃う */
  strengthMean: 69,
  /** 予算連動の目標戦力幅（予算範囲の両端で ±この値）。小さいほど11球団が団子になる */
  budgetStrengthSpan: 0.8,
  /** 個体差の標準偏差 */
  noiseSd: 0.7,
} as const;

/** オーナー評価・解任（仮置き） */
export const OWNER = {
  /** この年数で日本一になれなければゲームオーバー（期限切れ） */
  maxYears: 5,
  /** 解任制度の有効化。false なら評価・警告・連続未達数は記録するが 'fired' にはならない。最終年（maxYears）の未達は解任でなく期限切れ */
  firingEnabled: true,
  /** 目標未達がこの回数連続したら解任（1回目は警告）。firingEnabled=true のときだけ有効 */
  fireAfterMisses: 2,
  /**
   * 年ごとの目標。各行は fromYear〜toYear に適用。
   * maxDebt: 借金（負け越し数）が value 以内（開始時はダントツ最下位＝借金40台からの上積みを前提）。
   * rank: リーグ内 value 位以内。cs: CS進出。csFinal: CSファイナルステージ進出。japanSeries: 日本シリーズ進出。
   * improve: 前年より勝率が上がる（引き分けに強い勝率で判定。前年＝開始年は生成された前年成績）。champion: 日本一。
   * 最大5シーズン制：1・2年目 前年より成績向上 → 3・4年目 Aクラス入り（3位以内） → 5年目 日本一。
   */
  goals: [
    { fromYear: 1, toYear: 2, kind: 'improve', value: 0 },
    { fromYear: 3, toYear: 4, kind: 'rank', value: 3 },
    { fromYear: 5, toYear: 5, kind: 'champion', value: 0 },
  ] as readonly { fromYear: number; toYear: number; kind: 'maxDebt' | 'rank' | 'cs' | 'csFinal' | 'japanSeries' | 'improve' | 'champion'; value: number }[],
  /** 目標未達でも成績が大幅に向上していれば連続未達に数えず続投（どちらかを満たせば適用。仮置き） */
  improvement: {
    /** 前年比の勝利数増加 */
    winsGain: 10,
    /** 前年比の順位上昇数 */
    rankGain: 2,
  },
  /** 収入モデル（万円）。プレイヤー球団の翌年予算を決める簡易モデル */
  finance: {
    // 入場料の比重を上げ、人気が低く負けた年でも入場料で一定の収入を確保する（負のスパイラルの緩和）
    gateBase: 260000,
    gatePopularityBase: 0.5,
    gatePopularitySlope: 0.8,
    gatePctBase: 0.75,
    gatePctSlope: 0.5,
    goodsBase: 100000,
    goodsPopularitySlope: 2,
    broadcastBase: 60000,
    /** スポンサー収入：固定 + 人気連動 + 勝率連動（小さめ）。弱い年でも残る安定収入 */
    sponsorBase: 40000,
    sponsorPopularitySlope: 60000,
    sponsorPctSlope: 40000,
    /** 飲食・球場内売上：入場料収入（観客動員）に連動する比率 */
    concessionsPerGate: 0.2,
    /** ファンクラブ会費：人気連動（人気100で最大） */
    fanClubSlope: 70000,
    /** ポストシーズンの追加収入（CS出場 / 日本シリーズ進出 / 日本一） */
    postseasonCs: 20000,
    postseasonJs: 40000,
    postseasonChampion: 60000,
    /** 収入のうち予算に回る割合 */
    // 予算は減らない（単調非減少）。収入から決まる目標予算を [floor, maxBudget] に収め、現予算より高いときだけ近づく。
    // 下限：基本 floorBase（40億）、人気が lowPopularity 未満の著しく低いときは floorLow（35億）。
    floorBase: 400000,
    floorLow: 350000,
    lowPopularity: 25,
    maxBudget: 500000,
    budgetRatio: 0.70,
    /** 目標予算に近づける速さ（0〜1） */
    smoothing: 0.6,
  },
  /** 人気の増減：(勝率-0.5)×係数 + 実績ボーナス */
  popularity: {
    // 水準項（勝率-0.5）×perPct は小さめにして、前年比の勝率変化で動かす。非対称：改善は大きく（勝率+0.1で +20、上限 +maxUp）、悪化は小さく（上限 -maxDown）
    perPct: 10,
    changeSlopeUp: 200,
    maxUp: 35,
    changeSlopeDown: 60,
    maxDown: 8,
    csBonus: 2,
    jsBonus: 3,
    championBonus: 6,
    min: 0,
    max: 100,
  },
} as const;

/** 選手の初期値（モチベーション等） */
export const PLAYER_DEFAULTS = {
  /** モチベーション 0〜100 の初期値・回復先 */
  morale: 50,
  /** オフごとにモチベーションが基準値へ戻る量 */
  moraleRecoveryPerYear: 10,
} as const;

/**
 * 球団の査定（契約更改の年俸）。仮置き。
 *   thresholds：成績の標準化スコア z（能力相応の期待値比。1が約1標準偏差）の帯の境界。
 *   pct：査定帯ごとの現年俸に対する増減率（好成績=中UP、タイトル・大活躍=大幅UP、成績低下=小DOWN、大幅低下=中DOWN）。
 *   farmWeight：二軍成績の重み（一軍に対する倍率）。
 *   hold：保留の仕組み。査定額以上の提示は基本合意。査定を下回るほど保留しやすく（1-ratio）×lowOfferSlope、
 *         好成績（up/bigUp）で提示が査定の rareHoldRatio 倍未満なら稀に（rareHold）不満で保留。性格・モチベで補正。
 */
export const APPRAISAL = {
  thresholds: { up: 0.7, bigUp: 1.8, down: -0.7, bigDown: -1.8 },
  pct: { bigUp: 0.9, up: 0.5, flat: 0, down: -0.07, bigDown: -0.2 } as Record<'bigUp' | 'up' | 'flat' | 'down' | 'bigDown', number>,
  /**
   * タイトル・MVP の上げ幅（現年俸に対する率）。タイトル1つで title、2つ目からは1つにつき titleExtra を加算。MVP は mvp（タイトルと加算）。
   * 合計は maxPct まで。
   */
  title: { title: 1.25, titleExtra: 0.5, mvp: 1.75, maxPct: 2.5 },
  /**
   * 大活躍（bigUp：z が大きい・タイトル・MVP）の選手は、現年俸×(1+率) だけでなく「成績相応の相場」まで一気に近づける（低年俸の若手のブレイク用。現年俸の maxMultiple 倍まで）：
   *   査定額 = max(現年俸×(1+率), 相場(総合力 + z×zToOverall（上限 zMax）+ タイトル加点) × factor)
   */
  /**
   * 能力相応の相場への毎年の歩み寄り（上げる方向のみ）：帯による増減のあと、現年俸が相場（総合力の marketSalary）より低ければ、
   * 相場との差の catchUp の割合だけ追加で埋める。相場より高い場合は何もしない（成績帯のダウンのみ）。
   */
  catchUp: 0.25,
  /** 表示の帯は最終の増減率で決め直す：増減率の絶対値がこれ以内なら「据え置き」、相場への引き上げで上がったなら「アップ」 */
  flatTolerance: 0.02,
  market: { factor: 0.8, zToOverall: 2.5, zMax: 8, titleBonus: 4, mvpBonus: 6, maxMultiple: 6 },
  farmWeight: 0.4,
  hold: {
    lowOfferSlope: 4,
    rareHold: 0.04,
    rareHoldRatio: 1.15,
    personality: { money: 1.2, loyal: 0.7, ambitious: 1, balanced: 1 } as Record<Personality, number>,
    moralePerPoint: 0.002,
  },
} as const;

/** プレイヤー球団の契約更改（交渉）。仮置き */
export const RENEWAL = {
  /** 受諾ライン（希望年俸に対する提示額の比率）= base + 性格 - 在籍年数×perTenure(上限) - チーム愛 + モチベ補正 */
  acceptBase: 1.0,
  moneyExtra: 0.03,
  loyalDiscount: 0.08,
  tenureDiscountPerYear: 0.02,
  tenureDiscountMax: 0.25,
  moralePerPoint: 0.004,
  acceptMin: 0.6,
  acceptMax: 1.2,
  /** 保留（受諾ライン未満の提示）でのモチベ低下 */
  holdMoralePenalty: 15,
  /** 育成へ切り替える際のモチベ低下 */
  toDevelopmentMoralePenalty: 20,
  /** 契約年数の上限 */
  maxYears: 5,
  /** 大幅減俸（現年俸の90%未満）で残す場合のモチベ低下 */
  cutMoralePenalty: 5,
} as const;

/** FA（フリーエージェント）。仮置き */
/**
 * 自由契約プールのランク上限（開始時・どの年も）。総合力ランクA以上（75〜）は a 人、B（65〜74）は b 人の範囲（人数は年ごとに抽選）。
 * 上限を超える分は、総合力の低い順に AI 球団が拾う（枠・予算に空きがあれば）か、拾い手がいなければ引退扱いでプールから消える。
 */
export const POOL_CAP = {
  /** 開始時（初年度のオフ）。S は STARTING.poolVets.sChance の確率で1人まで（ここでは上限1） */
  start: { s: [0, 1] as readonly [number, number], a: [1, 2] as readonly [number, number], b: [2, 3] as readonly [number, number] },
  /** 2年目以降 */
  later: { s: [0, 0] as readonly [number, number], a: [0, 1] as readonly [number, number], b: [1, 3] as readonly [number, number] },
} as const;

export const FA = {
  /** FA宣言確率 = base + 性格 + 年俸不満 + 弱いチーム + モチベ低下 − 高齢。[min,max] に収める */
  declare: {
    /** 宣言できるのは総合力がこれ以上（ランクB）の選手だけ。リーグ全体で毎年3〜6人程度になるよう scale で調整 */
    minOverall: 65,
    scale: 0.8,
    /** 投手（先発・抑え）の宣言確率への加算（FA市場に投手が少なくならないように） */
    pitcherBonus: 0,
    /** 宣言者の投手と野手の人数差の許容（投手が野手より tol 人を超えて多い、またはその逆にならないよう抽選で間引く）。ほぼ同数にする */
    kindBalanceTol: 1,
    /** 1年にFA宣言できる人数の上限（リーグ全体）。これを超えたら抽選 */
    maxPerYear: 6,
    base: 0.55,
    personality: { ambitious: 0.1, money: 0.15, loyal: -0.35, balanced: 0 } as Record<Personality, number>,
    /** 現年俸が相場のこの割合を下回ると不満 */
    underpaidRatio: 0.9,
    underpaidBonus: 0.15,
    /** チーム戦力がリーグ平均を下回る場合の加算 */
    weakTeamBonus: 0.1,
    moralePerPoint: 0.01,
    oldAge: 35,
    oldPenalty: 0.2,
    min: 0.05,
    max: 0.95,
  },
  /** 選手の要求：相場に対する倍率と、年齢別の希望年数 */
  askFactor: 1.0,
  askYears: [
    { maxAge: 27, years: 1 },
    { maxAge: 32, years: 2 },
    { maxAge: 99, years: 3 },
  ],
  /** 希望年数の性格補正（年齢別の希望年数に加算。最低1年）：向上心は短め、お金重視は長め（安定）を好む */
  askYearsPersonality: { ambitious: -1, money: 1, loyal: 0, balanced: 0 } as Record<Personality, number>,
  /**
   * 宣言残留：FA宣言したがどの球団とも契約が成立しなかった選手は、元球団に戻る（自由契約プールには入らない）。
   * 契約は 現年俸 と 要求額 の低い方、stayYears 年。FA権は行使済みなのでリセット（通常の移籍と同じ）。
   * 元球団の枠・予算に収まらない場合は年俸を SALARY.min まで下げて再検証し、それでも収まらなければ自由契約プールへ（例外）。
   */
  stayYears: 1,
  /**
   * 残留交渉（自球団のFA宣言選手にプレイヤーが出した提示）。提示額/希望額 r から残留確率を折れ線で求める：
   * r < minRatio → 0、r=1 → atAsk、r=highRatio → atHigh、以降は同じ傾きで上限 max まで。minRatio〜1 は 0〜atAsk の線形。
   * 提示年数が希望より短いと 1年あたり shortYearPenalty 減。性格 loyal（チーム愛）は +loyalBonus（minRatio 以上のときだけ）。確率は max を超えない。
   * 判定の乱数は（ゲームシード・年・選手）で固定（提示を変えても同じ値。金額を上げれば通りやすくなるだけ）。
   */
  retention: { minRatio: 0.8, atAsk: 0.3, highRatio: 1.5, atHigh: 0.7, max: 0.95, shortYearPenalty: 0.05, loyalBonus: 0.1 },
  /** 提示できる契約年数の上限 */
  maxYears: 5,
  /** 移籍先の評価（効用）。salary: 提示額/要求額-1 に掛ける。team: チーム戦力のリーグ平均との差（総合力pt）に掛ける */
  utility: {
    salaryScale: 3,
    teamScale: 0.25,
    promiseBonus: 0.6,
    /** 契約年数：希望年数より短い提示は1年あたり shortYearPenalty 減点、長い提示は longYearPenalty 減点（性格の salary 重みは掛けない） */
    shortYearPenalty: 0.4,
    longYearPenalty: 0.1,
    /** 提示額/要求額の評価上限（これ以上は上乗せしても効用が増えない） */
    salaryRatioMax: 2.0,
    /** 脈あり度の目安：受諾確率がこれ以上なら high、これ以上なら medium、未満は low */
    hintHigh: 0.7,
    hintMedium: 0.35,
    /** 元球団への愛着（性格チーム愛は大きい） */
    incumbentBonus: 0.2,
    loyalIncumbentBonus: 1.0,
    noiseSd: 0.4,
    /** この効用に達しない提示は断る */
    acceptMin: 0,
    /** 性格ごとの重み */
    weights: {
      money: { salary: 1.6, team: 0.4, promise: 0.5 },
      loyal: { salary: 0.8, team: 0.7, promise: 0.7 },
      ambitious: { salary: 0.8, team: 1.5, promise: 1.4 },
      balanced: { salary: 1.0, team: 1.0, promise: 1.0 },
    } as Record<Personality, { salary: number; team: number; promise: number }>,
  },
  /** AI球団の入札 */
  ai: {
    maxBids: 4,
    offerFactorMin: 0.9,
    offerFactorMax: 1.15,
    /** 入札する最低の評価値（keepScore） */
    minScore: 48,
    /**
     * 他球団の関心（入札球団数）の目標。評価値（keepScore）が scoreLow 以下なら 0〜poorMax 球団、scoreHigh 以上なら goodMin〜goodMax 球団、
     * 間は線形に補間（下限 = round(goodMin×t)、上限 = round(poorMax + (goodMax-poorMax)×t)）。入札は実際の枠・予算に収まる範囲で増減する
     */
    interest: {
      /** [評価値, 最少球団数, 最多球団数] の折れ線（間は線形補間、範囲外は端の値）。大物ほど取り合いになる */
      points: [
        [62, 0, 2],
        [72, 2, 6],
        [78, 4, 9],
      ] as readonly (readonly [number, number, number])[],
    },
    /**
     * 大物（評価値が starScore 以上）には、AI 球団は予算を starOverBudget（割合）まで超える見込みでも入札できる。
     * 契約するときは、評価の低い選手（大物の評価 − starShedMargin 未満）を最大 starShedMax 人まで放出して予算・枠に収める（収まらなければ契約しない）。
     */
    starOverBudget: 0.1,
    starShedMax: 3,
    starShedMargin: 10,
    starScore: 72,
  },
} as const;

/** 補強ポイント（needs.ts）。ドラフト・FA 画面で「足りない力」を示す（同一リーグの球団と比較） */
export const NEEDS = {
  /** 中継ぎの評価に使う上位人数 */
  bullpenTop: 6,
  /** 赤（high）は全部出す。赤が少ないときは橙（mid）を足して、合計がこの件数になるまで */
  minPoints: 2,
  /** リーグ内順位（1が最良）がこれ以上で high（赤表示） */
  highRank: 5,
  /** リーグ内順位がこれ以上で mid（highRank 未満）。これより上位は補強ポイントに入れない */
  midRank: 4,
} as const;

/** シーズン開始時の自動コンバート（convert.ts）。全球団共通。強さの指標は teamStrength（総合力と同じ尺度） */
export const CONVERT = {
  /** 野手：コンバートで teamStrength がこれ以上上がるときだけ実施 */
  minGainBatter: 0.2,
  /** 投手の役割変更：teamStrength がこれ以上上がるときだけ実施 */
  minGainPitcher: 0.15,
  /** 1球団・1シーズンあたりの最大件数（野手） */
  maxBatterPerTeam: 2,
  /** 1球団・1シーズンあたりの最大件数（投手） */
  maxPitcherPerTeam: 2,
  /** 試す候補：一軍の先発野手以外の上位人数（総合力順） */
  batterCandidates: 4,
  /** 試す候補：穴になっているポジション（スタメンの総合力が低い順）の数 */
  weakPositions: 3,
  /** 試す候補：投手の上位人数（総合力順） */
  pitcherCandidates: 8,
  /** コンバート初年度の守備能力の低下量 */
  defensePenalty: 8,
  /** 野手：コンバート後この年数（シーズン数）は再コンバートしない */
  batterLockYears: 2,
} as const;
