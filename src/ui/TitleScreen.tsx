import { useRef } from 'react';
import { OWNER } from '../data/balance';

/**
 * タイトル画面。背景は .title-bg の CSS レイヤー（夜空・照明の光のにじみ・霧・芝・ノイズ）だけで作る（外部画像なし）。
 * 写真に差し替えるときは、CSS 変数 --title-photo（例：url(./photo.jpg)）を .title-screen（または :root）に指定する。
 */
export function TitleScreen({ onStart, onSecret }: { onStart: () => void; onSecret?: () => void }) {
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
