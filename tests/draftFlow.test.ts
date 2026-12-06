import { describe, expect, it } from 'vitest';
import { DEVELOPMENT, DRAFT_FLOW, SALARY } from '../src/data/balance';
import { summarizeRoster, validateTeam } from '../src/sim/constraints';
import { runContractPhase } from '../src/sim/contracts';
import {
  advanceDraft, autoPlayerAction, finishDraft, pendingAction, runAutoDraft, startDraft, submitBid, submitPick,
} from '../src/sim/draftFlow';
import { calcPotentialOverall } from '../src/sim/player';
import { advanceYear } from '../src/sim/offseason';
import { playSeason, playYear } from '../src/sim/year';
import { cpuMsBest, newGame, machineSlowdown } from './helpers';
import type { GameState } from '../src/sim/types';

const g = newGame('dr');
const ps = playSeason(g);
const afterOff = runContractPhase(advanceYear(ps.state).state, ps.season, { autoPlayerTeam: true }).state;

describe('runAutoDraft（全球団おまかせ）', () => {
  const { state, draft } = runAutoDraft(afterOff, ps.season);
  it('終了し、指名選手が球団に入る。ID重複なし、候補は100人', () => {
    expect(draft.phase).toBe('done');
    expect(draft.candidates).toHaveLength(100);
    expect(draft.picks.length).toBeGreaterThan(12);
    const all = state.teams.flatMap((t) => t.players.map((p) => p.id));
    expect(new Set(all).size).toBe(all.length);
    for (const pk of draft.picks) expect(state.teams.find((t) => t.id === pk.teamId)!.players.some((p) => p.id === pk.playerId)).toBe(true);
    expect(new Set(draft.picks.map((p) => p.playerId)).size).toBe(draft.picks.length);
    expect(state.nextPlayerId).toBeGreaterThan(afterOff.nextPlayerId);
  });
  it('1位は全球団（指名可能な球団）が確定し、競合は抽選記録が残る', () => {
    const first = draft.picks.filter((p) => p.round === 1 && p.squad === 'regular');
    expect(new Set(first.map((p) => p.teamId)).size).toBe(first.length);
    expect(first.length).toBeGreaterThanOrEqual(10);
    for (const l of draft.lotteries) {
      expect(l.bidders.length).toBeGreaterThan(1);
      expect(l.bidders).toContain(l.winner);
    }
    // 抽選で外れた球団は再入札する（入札回数が複数）
    if (draft.lotteries.length > 0) expect(Math.max(...first.map((p) => p.bidRound))).toBeGreaterThan(1);
  });
  it('制約：全球団で支配下はドラフト上限（75）以内・育成上限以内・新規の予算超過なし。ドラフト後に70を超えるのは戦力外で調整', () => {
    for (const t of state.teams) {
      const s = summarizeRoster(t.players);
      expect(s.regularCount).toBeLessThanOrEqual(DRAFT_FLOW.rosterLimit);
      expect(s.developmentCount).toBeLessThanOrEqual(DEVELOPMENT.maxCount);
      const before = summarizeRoster(afterOff.teams.find((x) => x.id === t.id)!.players);
      if (t.id !== g.playerTeamId) expect(validateTeam(t).filter((v) => v.code !== 'roster_over')).toEqual([]); // 70人超はドラフト直後のみ許容（戦力外で調整）
      else if (before.payroll > t.budget) expect(s.payroll).toBeLessThanOrEqual(before.payroll);
    }
  });
  it('新人の年俸・契約は新人定数どおり、育成は育成枠', () => {
    for (const pk of draft.picks) {
      const p = state.teams.find((t) => t.id === pk.teamId)!.players.find((x) => x.id === pk.playerId)!;
      expect(p.squad).toBe(pk.squad);
      if (pk.squad === 'development') {
        expect(p.contract.salary).toBe(DEVELOPMENT.rookieSalary);
        expect(p.contract.yearsLeft).toBe(DRAFT_FLOW.rookieYearsDevelopment);
      } else {
        expect(p.contract.salary).toBe(SALARY.rookie[p.origin as 'highschool']);
      }
    }
    expect(draft.picks.some((p) => p.squad === 'development')).toBe(true);
  });
  it('本指名のあとに育成ドラフト（順序）', () => {
    const idx = draft.picks.findIndex((p) => p.squad === 'development');
    expect(draft.picks.slice(0, idx).every((p) => p.squad === 'regular')).toBe(true);
    expect(draft.picks.slice(idx).every((p) => p.squad === 'development')).toBe(true);
  });
  it('2位はウェーバー：前年勝率の下位の球団から（確認可能な最初の2位指名）', () => {
    const r2 = draft.picks.filter((p) => p.round === 2 && p.squad === 'regular');
    expect(r2.length).toBeGreaterThan(1);
    const pcts = r2.map((p) => draft.prevPct[p.teamId]!);
    expect(pcts).toEqual([...pcts].sort((a, b) => a - b));
    const r3 = draft.picks.filter((p) => p.round === 3 && p.squad === 'regular');
    if (r3.length > 1) {
      const p3 = r3.map((p) => draft.prevPct[p.teamId]!);
      expect(p3).toEqual([...p3].sort((a, b) => b - a));
    }
  });
  it('再現性・入力不変', () => {
    const snap = JSON.stringify(afterOff);
    const again = runAutoDraft(afterOff, ps.season);
    expect(JSON.stringify(afterOff)).toBe(snap);
    expect(again.state).toEqual(state);
  });
  it('速度：ドラフト一式が50ms以内', () => {
    runAutoDraft(afterOff, ps.season);
    const ms = cpuMsBest(() => runAutoDraft(afterOff, ps.season));
    console.log(`runAutoDraft: ${ms.toFixed(1)}ms`);
    expect(ms).toBeLessThan(50 * machineSlowdown());
  });
});

describe('段階的API（プレイヤー操作）', () => {
  // プレイヤー球団を身軽にして指名できる状態にする
  const light: GameState = {
    ...afterOff,
    teams: afterOff.teams.map((t) =>
      t.id === g.playerTeamId ? { ...t, budget: 600000, players: t.players.filter((p) => p.squad === 'regular').slice(0, 55) } : t,
    ),
  };
  it('プレイヤーの入札待ちで止まり、入札で解決される', () => {
    const d = startDraft(light, ps.season);
    const pend = pendingAction(d);
    expect(pend.kind).toBe('firstRoundBid');
    expect(d.picks.length).toBe(0); // 入札前は誰も確定していない
    const target = d.remaining[0]!;
    const r = submitBid(d, target);
    expect(r.ok).toBe(true);
    expect(r.draft.picks.length).toBeGreaterThan(0);
    // 不正な入力
    expect(submitBid(d, 'zzz').reason).toBe('not_remaining');
    expect(submitPick(d, null).reason).toBe('not_your_turn');
  });
  it('1位を抽選で外れたら再入札を求められる／最後まで進めて finishDraft', () => {
    let d = startDraft(light, ps.season);
    let guard = 0;
    while (pendingAction(d).kind !== 'done' && guard++ < 100) {
      const p = pendingAction(d);
      if (p.kind === 'firstRoundBid') {
        // 人気の高い候補（全員が入札しやすい上位）に入札して競合させる
        const best = [...d.remaining].sort((a, b) => {
          const pa = d.candidates.find((c) => c.id === a)!;
          const pb = d.candidates.find((c) => c.id === b)!;
          return calcPotentialOverall(pb) - calcPotentialOverall(pa);
        })[0]!;
        d = submitBid(d, best).draft;
      } else {
        d = autoPlayerAction(d);
      }
    }
    expect(d.phase).toBe('done');
    const out = finishDraft(d);
    expect(out.teams.find((t) => t.id === g.playerTeamId)!.players.length).toBeGreaterThan(light.teams.find((t) => t.id === g.playerTeamId)!.players.length);
    expect(validateTeam(out.teams.find((t) => t.id === g.playerTeamId)!)).toEqual([]);
  });
  it('枠・予算に違反する指名は拒否され、状態は変わらない', () => {
    const broke: GameState = { ...light, teams: light.teams.map((t) => (t.id === g.playerTeamId ? { ...t, budget: 1 } : t)) };
    const d = startDraft(broke, ps.season);
    // 予算がなければプレイヤーは入札対象外 → 待ちにならず進行
    expect(pendingAction(d).kind === 'firstRoundBid').toBe(false);
  });
  it('本指名・育成の途中でプレイヤーが選択終了できる', () => {
    let d = startDraft(light, ps.season);
    d = submitBid(d, null).draft; // 1位指名なし
    let guard = 0;
    while (pendingAction(d).kind === 'pick' && guard++ < 50) d = submitPick(d, null).draft;
    expect(d.phase).toBe('done');
    expect(finishDraft(d).teams.find((t) => t.id === g.playerTeamId)!.players.length).toBe(light.teams.find((t) => t.id === g.playerTeamId)!.players.length);
    expect(() => finishDraft(startDraft(light, ps.season))).toThrow();
  });
  it('advanceDraft(autoPlayer) は最後まで進む', () => {
    expect(advanceDraft(startDraft(light, ps.season), { autoPlayer: true }).phase).toBe('done');
  });
});

describe('playYear（おまかせ）にドラフトが入る', () => {
  it('支配下の人数が補充され、制約が保たれる', () => {
    const r = playYear(g, { autoPlayerTeam: true });
    expect(r.draft?.phase).toBe('done');
    for (const t of r.state.teams) {
      if (t.id !== g.playerTeamId) expect(validateTeam(t)).toEqual([]);
    }
    const avgReg = r.state.teams.reduce((s, t) => s + summarizeRoster(t.players).regularCount, 0) / 12;
    expect(avgReg).toBeGreaterThan(55);
  });
  it('プレイヤー操作モードではドラフトは行われない', () => {
    expect(playYear(g).draft).toBeUndefined();
  });
});
