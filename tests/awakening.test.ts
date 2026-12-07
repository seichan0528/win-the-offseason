import { describe, expect, it } from 'vitest';
import { AWAKENING, GROWTH } from '../src/data/balance';
import { awakenedPlayers, awakeningChance, maybeAwaken } from '../src/sim/awakening';
import { generateDraftCandidates } from '../src/sim/draft';
import { advanceDraft, runAutoDraft, startDraft } from '../src/sim/draftFlow';
import { growPlayer } from '../src/sim/growth';
import { finishFaPhase, finishOffseason, finishRelease, advanceToDraft } from '../src/sim/offseasonFlow';
import { openFaMarket } from '../src/sim/fa';
import { calcOverall, calcPotentialOverall } from '../src/sim/player';
import { createRng } from '../src/sim/rng';
import { scoutingReport } from '../src/sim/scouting';
import { newGame } from './helpers';
import type { GameState, Player } from '../src/sim/types';

const pool = Array.from({ length: 300 }, (_, i) => generateDraftCandidates(createRng(`aw${i}`), 1).candidates).flat();
const hidden = pool.filter((p) => p.hiddenCeiling !== undefined);

describe('覚醒の素質（隠れた潜在）', () => {
  it('出現率は候補100人中1〜2人程度。SS・S 層にはいない。素質は覚醒後の潜在の範囲', () => {
    const perDraft = hidden.length / 300;
    expect(perDraft).toBeGreaterThan(0.8);
    expect(perDraft).toBeLessThan(3);
    expect(hidden.every((p) => p.draftTier !== 'SS' && p.draftTier !== 'S')).toBe(true);
    for (const p of hidden) {
      expect(p.hiddenCeiling).toBeGreaterThanOrEqual(AWAKENING.ceiling[0]);
      expect(p.hiddenCeiling).toBeLessThanOrEqual(AWAKENING.ceiling[1]);
      expect(p.awakenedYear).toBeUndefined();
    }
    // 主に B・C 層
    const bc = hidden.filter((p) => p.draftTier === 'B' || p.draftTier === 'C').length;
    expect(bc / hidden.length).toBeGreaterThan(0.7);
    // 表の（スカウトに見える）潜在は素質より十分低い
    const avgVisible = hidden.reduce((s, p) => s + calcPotentialOverall(p), 0) / hidden.length;
    expect(avgVisible).toBeLessThan(AWAKENING.ceiling[0]);
  });
});

describe('スカウト評・AI は素質を見ない', () => {
  it('素質があっても評価（見出し・コメント）は変わらない。匂わせの一言は確実なヒントではない', () => {
    for (const p of hidden.slice(0, 60)) {
      const plain: Player = { ...p, hiddenCeiling: undefined };
      const a = scoutingReport(p);
      const b = scoutingReport(plain);
      expect(a.headline).toBe(b.headline);
      expect(a.quote).toBe(b.quote);
      expect(a.traits.slice(0, b.traits.length)).toEqual(b.traits.slice(0, b.traits.length));
      expect(a.traits.length - b.traits.length).toBeLessThanOrEqual(1);
    }
    const hinted = pool.filter((p) => scoutingReport(p).traits.some((t) => ['何かを持っている', '底が知れない', '化けるかもしれない'].includes(t)));
    expect(hinted.length).toBeGreaterThan(0);
    const precision = hinted.filter((p) => p.hiddenCeiling !== undefined).length / hinted.length;
    expect(precision).toBeLessThan(0.5); // 匂わせが付いた選手の半分以上が素質持ち、にはならない
    expect(hinted.length / pool.length).toBeLessThan(0.1);
  });
  it('AI の指名は素質に影響されない：候補の素質だけを入れ替えても、指名結果はまったく同じ', () => {
    for (const seed of ['ai0', 'ai1', 'ai2']) {
      const d = startDraft(advanceToDraft(newGame(seed)).state);
      const swapped = { ...d, candidates: d.candidates.map((c) => ({ ...c, hiddenCeiling: c.hiddenCeiling === undefined ? 95 : undefined })) };
      const a = advanceDraft(d, { autoPlayer: true });
      const b = advanceDraft(swapped, { autoPlayer: true });
      expect(b.picks.map((p) => [p.teamId, p.playerId, p.squad, p.round])).toEqual(a.picks.map((p) => [p.teamId, p.playerId, p.squad, p.round]));
    }
  });
});

describe('ドラフトの記録', () => {
  it('指名巡と、育成指名かどうかが残る', () => {
    const r = runAutoDraft(advanceToDraft(newGame('rec')).state);
    const drafted = r.state.teams.flatMap((t) => t.players.filter((p) => p.draftYear === 1));
    expect(drafted.length).toBeGreaterThan(20);
    for (const p of drafted) {
      expect(p.draftRound).toBeGreaterThanOrEqual(1);
      expect(p.draftedAs).toBe(p.squad);
    }
    expect(drafted.some((p) => p.draftedAs === 'development')).toBe(true);
  });
});

describe('覚醒イベント', () => {
  const base = hidden.find((p) => p.kind === 'batter')!;
  const eligible: Player = { ...base, age: 21, proYears: 3, hiddenCeiling: 92 };
  const stats = { year: 1, batting: {}, pitching: {}, farmBatting: { [base.id]: { games: 100, ab: 300, hits: 70, hr: 3, rbi: 30, sb: 5, avg: 0.233 } }, farmPitching: {} };
  const ctx = { lastSeasonStats: stats, year: 4 };

  it('条件：素質持ち・未覚醒・プロ年数が範囲内・出場している選手だけ。若いほど起きやすい', () => {
    expect(awakeningChance(eligible, stats)).toBeCloseTo(AWAKENING.perYear * 1.4, 5);
    expect(awakeningChance({ ...eligible, age: 24 }, stats)).toBeCloseTo(AWAKENING.perYear, 5);
    expect(awakeningChance({ ...eligible, age: 30 }, stats)).toBeCloseTo(AWAKENING.perYear * 0.5, 5);
    expect(awakeningChance({ ...eligible, proYears: AWAKENING.minProYears - 1 }, stats)).toBe(0);
    expect(awakeningChance({ ...eligible, proYears: AWAKENING.maxProYears + 1 }, stats)).toBe(0);
    expect(awakeningChance(eligible, { ...stats, farmBatting: {} })).toBe(0); // 出場なし
    expect(awakeningChance({ ...eligible, hiddenCeiling: undefined }, stats)).toBe(0);
    expect(awakeningChance({ ...eligible, awakenedYear: 3 }, stats)).toBe(0);
  });
  it('覚醒の発生率は確率どおり。覚醒すると潜在が素質まで上がり、その年の能力も大きく伸びる。記録が残る', () => {
    let n = 0;
    const trials = 2000;
    let sample: ReturnType<typeof maybeAwaken> | null = null;
    for (let i = 0; i < trials; i++) {
      const r = maybeAwaken(eligible, createRng(`t${i}`), ctx, 'team-1');
      if (r.record) {
        n++;
        sample ??= r;
      }
    }
    expect(n / trials).toBeGreaterThan(AWAKENING.perYear * 1.4 - 0.05);
    expect(n / trials).toBeLessThan(AWAKENING.perYear * 1.4 + 0.05);
    const r = sample!;
    expect(r.player.awakenedYear).toBe(4);
    expect(calcPotentialOverall(r.player)).toBeGreaterThanOrEqual(90); // 素質92まで上がる（生成のぶれで1〜2下回りうる）
    expect(calcOverall(r.player)).toBeGreaterThan(calcOverall(eligible) + 8);
    expect(r.record).toMatchObject({ playerId: base.id, teamId: 'team-1', year: 4, draftYear: base.draftYear, draftRound: base.draftRound, draftedAs: base.draftedAs });
    expect(r.record!.potentialAfter).toBeGreaterThan(r.record!.potentialBefore);
    expect(r.record!.overallAfter).toBeGreaterThan(r.record!.overallBefore);
    // 入力は不変、覚醒後は再び覚醒しない、再現性
    expect(eligible.awakenedYear).toBeUndefined();
    expect(maybeAwaken(r.player, createRng('again'), ctx, 'team-1').record).toBeNull();
    expect(maybeAwaken(eligible, createRng('t5'), ctx, 'team-1')).toEqual(maybeAwaken(eligible, createRng('t5'), ctx, 'team-1'));
  });
  it('1〜2年でランクSに届く例がある（覚醒した年に大きく伸び、翌年以降も潜在まで成長）', () => {
    // 前評判は低くても現在能力が比較的高い素質持ち（B 層の上位）が、素質の上限 99 まで覚醒したケース
    const strong: Player = { ...[...hidden].sort((x, y) => calcOverall(y) - calcOverall(x))[0]!, age: 21, proYears: 3, hiddenCeiling: 99 };
    const stats2 = { ...stats, farmBatting: { [strong.id]: { games: 100, ab: 300, hits: 70, hr: 3, rbi: 30, sb: 5, avg: 0.233 } }, farmPitching: { [strong.id]: { games: 20, gamesStarted: 0, ip: 30, wins: 1, losses: 1, saves: 0, holds: 3, era: 4 } } };
    const ctx2 = { lastSeasonStats: stats2, year: 4 };
    let reached = 0;
    for (let i = 0; i < 400; i++) {
      const rng = createRng(`s${i}`);
      const a = maybeAwaken(strong, rng, ctx2, 't');
      if (!a.record) continue;
      let p = a.player;
      for (let y = 0; y < 2; y++) p = { ...growPlayer(p, rng), proYears: p.proYears + 1 };
      if (calcOverall(p) >= 85) reached++;
    }
    expect(reached).toBeGreaterThan(0);
  });
  it('finishOffseason が覚醒した選手の一覧を返す（全球団）。awakenedPlayers で参照できる', () => {
    const g = newGame('awk');
    let st: GameState = { ...g, phase: 'contracts', year: 4, lastSeasonStats: { ...g.lastSeasonStats, year: 3 } };
    // 全球団の若手に素質を持たせ、出場させる
    const farm: Record<string, { games: number; ab: number; hits: number; hr: number; rbi: number; sb: number; avg: number }> = {};
    st = {
      ...st,
      teams: st.teams.map((t) => ({
        ...t,
        players: t.players.map((p, i) => {
          if (p.kind === 'batter' && i % 3 === 0 && p.contract.yearsLeft > 0) {
            farm[p.id] = { games: 100, ab: 300, hits: 70, hr: 3, rbi: 30, sb: 5, avg: 0.233 };
            return { ...p, age: 21, proYears: 3, hiddenCeiling: 90, draftYear: undefined };
          }
          return p;
        }),
      })),
    };
    st = { ...st, lastSeasonStats: { ...st.lastSeasonStats, farmBatting: farm } };
    const r = finishOffseason({ ...st, teams: st.teams.map((t) => ({ ...t, players: t.players.filter((p) => p.contract.yearsLeft > 0) })) }, { autoPlayerTeam: true });
    expect(r.ok).toBe(true);
    expect(r.awakenings.length).toBeGreaterThan(5);
    const teamsSeen = new Set(r.awakenings.map((a) => a.teamId));
    expect(teamsSeen.size).toBeGreaterThan(3);
    expect(awakenedPlayers(r.state).length).toBeGreaterThanOrEqual(r.awakenings.length);
    expect(awakenedPlayers(r.state, r.awakenings[0]!.teamId).length).toBeGreaterThan(0);
  });
});

describe('育成選手の成長', () => {
  it('育成選手は同じ条件なら成長期の伸びが大きい（二軍で鍛えられる）。潜在は超えない', () => {
    const dev = newGame('dg').teams[0]!.players.find((p) => p.squad === 'development' && p.age <= 22)!;
    const reg: Player = { ...dev, squad: 'regular' };
    let gd = 0;
    let gr = 0;
    for (let i = 0; i < 200; i++) {
      gd += calcOverall(growPlayer(dev, createRng(`g${i}`)));
      gr += calcOverall(growPlayer(reg, createRng(`g${i}`)));
    }
    expect(gd).toBeGreaterThan(gr);
    expect(GROWTH.developmentBoost).toBeGreaterThan(1);
    for (let i = 0; i < 50; i++) expect(calcOverall(growPlayer(dev, createRng(`h${i}`)))).toBeLessThanOrEqual(calcPotentialOverall(dev) + 1);
  });
});

void [finishFaPhase, finishRelease, openFaMarket];
