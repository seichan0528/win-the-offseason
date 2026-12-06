import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';

/**
 * 背景画像つきの画面の共通部品。
 * 画像が読み込めたら、画像を全面に（cover）表示し、children（シーン用の UI）をその上に重ねる。
 * 読み込み中・失敗時は fallback（従来の見た目）を表示する。
 * 画像の大きさ（imgW × imgH）を基準にした長さの単位 var(--u) を提供する（1画像ピクセル＝1u）。
 * 子要素は calc(100 * var(--u)) のように書くと、画像上の位置・大きさに追従する。
 */
export function SceneBackground({ src, imgW, imgH, children, fallback }: { src: string; imgW: number; imgH: number; children: ReactNode; fallback: ReactNode }) {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    let on = true;
    const img = new Image();
    img.onload = () => { if (on) setOk(true); };
    img.onerror = () => { if (on) setOk(false); };
    img.src = src;
    return () => { on = false; };
  }, [src]);
  if (!ok) return <>{fallback}</>;
  const style = { '--u': `max(calc(100vw / ${imgW}), calc(100vh / ${imgH}))`, '--img-w': imgW, '--img-h': imgH } as CSSProperties;
  return (
    <div className="scene-root" style={style}>
      <div className="scene-img" style={{ backgroundImage: `url(${src})`, width: `calc(${imgW} * var(--u))`, height: `calc(${imgH} * var(--u))` }}>
        <div className="scene-shade" />
        {children}
      </div>
    </div>
  );
}
