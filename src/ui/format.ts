import type { PlayerSeasonStats, PitcherRole, Player, Rank } from '../sim/types';

export const ROLE_LABEL: Record<PitcherRole, string> = {
  starter: '先発',
  reliever: '中継ぎ',
  closer: '抑え',
};

export const POSITION_LABEL: Record<string, string> = {
  P: '投', C: '捕', '1B': '一', '2B': '二', '3B': '三', SS: '遊', LF: '左', CF: '中', RF: '右',
};

export const RANK_ORDER: readonly Rank[] = ['S', 'A', 'B', 'C', 'D', 'E', 'F', 'G'];

/** 万円 -> 「12.3億円」「4,500万円」 */
export function formatMoney(man: number): string {
  if (Math.abs(man) >= 10000) return `${(man / 10000).toFixed(1)}億円`;
  return `${man.toLocaleString('ja-JP')}万円`;
}

export function playerLabel(p: Player): string {
  return `${p.name.family} ${p.name.given}`;
}

export function roleLabel(p: Player): string {
  return p.kind === 'pitcher' ? ROLE_LABEL[p.pitcherRole] : POSITION_LABEL[p.position] ?? p.position;
}

import { absenceReason, careerHigh } from '../sim/career';
import { getLastSeasonStats } from '../sim/season';
import type { BattingLine, GameState, PitchingLine, PlayerSeasonLine, SeasonReach, Team } from '../sim/types';

export const REACH_LABEL: Record<SeasonReach, string> = {
  missedPostseason: 'ポストシーズン進出ならず',
  csFirst: 'CSファーストステージ敗退',
  csFinal: 'CSファイナル敗退',
  japanSeries: '日本シリーズ敗退',
  champion: '日本一',
};

export const fmtAvg = (v: number): string => v.toFixed(3).replace(/^0/, '');
export const fmtPct = fmtAvg;

export function fmtStats(v: PlayerSeasonStats | PlayerSeasonLine | null): string {
  if (!v) return '成績 —';
  if (!('kind' in v)) {
    const parts = [v.first && fmtStats(v.first), v.farm && `二軍 ${fmtStats(v.farm)}`].filter(Boolean);
    return parts.length ? parts.join(' ／ ') : '成績 —';
  }
  const s = v;
  if (s.kind === 'batter') {
    return `${s.games}試合 打率${fmtAvg(s.avg)} ${s.hr}本 ${s.rbi}点 ${s.sb}盗`;
  }
  return `${s.games}登板 ${s.wins}勝${s.losses}敗 ${s.saves}S ${s.holds}H 防${s.era.toFixed(2)} ${s.ip.toFixed(1)}回`;
}

export function findPlayer(teams: readonly Team[], id: string | null): Player | undefined {
  if (!id) return undefined;
  for (const t of teams) {
    const p = t.players.find((x) => x.id === id);
    if (p) return p;
  }
  return undefined;
}

export function teamName(teams: readonly Team[], id: string): string {
  return teams.find((t) => t.id === id)?.name ?? id;
}

export interface StatLine { label: string | null; text: string }

/** 前年成績の表示行。一軍は1行、二軍は「二軍」ラベル付き。両方あれば1行ずつ */
export function statLines(v: PlayerSeasonStats): StatLine[] {
  const out: StatLine[] = [];
  if (v.first) out.push({ label: null, text: fmtStats(v.first) });
  if (v.farm) out.push({ label: '二軍', text: fmtStats(v.farm) });
  return out.length ? out : [{ label: null, text: '前年成績 —' }];
}

export const ORIGIN_LABEL: Record<string, string> = {
  highschool: '高校', university: '大学', corporate: '社会人', independent: '独立', pro: 'プロ',
};

/** プロ21年目以上（proYears > 20）の選手のカードに付ける虹色枠のクラス。選手が出るカードすべてに付ける */
export const VETERAN_YEARS = 20;
/** 旧：ベテランの虹色の枠は廃止した（「◯年目」の文字だけを虹色にする → ProYears）。呼び出し側の互換のため空文字を返す */
export const vetClass = (_p: { proYears: number }): string => '';

/** ドラフト経歴（「ドラフト3位」「育成1位」）。ドラフト入団でなければ null */
export function careerLabel(p: { draftRound?: number; draftedAs?: string }): string | null {
  return p.draftRound ? `${p.draftedAs === 'development' ? '育成' : 'ドラフト'}${p.draftRound}位` : null;
}

/** キャリアハイの1行（記録がなければ null） */
export function careerHighLine(state: GameState, id: string): (StatLine & { when: string }) | null {
  const ch = careerHigh(state, id);
  if (!ch) return null;
  const ago = state.lastSeasonStats.year - ch.year;
  const when = ago <= 0 ? '前年' : `${ago + 1}年前`;
  const l = ch.line;
  const text =
    ch.kind === 'batter'
      ? `打率${fmtAvg((l as BattingLine).avg)} ${(l as BattingLine).hr}本 ${(l as BattingLine).rbi}打点`
      : `${(l as PitchingLine).wins}勝${(l as PitchingLine).saves > 0 ? ` ${(l as PitchingLine).saves}S` : ''}${(l as PitchingLine).holds > 0 ? ` ${(l as PitchingLine).holds}H` : ''} 防御率${(l as PitchingLine).era.toFixed(2)}`;
  return { label: ch.level === 'farm' ? 'キャリアハイ（二軍）' : 'キャリアハイ', text, when };
}

/** 選手行に出す成績欄：前年成績（なければ理由）。キャリアハイは長押しのポップアップに出す */
export function playerLines(state: GameState, id: string): StatLine[] {
  const st = getLastSeasonStats(state, id);
  return st.first || st.farm ? statLines(st) : [{ label: null, text: absenceReason(state, id)?.label ?? '前年の成績なし' }];
}

/** 個人タイトルの名前（LeagueAwards のキー → 表示名） */
export const AWARD_LABELS: [string, string][] = [['mvp', 'MVP'], ['battingAvg', '首位打者'], ['homeRuns', '本塁打王'], ['rbi', '打点王'], ['steals', '盗塁王'], ['wins', '最多勝'], ['era', '最優秀防御率'], ['saves', '最多セーブ'], ['holds', '最優秀中継ぎ']];
/** 前年のシーズンで、その選手が取った個人タイトル名の一覧（セ・パ両リーグの awards から）。season が無いときは MVP だけ（state.lastSeasonStats.mvp）。無ければ空 */
export function lastYearTitles(state: { lastSeasonStats: { mvp?: string[] } }, season: { awards: object } | undefined, playerId: string): string[] {
  if (season) {
    const out: string[] = [];
    for (const [k, label] of AWARD_LABELS) if (Object.values(season.awards as Record<string, unknown>).some((aw) => (aw as Record<string, string | null>)[k] === playerId)) out.push(label);
    return out;
  }
  return state.lastSeasonStats.mvp?.includes(playerId) ? ['MVP'] : [];
}

export interface StatPart { text: string; tone?: 'good' | 'bad' }
export interface StatSummary { big: string; tone: 'good' | 'bad' | 'mid'; sub: string; parts: StatPart[]; none: boolean; farm: boolean }

/** 本塁打の色分け：打数が少ない選手は色を付けない。20本以上で好成績、打数が規定に近い（400打数以上）のに5本未満は不振 */
const HR_MIN_AB = 150;
const HR_GOOD = 20;
const HR_NEAR_REGULAR_AB = 400;
const HR_POOR = 5;

/** 一軍の1シーズンの成績が「好成績」（statSummary の色分けの「良」と同じ基準）か。打者：打率.280以上 か 20本以上（打数150以上）／投手：防御率2.50以下 */
export function isGoodLine(line: { kind: string } & Record<string, unknown>): boolean {
  if (line.kind === 'batter') return (line.avg as number) >= 0.28 || ((line.ab as number) >= HR_MIN_AB && (line.hr as number) >= HR_GOOD);
  return (line.era as number) <= 2.5;
}

/** 戦力外などで目立たせる成績の要約。打者：打率（大）＋試合・本塁打・打点／投手：防御率（大）＋勝敗・S・H・投球回。好成績は good、不振は bad */
export function statSummary(state: GameState, id: string): StatSummary {
  const st = getLastSeasonStats(state, id);
  const line = st.first ?? st.farm;
  if (!line) {
    const why = absenceReason(state, id)?.label ?? '前年の成績なし';
    return { big: '出場なし', tone: 'mid', sub: why, parts: [{ text: why }], none: true, farm: false };
  }
  const farm = !st.first;
  if (line.kind === 'batter') {
    const tone = line.avg >= 0.28 ? 'good' : line.avg < 0.22 ? 'bad' : 'mid';
    const hrTone = line.ab < HR_MIN_AB ? undefined : line.hr >= HR_GOOD ? 'good' : line.ab >= HR_NEAR_REGULAR_AB && line.hr < HR_POOR ? 'bad' : undefined;
    const parts: StatPart[] = [{ text: `${line.games}試合 ` }, { text: `${line.hr}本`, tone: hrTone }, { text: ` ${line.rbi}点` }];
    return { big: fmtAvg(line.avg), tone, sub: parts.map((x) => x.text).join(''), parts, none: false, farm };
  }
  const tone = line.era <= 2.5 ? 'good' : line.era >= 4.5 ? 'bad' : 'mid';
  const sub = `${line.wins}勝${line.losses}敗${line.saves > 0 ? ` ${line.saves}S` : ''}${line.holds > 0 ? ` ${line.holds}H` : ''} ${line.ip.toFixed(1)}回`;
  return { big: `防${line.era.toFixed(2)}`, tone, sub, parts: [{ text: sub }], none: false, farm };
}
