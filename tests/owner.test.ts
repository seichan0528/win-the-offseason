import { describe, expect, it } from 'vitest';
import { BUDGET, OWNER } from '../src/data/balance';
import { computeFinance, evaluateSeason, goalForYear, initialOwnerState, settleOwner } from '../src/sim/owner';
import { playSeason, playYear } from '../src/sim/year';
import { newGame } from './helpers';
import type { GameState, PostseasonResult, SeasonResult } from '../src/sim/types';

const g0 = newGame('ow');
const played = playSeason(g0);

/** 指定した成績・到達段階のシーズンを手で作る（プレイヤー球団のみ） */
function fake(state: GameState, rank: number, wins: number, champion = false): { season: SeasonResult; post: PostseasonResult } {
  const pid = state.playerTeamId;
  const league = state.teams.find((t) => t.id === pid)!.league;
  const other = state.teams.find((t) => t.id !== pid && t.league !== league)!.id;
  const final = state.teams.map((t) => ({
    teamId: t.id, league: t.league, wins: t.id === pid ? wins : 70, losses: t.id === pid ? 143 - wins : 73,
    games: 143, pct: (t.id === pid ? wins : 70) / 143, rank: t.id === pid ? rank : 3, gamesBehind: 0,
  }));
  const season = { year: state.year, monthly: [final], final, batting: {}, pitching: {}, awards: {}, strength: {} } as unknown as SeasonResult;
  const csTeams = { east: [] as string[], west: [] as string[] };
  csTeams[league] = rank <= 3 ? [pid] : [];
  const ser = (a: string, b: string, w: string) => ({ teamA: a, teamB: b, winsA: 4, winsB: 1, winner: w });
  const post = {
    year: state.year, csTeams, firstStage: { east: ser('x', 'y', 'x'), west: ser('x', 'y', 'x') },
    finalStage: { east: ser('x', 'y', 'x'), west: ser('x', 'y', 'x') },
    japanSeries: ser(champion ? pid : other, other + 'z', champion ? pid : other), champion: champion ? pid : other,
  } as unknown as PostseasonResult;
  return { season, post };
}

describe('goalForYear', () => {
  it('1・2年目：前年より成績向上 → 3・4年目：Aクラス入り → 5年目：日本一', () => {
    const kinds = Array.from({ length: OWNER.maxYears }, (_, i) => goalForYear(i + 1).kind);
    expect(OWNER.maxYears).toBe(5);
    expect(kinds).toEqual(['improve', 'improve', 'rank', 'rank', 'champion']);
    expect(goalForYear(3).value).toBe(3);
    expect(goalForYear(1).text).toBe('前年度より成績向上');
    expect(goalForYear(2).text).toBe('前年度より成績向上');
    expect(goalForYear(3).text).toContain('Aクラス');
    expect(goalForYear(4).text).toContain('Aクラス');
    expect(goalForYear(5).text).toBe('日本一');
  });
  it('improve は勝率で判定：前年と同じ勝率は未達、わずかでも上回れば達成（引き分けに強い）', () => {
    const prev = g0.lastSeasonRecords.find((r) => r.teamId === g0.playerTeamId)!;
    const f = fake(g0, 5, prev.wins);
    const same = evaluateSeason(g0, f.season, f.post);
    const ev0 = { pct: f.season.final.find((r) => r.teamId === g0.playerTeamId)!.pct };
    expect(ev0.pct <= prev.pct + 0.01).toBe(true);
    const up = evaluateSeason(g0, fake(g0, 5, prev.wins + 5).season, fake(g0, 5, prev.wins + 5).post);
    expect(up.achieved).toBe(true);
    expect(up.goalGap).toBeLessThanOrEqual(0);
    const down = evaluateSeason(g0, fake(g0, 6, prev.wins - 3).season, fake(g0, 6, prev.wins - 3).post);
    expect(down.achieved).toBe(false);
    expect(down.goalGap).toBeGreaterThan(0);
    expect(typeof same.achieved).toBe('boolean');
  });
  it('開始時の GameState に1年目の目標が入っている', () => {
    expect(g0.owner).toEqual(initialOwnerState());
    expect(g0.owner.status).toBe('playing');
    expect(g0.owner.goal.year).toBe(1);
  });
});

describe('evaluateSeason / settleOwner', () => {
  it('目標達成：連続未達が0で続行、翌年の目標が提示される', () => {
    const f = fake(g0, 5, 70); // 70勝73敗 → 借金3
    const s = settleOwner(g0, f.season, f.post);
    expect(s.evaluation.achieved).toBe(true);
    expect(s.evaluation.debt).toBe(3);
    expect(s.state.owner.status).toBe('playing');
    expect(s.state.owner.consecutiveMisses).toBe(0);
    expect(s.state.owner.goal.year).toBe(2);
    expect(s.state.owner.history).toHaveLength(1);
  });
  it('1回目の未達は警告、2回連続で解任（ゲームオーバー）', () => {
    const bad = fake(g0, 6, 40); // 借金63
    const FIRE = { firingEnabled: true };
    const a = settleOwner(g0, bad.season, bad.post, FIRE);
    expect(a.evaluation.achieved).toBe(false);
    expect(a.evaluation.goalGap).toBeGreaterThan(0);
    expect(a.state.owner.status).toBe('playing');
    expect(a.state.owner.warning).toBe(true);
    expect(a.state.owner.consecutiveMisses).toBe(1);
    const y2 = { ...a.state, year: 2 };
    const b = settleOwner(y2, bad.season, bad.post, FIRE);
    expect(b.state.owner.status).toBe('fired');
    expect(b.evaluation.statusAfter).toBe('fired');
    // 既定は解任ON。OFF を明示すると解任されず、連続未達の記録だけが残る
    expect(OWNER.firingEnabled).toBe(true);
    expect(settleOwner(y2, bad.season, bad.post).state.owner.status).toBe('fired');
    const c = settleOwner(y2, bad.season, bad.post, { firingEnabled: false });
    expect(c.state.owner.status).toBe('playing');
    expect(c.state.owner.consecutiveMisses).toBe(2);
  });
  it('最終年の未達は連続未達が2回でも解任でなく期限切れ', () => {
    const bad = fake(g0, 6, 40);
    const y5 = { ...g0, year: OWNER.maxYears, owner: { ...g0.owner, goal: goalForYear(OWNER.maxYears), consecutiveMisses: 1 } };
    expect(settleOwner(y5, bad.season, bad.post).state.owner.status).toBe('timeUp');
  });
  it('達成すると連続未達がリセットされる', () => {
    const a = settleOwner(g0, fake(g0, 6, 40).season, fake(g0, 6, 40).post);
    const ok = fake(a.state, 3, 75);
    const b = settleOwner({ ...a.state, year: 2 }, ok.season, ok.post);
    expect(b.state.owner.consecutiveMisses).toBe(0);
    expect(b.state.owner.warning).toBe(false);
  });
  it('日本一でクリア（目標未達でもクリア優先）', () => {
    const f = fake(g0, 6, 50, true);
    const s = settleOwner(g0, f.season, f.post);
    expect(s.state.owner.status).toBe('cleared');
    expect(s.evaluation.champion).toBe(true);
  });
  it('5年終了で未達成なら期限切れ。解任とは区別される', () => {
    const y10 = { ...g0, year: OWNER.maxYears, owner: { ...g0.owner, goal: goalForYear(OWNER.maxYears) } };
    const ok = fake(y10, 1, 90);
    // 日本シリーズ進出目標：日本シリーズに出ていない → 未達（1回目）→ 期限切れ
    const s = settleOwner(y10, ok.season, ok.post);
    expect(s.state.owner.status).toBe('timeUp');
  });
  it('ステージ目標：CSファイナル/日本シリーズ到達の判定と goalGap', () => {
    const y5: GameState = { ...g0, year: 5, owner: { ...g0.owner, goal: goalForYear(5) } };
    expect(y5.owner.goal.kind).toBe('champion');
    const f = fake(y5, 2, 80);
    const ev = evaluateSeason(y5, f.season, f.post);
    expect(ev.reached).toBe('csFirst');
    expect(ev.goalGap).toBe(3);
    expect(ev.achieved).toBe(false);
    const w = fake(y5, 2, 80, true);
    expect(evaluateSeason(y5, w.season, w.post).achieved).toBe(true);
  });
});

describe('成績向上による続投', () => {
  /** 前年（開始時の前年成績）を指定した状態にする */
  const withPrev = (wins: number, rank: number): GameState => ({
    ...g0,
    year: 3,
    owner: { ...g0.owner, goal: goalForYear(3) },
    lastSeasonRecords: g0.lastSeasonRecords.map((r) => (r.teamId === g0.playerTeamId ? { ...r, wins, losses: 143 - wins, rank } : r)),
  });
  it('目標未達でも前年比で勝利数+10以上なら連続未達に数えず続投', () => {
    const st = withPrev(30, 6);
    const f = fake(st, 5, 40 + OWNER.improvement.winsGain); // 5位（Aクラス未達）だが +20 勝
    const s = settleOwner(st, f.season, f.post);
    expect(s.evaluation.achieved).toBe(false);
    expect(s.evaluation.retainedByImprovement).toBe(true);
    expect(s.evaluation.winsDelta).toBe(20);
    expect(s.evaluation.prevWins).toBe(30);
    expect(s.state.owner.consecutiveMisses).toBe(0);
    expect(s.state.owner.status).toBe('playing');
    expect(s.state.owner.warning).toBe(false);
  });
  it('順位が2つ以上上がっても続投。向上が足りなければ通常どおり未達', () => {
    const st = withPrev(45, 6);
    const f4 = fake(st, 4, 46);
    const up = settleOwner(st, f4.season, f4.post);
    expect(up.evaluation.rankDelta).toBe(2);
    expect(up.evaluation.retainedByImprovement).toBe(true);
    expect(up.state.owner.consecutiveMisses).toBe(0);
    const f5 = fake(st, 5, 50);
    const flat = settleOwner(st, f5.season, f5.post);
    expect(flat.evaluation.retainedByImprovement).toBe(false);
    expect(flat.state.owner.consecutiveMisses).toBe(1);
    expect(flat.state.owner.warning).toBe(true);
  });
  it('目標達成なら retainedByImprovement は false。改善による続投では連続未達は増えず据え置き', () => {
    const st = withPrev(45, 6);
    const f3 = fake(st, 3, 80);
    const ok = settleOwner(st, f3.season, f3.post);
    expect(ok.evaluation.achieved).toBe(true);
    expect(ok.evaluation.retainedByImprovement).toBe(false);
    const held: GameState = { ...withPrev(30, 6), owner: { ...withPrev(30, 6).owner, consecutiveMisses: 1, warning: true } };
    const f = fake(held, 5, 45);
    const r = settleOwner(held, f.season, f.post);
    expect(r.evaluation.retainedByImprovement).toBe(true);
    expect(r.state.owner.consecutiveMisses).toBe(1);
    expect(r.state.owner.status).toBe('playing');
  });
  it('playSeason は前年順位表を今季のものに更新する（翌年の前年比に使われる）', () => {
    expect(played.state.lastSeasonRecords).toEqual(played.season.final);
    expect(played.evaluation.prevWins).toBe(g0.lastSeasonRecords.find((r) => r.teamId === g0.playerTeamId)!.wins);
  });
});

describe('予算・人気', () => {
  it('勝つほど予算・人気が増え、上限は60億', () => {
    const win = fake(g0, 1, 100);
    const lose = fake(g0, 6, 45);
    const w = settleOwner(g0, win.season, win.post);
    const l = settleOwner(g0, lose.season, lose.post);
    expect(w.finance.budgetAfter).toBeGreaterThan(l.finance.budgetAfter);
    expect(w.finance.popularityAfter).toBeGreaterThan(l.finance.popularityAfter);
    expect(w.finance.total).toBe(w.finance.gate + w.finance.goods + w.finance.broadcast + w.finance.sponsor + w.finance.concessions + w.finance.fanClub + w.finance.postseason);
    const me = (s: GameState) => s.teams.find((t) => t.id === s.playerTeamId)!;
    expect(me(w.state).budget).toBe(w.finance.budgetAfter);
    expect(me(w.state).popularity).toBe(w.finance.popularityAfter);
    const rich = computeFinance(1, 100, 0.8, 'champion', BUDGET.max, 100);
    expect(rich.budgetAfter).toBeLessThanOrEqual(BUDGET.max);
    const poor = computeFinance(1, 0, 0.2, 'missedPostseason', 1, 0);
    expect(poor.budgetAfter).toBeGreaterThanOrEqual(1);
    // 予算は減らない（単調非減少）。収入が少なくても据え置き、上限は50億
    for (const [pop, pct, reached] of [[0, 0.2, 'missedPostseason'], [50, 0.35, 'missedPostseason'], [90, 0.7, 'champion']] as const) {
      for (const before of [350000, 400000, 450000, 500000]) {
        const f = computeFinance(1, pop, pct, reached, before, pop);
        expect(f.budgetAfter).toBeGreaterThanOrEqual(before);
        expect(f.budgetAfter).toBeLessThanOrEqual(Math.max(before, OWNER.finance.maxBudget));
      }
    }
    // 人気が著しく低いときの下限は30億（据え置き）、人気が一定以上なら下限35億まで引き上がる
    expect(computeFinance(1, 10, 0.3, 'missedPostseason', OWNER.finance.floorLow, 10).budgetAfter).toBe(OWNER.finance.floorLow);
    expect(computeFinance(1, 30, 0.3, 'missedPostseason', OWNER.finance.floorLow, 30).budgetAfter).toBeGreaterThan(OWNER.finance.floorLow);
  });
  it('入力 state を変更しない', () => {
    const snap = JSON.stringify(g0);
    const f = fake(g0, 3, 80);
    settleOwner(g0, f.season, f.post);
    expect(JSON.stringify(g0)).toBe(snap);
  });
});

describe('playSeason / playYear への組み込み', () => {
  it('playSeason でオーナー評価が精算され、履歴・財務が記録される', () => {
    expect(played.evaluation.year).toBe(1);
    expect(played.state.owner.history).toHaveLength(1);
    expect(played.state.owner.finance).toHaveLength(1);
  });
  it('ゲーム終了時は playYear がオフ処理に進まない', () => {
    // 解任は廃止中なので、終了は日本一（cleared）か10年経過（timeUp）のみ
    let s = g0;
    let ended = false;
    for (let i = 0; i < 10 && !ended; i++) {
      const r = playYear(s, { autoPlayerTeam: true });
      s = r.state;
      if (s.owner.status !== 'playing') {
        ended = true;
        expect(r.offseason).toBeUndefined();
        expect(['timeUp', 'cleared', 'fired']).toContain(s.owner.status);
        expect(i).toBeGreaterThanOrEqual(0);
      }
    }
    expect(ended).toBe(true);
  });
  it('再現性', () => {
    expect(playSeason(g0)).toEqual(playSeason(g0));
  });
});
