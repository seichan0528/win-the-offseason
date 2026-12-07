import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';

type Status = 'loading' | 'ok' | 'fail';
const cache = new Map<string, Status>();
const waiters = new Map<string, Set<(s: Status) => void>>();

/** 背景画像を先読みする（アプリの起動時など、画面を開く前に呼ぶ）。結果は記憶され、同じ画像は一度しか読み込まない */
export function preloadImage(src: string): void {
  if (cache.has(src) || typeof Image === 'undefined') return;
  cache.set(src, 'loading');
  const img = new Image();
  const done = (s: Status) => { cache.set(src, s); waiters.get(src)?.forEach((f) => f(s)); };
  img.onload = () => done('ok');
  img.onerror = () => done('fail');
  img.src = src;
}

/**
 * 背景画像つきの画面の共通部品。
 * 画像が読み込めたら、画像を全面に（cover）表示し、children（シーン用の UI）をその上に重ねる。
 * 読み込み中は、背景色だけの暗い画面（中身は出さない。出すと、読み込み後の再描画で演出などが二重に出てしまう）。
 * 読み込みに失敗したときだけ fallback（従来の見た目）を表示する。
 * 画像の大きさ（imgW × imgH）を基準にした長さの単位 var(--u) を提供する（1画像ピクセル＝1u）。
 */
export function SceneBackground({ src, imgW, imgH, children, fallback }: { src: string; imgW: number; imgH: number; children: ReactNode; fallback: ReactNode }) {
  preloadImage(src);
  const [status, setStatus] = useState<Status>(cache.get(src) ?? 'loading');
  useEffect(() => {
    setStatus(cache.get(src) ?? 'loading');
    let set = waiters.get(src);
    if (!set) { set = new Set(); waiters.set(src, set); }
    set.add(setStatus);
    return () => { set.delete(setStatus); };
  }, [src]);
  if (status === 'fail') return <>{fallback}</>;
  // 画像は、タイトル画面と同じ考え方のカラム（スマホは幅いっぱい、PC は高さに合わせて広がる）に収め、両脇は同じ画像をぼかして埋める
  const colW = 'min(100vw, max(480px, calc(100vh * 851 / 1580)))';
  const style = { '--u': `max(calc(${colW} / ${imgW}), calc(100vh / ${imgH}))`, '--img-w': imgW, '--img-h': imgH } as CSSProperties;
  if (status === 'loading') return <div className="scene-root" style={style} />;
  return (
    <div className="scene-root" style={style}>
      <div className="scene-blur" style={{ backgroundImage: `url(${src})` }} aria-hidden="true" />
      <div className="scene-colwrap">
        <div className="scene-img" style={{ backgroundImage: `url(${src})`, width: `calc(${imgW} * var(--u))`, height: `calc(${imgH} * var(--u))` }}>
          <div className="scene-shade" />
          {children}
        </div>
      </div>
    </div>
  );
}
