import { useLayoutEffect, useRef } from 'react';

/**
 * 内容の高さが画面の高さ（dvh）に収まるよう、要素全体を縮める（CSS zoom。1より大きくはしない）。
 * 縮めても minZoom までで、それでも収まらないときだけスクロールになる。画面サイズ・向きが変わったときも計算し直す。
 * 要素の上端の位置は自動で測る。bottomReserve は、その要素の下に必要な高さ（固定ボタンなど、px）。
 * 使い方：const ref = useFitZoom<HTMLDivElement>(bottomReserve); <div ref={ref}>…</div>、または <FitBox>
 */
export function useFitZoom<T extends HTMLElement>(bottomReserve: number, minZoom = 0.62, dep?: unknown) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const el = ref.current;
      if (!el) return;
      const style = el.style as unknown as { zoom: string };
      style.zoom = '1';
      const natural = el.offsetHeight;
      const top = el.getBoundingClientRect().top + window.scrollY;
      const vh = window.visualViewport?.height ?? window.innerHeight;
      const avail = vh - top - bottomReserve;
      const z = natural > 0 ? Math.max(minZoom, Math.min(1, avail / natural)) : 1;
      style.zoom = String(Math.round(z * 1000) / 1000);
    };
    fit();
    window.addEventListener('resize', fit);
    window.visualViewport?.addEventListener('resize', fit);
    return () => { window.removeEventListener('resize', fit); window.visualViewport?.removeEventListener('resize', fit); };
  }, [bottomReserve, minZoom, dep]);
  return ref;
}
