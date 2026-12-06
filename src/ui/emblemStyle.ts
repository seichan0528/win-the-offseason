/** GMランクのエンブレム（メダル／チャンピオンバッジ風）の素材・形状データ。SVG と Canvas で共通に使う */
import type { GmGrade } from './gmRank';

export type Material = 'gold' | 'silver' | 'bronze' | 'iron';

export interface Palette {
  /** 金属の多段グラデーション（明→暗→明→暗） */
  metal: [string, string, string, string, string];
  edge: string;
  inner: [string, string];
  text: [string, string, string];
  ribbon: string;
  glow: string | null;
  laurel: string;
}

export const MATERIAL_OF: Record<GmGrade, Material> = {
  SSS: 'gold', SS: 'gold', S: 'gold', A: 'silver', B: 'silver', C: 'bronze', D: 'bronze', E: 'iron', F: 'iron', G: 'iron',
};

export const PALETTES: Record<Material, Palette> = {
  gold: { metal: ['#fff6c2', '#ffd54a', '#c58a0a', '#ffe27a', '#8a5a00'], edge: '#5c3a00', inner: ['#2a1c08', '#0d0903'], text: ['#fffbe0', '#ffd54a', '#b8800a'], ribbon: '#b3262e', glow: 'rgba(255,226,122,0.85)', laurel: '#e8b92a' },
  silver: { metal: ['#ffffff', '#d9dee6', '#8b95a5', '#f2f5fa', '#5a6473'], edge: '#2f3744', inner: ['#1b2230', '#080b12'], text: ['#ffffff', '#dfe5ee', '#8b95a5'], ribbon: '#2f5fd0', glow: 'rgba(205,224,255,0.45)', laurel: '#cfd6e2' },
  bronze: { metal: ['#ffe0c2', '#d98a4a', '#8f4a1c', '#f0b27a', '#5c2c0c'], edge: '#3a1a06', inner: ['#2a1608', '#0d0703'], text: ['#ffe9d2', '#e0975a', '#8f4a1c'], ribbon: '#2b7a4b', glow: null, laurel: '#c7824a' },
  iron: { metal: ['#e8eaee', '#9aa0aa', '#5b616b', '#c3c7ce', '#2e3239'], edge: '#15171c', inner: ['#1c1f26', '#08090c'], text: ['#f1f2f5', '#aab0ba', '#5b616b'], ribbon: '#555b66', glow: null, laurel: '#8c929c' },
};

export const STARS_OF: Record<GmGrade, number> = { SSS: 3, SS: 2, S: 1, A: 0, B: 0, C: 0, D: 0, E: 0, F: 0, G: 0 };

/** 縁の刻み（ギザギザ）の頂点（半径 r の円周上、内外を交互に） */
export function teethPoints(cx: number, cy: number, r: number, teeth = 28, depth = 0.05): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < teeth * 2; i++) {
    const a = (Math.PI * i) / teeth - Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * (1 - depth);
    pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  return pts;
}

/** 月桂樹の葉（左右対称）。円弧に沿って下から上へ並べ、rot は葉の長軸の向き（ラジアン） */
export function laurelLeaves(cx: number, cy: number, r: number, count = 9): { x: number; y: number; rot: number }[] {
  const out: { x: number; y: number; rot: number }[] = [];
  for (const side of [-1, 1] as const) {
    for (let i = 0; i < count; i++) {
      const th = ((16 + (122 * i) / (count - 1)) * Math.PI) / 180; // 真下から外側へ
      const x = cx + side * Math.sin(th) * r;
      const y = cy + Math.cos(th) * r;
      const tangent = Math.atan2(-Math.sin(th), side * Math.cos(th));
      out.push({ x, y, rot: tangent + side * 0.5 });
    }
  }
  return out;
}

/** 5角の星の頂点 */
export function starPoints(cx: number, cy: number, r: number): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < 10; i++) {
    const a = (Math.PI * i) / 5 - Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * 0.45;
    pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  return pts;
}
