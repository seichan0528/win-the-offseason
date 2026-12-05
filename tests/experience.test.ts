import { describe, expect, it } from 'vitest';
import { POSTSEASON_EXP, SEASON } from '../src/data/balance';

/** 経験補正は既定で停止中なので、補正を検証するテストの中だけ有効にする */
function withEnabled<T>(f: () => T): T {
  const cfg = POSTSEASON_EXP as unknown as { enabled: boolean };
  const old = cfg.enabled;
  cfg.enabled = true;
  try {
    return f();
  } finally {
    cfg.enabled = old;
  }
}

import { applyPostseasonExperience, experienceEdge, experienceLabel, experienceMap, postseasonExperience, teamExperience } from '../src/sim/experience';
import { playSeries, simulatePostseason } from '../src/sim/postseason';
import { cloneRng, createRng } from '../src/sim/rng';
import { simulateSeason, teamStrength } from '../src/sim/season';
import { formerStarsOf } from '../src/sim/team';
import { playSeason } from '../src/sim/year';
import { newGame } from './helpers';
import type { GameState, PostseasonResult, Team } from '../src/sim/types';

const g = newGame('exp');
const me = (s: GameState) => s.teams.find((t) => t.id === s.playerTeamId)!;

describe('短期決戦の経験（開始時）', () => {
  it('強豪ほど経験値が高く、プレイヤー球団は低い。流出した元主力は高い経験を持っていく', () => {
    for (const seed of ['e1', 'e2', 'e3']) {
      const s = newGame(seed);
      const rivals = s.teams.filter((t) => t.id !== s.playerTeamId).sort((a, b) => teamStrength(b) - teamStrength(a));
      const top = rivals.slice(0, 3).reduce((x, t) => x + teamExperience(t), 0) / 3;
      const low = rivals.slice(-3).reduce((x, t) => x + teamExperience(t), 0) / 3;
      expect(top).toBeGreaterThan(low);
      expect(teamExperience(me(s))).toBeLessThan(low);
      for (const f of formerStarsOf(s, s.playerTeamId)) expect(f.player.postseasonExp).toBeGreaterThanOrEqual(POSTSEASON_EXP.start.exStars.min);
    }
  });
  it('postseasonExperience：値とラベル（豊富／普通／不足）', () => {
    const r = postseasonExperience(g, g.playerTeamId);
    expect(r.value).toBe(teamExperience(me(g)));
    expect(r.label).toBe('不足');
    expect(experienceLabel(POSTSEASON_EXP.labelHigh)).toBe('豊富');
    expect(experienceLabel(POSTSEASON_EXP.labelMid)).toBe('普通');
    expect(postseasonExperience(g, 'zzz')).toEqual({ value: 0, label: '不足', enabled: false });
  });
});

describe('経験値の増減', () => {
  const season = simulateSeason(g.teams, 1, createRng('ps'));
  const post = simulatePostseason(season, cloneRng(createRng('ps2')), experienceMap(g.teams));
  it('出場球団の一軍メンバーは到達段階に応じて増え（上限あり）、出場しない球団は減る。入力は不変', () => {
    const snap = JSON.stringify(g);
    const next = applyPostseasonExperience(g.teams, post);
    expect(JSON.stringify(g)).toBe(snap);
    const champ = next.find((t) => t.id === post.champion)!;
    const champBefore = g.teams.find((t) => t.id === post.champion)!;
    expect(teamExperience(champ)).toBeGreaterThan(teamExperience(champBefore));
    const inCs = new Set(Object.values(post.csTeams).flat());
    for (const t of next) {
      const before = g.teams.find((x) => x.id === t.id)!;
      if (!inCs.has(t.id)) {
        expect(teamExperience(t)).toBeLessThanOrEqual(teamExperience(before) + 1e-9);
        for (const p of t.players) expect(p.postseasonExp ?? 0).toBeLessThanOrEqual(before.players.find((x) => x.id === p.id)!.postseasonExp ?? 0);
      }
      for (const p of t.players) expect(p.postseasonExp ?? 0).toBeLessThanOrEqual(POSTSEASON_EXP.cap);
    }
    // 日本一の一軍メンバーは gain.champion ぶん増える（上限まで）
    const core = champ.players.filter((p) => (p.postseasonExp ?? 0) > (champBefore.players.find((x) => x.id === p.id)!.postseasonExp ?? 0));
    expect(core.length).toBeGreaterThan(10);
  });
  it('経験は選手に残る：移籍しても保持される', () => {
    const next = applyPostseasonExperience(g.teams, post);
    const champ = next.find((t) => t.id === post.champion)!;
    const star = champ.players.find((p) => (p.postseasonExp ?? 0) > 3)!;
    const moved: Team[] = next.map((t) => (t.id === champ.id ? { ...t, players: t.players.filter((p) => p.id !== star.id) } : t.id === g.playerTeamId ? { ...t, players: [...t.players, star] } : t));
    expect(moved.find((t) => t.id === g.playerTeamId)!.players.find((p) => p.id === star.id)!.postseasonExp).toBe(star.postseasonExp);
  });
  it('playSeason でポストシーズン後に経験値が更新される。再現性がある', () => {
    const a = playSeason(g);
    expect(playSeason(g)).toEqual(a);
    const champ = a.postseason.champion;
    expect(teamExperience(a.state.teams.find((t) => t.id === champ)!)).toBeGreaterThan(teamExperience(g.teams.find((t) => t.id === champ)!));
  });
});

describe('短期決戦の補正', () => {
  it('停止中（既定）は補正なし：experienceEdge は0、経験を渡しても勝敗に影響しない。経験値の更新は続く', () => {
    expect(POSTSEASON_EXP.enabled).toBe(false);
    expect(experienceEdge(10, 0)).toBe(0);
    expect(postseasonExperience(g, g.playerTeamId).enabled).toBe(false);
    const season = simulateSeason(g.teams, 1, createRng('off'));
    const exp = experienceMap(g.teams);
    const withExp = simulatePostseason(season, createRng('r2'), exp);
    const without = simulatePostseason(season, createRng('r2'));
    expect(withExp.champion).toBe(without.champion);
    expect(withExp.japanSeries.experienceEdge).toBeUndefined();
    const a = playSeason(g);
    expect(teamExperience(a.state.teams.find((t) => t.id === a.postseason.champion)!)).toBeGreaterThan(teamExperience(g.teams.find((t) => t.id === a.postseason.champion)!));
  });
  it('同じ戦力なら、経験の多い側が勝ち越しやすい（補正は最大 maxEdge。有効にしたとき）', () => withEnabled(() => {
    const strength = { A: 60, B: 60 };
    const edge = experienceEdge(10, 0);
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThanOrEqual(POSTSEASON_EXP.maxEdge);
    expect(experienceEdge(100, 0)).toBe(POSTSEASON_EXP.maxEdge);
    expect(experienceEdge(0, 100)).toBe(-POSTSEASON_EXP.maxEdge);
    const rng = createRng('series');
    let withExp = 0;
    let without = 0;
    for (let i = 0; i < 4000; i++) {
      if (playSeries(rng, 'A', 'B', strength, 4, 0, edge).winner === 'A') withExp++;
      if (playSeries(rng, 'A', 'B', strength, 4, 0, 0).winner === 'A') without++;
    }
    expect(withExp / 4000).toBeGreaterThan(without / 4000 + 0.04);
    expect(Math.abs(without / 4000 - 0.5)).toBeLessThan(0.04);
    expect(playSeries(createRng('x'), 'A', 'B', strength, 4, 0, edge).experienceEdge).toBe(edge);
  }));
  it('補正は短期決戦だけ：ペナントレースは経験に関係なく同じ結果。経験を渡さなければ従来どおり', () => withEnabled(() => {
    const boosted = g.teams.map((t) => ({ ...t, players: t.players.map((p) => ({ ...p, postseasonExp: 12 })) }));
    expect(simulateSeason(boosted, 1, createRng('same')).final).toEqual(simulateSeason(g.teams, 1, createRng('same')).final);
    const season = simulateSeason(g.teams, 1, createRng('ps'));
    const none: PostseasonResult = simulatePostseason(season, createRng('r'));
    expect(none.experience).toBeUndefined();
    expect(simulatePostseason(season, createRng('r'))).toEqual(none);
    const exp = experienceMap(g.teams);
    const withExp = simulatePostseason(season, createRng('r'), exp);
    expect(withExp.experience).toBeDefined();
    expect(simulatePostseason(season, createRng('r'), exp)).toEqual(withExp);
    expect(SEASON.games).toBe(143);
  }));
});
