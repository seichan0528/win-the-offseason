import { MATERIAL_OF, PALETTES, STARS_OF, laurelLeaves, starPoints, teethPoints } from './emblemStyle';
import type { GmGrade } from './gmRank';

const FONT = '"Hiragino Kaku Gothic ProN", "Hiragino Sans", "Noto Sans JP", "Yu Gothic", sans-serif';

/** GmEmblem と同じデザインを Canvas に描く（中心 cx,cy・メダルの外径 r を基準に拡大縮小） */
export function drawGmEmblem(c: CanvasRenderingContext2D, cx: number, cy: number, r: number, grade: GmGrade): void {
  const mat = MATERIAL_OF[grade];
  const pal = PALETTES[mat];
  const k = r / 78; // SVG（外径78）に対する倍率
  const X = (x: number) => cx + (x - 110) * k;
  const Y = (y: number) => cy + (y - 100) * k;
  const grad = (stops: readonly string[], x0: number, y0: number, x1: number, y1: number) => {
    const g = c.createLinearGradient(X(x0), Y(y0), X(x1), Y(y1));
    stops.forEach((col, i) => g.addColorStop(i / (stops.length - 1), col));
    return g;
  };
  c.save();
  // 光のにじみ（金・銀）
  if (pal.glow) {
    const g = c.createRadialGradient(cx, cy, 0, cx, cy, r * 1.45);
    g.addColorStop(0, pal.glow); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.beginPath(); c.arc(cx, cy, r * 1.45, 0, Math.PI * 2); c.fill();
  }
  // リボン
  const ribbon = (sgn: 1 | -1) => {
    c.beginPath();
    c.moveTo(X(110 + sgn * 44), Y(170)); c.lineTo(X(110 + sgn * 62), Y(240)); c.lineTo(X(110 + sgn * 38), Y(228));
    c.lineTo(X(110 + sgn * 22), Y(246)); c.lineTo(X(110 + sgn * 8), Y(180)); c.closePath();
    c.fillStyle = pal.ribbon; c.fill(); c.lineWidth = 1.5 * k; c.strokeStyle = pal.edge; c.stroke();
  };
  ribbon(-1); ribbon(1);
  // 月桂樹
  for (const l of laurelLeaves(110, 104, 84, 8)) {
    c.save(); c.translate(X(l.x), Y(l.y)); c.rotate(l.rot);
    c.beginPath(); c.ellipse(0, 0, 11 * k, 4.6 * k, 0, 0, Math.PI * 2);
    c.fillStyle = pal.laurel; c.fill(); c.lineWidth = 0.8 * k; c.strokeStyle = pal.edge; c.stroke();
    c.restore();
  }
  // 外縁（ギザギザ）
  const teeth = teethPoints(110, 100, 78, 30, 0.06);
  c.beginPath(); teeth.forEach(([x, y], i) => (i === 0 ? c.moveTo(X(x), Y(y)) : c.lineTo(X(x), Y(y)))); c.closePath();
  c.fillStyle = grad(pal.metal, 110 - 60, 100 - 78, 110 + 60, 100 + 78); c.fill();
  c.lineWidth = 2 * k; c.strokeStyle = pal.edge; c.stroke();
  const disc = (rad: number, fill: string | CanvasGradient, stroke: string, lw: number) => {
    c.beginPath(); c.arc(cx, cy, rad * k, 0, Math.PI * 2); c.fillStyle = fill; c.fill(); c.lineWidth = lw * k; c.strokeStyle = stroke; c.stroke();
  };
  disc(68, grad([...pal.metal].reverse(), 110 + 50, 100 - 68, 110 - 50, 100 + 68), pal.edge, 1.5);
  const inner = c.createRadialGradient(cx, cy - 20 * k, 0, cx, cy, 62 * k);
  inner.addColorStop(0, pal.inner[0]); inner.addColorStop(1, pal.inner[1]);
  disc(62, inner, pal.metal[1], 2);
  c.beginPath(); c.arc(cx, cy, 56 * k, 0, Math.PI * 2); c.lineWidth = 1 * k; c.strokeStyle = 'rgba(255,255,255,.18)'; c.stroke();
  // 星
  const stars = STARS_OF[grade];
  for (let i = 0; i < stars; i++) {
    const sx = 110 + (i - (stars - 1) / 2) * 20;
    c.beginPath(); starPoints(sx, 60, 8).forEach(([x, y], j) => (j === 0 ? c.moveTo(X(x), Y(y)) : c.lineTo(X(x), Y(y)))); c.closePath();
    c.fillStyle = grad(pal.metal, sx - 8, 52, sx + 8, 68); c.fill(); c.lineWidth = 0.8 * k; c.strokeStyle = pal.edge; c.stroke();
  }
  c.textAlign = 'center';
  c.font = `700 ${11 * k}px ${FONT}`; c.fillStyle = pal.metal[1];
  (c as unknown as { letterSpacing: string }).letterSpacing = `${3 * k}px`;
  c.fillText('GM RANK', cx, Y(stars > 0 ? 78 : 70));
  (c as unknown as { letterSpacing: string }).letterSpacing = '0px';
  // ランク文字（立体）
  const fs = (grade.length >= 3 ? 50 : grade.length === 2 ? 62 : 78) * k;
  c.font = `900 ${fs}px ${FONT}`;
  c.fillStyle = 'rgba(0,0,0,.65)'; c.fillText(grade, cx + 2.5 * k, Y(136));
  c.lineJoin = 'round'; c.lineWidth = 4.4 * k; c.strokeStyle = pal.edge; c.strokeText(grade, cx, Y(133));
  const tg = c.createLinearGradient(0, Y(133) - fs * 0.75, 0, Y(133));
  tg.addColorStop(0, pal.text[0]); tg.addColorStop(0.5, pal.text[1]); tg.addColorStop(1, pal.text[2]);
  c.fillStyle = tg; c.fillText(grade, cx, Y(133));
  // 光沢
  const sheen = c.createLinearGradient(X(52), Y(44), X(140), Y(120));
  sheen.addColorStop(0, 'rgba(255,255,255,.75)'); sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
  c.beginPath(); c.moveTo(X(52), Y(80)); c.arc(cx, cy, 62 * k, Math.PI * 1.1, Math.PI * 1.62); c.arc(cx + 40 * k, cy + 30 * k, 92 * k, Math.PI * 1.55, Math.PI * 1.15, true); c.closePath();
  c.fillStyle = sheen; c.fill();
  if (mat === 'gold') {
    c.fillStyle = 'rgba(255,251,224,.9)';
    for (const [sx, sy, sr] of [[172, 38, 7], [40, 120, 5]] as const) {
      c.beginPath(); starPoints(sx, sy, sr).forEach(([x, y], j) => (j === 0 ? c.moveTo(X(x), Y(y)) : c.lineTo(X(x), Y(y)))); c.closePath(); c.fill();
    }
  }
  c.restore();
}
