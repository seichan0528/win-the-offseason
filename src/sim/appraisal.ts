/**
 * 球団の査定（契約更改の年俸）。選手の成績から「現年俸に対して何%上げ下げするか」を決める。
 *   ・成績の評価は一軍が中心、二軍は低い重み（APPRAISAL.farmWeight）。
 *   ・比較は「能力相応の期待値比」：打者は打率・本塁打、投手は防御率を、その選手の能力から期待される値と比べて標準化する（z 値）。
 *     単純な打率・勝利数の絶対値は使わない（能力の低い選手が同じ成績で高年俸になる、能力の高い選手が平凡な成績で上がる、を避ける）。
 *   ・タイトル（本塁打・打点・盗塁・首位打者・最多勝・防御率・セーブ・ホールドの各リーグ首位）は大幅アップ。
 * 選手の希望額は内部データ（renewalDemand＝この査定額）で、UI には「球団査定額」(clubAppraisal) を見せる。
 */
import { APPRAISAL, CONTRACTS, SALARY, SEASON, STATS } from '../data/balance';
import type { StatsLike } from './contracts';
import { calcOverall, marketSalary } from './player';
import type { BattingLine, PitchingLine, Player } from './types';

export type AppraisalBand = 'bigUp' | 'up' | 'flat' | 'down' | 'bigDown';

export interface ClubAppraisal {
  /** 球団の査定額（万円）。提示の目安 */
  salary: number;
  /** 提示する契約年数の目安 */
  years: number;
  band: AppraisalBand;
  /** 獲得したタイトルの数（UI 表示用） */
  titles?: number;
  mvp?: boolean;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const roundSal = (v: number): number => Math.round(v / SALARY.roundTo) * SALARY.roundTo;

function batterZ(p: Extract<Player, { kind: 'batter' }>, b: BattingLine): number {
  const c = STATS.batter;
  const a = p.abilities;
  const expAvg = clamp(c.avgBase + (a.contact - 50) * c.avgPerContact + (a.power - 50) * c.avgPerPower + (a.speed - 50) * c.avgPerSpeed, c.avgMin, c.avgMax);
  const expHr = b.ab * Math.max(0, c.hrBase + (a.power - 50) * c.hrPerPower + (a.contact - 50) * c.hrPerContact);
  const zAvg = (b.avg - expAvg) / c.avgNoiseSd;
  const zHr = (b.hr - expHr) / Math.max(3, expHr * c.hrNoiseSd + 1);
  return zAvg * 0.6 + zHr * 0.4;
}

function pitcherZ(p: Extract<Player, { kind: 'pitcher' }>, l: PitchingLine): number {
  const c = STATS.pitcher;
  const a = p.abilities;
  const expEra = clamp(c.eraBase - ((a.velocity + a.control + a.breaking) / 3 - 50) * c.eraPerAbility, c.eraMin, c.eraMax);
  return (expEra - l.era) / c.eraNoiseSd;
}

/** 成績の標準化スコア（能力相応の期待値比。+は期待以上）。成績がなければ null */
export function performanceZ(p: Player, stats: StatsLike | undefined): number | null {
  if (!stats) return null;
  let first: number | null = null;
  let farm: number | null = null;
  if (p.kind === 'batter') {
    const b = stats.batting[p.id];
    const f = stats.farmBatting?.[p.id];
    if (b && b.ab >= STATS.farm.minAb) first = batterZ(p, b);
    if (f && f.ab > 0) farm = batterZ(p, f);
  } else {
    const l = stats.pitching[p.id];
    const f = stats.farmPitching?.[p.id];
    if (l && l.ip >= STATS.farm.minIp) first = pitcherZ(p, l);
    if (f && f.ip > 0) farm = pitcherZ(p, f);
  }
  if (first === null && farm === null) return null;
  return (first ?? 0) + (farm ?? 0) * APPRAISAL.farmWeight;
}

const titleCache = new WeakMap<object, Map<string, number>>();

/** タイトル保持者（全選手の中での各部門の首位。規定打席・規定投球回あり） */
export function titleHolders(stats: StatsLike): Set<string> {
  return new Set(titleCounts(stats).keys());
}

/** 各選手が獲得したタイトルの数（部門ごとの首位。選手IDのキー） */
export function titleCounts(stats: StatsLike): Map<string, number> {
  const hit = titleCache.get(stats);
  if (hit) return hit;
  const out = new Map<string, number>();
  const top = <T>(items: [string, T][], better: (a: T, b: T) => boolean): void => {
    let best: [string, T] | null = null;
    for (const it of items) if (!best || better(it[1], best[1])) best = it;
    if (best) out.set(best[0], (out.get(best[0]) ?? 0) + 1);
  };
  const bats = Object.entries(stats.batting);
  const pits = Object.entries(stats.pitching);
  const qAb = SEASON.games * STATS.batter.qualifyPaPerGame;
  const qIp = SEASON.games * STATS.pitcher.qualifyIpPerGame;
  top(bats.map(([id, b]) => [id, b.hr] as [string, number]), (a, b) => a > b);
  top(bats.map(([id, b]) => [id, b.rbi] as [string, number]), (a, b) => a > b);
  top(bats.map(([id, b]) => [id, b.sb] as [string, number]), (a, b) => a > b);
  top(bats.filter(([, b]) => b.ab >= qAb).map(([id, b]) => [id, b.avg] as [string, number]), (a, b) => a > b);
  top(pits.map(([id, l]) => [id, l.wins] as [string, number]), (a, b) => a > b);
  top(pits.map(([id, l]) => [id, l.saves] as [string, number]), (a, b) => a > b);
  top(pits.map(([id, l]) => [id, l.holds] as [string, number]), (a, b) => a > b);
  top(pits.filter(([, l]) => l.ip >= qIp).map(([id, l]) => [id, l.era] as [string, number]), (a, b) => a < b);
  titleCache.set(stats, out);
  return out;
}

/** タイトル保持の数（各部門の首位）と MVP か */
export function honorsOf(p: Player, stats: StatsLike | undefined): { titles: number; mvp: boolean } {
  if (!stats) return { titles: 0, mvp: false };
  return { titles: titleCount(stats, p.id), mvp: !!stats.mvp?.includes(p.id) };
}

export function bandOf(p: Player, stats: StatsLike | undefined): AppraisalBand {
  if (p.squad === 'development' || !stats) return 'flat';
  const h = honorsOf(p, stats);
  if (h.titles > 0 || h.mvp) return 'bigUp';
  const z = performanceZ(p, stats);
  if (z === null) return 'flat';
  const t = APPRAISAL.thresholds;
  return z >= t.bigUp ? 'bigUp' : z >= t.up ? 'up' : z <= t.bigDown ? 'bigDown' : z <= t.down ? 'down' : 'flat';
}

/**
 * 球団の査定（現年俸 × 査定帯の増減率）。育成選手は現年俸のまま。
 * 好成績・タイトル・MVP は上げ幅が大きく、低年俸の選手は成績相応の相場まで一気に近づく（max）。
 */
export function appraise(p: Player, stats: StatsLike | undefined): ClubAppraisal {
  const band = bandOf(p, stats);
  const years = (CONTRACTS.renewYears.find((b) => p.age <= b.maxAge) ?? CONTRACTS.renewYears[CONTRACTS.renewYears.length - 1]!).max;
  if (p.squad === 'development') return { salary: p.contract.salary, years: 1, band };
  const h = honorsOf(p, stats);
  const T = APPRAISAL.title;
  let pct = APPRAISAL.pct[band];
  if (h.titles > 0 || h.mvp) {
    pct = (h.titles > 0 ? T.title + T.titleExtra * (h.titles - 1) : 0) + (h.mvp ? T.mvp : 0);
    pct = Math.min(T.maxPct, pct);
  }
  let salary = p.contract.salary * (1 + pct);
  if (band === 'bigUp') {
    const m = APPRAISAL.market;
    const z = Math.max(0, Math.min(m.zMax, performanceZ(p, stats) ?? 0));
    const eff = calcOverall(p) + z * m.zToOverall + (h.titles > 0 ? m.titleBonus : 0) + (h.mvp ? m.mvpBonus : 0);
    salary = Math.max(salary, Math.min(marketSalary(eff) * m.factor, p.contract.salary * m.maxMultiple));
  }
  salary = Math.min(SALARY.max, Math.max(SALARY.min, roundSal(salary)));
  return { salary, years, band, titles: h.titles, mvp: h.mvp };
}

function titleCount(stats: StatsLike, id: string): number {
  return titleCounts(stats).get(id) ?? 0;
}
