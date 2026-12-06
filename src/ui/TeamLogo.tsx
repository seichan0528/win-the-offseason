import { createElement, useEffect, useState, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TEAM_DEFS } from '../data/names';

/**
 * 球団ロゴ（SVG をコード内に描く。外部画像なし）と、チームカラーの定数表。
 * 実在球団のロゴ・配色に似せない独自デザイン（愛称の動物・モチーフを簡略化したシルエット）。
 * 球団ID は team-1..team-12（TEAM_DEFS の並び順）。
 */
export interface TeamStyle { main: string; sub: string; ink: string }

export const TEAM_STYLES: readonly TeamStyle[] = [
  { main: '#f28c28', sub: '#fff1d6', ink: '#3a1c04' }, // 1 ビガーズ（オレンジ）
  { main: '#ffd21f', sub: '#fff3b0', ink: '#6b4a00' }, // 2 チーターズ（黄色）
  { main: '#1e5bff', sub: '#cfe0ff', ink: '#07163f' }, // 3 ワイバーンズ（青）
  { main: '#e53935', sub: '#ffe0dc', ink: '#3d0907' }, // 4 サーモンズ（赤）
  { main: '#a6d82f', sub: '#f4ffd0', ink: '#243a05' }, // 5 バードズ（黄緑）
  { main: '#4cc3ff', sub: '#e6f7ff', ink: '#05314d' }, // 6 シースターズ（空色）
  { main: '#e6d98c', sub: '#ffffff', ink: '#4f4a2c' }, // 7 ファルコンズ（やや淡い黄色）
  { main: '#2f3fa8', sub: '#e0e4ff', ink: '#0b1038' }, // 8 ジャガーズ（藍色）
  { main: '#15171c', sub: '#f2f2f2', ink: '#000000' }, // 9 セイラーズ（黒）
  { main: '#8c1f35', sub: '#f6dfe3', ink: '#2b050d' }, // 10 トンビーズ（えんじ色）
  { main: '#14275e', sub: '#d6e0ff', ink: '#050b24' }, // 11 バイソンズ（紺色）
  { main: '#35e0d2', sub: '#e0fffb', ink: '#06423d' }, // 12 フォックス（水色）
];

export function teamIndex(teamId: string): number {
  const n = Number(teamId.replace('team-', ''));
  return Number.isFinite(n) && n >= 1 && n <= TEAM_STYLES.length ? n - 1 : 0;
}
export const teamStyle = (teamId: string): TeamStyle => TEAM_STYLES[teamIndex(teamId)] as TeamStyle;
export const teamInitial = (teamId: string): string => (TEAM_DEFS[teamIndex(teamId)]?.nickname ?? '？').charAt(0);

/** 各球団のモチーフ（100×100 の座標。sub/ink/main を使う） */
function motif(i: number, s: TeamStyle): ReactNode {
  const { main, sub, ink } = s;
  switch (i) {
    case 0: // ビガーズ：太い B と王冠
      return (<><path d="M30 28 L38 16 L50 26 L62 16 L70 28 Z" fill={sub} /><text x="50" y="76" textAnchor="middle" fontSize="54" fontWeight="900" fill={sub} fontFamily="sans-serif">B</text></>);
    case 1: // チーターズ：ネコ科の顔と斑点
      return (<><path d="M24 44 L30 20 L44 34 Z M76 44 L70 20 L56 34 Z" fill={sub} /><ellipse cx="50" cy="56" rx="26" ry="24" fill={sub} /><circle cx="40" cy="52" r="4" fill={ink} /><circle cx="60" cy="52" r="4" fill={ink} /><path d="M45 64 L55 64 L50 70 Z" fill={ink} /><circle cx="34" cy="68" r="2.5" fill={main} /><circle cx="66" cy="68" r="2.5" fill={main} /><circle cx="50" cy="40" r="2.5" fill={main} /></>);
    case 2: // ワイバーンズ：コウモリ型の翼
      return (<><path d="M50 30 L50 74" stroke={sub} strokeWidth="6" strokeLinecap="round" /><path d="M50 40 Q30 22 12 36 Q22 40 24 52 Q32 44 38 54 Q42 46 50 52 Z M50 40 Q70 22 88 36 Q78 40 76 52 Q68 44 62 54 Q58 46 50 52 Z" fill={sub} /><circle cx="50" cy="28" r="6" fill={sub} /></>);
    case 3: // サーモンズ：魚
      return (<><ellipse cx="46" cy="52" rx="28" ry="15" fill={sub} /><path d="M70 52 L88 36 L88 68 Z" fill={sub} /><circle cx="33" cy="48" r="3.2" fill={main} /><path d="M46 38 L56 28 L58 40 Z" fill={sub} /><path d="M44 52 q6 5 12 0" stroke={main} strokeWidth="2" fill="none" /></>);
    case 4: // バードズ：小鳥
      return (<><ellipse cx="48" cy="56" rx="24" ry="19" fill={sub} /><circle cx="64" cy="42" r="12" fill={sub} /><path d="M74 42 L88 46 L74 50 Z" fill={ink} /><circle cx="67" cy="40" r="2.5" fill={ink} /><path d="M26 56 Q14 52 8 64 Q20 62 30 66 Z" fill={sub} /><path d="M40 52 Q50 40 62 56 Q50 64 40 52 Z" fill={main} opacity="0.6" /></>);
    case 5: // シースターズ：ヒトデ（5つ星）
      return (<path d="M50 14 L60 40 L88 40 L66 57 L74 84 L50 68 L26 84 L34 57 L12 40 L40 40 Z" fill={sub} stroke={ink} strokeWidth="2" strokeLinejoin="round" />);
    case 6: // ファルコンズ：隼の頭
      return (<><path d="M22 70 Q20 30 52 24 Q74 22 82 44 L62 46 Q58 56 40 58 Z" fill={sub} /><path d="M82 44 L94 54 L74 56 Z" fill={ink} /><circle cx="60" cy="38" r="4" fill={ink} /><path d="M30 60 Q36 74 54 70" stroke={main} strokeWidth="4" fill="none" /></>);
    case 7: // ジャガーズ：斑点の猫顔
      return (<><circle cx="30" cy="30" r="10" fill={sub} /><circle cx="70" cy="30" r="10" fill={sub} /><ellipse cx="50" cy="56" rx="28" ry="26" fill={sub} /><circle cx="39" cy="52" r="4" fill={ink} /><circle cx="61" cy="52" r="4" fill={ink} /><path d="M44 64 L56 64 L50 72 Z" fill={ink} /><g fill={main}><circle cx="30" cy="62" r="3" /><circle cx="70" cy="62" r="3" /><circle cx="50" cy="38" r="3" /><circle cx="38" cy="72" r="2.5" /><circle cx="62" cy="72" r="2.5" /></g></>);
    case 8: // セイラーズ：ヨット
      return (<><path d="M48 16 L48 62 L20 62 Z" fill={sub} /><path d="M54 24 L54 62 L80 62 Z" fill="#ffffff" /><path d="M14 68 L86 68 L74 82 L26 82 Z" fill={sub} /><path d="M10 88 Q22 82 34 88 T58 88 T82 88 T94 88" stroke={sub} strokeWidth="3" fill="none" /></>);
    case 9: // トンビーズ：翼を広げた鳶
      return (<><path d="M50 30 Q30 30 8 52 Q26 48 36 56 Q42 44 50 56 Q58 44 64 56 Q74 48 92 52 Q70 30 50 30 Z" fill={sub} /><path d="M50 56 L44 80 L50 74 L56 80 Z" fill={sub} /><circle cx="50" cy="36" r="6" fill={sub} /><path d="M52 36 L60 38 L52 40 Z" fill={ink} /></>);
    case 10: // バイソンズ：角とこぶのある頭
      return (<><path d="M14 40 Q10 20 30 22 Q24 32 30 38 Z M86 40 Q90 20 70 22 Q76 32 70 38 Z" fill={sub} /><path d="M28 36 Q50 12 72 36 L74 62 Q50 84 26 62 Z" fill={ink} stroke={sub} strokeWidth="3" /><circle cx="40" cy="52" r="3.5" fill={sub} /><circle cx="60" cy="52" r="3.5" fill={sub} /><ellipse cx="50" cy="68" rx="10" ry="6" fill={sub} /></>);
    default: // フォックス：キツネの顔（とがった耳・白い頬・細い目）
      return (<>
        <path d="M20 50 L26 12 L47 33 Z M80 50 L74 12 L53 33 Z" fill={sub} />
        <path d="M28 40 L30 23 L41 33 Z M72 40 L70 23 L59 33 Z" fill={main} />
        <path d="M18 48 Q50 26 82 48 Q92 56 84 62 Q70 82 50 90 Q30 82 16 62 Q8 56 18 48 Z" fill={sub} />
        <path d="M44 36 L50 50 L56 36 Q50 32 44 36 Z" fill={main} />
        <path d="M24 56 Q38 60 48 82 Q34 78 24 56 Z M76 56 Q62 60 52 82 Q66 78 76 56 Z" fill={main} opacity="0.55" />
        <path d="M31 53 L45 58 L33 61 Z M69 53 L55 58 L67 61 Z" fill={ink} />
        <circle cx="50" cy="84" r="4.6" fill={ink} />
      </>);
  }
}

/** 画像を読み込む（失敗したら null） */
export function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** 自作ロゴの置き場所（公開フォルダ public/logos/team-N.png または .svg。相対パス） */
export const customLogoUrls = (teamId: string): string[] => [`./logos/${teamId}.png`, `./logos/${teamId}.svg`];

const customCache = new Map<string, string | null>();
const customPending = new Map<string, Promise<string | null>>();
/** 自作ロゴがあればその URL、無ければ null（結果は記憶する） */
export function findCustomLogo(teamId: string): Promise<string | null> {
  if (customCache.has(teamId)) return Promise.resolve(customCache.get(teamId) ?? null);
  let p = customPending.get(teamId);
  if (!p) {
    p = (async () => {
      for (const u of customLogoUrls(teamId)) if (await loadImage(u)) return u;
      return null;
    })().then((u) => { customCache.set(teamId, u); return u; });
    customPending.set(teamId, p);
  }
  return p;
}

function useCustomLogo(teamId: string): string | null {
  const [url, setUrl] = useState<string | null>(customCache.get(teamId) ?? null);
  useEffect(() => {
    let on = true;
    findCustomLogo(teamId).then((u) => { if (on) setUrl(u); });
    return () => { on = false; };
  }, [teamId]);
  return url;
}

/** シェア画像用：自作ロゴ→無ければ内蔵 SVG ロゴを画像として返す（どちらも失敗なら null） */
export async function loadTeamLogo(teamId: string): Promise<HTMLImageElement | null> {
  const custom = await findCustomLogo(teamId);
  if (custom) {
    const img = await loadImage(custom);
    if (img) return img;
  }
  const svg = renderToStaticMarkup(createElement(TeamLogo, { teamId, size: 240 })).replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
}

/** 球団ロゴ。size は px（正方形）。public/logos に自作画像があればそれを使う */
export function TeamLogo({ teamId, size = 48, title }: { teamId: string; size?: number; title?: string }) {
  const custom = useCustomLogo(teamId);
  const i = teamIndex(teamId);
  const s = TEAM_STYLES[i] as TeamStyle;
  const gid = `tl-${i}`;
  if (custom) return <img className="team-logo" src={custom} width={size} height={size} alt={title ?? `${TEAM_DEFS[i]?.nickname ?? ''}のロゴ`} />;
  return (
    <svg className="team-logo" width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={title ?? `${TEAM_DEFS[i]?.nickname ?? ''}のロゴ`}>
      <defs>
        <radialGradient id={gid} cx="0.35" cy="0.3" r="0.9"><stop offset="0" stopColor={s.main} /><stop offset="1" stopColor={s.ink} /></radialGradient>
      </defs>
      <circle cx="50" cy="50" r="48" fill="none" stroke="rgba(255,255,255,.9)" strokeWidth="2" />
      <circle cx="50" cy="50" r="45" fill={`url(#${gid})`} stroke={s.sub} strokeWidth="5" />
      <circle cx="50" cy="50" r="40" fill="none" stroke="rgba(255,255,255,.35)" strokeWidth="1.5" />
      <g>{motif(i, s)}</g>
    </svg>
  );
}

/** 画面のアクセント用の球団色（暗い色は明るい補助色に替えて、暗い背景でも見えるようにする） */
export function teamAccent(teamId: string): string {
  const s = teamStyle(teamId);
  const n = parseInt(s.main.slice(1), 16);
  const lum = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  return lum < 0.3 ? s.sub : s.main;
}
