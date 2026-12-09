import { useEffect, useRef, useState } from 'react';
import { SoundToggle } from './SoundToggle';

/**
 * タイトル画面は、用意した画像（public/title/title.webp（元画像 design/title/title.png））だけを表示する。
 * 画像内に文字・ロゴ・「はじめる」ボタンが描かれているので、その位置に透明なタップ領域を重ねる。
 * 読み込み中は真っ暗な背景だけ。失敗したときだけ、最小限の「はじめる」ボタンを出す。
 */
const TITLE_IMAGE = './title/title.webp';
const IMG_W = 851;
const IMG_H = 1847;
/** 画像内の領域（851×1847 基準のピクセル）。画像の表示サイズに合わせて比率で追従する */
const START_AREA = { top: 1440, bottom: 1562, left: 70, right: 780 };
/** サウンドスイッチを置く高さ（画像の上部の小見出しの下） */
const SOUND_TOP = 250;
/** 確認用プレビューを開く隠しタップの位置（ゲーム名のロゴ）。Claude.ai 版（VITE_PREVIEW）だけ有効 */
const LOGO_AREA = { top: 1285, bottom: 1415, left: 110, right: 760 };
const pct = (a: { top: number; bottom: number; left: number; right: number }) => ({
  top: `${(a.top / IMG_H) * 100}%`,
  height: `${((a.bottom - a.top) / IMG_H) * 100}%`,
  left: `${(a.left / IMG_W) * 100}%`,
  width: `${((a.right - a.left) / IMG_W) * 100}%`,
});

/** アプリの起動と同時に読み込みを始める（画面が出る前から先読み） */
type Status = 'loading' | 'ok' | 'fail';
let loaded: Status = 'loading';
const waiters = new Set<(s: Status) => void>();
if (typeof Image !== 'undefined') {
  const img = new Image();
  img.onload = () => { loaded = 'ok'; waiters.forEach((f) => f('ok')); };
  img.onerror = () => { loaded = 'fail'; waiters.forEach((f) => f('fail')); };
  img.src = TITLE_IMAGE;
}

export function TitleScreen({ onStart, onSecret }: { onStart: () => void; onSecret?: () => void }) {
  const [status, setStatus] = useState<Status>(loaded);
  useEffect(() => {
    setStatus(loaded);
    waiters.add(setStatus);
    return () => { waiters.delete(setStatus); };
  }, []);
  // 隠し操作：ロゴの位置を3秒以内に5回連続タップすると、確認用プレビューを開く（onSecret があるときだけ）
  const taps = useRef<number[]>([]);
  const tapLogo = () => {
    const now = Date.now();
    taps.current = [...taps.current.filter((t) => now - t < 3000), now];
    if (taps.current.length >= 5) { taps.current = []; onSecret?.(); }
  };

  if (status === 'loading') return <div className="title-photo-root"><div className="title-loading" aria-live="polite">読み込み中…</div></div>;
  if (status === 'fail') {
    return (
      <div className="title-photo-root title-fail">
        <h1 onClick={onSecret ? tapLogo : undefined}>オフで勝て！</h1>
        <button type="button" className="btn primary" onClick={onStart}>はじめる</button>
      </div>
    );
  }
  return (
    <div className="title-photo-root">
      <div className="title-blur" style={{ backgroundImage: `url(${TITLE_IMAGE})` }} aria-hidden="true" />
      <div className="title-col">
        <div className="title-photo" style={{ backgroundImage: `url(${TITLE_IMAGE})` }}>
          {onSecret && <div className="title-hit" style={pct(LOGO_AREA)} onClick={tapLogo} aria-hidden="true" />}
          {/* サウンドの ON/OFF：画像の上部の「球団フロント経営シミュレーション」の文字のすぐ下（画像に追従） */}
          <div className="title-sound" style={{ top: `${(SOUND_TOP / IMG_H) * 100}%` }}><SoundToggle /></div>
          <button type="button" className="title-hit title-start" style={pct(START_AREA)} aria-label="はじめる" onClick={onStart} />
        </div>
      </div>
    </div>
  );
}
