/**
 * 自動コンバート：シーズン開始時に全球団へ適用する（プレイヤー球団も AI も同じ。通知なし・乱数なし＝決定的）。
 * - 野手：一軍に出られない（スタメンのポジション枠に入れない）好選手を、穴のポジションへ移す。捕手は専門性が高いので対象外（捕手→他、他→捕手ともしない）。
 *   初年度は守備を CONVERT.defensePenalty 下げ、翌シーズン開始時に戻す（潜在値が上限）。コンバート後 batterLockYears は再コンバートしない。
 * - 投手：先発・中継ぎ・抑えの役割を、teamStrength が上がるときだけ入れ替える（ペナルティなし）。
 * - 投手⇔野手はまたがない。支配下のみ対象（育成は一軍に出られない）。
 * 指標は teamStrength（一軍の総合力）。試行は選手配列を差し替えた仮の Team で測る。
 */
import { CONVERT, SEASON } from '../data/balance';
import { calcOverall } from './player';
import type { Batter, BatterPosition, GameState, Pitcher, PitcherRole, Player, Team } from './types';

const FIELD_POSITIONS: readonly BatterPosition[] = ['1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF'];
const ROLES: readonly PitcherRole[] = ['starter', 'reliever', 'closer'];

const BATTER_POSITIONS: readonly BatterPosition[] = ['C', ...FIELD_POSITIONS];

/** 前年のコンバートによる守備低下を戻す（シーズン開始時）。潜在値を超えない */
export function restoreConvertPenalty(team: Team, year: number): Team {
  if (!team.players.some((p) => p.kind === 'batter' && p.converted && p.converted.defensePenalty > 0 && p.converted.year < year)) return team;
  const players = team.players.map((p): Player => {
    if (p.kind !== 'batter' || !p.converted || p.converted.defensePenalty <= 0 || p.converted.year >= year) return p;
    const defense = Math.min(p.potential.defense, p.abilities.defense + p.converted.defensePenalty);
    return { ...p, abilities: { ...p.abilities, defense }, converted: { year: p.converted.year, defensePenalty: 0 } };
  });
  return { ...team, players };
}

function withPlayer(team: Team, next: Player): Team {
  return { ...team, players: team.players.map((p) => (p.id === next.id ? next : p)) };
}

// ---- 高速評価（試行のたびに Team 全体を組み直さない）。選出ルールは season.ts の computeFirstTeam / teamStrength と同じ ----
interface BSlot {
  id: string;
  pos: BatterPosition;
  ov: number;
}
interface PSlot {
  id: string;
  role: PitcherRole;
  ov: number;
}
const cmp = (a: { id: string; ov: number }, b: { id: string; ov: number }): number => b.ov - a.ov || (a.id < b.id ? -1 : 1);
const padAvg = (xs: number[], n: number): number => {
  let s = 0;
  for (let i = 0; i < n; i++) s += xs[i] ?? SEASON.replacementOverall;
  return s / n;
};

/** 打線の総合力平均（各ポジションの最良 → 空きは残りの最良。選手は総合力降順） */
function lineupAvg(bs: readonly BSlot[]): number {
  const used = new Set<string>();
  const ovs: number[] = [];
  for (const pos of BATTER_POSITIONS) {
    const b = bs.find((x) => x.pos === pos && !used.has(x.id));
    if (b) {
      used.add(b.id);
      ovs.push(b.ov);
    }
  }
  for (const b of bs) {
    if (ovs.length >= SEASON.firstTeam.lineup) break;
    if (!used.has(b.id)) {
      used.add(b.id);
      ovs.push(b.ov);
    }
  }
  return padAvg(ovs, SEASON.firstTeam.lineup);
}

/** 投手陣の加重平均（先発 + 救援（上位6+抑え））。ps は総合力降順 */
function staffValue(ps: readonly PSlot[]): number {
  const cfg = SEASON.firstTeam;
  const used = new Set<string>();
  const take = (pool: readonly PSlot[], n: number): PSlot[] => {
    const out: PSlot[] = [];
    for (const p of pool) {
      if (out.length >= n) break;
      if (!used.has(p.id)) {
        used.add(p.id);
        out.push(p);
      }
    }
    return out;
  };
  const rotation = take(ps.filter((p) => p.role === 'starter'), cfg.rotation);
  if (rotation.length < cfg.rotation) rotation.push(...take(ps, cfg.rotation - rotation.length));
  const closer = take(ps.filter((p) => p.role === 'closer'), 1)[0] ?? take(ps, 1)[0];
  const bullpen = take(ps.filter((p) => p.role === 'reliever'), cfg.bullpen);
  if (bullpen.length < cfg.bullpen) bullpen.push(...take(ps, cfg.bullpen - bullpen.length));
  const w = SEASON.strengthWeights;
  const pen = [...bullpen.slice(0, 6), ...(closer ? [closer] : [])].map((p) => p.ov);
  return padAvg(rotation.map((p) => p.ov), cfg.rotation) * w.rotation + padAvg(pen, 7) * w.bullpen;
}

function movedBatter(c: Batter, pos: BatterPosition, year: number): Batter {
  return {
    ...c,
    position: pos,
    abilities: { ...c.abilities, defense: Math.max(1, c.abilities.defense - CONVERT.defensePenalty) },
    converted: { year, defensePenalty: Math.min(CONVERT.defensePenalty, c.abilities.defense - 1) },
  };
}

function convertBatters(team: Team, year: number): Team {
  let cur = team;
  const wL = SEASON.strengthWeights.lineup;
  for (let n = 0; n < CONVERT.maxBatterPerTeam; n++) {
    const regular = cur.players.filter((p): p is Batter => p.kind === 'batter' && p.squad === 'regular');
    const slots: BSlot[] = regular.map((b) => ({ id: b.id, pos: b.position, ov: calcOverall(b) })).sort(cmp);
    const base = lineupAvg(slots);
    const starterAt = new Map<string, BSlot>();
    for (const s of slots) if (!starterAt.has(s.pos)) starterAt.set(s.pos, s);
    const starterIds = new Set([...starterAt.values()].map((s) => s.id));
    // 穴のポジション（スタメンの総合力が低い順。空きは最弱扱い）
    const weak = [...FIELD_POSITIONS]
      .map((pos) => ({ pos, v: starterAt.get(pos)?.ov ?? -1 }))
      .sort((a, b) => a.v - b.v)
      .slice(0, CONVERT.weakPositions);
    const byId = new Map(regular.map((b) => [b.id, b]));
    const cands = slots
      .filter((s) => s.pos !== 'C' && !starterIds.has(s.id))
      .map((s) => byId.get(s.id) as Batter)
      .filter((p) => !p.converted || year - p.converted.year > CONVERT.batterLockYears)
      .slice(0, CONVERT.batterCandidates);
    let best: { b: Batter; gain: number } | null = null;
    for (const c of cands) {
      for (const w of weak) {
        if (w.pos === c.position) continue;
        const moved = movedBatter(c, w.pos, year);
        const trial = slots.map((s) => (s.id === c.id ? { id: s.id, pos: w.pos, ov: calcOverall(moved) } : s)).sort(cmp);
        const gain = (lineupAvg(trial) - base) * wL;
        if (gain > (best?.gain ?? CONVERT.minGainBatter - 1e-9)) best = { b: moved, gain };
      }
    }
    if (!best) break;
    cur = withPlayer(cur, best.b);
  }
  return cur;
}

function convertPitchers(team: Team): Team {
  let cur = team;
  for (let n = 0; n < CONVERT.maxPitcherPerTeam; n++) {
    const regular = cur.players.filter((p): p is Pitcher => p.kind === 'pitcher' && p.squad === 'regular');
    const slots: PSlot[] = regular.map((p) => ({ id: p.id, role: p.pitcherRole, ov: calcOverall(p) })).sort(cmp);
    const base = staffValue(slots);
    let best: { id: string; role: PitcherRole; gain: number } | null = null;
    for (const c of slots.slice(0, CONVERT.pitcherCandidates)) {
      for (const role of ROLES) {
        if (role === c.role) continue;
        const gain = staffValue(slots.map((s) => (s.id === c.id ? { ...s, role } : s))) - base;
        if (gain > (best?.gain ?? CONVERT.minGainPitcher - 1e-9)) best = { id: c.id, role, gain };
      }
    }
    if (!best) break;
    const target = regular.find((p) => p.id === (best as { id: string }).id) as Pitcher;
    cur = withPlayer(cur, { ...target, pitcherRole: best.role });
  }
  return cur;
}

/** 1球団分：守備低下の回復 → 野手のコンバート → 投手の役割変更 */
export function convertTeam(team: Team, year: number): Team {
  return convertPitchers(convertBatters(restoreConvertPenalty(team, year), year));
}

/** 全球団に適用（シーズン開始時。playSeason の最初）。入力は変更しない */
export function applyAutoConvert(state: GameState): GameState {
  return { ...state, teams: state.teams.map((t) => convertTeam(t, state.year)) };
}
