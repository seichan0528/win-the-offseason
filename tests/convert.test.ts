import { describe, expect, it } from 'vitest';
import { CONVERT } from '../src/data/balance';
import { applyAutoConvert, convertTeam } from '../src/sim/convert';
import { calcOverall } from '../src/sim/player';
import { selectFirstTeam, teamStrength } from '../src/sim/season';
import { playSeason } from '../src/sim/year';
import type { Batter, GameState, Pitcher, Team } from '../src/sim/types';
import { newGame } from './helpers';

const TID = 'team-3';
const teamOf = (s: GameState, id = TID): Team => s.teams.find((t) => t.id === id) as Team;

/** 二塁手を最弱にし、控えの遊撃手を強くした球団（遊撃手を2塁へ回せば強くなる） */
function holeTeam(seed: string): { state: GameState; star: Batter } {
  const s = newGame(seed);
  const t = teamOf(s);
  const batters = t.players.filter((p): p is Batter => p.kind === 'batter' && p.squad === 'regular');
  const starters = new Set(selectFirstTeam(t).lineup.map((b) => b.id));
  const star = batters.find((b) => !starters.has(b.id) && b.position !== 'C') as Batter;
  const ss = selectFirstTeam(t).lineup.find((b) => b.position === 'SS') as Batter;
  const players = t.players.map((p) => {
    if (p.kind !== 'batter' || p.squad !== 'regular' || p.position === 'C') return p;
    if (p.id === star.id) return { ...p, position: 'SS' as const, abilities: { contact: 90, power: 90, speed: 80, defense: 95, arm: 80 }, potential: { contact: 90, power: 90, speed: 80, defense: 95, arm: 80 } };
    if (p.id === ss.id) return { ...p, abilities: { contact: 99, power: 99, speed: 99, defense: 99, arm: 99 } };
    if (p.position === '2B' || p.position === 'SS') return { ...p, abilities: { contact: 10, power: 10, speed: 10, defense: 10, arm: 10 } };
    return p;
  });
  return { state: { ...s, teams: s.teams.map((x) => (x.id === TID ? { ...t, players } : x)) }, star: { ...(star as Batter) } };
}

describe('自動コンバート', () => {
  it('埋もれた好選手が穴のポジションへ移り、戦力が上がる。守備は初年度だけ下がる', () => {
    const { state, star } = holeTeam('cv-1');
    const before = teamOf(state);
    const after = teamOf(applyAutoConvert(state));
    const moved = after.players.find((p) => p.id === star.id) as Batter;
    expect(moved.position).toBe('2B');
    expect(moved.abilities.defense).toBe(95 - CONVERT.defensePenalty);
    expect(moved.converted).toEqual({ year: state.year, defensePenalty: CONVERT.defensePenalty });
    expect(selectFirstTeam(after).lineup.some((b) => b.id === star.id)).toBe(true);
    expect(teamStrength(after)).toBeGreaterThan(teamStrength(before));
  });

  it('翌シーズン開始時に守備が戻り、その後2年は再コンバートしない', () => {
    const { state, star } = holeTeam('cv-2');
    const y1 = applyAutoConvert(state);
    const y2 = { ...y1, year: y1.year + 1 };
    const t2 = convertTeam(teamOf(y2), y2.year);
    const p2 = t2.players.find((p) => p.id === star.id) as Batter;
    expect(p2.abilities.defense).toBe(95);
    expect(p2.converted?.defensePenalty).toBe(0);
    expect(p2.position).toBe('2B');
    // ロック期間中は動かさない（2塁が埋まっているので動く理由もないが、位置が変わらないことを確認）
    const t3 = convertTeam(t2, y1.year + CONVERT.batterLockYears);
    expect((t3.players.find((p) => p.id === star.id) as Batter).position).toBe('2B');
  });

  it('捕手は対象外、投手と野手はまたがない', () => {
    for (const seed of ['cv-3', 'cv-4', 'cv-5']) {
      const s = newGame(seed);
      const a = applyAutoConvert(s);
      for (const t of s.teams) {
        const after = teamOf(a, t.id);
        for (const p of t.players) {
          const q = after.players.find((x) => x.id === p.id) as typeof p;
          expect(q.kind).toBe(p.kind);
          if (p.kind === 'batter' && (p.position === 'C' || (q as Batter).position === 'C')) expect((q as Batter).position).toBe(p.position);
          if (p.kind === 'pitcher') expect(q.position).toBe('P');
        }
        expect(teamStrength(after)).toBeGreaterThanOrEqual(teamStrength(t));
      }
    }
  });

  it('投手の役割は強化できるときだけ変わる（ペナルティなし）', () => {
    const s = newGame('cv-6');
    const t = teamOf(s);
    // 最強の投手を中継ぎ、先発を弱くする → 先発へ回る
    const pitchers = t.players.filter((p): p is Pitcher => p.kind === 'pitcher' && p.squad === 'regular').sort((a, b) => calcOverall(b) - calcOverall(a));
    const ace = pitchers[0] as Pitcher;
    const players = t.players.map((p) => {
      if (p.kind !== 'pitcher' || p.squad !== 'regular') return p;
      if (p.id === ace.id) return { ...p, pitcherRole: 'reliever' as const, abilities: { velocity: 99, control: 99, breaking: 99, stamina: 99 } };
      if (p.pitcherRole === 'starter') return { ...p, abilities: { velocity: 20, control: 20, breaking: 20, stamina: 20 } };
      return p;
    });
    const out = convertTeam({ ...t, players }, s.year);
    const moved = out.players.find((p) => p.id === ace.id) as Pitcher;
    expect(moved.pitcherRole).not.toBe('reliever');
    expect(moved.abilities).toEqual({ velocity: 99, control: 99, breaking: 99, stamina: 99 });
  });

  it('決定的で、入力を変更しない。playSeason に組み込まれている', () => {
    const { state } = holeTeam('cv-7');
    const snap = JSON.stringify(state);
    expect(JSON.stringify(applyAutoConvert(state))).toBe(JSON.stringify(applyAutoConvert(state)));
    expect(JSON.stringify(state)).toBe(snap);
    const r = playSeason(state);
    expect(teamOf(r.state).players.some((p) => p.kind === 'batter' && p.converted?.year === state.year)).toBe(true);
    expect(JSON.stringify(playSeason(state).season.final)).toBe(JSON.stringify(r.season.final));
  });
});
