/**
 * 結果カード画像（縦 1080×1350 / 横 1200×675）を Canvas API だけで描く。外部ライブラリなし。
 * 配置は src/data/shareLayout.ts、載せる中身は shareData.ts、ランク別のテーマ（金／銀青／暗）はここで決める。
 * 描画の本体 drawShareCard は同期の純粋な描画関数（テストでは何もしない偽の context でも動く）。
 */
import { OWNER } from '../data/balance';
import { SHARE_FONT, SHARE_LAYOUT, SHARE_LAYOUT_LANDSCAPE, SHARE_PARTS_DIR, SHARE_PARTS_ENABLED, SHARE_PARTS_GLOW_CUT, type PartBox, type ShareLayout } from '../data/shareLayout';
import type { YearResult } from '../sim/year';
import type { GameState } from '../sim/types';
import { loadRankImage } from './RankEmblem';
import { buildShareData, type ShareData, type ShareTheme } from './shareData';
import { loadImage, loadTeamLogo, teamIndex, teamInitial, teamStyle } from './TeamLogo';

export { titleLines } from './shareData';

const FONT_FAMILY = '"Hiragino Kaku Gothic ProN", "Hiragino Sans", "Noto Sans JP", "Yu Gothic", "Meiryo", sans-serif';
const SERIF_STACK = `"${SHARE_FONT.serif}", "Hiragino Mincho ProN", "Yu Mincho", serif`;
const font = (px: number, bold: boolean, italic = false, serif = false) =>
  serif ? `${italic ? 'italic ' : ''}${bold ? '800' : '700'} ${px}px ${SERIF_STACK}` : `${italic ? 'italic ' : ''}${bold ? '900' : '600'} ${px}px ${FONT_FAMILY}`;

interface Palette {
  accent: string; accentDark: string; text: string; sub: string;
  plate: [string, string]; plateStroke: string;
  box: [string, string]; boxStroke: string; champ: [string, string]; champText: string; lastBox: [string, string] | null;
  panelFill: string; panelStroke: string; laurel: string;
}
const PALETTES: Record<ShareTheme, Palette> = {
  gold: { accent: '#ffd54a', accentDark: '#c58a0a', text: '#ffffff', sub: '#c9d3f0', plate: ['#7a1020', '#35060d'], plateStroke: '#ffd54a', box: ['#1a3777', '#0b1736'], boxStroke: '#5a7fd0', champ: ['#ffe27a', '#c58a0a'], champText: '#3a2400', lastBox: null, panelFill: 'rgba(7,14,38,.90)', panelStroke: '#e8b92a', laurel: '#e8b92a' },
  silver: { accent: '#dbe4f5', accentDark: '#8a98b4', text: '#ffffff', sub: '#c3d0ea', plate: ['#3a5282', '#141f3a'], plateStroke: '#dbe4f5', box: ['#24407a', '#0d1a38'], boxStroke: '#9fb6e0', champ: ['#f2f6ff', '#9aa8c4'], champText: '#1b2540', lastBox: null, panelFill: 'rgba(8,16,40,.90)', panelStroke: '#b8c6e0', laurel: '#cdd7ec' },
  dark: { accent: '#cdbd92', accentDark: '#7a6540', text: '#ece7dc', sub: '#a9a496', plate: ['#2d2118', '#0d0a08'], plateStroke: '#8a6f4a', box: ['#1e2229', '#0c0e12'], boxStroke: '#6b5a48', champ: ['#cdbd92', '#7a6540'], champText: '#1a1408', lastBox: ['#9a1616', '#3a0707'], panelFill: 'rgba(8,8,10,.90)', panelStroke: '#7a6247', laurel: '#9d8a62' },
};

export interface ShareImages {
  /** 明朝体が使えるか（読み込めたときだけ true。false ならゴシックで描く） */
  serif?: boolean;
  bg: CanvasImageSource | null;
  /** テーマ専用の背景画像か（そうでなければ既定の背景にコードで色調整する） */
  bgThemed: boolean;
  logo: CanvasImageSource | null;
  emblem: CanvasImageSource | null;
  /** 部品画像（無い・読み込み失敗は未指定か null。その要素だけ Canvas 描画にフォールバック） */
  parts?: Partial<Record<PartKey, CanvasImageSource | null>>;
}

export type PartKey = 'badge' | 'hashtag' | 'result' | 'title' | 'teamName' | 'underline' | 'league' | 'headline' | 'stamp';

/** 部品の画像ファイル名（拡張子なし）。テーマ・ランク・球団・リーグで決まる */
export function partNames(L: ShareLayout, d: ShareData): Partial<Record<PartKey, string>> {
  const t = d.theme;
  const out: Partial<Record<PartKey, string>> = {};
  if (L.parts.badge) out.badge = `badge-${t}`;
  if (L.parts.hashtag) out.hashtag = `hashtag-${t}`;
  if (L.parts.result) out.result = `result-${t}`;
  if (L.parts.title) out.title = `title-${d.grade}`;
  if (L.parts.teamName) out.teamName = `teamname-${teamIndex(d.teamId) + 1}`;
  if (L.parts.underline) out.underline = `underline-${t}`;
  if (L.parts.league) out.league = `league-${d.league}-${t}`;
  if (L.parts.stamp && d.grade === 'G') out.stamp = 'stamp-fired';
  if (L.parts.headline && d.headline.part) out.headline = `headline-${d.headline.part}`;
  return out;
}

type Ctx = CanvasRenderingContext2D;

/** 決定的な疑似乱数（紙吹雪・ひび割れの配置用。ゲームの乱数とは無関係） */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function chamfer(c: Ctx, x: number, y: number, w: number, h: number, k: number): void {
  c.beginPath();
  c.moveTo(x + k, y); c.lineTo(x + w - k, y); c.lineTo(x + w, y + k); c.lineTo(x + w, y + h - k);
  c.lineTo(x + w - k, y + h); c.lineTo(x + k, y + h); c.lineTo(x, y + h - k); c.lineTo(x, y + k); c.closePath();
}

function vgrad(c: Ctx, y0: number, y1: number, a: string, b: string): CanvasGradient {
  const g = c.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, a); g.addColorStop(1, b);
  return g;
}

/** 月桂樹の飾り（線画の葉を円弧に沿って並べる）。side=-1 が左、+1 が右 */
function laurel(c: Ctx, cx: number, cy: number, r: number, side: -1 | 1, color: string): void {
  c.save();
  c.fillStyle = color;
  c.strokeStyle = color;
  c.lineWidth = Math.max(1.5, r * 0.04);
  c.beginPath(); c.arc(cx, cy, r, side === -1 ? Math.PI * 0.55 : Math.PI * 0.45, side === -1 ? Math.PI * 1.45 : -Math.PI * 0.45, side === 1); c.stroke();
  for (let i = 0; i < 7; i++) {
    const a = (Math.PI * (0.62 + (0.8 * i) / 6)) ;
    const x = cx + side * Math.sin(a - 0.1) * r;
    const y = cy + Math.cos(a) * r * 0.95 - r * 0.05;
    c.save(); c.translate(x, y); c.rotate(side * (a + 1.1));
    c.beginPath(); c.ellipse(0, 0, r * 0.2, r * 0.075, 0, 0, Math.PI * 2); c.fill();
    c.restore();
  }
  c.restore();
}

function crownIcon(c: Ctx, x: number, y: number, s: number, color: string): void {
  c.save(); c.fillStyle = color; c.beginPath();
  c.moveTo(x - s, y + s * 0.6); c.lineTo(x - s, y - s * 0.4); c.lineTo(x - s * 0.5, y + s * 0.1); c.lineTo(x, y - s * 0.6);
  c.lineTo(x + s * 0.5, y + s * 0.1); c.lineTo(x + s, y - s * 0.4); c.lineTo(x + s, y + s * 0.6); c.closePath(); c.fill(); c.restore();
}

/** 赤い筆のかすれ帯（悪いテーマの見出しの後ろ） */
function brush(c: Ctx, x: number, y: number, w: number, h: number, rnd: () => number): void {
  c.save();
  c.beginPath();
  const steps = 22;
  for (let i = 0; i <= steps; i++) { const px = x + (w * i) / steps; c.lineTo(px, y + h * (0.12 + rnd() * 0.18)); }
  for (let i = steps; i >= 0; i--) { const px = x + (w * i) / steps; c.lineTo(px, y + h * (0.78 + rnd() * 0.2)); }
  c.closePath();
  const g = c.createLinearGradient(x, y, x + w, y);
  g.addColorStop(0, 'rgba(120,10,10,0)'); g.addColorStop(0.12, 'rgba(160,16,16,.95)'); g.addColorStop(0.85, 'rgba(140,12,12,.95)'); g.addColorStop(1, 'rgba(120,10,10,0)');
  c.fillStyle = g; c.fill();
  c.restore();
}

/** 戻り値なしの同期描画。偽の context でも例外にならないよう、context の機能は最小限に使う */
export function drawShareCard(c: Ctx, L: ShareLayout, d: ShareData, img: ShareImages): void {
  const W = L.width;
  const H = L.height;
  const P = PALETTES[d.theme];
  const landscape = W >= H;
  const serif = !!img.serif;
  const rnd = lcg(20260101 + d.boxes.length * 7 + d.grade.length);

  const text = (s: string, x: number, y: number, size: number, o: { bold?: boolean; italic?: boolean; color?: string | CanvasGradient; align?: CanvasTextAlign; spacing?: number; maxWidth?: number; stroke?: string; shadow?: boolean; gothic?: boolean } = {}) => {
    let px = size;
    const useSerif = serif && !o.gothic;
    c.font = font(px, o.bold ?? true, o.italic, useSerif);
    if (o.maxWidth) while (px > 10 && c.measureText(s).width > o.maxWidth) { px -= 2; c.font = font(px, o.bold ?? true, o.italic, useSerif); }
    c.textAlign = o.align ?? 'left';
    c.lineJoin = 'round';
    (c as unknown as { letterSpacing: string }).letterSpacing = `${o.spacing ?? 0}px`;
    if (o.shadow) { c.fillStyle = 'rgba(0,0,0,.65)'; c.fillText(s, x + px * 0.04, y + px * 0.06); }
    if (o.stroke) { c.lineWidth = Math.max(2, px * 0.07); c.strokeStyle = o.stroke; c.strokeText(s, x, y); }
    c.fillStyle = o.color ?? P.text;
    c.fillText(s, x, y);
    (c as unknown as { letterSpacing: string }).letterSpacing = '0px';
  };
  const P_ = img.parts ?? {};
  /** 部品を枠に contain で収めて描く。描けたら true */
  const part = (key: PartKey, box: PartBox | null): boolean => {
    const im = P_[key];
    if (!box || !im) return false;
    const iw = (im as { width?: number }).width || 1;
    const ih = (im as { height?: number }).height || 1;
    const k = Math.min(box.w / iw, box.h / ih);
    c.drawImage(im, box.x - (iw * k) / 2, box.y - (ih * k) / 2, iw * k, ih * k);
    return true;
  };
  const plate = (x: number, y: number, w: number, h: number, fill: string | CanvasGradient, stroke: string, k = 12, lw = 3) => {
    chamfer(c, x, y, w, h, k); c.fillStyle = fill; c.fill(); c.lineWidth = lw; c.strokeStyle = stroke; c.stroke();
  };

  // ---- 背景 ----
  if (img.bg) {
    const desat = !img.bgThemed && d.theme === 'silver';
    // 銀青テーマ：専用背景が無いときは、彩度を落として（金の要素を銀に寄せて）から青の膜を重ねる
    if (desat) (c as unknown as { filter: string }).filter = 'saturate(0.3)';
    c.drawImage(img.bg, 0, 0, W, H);
    if (desat) (c as unknown as { filter: string }).filter = 'none';
    if (!img.bgThemed && d.theme === 'dark') { c.fillStyle = 'rgba(4,4,8,.55)'; c.fillRect(0, 0, W, H); }
    if (!img.bgThemed && d.theme === 'silver') { c.fillStyle = 'rgba(60,100,190,.30)'; c.fillRect(0, 0, W, H); }
  } else {
    const bg = c.createLinearGradient(0, 0, 0, H);
    if (d.theme === 'dark') { bg.addColorStop(0, '#12141c'); bg.addColorStop(1, '#030305'); }
    else if (d.theme === 'silver') { bg.addColorStop(0, '#16284f'); bg.addColorStop(1, '#050a1a'); }
    else { bg.addColorStop(0, '#0b1d4a'); bg.addColorStop(0.5, '#070f26'); bg.addColorStop(1, '#010206'); }
    c.fillStyle = bg; c.fillRect(0, 0, W, H);
    if (L.frame.show) { c.strokeStyle = P.panelStroke; c.lineWidth = 3; c.strokeRect(36, 36, W - 72, H - 72); }
  }
  // 暗いテーマ：ひび割れ線（専用背景にはひび割れが描かれているので、そのときは描かない）
  if (d.theme === 'dark' && !img.bgThemed) {
    c.save(); c.strokeStyle = 'rgba(150,120,90,.35)'; c.lineWidth = 2;
    for (let i = 0; i < 9; i++) {
      let x = rnd() < 0.5 ? rnd() * W * 0.25 : W - rnd() * W * 0.25;
      let y = rnd() * H;
      c.beginPath(); c.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (rnd() - 0.5) * 60; y += 30 + rnd() * 50; c.lineTo(x, y); }
      c.stroke();
    }
    c.restore();
  }
  // 紙吹雪（金・銀青）
  const confetti = d.theme === 'gold' ? 38 : 0;
  c.save();
  for (let i = 0; i < confetti; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const inside = y > H * 0.22 && x > W * 0.08 && x < W * 0.92 && y < H * 0.95;
    if (inside) continue;
    c.save(); c.translate(x, y); c.rotate(rnd() * Math.PI); c.fillStyle = d.theme === 'gold' ? 'rgba(255,213,74,.85)' : 'rgba(219,228,245,.75)'; c.fillRect(-9, -4, 18, 8); c.restore();
  }
  c.restore();

  // ---- 上部：ハッシュタグと「シーズン結果」 ----
  const badgeDone = part('badge', L.parts.badge);
  const hashDone = badgeDone || part('hashtag', L.parts.hashtag);
  const resultDone = badgeDone || part('result', L.parts.result);
  if (L.hashtag.show && !hashDone) text('＃オフで勝て！', L.hashtag.x, L.hashtag.y, L.hashtag.size, { italic: true, gothic: true, color: vgrad(c, L.hashtag.y - L.hashtag.size, L.hashtag.y, '#fff3b0', P.accent), align: L.hashtag.align, spacing: L.hashtag.spacing, shadow: true, maxWidth: L.hashtag.maxWidth });
  if (L.badge.show && !resultDone) {
    const b = L.badge;
    plate(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, vgrad(c, b.y - b.h / 2, b.y + b.h / 2, '#11151f', '#05070c'), P.plateStroke, 10, 2);
    text('シーズン結果', b.x, b.y + b.size * 0.36, b.size, { align: 'center', color: P.accent, spacing: 3 });
  }

  // 紋章＋小札＋称号の帯が一体の部品
  const titleDone = part('title', L.parts.title);
  // ---- 紋章（SSS は後ろに虹色〜紫の放射光） ----
  if (L.emblem.show && !titleDone) {
    const e = L.emblem;
    if (d.grade === 'SSS' || d.grade === 'SS') {
      // 紋章の後ろの爆発的な光：半径 size×1.3、加算合成、放射状の光の筋 20 本
      const R = e.size * 1.3;
      const sss = d.grade === 'SSS';
      c.save();
      c.globalCompositeOperation = 'lighter';
      const g = c.createRadialGradient(e.x, e.y, e.size * 0.1, e.x, e.y, R);
      if (sss) { g.addColorStop(0, 'rgba(255,240,170,.95)'); g.addColorStop(0.3, 'rgba(255,120,200,.6)'); g.addColorStop(0.6, 'rgba(120,90,255,.4)'); g.addColorStop(1, 'rgba(60,40,160,0)'); }
      else { g.addColorStop(0, 'rgba(255,236,150,.9)'); g.addColorStop(0.35, 'rgba(255,190,60,.5)'); g.addColorStop(1, 'rgba(200,120,20,0)'); }
      c.fillStyle = g; c.beginPath(); c.arc(e.x, e.y, R, 0, Math.PI * 2); c.fill();
      const rays = 28;
      const len = e.size * 0.85;
      for (let i = 0; i < rays; i++) {
        const ang = (Math.PI * 2 * i) / rays + 0.05;
        const w = 0.025;
        const hue = (280 + (i / rays) * 130) % 360; // 紫〜桃〜金（280°〜50°）
        const tx = e.x + Math.cos(ang) * len;
        const ty = e.y + Math.sin(ang) * len;
        const rg = c.createLinearGradient(e.x, e.y, tx, ty);
        rg.addColorStop(0, sss ? `hsla(${hue}, 90%, 70%, .30)` : 'rgba(255,236,160,.30)');
        rg.addColorStop(1, sss ? `hsla(${hue}, 90%, 70%, 0)` : 'rgba(255,236,160,0)');
        c.fillStyle = rg;
        c.beginPath(); c.moveTo(e.x, e.y); c.lineTo(e.x + Math.cos(ang - w) * len, e.y + Math.sin(ang - w) * len); c.lineTo(e.x + Math.cos(ang + w) * len, e.y + Math.sin(ang + w) * len); c.closePath(); c.fill();
      }
      c.restore();
    } else if (d.theme !== 'dark') {
      const g = c.createRadialGradient(e.x, e.y, e.size * 0.1, e.x, e.y, e.size * 0.7);
      g.addColorStop(0, d.theme === 'gold' ? 'rgba(255,226,122,.55)' : 'rgba(190,210,255,.4)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.beginPath(); c.arc(e.x, e.y, e.size * 0.7, 0, Math.PI * 2); c.fill();
    }
    if (img.emblem) c.drawImage(img.emblem, e.x - e.size / 2, e.y - e.size / 2, e.size, e.size);
    else text(d.grade, e.x, e.y + e.size * 0.15, e.size * 0.45, { align: 'center', color: d.gm.color, shadow: true });
  }

  // ---- GMランクの小札＋称号の帯 ----
  if (L.rankPlate.show && !titleDone) {
    const r = L.rankPlate;
    const x = r.x - r.w / 2;
    const y = r.y - r.h / 2;
    if (L.showLaurel && d.theme !== 'dark') { laurel(c, x - 6, r.y, r.h * 0.75, -1, P.laurel); laurel(c, x + r.w + 6, r.y, r.h * 0.75, 1, P.laurel); }
    plate(x, y, r.w, r.h, vgrad(c, y, y + r.h, P.plate[0], P.plate[1]), P.plateStroke, 14, 4);
    text(d.gm.title, r.x, r.y + r.titleSize * 0.36, r.titleSize, { align: 'center', maxWidth: r.w - 70, stroke: 'rgba(0,0,0,.6)', shadow: true });
    const lw = r.labelSize * 6.2;
    plate(r.x - lw / 2, y - r.labelSize * 0.9, lw, r.labelSize * 1.8, '#0c0f18', P.plateStroke, 8, 2);
    text('GMランク', r.x, y + r.labelSize * 0.3, r.labelSize, { align: 'center', color: P.accent, spacing: 2 });
  }

  // ---- 球団ロゴ・球団名・リーグ名 ----
  if (L.logo.show) {
    if (img.logo) c.drawImage(img.logo, L.logo.x, L.logo.y, L.logo.size, L.logo.size);
    else {
      const ts = teamStyle(d.teamId);
      const r = L.logo.size / 2;
      c.beginPath(); c.arc(L.logo.x + r, L.logo.y + r, r * 0.93, 0, Math.PI * 2); c.fillStyle = ts.main; c.fill();
      c.lineWidth = 6; c.strokeStyle = ts.sub; c.stroke();
      text(teamInitial(d.teamId), L.logo.x + r, L.logo.y + r * 1.3, r, { align: 'center', color: ts.sub });
    }
  }
  const teamDone = part('teamName', L.parts.teamName);
  if (teamDone) part('underline', L.parts.underline);
  const leagueDone = part('league', L.parts.league);
  if (L.teamName.show && !teamDone) text(d.teamName, L.teamName.x, L.teamName.y, L.teamName.size, { align: L.teamName.align, spacing: L.teamName.spacing, maxWidth: L.teamName.maxWidth, shadow: true });
  if (L.leagueName.show && !leagueDone) {
    const e = L.leagueName;
    c.font = font(e.size, e.bold, false, serif);
    const tw = Math.min(c.measureText(d.leagueName).width, 200);
    if (L.showLaurel && d.theme !== 'dark') { laurel(c, e.x - tw / 2 - 22, e.y - e.size * 0.35, e.size * 0.7, -1, P.laurel); laurel(c, e.x + tw / 2 + 22, e.y - e.size * 0.35, e.size * 0.7, 1, P.laurel); }
    text(d.leagueName, e.x, e.y, e.size, { align: e.align, spacing: e.spacing, bold: e.bold, color: P.sub });
  }

  // ---- 大見出し ----
  const headDone = part('headline', L.parts.headline);
  if (L.headline.show && !headDone) {
    const h = L.headline;
    const tone = d.headline.tone;
    if (tone === 'red') brush(c, h.x - h.maxWidth / 2 - 30, h.y - h.size * 0.95, h.maxWidth + 60, h.size * 1.15, rnd);
    if (L.showLaurel && tone === 'gold') { laurel(c, h.x - h.laurelDx + 40, h.y - h.size * 0.35, h.size * 0.55, -1, P.laurel); laurel(c, h.x + h.laurelDx - 40, h.y - h.size * 0.35, h.size * 0.55, 1, P.laurel); }
    const fill = tone === 'gold' ? vgrad(c, h.y - h.size, h.y, '#fff7c2', '#d99a10') : tone === 'silver' ? vgrad(c, h.y - h.size, h.y, '#ffffff', '#9fb0d0') : vgrad(c, h.y - h.size, h.y, '#f4efe4', '#a9a08e');
    const stroke = tone === 'gold' ? '#5a3a00' : '#1a1a22';
    const bang = d.headline.text.endsWith('！') && serif;
    if (!bang) text(d.headline.text, h.x, h.y, h.size, { align: 'center', color: fill, maxWidth: h.maxWidth, stroke, shadow: true });
    else {
      // 明朝体の「！」は「／」に見えるので、末尾の「！」だけゴシック体（900）で、本文の幅を測って右に続ける
      const body = d.headline.text.slice(0, -1);
      let px = h.size;
      const wid = (size: number) => { c.font = font(size, true, false, true); const a = c.measureText(body).width; c.font = font(size, true, false, false); return [a, c.measureText('！').width] as const; };
      let [wb, wg] = wid(px);
      while (px > 10 && wb + wg > h.maxWidth) { px -= 2; [wb, wg] = wid(px); }
      const x0 = h.x - (wb + wg) / 2;
      text(body, x0, h.y, px, { align: 'left', color: fill, stroke, shadow: true });
      text('！', x0 + wb, h.y, px, { align: 'left', color: fill, stroke, shadow: true, gothic: true });
    }
  }

  // ---- 「5年間の歩み」 ----
  const J = L.journey;
  if (J.show && d.boxes.length > 0) {
    // 箱の大きさは5年のときと同じ。遊んだ年数が5年未満なら、枠の幅も年数に合わせて縮めて中央に置く
    const n = d.boxes.length;
    const boxW = Math.min((J.w - J.pad * 2 - J.gap * (n - 1)) / n, J.boxMaxW);
    const total = boxW * n + J.gap * (n - 1);
    const fw = Math.min(J.w, total + J.pad * 2);
    const fx = J.x + (J.w - fw) / 2;
    c.save(); c.fillStyle = P.panelFill; chamfer(c, fx, J.y, fw, J.h, 14); c.fill(); c.lineWidth = 3; c.strokeStyle = P.panelStroke; c.stroke(); c.restore();
    // 札の文言：日本一で終わった（SSS〜B）は「日本一までの歩み」、解任（G）は遊んだ年数、それ以外は「5年間の歩み」
    const label = d.theme === 'gold' ? '日本一までの歩み' : `${d.grade === 'G' ? n : OWNER.maxYears}年間の歩み`;
    c.font = font(J.headerSize, true, false, serif);
    const hw = Math.min(Math.max(c.measureText(label).width + J.headerSize * 2.4, 120), fw - 24);
    // 札は枠の上辺の中央に重ねる
    plate(fx + (fw - hw) / 2, J.y - J.headerSize * 0.85, hw, J.headerSize * 1.7, '#0c0f18', P.plateStroke, 10, 2);
    text(label, fx + fw / 2, J.y + J.headerSize * 0.36, J.headerSize, { align: 'center', color: P.accent, maxWidth: hw - 10 });
    const x0 = fx + J.pad;
    const by = J.y + J.headerSize * 1.2 + 8;
    const bh = J.h - (by - J.y) - J.pad;
    d.boxes.forEach((b, i) => {
      const bx = x0 + i * (boxW + J.gap);
      const fill: [string, string] = b.champion ? P.champ : b.last && P.lastBox ? P.lastBox : P.box;
      if (b.champion) {
        // 日本一の箱は、外側に金の光を出す
        c.save(); c.shadowColor = '#ffd54a'; c.shadowBlur = 24; c.globalAlpha = 0.8; chamfer(c, bx, by, boxW, bh, 8); c.fillStyle = fill[1]; c.fill(); c.restore();
      }
      plate(bx, by, boxW, bh, vgrad(c, by, by + bh, fill[0], fill[1]), b.champion ? '#fff3b0' : P.boxStroke, 8, b.champion ? 3 : 2);
      // 年の帯（少し暗い）と区切り線
      const yh = J.yearSize + 12;
      c.save(); chamfer(c, bx, by, boxW, bh, 8); c.clip();
      c.fillStyle = 'rgba(0,0,0,.22)'; c.fillRect(bx, by, boxW, yh);
      c.fillStyle = 'rgba(255,255,255,.25)'; c.fillRect(bx, by + yh, boxW, 1);
      // 日本一・最終年（赤）の箱は、上から15%に白い光を入れて板に見せる
      if (b.champion || (b.last && P.lastBox)) {
        const gl = c.createLinearGradient(0, by, 0, by + bh * 0.15);
        gl.addColorStop(0, 'rgba(255,255,255,.35)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
        c.fillStyle = gl; c.fillRect(bx, by, boxW, bh * 0.15);
      }
      c.restore();
      const ink = b.champion ? P.champText : P.text;
      text(`${b.year}年目`, bx + boxW / 2, by + J.yearSize + 4, J.yearSize, { align: 'center', color: b.champion ? P.champText : P.sub, maxWidth: boxW - 10 });
      const mainPx = b.champion ? J.mainSize * 1.1 : J.mainSize;
      text(b.main, bx + boxW / 2, by + yh + (bh - yh - J.subSize - 14) / 2 + mainPx * 0.36, mainPx, { align: 'center', color: ink, maxWidth: boxW - 12 });
      text(b.sub, bx + boxW / 2, by + bh - 10, J.subSize, { align: 'center', color: b.champion ? P.champText : P.sub, bold: false, maxWidth: boxW - 8 });
      if (i < n - 1) { c.fillStyle = P.accent; c.beginPath(); c.moveTo(bx + boxW, by + bh / 2 - 10); c.lineTo(bx + boxW + J.gap, by + bh / 2); c.lineTo(bx + boxW, by + bh / 2 + 10); c.closePath(); c.fill(); }
    });
  }

  // ---- 下段：タイトル取得者／主力選手の成績 ----
  const A = L.panel;
  if (A.show) {
    c.save(); c.fillStyle = P.panelFill; chamfer(c, A.x, A.y, A.w, A.h, 14); c.fill(); c.lineWidth = 3; c.strokeStyle = P.panelStroke; c.stroke(); c.restore();
    const head = d.panel.kind === 'titles' ? '主なタイトル取得者' : `主力選手の成績（${d.finalYear}年目）`;
    plate(A.x + 12, A.y - A.headerSize * 0.8, A.headerW, A.headerSize * 1.7, '#0c0f18', P.plateStroke, 8, 2);
    text(head, A.x + 12 + A.headerW / 2, A.y + A.headerSize * 0.4, A.headerSize, { align: 'center', color: P.accent, maxWidth: A.headerW - 16 });
    const iy = A.y + A.headerSize * 1.4 + 6;
    if (d.panel.kind === 'titles') {
      const gap = 12;
      const cw = (A.w - A.pad * 2 - gap) / 2;
      d.panel.titles.forEach((t, i) => {
        const col = i % 2;
        const row = Math.floor(i / 2);
        const x = A.x + A.pad + col * (cw + gap);
        const y = iy + row * A.rowH;
        plate(x, y, cw, A.rowH - 6, 'rgba(255,255,255,.06)', 'rgba(255,255,255,.14)', 6, 1);
        crownIcon(c, x + 18, y + (A.rowH - 6) / 2, 9, P.accent);
        text(t.label, x + 36, y + (A.rowH - 6) / 2 + A.labelSize * 0.35, A.labelSize, { color: P.accent, maxWidth: cw * 0.3 });
        text(`${t.name}（${t.stat}）`, x + cw * 0.36, y + (A.rowH - 6) / 2 + A.size * 0.35, A.size, { maxWidth: cw * 0.62, bold: false });
      });
    } else {
      const ps = d.panel.players;
      if (landscape) {
        const cw = (A.w - A.pad * 2) / Math.max(1, ps.length);
        // 名前と成績の2行を、枠の内側で上下中央に置く
        const availH = A.y + A.h - A.pad - iy;
        const blockH = A.size * 2 + 14;
        const y1 = iy + (availH - blockH) / 2 + A.size;
        ps.forEach((p, i) => {
          const cx = A.x + A.pad + cw * i + cw / 2;
          text(`${p.name} [${p.pos}]`, cx, y1, A.size, { align: 'center', maxWidth: cw - 12 });
          text(p.stat, cx, y1 + A.size + 14, A.size, { align: 'center', color: P.sub, bold: false, maxWidth: cw - 12 });
        });
      } else {
        ps.forEach((p, i) => {
          const y = iy + i * A.rowH + A.size + 6;
          text(`${p.name} [${p.pos}]`, A.x + A.pad + 10, y, A.size, { maxWidth: A.w * 0.5 });
          text(p.stat, A.x + A.w - A.pad - 10, y, A.size, { align: 'right', color: P.sub, bold: false, maxWidth: A.w * 0.4 });
          if (i < ps.length - 1) { c.fillStyle = 'rgba(255,255,255,.12)'; c.fillRect(A.x + A.pad, y + 12, A.w - A.pad * 2, 1); }
        });
      }
    }
  }

  // ---- G ランクだけ：クリップボードと「解任」のスタンプ ----
  // 「解任」の判子の部品：クリップボードの紙の上に、少し傾けて置く（読み込めたときは、Canvas の小さなスタンプは出さない）
  let stampDone = false;
  if (d.grade === 'G' && L.parts.stamp && P_.stamp) {
    c.save(); c.translate(L.parts.stamp.x, L.parts.stamp.y); c.rotate(L.parts.stamp.angle);
    stampDone = part('stamp', { x: 0, y: 0, w: L.parts.stamp.w, h: L.parts.stamp.h });
    c.restore();
  }
  if (d.grade === 'G' && L.stamp.show && !stampDone) {
    const s = L.stamp;
    if (img.bgThemed) {
      // 専用背景のクリップボードの上にスタンプだけを押す
      c.save(); c.translate(s.bgX, s.bgY); c.rotate(0.16);
    } else {
      c.save(); c.translate(s.x, s.y); c.rotate(-0.14);
      c.fillStyle = vgrad(c, -s.size * 0.7, s.size * 0.7, '#cdbfa6', '#8a8068'); c.strokeStyle = '#3a3226'; c.lineWidth = 3;
      chamfer(c, -s.size * 0.5, -s.size * 0.65, s.size, s.size * 1.3, 8); c.fill(); c.stroke();
      c.fillStyle = '#2a2a30'; c.fillRect(-s.size * 0.22, -s.size * 0.72, s.size * 0.44, s.size * 0.16);
      c.rotate(0.3);
    }
    c.strokeStyle = '#b01818'; c.lineWidth = 5; c.strokeRect(-s.size * 0.34, -s.size * 0.18, s.size * 0.68, s.size * 0.36);
    text('解任', 0, s.size * 0.1, s.size * 0.3, { align: 'center', color: '#b01818' });
    c.restore();
  }
}

/** 画像の読み込み（背景はテーマ専用があればそれ、無ければ既定。ロゴと紋章は完了まで待つ。失敗は null） */
/** 明朝体（Web フォント）の読み込みを待つ。失敗・タイムアウト（3秒）なら false（ゴシックで描く） */
async function loadSerif(sample: string): Promise<boolean> {
  if (typeof document === 'undefined' || !document.fonts?.load) return false;
  try {
    const timeout = new Promise<boolean>((r) => window.setTimeout(() => r(false), SHARE_FONT.timeoutMs));
    const load = Promise.all(SHARE_FONT.weights.map((w) => document.fonts.load(`${w} 40px "${SHARE_FONT.serif}"`, sample))).then((r) => r.every((x) => x.length > 0));
    return await Promise.race([load, timeout]);
  } catch {
    return false;
  }
}

/** 部品の薄い半透明のにじみ（白っぽい靄になる）を削る。失敗したら元の画像のまま */
const glowCache = new Map<string, CanvasImageSource>();
function cutGlow(im: HTMLImageElement, key: string): CanvasImageSource {
  const hit = glowCache.get(key);
  if (hit) return hit;
  const out = cutGlowRaw(im);
  glowCache.set(key, out);
  return out;
}
function cutGlowRaw(im: HTMLImageElement): CanvasImageSource {
  const { lo, hi } = SHARE_PARTS_GLOW_CUT;
  if (hi <= 0 || typeof document === 'undefined') return im;
  try {
    const cv = document.createElement('canvas');
    cv.width = im.naturalWidth; cv.height = im.naturalHeight;
    const cx = cv.getContext('2d')!;
    cx.drawImage(im, 0, 0);
    const data = cx.getImageData(0, 0, cv.width, cv.height);
    const px = data.data;
    for (let i = 3; i < px.length; i += 4) {
      const a = px[i]!;
      if (a >= hi) continue;
      if (a <= lo) { px[i] = 0; continue; }
      const t = (a - lo) / (hi - lo);
      px[i] = Math.round(a * t * t * (3 - 2 * t));
    }
    cx.putImageData(data, 0, 0);
    return cv;
  } catch {
    return im;
  }
}

async function loadImages(L: ShareLayout, d: ShareData): Promise<ShareImages> {
  const names = SHARE_PARTS_ENABLED ? partNames(L, d) : {};
  const keys = Object.keys(names) as PartKey[];
  // 背景・ロゴ・部品・フォントは、すべて同時に読み込む（同じ画像は loadImage が使い回す）
  const bgP = (async () => {
    if (!L.useBackgroundImage) return { bg: null as HTMLImageElement | null, bgThemed: false };
    const themed = await loadImage(L.themeBackgrounds[d.theme]);
    if (themed) return { bg: themed, bgThemed: true };
    return { bg: await loadImage(L.defaultBackground), bgThemed: false };
  })();
  const logoP = L.logo.show ? loadTeamLogo(d.teamId) : Promise.resolve(null);
  const partsP = Promise.all(keys.map((k) => loadImage(`${SHARE_PARTS_DIR}${names[k]}.webp`)));
  const sample = [d.teamName, d.leagueName, d.gm.title, d.headline.text, '＃オフで勝て！シーズン結果GMランク年間の歩み日本一位勝敗主なタイトル取得者主力選手の成績年目王本打点防御率盗塁MVP首位最多優秀', ...d.boxes.map((b) => b.main + b.sub), ...d.panel.titles.map((t) => t.label + t.name + t.stat), ...d.panel.players.map((p) => p.name + p.stat)].join('');
  const serifP = loadSerif(sample);
  const [{ bg, bgThemed }, logo, loaded, serif] = await Promise.all([bgP, logoP, partsP, serifP]);
  const parts: Partial<Record<PartKey, CanvasImageSource | null>> = {};
  keys.forEach((k, i) => { const im = loaded[i]; parts[k] = im ? (k === 'title' ? im : cutGlow(im, names[k] as string)) : null; });
  // 紋章画像は、称号の一体部品（title）が使えないときだけ読み込む
  const emblem = L.emblem.show && !parts.title ? await loadRankImage(d.grade) : null;
  return { bg, bgThemed, logo, emblem, serif, parts };
}

async function renderCard(result: YearResult, L: ShareLayout): Promise<Blob> {
  const d = buildShareData(result);
  const img = await loadImages(L, d);
  const canvas = document.createElement('canvas');
  canvas.width = L.width;
  canvas.height = L.height;
  drawShareCard(canvas.getContext('2d')!, L, d, img);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'));
}

/** 縦（1080×1350。保存用）の結果カード */
export function renderResultCard(_before: GameState, result: YearResult): Promise<Blob> {
  return renderCard(result, SHARE_LAYOUT);
}

/** 横（1200×675。X 投稿用）の結果カード */
export function renderResultCardLandscape(_before: GameState, result: YearResult): Promise<Blob> {
  return renderCard(result, SHARE_LAYOUT_LANDSCAPE);
}

// ---- 先読み（結果画面が出るまでの時間を減らす） ----
/** 明朝体を起動時に読み込む（描画直前に待たない）。よく使う文字を見本にする */
export function preloadShareFont(): void {
  void loadSerif('オフで勝て！シーズン結果GMランク年間の歩み日本一位勝敗年目球団リーグ東西0123456789');
}
const THEMES = ['gold', 'silver', 'dark'] as const;
const partUrl = (n: string): string => `${SHARE_PARTS_DIR}${n}.webp`;
/** 選んだ球団が決まったとき：球団名・リーグ名・下線の部品を先読みする */
export function preloadShareForTeam(teamId: string): void {
  void loadImage(partUrl(`teamname-${teamIndex(teamId) + 1}`));
  for (const t of THEMES) { void loadImage(partUrl(`underline-${t}`)); for (const lg of ['east', 'west']) void loadImage(partUrl(`league-${lg}-${t}`)); }
}
/** 最終年に入ったとき：3テーマの背景（縦横）と、バッジ・ハッシュタグ・結果札の部品を先読みする */
export function preloadShareFinal(): void {
  for (const L of [SHARE_LAYOUT, SHARE_LAYOUT_LANDSCAPE]) for (const t of THEMES) void loadImage(L.themeBackgrounds[t]);
  for (const t of THEMES) for (const n of ['badge', 'hashtag', 'result']) void loadImage(partUrl(`${n}-${t}`));
}
