import { AWAKENING, DRAFT } from '../data/balance';
import { calcOverall, calcPotentialOverall, generatePlayer } from './player';
import { chance, nextFloat, nextInt, pickWeighted, shuffle, type RngState } from './rng';
import type { AgeOrigin, DraftTier, GrowthType, Player } from './types';

/*
 * 設計メモ（確定仕様）：育成ドラフト用の別枠候補は作らない。同じ約100人の候補から、
 * 将来のドラフト指名処理で「支配下指名 / 育成指名」を区別して指名する。
 * 指名時に Player.squad を 'regular' | 'development' に設定し（候補生成時点では未契約のため
 * 'regular' が入っているが、指名で上書きする前提）、年俸は指名区分に応じて再設定、
 * 指名後の構成は constraints.ts の validateTransaction で検証する。
 */
type AmateurOrigin = Exclude<AgeOrigin, 'pro'>;

/** 比率から最大剰余法で人数を配分（合計は必ず total） */
export function allocateCounts(total: number, weights: Record<AmateurOrigin, number>): Record<AmateurOrigin, number> {
  const keys = Object.keys(weights) as AmateurOrigin[];
  const sum = keys.reduce((s, k) => s + weights[k], 0);
  const out = {} as Record<AmateurOrigin, number>;
  const rema: { k: AmateurOrigin; r: number }[] = [];
  let used = 0;
  for (const k of keys) {
    const exact = (total * weights[k]) / sum;
    out[k] = Math.floor(exact);
    used += out[k];
    rema.push({ k, r: exact - out[k] });
  }
  rema.sort((a, b) => b.r - a.r);
  for (let i = 0; used < total; i++, used++) out[(rema[i % rema.length] as { k: AmateurOrigin }).k]++;
  return out;
}

export interface DraftCandidates {
  candidates: Player[];
  /** 次に採番する選手ID番号 */
  nextPlayerId: number;
}

/** 全候補の現在総合力は最低でもランクD（45）：下回る候補は能力を引き上げる（潜在は能力を下回らないようにする） */
function floorCandidate(p: Player): Player {
  let cur = p;
  for (let i = 0; i < 40 && calcOverall(cur) < DRAFT.minOverall; i++) {
    const abilities = Object.fromEntries(Object.entries(cur.abilities).map(([k, v]) => [k, Math.min(100, (v as number) + 1)]));
    const potential = Object.fromEntries(Object.entries(cur.potential).map(([k, v]) => [k, Math.max(v as number, abilities[k] as number)]));
    cur = { ...cur, abilities, potential } as unknown as Player;
  }
  return cur;
}

/** 潜在総合力を [lo, hi] に収める（生成のぶれで外れた分を、全能力の潜在を±1ずつ動かして補正。現在の能力は下回らない） */
function fitPotential(p: Player, lo: number, hi: number): Player {
  let cur = p;
  for (let i = 0; i < 60; i++) {
    const v = calcPotentialOverall(cur);
    const d = v < lo ? 1 : v > hi ? -1 : 0;
    if (d === 0) break;
    const potential = Object.fromEntries(
      Object.entries(cur.potential).map(([k, x]) => [k, Math.min(100, Math.max((cur.abilities as unknown as Record<string, number>)[k] as number, (x as number) + d))]),
    );
    cur = { ...cur, potential } as unknown as Player;
  }
  return cur;
}

/**
 * ドラフト候補を生成（指名・抽選・スカウトは含まない）。並びはシャッフル済み。
 * 候補ごとに階層（SS/S/A/B/C。DRAFT.tiers の weight で抽選）を決め、階層ごとの潜在・現在能力のレンジ、出身区分、成長型で生成する。
 */
export function generateDraftCandidates(
  rng: RngState,
  startPlayerId: number,
  opts: { count?: number; /** 階層ごとの出現率の倍率（開始時ドラフトは即戦力のS・A層を多めに） */ tierBoost?: Partial<Record<DraftTier, number>> } = {},
): DraftCandidates {
  const count = opts.count ?? DRAFT.candidateCount;
  const tiers = Object.keys(DRAFT.tiers) as DraftTier[];
  const tierEntries = tiers.map((t) => ({ value: t, weight: DRAFT.tiers[t].weight * (opts.tierBoost?.[t] ?? 1) }));
  let id = startPlayerId;
  const list: Player[] = [];
  for (let i = 0; i < count; i++) {
    const tier = pickWeighted(rng, tierEntries);
    const cfg = DRAFT.tiers[tier];
    const origin = pickWeighted(rng, (Object.keys(cfg.origin) as AmateurOrigin[]).map((k) => ({ value: k, weight: cfg.origin[k] })));
    const growthType = pickWeighted(rng, (Object.keys(cfg.growth) as GrowthType[]).map((k) => ({ value: k, weight: cfg.growth[k] })));
    const talent = nextFloat(rng) < AWAKENING.prob[tier];
    const hidden = talent ? nextInt(rng, AWAKENING.ceiling[0], AWAKENING.ceiling[1]) : undefined;
    const current = nextInt(rng, cfg.current[0], cfg.current[1]);
    let potential = nextInt(rng, cfg.potential[0], cfg.potential[1]);
    let fit: readonly [number, number] | null = null;
    let special = false;
    // 原石：現在がランクDの素材型の一部は、潜在をランクS〜Bまで引き上げる
    const gemCfg = DRAFT.gem;
    const gem = (gemCfg.tiers as readonly DraftTier[]).includes(tier) && current < gemCfg.maxCurrent && chance(rng, gemCfg.prob);
    if (gem) {
      special = chance(rng, gemCfg.specialProb);
      const w = special ? gemCfg.specialWeights : gemCfg.weights;
      const rk = pickWeighted(rng, (['S', 'A', 'B'] as const).map((k) => ({ value: k, weight: w[k] })));
      fit = gemCfg.potential[rk];
      potential = nextInt(rng, fit[0], fit[1]);
    }
    const quick = chance(rng, gem ? DRAFT.quickStudy.gemProb : DRAFT.quickStudy.otherProb);
    const gen0 = floorCandidate(
      generatePlayer(rng, {
        id: `p${id++}`,
        origin,
        growthType,
        draftTier: tier,
        potentialOverall: potential,
        currentOverall: current,
      })
    );
    const gen = fit ? fitPotential(gen0, fit[0], fit[1]) : gen0;
    list.push({ ...gen, ...(hidden === undefined ? {} : { hiddenCeiling: hidden }), ...(gem ? { gem: true as const } : {}), ...(special ? { special: true as const } : {}), ...(quick ? { quickStudy: true as const } : {}) });
  }
  return { candidates: shuffle(rng, list), nextPlayerId: id };
}
