/** 結果カード画像（縦長 1080×1350）を Canvas API だけで描く。外部ライブラリなし。ナイター球場をイメージした紺〜黒の背景 */
import { OWNER } from '../data/balance';
import { LEAGUE_NAMES } from '../data/names';
import type { GameState, LeagueAwards, Player, SeasonReach } from '../sim/types';
import type { YearResult } from '../sim/year';
import { fmtAvg, playerLabel } from './format';
import { gmRank } from './gmRank';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TeamLogo, teamInitial, teamStyle } from './TeamLogo';

/** TeamLogo の SVG を画像として読み込む（失敗したら null＝簡略版の円で代替） */
async function loadLogo(teamId: string): Promise<HTMLImageElement | null> {
  try {
    const svg = renderToStaticMarkup(createElement(TeamLogo, { teamId, size: 200 })).replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('logo load failed'));
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    });
    return img;
  } catch {
    return null;
  }
}

const W = 1080;
const H = 1350;
const REACH: Record<SeasonReach, string> = { missedPostseason: '圏外', csFirst: 'CS1次', csFinal: 'CS決勝', japanSeries: '日本S', champion: '日本一' };
const GOLD = '#ffd54a';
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

export async function renderResultCard(_before: GameState, result: YearResult): Promise<Blob> {
  const st = result.state;
  const me = st.teams.find((t) => t.id === st.playerTeamId)!;
  const ev = result.evaluation;
  const cleared = st.owner.status === 'cleared';
  const gm = gmRank(st.owner);
  const title = cleared ? `${ev.year}年目で日本一！` : st.owner.status === 'fired' ? `${ev.year}年目に解任` : `${OWNER.maxYears}年で日本一に届かず`;
  const lines = titleLines(result, me).slice(0, 4);
  const logo = await loadLogo(me.id);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d')!;
  const text = (s: string, x: number, y: number, px: number, o: { bold?: boolean; color?: string; align?: CanvasTextAlign; spacing?: string } = {}) => {
    c.font = FONT(px, o.bold ?? true);
    c.fillStyle = o.color ?? '#ffffff';
    c.textAlign = o.align ?? 'left';
    (c as unknown as { letterSpacing: string }).letterSpacing = o.spacing ?? '0px';
    c.fillText(s, x, y);
    (c as unknown as { letterSpacing: string }).letterSpacing = '0px';
  };

  // 背景：深い紺〜黒のナイター空
  const bg = c.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0b1d4a');
  bg.addColorStop(0.45, '#070f26');
  bg.addColorStop(1, '#010206');
  c.fillStyle = bg;
  c.fillRect(0, 0, W, H);
  // 照明の光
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
  // 下部の芝のライン
  const turf = c.createLinearGradient(0, H - 140, 0, H);
  turf.addColorStop(0, 'rgba(24,110,58,0)');
  turf.addColorStop(1, 'rgba(24,110,58,0.45)');
  c.fillStyle = turf;
  c.fillRect(0, H - 140, W, 140);
  // 枠
  c.strokeStyle = 'rgba(255,213,74,0.55)';
  c.lineWidth = 3;
  c.strokeRect(36, 36, W - 72, H - 72);

  text('采配しない野球ゲーム。勝つチームはオフに作られる。', W / 2, 108, 26, { color: '#aab6d8', align: 'center', bold: false });
  text(me.name, 620, 205, Math.min(88, Math.floor(740 / me.name.length)), { align: 'center', spacing: '2px' });
  // 簡略版ロゴ（球団色の円と頭文字）
  const ts = teamStyle(me.id);
  if (logo) {
    c.drawImage(logo, 90, 105, 120, 120);
  } else {
    const lg = c.createRadialGradient(150, 160, 4, 150, 170, 52);
    lg.addColorStop(0, ts.main); lg.addColorStop(1, ts.ink);
    c.beginPath(); c.arc(150, 165, 56, 0, Math.PI * 2); c.fillStyle = lg; c.fill();
    c.lineWidth = 6; c.strokeStyle = ts.sub; c.stroke();
    text(teamInitial(me.id), 150, 187, 60, { align: 'center', color: ts.sub });
  }
  text(LEAGUE_NAMES[me.league], 620, 252, 28, { color: '#aab6d8', align: 'center', bold: false, spacing: '6px' });

  // GMランクのエンブレム（金の縁取りの円＋内側のリング）
  const ex = W / 2;
  const ey = 470;
  const er = 150;
  const em = c.createRadialGradient(ex, ey - 40, 10, ex, ey, er);
  em.addColorStop(0, '#1d3270');
  em.addColorStop(1, '#070f26');
  c.beginPath(); c.arc(ex, ey, er, 0, Math.PI * 2); c.fillStyle = em; c.fill();
  c.lineWidth = 12; c.strokeStyle = gm.color; c.stroke();
  c.beginPath(); c.arc(ex, ey, er - 20, 0, Math.PI * 2); c.lineWidth = 3; c.strokeStyle = 'rgba(255,255,255,0.45)'; c.stroke();
  text('GM RANK', ex, ey - 70, 26, { color: '#c9d3f0', align: 'center', spacing: '6px' });
  text(gm.grade, ex, ey + 52, gm.grade.length >= 3 ? 108 : 132, { align: 'center', color: gm.color });
  text(gm.title, ex, ey + er + 62, 52, { align: 'center' });
  text(title, ex, ey + er + 128, 56, { align: 'center', color: cleared ? GOLD : '#ffb4ab' });

  // 年表：細いラインのタイムライン
  const hist = st.owner.history;
  const ty = 905;
  const x0 = 130;
  const x1 = W - 130;
  c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 2;
  c.beginPath(); c.moveTo(x0, ty); c.lineTo(x1, ty); c.stroke();
  hist.forEach((h, i) => {
    const x = hist.length === 1 ? W / 2 : x0 + ((x1 - x0) * i) / (hist.length - 1);
    const champ = h.reached === 'champion';
    c.beginPath(); c.arc(x, ty, champ ? 16 : 11, 0, Math.PI * 2);
    c.fillStyle = champ ? GOLD : '#0b1d4a'; c.fill();
    c.lineWidth = 3; c.strokeStyle = champ ? '#fff3b0' : 'rgba(255,255,255,0.7)'; c.stroke();
    text(`${h.year}年目`, x, ty - 34, 26, { align: 'center', color: '#c9d3f0', bold: false });
    text(`${h.rank}位`, x, ty + 52, 36, { align: 'center' });
    text(`${h.wins}-${h.losses}${h.ties > 0 ? `-${h.ties}` : ''}`, x, ty + 90, 26, { align: 'center', color: '#c9d3f0', bold: false });
    text(REACH[h.reached], x, ty + 128, 28, { align: 'center', color: champ ? GOLD : '#ffffff' });
  });

  // タイトル獲得者（なければ主力）
  let y = 1100;
  text(lines.length > 0 && lines[0]!.label !== '主力' ? 'TITLE HOLDERS' : 'KEY PLAYERS', 90, y, 26, { color: GOLD, spacing: '6px' });
  c.fillStyle = 'rgba(255,213,74,0.5)'; c.fillRect(90, y + 14, W - 180, 2);
  for (const l of lines) {
    y += 50;
    text(l.label, 90, y + 14, 26, { color: GOLD });
    text(l.name, 290, y + 14, 34);
    text(l.stat, W - 90, y + 14, 30, { align: 'right', color: '#e6ecff' });
  }

  text('#ゼロから日本一', W / 2, H - 70, 36, { color: GOLD, align: 'center', spacing: '4px' });

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'));
}
