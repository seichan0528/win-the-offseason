import { describe, expect, it } from 'vitest';
import { analyzeTeamNeeds } from '../src/sim/needs';
import type { GameState, Pitcher, Player } from '../src/sim/types';
import { newGame } from './helpers';

const PID = 'team-3';

/** 先発（支配下）の能力を一律にセットした状態を返す */
function withRotation(state: GameState, teamId: string, value: number): GameState {
  return {
    ...state,
    teams: state.teams.map((t) =>
      t.id !== teamId
        ? t
        : {
            ...t,
            players: t.players.map((p): Player =>
              p.kind === 'pitcher' && p.squad === 'regular' && p.pitcherRole === 'starter'
                ? ({
                    ...p,
                    age: 27,
                    abilities: { velocity: value, control: value, breaking: value, stamina: value },
                  } as Pitcher)
                : p,
            ),
          },
    ),
  };
}

describe('analyzeTeamNeeds', () => {
  it('弱い区分が補強ポイントの先頭に出て、強い区分は出ない', () => {
    const s = withRotation(newGame('needs-1'), PID, 20);
    const r = analyzeTeamNeeds(s, PID);
    expect(r.categories).toHaveLength(9);
    const rot = r.categories.find((c) => c.key === 'rotation')!;
    expect(rot.rank).toBe(12);
    expect(rot.gap).toBeLessThan(0);
    expect(r.points[0]?.key).toBe('rotation');
    expect(r.points[0]?.severity).toBe('high');
    expect(r.points.length).toBeLessThanOrEqual(3);
    for (const p of r.points) expect(p.rank).toBeGreaterThanOrEqual(8);
  });

  it('獲得で改善すると補強ポイントから外れる', () => {
    const base = withRotation(newGame('needs-2'), PID, 20);
    expect(analyzeTeamNeeds(base, PID).points.some((p) => p.key === 'rotation')).toBe(true);
    const better = withRotation(base, PID, 95);
    const after = analyzeTeamNeeds(better, PID);
    expect(after.points.some((p) => p.key === 'rotation')).toBe(false);
    expect(after.categories.find((c) => c.key === 'rotation')!.rank).toBe(1);
  });

  it('高齢の主力と控えの薄さがメモに出る', () => {
    const s0 = newGame('needs-3');
    const s: GameState = {
      ...s0,
      teams: s0.teams.map((t) =>
        t.id !== PID
          ? t
          : {
              ...t,
              players: t.players
                .filter((p) => !(p.kind === 'batter' && p.position === 'C' && p.squad === 'regular'))
                .map((p) => (p.kind === 'pitcher' ? { ...p, age: 38 } : p)),
            },
      ),
    };
    const r = analyzeTeamNeeds(s, PID);
    expect(r.categories.find((c) => c.key === 'rotation')!.notes).toContain('主力が高齢');
    expect(r.categories.find((c) => c.key === 'catcher')!.notes).toContain('控えが手薄');
  });

  it('決定的で、入力 state を変更しない', () => {
    const s = newGame('needs-4');
    const snap = JSON.stringify(s);
    const a = analyzeTeamNeeds(s, PID);
    const b = analyzeTeamNeeds(newGame('needs-4'), PID);
    expect(a).toEqual(b);
    expect(JSON.stringify(s)).toBe(snap);
  });

  it('存在しない球団は Error', () => {
    expect(() => analyzeTeamNeeds(newGame('needs-5'), 'nope')).toThrow();
  });
});
