/**
 * 支配下枠・育成上限・年俸総額(予算)の共通検証。
 * ドラフト・FA・契約更改・トレードなど、選手構成や年俸が変わる全経路はここを通す。
 */
import { BUDGET, DEVELOPMENT, ROSTER_LIMIT } from '../data/balance';
import type { Player, Team } from './types';

export type ViolationCode = 'roster_over' | 'development_over' | 'payroll_over' | 'budget_over_cap';

export interface Violation {
  code: ViolationCode;
  /** 現在値 */
  actual: number;
  /** 上限 */
  limit: number;
}

export interface RosterSummary {
  regularCount: number;
  developmentCount: number;
  /** 支配下 + 育成の年俸総額（万円）。育成選手の年俸も予算に含める（確定仕様） */
  payroll: number;
}

export function summarizeRoster(players: readonly Player[]): RosterSummary {
  let regularCount = 0;
  let developmentCount = 0;
  let payroll = 0;
  for (const p of players) {
    if (p.squad === 'regular') regularCount++;
    else developmentCount++;
    payroll += p.contract.salary;
  }
  return { regularCount, developmentCount, payroll };
}

/** 集計値から違反を求める（全経路共通のコア） */
export function violationsFromSummary(s: RosterSummary, budget: number, rosterLimit: number = ROSTER_LIMIT): Violation[] {
  const v: Violation[] = [];
  if (s.regularCount > rosterLimit) v.push({ code: 'roster_over', actual: s.regularCount, limit: rosterLimit });
  if (s.developmentCount > DEVELOPMENT.maxCount) {
    v.push({ code: 'development_over', actual: s.developmentCount, limit: DEVELOPMENT.maxCount });
  }
  if (s.payroll > budget) v.push({ code: 'payroll_over', actual: s.payroll, limit: budget });
  if (budget > BUDGET.max) v.push({ code: 'budget_over_cap', actual: budget, limit: BUDGET.max });
  return v;
}

/** 構成と予算を検証し、違反の一覧を返す（空なら適合） */
export function validateRoster(players: readonly Player[], budget: number): Violation[] {
  return violationsFromSummary(summarizeRoster(players), budget);
}

/**
 * 集計値ベースの取引検証（高速版。ドラフトの大量判定用）。validateTransaction と同じ規則：
 * すでにある違反は、悪化しない限り許容する。
 */
export function validateSummaryChange(before: RosterSummary, after: RosterSummary, budget: number, rosterLimit: number = ROSTER_LIMIT): Violation[] {
  const prev = violationsFromSummary(before, budget, rosterLimit);
  return violationsFromSummary(after, budget, rosterLimit).filter((v) => {
    const b = prev.find((x) => x.code === v.code);
    return !(b && v.actual <= b.actual);
  });
}

/** 実際に使える予算：予算 − その年の違約金（戦力外にした選手の残り年俸）。年俸総額の検証はこれに対して行う */
export function teamBudget(team: Team): number {
  return team.budget - (team.deadMoney ?? []).reduce((s, d) => s + d.annual, 0);
}

export function validateTeam(team: Team): Violation[] {
  return validateRoster(team.players, teamBudget(team));
}

/**
 * 取引（獲得・契約・年俸変更）後の構成を検証する。
 * removeIds を除き、add を加え、replace（同IDの差し替え：年俸更新など）を反映した結果が全制約を満たすか。
 * 取引前からある違反は、悪化しない限り許容する（整理の途中経過を許すため）。
 */
const summaryCache = new WeakMap<readonly Player[], RosterSummary>();

/** 選手配列の集計値（配列そのものをキーにキャッシュ。選手配列は更新のたびに新しい配列になる＝不変の前提） */
function summaryOf(players: readonly Player[]): RosterSummary {
  let hit = summaryCache.get(players);
  if (!hit) {
    hit = summarizeRoster(players);
    summaryCache.set(players, hit);
  }
  return hit;
}

export function validateTransaction(
  team: Team,
  change: { add?: readonly Player[]; removeIds?: readonly string[]; replace?: readonly Player[] },
): Violation[] {
  // 配列を作り直さず、取引前の集計値からの差分で取引後の集計値を求める（契約更改・FA・ドラフトの大量判定の高速化）
  const before = summaryOf(team.players);
  const find = (id: string): Player | undefined => team.players.find((p) => p.id === id);
  const after: RosterSummary = { ...before };
  const apply = (p: Player, sign: 1 | -1): void => {
    if (p.squad === 'regular') after.regularCount += sign;
    else after.developmentCount += sign;
    after.payroll += sign * p.contract.salary;
  };
  const removed = new Set<string>();
  for (const id of change.removeIds ?? []) {
    const old = find(id);
    if (old && !removed.has(id)) {
      removed.add(id);
      apply(old, -1);
    }
  }
  const replaced = new Set<string>();
  for (const next of change.replace ?? []) {
    const old = find(next.id);
    if (old && !removed.has(next.id) && !replaced.has(next.id)) {
      replaced.add(next.id);
      apply(old, -1);
      apply(next, 1);
    }
  }
  for (const p of change.add ?? []) apply(p, 1);
  return validateSummaryChange(before, after, teamBudget(team));
}

export function canApply(
  team: Team,
  change: Parameters<typeof validateTransaction>[1],
): boolean {
  return validateTransaction(team, change).length === 0;
}
