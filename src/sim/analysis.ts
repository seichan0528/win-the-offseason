/**
 * シーズンのまとめ用：負けた原因の分析。部門別（打率・本塁打・先発防御率・救援防御率・守備・戦力値）のリーグ内順位と平均との差、
 * 主な要因の短いテキスト候補、元主力（他球団へ流出した選手）の活躍を返す。UI はこれを表示する。
 */
import { selectFirstTeam, teamStrength } from './season';
import { formerStarsOf, type FormerStar } from './team';
import type { PreHistoryEntry, BattingLine, GameState, LeagueId, PitchingLine, SeasonResult, StandingRow, Team } from './types';

export type DepartmentKey = 'batting' | 'power' | 'rotation' | 'bullpen' | 'defense' | 'strength';

export interface DepartmentStat {
  key: DepartmentKey;
  label: string;
  /** 自球団の値（打率・防御率など。strength は戦力値） */
  value: number;
  /** リーグ平均（自球団を含む6球団） */
  leagueAvg: number;
  /** value - leagueAvg（防御率は小さいほど良いので、良い＝負） */
  diff: number;
  /** リーグ内順位（1が最良） */
  rank: number;
  /** リーグの球団数 */
  teams: number;
  /** 表示用の短い文（例：先発の防御率 4.52（リーグ平均 3.80、6位/6球団）） */
  text: string;
}

export interface FormerStarNote {
  star: FormerStar;
  /** 例：打率.285 18本塁打 / 防御率2.85 12勝 */
  line: string;
  /** 移籍先で主力として活躍しているか */
  active: boolean;
}

export interface SeasonAnalysis {
  teamId: string;
  rank: number;
  wins: number;
  losses: number;
  pct: number;
  gamesBehind: number;
  departments: DepartmentStat[];
  /** 主な要因（深刻な順）。リーグ最下位・最下位に近い部門と、元主力の活躍 */
  causes: string[];
  formerStars: FormerStarNote[];
  /** 球団史の流れ（開始時のまとめのみ。例：2年前は日本一 → 同年オフに主力が流出 → 前年は最下位）。通常のシーズン後は null */
  story: string | null;
  history: PreHistoryEntry[];
}

type SeasonLike = {
  batting: Record<string, BattingLine>;
  pitching: Record<string, PitchingLine>;
  final: readonly StandingRow[];
};

const f2 = (v: number): string => v.toFixed(2);
const fAvg = (v: number): string => v.toFixed(3).replace(/^0/, '');

interface TeamNumbers {
  batting: number;
  power: number;
  rotation: number;
  bullpen: number;
  defense: number;
  strength: number;
}

function numbersOf(team: Team, s: SeasonLike): TeamNumbers {
  let ab = 0;
  let hits = 0;
  let hr = 0;
  let sIp = 0;
  let sEra = 0;
  let rIp = 0;
  let rEra = 0;
  for (const p of team.players) {
    const b = s.batting[p.id];
    if (b) {
      ab += b.ab;
      hits += b.hits;
      hr += b.hr;
    }
    const q = s.pitching[p.id];
    if (q) {
      if (q.gamesStarted > 0) {
        sIp += q.ip;
        sEra += q.era * q.ip;
      } else {
        rIp += q.ip;
        rEra += q.era * q.ip;
      }
    }
  }
  const lineup = selectFirstTeam(team).lineup;
  const defense = lineup.length ? lineup.reduce((a, b) => a + b.abilities.defense, 0) / lineup.length : 0;
  return {
    batting: ab ? hits / ab : 0,
    power: hr,
    rotation: sIp ? sEra / sIp : 0,
    bullpen: rIp ? rEra / rIp : 0,
    defense,
    strength: teamStrength(team),
  };
}

const DEPT: Record<DepartmentKey, { label: string; lowerIsBetter: boolean; fmt: (v: number) => string; weak: string }> = {
  batting: { label: '打率', lowerIsBetter: false, fmt: fAvg, weak: '打線の打率が低い（得点力不足）' },
  power: { label: '本塁打', lowerIsBetter: false, fmt: (v) => `${Math.round(v)}本`, weak: '長打力不足（本塁打が少ない）' },
  rotation: { label: '先発の防御率', lowerIsBetter: true, fmt: f2, weak: '先発投手陣の防御率が悪い' },
  bullpen: { label: '救援の防御率', lowerIsBetter: true, fmt: f2, weak: '救援陣が打ち込まれている' },
  defense: { label: '守備力', lowerIsBetter: false, fmt: (v) => v.toFixed(1), weak: '守備力が低い' },
  strength: { label: '戦力値', lowerIsBetter: false, fmt: (v) => v.toFixed(1), weak: '総合的な戦力が不足している' },
};

/**
 * 自球団（teamId 省略時はプレイヤー球団）のシーズン分析。season 省略時は state.lastSeasonStats / lastSeasonRecords
 * （開始時は生成された前年成績）を使う。比較対象は同じリーグの球団。
 */
export function analyzeSeason(state: GameState, opts: { teamId?: string; season?: SeasonResult } = {}): SeasonAnalysis {
  const teamId = opts.teamId ?? state.playerTeamId;
  const s: SeasonLike = opts.season ?? { batting: state.lastSeasonStats.batting, pitching: state.lastSeasonStats.pitching, final: state.lastSeasonRecords };
  const me = state.teams.find((t) => t.id === teamId)!;
  const league: LeagueId = me.league;
  const peers = state.teams.filter((t) => t.league === league);
  const nums = new Map(peers.map((t) => [t.id, numbersOf(t, s)] as const));
  const mine = nums.get(teamId)!;
  const departments: DepartmentStat[] = (Object.keys(DEPT) as DepartmentKey[]).map((key) => {
    const d = DEPT[key];
    const vals = peers.map((t) => nums.get(t.id)![key]);
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    const v = mine[key];
    const rank = 1 + vals.filter((x) => (d.lowerIsBetter ? x < v : x > v)).length;
    return {
      key,
      label: d.label,
      value: v,
      leagueAvg: avg,
      diff: v - avg,
      rank,
      teams: peers.length,
      text: `${d.label} ${d.fmt(v)}（リーグ平均 ${d.fmt(avg)}、${rank}位/${peers.length}球団）`,
    };
  });
  const row = s.final.find((r) => r.teamId === teamId);
  const causes = [...departments]
    .filter((d) => d.rank >= d.teams - 1 && d.rank >= 2)
    .sort((a, b) => b.rank - a.rank || a.diff / (Math.abs(a.leagueAvg) || 1) - b.diff / (Math.abs(b.leagueAvg) || 1))
    .map((d) => `${DEPT[d.key].weak}：${d.text}${d.rank === d.teams ? '＝リーグ最下位' : ''}`);
  const formerStars: FormerStarNote[] = formerStarsOf(state, teamId).map((star) => {
    const b = s.batting[star.player.id];
    const q = s.pitching[star.player.id];
    const name = `${star.player.name.family}${star.player.name.given}`;
    let line = '出場なし';
    let active = false;
    if (b) {
      line = `打率${fAvg(b.avg)} ${b.hr}本塁打 ${b.rbi}打点`;
      active = b.avg >= 0.27 || b.hr >= 20;
    } else if (q) {
      line = `防御率${f2(q.era)} ${q.wins}勝${q.losses}敗${q.saves ? ` ${q.saves}S` : ''}`;
      active = q.era <= 3.5 || q.wins >= 10 || q.saves >= 25;
    }
    if (active) causes.push(`流出した元主力 ${name}（現${state.teams.find((t) => t.id === star.currentTeamId)?.name ?? star.currentTeamId}）が移籍先で活躍（${line}）`);
    return { star, line, active };
  });
  let story: string | null = null;
  if (teamId === state.playerTeamId && state.owner.history.length === 0 && state.preHistory.length >= 2) {
    const [a, b] = state.preHistory as [PreHistoryEntry, PreHistoryEntry, ...PreHistoryEntry[]];
    const names = formerStars.filter((f) => f.star.departedYear === a.year).map((f) => `${f.star.player.name.family}${f.star.player.name.given}`);
    story = `${-a.year + 1}年前は${a.champion ? '日本一' : `${a.rank}位`}（${a.wins}勝）。同年オフに主力が流出${names.length ? `（${names.join('、')}ら）` : ''}し、代わりの選手が台頭せず、前年は${b.rank}位（${b.wins}勝${b.losses}敗）に沈んだ。`;
  }
  return {
    teamId,
    rank: row?.rank ?? 0,
    wins: row?.wins ?? 0,
    losses: row?.losses ?? 0,
    pct: row?.pct ?? 0,
    gamesBehind: row?.gamesBehind ?? 0,
    departments,
    causes: story ? [story, ...causes] : causes,
    formerStars,
    story,
    history: state.preHistory,
  };
}
