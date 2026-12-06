/**
 * 通しテスト：UI と同じ API 呼び出し順で、1年のオフを何通りも通し、「ドラフト後に次のシーズンに入れない」ような詰まりが無いことを保証する。
 *   startGame → analyzeSeason → advanceToDraft → startDraft … finishDraft → releasePlayer → finishRelease
 *   → openFaMarket → submitFaOffer / signFromPool → finishFaPhase → renewPlayer / releasePlayer → finishOffseason → playSeason
 */
import { finishReleaseTrim } from './helpers';
import { describe, expect, it } from 'vitest';
import { analyzeSeason } from '../src/sim/analysis';
import { isRecentDraftee, releasePlayer, releasableRoster, renewPlayer, renewalDemand, signFromPool, poolAsking, unresolvedContracts } from '../src/sim/contracts';
import {
  autoPlayerAction, finishDraft, pendingAction, startDraft, submitBid, submitPick, type DraftState,
} from '../src/sim/draftFlow';
import { listFaMarket, openFaMarket, submitFaOffer } from '../src/sim/fa';
import { advanceToDraft, finishFaPhase, finishOffseason } from '../src/sim/offseasonFlow';
import { calcOverall, calcPotentialOverall } from '../src/sim/player';
import { generateLeague, startGame } from '../src/sim/team';
import { summarizeRoster, validateTeam } from '../src/sim/constraints';
import { offseasonReady, playSeason, playYear } from '../src/sim/year';
import type { GameState, SeasonResult } from '../src/sim/types';

type DraftMode = 'auto' | 'bidThenQuit' | 'quitImmediately' | 'devQuit' | 'tight';
type FaMode = 'none' | 'bid';
type ContractMode = 'all' | 'holdThenRenew' | 'holdThenRelease';
interface Scenario { release: number; draft: DraftMode; fa: FaMode; contracts: ContractMode }

const stats = { blocked: 0, held: 0, rebid: 0, runs: 0 };
const me = (s: GameState) => s.teams.find((t) => t.id === s.playerTeamId)!;

/** ドラフトを UI と同じ API で進める。pendingAction が必ず done に到達することも確認する */
function runDraft(state: GameState, season: SeasonResult | undefined, mode: DraftMode): DraftState {
  let d = startDraft(state, season);
  const pid = state.playerTeamId;
  let bids = 0;
  for (let guard = 0; guard < 400; guard++) {
    const pend = pendingAction(d);
    if (pend.kind === 'done') break;
    if (pend.kind === 'firstRoundBid') {
      if (mode === 'auto') d = autoPlayerAction(d);
      else if (mode === 'bidThenQuit' && bids < 2) {
        // 最も潜在の高い候補に入札（競合して外れたら再入札を求められる）。2回入札したら指名なしで本指名へ
        const best = [...d.remaining].sort((a, b) => calcPotentialOverall(d.candidates.find((c) => c.id === b)!) - calcPotentialOverall(d.candidates.find((c) => c.id === a)!))[0]!;
        const r = submitBid(d, best);
        expect(r.ok).toBe(true);
        d = r.draft;
        bids++;
        if (bids === 2) stats.rebid++; // 1回目で外れて再入札を求められた
      } else {
        const r = submitBid(d, null);
        expect(r.ok).toBe(true);
        d = r.draft;
      }
      continue;
    }
    // pick
    if (mode === 'auto' || (mode === 'devQuit' && pend.phase === 'regular')) d = autoPlayerAction(d);
    else {
      const r = submitPick(d, null); // 指名終了
      expect(r.ok).toBe(true);
      d = r.draft;
    }
    if (guard === 399) throw new Error(`draft stuck: ${JSON.stringify(pend)} ${pid}`);
  }
  expect(pendingAction(d).kind).toBe('done');
  expect(d.phase).toBe('done'); // 自球団が終了しても、他球団の指名は自動で進み最終的に done
  return d;
}

/** 1年分のオフ（まとめ → 戦力外 → ドラフト → FA → 契約更改）を通し、次のシーズン直前の state を返す */
function runOffseason(start: GameState, season: SeasonResult | undefined, sc: Scenario): GameState {
  // まとめ
  expect(start.phase).toBe('summary');
  expect(offseasonReady(start).ok).toBe(false);
  expect(offseasonReady(start).blockers[0]?.step).toBe('summary');
  expect(analyzeSeason(start, season ? { season } : {}).departments.length).toBe(6);
  const adv = advanceToDraft(start);
  let s = adv.state;
  expect(s.phase).toBe('draft');
  // ドラフト
  if (sc.draft === 'tight') s = { ...s, teams: s.teams.map((t) => (t.id === s.playerTeamId ? { ...t, budget: summarizeRoster(t.players).payroll } : t)) };
  expect(offseasonReady(s).blockers[0]?.step).toBe('draft');
  s = finishDraft(runDraft(s, season, sc.draft));
  expect(s.phase).toBe('release');
  expect(offseasonReady(s).blockers[0]?.step).toBe('release');
  // 戦力外（0人 / 数人。人数上限なし）。今年・前年のドラフトで指名した選手は切れない。切った選手はその年の自由契約プールに入る
  const pickable = releasableRoster(s).map((e) => e.player);
  expect(pickable.every((p) => !isRecentDraftee(p, s.year))).toBe(true);
  const recent = me(s).players.find((p) => isRecentDraftee(p, s.year));
  if (recent) expect(releasePlayer(s, recent.id).reason).toBe('recent_draftee');
  const weakest = [...pickable].sort((a, b) => calcOverall(a) - calcOverall(b)).slice(0, sc.release);
  for (const p of weakest) {
    const r = releasePlayer(s, p.id);
    expect(r.ok).toBe(true);
    s = r.state;
    expect(s.freeAgentPool.some((e) => e.player.id === p.id)).toBe(true);
  }
  s = finishReleaseTrim(s).state;
  expect(s.phase).toBe('fa');
  // AI の戦力外：支配下は70人以下。70人調整の違約金で予算がわずかに（3%まで）超えるのは許容
  for (const t of s.teams) if (t.id !== s.playerTeamId) expect(validateTeam(t).filter((v) => !(v.code === 'payroll_over' && v.actual <= v.limit * 1.03))).toEqual([]);
  // FA（入札なし／あり）＋自由契約プール
  s = openFaMarket(s);
  if (sc.fa === 'bid') {
    const rich: GameState = { ...s, teams: s.teams.map((t) => (t.id === s.playerTeamId ? { ...t, budget: Math.max(t.budget, summarizeRoster(t.players).payroll + 60000) } : t)) };
    s = rich;
    for (const r of listFaMarket(s).filter((x) => !x.ownPlayer).slice(0, 2)) {
      const o = submitFaOffer(s, { teamId: s.playerTeamId, playerId: r.player.id, salary: Math.round(r.ask.salary * 1.4), years: r.ask.years, promise: 'starter' });
      if (o.ok) s = o.state;
    }
    const pool = s.freeAgentPool.find((e) => e.fromTeamId !== s.playerTeamId);
    if (pool) {
      const r = signFromPool(s, s.playerTeamId, pool.player.id, poolAsking(pool.player));
      if (r.ok) s = r.state;
    }
  }
  expect(offseasonReady(s).blockers[0]?.step).toBe('fa');
  s = finishFaPhase(s).state;
  expect(s.phase).toBe('contracts');
  expect(s.fa).toBeNull();
  // 契約更改
  const todo = unresolvedContracts(s);
  if (todo.length > 0) {
    // 解決前は進めず、未完了の段階と理由が返る
    const blocked = finishOffseason(s);
    stats.blocked++;
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toBe('unresolved_contracts');
    expect(blocked.blockers?.[0]).toMatchObject({ step: 'contracts' });
    expect(blocked.blockers?.[0]?.message).toContain(String(todo.length));
    expect(offseasonReady(s).ok).toBe(false);
    expect(offseasonReady(s).blockers.length).toBeGreaterThan(0);
  }
  todo.forEach((p, i) => {
    const dm = renewalDemand(p, s.lastSeasonStats);
    const full = { salary: Math.round(dm.salary * 1.5), years: 1 };
    if (sc.contracts === 'all' || i > 0) {
      const r = renewPlayer(s, p.id, full);
      s = r.ok ? r.state : releasePlayer(s, p.id).state; // 予算に収まらなければ自由契約
    } else {
      const low = renewPlayer(s, p.id, { salary: 440, years: 1 });
      if (low.outcome === 'held') {
        stats.held++;
        s = low.state;
      }
      else if (low.ok) s = low.state;
      if (unresolvedContracts(s).some((x) => x.id === p.id)) {
        if (sc.contracts === 'holdThenRenew') {
          const again = renewPlayer(s, p.id, full);
          s = again.ok ? again.state : releasePlayer(s, p.id).state;
        } else s = releasePlayer(s, p.id).state;
      }
    }
  });
  expect(unresolvedContracts(s)).toEqual([]);
  const fin = finishOffseason(s);
  expect(fin.ok).toBe(true);
  expect(fin.state.phase).toBe('ready');
  expect(offseasonReady(fin.state)).toEqual({ ok: true, pending: [], heldContracts: 0, blockers: [] });
  // 仕様（ユーザー確定）：AI の70人調整の違約金で予算がわずかに（3%まで）超えるのは許容（戦力外の段階と同じ）
  for (const t of fin.state.teams) if (t.id !== fin.state.playerTeamId) expect(validateTeam(t).filter((v) => !(v.code === 'payroll_over' && v.actual <= v.limit * 1.03))).toEqual([]);
  return fin.state;
}

const SCENARIOS: Scenario[] = [
  { release: 0, draft: 'auto', fa: 'none', contracts: 'all' },
  { release: 5, draft: 'bidThenQuit', fa: 'bid', contracts: 'holdThenRenew' },
  { release: 2, draft: 'quitImmediately', fa: 'none', contracts: 'holdThenRelease' },
  { release: 2, draft: 'devQuit', fa: 'bid', contracts: 'all' },
  { release: 3, draft: 'tight', fa: 'bid', contracts: 'holdThenRelease' },
];

describe('通しテスト：開始時のオフ → 1年目 → 2年目のオフ → 2年目', () => {
  const combos: [string, string][] = [['t1', 'team-1'], ['t2', 'team-5'], ['t3', 'team-9'], ['t4', 'team-12']];
  for (const [seed, team] of combos) {
    SCENARIOS.forEach((sc, k) => {
      it(`${seed}/${team} シナリオ${k + 1}（戦力外${sc.release}人・ドラフト${sc.draft}・FA${sc.fa}・更改${sc.contracts}）`, () => {
        const league = generateLeague(seed);
        let s = startGame(league, team);
        // 開始時のオフ → 1年目
        s = runOffseason(s, undefined, sc);
        const y1 = playSeason(s);
        expect(y1.season.year).toBe(1);
        expect(y1.state.phase).toBe('summary');
        // 2年目のオフ（手動：playYear は summary で止まる）→ 2年目のシーズン
        const next = SCENARIOS[(k + 1) % SCENARIOS.length]!;
        s = runOffseason(y1.state, y1.season, next);
        expect(s.year).toBe(2);
        const y2 = playSeason(s);
        expect(y2.season.year).toBe(2);
        expect(y2.state.phase).toBe('summary');
      });
    });
  }
  it('playYear（手動）→ 同じ段階を通す（2年目以降）', () => {
    const s0 = runOffseason(startGame(generateLeague('py'), 'team-3'), undefined, SCENARIOS[1]!);
    const y = playYear(s0);
    expect(y.state.phase).toBe('summary');
    expect(y.offseason).toBeUndefined();
    const s1 = runOffseason(y.state, y.season, SCENARIOS[2]!);
    expect(playSeason(s1).season.year).toBe(2);
  });
});

describe('ドラフトが必ず done に到達する', () => {
  it('自球団が「指名終了」「入札なし」を繰り返しても、他球団の指名が進み done になる（複数シード・全球団）', () => {
    for (const seed of ['d1', 'd2']) {
      const league = generateLeague(seed);
      for (const t of league.teams) {
        const s = advanceToDraft(startGame(league, t.id)).state;
        for (const mode of ['quitImmediately', 'bidThenQuit', 'tight'] as DraftMode[]) {
          const base = mode === 'tight' ? { ...s, teams: s.teams.map((x) => (x.id === t.id ? { ...x, budget: summarizeRoster(x.players).payroll } : x)) } : s;
          const d = runDraft(base, undefined, mode);
          expect(finishDraft(d).phase).toBe('release');
          // 他球団は指名している
          expect(d.picks.filter((p) => p.teamId !== t.id).length).toBeGreaterThan(5);
        }
      }
    }
  });
  it('枠が埋まっている（支配下70人）球団でも、指名不可のまま done になる', () => {
    const league = generateLeague('full');
    const s0 = advanceToDraft(startGame(league, 'team-2')).state;
    const mine = me(s0);
    const filler = s0.teams.find((t) => t.id !== mine.id)!.players.filter((p) => p.squad === 'regular').slice(0, 70 - summarizeRoster(mine.players).regularCount).map((p, i) => ({ ...p, id: `fill${i}` }));
    const full: GameState = { ...s0, teams: s0.teams.map((t) => (t.id === mine.id ? { ...t, players: [...t.players, ...filler], budget: 600000 } : t)) };
    expect(summarizeRoster(me(full).players).regularCount).toBe(70);
    const d = runDraft(full, undefined, 'quitImmediately');
    expect(d.picks.filter((p) => p.teamId === mine.id && p.squad === 'regular')).toHaveLength(0);
  });
});

describe('進行判定：未完了のとき段階と理由を必ず返す', () => {
  it('各段階で blockers が1件以上あり、step が現在の段階と一致する。ready で空', () => {
    let s = startGame(generateLeague('rd'), 'team-4');
    const seen: string[] = [];
    const check = () => {
      const r = offseasonReady(s);
      seen.push(s.phase);
      if (s.phase === 'ready') expect(r.ok).toBe(true);
      else {
        expect(r.ok).toBe(false);
        expect(r.blockers.length).toBeGreaterThan(0);
        for (const b of r.blockers) {
          expect(b.message.length).toBeGreaterThan(0);
          expect(b.action.length).toBeGreaterThan(0);
        }
      }
    };
    check();
    s = advanceToDraft(s).state;
    check();
    s = finishDraft(runDraft(s, undefined, 'auto'));
    check();
    s = finishReleaseTrim(s).state;
    check();
    s = finishFaPhase(openFaMarket(s)).state;
    check();
    for (const p of unresolvedContracts(s)) s = releasePlayer(s, p.id).state;
    s = finishOffseason(s).state;
    check();
    expect(seen).toEqual(['summary', 'draft', 'release', 'fa', 'contracts', 'ready']);
  });
});

describe('通しテストの網羅確認', () => {
  it('契約更改の未完了（進めない）・保留・1位入札の外れ→再入札の経路が実際に通っている', () => {
    expect(stats.blocked).toBeGreaterThan(0);
    expect(stats.held).toBeGreaterThan(0);
    expect(stats.rebid).toBeGreaterThan(0);
  });
});
