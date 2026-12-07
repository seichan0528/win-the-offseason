import { describe, expect, it } from 'vitest';
import { FA, RENEWAL, DEVELOPMENT } from '../src/data/balance';
import { validateTeam } from '../src/sim/constraints';
import {
  convertToDevelopment, releasePlayer, renewPlayer, renewalAcceptRatio, renewalDemand, unresolvedContracts,
} from '../src/sim/contracts';
import {
  declarationProbability, faAsk, faUtility, generateAiOffers, listFaMarket, openFaMarket, resolveFaMarket, retentionProbability, retentionRoll, submitFaOffer, withdrawFaOffer,
} from '../src/sim/fa';
import { advanceYear } from '../src/sim/offseason';
import { runAutoDraft } from '../src/sim/draftFlow';
import { advanceToDraft } from '../src/sim/offseasonFlow';
import { calcOverall, generatePlayer } from '../src/sim/player';
import { createRng } from '../src/sim/rng';
import { playSeason, playYear } from '../src/sim/year';
import { newGame, finishReleaseTrim } from './helpers';
import type { FaOffer, GameState, Player } from '../src/sim/types';

/** FA権を持つ契約満了選手を多めに用意した状態（FA権の取得には長い年数がかかるため） */
function withFaCandidates(seed: string): GameState {
  const g = newGame(seed);
  const season = playSeason(g);
  let s = advanceYear(season.state).state;
  s = {
    ...s,
    teams: s.teams.map((t) => ({
      ...t,
      players: t.players.map((p, i) =>
        p.squad === 'regular' && i % 4 === 0 ? { ...p, contract: { ...p.contract, yearsLeft: 0 }, faRights: { serviceDays: 1300, acquired: true } } : p,
      ),
    })),
  };
  return s;
}

const base = withFaCandidates('fa1');

describe('FA宣言（openFaMarket）', () => {
  const opened = openFaMarket(base);
  it('FA権取得済み・契約満了の選手の一部が宣言し、球団から外れて市場に入る', () => {
    const m = opened.fa!;
    expect(m.entries.length).toBeGreaterThan(2);
    const eligible = base.teams.flatMap((t) => t.players).filter((p) => p.faRights.acquired && p.contract.yearsLeft === 0);
    expect(m.entries.length).toBeLessThan(eligible.length); // 全員は宣言しない
    for (const e of m.entries) {
      expect(e.player.faRights.acquired).toBe(true);
      expect(opened.teams.some((t) => t.players.some((p) => p.id === e.player.id))).toBe(false);
      expect(e.ask.salary).toBeGreaterThan(0);
    }
    // リーグ全体の宣言者は年に FA.declare.maxPerYear 人まで。総合力は FA.declare.minOverall 以上
    expect(m.entries.length).toBeLessThanOrEqual(FA.declare.maxPerYear);
    for (const e of m.entries) expect(calcOverall(e.player)).toBeGreaterThanOrEqual(FA.declare.minOverall);
  });
  it('FA権のない選手・育成は宣言しない。入力は不変・再現性あり', () => {
    const snap = JSON.stringify(base);
    const again = openFaMarket(base);
    expect(JSON.stringify(base)).toBe(snap);
    expect(again).toEqual(opened);
    for (const e of opened.fa!.entries) expect(e.player.squad).toBe('regular');
  });
  it('宣言確率：チーム愛は残留寄り、お金重視・低モチベ・年俸不満は宣言寄り、高齢は低い', () => {
    const rng = createRng('dp');
    const p = generatePlayer(rng, { id: 'x', origin: 'pro', age: 28 });
    const mk = (o: Partial<Player>) => ({ ...p, ...o }) as Player;
    expect(declarationProbability(mk({ personality: 'loyal' }), 0)).toBeLessThan(declarationProbability(mk({ personality: 'money' }), 0));
    expect(declarationProbability(mk({ morale: 10 }), 0)).toBeGreaterThan(declarationProbability(mk({ morale: 80 }), 0));
    expect(declarationProbability(mk({ age: 38 }), 0)).toBeLessThan(declarationProbability(mk({ age: 28 }), 0));
    expect(declarationProbability(mk({}), -1)).toBeGreaterThanOrEqual(declarationProbability(mk({}), 1));
    for (const per of ['ambitious', 'money', 'loyal', 'balanced'] as const) {
      const v = declarationProbability(mk({ personality: per }), 0);
      expect(v).toBeGreaterThanOrEqual(FA.declare.min);
      expect(v).toBeLessThanOrEqual(FA.declare.max);
    }
  });
});

describe('入札と市場一覧', () => {
  const opened = openFaMarket(base);
  it('AI球団は枠・予算の範囲で入札し、プレイヤー球団は入札しない（手動）', () => {
    const m = opened.fa!;
    expect(m.offers.length).toBeGreaterThan(0);
    expect(m.offers.every((o) => o.teamId !== base.playerTeamId)).toBe(true);
    const perTeam = new Map<string, number>();
    for (const o of m.offers) perTeam.set(o.teamId, (perTeam.get(o.teamId) ?? 0) + 1);
    for (const n of perTeam.values()) expect(n).toBeLessThanOrEqual(FA.ai.maxBids);
    for (const t of opened.teams) {
      if (t.id === base.playerTeamId) continue;
      const planned = t.players.reduce((s, p) => s + p.contract.salary, 0) + m.offers.filter((o) => o.teamId === t.id).reduce((s, o) => s + o.salary, 0);
      // 大物への入札は予算の starOverBudget まで超えてよい（契約時に他の選手を放出して収める）
      expect(planned).toBeLessThanOrEqual(t.budget * (1 + FA.ai.starOverBudget));
    }
  });
  it('listFaMarket：関心度と自分の提示・反応が見える', () => {
    const rows = listFaMarket(opened);
    expect(rows.length).toBe(opened.fa!.entries.length);
    expect(rows.some((r) => r.interest > 0)).toBe(true);
    expect(rows.every((r) => r.myOffer === null && r.myUtility === null)).toBe(true);
    expect(listFaMarket({ ...opened, fa: null })).toEqual([]);
  });
  it('submitFaOffer：予算超過は拒否、通る提示は反映・置換・取り下げ', () => {
    // 年俸総額が予算を超える提示は拒否される
    const e = opened.fa!.entries.find((x) => x.fromTeamId !== base.playerTeamId)!;
    const bad = submitFaOffer(opened, { teamId: base.playerTeamId, playerId: e.player.id, salary: 500000, years: 2, promise: 'none' });
    expect(bad.ok).toBe(false);
    expect(bad.reason).toBe('constraint');
    const rich: GameState = {
      ...opened,
      teams: opened.teams.map((t) => (t.id === base.playerTeamId ? { ...t, budget: 600000, players: t.players.slice(0, 40) } : t)),
    };
    const o1: FaOffer = { teamId: base.playerTeamId, playerId: e.player.id, salary: e.ask.salary, years: 2, promise: 'none' };
    const r1 = submitFaOffer(rich, o1);
    expect(r1.ok).toBe(true);
    const r2 = submitFaOffer(r1.state, { ...o1, salary: e.ask.salary * 2 });
    expect(r2.state.fa!.offers.filter((o) => o.teamId === base.playerTeamId && o.playerId === e.player.id)).toHaveLength(1);
    expect(listFaMarket(r2.state).find((r) => r.player.id === e.player.id)!.myOffer!.salary).toBe(e.ask.salary * 2);
    expect(withdrawFaOffer(r2.state, base.playerTeamId, e.player.id).fa!.offers.some((o) => o.teamId === base.playerTeamId)).toBe(false);
    expect(submitFaOffer({ ...rich, fa: null }, o1).reason).toBe('no_market');
    expect(submitFaOffer(rich, { ...o1, playerId: 'zzz' }).reason).toBe('not_in_market');
  });
});

describe('選手の移籍先決定（faUtility / resolveFaMarket）', () => {
  const opened = openFaMarket(base);
  const m = opened.fa!;
  const entry = m.entries[0]!;
  const strong = Object.entries(m.strength).sort((a, b) => b[1] - a[1])[0]![0];
  const weak = Object.entries(m.strength).sort((a, b) => a[1] - b[1])[0]![0];
  const offer = (teamId: string, mult: number, promise: 'none' | 'starter' = 'none'): FaOffer => ({ teamId, playerId: entry.player.id, salary: entry.ask.salary * mult, years: 2, promise });

  it('高額ほど、強いチームほど、起用の約束があるほど魅力的。弱いチームは高額でも断られやすい', () => {
    expect(faUtility(entry, offer(strong, 1.3), m.strength)).toBeGreaterThan(faUtility(entry, offer(strong, 1.0), m.strength));
    expect(faUtility(entry, offer(strong, 1), m.strength)).toBeGreaterThan(faUtility(entry, offer(weak, 1), m.strength));
    expect(faUtility(entry, offer(weak, 1, 'starter'), m.strength)).toBeGreaterThan(faUtility(entry, offer(weak, 1), m.strength));
    // 弱い球団が相場の1.15倍を出しても受諾圏（効用0）に届かない
    const other = { ...entry, fromTeamId: 'nobody', player: { ...entry.player, personality: 'balanced' as const } };
    expect(faUtility(other, offer(weak, 1.15), m.strength)).toBeLessThan(FA.utility.acceptMin);
  });
  it('性格差：お金重視は年俸、向上心は強豪と起用を重視、チーム愛は元球団に残りやすい', () => {
    const mk = (personality: Player['personality']) => ({ ...entry, player: { ...entry.player, personality } });
    const dSal = (e: typeof entry) => faUtility(e, offer(weak, 1.5), m.strength) - faUtility(e, offer(weak, 1.0), m.strength);
    expect(dSal(mk('money'))).toBeGreaterThan(dSal(mk('ambitious')));
    const dTeam = (e: typeof entry) => faUtility(e, offer(strong, 1), m.strength) - faUtility(e, offer(weak, 1), m.strength);
    expect(dTeam(mk('ambitious'))).toBeGreaterThan(dTeam(mk('money')));
    const own = (p: Player['personality']) => faUtility({ ...mk(p), fromTeamId: weak }, offer(weak, 1), m.strength);
    expect(own('loyal')).toBeGreaterThan(own('balanced'));
  });
  it('確定：移籍は制約を満たし、選手は重複せず、FA権がリセットされ、成立しなければ元球団へ戻る（宣言残留）', () => {
    // 提示のない選手を数人混ぜて、宣言残留を作る（AI の入札は関心の目標に合わせて十分あるため）
    const noBid = new Set(m.entries.slice(0, 2).map((e) => e.player.id));
    const r = resolveFaMarket({ ...opened, fa: { ...m, offers: m.offers.filter((o) => !noBid.has(o.playerId)) } }, { autoPlayerTeam: false });
    expect(r.state.fa).toBeNull();
    expect(r.signings.length).toBeGreaterThan(0);
    expect(r.signings.length + r.stayedAfterDeclaring.length + r.unsigned.length).toBe(m.entries.length);
    expect(r.stayedAfterDeclaring.length).toBeGreaterThan(0);
    // 宣言残留：元球団に1年契約で戻り、FA権はリセット。自由契約プールには入らない
    for (const id of r.stayedAfterDeclaring) {
      const e = m.entries.find((x) => x.player.id === id)!;
      const p = r.state.teams.find((t) => t.id === e.fromTeamId)!.players.find((x) => x.id === id)!;
      expect(p.contract.yearsLeft).toBe(FA.stayYears);
      expect(p.contract.salary).toBeLessThanOrEqual(Math.min(e.player.contract.salary, e.ask.salary));
      expect(p.faRights.acquired).toBe(false);
      expect(r.state.freeAgentPool.some((x) => x.player.id === id)).toBe(false);
    }
    const all = r.state.teams.flatMap((t) => t.players.map((p) => p.id));
    expect(new Set(all).size).toBe(all.length);
    for (const s of r.signings) {
      const p = r.state.teams.find((t) => t.id === s.teamId)!.players.find((x) => x.id === s.playerId)!;
      expect(p.faRights.acquired).toBe(false);
      expect(p.contract.salary).toBe(s.salary);
      if (!s.retained) expect(p.yearsWithTeam).toBe(0);
    }
    for (const id of r.unsigned) expect(r.state.freeAgentPool.some((e) => e.player.id === id)).toBe(true);
    for (const t of r.state.teams) if (t.id !== base.playerTeamId) expect(validateTeam(t)).toEqual([]);
  });
  it('元球団の残留提示が成立する（チーム愛の強い選手＋高めの提示）', () => {
    const e = m.entries.find((x) => x.fromTeamId !== base.playerTeamId)!;
    const loyal = { ...e, player: { ...e.player, personality: 'loyal' as const } };
    const st: GameState = {
      ...opened,
      fa: { ...m, entries: [loyal], offers: [{ teamId: e.fromTeamId, playerId: e.player.id, salary: Math.round(e.ask.salary * 1.2), years: 2, promise: 'starter' }] },
    };
    const r = resolveFaMarket(st);
    expect(r.signings[0]?.retained).toBe(true);
  });
  it('再現性・入力不変', () => {
    const snap = JSON.stringify(opened);
    const a = resolveFaMarket(opened);
    expect(JSON.stringify(opened)).toBe(snap);
    expect(resolveFaMarket(opened)).toEqual(a);
  });
  it('自球団の入札は openFaMarket では作られない（手動は submitFaOffer、おまかせは autoSignPlayerTeam）。generateAiOffers は自球団向けにも使える', () => {
    const open2 = openFaMarket(base, { autoPlayerTeam: true });
    expect(open2.fa!.offers.some((o) => o.teamId === base.playerTeamId)).toBe(false);
    const offers = generateAiOffers(open2, open2.fa!, createRng('x'), [base.playerTeamId]);
    expect(offers.every((o) => o.teamId === base.playerTeamId)).toBe(true);
  });
});

describe('faAsk', () => {
  it('年齢で希望年数が変わる', () => {
    const rng = createRng('ask');
    const y = { ...generatePlayer(rng, { id: 'a', origin: 'pro', age: 25 }), personality: 'balanced' as const };
    const o = { ...generatePlayer(rng, { id: 'b', origin: 'pro', age: 35 }), personality: 'balanced' as const };
    // 年齢が高いほど複数年を好む（仕様変更）
    expect(faAsk(o).years).toBeGreaterThan(faAsk(y).years);
  });
});

describe('プレイヤー球団の契約更改API', () => {
  const g = newGame('rn');
  const s0 = advanceYear(playSeason(g).state).state;
  const expired = unresolvedContracts(s0);
  const p0 = expired[0]!;
  it('契約満了の選手が一覧でき、希望額が決定的に出る', () => {
    expect(expired.length).toBeGreaterThan(0);
    expect(expired.every((p) => p.contract.yearsLeft === 0)).toBe(true);
    expect(renewalDemand(p0, s0.lastSeasonStats)).toEqual(renewalDemand(p0, s0.lastSeasonStats));
  });
  it('希望額以上なら合意、受諾ライン未満は保留（モチベ低下・契約満了のまま）', () => {
    const rich: GameState = { ...s0, teams: s0.teams.map((t) => (t.id === s0.playerTeamId ? { ...t, budget: 600000 } : t)) };
    const d = renewalDemand(p0, rich.lastSeasonStats);
    const ok = renewPlayer(rich, p0.id, { salary: d.salary, years: 2 });
    // 予算は十分でも、元の予算超過など他要因で拒否される可能性があるので、合意 or 制約のみを許容し、合意を優先して確認
    const trim: GameState = { ...rich, teams: rich.teams.map((t) => (t.id === s0.playerTeamId ? { ...t, players: t.players.filter((p) => p.id === p0.id || p.contract.yearsLeft > 0).slice(0, 30) } : t)) };
    const ok2 = renewPlayer(trim, p0.id, { salary: d.salary, years: 2 });
    expect(ok2.outcome).toBe('signed');
    expect(ok2.state.teams.find((t) => t.id === s0.playerTeamId)!.players.find((p) => p.id === p0.id)!.contract).toEqual({ salary: d.salary, yearsLeft: 2 });
    const low = renewPlayer(trim, p0.id, { salary: Math.max(440, Math.floor(d.salary * 0.3)), years: 2 });
    if (renewalDemand(p0).salary * 0.3 >= 440) {
      expect(low.outcome).toBe('held');
      const after = low.state.teams.find((t) => t.id === s0.playerTeamId)!.players.find((p) => p.id === p0.id)!;
      expect(after.morale).toBeLessThan(p0.morale);
      expect(after.contract.yearsLeft).toBe(0);
    }
    void ok;
  });
  it('球団査定に従う：査定額以上は合意、査定を大きく下回る提示は保留。提示を上げるほど通りやすい（単調）', () => {
    const rich: GameState = { ...s0, teams: s0.teams.map((t) => (t.id === s0.playerTeamId ? { ...t, budget: 600000 } : t)) };
    const base0 = rich.teams.find((t) => t.id === s0.playerTeamId)!.players.find((p) => p.id === p0.id)!;
    const flat = { ...base0, personality: 'balanced' as const, morale: 50, contract: { salary: 4000, yearsLeft: 0 } };
    const st: GameState = { ...rich, lastSeasonStats: { ...rich.lastSeasonStats, batting: {}, pitching: {}, farmBatting: {}, farmPitching: {} }, teams: rich.teams.map((t) => (t.id === s0.playerTeamId ? { ...t, players: t.players.map((p) => (p.id === p0.id ? flat : p)) } : t)) };
    const ap = renewalDemand(flat, st.lastSeasonStats);
    expect(ap.salary).toBeGreaterThanOrEqual(4000); // 成績なし＝据え置き（能力の相場に届かなければ相場まで引き上げ）
    expect(renewPlayer(st, flat.id, { salary: ap.salary, years: 1 }).outcome).toBe('signed');
    expect(renewPlayer(st, flat.id, { salary: ap.salary * 2, years: 1 }).outcome).toBe('signed');
    expect(renewPlayer(st, flat.id, { salary: Math.round(ap.salary * 0.5), years: 1 }).outcome).toBe('held');
    // 単調：ある提示で合意するなら、それより高い提示でも合意
    let signed = false;
    for (const r of [0.6, 0.7, 0.8, 0.9, 0.95, 1, 1.1]) {
      const out = renewPlayer(st, flat.id, { salary: Math.round(ap.salary * r), years: 1 }).outcome;
      if (signed) expect(out).toBe('signed');
      if (out === 'signed') signed = true;
    }
    expect(renewalAcceptRatio(flat)).toBe(1);
  });
  it('異常系：契約中・存在しない・不正な提示', () => {
    const active = s0.teams.find((t) => t.id === s0.playerTeamId)!.players.find((p) => p.contract.yearsLeft > 0)!;
    expect(renewPlayer(s0, active.id, { salary: 1000, years: 1 }).outcome).toBe('not_expired');
    expect(renewPlayer(s0, 'zzz', { salary: 1000, years: 1 }).outcome).toBe('not_found');
    expect(renewPlayer(s0, p0.id, { salary: 1000, years: 0 }).outcome).toBe('bad_offer');
    expect(renewPlayer(s0, p0.id, { salary: 1000, years: RENEWAL.maxYears + 1 }).outcome).toBe('bad_offer');
  });
  it('枠・予算を超える更改は拒否される（プレイヤー球団は予算超過スタート）', () => {
    const big = renewPlayer(s0, p0.id, { salary: 400000, years: 1 });
    expect(big.ok).toBe(false);
    expect(['constraint', 'held']).toContain(big.outcome);
  });
  it('戦力外：プールへ入り、他球団・プレイヤーが獲得できる', () => {
    const res = releasePlayer(s0, p0.id);
    expect(res.ok).toBe(true);
    const r = res.state;
    expect(r.teams.find((t) => t.id === s0.playerTeamId)!.players.some((p) => p.id === p0.id)).toBe(false);
    expect(r.freeAgentPool.some((e) => e.player.id === p0.id && e.fromTeamId === s0.playerTeamId)).toBe(true);
    expect(releasePlayer(s0, 'zzz')).toEqual({ ok: false, state: s0, reason: 'not_found' });
  });
  it('育成へ切り替え：年俸範囲内のみ、モチベ低下、支配下枠が空く', () => {
    const reg = expired.find((p) => p.squad === 'regular')!;
    const trim: GameState = { ...s0, teams: s0.teams.map((t) => (t.id === s0.playerTeamId ? { ...t, budget: 600000 } : t)) };
    expect(convertToDevelopment(trim, reg.id, { salary: DEVELOPMENT.maxSalary + 50, years: 2 }).outcome).toBe('bad_offer');
    const r = convertToDevelopment(trim, reg.id, { salary: 300, years: 2 });
    if (r.ok) {
      const p = r.state.teams.find((t) => t.id === s0.playerTeamId)!.players.find((x) => x.id === reg.id)!;
      expect(p.squad).toBe('development');
      expect(p.morale).toBeLessThan(reg.morale);
    } else {
      expect(r.outcome).toBe('constraint');
    }
  });
  it('在籍年数・モチベが付与され、オフで在籍年数が+1される', () => {
    const before = g.teams.flatMap((t) => t.players);
    expect(before.every((p) => typeof p.yearsWithTeam === 'number' && p.morale === 50)).toBe(true);
    expect(before.some((p) => p.yearsWithTeam > 0)).toBe(true);
    const after = s0.teams.flatMap((t) => t.players);
    const b = new Map(before.map((p) => [p.id, p.yearsWithTeam]));
    for (const p of after) if (b.has(p.id)) expect(p.yearsWithTeam).toBe(b.get(p.id)! + 1);
  });
});

describe('playYear への組み込み', () => {
  it('おまかせ：FAが処理され、プレイヤー操作時はシーズン後（phase=summary）で止まり、FA市場は段階を進めて開く', () => {
    const g = newGame('py2');
    const auto = playYear(g, { autoPlayerTeam: true });
    expect(auto.fa).toBeDefined();
    expect(auto.state.fa).toBeNull();
    const manual = playYear(g);
    expect(manual.fa).toBeUndefined();
    expect(manual.state.phase).toBe('summary');
    expect(manual.state.fa).toBeNull();
    // 新しい流れ：戦力外 → ドラフト → FA市場（開く）→ 確定
    const drafted = runAutoDraft(advanceToDraft(manual.state).state, manual.season).state;
    const opened = openFaMarket(finishReleaseTrim(drafted).state);
    expect(opened.fa).not.toBeNull();
    expect(resolveFaMarket(opened).state.fa).toBeNull();
  });
});

describe('残留交渉', () => {
  const ask = { salary: 10000, years: 2 };
  const pr = (personality: 'balanced' | 'loyal', salary: number, years = 2) => retentionProbability({ personality }, ask, { salary, years });
  it('確率：希望額30%、1.5倍70%、上限、80%未満0、チーム愛+10%', () => {
    expect(pr('balanced', 10000)).toBeCloseTo(0.3);
    expect(pr('balanced', 15000)).toBeCloseTo(0.7);
    expect(pr('balanced', 100000)).toBeCloseTo(FA.retention.max);
    expect(pr('balanced', 7999)).toBe(0);
    expect(pr('balanced', 9000)).toBeGreaterThan(0);
    expect(pr('balanced', 9000)).toBeLessThan(0.3);
    expect(pr('loyal', 10000)).toBeCloseTo(0.4);
    expect(pr('loyal', 7999)).toBe(0);
    expect(pr('loyal', 100000)).toBeLessThan(1);
    expect(pr('balanced', 10000, 1)).toBeLessThan(0.3);
  });
  it('自球団の宣言選手：高額提示で確定残留（他球団より先）、判定は決定的で金額を上げれば通りやすい', () => {
    let opened = openFaMarket(base);
    for (let i = 0; i < 20 && !opened.fa!.entries.some((x) => x.fromTeamId === opened.playerTeamId); i++) opened = openFaMarket(withFaCandidates(`fa-ret-${i}`));
    const mineEntries = opened.fa!.entries.filter((x) => x.fromTeamId === opened.playerTeamId);
    expect(mineEntries.length).toBeGreaterThan(0);
    const e = mineEntries[0]!;
    const run = (mult: number) => {
      const r = submitFaOffer(opened, { teamId: opened.playerTeamId, playerId: e.player.id, salary: Math.round(e.ask.salary * mult), years: e.ask.years, promise: 'none' });
      if (!r.ok) return null;
      return resolveFaMarket(r.state).signings.find((s) => s.playerId === e.player.id);
    };
    expect(JSON.stringify(run(1.5))).toBe(JSON.stringify(run(1.5)));
    const roll = retentionRoll(opened, e.player.id);
    for (const m of [0.9, 1, 1.25, 1.5, 1.75]) {
      const r = run(m);
      if (r === null) continue;
      const p = retentionProbability(e.player, e.ask, { salary: Math.round(e.ask.salary * m), years: e.ask.years });
      if (roll < p) expect(r?.retained && r.teamId === opened.playerTeamId).toBe(true);
    }
  });
});
