import { useLayoutEffect, useRef } from 'react';

/**
 * 内容の高さが「画面の高さ − reserve」に収まるよう、要素全体を縮める（CSS zoom。1より大きくはしない）。
 * 縮めても minZoom までで、それでも収まらないときだけスクロールになる。画面サイズが変わったときも計算し直す。
 * 使い方：const ref = useFitZoom<HTMLDivElement>(reserve); <div ref={ref}>…</div>
 * reserve＝その要素の上下で、他の要素（ステータスバー・固定ボタンなど）が使うぶんの高さ(px)。
 */
export function useFitZoom<T extends HTMLElement>(reserve: number, minZoom = 0.62, dep?: unknown) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const el = ref.current;
      if (!el) return;
      (el.style as unknown as { zoom: string }).zoom = '1';
      const natural = el.offsetHeight;
      const avail = (window.visualViewport?.height ?? window.innerHeight) - reserve;
      const z = natural > 0 ? Math.max(minZoom, Math.min(1, avail / natural)) : 1;
      (el.style as unknown as { zoom: string }).zoom = String(Math.round(z * 1000) / 1000);
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [reserve, minZoom, dep]);
  return ref;
}
