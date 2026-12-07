/**
 * ドラフト候補のスカウト評。真の能力・潜在の代わりに、特徴（headline）・長所短所（traits）・評価コメント（quote）を返す。
 * 選手ごとに決定的（同じ選手なら同じ文）。能力・潜在・成長型・性格・出身・年齢から作るが、スカウトの主観としてのぶれ
 * （SCOUTING.noiseSd）を含み、真の値をそのまま示さない。
 */
import { AWAKENING, SCOUTING } from '../data/balance';
import { SCOUT_HINTS, SCOUT_HR_PREFIX, SCOUT_NEGATIVE, SCOUT_POSITIVE, SCOUT_QUOTES, SCOUT_RAW, SCOUT_SPECIAL } from '../data/scouting';
import { calcOverall, calcPotentialOverall } from './player';
import { createRng, nextFloat, nextNormal, nextInt, type RngState } from './rng';
import type { Player } from './types';

export interface ScoutingReport {
  /** 例：高校通算70本 / 最速148km / 打率.348 */
  headline: string;
  /** 例：['粗さが目立つ', 'スライダーは一級品'] */
  traits: string[];
  /** 例：「すぐ一軍で使える」（「」付き） */
  quote: string;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const pickOf = <T>(rng: RngState, list: readonly T[]): T => list[nextInt(rng, 0, list.length - 1)] as T;

export function scoutingReport(p: Player): ScoutingReport {
  const rng = createRng(`scout|${p.id}`);
  const sd = SCOUTING.noiseSd;
  // スカウトの見立て（主観のぶれ）
  const seen: Record<string, number> = {};
  for (const [k, v] of Object.entries(p.abilities)) seen[k] = v + nextNormal(rng, 0, sd);
  const seenCurrent = calcOverall(p) + nextNormal(rng, 0, sd);
  const seenPotential = calcPotentialOverall(p) + nextNormal(rng, 0, sd);
  const keys = Object.keys(seen);
  const top = [...keys].sort((a, b) => (seen[b] as number) - (seen[a] as number));

  // 見出し：いちばん目立つ能力
  const lead = top[0] as string;
  let headline: string;
  const v = seen[lead] as number;
  switch (lead) {
    case 'contact':
      headline = `打率.${String(Math.round(clamp(250 + (v - 50) * 2.2, 240, 430))).padStart(3, '0')}`;
      break;
    case 'power':
      headline = `${SCOUT_HR_PREFIX[p.origin]}${Math.round(clamp((v - 30) * 1.2, 5, 95))}本`;
      break;
    case 'speed':
      headline = `50m走${(6.6 - (v - 50) * 0.016).toFixed(1)}秒`;
      break;
    case 'defense':
    case 'arm':
      headline = `遠投${Math.round(clamp(80 + (v - 50) * 0.55, 70, 125))}m`;
      break;
    case 'velocity':
      headline = `最速${Math.round(clamp(125 + (v - 30) * 0.5, 120, 162))}km`;
      break;
    case 'control':
      headline = `与四球率${clamp(5 - (v - 50) * 0.06, 0.8, 6).toFixed(1)}`;
      break;
    case 'breaking':
      headline = `奪三振率${clamp(6 + (v - 50) * 0.08, 5, 14).toFixed(1)}`;
      break;
    default:
      headline = `1試合${Math.round(clamp(110 + v * 0.6, 100, 170))}球を投げ抜く`;
  }

  // 長所（上位の能力）・短所（下位の能力）
  const traits: string[] = [];
  const best = top.find((k) => (seen[k] as number) >= SCOUTING.positiveMin);
  if (best) traits.push(pickOf(rng, SCOUT_POSITIVE[best as keyof typeof SCOUT_POSITIVE]));
  const worst = [...top].reverse().find((k) => (seen[k] as number) <= SCOUTING.negativeMax);
  if (worst) traits.push(pickOf(rng, SCOUT_NEGATIVE[worst as keyof typeof SCOUT_NEGATIVE]));
  else if (p.origin === 'highschool' && seenPotential - seenCurrent >= SCOUTING.rawGap) traits.push(pickOf(rng, SCOUT_RAW));
  const second = top.slice(1).find((k) => k !== best && (seen[k] as number) >= SCOUTING.positiveMin);
  if (second && traits.length < 3) traits.push(pickOf(rng, SCOUT_POSITIVE[second as keyof typeof SCOUT_POSITIVE]));

  // 評価コメント：将来の伸び（潜在−現在の差、成長型）と quoteAccuracy の確率で一致する。残りは見誤り（逆の方向のコメント）
  const gap = calcPotentialOverall(p) - calcOverall(p);
  const truth: 'big' | 'small' | 'mid' =
    gap >= SCOUTING.bigGap || (p.growthType === 'late' && gap >= SCOUTING.smallGap + 2) ? 'big' : gap <= SCOUTING.smallGap && p.growthType !== 'late' ? 'small' : 'mid';
  const ready = seenCurrent >= SCOUTING.immediateMin ? SCOUT_QUOTES.immediate : SCOUT_QUOTES.polished;
  let list: readonly string[];
  // 成長が速い候補（quickStudy）・原石（gem）の文言は、その候補だけに付く（成長・潜在と必ず一致させる）。quickStudy が優先
  if (p.quickStudy) list = SCOUT_QUOTES.quick;
  else if (p.gem) list = SCOUT_QUOTES.gem;
  else if (truth === 'mid') {
    if (seenCurrent >= SCOUTING.immediateMin) list = SCOUT_QUOTES.immediate;
    else if (p.personality === 'balanced' || p.personality === 'loyal' || p.personality === 'ambitious' || p.personality === 'money') {
      list = nextInt(rng, 0, 2) === 0 ? SCOUT_QUOTES[p.personality] : SCOUT_QUOTES.fallback;
    } else list = SCOUT_QUOTES.fallback;
  } else {
    const right = nextFloat(rng) < SCOUTING.quoteAccuracy;
    list = (truth === 'big') === right ? SCOUT_QUOTES.growing : ready;
  }
  const quote = `「${pickOf(rng, list)}」`;
  // 覚醒の素質を「確実」には示さない：素質持ちに低確率で、素質なしにもごく稀に、匂わせの一言が混ざる
  const hint = p.hiddenCeiling !== undefined ? AWAKENING.hint.withTalent : AWAKENING.hint.without;
  if (nextFloat(rng) < hint && traits.length < 4) traits.push(pickOf(rng, SCOUT_HINTS));
  if (p.special) traits.push(SCOUT_SPECIAL); // 「何かを持っている」は special の候補だけ（潜在の分布と必ず一致）
  return { headline, traits, quote };
}
