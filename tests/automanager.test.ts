import { describe, expect, it } from 'vitest';
import { AUTO_MANAGER } from '../src/data/balance';
import { autoReleasePlayerTeam, autoSignPlayerTeam } from '../src/sim/autoManager';
import { teamBudget, summarizeRoster, validateTeam } from '../src/sim/constraints';
import { autoRenewPlayerTeam, isRecentDraftee, shouldRenewVisible } from '../src/sim/contracts';
import { autoPlayerChoice, startDraft } from '../src/sim/draftFlow';
import { openFaMarket } from '../src/sim/fa';
import { calcOverall } from '../src/sim/player';
import { selectFirstTeam, teamStrength } from '../src/sim/season';
import { advanceToDraft, finishFaPhase, finishRelease } from '../src/sim/offseasonFlow';
import { runAutoDraft } from '../src/sim/draftFlow';
import { newGame, finishReleaseTrim } from './helpers';
import type { GameState, Player } from '../src/sim/types';

const me = (s: GameState) => s.teams.find((t) => t.id === s.playerTeamId)!;
const g = newGame('am');
const afterDraft = runAutoDraft(advanceToDraft(g).state).state;
const atRelease: GameState = { ...afterDraft, phase: 'release' };

describe('おまかせ：戦力外', () => {
  it('一軍に入らない低能力の選手だけを、必要な分（最大 maxCuts 人）。新人（今年・前年・保護中）は切らない。違約金が大きい選手は切らない', () => {
    const r = autoReleasePlayerTeam(atRelease);
    const before = me(atRelease).players;
    const after = new Set(me(r).players.map((p) => p.id));
    const cut = before.filter((p) => !after.has(p.id));
    expect(cut.length).toBeLessThanOrEqual(AUTO_MANAGER.release.maxCuts);
    const keep = selectFirstTeam(me(atRelease));
    const first = new Set([...keep.lineup, ...keep.bench, ...keep.rotation, ...keep.bullpen, ...(keep.closer ? [keep.closer] : [])].map((p) => p.id));
    for (const p of cut) {
      expect(first.has(p.id)).toBe(false);
      expect(p.squad).toBe('regular');
      expect(calcOverall(p)).toBeLessThanOrEqual(AUTO_MANAGER.release.maxOverall);
      expect(isRecentDraftee(p, atRelease.year)).toBe(false);
      expect(p.draftYear === undefined || atRelease.year - p.draftYear > 3).toBe(true);
    }
    expect(r.freeAgentPool.length).toBe(atRelease.freeAgentPool.length + cut.length);
    // 枠が空いている（目標以下）なら何もしない
    const lean: GameState = { ...atRelease, teams: atRelease.teams.map((t) => (t.id === atRelease.playerTeamId ? { ...t, players: t.players.slice(0, 55) } : t)) };
    expect(autoReleasePlayerTeam(lean)).toBe(lean);
  });
  it('finishRelease（おまかせ）は自球団に autoReleasePlayerTeam を使い、AI 球団の判断は変えない', () => {
    const a = finishRelease(atRelease, { autoPlayerTeam: true });
    const manual = finishReleaseTrim(atRelease, {});
    expect(a.state.phase).toBe('fa');
    for (const t of manual.state.teams) if (t.id !== atRelease.playerTeamId) expect(a.state.teams.find((x) => x.id === t.id)!.players.map((p) => p.id)).toEqual(t.players.map((p) => p.id));
  });
});

describe('おまかせ：補強（自由契約プール・FA）', () => {
  const opened = openFaMarket(finishRelease(atRelease, { autoPlayerTeam: true }).state, { autoPlayerTeam: true });
  it('戦力値が上がり、予算と支配下70人の範囲に収まる。自球団の元選手は支配下で獲らない', () => {
    const r = autoSignPlayerTeam(opened);
    const t0 = teamStrength(me(opened));
    const signed = me(r).players.filter((p) => !me(opened).players.some((x) => x.id === p.id));
    expect(signed.length + (r.fa?.offers.filter((o) => o.teamId === r.playerTeamId).length ?? 0)).toBeLessThanOrEqual(AUTO_MANAGER.sign.maxSignings + 4);
    expect(teamStrength(me(r))).toBeGreaterThanOrEqual(t0);
    expect(summarizeRoster(me(r).players).regularCount).toBeLessThanOrEqual(70);
    expect(summarizeRoster(me(r).players).payroll).toBeLessThanOrEqual(teamBudget(me(r)));
    for (const p of signed) expect(opened.freeAgentPool.find((e) => e.player.id === p.id)?.fromTeamId).not.toBe(opened.playerTeamId);
  });
  it('finishFaPhase（おまかせ）で自球団の補強が実行される。開始時は補強が大きい（戦力値の上昇）', () => {
    const before = teamStrength(me(opened));
    const done = finishFaPhase(opened, { autoPlayerTeam: true });
    expect(done.state.phase).toBe('contracts');
    expect(teamStrength(me(done.state))).toBeGreaterThan(before + 1);
    expect(validateTeam(me(done.state))).toEqual([]);
    // 何もしない（手動で入札なし）場合より強い
    expect(teamStrength(me(done.state))).toBeGreaterThan(teamStrength(me(finishFaPhase(opened, {}).state)));
  });
  it('再現性', () => {
    expect(autoSignPlayerTeam(opened)).toEqual(autoSignPlayerTeam(opened));
  });
});

describe('おまかせ：契約更改・ドラフト', () => {
  it('功労者（在籍が長い）は減俸でも残す。見える情報（総合力・成績・年齢）だけで判断し、潜在値は見ない', () => {
    const t = me(afterDraft);
    const veteran = t.players.find((p) => p.squad === 'regular' && calcOverall(p) >= AUTO_MANAGER.renew.veteranMinOverall && p.age >= 28)!;
    const vet: Player = { ...veteran, yearsWithTeam: AUTO_MANAGER.renew.veteranYears, contract: { salary: 30000, yearsLeft: 0 } };
    const st: GameState = { ...afterDraft, teams: afterDraft.teams.map((x) => (x.id === afterDraft.playerTeamId ? { ...x, budget: 600000, players: x.players.map((p) => (p.id === vet.id ? vet : p)) } : x)) };
    const r = autoRenewPlayerTeam(st);
    expect(me(r.state).players.some((p) => p.id === vet.id)).toBe(true);
    // 潜在値だけを変えても判断は変わらない
    const pot = { ...vet, potential: Object.fromEntries(Object.keys(vet.potential).map((k) => [k, 99])) } as unknown as Player;
    expect(shouldRenewVisible(pot, st.lastSeasonStats)).toBe(shouldRenewVisible(vet, st.lastSeasonStats));
  });
  it('ドラフト（おまかせ）：自球団は潜在値・階層を見ない（候補の潜在・階層を入れ替えても同じ指名）', () => {
    for (const seed of ['d1', 'd2', 'd3']) {
      const d = startDraft(advanceToDraft(newGame(seed)).state);
      const swapped = {
        ...d,
        candidates: d.candidates.map((c) => ({ ...c, draftTier: 'C' as const, potential: Object.fromEntries(Object.keys(c.potential).map((k) => [k, 99])) }) as unknown as Player),
      };
      expect(autoPlayerChoice(swapped)).toBe(autoPlayerChoice(d));
    }
  });
});
