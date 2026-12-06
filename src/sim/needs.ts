/**
 * 補強ポイント：区分ごとの戦力を12球団と比べ、弱い区分を返す（決定的・乱数なし）。
 * 支配下（一軍に出られる選手）のみで計算する。ドラフト指名・FA 獲得でチームの選手が変われば結果も変わる。
 */
import { NEEDS, SEASON } from '../data/balance';
import { calcOverall } from './player';
import { selectFirstTeam } from './season';
import type { Batter, GameState, Player, Team } from './types';

export type NeedKey =
  | 'rotation'
  | 'bullpen'
  | 'closer'
  | 'catcher'
  | 'infield'
  | 'outfield'
  | 'power'
  | 'contact'
  | 'baserunning';

export interface NeedCategory {
  key: NeedKey;
  /** 例：先発投手 */
  label: string;
  /** 自球団の値（総合力の尺度。長打力・ミート・走守は該当能力の平均） */
  score: number;
  /** 全球団の平均 */
  leagueAvg: number;
  /** score - leagueAvg（負＝平均より弱い） */
  gap: number;
  /** 順位（1が最良。同値は同順位） */
  rank: number;
  /** 比較した球団数 */
  teams: number;
  /** 短いメモ（例：主力が高齢 / 控えが手薄）。なければ空配列 */
  notes: string[];
}

export interface NeedPoint extends NeedCategory {
  severity: 'high' | 'mid';
  /** 表示用の1行（例：先発投手：リーグ11位/12球団（平均より -6.2）／主力が高齢） */
  text: string;
}

export interface TeamNeeds {
  teamId: string;
  categories: NeedCategory[];
  /** 弱い順（最大 NEEDS.maxPoints 件）。弱い区分がなければ空 */
  points: NeedPoint[];
}

const LABELS: Record<NeedKey, string> = {
  rotation: '先発投手',
  bullpen: '中継ぎ',
  closer: '抑え',
  catcher: '捕手',
  infield: '内野手',
  outfield: '外野手',
  power: '長打力',
  contact: 'ミート',
  baserunning: '走力・守備',
};
const KEYS = Object.keys(LABELS) as NeedKey[];
const INFIELD = ['1B', '2B', '3B', 'SS'];
const OUTFIELD = ['LF', 'CF', 'RF'];

const avg = (xs: number[], n: number): number => {
  let s = 0;
  for (let i = 0; i < n; i++) s += xs[i] ?? SEASON.replacementOverall;
  return s / n;
};

interface Raw {
  score: number;
  /** 区分の主力 */
  main: Player[];
  /** 区分に属する支配下の人数（控えの厚み判定） */
  depth: number | null;
}

function rawOf(team: Team): Record<NeedKey, Raw> {
  const ft = selectFirstTeam(team);
  const reg = team.players.filter((p) => p.squad === 'regular');
  const lineup = ft.lineup;
  const posOf = (ps: readonly string[]): Batter[] => lineup.filter((b) => ps.includes(b.position));
  const regBat = reg.filter((p): p is Batter => p.kind === 'batter');
  const cnt = (ps: readonly string[]): number => regBat.filter((b) => ps.includes(b.position)).length;
  const pen = [...ft.bullpen.slice(0, NEEDS.bullpenTop)];
  const rot = ft.rotation;
  const ov = (xs: Player[]): number[] => xs.map(calcOverall);
  const lineupAvg = (f: (b: Batter) => number): number => avg(lineup.map(f), SEASON.firstTeam.lineup);
  const catchers = posOf(['C']);
  const inf = posOf(INFIELD);
  const out = posOf(OUTFIELD);
  const closer = ft.closer ? [ft.closer] : [];
  return {
    rotation: {
      score: avg(ov(rot), SEASON.firstTeam.rotation),
      main: rot,
      depth: reg.filter((p) => p.kind === 'pitcher' && p.pitcherRole === 'starter').length,
    },
    bullpen: {
      score: avg(ov(pen), NEEDS.bullpenTop),
      main: pen,
      depth: reg.filter((p) => p.kind === 'pitcher' && p.pitcherRole === 'reliever').length,
    },
    closer: {
      score: avg(ov(closer), 1),
      main: closer,
      depth: reg.filter((p) => p.kind === 'pitcher' && p.pitcherRole === 'closer').length,
    },
    catcher: { score: avg(ov(catchers), 1), main: catchers, depth: cnt(['C']) },
    infield: { score: avg(ov(inf), INFIELD.length), main: inf, depth: cnt(INFIELD) },
    outfield: { score: avg(ov(out), OUTFIELD.length), main: out, depth: cnt(OUTFIELD) },
    power: { score: lineupAvg((b) => b.abilities.power), main: lineup, depth: null },
    contact: { score: lineupAvg((b) => b.abilities.contact), main: lineup, depth: null },
    baserunning: {
      score: lineupAvg((b) => (b.abilities.speed + b.abilities.defense) / 2),
      main: lineup,
      depth: null,
    },
  };
}

/** チームの補強ポイントを求める。teamId が存在しなければ Error */
export function analyzeTeamNeeds(state: GameState, teamId: string): TeamNeeds {
  if (!state.teams.some((t) => t.id === teamId)) throw new Error(`team not found: ${teamId}`);
  const raws = state.teams.map((t) => ({ id: t.id, raw: rawOf(t) }));
  const mine = (raws.find((r) => r.id === teamId) as (typeof raws)[number]).raw;
  const n = raws.length;

  const categories: NeedCategory[] = [];
  const z: Partial<Record<NeedKey, number>> = {};
  for (const key of KEYS) {
    const scores = raws.map((r) => r.raw[key].score);
    const mean = scores.reduce((a, b) => a + b, 0) / n;
    const sd = Math.sqrt(scores.reduce((a, b) => a + (b - mean) ** 2, 0) / n) || 1;
    const m = mine[key];
    const rank = 1 + scores.filter((s) => s > m.score).length;
    const notes: string[] = [];
    if (m.main.length > 0) {
      const old = m.main.filter((p) => p.age >= NEEDS.oldAge).length;
      if (old / m.main.length >= NEEDS.oldRatio) notes.push('主力が高齢');
    }
    if (m.depth !== null && m.depth < NEEDS.depthMin[key as keyof typeof NEEDS.depthMin]) notes.push('控えが手薄');
    z[key] = (m.score - mean) / sd;
    categories.push({ key, label: LABELS[key], score: m.score, leagueAvg: mean, gap: m.score - mean, rank, teams: n, notes });
  }

  const sev = (c: NeedCategory): 'high' | 'mid' | null =>
    c.rank >= NEEDS.highRank ? 'high' : c.rank >= NEEDS.midRank ? 'mid' : null;
  const points: NeedPoint[] = categories
    .filter((c) => sev(c) !== null)
    .sort((a, b) => (z[a.key] as number) - (z[b.key] as number) || KEYS.indexOf(a.key) - KEYS.indexOf(b.key))
    .slice(0, NEEDS.maxPoints)
    .map((c) => ({
      ...c,
      severity: sev(c) as 'high' | 'mid',
      text: `${c.label}：${c.rank}位/${c.teams}球団（平均より ${c.gap >= 0 ? '+' : ''}${c.gap.toFixed(1)}）${c.notes.length ? '／' + c.notes.join('・') : ''}`,
    }));
  return { teamId, categories, points };
}
