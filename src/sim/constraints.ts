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
export function violationsFromSummary(s: RosterSummary, budget: number): Violation[] {
  const v: Violation[] = [];
  if (s.regularCount > ROSTER_LIMIT) v.push({ code: 'roster_over', actual: s.regularCount, limit: ROSTER_LIMIT });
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
export function validateSummaryChange(before: RosterSummary, after: RosterSummary, budget: number): Violation[] {
  const prev = violationsFromSummary(before, budget);
  return violationsFromSummary(after, budget).filter((v) => {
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
export function validateTransaction(
  team: Team,
  change: { add?: readonly Player[]; removeIds?: readonly string[]; replace?: readonly Player[] },
): Violation[] {
  const removed = new Set(change.removeIds ?? []);
  const repl = new Map((change.replace ?? []).map((p) => [p.id, p] as const));
  const after = team.players.filter((p) => !removed.has(p.id)).map((p) => repl.get(p.id) ?? p);
  return validateSummaryChange(summarizeRoster(team.players), summarizeRoster([...after, ...(change.add ?? [])]), teamBudget(team));
}

export function canApply(
  team: Team,
  change: Parameters<typeof validateTransaction>[1],
): boolean {
  return validateTransaction(team, change).length === 0;
}
