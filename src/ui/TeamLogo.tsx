import { useEffect, useState } from 'react';
import { TEAM_DEFS } from '../data/names';

/**
 * 球団ロゴ（public/logos/team-N.webp の画像。元画像は design/logos-original/team-N.png に置き npm run images で変換）と、チームカラーの定数表（画面のアクセント色用）。
 * 球団ID は team-1..team-12（TEAM_DEFS の並び順）。
 * 画像の読み込み中・失敗時だけ、球団カラーの円に愛称の頭文字1文字を出す。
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

const imageCache = new Map<string, Promise<HTMLImageElement | null>>();
/** 画像を読み込む（失敗したら null）。同じ画像は1回だけ読み込み、結果を使い回す（先読みにも使う） */
export function loadImage(src: string): Promise<HTMLImageElement | null> {
  let p = imageCache.get(src);
  if (!p) {
    p = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
    imageCache.set(src, p);
  }
  return p;
}

/** 球団ロゴ画像の場所（公開フォルダ public/logos。相対パス） */
export const logoUrl = (teamId: string): string => `./logos/${teamId}.webp`;

/** シェア画像用：ロゴ画像を読み込む（失敗したら null＝呼び出し側で円＋頭文字に代える） */
export function loadTeamLogo(teamId: string): Promise<HTMLImageElement | null> {
  return loadImage(logoUrl(teamId));
}

type LogoStatus = 'loading' | 'ok' | 'fail';
const logoStatus = new Map<string, LogoStatus>();
const logoWaiters = new Map<string, Set<(s: LogoStatus) => void>>();
const setLogoStatus = (id: string, st: LogoStatus) => { logoStatus.set(id, st); logoWaiters.get(id)?.forEach((f) => f(st)); };

/** アプリの起動時に、12球団のロゴをすべて先読みする（読み込み中に代替表示が出ないように） */
export function preloadTeamLogos(): void {
  if (typeof Image === 'undefined') return;
  for (let n = 1; n <= TEAM_DEFS.length; n++) {
    const id = `team-${n}`;
    if (logoStatus.has(id)) continue;
    logoStatus.set(id, 'loading');
    const img = new Image();
    img.src = logoUrl(id);
    img.decode().then(() => setLogoStatus(id, 'ok'), () => setLogoStatus(id, img.complete && img.naturalWidth > 0 ? 'ok' : 'fail'));
  }
}
preloadTeamLogos();

/** 球団ロゴ。size は px（正方形）。読み込み完了前は同じ大きさの透明な場所だけ確保し、読み込みに失敗したときだけ円＋頭文字を出す */
export function TeamLogo({ teamId, size = 48, title }: { teamId: string; size?: number; title?: string }) {
  const [status, setStatus] = useState<LogoStatus>(() => logoStatus.get(teamId) ?? 'loading');
  useEffect(() => {
    setStatus(logoStatus.get(teamId) ?? 'loading');
    const set = logoWaiters.get(teamId) ?? new Set();
    logoWaiters.set(teamId, set);
    set.add(setStatus);
    return () => { set.delete(setStatus); };
  }, [teamId]);
  const s = teamStyle(teamId);
  const label = title ?? `${TEAM_DEFS[teamIndex(teamId)]?.nickname ?? ''}のロゴ`;
  if (status === 'fail') {
    return (
      <span className="team-logo team-logo-fallback" role="img" aria-label={label} style={{ width: size, height: size, fontSize: size * 0.5, background: s.main, color: s.sub, borderColor: s.sub }}>
        {teamInitial(teamId)}
      </span>
    );
  }
  // 'loading' のあいだは img を出さず、同じ大きさの透明な場所だけ（読み込みが終わったら img を出す）
  if (status === 'loading') return <span className="team-logo" aria-hidden="true" style={{ display: 'inline-block', width: size, height: size }} />;
  return <img className="team-logo" src={logoUrl(teamId)} width={size} height={size} alt={label} />;
}

/** 画面のアクセント用の球団色（暗い色は明るい補助色に替えて、暗い背景でも見えるようにする） */
export function teamAccent(teamId: string): string {
  const s = teamStyle(teamId);
  const n = parseInt(s.main.slice(1), 16);
  const lum = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  return lum < 0.3 ? s.sub : s.main;
}
