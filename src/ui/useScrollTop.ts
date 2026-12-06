import { useEffect } from 'react';

/** 画面（または表示状態）が切り替わったら先頭へ戻す */
export function useScrollTop(...deps: unknown[]): void {
  useEffect(() => {
    window.scrollTo(0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
