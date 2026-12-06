import { describe, expect, it } from 'vitest';
import { DRAFT_FLOW, POOL_CAP, ROSTER_COMPOSITION, ROSTER_LIMIT } from '../src/data/balance';
import { autoReleasePlayerTeam } from '../src/sim/autoManager';
import { summarizeRoster } from '../src/sim/constraints';
import { capPoolRanks, releasableRoster, releasePlayer } from '../src/sim/contracts';
import { runAutoDraft } from '../src/sim/draftFlow';
import { advanceToDraft, finishFaPhase, finishRelease, offseasonReady } from '../src/sim/offseasonFlow';
import { openFaMarket } from '../src/sim/fa';
import { calcOverall } from '../src/sim/player';
import { generateLeague, startGame } from '../src/sim/team';
import { newGame } from './helpers';
import type { GameState, Player } from '../src/sim/types';

const regs = (s: GameState, id: string): number => summarizeRoster(s.teams.find((t) => t.id === id)!.players).regularCount;

/** 自球団の支配下が70人を超えた戦力外の段階の状態を作る（ドラフトで枠超過した想定） */
function overRelease(): GameState {
  const s0 = advanceToDraft(startGame(generateLeague('over'), 'team-2')).state;
  const drafted = runAutoDraft(s0).state;
  const mine = drafted.teams.find((t) => t.id === drafted.playerTeamId)!;
  const regular = mine.players.filter((p) => p.squad === 'regular');
  const need = ROSTER_LIMIT + 3 - regular.length;
  const fill: Player[] = regular.slice(0, Math.max(0, need)).map((p, i) => ({ ...p, id: `ov${i}`, draftYear: undefined }));
  return { ...drafted, teams: drafted.teams.map((t) => (t.id === mine.id ? { ...t, players: [...t.players, ...fill] } : t)) };
}

describe('ドラフト後の支配下超過（70人超）', () => {
  it('開始時の支配下は全球団 60〜67人（ランダム）。球団ごとに人数が異なる', () => {
    const g = newGame('start-size');
    const counts = g.teams.map((t) => regs(g, t.id));
    for (const n of counts) {
      expect(n).toBeGreaterThanOrEqual(ROSTER_COMPOSITION.startRegularMin);
      expect(n).toBeLessThanOrEqual(ROSTER_COMPOSITION.startRegularMax);
    }
    expect(new Set(counts).size).toBeGreaterThan(2);
  });
  it('ドラフトでは70人を超えて指名できる（上限は DRAFT_FLOW.rosterLimit）', () => {
    let over = 0;
    for (const seed of ['a', 'b', 'c']) {
      const d = runAutoDraft(advanceToDraft(startGame(generateLeague(seed), 'team-1')).state).state;
      for (const t of d.teams) {
        const n = regs(d, t.id);
        expect(n).toBeLessThanOrEqual(DRAFT_FLOW.rosterLimit);
        if (n > ROSTER_LIMIT) over++;
      }
    }
    expect(DRAFT_FLOW.rosterLimit).toBeGreaterThan(ROSTER_LIMIT);
    expect(over).toBeGreaterThan(0);
  });
  it('自球団が70人超だと finishRelease は進めず、blockers に人数つきの理由が出る', () => {
    const s = overRelease();
    const n = regs(s, s.playerTeamId);
    expect(n).toBeGreaterThan(ROSTER_LIMIT);
    const r = finishRelease(s, {});
    expect(r.ok).toBe(false);
    expect(r.state).toBe(s);
    expect(r.state.phase).toBe('release');
    const b = offseasonReady(s).blockers[0]!;
    expect(b.step).toBe('release');
    expect(b.message).toBe(`支配下が${n}人です。70人以下になるまで戦力外にしてください`);
  });
  it('戦力外で70人以下にすれば進める。AI 球団は自動で70人以下に調整される', () => {
    let s = overRelease();
    while (regs(s, s.playerTeamId) > ROSTER_LIMIT) {
      const victim = releasableRoster(s).find((e) => e.player.squad === 'regular')!;
      const r = releasePlayer(s, victim.player.id);
      expect(r.ok).toBe(true);
      s = r.state;
    }
    expect(offseasonReady(s).blockers[0]!.message).toContain('戦力外の選択を締め切って');
    const f = finishRelease(s, {});
    expect(f.ok).not.toBe(false);
    expect(f.state.phase).toBe('fa');
    for (const t of f.state.teams) expect(regs(f.state, t.id)).toBeLessThanOrEqual(ROSTER_LIMIT);
  });
  it('おまかせなら自球団も自動で70人以下になる', () => {
    const s = overRelease();
    expect(regs(autoReleasePlayerTeam(s), s.playerTeamId)).toBeLessThanOrEqual(ROSTER_LIMIT);
    const f = finishRelease(s, { autoPlayerTeam: true });
    expect(f.state.phase).toBe('fa');
    expect(regs(f.state, s.playerTeamId)).toBeLessThanOrEqual(ROSTER_LIMIT);
  });
});

describe('自由契約プールのA・B人数（POOL_CAP）と FA 宣言の投手', () => {
  const ab = (s: GameState): [number, number] => {
    let a = 0;
    let b = 0;
    for (const e of s.freeAgentPool) {
      const o = calcOverall(e.player);
      if (o >= 85) continue;
      if (o >= 75) a++;
      else if (o >= 65) b++;
    }
    return [a, b];
  };
  it('開始時のプールは A 1〜2人・B 2〜3人。戦力外の段階・FA後も上限内', () => {
    for (const seed of ['p1', 'p2', 'p3', 'p4']) {
      const g = startGame(generateLeague(seed), 'team-3');
      let [a, b] = ab(g);
      expect(a).toBeGreaterThanOrEqual(POOL_CAP.start.a[0]);
      expect(a).toBeLessThanOrEqual(POOL_CAP.start.a[1]);
      expect(b).toBeGreaterThanOrEqual(POOL_CAP.start.b[0]);
      expect(b).toBeLessThanOrEqual(POOL_CAP.start.b[1]);
      const rel = finishRelease(runAutoDraft(advanceToDraft(g).state).state, { autoPlayerTeam: true }).state;
      [a, b] = ab(rel);
      expect(a).toBeLessThanOrEqual(POOL_CAP.start.a[1]);
      expect(b).toBeLessThanOrEqual(POOL_CAP.start.b[1]);
      const fa = finishFaPhase(openFaMarket(rel, { autoPlayerTeam: true }), { autoPlayerTeam: true }).state;
      [a, b] = ab(fa);
      expect(a).toBeLessThanOrEqual(POOL_CAP.start.a[1]);
      expect(b).toBeLessThanOrEqual(POOL_CAP.start.b[1]);
    }
  });
  it('capPoolRanks：A・Bを大量に入れても上限まで減る（あふれた分は AI が拾うか引退）。再現性あり', () => {
    const g = startGame(generateLeague('cap'), 'team-3');
    const extra = Array.from({ length: 8 }, (_, i) => ({ ...g.freeAgentPool[0]!, player: { ...g.freeAgentPool[0]!.player, id: `cp${i}` } }));
    const big: GameState = { ...g, freeAgentPool: [...g.freeAgentPool, ...extra] };
    const r = capPoolRanks(big);
    const [a, b] = ab(r.state);
    expect(a + b).toBeLessThanOrEqual(POOL_CAP.start.a[1] + POOL_CAP.start.b[1]);
    expect(JSON.stringify(capPoolRanks(big).state)).toBe(JSON.stringify(r.state));
  });
  it('FA 宣言者の約半数は投手で、質の良い投手（総合力70以上）が含まれる（開始時・通常年）', () => {
    let pit = 0;
    let all = 0;
    let good = 0;
    for (const seed of ['f1', 'f2', 'f3', 'f4', 'f5', 'f6']) {
      const g = startGame(generateLeague(seed), 'team-3');
      const open = (s: GameState) => openFaMarket(s).fa!.entries;
      for (const e of open(g)) {
        all++;
        if (e.player.kind === 'pitcher') {
          pit++;
          if (calcOverall(e.player) >= 70) good++;
        }
      }
    }
    expect(pit / all).toBeGreaterThanOrEqual(0.4);
    expect(pit / all).toBeLessThanOrEqual(0.75);
    expect(good).toBeGreaterThan(0);
  });
});
