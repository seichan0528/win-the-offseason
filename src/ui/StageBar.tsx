import type { OffseasonPhase } from '../sim/types';

/** 1年の流れ。画面最上部のステータスバーに出す（短いラベル） */
const STAGES = ['ペナント', 'まとめ', '評価', 'ドラフト', '戦力外', 'FA', '契約'] as const;

/** オフの段階（GameState.phase）→ バーの位置。summary は開始時の「前年のまとめ」 */
export const PHASE_STAGE: Record<OffseasonPhase, number> = { summary: 1, draft: 3, release: 4, fa: 5, contracts: 6, ready: 0 };

/** current: 現在の段階（0〜6）。済んだ段階は控えめ、現在は強調、先は薄く。開始時は skipped（ペナント・評価）を薄いままにする */
export function StageBar({ label, current, initial = false }: { label: string; current: number; initial?: boolean }) {
  return (
    <nav className="stage-bar" aria-label="1年の流れ">
      <span className="stage-year">{label}</span>
      {STAGES.map((s, i) => {
        const skipped = initial && (i === 0 || i === 2);
        const cls = i === current ? 'now' : skipped ? 'todo' : i < current ? 'done' : 'todo';
        return (
          <span key={s} className={`stage-item ${cls}`} aria-current={i === current ? 'step' : undefined}>{s}</span>
        );
      })}
    </nav>
  );
}
