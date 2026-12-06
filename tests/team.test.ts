import { describe, expect, it } from 'vitest';
import { TEAM_DEFS } from '../src/data/names';
import { BUDGET, RIVALS, STARTING, DEVELOPMENT, LEAGUE, ROSTER_LIMIT, ROSTER_COMPOSITION } from '../src/data/balance';
import { canApply, summarizeRoster, validateRoster, validateTeam, validateTransaction } from '../src/sim/constraints';
import { generatePlayer, calcOverall } from '../src/sim/player';
import { createRng } from '../src/sim/rng';
import { cpuMsBest, newGame, machineSlowdown } from './helpers';
import type { Player } from '../src/sim/types';

const avgOverall = (ps: Player[]) => ps.reduce((s, p) => s + calcOverall(p), 0) / ps.length;

describe('newGame', () => {
  it('12球団・2リーグ6球団ずつ、球団名は重複なし', () => {
    const g = newGame('A7K2');
    expect(g.teams).toHaveLength(12);
    for (const l of LEAGUE.leagues) expect(g.teams.filter((t) => t.league === l)).toHaveLength(LEAGUE.teamsPerLeague);
    expect(new Set(g.teams.map((t) => t.name)).size).toBe(12);
    expect(g.teams.map((t) => t.name)).toEqual(TEAM_DEFS.map((d) => d.city + d.nickname));
    expect(g.teams.slice(0, 6).every((t) => t.league === 'east')).toBe(true);
    expect(g.teams.slice(6).every((t) => t.league === 'west')).toBe(true);
    expect(g.year).toBe(1);
    expect(g.teams.some((t) => t.id === g.playerTeamId)).toBe(true);
  });
  it('各球団 支配下は60〜67人（ランダム）・育成は範囲内、投手30人以上/野手30人以上、ID一意', () => {
    const g = newGame('roster');
    const ids = new Set<string>();
    for (const t of g.teams) {
      const s = summarizeRoster(t.players);
      expect(s.regularCount).toBeGreaterThanOrEqual(ROSTER_COMPOSITION.startRegularMin);
      expect(s.regularCount).toBeLessThanOrEqual(ROSTER_COMPOSITION.startRegularMax);
      expect(s.regularCount).toBeLessThan(ROSTER_LIMIT);
      expect(s.developmentCount).toBeGreaterThanOrEqual(4);
      expect(s.developmentCount).toBeLessThanOrEqual(DEVELOPMENT.maxCount);
      const reg = t.players.filter((p) => p.squad === 'regular');
      expect(reg.filter((p) => p.kind === 'pitcher').length).toBeGreaterThanOrEqual(30);
      expect(reg.filter((p) => p.kind === 'pitcher' && p.pitcherRole === 'closer').length).toBeGreaterThanOrEqual(4);
      expect(reg.filter((p) => p.position === 'C').length).toBeGreaterThanOrEqual(4);
      for (const p of t.players) {
        expect(ids.has(p.id)).toBe(false);
        ids.add(p.id);
      }
    }
    expect(g.nextPlayerId).toBeGreaterThanOrEqual(ids.size + 1);
  });
  it('予算方針：プレイヤーも他球団も年俸総額は予算内（予算の0.85〜0.97倍付近）', () => {
    for (const seed of ['s1', 's2', 's3']) {
      const g = newGame(seed);
      for (const t of g.teams) {
        expect(validateTeam(t)).toEqual([]);
        expect(t.budget).toBeLessThanOrEqual(BUDGET.max);
        const ratio = summarizeRoster(t.players).payroll / t.budget;
        // 他球団は予算の0.85〜0.97倍、プレイヤー球団は補強余地を残すため低め（STARTING.playerPayrollRatio）
        const r = t.id === g.playerTeamId ? STARTING.playerPayrollRatio : BUDGET.startPayrollRatio;
        expect(ratio).toBeGreaterThan(r.min - 0.02);
        expect(ratio).toBeLessThan(r.max + 0.02);
        if (t.id === g.playerTeamId) {
          expect(t.budget).toBe(BUDGET.player);
        } else {
          expect(t.budget).toBeGreaterThanOrEqual(RIVALS.budgetMin);
          expect(t.budget).toBeLessThanOrEqual(RIVALS.budgetMax);
        }
      }
    }
  });
  it('プレイヤー球団は平均して戦力が低い', () => {
    let lower = 0;
    for (const seed of ['a', 'b', 'c', 'd', 'e']) {
      const g = newGame(seed);
      const me = avgOverall(g.teams.find((t) => t.id === g.playerTeamId)!.players);
      const others = g.teams.filter((t) => t.id !== g.playerTeamId).map((t) => avgOverall(t.players));
      if (me < others.reduce((a, b) => a + b, 0) / others.length) lower++;
    }
    expect(lower).toBe(5);
  });
  it('同一シードで完全再現、異なるシードで異なる', () => {
    expect(newGame('X')).toEqual(newGame('X'));
    expect(newGame('X')).not.toEqual(newGame('Y'));
  });
  it('JSONでシリアライズ往復できる', () => {
    const g = newGame('json');
    expect(JSON.parse(JSON.stringify(g))).toEqual(g);
  });
  it('速度：newGame は 100ms 以内（ウォームアップ後）', () => {
    newGame('warm');
    newGame('warm2');
    // 並列テスト実行中の揺らぎ（他プロセスの CPU 競合）を避けて、複数回の最速で判定
    // 壁時計は並列ワーカーの競合で揺らぐので CPU 時間で測る（単体の実測は中央値約18ms）
    const ms = Math.min(...['speed', 'speed2', 'speed3'].map((s) => cpuMsBest(() => newGame(s), 8)));
    console.log(`newGame: ${ms.toFixed(1)}ms`);
    // 開始時1回の処理（12球団の生成・戦力合わせ・前年シーズンの試合と成績）。50msの基準は1シーズンの計算（別テスト）。
    // 単体の実測は中央値約36ms。並列テスト実行中の CPU 競合を見込んで100msを上限にする
    expect(ms).toBeLessThan(100 * machineSlowdown());
  });
});

describe('constraints', () => {
  const g = newGame('cons');
  const ai = g.teams.find((t) => t.id !== g.playerTeamId)!;
  const mk = (id: string, squad: 'regular' | 'development' = 'regular', salary = 500): Player => {
    const p = generatePlayer(createRng(id), { id, origin: 'pro', squad });
    return { ...p, contract: { ...p.contract, salary } };
  };
  it('枠超過（支配下71人目）を検出（開始時は60人なので11人追加）', () => {
    expect(validateTransaction(ai, { add: [...Array.from({ length: 11 }, (_, i) => mk(`n1-${i}`))] }).map((v) => v.code)).toContain('roster_over');
  });
  it('育成追加は支配下枠に影響しない', () => {
    const v = validateTransaction(ai, { add: [mk('n2', 'development', 300)] }).map((x) => x.code);
    expect(v).not.toContain('roster_over');
  });
  it('育成上限超過を検出', () => {
    const devs = Array.from({ length: DEVELOPMENT.maxCount + 1 }, (_, i) => mk(`d${i}`, 'development', 300));
    expect(validateRoster(devs, 1e9).map((v) => v.code)).toContain('development_over');
  });
  it('予算超過を検出し、解雇して枠と予算を空ければ適合', () => {
    const rich = mk('rich', 'regular', 1e6);
    const out = ai.players.filter((p) => p.squad === 'regular').slice(0, 1).map((p) => p.id);
    expect(canApply(ai, { removeIds: out, add: [rich] })).toBe(false);
    expect(canApply(ai, { removeIds: out, add: [mk('cheap')] })).toBe(true);
  });
  it('年俸更新(replace)で予算超過を検出', () => {
    const target = ai.players[0]!;
    const v = validateTransaction(ai, { replace: [{ ...target, contract: { ...target.contract, salary: 1e7 } }] });
    expect(v.map((x) => x.code)).toContain('payroll_over');
  });
  it('予算上限超過を検出', () => {
    expect(validateRoster([], BUDGET.max + 1).map((v) => v.code)).toContain('budget_over_cap');
  });
  it('既存の違反は悪化しない取引なら許容、悪化は拒否', () => {
    let me = g.teams.find((t) => t.id === g.playerTeamId)!;
    // 予算を絞って年俸超過の状態を作る
    me = { ...me, budget: Math.round(summarizeRoster(me.players).payroll * 0.9) };
    expect(validateTeam(me).map((v) => v.code)).toEqual(['payroll_over']);
    const first = me.players[0]!;
    const cut = { ...first, contract: { ...first.contract, salary: Math.max(440, first.contract.salary - 50) } };
    expect(validateTransaction(me, { replace: [cut] })).toEqual([]);
    expect(validateTransaction(me, { add: [mk('extra', 'regular', 500)] }).map((v) => v.code)).toContain('payroll_over');
  });
  it('入力 state を変更しない', () => {
    const before = JSON.stringify(ai);
    validateTransaction(ai, { add: [mk('z')], removeIds: [ai.players[0]!.id] });
    expect(JSON.stringify(ai)).toBe(before);
  });
});
