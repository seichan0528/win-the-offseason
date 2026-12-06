import { useEffect, useRef, useState } from 'react';
import { OWNER } from '../data/balance';

/**
 * タイトル画面。背景は .title-bg の CSS レイヤー（夜空・照明の光のにじみ・霧・芝・ノイズ）だけで作る（外部画像なし）。
 * 写真に差し替えるときは、CSS 変数 --title-photo（例：url(./photo.jpg)）を .title-screen（または :root）に指定する。
 */
function CodeTitle({ onStart, onSecret }: { onStart: () => void; onSecret?: () => void }) {
  // 隠し操作：ロゴを3秒以内に5回連続タップすると、確認用プレビューを開く
  const taps = useRef<number[]>([]);
  const tapLogo = () => {
    const now = Date.now();
    taps.current = [...taps.current.filter((t) => now - t < 3000), now];
    if (taps.current.length >= 5) { taps.current = []; onSecret?.(); }
  };
  return (
    <section className="screen title-screen">
      <div className="title-bg" aria-hidden="true">
        <div className="tb-sky" />
        <div className="tb-light tb-light-l" />
        <div className="tb-light tb-light-r" />
        <div className="tb-flare tb-flare-1" />
        <div className="tb-flare tb-flare-2" />
        <div className="tb-fog" />
        <div className="tb-turf" />
        <div className="tb-noise" />
        <div className="tb-vignette" />
      </div>
      <div className="title-body">
        <div className="title-copy">
          <div className="title-catch">采配しない野球ゲーム。</div>
          <div className="title-catch gold">勝つチームはオフに作られる。</div>
        </div>
        <h1 className="title logo" onClick={tapLogo}>ゼロから<span className="gold">日本一</span></h1>
        <p className="small title-sub">GMとして{OWNER.maxYears}シーズン以内の日本一を目指す球団経営ゲーム（仮称）</p>
        <button type="button" className="btn primary big" onClick={onStart}>はじめる</button>
      </div>
    </section>
  );
}

/** タイトル画像（用意した画像。相対パス）。画像内に文字・ボタンが描かれているので、その上に透明なタップ領域を重ねる */
const TITLE_IMAGE = './title/title.png';
const IMG_W = 851;
const IMG_H = 1847;
/** 画像内の領域（851×1847 基準のピクセル）。画像の表示サイズに合わせて比率で追従する */
const START_AREA = { top: 1420, bottom: 1545, left: 70, right: 780 };
const LOGO_AREA = { top: 900, bottom: 1010, left: 90, right: 770 };
const pct = (a: { top: number; bottom: number; left: number; right: number }) => ({
  top: `${(a.top / IMG_H) * 100}%`,
  height: `${((a.bottom - a.top) / IMG_H) * 100}%`,
  left: `${(a.left / IMG_W) * 100}%`,
  width: `${((a.right - a.left) / IMG_W) * 100}%`,
});

export function TitleScreen({ onStart, onSecret }: { onStart: () => void; onSecret?: () => void }) {
  const [status, setStatus] = useState<'loading' | 'ok' | 'fail'>('loading');
  useEffect(() => {
    const img = new Image();
    img.onload = () => setStatus('ok');
    img.onerror = () => setStatus('fail');
    img.src = TITLE_IMAGE;
  }, []);
  // 隠し操作：ロゴの位置を3秒以内に5回連続タップすると、確認用プレビューを開く
  const taps = useRef<number[]>([]);
  const tapLogo = () => {
    const now = Date.now();
    taps.current = [...taps.current.filter((t) => now - t < 3000), now];
    if (taps.current.length >= 5) { taps.current = []; onSecret?.(); }
  };

  // 読み込み中・失敗時は、コード製のタイトル画面（フォールバック）
  if (status !== 'ok') return <CodeTitle onStart={onStart} onSecret={onSecret} />;
  return (
    <div className="title-photo-root">
      <div className="title-blur" style={{ backgroundImage: `url(${TITLE_IMAGE})` }} aria-hidden="true" />
      <div className="title-col">
      <div className="title-photo" style={{ backgroundImage: `url(${TITLE_IMAGE})` }}>
        <div className="title-hit" style={pct(LOGO_AREA)} onClick={tapLogo} aria-hidden="true" />
        <button type="button" className="title-hit title-start" style={pct(START_AREA)} aria-label="はじめる" onClick={onStart} />
      </div>
      </div>
    </div>
  );
}
