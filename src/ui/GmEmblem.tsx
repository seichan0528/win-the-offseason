import { MATERIAL_OF, PALETTES, STARS_OF, laurelLeaves, starPoints, teethPoints } from './emblemStyle';
import type { GmGrade } from './gmRank';

const pts = (p: [number, number][]) => p.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

/** GMランクのエンブレム（金属のメダル風。素材はランクで変わる）。外部画像なし・SVG のみ */
export function GmEmblem({ grade, size = 220 }: { grade: GmGrade; size?: number }) {
  const mat = MATERIAL_OF[grade];
  const pal = PALETTES[mat];
  const id = `gm-${grade}`;
  const cx = 110;
  const cy = 100;
  const stars = STARS_OF[grade];
  const leaves = laurelLeaves(cx, cy + 4, 84, 8);
  const fontSize = grade.length >= 3 ? 50 : grade.length === 2 ? 62 : 78;
  return (
    <svg className="gm-emblem" width={size} height={size * 1.1} viewBox="0 0 220 242" role="img" aria-label={`GMランク ${grade}`}>
      <defs>
        <linearGradient id={`${id}-m`} x1="0.15" y1="0" x2="0.85" y2="1">
          {pal.metal.map((c, i) => <stop key={i} offset={i / 4} stopColor={c} />)}
        </linearGradient>
        <linearGradient id={`${id}-mr`} x1="0.85" y1="0" x2="0.15" y2="1">
          {[...pal.metal].reverse().map((c, i) => <stop key={i} offset={i / 4} stopColor={c} />)}
        </linearGradient>
        <radialGradient id={`${id}-in`} cx="0.5" cy="0.35" r="0.8"><stop offset="0" stopColor={pal.inner[0]} /><stop offset="1" stopColor={pal.inner[1]} /></radialGradient>
        <linearGradient id={`${id}-t`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={pal.text[0]} /><stop offset="0.5" stopColor={pal.text[1]} /><stop offset="1" stopColor={pal.text[2]} />
        </linearGradient>
        <radialGradient id={`${id}-g`} cx="0.5" cy="0.5" r="0.5"><stop offset="0" stopColor={pal.glow ?? 'rgba(0,0,0,0)'} /><stop offset="1" stopColor="rgba(0,0,0,0)" /></radialGradient>
        <linearGradient id={`${id}-s`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff" stopOpacity="0.75" /><stop offset="0.5" stopColor="#fff" stopOpacity="0" /></linearGradient>
      </defs>
      {pal.glow && <circle cx={cx} cy={cy} r="108" fill={`url(#${id}-g)`} />}
      {/* リボン */}
      <path d={`M${cx - 44} ${cy + 70} L${cx - 62} ${cy + 140} L${cx - 38} ${cy + 128} L${cx - 22} ${cy + 146} L${cx - 8} ${cy + 80} Z`} fill={pal.ribbon} stroke={pal.edge} strokeWidth="1.5" />
      <path d={`M${cx + 44} ${cy + 70} L${cx + 62} ${cy + 140} L${cx + 38} ${cy + 128} L${cx + 22} ${cy + 146} L${cx + 8} ${cy + 80} Z`} fill={pal.ribbon} stroke={pal.edge} strokeWidth="1.5" />
      <path d={`M${cx - 44} ${cy + 70} L${cx - 8} ${cy + 80} L${cx - 14} ${cy + 108} L${cx - 52} ${cy + 100} Z`} fill="rgba(0,0,0,.25)" />
      {/* 月桂樹 */}
      {leaves.map((l, i) => (
        <ellipse key={i} cx={l.x} cy={l.y} rx="11" ry="4.6" fill={pal.laurel} stroke={pal.edge} strokeWidth="0.8" transform={`rotate(${(l.rot * 180) / Math.PI} ${l.x} ${l.y})`} />
      ))}
      {/* 外縁（ギザギザ）と段差 */}
      <polygon points={pts(teethPoints(cx, cy, 78, 30, 0.06))} fill={`url(#${id}-m)`} stroke={pal.edge} strokeWidth="2" />
      <circle cx={cx} cy={cy} r="68" fill={`url(#${id}-mr)`} stroke={pal.edge} strokeWidth="1.5" />
      <circle cx={cx} cy={cy} r="62" fill={`url(#${id}-in)`} stroke={pal.metal[1]} strokeWidth="2" />
      <circle cx={cx} cy={cy} r="56" fill="none" stroke="rgba(255,255,255,.18)" strokeWidth="1" />
      {/* 星 */}
      {Array.from({ length: stars }, (_, i) => {
        const sx = cx + (i - (stars - 1) / 2) * 20;
        return <polygon key={i} points={pts(starPoints(sx, cy - 40, 8))} fill={`url(#${id}-m)`} stroke={pal.edge} strokeWidth="0.8" />;
      })}
      <text x={cx} y={cy - (stars > 0 ? 22 : 30)} textAnchor="middle" fontSize="11" letterSpacing="3" fill={pal.metal[1]} fontWeight="700" fontFamily="sans-serif">GM RANK</text>
      {/* ランク文字（立体：影＋縁取り＋グラデーション） */}
      <text x={cx + 2.5} y={cy + 33 + 3} textAnchor="middle" fontSize={fontSize} fontWeight="900" fill="rgba(0,0,0,.65)" fontFamily="'Hiragino Kaku Gothic ProN','Noto Sans JP',sans-serif">{grade}</text>
      <text x={cx} y={cy + 33} textAnchor="middle" fontSize={fontSize} fontWeight="900" fill={`url(#${id}-t)`} stroke={pal.edge} strokeWidth="2.2" paintOrder="stroke" fontFamily="'Hiragino Kaku Gothic ProN','Noto Sans JP',sans-serif">{grade}</text>
      {/* ハイライト（光沢） */}
      <path d={`M${cx - 58} ${cy - 20} A62 62 0 0 1 ${cx + 30} ${cy - 56} A74 74 0 0 0 ${cx - 58} ${cy - 20} Z`} fill={`url(#${id}-s)`} />
      {mat === 'gold' && <g fill="#fffbe0"><polygon points={pts(starPoints(cx + 62, cy - 62, 7)).replace(/,/g, ',')} opacity="0.9" /><polygon points={pts(starPoints(cx - 70, cy + 20, 5))} opacity="0.8" /></g>}
    </svg>
  );
}
