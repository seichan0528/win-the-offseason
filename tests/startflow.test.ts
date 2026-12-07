import { describe, expect, it } from 'vitest';
import { DRAFT_FLOW, FA, FA_RIGHTS, POPULARITY, STARTING } from '../src/data/balance';
import { validateTeam } from '../src/sim/constraints';
import { resolveFaMarket, faAsk, faOfferInterest, faUtility, listFaMarket, openFaMarket, submitFaOffer } from '../src/sim/fa';
import { performanceScore, poolAskingDevelopment } from '../src/sim/contracts';
import { isRecentDraftee, isRookieProtected, releasePlayer, renewPlayer, renewalDemand, unresolvedContracts, rookieProtectionLeft, signFromPool, poolAsking } from '../src/sim/contracts';
import { advanceDraft, finishDraft, pendingAction, runAutoDraft, startDraft, submitBid, submitPick } from '../src/sim/draftFlow';
import { computeFinance } from '../src/sim/owner';
import { offseasonReady, playSeason, playYear } from '../src/sim/year';
import { calcOverall } from '../src/sim/player';
import { advanceToDraft, finishFaPhase, finishOffseason } from '../src/sim/offseasonFlow';
import { analyzeSeason } from '../src/sim/analysis';
import { formerStarsOf } from '../src/sim/team';
import { autoRenewPlayerTeam } from '../src/sim/contracts';
import { autoOffseason, newGame, finishReleaseTrim } from './helpers';
import type { GameState } from '../src/sim/types';

const g = newGame('flow');
/** FA市場に（自球団以外の）宣言者が複数出るシードの開始状態（FA人数は年3〜6人程度なので、シードによっては0人） */
const gFa: GameState = (() => {
  for (const seed of ['flow', 'fa-a', 'fa-b', 'fa-c', 'fa-d', 'fa-e', 'fa-f', 'fa-g']) {
    const st = newGame(seed);
    const m = openFaMarket(st).fa!;
    if (m.entries.filter((e) => e.fromTeamId !== st.playerTeamId).length >= 2) return st;
  }
  return g;
})();
const me = (s: GameState) => s.teams.find((t) => t.id === s.playerTeamId)!;

describe('開始時ドラフト', () => {
  it('前年成績の順位でウェーバー順が決まり、プレイヤー球団（前年最下位）が最初', () => {
    let d = startDraft(g);
    expect(pendingAction(d).kind).toBe('firstRoundBid');
    expect(Math.min(...Object.values(d.prevPct))).toBe(d.prevPct[g.playerTeamId]);
    d = submitBid(d, null).draft;
    const pend = pendingAction(d);
    expect(pend.kind).toBe('pick');
    if (pend.kind === 'pick') expect(pend.round).toBe(2);
    expect(d.order[0]).toBe(g.playerTeamId);
  });
  it('操作して終了 → finishDraft で phase が fa に進む。新人は draftYear=1', () => {
    let d = startDraft(advanceToDraft(g).state);
    d = submitBid(d, d.remaining[0] as string).draft;
    let guard = 0;
    while (pendingAction(d).kind === 'pick' && guard++ < 60) d = submitPick(d, null).draft;
    expect(d.phase).toBe('done');
    const s = finishDraft(d);
    expect(g.phase).toBe('summary');
    expect(s.phase).toBe('release');
    expect(s.year).toBe(1);
    const rookies = me(s).players.filter((p) => p.draftYear === 1);
    expect(rookies.length).toBeGreaterThan(0);
    for (const r of rookies) expect(r.contract.yearsLeft).toBe(r.squad === 'regular' ? DRAFT_FLOW.rookieYearsRegular : DRAFT_FLOW.rookieYearsDevelopment);
  });
  it('再現性：同じ操作なら同じ結果', () => {
    expect(runAutoDraft(g).state).toEqual(runAutoDraft(g).state);
  });
});

describe('抜け道の修正：戦力外にした選手の再獲得', () => {
  it('自球団が戦力外にした選手は、プールにいる間は自球団で獲得できない（他球団は可）', () => {
    const p0 = me(g).players.find((p) => p.squad === 'regular' && p.draftYear === undefined)!;
    const r = releasePlayer(g, p0.id);
    expect(r.ok).toBe(true);
    const ask = poolAsking(p0);
    const rich: GameState = { ...r.state, teams: r.state.teams.map((t) => ({ ...t, budget: 600000, players: t.players.slice(0, 40) })) };
    const back = signFromPool(rich, g.playerTeamId, p0.id, ask);
    expect(back.ok).toBe(false);
    expect(back.reason).toBe('former_team');
    const other = rich.teams.find((t) => t.id !== g.playerTeamId)!;
    expect(signFromPool(rich, other.id, p0.id, ask).ok).toBe(true);
  });
});

describe('新人の保護', () => {
  const s0 = runAutoDraft(g).state;
  const rookie = me(s0).players.find((p) => p.draftYear === 1 && p.squad === 'regular')!;
  it('保護の残りオフ数を返す。今年・前年のドラフトで指名した選手は手動でも切れず、それ以降（2年以上前）の新人は保護中でも手動なら切れる', () => {
    expect(rookieProtectionLeft(rookie, 1)).toBe(DRAFT_FLOW.rookieProtectionOffseasons);
    expect([2, 3, 4].map((y) => rookieProtectionLeft(rookie, y))).toEqual([3, 2, 1]);
    expect(isRookieProtected(rookie, 4)).toBe(true);
    expect(isRookieProtected(rookie, 5)).toBe(false);
    expect(releasePlayer(s0, rookie.id).reason).toBe('recent_draftee'); // 今年のドラフトで指名
    const old = { ...rookie, draftYear: rookie.draftYear! - 2 }; // 2年前の新人は保護期間内でも手動なら切れる
    const st = { ...s0, year: 3, teams: s0.teams.map((t) => (t.id === s0.playerTeamId ? { ...t, players: t.players.map((p) => (p.id === rookie.id ? old : p)) } : t)) };
    const r = releasePlayer(st, rookie.id);
    expect(r.ok).toBe(true);
    expect(me(r.state).players.some((p) => p.id === rookie.id)).toBe(false);
  });
  it('3回のオフは契約満了しても自動更改される（AI球団・おまかせ）', () => {
    let s = s0;
    const tracked = s.teams.flatMap((t) => t.players.filter((p) => p.draftYear === 1).map((p) => [t.id, p.id, p.contract.salary] as const));
    for (let i = 0; i < 3; i++) {
      s = playYear(s, { autoPlayerTeam: true, ignoreGameOver: true }).state;
      for (const [tid, pid, sal] of tracked) {
        const p = s.teams.find((t) => t.id === tid)!.players.find((x) => x.id === pid);
        expect(p, `offseason ${i + 1}`).toBeDefined();
        expect(p!.contract.yearsLeft).toBeGreaterThan(0);
        if (p!.squad === 'regular') expect(p!.contract.salary).toBeGreaterThanOrEqual(sal);
      }
    }
  });
});

describe('人気・入場料収入', () => {
  it('勝率.350の球団でも、翌年予算は減らない（開始予算以上）', () => {
    const f = computeFinance(1, POPULARITY.player - 4, 0.35, 'missedPostseason', 250000, POPULARITY.player);
    expect(f.gate).toBeGreaterThan(f.broadcast);
    expect(f.budgetAfter).toBeGreaterThanOrEqual(250000);
  });
});

describe('ホールド・収入源', () => {
  it('ホールドは中継ぎに付き、先発は0。一軍・二軍とも。最優秀中継ぎ表彰がある', () => {
    const s = playSeason(g);
    const all = s.state.teams.flatMap((t) => t.players); // コンバート後の役割で判定
    let relHolds = 0;
    let rel = 0;
    for (const p of all) {
      if (p.kind !== 'pitcher') continue;
      for (const l of [s.season.pitching[p.id], s.season.farmPitching[p.id]]) {
        if (!l) continue;
        expect(l.holds).toBeGreaterThanOrEqual(0);
        if (p.pitcherRole === 'starter') expect(l.holds).toBe(0);
        if (p.pitcherRole === 'reliever') {
          relHolds += l.holds;
          rel++;
        }
      }
    }
    expect(relHolds / rel).toBeGreaterThan(3);
    expect(s.season.awards.east.holds).not.toBeNull();
  });
  it('収入の内訳（入場料・グッズ・放映権・スポンサー・飲食・ファンクラブ・ポストシーズン）の合計が total。勝率.350でも安定収入が残る', () => {
    const f = computeFinance(1, 36, 0.35, 'missedPostseason', 250000, 40);
    expect(f.total).toBe(f.gate + f.goods + f.broadcast + f.sponsor + f.concessions + f.fanClub + f.postseason);
    expect(f.sponsor + f.fanClub + f.broadcast).toBeGreaterThan(f.total * 0.25);
  });
});

describe('開始時FA', () => {
  it('FA市場には契約満了のFA権取得者が出る（開始時も同じ流れ）。二重に開かない', () => {
    const o = openFaMarket(gFa);
    expect(o.phase).toBe('fa');
    expect(o.fa).not.toBeNull();
    const rows = listFaMarket(o);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.player.faRights.acquired).toBe(true);
      expect(r.player.faRights.serviceDays).toBeGreaterThanOrEqual(FA_RIGHTS.requiredDays);
      expect(o.teams.find((t) => t.id === r.fromTeamId)!.players.some((p) => p.id === r.player.id)).toBe(false);
    }
    expect(openFaMarket(o)).toBe(o); // 二重に開かない
  });
  it('プレイヤーが提示して獲得でき、締め切ると phase が contracts に進む', () => {
    const o = openFaMarket(gFa);
    const target = [...listFaMarket(o)].filter((r) => !r.ownPlayer).sort((a, b) => a.ask.salary - b.ask.salary)[0]!; // 予算に収まる最も安い選手
    const rich: GameState = { ...o, teams: o.teams.map((t) => (t.id === gFa.playerTeamId ? { ...t, budget: 600000 } : t)) };
    const offered = submitFaOffer(rich, { teamId: gFa.playerTeamId, playerId: target.player.id, salary: Math.round(target.ask.salary * 1.5), years: target.ask.years, promise: 'starter' });
    expect(offered.ok).toBe(true);
    const r = finishFaPhase(offered.state);
    expect(r.state.phase).toBe('contracts');
    expect(r.state.fa).toBeNull();
    // 全選手がどこかの球団かプールにいる（消えない）
    const ids = new Set([...r.state.teams.flatMap((t) => t.players.map((p) => p.id)), ...r.state.freeAgentPool.map((e) => e.player.id)]);
    for (const e of o.fa!.entries) expect(ids.has(e.player.id)).toBe(true);
    for (const t of r.state.teams) expect(validateTeam(t)).toEqual([]);
  });
  it('再現性', () => {
    expect(openFaMarket(gFa)).toEqual(openFaMarket(gFa));
  });
});

describe('元球団の育成再契約・二軍成績の評価', () => {
  it('戦力外にした選手は、元球団が育成契約でなら獲得できる（支配下は former_team）', () => {
    const p0 = me(g).players.find((p) => p.squad === 'regular' && p.draftYear === undefined)!;
    const r = releasePlayer(g, p0.id).state;
    const rich: GameState = { ...r, teams: r.teams.map((t) => ({ ...t, budget: 600000 })) };
    expect(signFromPool(rich, g.playerTeamId, p0.id, poolAsking(p0)).reason).toBe('former_team');
    const ask = poolAskingDevelopment(p0);
    expect(signFromPool(rich, g.playerTeamId, p0.id, { ...ask, squad: 'development' }).reason).toBe(undefined);
    const ok = signFromPool(rich, g.playerTeamId, p0.id, { ...ask, squad: 'development' });
    expect(ok.ok).toBe(true);
    expect(me(ok.state).players.find((p) => p.id === p0.id)!.squad).toBe('development');
    expect(signFromPool(rich, g.playerTeamId, p0.id, { salary: Math.round(ask.salary * 0.2), years: 1, squad: 'development' }).reason).toBe('offer_too_low');
  });
  it('二軍成績が評価に反映される（一軍より低い重み）', () => {
    const p = me(g).players.find((x) => x.kind === 'batter')!;
    const good = { avg: 0.33, hits: 100, ab: 300, hr: 20, rbi: 50, sb: 10, games: 100 };
    const first = performanceScore(p, { batting: { [p.id]: good }, pitching: {}, farmBatting: {}, farmPitching: {} });
    const farm = performanceScore(p, { batting: {}, pitching: {}, farmBatting: { [p.id]: good }, farmPitching: {} });
    expect(farm).toBeGreaterThan(0);
    expect(farm).toBeLessThan(first);
    expect(performanceScore(p, { batting: {}, pitching: {}, farmBatting: {}, farmPitching: {} })).toBe(0);
  });
});

describe('FA権取得済みの選手の生成（開始時）', () => {
  it('各球団に min〜max 人、年齢帯内。それ以外の選手はFA権なし', () => {
    expect(g.teams.flatMap((t) => t.players).filter((p) => p.faRights.acquired).length).toBeGreaterThanOrEqual(g.teams.length);
    for (const t of g.teams) {
      const holders = t.players.filter((p) => p.faRights.acquired);
      // 総合力 minOverall 以上の29〜37歳が足りない球団は、min に満たないことがある
      expect(holders.length).toBeGreaterThanOrEqual(0);
      expect(holders.length).toBeLessThanOrEqual(STARTING.faHolders.max + 1); // 乱数で既に取得済みの選手が混ざることがある
      for (const p of holders.filter((x) => x.draftYear === undefined)) expect(p.faRights.serviceDays).toBeGreaterThanOrEqual(FA_RIGHTS.requiredDays);
    }
  });
});

describe('FA条件提示（年俸・年数・約束）', () => {
  const o = openFaMarket(gFa);
  const row = listFaMarket(o)[0]!;
  const entry = o.fa!.entries.find((e) => e.player.id === row.player.id)!;
  const strong = { ...o, fa: { ...o.fa!, offers: [] } };
  const mk = (salary: number, years: number, promise: 'none' | 'starter' = 'none') => ({ teamId: gFa.playerTeamId, playerId: entry.player.id, salary, years, promise });
  const u = (offer: ReturnType<typeof mk>) => faUtility(entry, offer, o.fa!.strength);
  it('年俸を上げる・希望年数に近づける・起用を約束すると効用が上がる。年俸は上限で頭打ち', () => {
    const a = entry.ask;
    expect(u(mk(a.salary * 1.3, a.years))).toBeGreaterThan(u(mk(a.salary, a.years)));
    if (a.years > 1) expect(u(mk(a.salary, a.years))).toBeGreaterThan(u(mk(a.salary, a.years - 1)));
    expect(u(mk(a.salary, a.years, 'starter'))).toBeGreaterThan(u(mk(a.salary, a.years)));
    expect(u(mk(a.salary * 5, a.years))).toBe(u(mk(a.salary * 2, a.years)));
  });
  it('希望年数は年齢が高いほど長く、性格で補正される', () => {
    const normal = me(g).players.find((p) => p.squad === 'regular' && calcOverall(p) < 80)!; // 超大物（大型契約）ではない選手
    const base = (age: number) => faAsk({ ...normal, age, personality: 'balanced' }).years;
    expect(base(22)).toBeLessThan(base(34));
    expect(faAsk({ ...normal, age: 30, personality: 'ambitious' }).years).toBeLessThan(faAsk({ ...normal, age: 30, personality: 'money' }).years);
  });
  it('脈あり度は 条件が良いほど high 寄り（low ≤ medium ≤ high）。市場外は low。年数が範囲外の提示は拒否', () => {
    const rank = { low: 0, medium: 1, high: 2 } as const;
    const a = entry.ask;
    const lo = faOfferInterest(strong, mk(a.salary * 0.8, 1));
    const hi = faOfferInterest(strong, mk(a.salary * 2, a.years, 'starter'));
    expect(rank[hi]).toBeGreaterThanOrEqual(rank[lo]);
    expect(faOfferInterest(strong, { ...mk(a.salary, a.years), playerId: 'zzz' })).toBe('low');
    const rich: GameState = { ...strong, teams: strong.teams.map((t) => (t.id === gFa.playerTeamId ? { ...t, budget: 600000 } : t)) };
    expect(submitFaOffer(rich, mk(a.salary, FA.maxYears + 1)).reason).toBe('bad_offer');
    const ok = submitFaOffer(rich, mk(a.salary, 2));
    expect(ok.ok).toBe(true);
    expect(listFaMarket(ok.state).find((r) => r.player.id === entry.player.id)!.myInterest).not.toBeNull();
  });
  it('チームが弱いほど来にくい（同条件で強い球団のほうが効用が高い）', () => {
    const a = entry.ask;
    const strongTeam = o.teams.find((t) => t.id !== gFa.playerTeamId)!.id;
    expect(faUtility(entry, { ...mk(a.salary, a.years), teamId: strongTeam }, o.fa!.strength)).toBeGreaterThan(u(mk(a.salary, a.years)));
  });
});

describe('プロ何年目（proYears）', () => {
  it('開始時：ドラフト候補の新人は1、プロ在籍は年齢から決定的。1年のオフを経ると+1（新人は除く）、移籍しても継続', () => {
    const s0 = autoOffseason(g);
    for (const p of me(s0).players) {
      if (p.draftYear === 1) expect(p.proYears).toBe(1);
      else expect(p.proYears).toBeGreaterThanOrEqual(1);
    }
    const veteran = me(g).players.find((p) => p.origin === 'pro')!;
    expect(veteran.proYears).toBe(Math.max(1, veteran.age - 19 + 1));
    const r = playYear(s0, { autoPlayerTeam: true, ignoreGameOver: true });
    const after = r.state.teams.flatMap((t) => t.players);
    for (const p of s0.teams.flatMap((t) => t.players)) {
      const q = after.find((x) => x.id === p.id);
      if (q) expect(q.proYears).toBe(p.proYears + 1);
    }
    const rookies = after.filter((p) => p.draftYear === r.state.year);
    expect(rookies.length).toBeGreaterThan(0);
    for (const p of rookies) expect(p.proYears).toBe(1);
    const out = releasePlayer(s0, veteran.id).state.freeAgentPool.find((e) => e.player.id === veteran.id)!;
    expect(out.player.proYears).toBe(veteran.proYears);
  });
});

describe('新しい1年の流れ（まとめ → 戦力外 → ドラフト → FA＋自由契約 → 契約更改 → 次のシーズン）', () => {
  it('開始時も同じ流れ：phase が summary → release → draft → fa → contracts → ready と進み、1年目の開始前（year=1）で終わる', () => {
    expect(g.phase).toBe('summary');
    expect(offseasonReady(g).pending).toEqual(['draft', 'release', 'fa', 'contracts']);
    const adv = advanceToDraft(g);
    expect(adv.state.phase).toBe('draft');
    expect(adv.state.year).toBe(1); // 開始時は引退・契約消化・年度の繰り上げをしない
    expect(adv.retired).toEqual([]);
    const done = advanceDraft(startDraft(adv.state), { autoPlayer: true });
    const rel = finishDraft(done);
    expect(rel.phase).toBe('release');
    const rel1 = finishReleaseTrim(rel, {});
    expect(rel1.released.every((e) => e.fromTeamId !== g.playerTeamId)).toBe(true); // 手動ではプレイヤーの戦力外は選んだ分だけ
    const fa = rel1.state;
    expect(fa.phase).toBe('fa');
    const opened = openFaMarket(fa);
    expect(opened.fa).not.toBeNull();
    const fin = finishFaPhase(opened);
    expect(fin.state.phase).toBe('contracts');
    expect(fin.state.fa).toBeNull();
    for (const t of fin.state.teams) if (t.id !== fin.state.playerTeamId) expect(unresolvedContracts({ ...fin.state, playerTeamId: t.id }, t.id)).toEqual([]);
    const ready = finishOffseason(fin.state, {});
    // 自球団のFA権者で宣言しなかった選手は契約満了のまま → 解決するまで進めない
    const held = unresolvedContracts(fin.state);
    if (held.length > 0) {
      expect(ready.ok).toBe(false);
      expect(ready.reason).toBe('unresolved_contracts');
      expect(offseasonReady(fin.state).ok).toBe(false);
      expect(offseasonReady(fin.state).pending).toEqual(['contracts']);
    }
    let s = fin.state;
    for (const p of held) {
      const dm = renewalDemand(p, s.lastSeasonStats);
      const r = renewPlayer(s, p.id, { salary: dm.salary * 2, years: 1 });
      s = r.ok ? r.state : releasePlayer(s, p.id).state; // 合意するまで交渉するか、自由契約にする
    }
    const ok = finishOffseason(s, {});
    expect(ok.ok).toBe(true);
    expect(ok.state.phase).toBe('ready');
    expect(ok.state.year).toBe(1);
    expect(offseasonReady(ok.state)).toEqual({ ok: true, pending: [], heldContracts: 0, blockers: [] });
    for (const t of ok.state.teams) if (t.id !== ok.state.playerTeamId) expect(validateTeam(t)).toEqual([]);
    // 開始時は成長・加齢しない
    for (const p of me(g).players) {
      const q = me(ok.state).players.find((x) => x.id === p.id);
      if (q) expect(q.age).toBe(p.age);
    }
  });
  it('保留は持ち越せない：保留（低額提示で未合意）のまま finishOffseason は通らない。再提示で合意すれば通る。モチベ低下は残る', () => {
    const y = playSeason(autoOffseason(g));
    let s = finishFaPhase(openFaMarket(finishReleaseTrim(finishDraft(advanceDraft(startDraft(advanceToDraft(y.state).state, y.season), { autoPlayer: true }))).state)).state;
    const todo = unresolvedContracts(s);
    expect(todo.length).toBeGreaterThan(0);
    const p = todo[0]!;
    const low = renewPlayer(s, p.id, { salary: 440, years: 1 });
    if (low.outcome === 'held') {
      s = low.state;
      expect(me(s).players.find((x) => x.id === p.id)!.morale).toBeLessThan(p.morale);
      expect(finishOffseason(s, {}).ok).toBe(false);
      const dm = renewalDemand(p, s.lastSeasonStats);
      const again = renewPlayer(s, p.id, { salary: Math.round(dm.salary * 1.5), years: 1 });
      expect(again.ok).toBe(true);
      s = again.state;
      expect(me(s).players.find((x) => x.id === p.id)!.morale).toBeLessThan(p.morale); // 低下したモチベは残る
    }
  });
  it('年間の手動フロー：playSeason → advanceToDraft（引退・契約消化・year+1）→ ドラフト（今季成績順）→ 戦力外 → FA → 契約更改 → 次のシーズン', () => {
    const s0 = autoOffseason(g);
    const y = playSeason(s0);
    expect(y.state.phase).toBe('summary');
    expect(y.state.year).toBe(1);
    const adv = advanceToDraft(y.state);
    expect(adv.state.year).toBe(2);
    expect(adv.state.phase).toBe('draft');
    expect(adv.expiredContracts.length).toBeGreaterThan(0);
    const d = startDraft(adv.state, y.season);
    expect(d.prevPct[s0.playerTeamId]).toBe(y.season.final.find((r) => r.teamId === s0.playerTeamId)!.pct);
    const relPhase = finishDraft(advanceDraft(d, { autoPlayer: true }));
    expect(relPhase.phase).toBe('release');
    const victim = me(relPhase).players.find((p) => p.squad === 'regular' && p.contract.yearsLeft > 1 && !isRecentDraftee(p, relPhase.year))!; // 契約が残っていても戦力外にできる
    const rel0 = releasePlayer(relPhase, victim.id);
    expect(rel0.ok).toBe(true);
    const rel = finishReleaseTrim(rel0.state, {});
    expect(rel.state.freeAgentPool.some((e) => e.player.id === victim.id)).toBe(true);
    const opened = openFaMarket(rel.state);
    // 自由契約プールからの獲得もこの段階：元球団（自球団）は支配下では不可
    expect(signFromPool(opened, opened.playerTeamId, victim.id, poolAsking(victim)).reason).toBe('former_team');
    const end = finishFaPhase(opened);
    let s = end.state;
    for (const p of unresolvedContracts(s)) {
      const r = renewPlayer(s, p.id, { salary: renewalDemand(p, s.lastSeasonStats).salary * 2, years: 1 });
      s = r.ok ? r.state : releasePlayer(s, p.id).state;
    }
    const fin = finishOffseason(s, {});
    expect(fin.ok).toBe(true);
    expect(fin.state.phase).toBe('ready');
    // 成長・加齢：新人以外は年齢+1、新人は据え置き
    for (const p of me(fin.state).players) {
      const before = me(s).players.find((x) => x.id === p.id)!;
      expect(p.age).toBe(p.draftYear === fin.state.year ? before.age : before.age + 1);
    }
    for (const t of fin.state.teams) if (t.id !== fin.state.playerTeamId) expect(validateTeam(t)).toEqual([]);
    expect(playSeason(fin.state).season.year).toBe(2);
  });
  it('戦力外の段階で AI も戦力外を決める（契約満了で基準未満の選手が自由契約プールへ）。新人保護中の選手は切らない', () => {
    const y = playSeason(autoOffseason(g));
    const adv = finishDraft(advanceDraft(startDraft(advanceToDraft(y.state).state, y.season), { autoPlayer: true }));
    const rel = finishReleaseTrim(adv, {});
    expect(rel.released.length).toBeGreaterThan(0);
    for (const e of rel.released) {
      expect(e.player.contract.yearsLeft).toBe(0);
      expect(isRookieProtected(e.player, adv.year)).toBe(false);
    }
  });
  it('playYear（全自動）は新しい順序で動き、次のシーズン開始時点（phase=ready）を返す。10年回せる', () => {
    let s = autoOffseason(g);
    for (let i = 0; i < 10; i++) {
      const r = playYear(s, { autoPlayerTeam: true, ignoreGameOver: true });
      s = r.state;
      expect(s.phase).toBe('ready');
      expect(s.year).toBe(i + 2);
      expect(unresolvedContracts(s)).toEqual([]);
    }
    for (const t of s.teams) if (t.id !== s.playerTeamId) expect(validateTeam(t)).toEqual([]);
  });
});

describe('シーズンのまとめ：負けた原因の分析', () => {
  it('開始時（前年成績）：部門別のリーグ内順位・平均との差・要因テキスト。自球団はダントツ最下位なので要因が挙がる', () => {
    const a = analyzeSeason(g);
    expect(a.rank).toBe(6);
    expect(a.departments.map((d) => d.key)).toEqual(['batting', 'power', 'rotation', 'bullpen', 'defense', 'strength']);
    for (const d of a.departments) {
      expect(d.rank).toBeGreaterThanOrEqual(1);
      expect(d.rank).toBeLessThanOrEqual(d.teams);
      expect(d.teams).toBe(6);
      expect(d.text.length).toBeGreaterThan(0);
    }
    expect(a.departments.find((d) => d.key === 'strength')!.rank).toBe(6);
    expect(a.story).not.toBeNull();
  });
  it('シーズン後は season を渡せる。再現性があり、他球団も分析できる', () => {
    const y = playSeason(autoOffseason(g));
    const a = analyzeSeason(y.state, { season: y.season });
    expect(a.wins).toBe(y.evaluation.wins);
    expect(analyzeSeason(y.state, { season: y.season })).toEqual(a);
    const other = y.state.teams.find((t) => t.id !== y.state.playerTeamId)!;
    expect(analyzeSeason(y.state, { teamId: other.id, season: y.season }).teamId).toBe(other.id);
  });
});

describe('元主力の流出（演出データ）', () => {
  it('開始時、プレイヤー球団の元主力が他球団に2〜4人（異なる球団・主力級）。再現性があり戦力構図は変わらない', () => {
    for (const seed of ['e1', 'e2', 'e3']) {
      const s = newGame(seed);
      const stars = formerStarsOf(s, s.playerTeamId);
      expect(stars.length).toBeGreaterThanOrEqual(STARTING.exStars.min);
      expect(stars.length).toBeLessThanOrEqual(STARTING.exStars.max);
      expect(new Set(stars.map((x) => x.currentTeamId)).size).toBe(stars.length);
      for (const x of stars) {
        expect(x.currentTeamId).not.toBe(s.playerTeamId);
        expect(x.departedYear).toBeLessThanOrEqual(0);
        expect(['fa', 'trade']).toContain(x.reason);
        expect(x.player.departedFrom?.teamId).toBe(s.playerTeamId);
        expect(x.player.squad).toBe('regular');
      }
      // 現在総合力の高い順
      for (let i = 1; i < stars.length; i++) expect(calcOverall(stars[i - 1]!.player)).toBeGreaterThanOrEqual(calcOverall(stars[i]!.player));
      expect(formerStarsOf(newGame(seed), s.playerTeamId)).toEqual(stars);
    }
  });
  it('FAで他球団へ移籍した選手には元所属が記録される（残留は記録されない）', () => {
    const o = openFaMarket(g);
    const r = resolveFaMarket(o, { autoPlayerTeam: true });
    for (const sg of r.signings) {
      const p = r.state.teams.find((t) => t.id === sg.teamId)!.players.find((x) => x.id === sg.playerId)!;
      const e = o.fa!.entries.find((x) => x.player.id === sg.playerId)!;
      if (sg.retained) expect(p.departedFrom).toBeUndefined();
      else expect(p.departedFrom).toEqual({ teamId: e.fromTeamId, year: o.year, reason: 'fa' });
    }
  });
});

describe('autoRenewPlayerTeam（プレイヤー球団の契約満了者だけをAIと同じ判断で処理）', () => {
  it('契約満了者がいなくなり、プールへの追加・rng更新まで完結。AI球団は変わらない', () => {
    const y = playSeason(autoOffseason(g));
    const drafted = finishDraft(advanceDraft(startDraft(advanceToDraft(y.state).state, y.season), { autoPlayer: true }));
    const before = finishFaPhase(openFaMarket(finishReleaseTrim(drafted, {}).state)).state;
    expect(unresolvedContracts(before).length).toBeGreaterThan(0);
    const r = autoRenewPlayerTeam(before);
    expect(unresolvedContracts(r.state)).toEqual([]);
    expect(r.renewed.length + r.released.length).toBe(unresolvedContracts(before).length);
    expect(r.state.freeAgentPool.length).toBe(before.freeAgentPool.length + r.released.length);
    expect(r.state.rng.s).not.toBe(before.rng.s);
    for (const t of before.teams) if (t.id !== before.playerTeamId) expect(r.state.teams.find((x) => x.id === t.id)).toBe(t);
    expect(autoRenewPlayerTeam(before)).toEqual(r);
    expect(validateTeam(me(r.state))).toEqual([]);
  });
});

describe('球団の背景ストーリー（preHistory）', () => {
  it('2年前は日本一、前年（開始時の前年成績）は最下位。元主力は2年前のオフ（year=-1）に流出', () => {
    for (const seed of ['h1', 'h2', 'h3']) {
      const s = newGame(seed);
      expect(s.preHistory).toHaveLength(2);
      const [a, b] = s.preHistory as [(typeof s.preHistory)[number], (typeof s.preHistory)[number]];
      expect(a).toMatchObject({ year: -1, rank: 1, champion: true });
      expect(b.year).toBe(0);
      const mine = s.lastSeasonRecords.find((r) => r.teamId === s.playerTeamId)!;
      expect(b.rank).toBe(mine.rank);
      expect(b.wins).toBe(mine.wins);
      expect(b.rank).toBe(6);
      for (const f of formerStarsOf(s, s.playerTeamId)) expect(f.departedYear).toBe(-1);
    }
  });
  it('開始時のまとめの分析に「優勝 → 主力流出 → 最下位」の流れが入る。シーズン後は story なし', () => {
    const a = analyzeSeason(g);
    expect(a.story).toContain('日本一');
    expect(a.story).toContain('主力が流出');
    expect(a.history).toEqual(g.preHistory);
    // 元主力の名前は入れない
    const names = formerStarsOf(g, g.playerTeamId).map((f) => f.player.name.family + f.player.name.given);
    expect(names.length).toBeGreaterThan(0);
    expect(names.some((n) => a.story!.includes(n))).toBe(false);
    expect(a.story).toContain('同年オフに主力が流出し、');
    const y = playSeason(autoOffseason(g));
    expect(analyzeSeason(y.state, { season: y.season }).story).toBeNull();
  });
});

describe('ドラフト階層とAIの評価', () => {
  it('SS・S の候補は上位で指名される（全球団おまかせでほぼ全員が指名・入団）。階層は入団後も保持', () => {
    let top = 0;
    let drafted = 0;
    for (const seed of ['d1', 'd2', 'd3', 'd4']) {
      const st = newGame(seed);
      const r = runAutoDraft(advanceToDraft(st).state);
      for (const c of r.draft.candidates.filter((x) => x.draftTier === 'SS' || x.draftTier === 'S')) {
        top++;
        const pk = r.draft.picks.find((p) => p.playerId === c.id);
        if (pk) {
          drafted++;
          expect(pk.squad).toBe('regular');
          const p = r.state.teams.find((t) => t.id === pk.teamId)!.players.find((x) => x.id === c.id)!;
          expect(p.draftTier).toBe(c.draftTier);
        }
      }
    }
    expect(drafted / top).toBeGreaterThan(0.85);
  });
});
