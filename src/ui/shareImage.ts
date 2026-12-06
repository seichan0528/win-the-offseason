/** 結果カード画像（縦長 1080×1350）を Canvas API だけで描く。外部ライブラリなし。ナイター球場をイメージした紺〜黒の背景 */
import { OWNER } from '../data/balance';
import { LEAGUE_NAMES } from '../data/names';
import type { GameState, LeagueAwards, Player, SeasonReach } from '../sim/types';
import type { YearResult } from '../sim/year';
import { fmtAvg, playerLabel } from './format';
import { loadRankImage } from './RankEmblem';
import { gmRank } from './gmRank';
import { SHARE_LAYOUT, SHARE_LAYOUT_LANDSCAPE, type ShareLayout, type TextEl } from '../data/shareLayout';
import { loadImage, loadTeamLogo, teamInitial, teamStyle } from './TeamLogo';


const REACH: Record<SeasonReach, string> = { missedPostseason: '圏外', csFirst: 'CS1次', csFinal: 'CS決勝', japanSeries: '日本S', champion: '日本一' };
const FONT = (px: number, bold = false) => `${bold ? '800 ' : '600 '}${px}px "Hiragino Kaku Gothic ProN", "Hiragino Sans", "Noto Sans JP", "Yu Gothic", "Meiryo", sans-serif`;

const TITLE_DEFS: { key: keyof LeagueAwards; label: string }[] = [
  { key: 'mvp', label: 'MVP' }, { key: 'battingAvg', label: '首位打者' }, { key: 'homeRuns', label: '本塁打王' }, { key: 'rbi', label: '打点王' },
  { key: 'steals', label: '盗塁王' }, { key: 'wins', label: '最多勝' }, { key: 'era', label: '最優秀防御率' }, { key: 'saves', label: '最多セーブ' }, { key: 'holds', label: '最優秀中継ぎ' },
];

export interface TitleLine { label: string; name: string; stat: string }

/** その年に自球団の選手が獲得したタイトル（MVP 含む）の「タイトル名・選手名・成績」。いなければ主力2〜3人で代替 */
export function titleLines(result: YearResult, me: { league: 'east' | 'west'; players: Player[] }): TitleLine[] {
  const s = result.season;
  const aw = s.awards[me.league];
  const mine = new Map(me.players.map((p) => [p.id, p] as const));
  const stat = (p: Player, key: keyof LeagueAwards): string => {
    const b = s.batting[p.id];
    const q = s.pitching[p.id];
    if (b && (key === 'battingAvg' || (key === 'mvp' && p.kind === 'batter'))) return `打率${fmtAvg(b.avg)} ${b.hr}本 ${b.rbi}打点`;
    if (b && key === 'homeRuns') return `${b.hr}本塁打`;
    if (b && key === 'rbi') return `${b.rbi}打点`;
    if (b && key === 'steals') return `${b.sb}盗塁`;
    if (q) return key === 'saves' ? `${q.saves}セーブ` : key === 'holds' ? `${q.holds}ホールド` : `${q.wins}勝 防御率${q.era.toFixed(2)}`;
    return '';
  };
  const out: TitleLine[] = [];
  for (const d of TITLE_DEFS) {
    const id = aw[d.key];
    const p = id ? mine.get(id) : undefined;
    if (p) out.push({ label: d.label, name: playerLabel(p), stat: stat(p, d.key) });
  }
  if (out.length > 0) return out;
  const bats = me.players.filter((p) => p.kind === 'batter' && s.batting[p.id]).sort((a, b) => s.batting[b.id]!.ab - s.batting[a.id]!.ab).slice(0, 2);
  const pits = me.players.filter((p) => p.kind === 'pitcher' && s.pitching[p.id]).sort((a, b) => s.pitching[b.id]!.ip - s.pitching[a.id]!.ip).slice(0, 1);
  return [...bats, ...pits].map((p) => ({ label: '主力', name: playerLabel(p), stat: stat(p, p.kind === 'batter' ? 'battingAvg' : 'wins') }));
}

/** 縦（1080×1350。保存用）の結果カード */
export function renderResultCard(_before: GameState, result: YearResult): Promise<Blob> {
  return renderCard(result, SHARE_LAYOUT);
}

/** 横（1200×675。X 投稿用）の結果カード */
export function renderResultCardLandscape(_before: GameState, result: YearResult): Promise<Blob> {
  return renderCard(result, SHARE_LAYOUT_LANDSCAPE);
}

async function renderCard(result: YearResult, L: ShareLayout): Promise<Blob> {
  const W = L.width;
  const H = L.height;
  const st = result.state;
  const me = st.teams.find((t) => t.id === st.playerTeamId)!;
  const ev = result.evaluation;
  const cleared = st.owner.status === 'cleared';
  const gm = gmRank(st.owner);
  const title = cleared ? `${ev.year}年目で日本一！` : st.owner.status === 'fired' ? `${ev.year}年目に解任` : `${OWNER.maxYears}年で日本一に届かず`;
  const lines = titleLines(result, me).slice(0, L.titles.max);
  const mvpP = me.players.find((p) => p.id === result.season.awards[me.league].mvp);

  // 画像の読み込み（背景・ロゴ。失敗したらコード製にもどる）
  const bgImg = L.useBackgroundImage ? await loadImage(L.backgroundPath) : null;
  const logo = L.logo.show ? await loadTeamLogo(me.id) : null;
  const emblem = L.emblem.show ? await loadRankImage(gm.grade) : null;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d')!;
  const text = (s: string, x: number, y: number, px: number, o: { bold?: boolean; color?: string; align?: CanvasTextAlign; spacing?: string; maxWidth?: number } = {}) => {
    let size = px;
    c.font = FONT(size, o.bold ?? true);
    if (o.maxWidth) while (size > 12 && c.measureText(s).width > o.maxWidth) { size -= 2; c.font = FONT(size, o.bold ?? true); }
    c.fillStyle = o.color ?? '#ffffff';
    c.textAlign = o.align ?? 'left';
    (c as unknown as { letterSpacing: string }).letterSpacing = o.spacing ?? '0px';
    c.fillText(s, x, y);
    (c as unknown as { letterSpacing: string }).letterSpacing = '0px';
  };
  const el = (e: TextEl, s: string, color?: string) => {
    if (e.show) text(s, e.x, e.y, e.size, { bold: e.bold, color: color ?? e.color, align: e.align, spacing: `${e.spacing ?? 0}px`, maxWidth: e.maxWidth });
  };

  if (bgImg) {
    c.drawImage(bgImg, 0, 0, W, H);
  } else {
    drawCodeBackground(c, W, H, cleared, L.frame.show);
  }

  el(L.tagline, '采配しない野球ゲーム。勝つチームはオフに作られる。');
  el(L.teamName, me.name);
  el(L.leagueName, LEAGUE_NAMES[me.league]);

  // 球団ロゴ（public/logos の画像があればそれ、無ければ SVG ロゴ）
  if (L.logo.show) {
    if (logo) c.drawImage(logo, L.logo.x, L.logo.y, L.logo.size, L.logo.size);
    else {
      const ts = teamStyle(me.id);
      const r = L.logo.size / 2;
      const lg = c.createRadialGradient(L.logo.x + r, L.logo.y + r, 4, L.logo.x + r, L.logo.y + r, r);
      lg.addColorStop(0, ts.main); lg.addColorStop(1, ts.ink);
      c.beginPath(); c.arc(L.logo.x + r, L.logo.y + r, r * 0.93, 0, Math.PI * 2); c.fillStyle = lg; c.fill();
      c.lineWidth = 6; c.strokeStyle = ts.sub; c.stroke();
      text(teamInitial(me.id), L.logo.x + r, L.logo.y + r * 1.3, r, { align: 'center', color: ts.sub });
    }
  }

  // GMランクの紋章（画像）。x, y は中心、画像は radius × 3 の正方形。読み込めないときだけランク文字
  if (L.emblem.show) {
    const size = L.emblem.radius * 3;
    if (emblem) c.drawImage(emblem, L.emblem.x - size / 2, L.emblem.y - size / 2, size, size);
    else text(gm.grade, L.emblem.x, L.emblem.y + L.emblem.radius * 0.5, L.emblem.radius * 1.6, { align: 'center', color: gm.color });
  }
  el(L.gmTitle, gm.title);
  el(L.headline, title, cleared ? L.headline.color : L.headline.colorLose);
  el(L.mvp, `MVP：${mvpP ? playerLabel(mvpP) : 'なし'}`);

  // 年表：細いラインのタイムライン
  const T = L.timeline;
  if (T.show) {
    const hist = st.owner.history;
    c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(T.xLeft, T.y); c.lineTo(T.xRight, T.y); c.stroke();
    hist.forEach((h, i) => {
      const x = hist.length === 1 ? (T.xLeft + T.xRight) / 2 : T.xLeft + ((T.xRight - T.xLeft) * i) / (hist.length - 1);
      const champ = h.reached === 'champion';
      c.beginPath(); c.arc(x, T.y, champ ? 16 : 11, 0, Math.PI * 2);
      c.fillStyle = champ ? T.goldColor : '#0b1d4a'; c.fill();
      c.lineWidth = 3; c.strokeStyle = champ ? '#fff3b0' : 'rgba(255,255,255,0.7)'; c.stroke();
      text(`${h.year}年目`, x, T.y - 34, T.yearSize, { align: 'center', color: T.subColor, bold: false });
      text(`${h.rank}位`, x, T.y + 52, T.rankSize, { align: 'center', color: T.color });
      text(`${h.wins}-${h.losses}${h.ties > 0 ? `-${h.ties}` : ''}`, x, T.y + 90, T.recordSize, { align: 'center', color: T.subColor, bold: false });
      text(REACH[h.reached], x, T.y + 128, T.reachSize, { align: 'center', color: champ ? T.goldColor : T.color });
    });
  }

  // タイトル獲得者（なければ主力）
  const A = L.titles;
  if (A.show) {
    let y = A.y;
    if (A.headerShow) {
      text(lines.length > 0 && lines[0]!.label !== '主力' ? 'TITLE HOLDERS' : 'KEY PLAYERS', A.x, y, A.headerSize, { color: A.headerColor, spacing: '6px' });
      c.fillStyle = 'rgba(255,213,74,0.5)'; c.fillRect(A.x, y + 14, A.width, 2);
    }
    for (const l of lines) {
      y += A.lineHeight;
      text(l.label, A.x, y + 14, A.labelSize, { color: A.labelColor });
      text(l.name, A.x + A.nameX, y + 14, A.nameSize, { color: A.nameColor });
      text(l.stat, A.x + A.width, y + 14, A.statSize, { align: 'right', color: A.statColor });
    }
  }

  el(L.chronicle, st.owner.history.map((h) => `${h.year}年目 ${h.rank}位`).join(' → '));
  el(L.hashtag, '#オフで勝て');

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'));
}

/** コードで描く背景（夜のナイター球場。public/share/share-bg.png が無いときに使う） */
function drawCodeBackground(c: CanvasRenderingContext2D, W: number, H: number, cleared: boolean, frame: boolean): void {
  void cleared;
  const bg = c.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0b1d4a');
  bg.addColorStop(0.45, '#070f26');
  bg.addColorStop(1, '#010206');
  c.fillStyle = bg;
  c.fillRect(0, 0, W, H);
  for (const [lx, ly] of [[140, 40], [940, 40]] as const) {
    const gl = c.createRadialGradient(lx, ly, 0, lx, ly, 520);
    gl.addColorStop(0, 'rgba(255,248,214,0.55)');
    gl.addColorStop(0.35, 'rgba(255,248,214,0.14)');
    gl.addColorStop(1, 'rgba(255,248,214,0)');
    c.fillStyle = gl;
    c.fillRect(0, 0, W, 700);
  }
  c.fillStyle = 'rgba(255,255,255,0.9)';
  for (const lx of [140, 940]) for (let i = 0; i < 4; i++) { c.beginPath(); c.arc(lx - 33 + i * 22, 42, 7, 0, Math.PI * 2); c.fill(); }
  const turf = c.createLinearGradient(0, H - 140, 0, H);
  turf.addColorStop(0, 'rgba(24,110,58,0)');
  turf.addColorStop(1, 'rgba(24,110,58,0.45)');
  c.fillStyle = turf;
  c.fillRect(0, H - 140, W, 140);
  if (frame) {
    c.strokeStyle = 'rgba(255,213,74,0.55)';
    c.lineWidth = 3;
    c.strokeRect(36, 36, W - 72, H - 72);
  }
}
