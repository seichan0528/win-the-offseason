/**
 * 補強ポイント：区分ごとの戦力を同一リーグの球団と比べ、弱い区分を返す（決定的・乱数なし）。
 * 支配下（一軍に出られる選手）のみで計算する。ドラフト指名・FA 獲得でチームの選手が変われば結果も変わる。
 */
import { NEEDS, SEASON } from '../data/balance';
import { calcOverall } from './player';
import { selectFirstTeam } from './season';
import type { Batter, GameState, Player, Team } from './types';

export type NeedKey = 'pitcher' | 'fielder' | 'power' | 'defense';

export interface NeedCategory {
  key: NeedKey;
  /** 例：投手 */
  label: string;
  /** 自球団の値（総合力の尺度。長打力・ミート・走守は該当能力の平均） */
  score: number;
  /** 同一リーグの平均（自球団を含む） */
  leagueAvg: number;
  /** score - leagueAvg（負＝平均より弱い） */
  gap: number;
  /** 順位（1が最良。同値は同順位） */
  rank: number;
  /** 比較した球団数（同一リーグ） */
  teams: number;
}

export interface NeedPoint extends NeedCategory {
  severity: 'high' | 'mid';
  /** 表示用の短い文（例：長打力 6位） */
  text: string;
}

export interface TeamNeeds {
  teamId: string;
  categories: NeedCategory[];
  /** 弱い順（赤は全部。橙は赤と合わせて NEEDS.minPoints 件になるまで）。弱い区分がなければ空 */
  points: NeedPoint[];
}

const LABELS: Record<NeedKey, string> = {
  pitcher: '投手',
  fielder: '野手',
  power: '長打力',
  defense: '守備・走力',
};
const KEYS = Object.keys(LABELS) as NeedKey[];

const avg = (xs: number[], n: number): number => {
  let s = 0;
  for (let i = 0; i < n; i++) s += xs[i] ?? SEASON.replacementOverall;
  return s / n;
};

function rawOf(team: Team): Record<NeedKey, number> {
  const ft = selectFirstTeam(team);
  const lineup = ft.lineup;
  const lineupAvg = (f: (b: Batter) => number): number => avg(lineup.map(f), SEASON.firstTeam.lineup);
  const pitchers: Player[] = [...ft.rotation, ...ft.bullpen.slice(0, NEEDS.bullpenTop), ...(ft.closer ? [ft.closer] : [])];
  const nPitchers = SEASON.firstTeam.rotation + NEEDS.bullpenTop + 1;
  return {
    pitcher: avg(pitchers.map(calcOverall), nPitchers),
    fielder: lineupAvg(calcOverall),
    power: lineupAvg((b) => b.abilities.power),
    defense: lineupAvg((b) => (b.abilities.speed + b.abilities.defense) / 2),
  };
}

/** 同一リーグの球団と比べた補強ポイントを求める。teamId が存在しなければ Error */
export function analyzeTeamNeeds(state: GameState, teamId: string): TeamNeeds {
  const me = state.teams.find((t) => t.id === teamId);
  if (!me) throw new Error(`team not found: ${teamId}`);
  const raws = state.teams.filter((t) => t.league === me.league).map((t) => ({ id: t.id, raw: rawOf(t) }));
  const mine = (raws.find((r) => r.id === teamId) as (typeof raws)[number]).raw;
  const n = raws.length;

  const categories: NeedCategory[] = [];
  const z: Partial<Record<NeedKey, number>> = {};
  for (const key of KEYS) {
    const scores = raws.map((r) => r.raw[key]);
    const mean = scores.reduce((a, b) => a + b, 0) / n;
    const sd = Math.sqrt(scores.reduce((a, b) => a + (b - mean) ** 2, 0) / n) || 1;
    const score = mine[key];
    const rank = 1 + scores.filter((s) => s > score).length;
    z[key] = (score - mean) / sd;
    categories.push({ key, label: LABELS[key], score, leagueAvg: mean, gap: score - mean, rank, teams: n });
  }

  const sev = (c: NeedCategory): 'high' | 'mid' | null =>
    c.rank >= NEEDS.highRank ? 'high' : c.rank >= NEEDS.midRank ? 'mid' : null;
  const byWeak = (a: NeedCategory, b: NeedCategory): number =>
    (z[a.key] as number) - (z[b.key] as number) || KEYS.indexOf(a.key) - KEYS.indexOf(b.key);
  // 赤（high）は全部、橙（mid）は赤と合わせて minPoints 件に満たないときだけ足す
  const highs = categories.filter((c) => sev(c) === 'high').sort(byWeak);
  const mids = categories.filter((c) => sev(c) === 'mid').sort(byWeak);
  const points: NeedPoint[] = [...highs, ...mids.slice(0, Math.max(0, NEEDS.minPoints - highs.length))]
    .map((c) => ({ ...c, severity: sev(c) as 'high' | 'mid', text: `${c.label} ${c.rank}位` }));
  return { teamId, categories, points };
}
