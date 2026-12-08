import { describe, expect, it } from 'vitest';
import { analyzeTeamNeeds } from '../src/sim/needs';
import type { Batter, GameState, Pitcher, Player } from '../src/sim/types';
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
    expect(r.categories).toHaveLength(4);
    const rot = r.categories.find((c) => c.key === 'pitcher')!;
    expect(rot.rank).toBe(6);
    expect(rot.gap).toBeLessThan(0);
    expect(r.points[0]?.key).toBe('pitcher');
    expect(r.points[0]?.severity).toBe('high');
    for (const p of r.points) expect(p.rank).toBeGreaterThanOrEqual(4);
  });

  it('獲得で改善すると補強ポイントから外れる', () => {
    const base = withRotation(newGame('needs-2'), PID, 20);
    expect(analyzeTeamNeeds(base, PID).points.some((p) => p.key === 'pitcher')).toBe(true);
    const better = withRotation(base, PID, 95);
    const after = analyzeTeamNeeds(better, PID);
    expect(after.points.some((p) => p.key === 'pitcher')).toBe(false);
    expect(after.categories.find((c) => c.key === 'pitcher')!.rank).toBe(1);
  });

  it('同一リーグの6球団で比較し、5位以下は high・4位は mid、3位以上は出ない', () => {
    const s = newGame('needs-3');
    const r = analyzeTeamNeeds(s, PID);
    for (const c of r.categories) expect(c.teams).toBe(6);
    for (const p of r.points) {
      expect(p.rank).toBeGreaterThanOrEqual(4);
      expect(p.severity).toBe(p.rank >= 5 ? 'high' : 'mid');
      expect(p.text).toBe(`${p.label} ${p.rank}位`);
    }
  });

  it('赤は全部出し、橙は赤と合わせて2件に満たないときだけ足す', () => {
    for (const seed of ['n-a', 'n-b', 'n-c', 'n-d', 'n-e', 'n-f', 'n-g', 'n-h']) {
      const r = analyzeTeamNeeds(newGame(seed), PID);
      const highs = r.categories.filter((c) => c.rank >= 5).length;
      const mids = r.categories.filter((c) => c.rank === 4).length;
      expect(r.points.filter((p) => p.severity === 'high')).toHaveLength(highs);
      expect(r.points.filter((p) => p.severity === 'mid')).toHaveLength(Math.min(mids, Math.max(0, 2 - highs)));
      // 赤が先、橙が後
      const sevs = r.points.map((p) => p.severity);
      expect(sevs).toEqual([...sevs].sort((a, b) => (a === b ? 0 : a === 'high' ? -1 : 1)));
    }
  });

  it('4区分すべて赤なら4件出る', () => {
    let s = newGame('needs-all');
    s = {
      ...s,
      teams: s.teams.map((t) =>
        t.id !== PID
          ? t
          : {
              ...t,
              players: t.players.map((p): Player =>
                p.kind === 'pitcher'
                  ? ({ ...p, age: 27, abilities: { velocity: 5, control: 5, breaking: 5, stamina: 5 } } as Pitcher)
                  : ({ ...p, age: 27, abilities: { contact: 5, power: 5, speed: 5, defense: 5, arm: 5 } } as Batter),
              ),
            },
      ),
    };
    const r = analyzeTeamNeeds(s, PID);
    expect(r.categories.every((c) => c.rank >= 5)).toBe(true);
    expect(r.points).toHaveLength(4);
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
