import { useEffect } from 'react';

/** 確認のモーダル。背景タップ・Esc・「やめる」で閉じる（取り返しのつかない操作・まとめて進める操作の前に出す）。並びは左＝やめる／右＝はい（主操作は右。以前は「はい」を左にしていたが、右に戻した） */
export function ConfirmDialog({ message, sub, yes = 'はい', no = 'やめる', onYes, onNo }: { message: string; sub?: string; yes?: string; no?: string; onYes: () => void; onNo: () => void }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onNo(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onNo]);
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="確認" onClick={onNo}>
      <div className="card confirm-card" onClick={(e) => e.stopPropagation()}>
        <div className="confirm-msg">{message.split('\n').map((l, i) => <div key={i}>{l}</div>)}</div>
        {sub && <div className="muted small">{sub}</div>}
        <div className="row">
          <button type="button" className="btn grow" onClick={onNo}>{no}</button>
          <button type="button" className="btn primary grow" onClick={onYes}>{yes}</button>
        </div>
      </div>
    </div>
  );
}
