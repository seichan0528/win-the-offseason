/** シェア画像に載せるデータ（ゲームのデータから作る。描画とは分けてあり、テストしやすい純粋関数） */
import { OWNER } from '../data/balance';
import { LEAGUE_NAMES } from '../data/names';
import type { LeagueAwards, Player, SeasonReach } from '../sim/types';
import type { YearResult } from '../sim/year';
import { POSITION_LABEL, fmtAvg, playerLabel } from './format';
import { GM_RANKS, gmRank, gmRankKey, LEAGUE_TEAMS, type GmGrade, type GmInput, type GmRankDef } from './gmRank';

export type ShareTheme = 'gold' | 'silver' | 'dark';

/** ランク → テーマ。金（SSS〜B）／銀青（C・D）／暗（E・F・G） */
export function themeOf(grade: GmGrade): ShareTheme {
  return ['SSS', 'SS', 'S', 'A', 'B'].includes(grade) ? 'gold' : ['C', 'D'].includes(grade) ? 'silver' : 'dark';
}

/** part は見出し画像の部品名（public/share/parts/headline-{part}.webp）。部品が無い見出し（解任）は null */
export interface Headline { text: string; tone: 'gold' | 'silver' | 'red'; part: string | null }

/**
 * 大見出し：
 *   SSS〜B「N年目で日本一！」／C「あと一歩で日本一」／D「N年目Aクラス入り」／E「束の間のAクラス」／
 *   F：全年最下位なら「万年最下位」、それ以外は「万年Bクラス」／G：「再建、打ち切り」（全年最下位でも同じ）
 */
export function shareHeadline(owner: GmInput): Headline {
  const key = gmRankKey(owner);
  const h = owner.history;
  const last = h[h.length - 1];
  const allLast = h.length > 0 && h.every((e) => e.rank >= LEAGUE_TEAMS);
  switch (key) {
    case 'win1': case 'win2': case 'win3': case 'win4': case 'win5':
      return { text: `${last?.year ?? Number(key.slice(3))}年目で日本一！`, tone: 'gold', part: key };
    case 'jsLost': return { text: 'あと一歩で日本一', tone: 'silver', part: 'jslost' };
    case 'aClassCs': return { text: `${last?.year ?? OWNER.maxYears}年目Aクラス入り`, tone: 'silver', part: 'aclass' };
    case 'flash': return { text: '束の間のAクラス', tone: 'red', part: 'flash' };
    case 'neverA': return { text: allLast ? '万年最下位' : '万年Bクラス', tone: 'red', part: allLast ? 'last' : 'neverb' };
    case 'fired': return { text: '再建、打ち切り', tone: 'red', part: 'fired' };
  }
}

export interface JourneyBox { year: number; main: string; sub: string; champion: boolean; last: boolean }

const REACH_CHAMP: SeasonReach = 'champion';

/** 「5年間の歩み」の箱。日本一でゲームが終わって5年未満なら、その年までの箱だけ */
export function journeyBoxes(h: readonly { year: number; rank: number; reached: SeasonReach; wins: number; losses: number; ties?: number }[]): JourneyBox[] {
  return h.map((e, i) => ({
    year: e.year,
    main: e.reached === REACH_CHAMP ? '日本一' : `${e.rank}位`,
    sub: `（${e.wins}勝 ${e.losses}敗${e.ties && e.ties > 0 ? ` ${e.ties}分` : ''}）`,
    champion: e.reached === REACH_CHAMP,
    last: i === h.length - 1,
  }));
}

export interface TitleLine { label: string; name: string; stat: string }

const TITLE_DEFS: { key: keyof LeagueAwards; label: string }[] = [
  { key: 'mvp', label: 'MVP' }, { key: 'battingAvg', label: '首位打者' }, { key: 'homeRuns', label: '本塁打王' }, { key: 'rbi', label: '打点王' },
  { key: 'steals', label: '盗塁王' }, { key: 'wins', label: '最多勝' }, { key: 'era', label: '最優秀防御率' }, { key: 'saves', label: '最多セーブ' }, { key: 'holds', label: '最優秀中継ぎ' },
];

type Me = { league: 'east' | 'west'; players: Player[] };

function statText(result: YearResult, p: Player, key: keyof LeagueAwards): string {
  const s = result.season;
  const b = s.batting[p.id];
  const q = s.pitching[p.id];
  if (b && (key === 'battingAvg' || (key === 'mvp' && p.kind === 'batter'))) return `打率${fmtAvg(b.avg)} ${b.hr}本 ${b.rbi}打点`;
  if (b && key === 'homeRuns') return `${b.hr}本塁打`;
  if (b && key === 'rbi') return `${b.rbi}打点`;
  if (b && key === 'steals') return `${b.sb}盗塁`;
  if (q) return key === 'saves' ? `${q.saves}セーブ` : key === 'holds' ? `${q.holds}ホールド` : `${q.wins}勝 防御率${q.era.toFixed(2)}`;
  return '';
}

/** その年に自球団の選手が獲得したタイトル（MVP 含む）。いなければ空 */
export function titleHolders(result: YearResult, me: Me): TitleLine[] {
  const aw = result.season.awards[me.league];
  const mine = new Map(me.players.map((p) => [p.id, p] as const));
  const out: TitleLine[] = [];
  for (const d of TITLE_DEFS) {
    const id = aw[d.key];
    const p = id ? mine.get(id) : undefined;
    if (p) out.push({ label: d.label, name: playerLabel(p), stat: statText(result, p, d.key) });
  }
  return out;
}

export interface KeyPlayer { name: string; pos: string; stat: string }

/** 主力選手の成績（最終年）：打者2人（打数の多い順）・投手1人（投球回の多い順） */
export function keyPlayers(result: YearResult, me: Me): KeyPlayer[] {
  const s = result.season;
  const bats = me.players.filter((p) => p.kind === 'batter' && s.batting[p.id]).sort((a, b) => s.batting[b.id]!.ab - s.batting[a.id]!.ab).slice(0, 2);
  const pits = me.players.filter((p) => p.kind === 'pitcher' && s.pitching[p.id]).sort((a, b) => s.pitching[b.id]!.ip - s.pitching[a.id]!.ip).slice(0, 1);
  return [
    ...bats.map((p) => { const b = s.batting[p.id]!; return { name: playerLabel(p), pos: POSITION_LABEL[p.position] ?? '', stat: `${fmtAvg(b.avg)}  ${b.hr}本  ${b.rbi}打点` }; }),
    ...pits.map((p) => { const q = s.pitching[p.id]!; return { name: playerLabel(p), pos: '投', stat: `${q.wins}勝  ${q.losses}敗  防${q.era.toFixed(2)}` }; }),
  ];
}

/** 旧 API（ポストシーズンのまとめ用）：タイトル獲得者、いなければ主力2〜3人 */
export function titleLines(result: YearResult, me: Me): TitleLine[] {
  const t = titleHolders(result, me);
  if (t.length > 0) return t;
  return keyPlayers(result, me).map((k) => ({ label: '主力', name: k.name, stat: k.stat }));
}

export interface ShareData {
  grade: GmGrade;
  gm: GmRankDef;
  theme: ShareTheme;
  teamId: string;
  teamName: string;
  leagueName: string;
  league: 'east' | 'west';
  headline: Headline;
  boxes: JourneyBox[];
  /** 下段：良いテーマはタイトル獲得者（なければ主力）、悪いテーマは主力 */
  panel: { kind: 'titles' | 'players'; titles: TitleLine[]; players: KeyPlayer[] };
  finalYear: number;
}

export function buildShareData(result: YearResult): ShareData {
  const st = result.state;
  const me = st.teams.find((t) => t.id === st.playerTeamId)!;
  const gm = gmRank(st.owner);
  const grade = gm.grade;
  const theme = themeOf(grade);
  const titles = theme === 'dark' ? [] : titleHolders(result, me);
  const players = keyPlayers(result, me);
  return {
    grade, gm, theme,
    teamId: me.id,
    teamName: me.name,
    leagueName: LEAGUE_NAMES[me.league],
    league: me.league,
    headline: shareHeadline(st.owner),
    boxes: journeyBoxes(st.owner.history),
    panel: titles.length > 0 ? { kind: 'titles', titles: titles.slice(0, 6), players } : { kind: 'players', titles: [], players },
    finalYear: result.evaluation.year,
  };
}

export { GM_RANKS };
