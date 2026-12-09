import type { OffseasonPhase } from '../sim/types';

/** 1年の流れ。画面最上部の進行バー（ステッパー）に出す（短いラベル） */
const STAGES = ['ペナント', 'まとめ', '評価', 'ドラフト', '戦力外', 'FA', '契約'] as const;

/** オフの段階（GameState.phase）→ バーの位置。summary は開始時の「前年のまとめ」 */
export const PHASE_STAGE: Record<OffseasonPhase, number> = { summary: 1, draft: 3, release: 4, fa: 5, contracts: 6, ready: 0 };

/** current: 現在の段階（0〜6）。済んだ段階は塗りつぶし＋チェック、現在は大きく金色、先は線だけ。開始時は skipped（ペナント・評価）を薄いままにする。押せるものではない（表示のみ） */
export function StageBar({ label, current, initial = false }: { label: string; current: number; initial?: boolean }) {
  return (
    <nav className="stage-bar" aria-label="1年の流れ">
      <span className="stage-year">{label}</span>
      <ol className="stage-steps">
        {STAGES.map((s, i) => {
          const skipped = initial && (i === 0 || i === 2);
          const cls = i === current ? 'now' : skipped ? 'todo' : i < current ? 'done' : 'todo';
          // 前の丸との間の線は、この段階まで進んでいれば色付き
          const lineOn = i <= current && !skipped;
          return (
            <li key={s} className={`stage-item ${cls}${lineOn ? ' line-on' : ''}`} aria-current={i === current ? 'step' : undefined}>
              <span className="stage-dot" aria-hidden="true">{cls === 'done' ? '✓' : ''}</span>
              <span className="stage-name">{s}</span>
              <span className="sr-only">{cls === 'done' ? '（済）' : cls === 'now' ? '（今ここ）' : ''}</span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
