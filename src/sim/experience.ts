/**
 * 短期決戦（CS・日本シリーズ）の経験。選手ごとの経験値（Player.postseasonExp）を一軍メンバーで平均して球団の値にする。
 * 経験の多い側は短期決戦の1試合の勝率がわずかに上がる（postseason.ts）。ペナントレースには影響しない。
 */
import { POSTSEASON_EXP } from '../data/balance';
import { selectFirstTeam } from './season';
import type { GameState, Player, PostseasonResult, SeasonReach, Team } from './types';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

function firstTeamPlayers(team: Team): Player[] {
  const ft = selectFirstTeam(team);
  return [...ft.lineup, ...ft.bench, ...ft.rotation, ...ft.bullpen, ...(ft.closer ? [ft.closer] : [])];
}

/** 球団の短期決戦の経験値＝一軍メンバー（先発野手・控え・先発・救援・抑え）の経験値の平均 */
export function teamExperience(team: Team): number {
  const ps = firstTeamPlayers(team);
  return ps.length === 0 ? 0 : ps.reduce((s, p) => s + (p.postseasonExp ?? 0), 0) / ps.length;
}

export type ExperienceLabel = '豊富' | '普通' | '不足';

export function experienceLabel(value: number): ExperienceLabel {
  return value >= POSTSEASON_EXP.labelHigh ? '豊富' : value >= POSTSEASON_EXP.labelMid ? '普通' : '不足';
}

/** UI 用：球団の「短期決戦の経験」（値とラベル：豊富／普通／不足） */
export function postseasonExperience(state: GameState, teamId: string): { value: number; label: ExperienceLabel; enabled: boolean } {
  const t = state.teams.find((x) => x.id === teamId);
  const value = t ? teamExperience(t) : 0;
  return { value, label: experienceLabel(value), enabled: POSTSEASON_EXP.enabled };
}

/** 短期決戦の経験による勝率補正が有効か（POSTSEASON_EXP.enabled）。無効のとき UI は経験の表示を隠せる */
export function postseasonExperienceEnabled(): boolean {
  return POSTSEASON_EXP.enabled;
}

/** 経験の差による勝率補正（A から見た値。±maxEdge）。無効（POSTSEASON_EXP.enabled=false）のときは常に0 */
export function experienceEdge(expA: number, expB: number): number {
  if (!POSTSEASON_EXP.enabled) return 0;
  return clamp((expA - expB) * POSTSEASON_EXP.perPoint, -POSTSEASON_EXP.maxEdge, POSTSEASON_EXP.maxEdge);
}

/** 各球団の経験値（postseason の入力） */
export function experienceMap(teams: readonly Team[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of teams) out[t.id] = teamExperience(t);
  return out;
}

/** その年の到達段階（日本一／日本シリーズ／CSファイナル／CSファースト／出場なし） */
function reachOf(teamId: string, post: PostseasonResult): SeasonReach {
  if (post.champion === teamId) return 'champion';
  const js = post.japanSeries;
  if (js.teamA === teamId || js.teamB === teamId) return 'japanSeries';
  if (Object.values(post.finalStage).some((s) => s.teamA === teamId || s.teamB === teamId)) return 'csFinal';
  if (Object.values(post.csTeams).some((ids) => ids.includes(teamId))) return 'csFirst';
  return 'missedPostseason';
}

/**
 * ポストシーズン後の経験値の更新（入力は変更しない）：出場球団の一軍メンバーには到達段階に応じた gain を加え（上限 cap）、
 * それ以外の選手（出場しなかった球団の全員、出場球団の控え・二軍）は decay 倍に減らす。
 */
export function applyPostseasonExperience(teams: readonly Team[], post: PostseasonResult): Team[] {
  return teams.map((t) => {
    const reach = reachOf(t.id, post);
    const gain = reach === 'missedPostseason' ? 0 : POSTSEASON_EXP.gain[reach];
    const core = gain > 0 ? new Set(firstTeamPlayers(t).map((p) => p.id)) : new Set<string>();
    return {
      ...t,
      players: t.players.map((p) => {
        const cur = p.postseasonExp ?? 0;
        const next = core.has(p.id) ? Math.min(POSTSEASON_EXP.cap, cur + gain) : cur * POSTSEASON_EXP.decay;
        return next === cur ? p : { ...p, postseasonExp: Math.round(next * 100) / 100 };
      }),
    };
  });
}
