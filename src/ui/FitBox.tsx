import type { ReactNode } from 'react';
import { useFitZoom } from './useFitZoom';

/** 中身が決まっている画面の内容を、画面の高さに収まるよう縮める箱（下限を下回るときだけスクロール）。bottom＝下の固定ボタンなどに空ける高さ(px) */
export function FitBox({ children, bottom = 96, dep }: { children: ReactNode; bottom?: number; dep?: unknown }) {
  const ref = useFitZoom<HTMLDivElement>(bottom, 0.62, dep);
  return <div ref={ref} className="fit-box">{children}</div>;
}
