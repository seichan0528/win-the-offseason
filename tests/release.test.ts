import { describe, expect, it } from 'vitest';
import { CONTRACTS, ROSTER_LIMIT } from '../src/data/balance';
import { summarizeRoster, teamBudget, validateTeam } from '../src/sim/constraints';
import { moveToPool, offseasonPenalties, releasePenalty, releasePlayer } from '../src/sim/contracts';
import { aiReleaseCandidates, advanceToRelease, finishRelease, finishRelease2 } from '../src/sim/offseasonFlow';
import { playSeason } from '../src/sim/year';
import { autoOffseason, newGame } from './helpers';
import type { GameState, Player } from '../src/sim/types';

const g0 = newGame('rel');
const team = (s: GameState, id: string) => s.teams.find((t) => t.id === id)!;

/** 指定チームの選手を差し替えた state */
const patch = (s: GameState, teamId: string, f: (p: Player, i: number) => Player): GameState => ({
  ...s,
  teams: s.teams.map((t) => (t.id === teamId ? { ...t, players: t.players.map(f) } : t)),
});

describe('違約金（契約が残っている選手を戦力外にした場合）', () => {
  const s0 = advanceToRelease(g0).state; // 開始時：契約は消化されない
  const mine = team(s0, s0.playerTeamId);
  const multi = mine.players.find((p) => p.squad === 'regular' && p.contract.yearsLeft >= 2)!;

  it('残り契約年数ぶんの年俸（今季分は含まない）が一括で、翌シーズンの使える予算から引かれる', () => {
    const info = releasePenalty(s0, multi.id)!;
    expect(info.years).toBe(multi.contract.yearsLeft);
    expect(info.total).toBe(Math.round(multi.contract.salary * CONTRACTS.releasePenaltyRatio) * multi.contract.yearsLeft);
    const budget0 = teamBudget(mine);
    const r = releasePlayer(s0, multi.id);
    expect(r.ok).toBe(true);
    expect(r.penalty).toEqual(info);
    const after = team(r.state, s0.playerTeamId);
    expect(teamBudget(after)).toBe(budget0 - info.total);
    expect(after.budget).toBe(mine.budget); // 予算本体は変えず、違約金として別管理
    expect(after.deadMoney).toHaveLength(1);
    expect(after.deadMoney[0]).toMatchObject({ playerId: multi.id, annual: info.total, yearsLeft: 1, releasedYear: s0.year });
    const pen = offseasonPenalties(r.state);
    expect(pen.items).toHaveLength(1);
    expect(pen.newTotal).toBe(info.total);
    expect(pen.currentAnnual).toBe(info.total);
    // 年俸総額の検証は使える予算で行われる（constraints と矛盾しない）
    expect(validateTeam(after).some((v) => v.code === 'payroll_over')).toBe(
      summarizeRoster(after.players).payroll > teamBudget(after),
    );
  });
  it('契約満了（残り0年）の選手を切っても違約金なし', () => {
    const exp = { ...mine.players.find((p) => p.squad === 'regular')!, contract: { salary: 1000, yearsLeft: 0 } };
    const st = patch(s0, s0.playerTeamId, (p) => (p.id === exp.id ? exp : p));
    expect(releasePenalty(st, exp.id)).toMatchObject({ total: 0, annual: 0 });
    const r = releasePlayer(st, exp.id);
    expect(team(r.state, s0.playerTeamId).deadMoney).toEqual([]);
    expect(offseasonPenalties(r.state).newTotal).toBe(0);
  });
  it('違約金は翌シーズンを終えると消える。選手がいなければ null', () => {
    const r = releasePlayer(autoOffseason(g0), 'x');
    expect(r.ok).toBe(false);
    expect(releasePenalty(g0, 'zzz')).toBeNull();
    const s1 = autoOffseason(g0);
    const victim = team(s1, s1.playerTeamId).players.find((p) => p.squad === 'regular' && p.contract.yearsLeft >= 2)!;
    const before = team(s1, s1.playerTeamId).deadMoney.length;
    const released = releasePlayer(s1, victim.id).state;
    expect(team(released, s1.playerTeamId).deadMoney).toHaveLength(before + 1);
    const y = playSeason(released);
    const next = advanceToRelease(y.state).state;
    expect(team(next, s1.playerTeamId).deadMoney).toEqual([]);
    expect(teamBudget(team(next, s1.playerTeamId))).toBe(team(next, s1.playerTeamId).budget);
  });
  it('moveToPool は AI 球団にも同じ違約金を課す', () => {
    const ai = s0.teams.find((t) => t.id !== s0.playerTeamId)!;
    const p = ai.players.find((x) => x.contract.yearsLeft >= 2)!;
    const r = moveToPool(s0, ai.id, p);
    expect(team(r.state, ai.id).deadMoney[0]!.annual).toBe(r.penalty.total);
    expect(r.state.freeAgentPool.some((e) => e.player.id === p.id)).toBe(true);
  });
});

describe('AI の戦力外（契約が残っている選手も対象）', () => {
  const s0 = advanceToRelease(g0).state;
  const ai = s0.teams.find((t) => t.id !== s0.playerTeamId)!;
  const regs = ai.players.filter((p) => p.squad === 'regular');
  const weak = (p: Player, salary: number, yearsLeft: number): Player => {
    const w = JSON.parse(JSON.stringify(p)) as Player;
    w.age = 33;
    if (w.kind === 'batter') for (const k of Object.keys(w.abilities) as (keyof typeof w.abilities)[]) w.abilities[k] = 1;
    else for (const k of Object.keys(w.abilities) as (keyof typeof w.abilities)[]) w.abilities[k] = 1;
    w.contract = { salary, yearsLeft };
    w.draftYear = undefined;
    return w;
  };
  it('第一次：評価の低いベテランは契約が残っていても切る。違約金が高額な長期契約は切りにくい。新人保護中は切らない', () => {
    const cheap = weak(regs[0]!, 500, 2); // 違約金 1000
    const costly = weak(regs[1]!, 6000, 3); // 違約金 18000 > maxPenalty
    const rookie = { ...weak(regs[2]!, 500, 2), draftYear: s0.year };
    const st = patch(s0, ai.id, (p) => (p.id === cheap.id ? cheap : p.id === costly.id ? costly : p.id === rookie.id ? rookie : p));
    const ids = aiReleaseCandidates(st, ai.id, 'first').map((p) => p.id);
    expect(ids).toContain(cheap.id);
    expect(ids).not.toContain(costly.id);
    expect(ids).not.toContain(rookie.id);
    const r = finishRelease(st, {});
    expect(r.state.phase).toBe('draft');
    expect(r.released.some((e) => e.player.id === cheap.id && e.fromTeamId === ai.id)).toBe(true);
    // 切った分の違約金が AI 球団の使える予算から引かれる
    expect(team(r.state, ai.id).deadMoney.some((d) => d.playerId === cheap.id && d.annual === 1000)).toBe(true);
  });
  it('第二次：ドラフトで支配下が rosterTarget を超えた球団だけが追加で切る（最大 maxSecond 人）。不要なら0人', () => {
    const base: GameState = { ...s0, phase: 'release2' };
    const none = finishRelease2(base, {});
    expect(none.state.phase).toBe('fa');
    for (const t of none.state.teams) expect(summarizeRoster(t.players).regularCount).toBeLessThanOrEqual(Math.max(CONTRACTS.aiCut.rosterTarget, summarizeRoster(team(base, t.id).players).regularCount));
    // 70人に満たす
    const fill = regs.slice(0, ROSTER_LIMIT - regs.length).map((p, i) => ({ ...p, id: `x${i}`, contract: { salary: 500, yearsLeft: 1 } }));
    const full: GameState = { ...base, teams: base.teams.map((t) => (t.id === ai.id ? { ...t, players: [...t.players, ...fill] } : t)) };
    expect(summarizeRoster(team(full, ai.id).players).regularCount).toBe(ROSTER_LIMIT);
    const r = finishRelease2(full, {});
    const left = summarizeRoster(team(r.state, ai.id).players).regularCount;
    expect(left).toBeLessThan(ROSTER_LIMIT);
    expect(left).toBeGreaterThanOrEqual(ROSTER_LIMIT - CONTRACTS.aiCut.maxSecond);
    expect(r.released.every((e) => e.fromTeamId === ai.id)).toBe(true);
    // 切った選手はその年の自由契約プールに入る
    for (const e of r.released) expect(r.state.freeAgentPool.some((x) => x.player.id === e.player.id)).toBe(true);
  });
  it('第一次・第二次とも、プレイヤー球団は手動なら0人で完了できる', () => {
    const rel = finishRelease(s0, {});
    expect(rel.released.every((e) => e.fromTeamId !== s0.playerTeamId)).toBe(true);
    const r2 = finishRelease2({ ...s0, phase: 'release2' }, {});
    expect(r2.released.every((e) => e.fromTeamId !== s0.playerTeamId)).toBe(true);
  });
  it('10年回しても AI 球団の支配下が極端に減らない（戦力外が多すぎない）', () => {
    let s = autoOffseason(g0);
    // 実装済みの全自動で回す
    for (let i = 0; i < 10; i++) {
      const y = playSeason(s);
      s = autoOffseasonFrom(y.state, y.season);
    }
    // プレイヤー球団（低予算）は含めない。AI 球団は支配下が50人を割らない
    for (const t of s.teams) if (t.id !== s.playerTeamId) expect(summarizeRoster(t.players).regularCount).toBeGreaterThan(50);
  });
});

import { openFaMarket } from '../src/sim/fa';
import { runAutoDraft } from '../src/sim/draftFlow';
import { finishFaPhase, finishOffseason } from '../src/sim/offseasonFlow';
import type { SeasonResult } from '../src/sim/types';
function autoOffseasonFrom(state: GameState, season: SeasonResult): GameState {
  const auto = { autoPlayerTeam: true };
  const rel = finishRelease(advanceToRelease(state).state, auto).state;
  const d = runAutoDraft(rel, season).state;
  return finishOffseason(finishFaPhase(openFaMarket(finishRelease2(d, auto).state, auto), auto).state, auto).state;
}
