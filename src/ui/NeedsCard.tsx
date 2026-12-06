import { useMemo, useState } from 'react';
import { analyzeTeamNeeds, type NeedKey } from '../sim/needs';
import type { GameState, Player } from '../sim/types';

/** 補強ポイント：同一リーグ6球団での順位で、弱い区分（4位以下）を最大3つ、1行で。5位以下は赤。タップで全9区分の順位を展開（初期は閉じる）。ドラフト・FA・自由契約の上部に置く */
export function NeedsCard({ state }: { state: GameState }) {
  const needs = useMemo(() => analyzeTeamNeeds(state, state.playerTeamId), [state]);
  const [open, setOpen] = useState(false);
  const { points, categories } = needs;
  return (
    <div className="card needs-card">
      <button type="button" className="needs-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <strong>補強ポイント</strong>
        <span className="needs-chips">
          {points.length === 0 && <span className="muted small">目立った弱点なし</span>}
          {points.map((p) => (
            <span key={p.key} className={`need-chip ${p.severity}`}>{p.label}</span>
          ))}
        </span>
        <span className="muted small">{open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <div className="needs-list small">
          {categories.map((c) => (
            <div key={c.key} className="row between">
              <span>{c.label}</span>
              <span className={c.rank >= 5 ? 'over' : ''}>{c.rank}位 / {c.teams}球団</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** 補強ポイントに当てはまる選手か。ドラフト候補は能力が見えないので、ポジション・役割だけで判定する（abilities=false） */
export function fitsNeed(keys: ReadonlySet<NeedKey>, p: Player, abilities: boolean): boolean {
  if (keys.size === 0) return false;
  if (p.kind === 'pitcher') {
    return (keys.has('rotation') && p.pitcherRole === 'starter') || (keys.has('bullpen') && p.pitcherRole === 'reliever') || (keys.has('closer') && p.pitcherRole === 'closer');
  }
  const pos = p.position;
  if (keys.has('catcher') && pos === 'C') return true;
  if (keys.has('infield') && ['1B', '2B', '3B', 'SS'].includes(pos)) return true;
  if (keys.has('outfield') && ['LF', 'CF', 'RF'].includes(pos)) return true;
  if (!abilities) return false;
  const a = p.abilities;
  return (keys.has('power') && a.power >= 65) || (keys.has('contact') && a.contact >= 65) || (keys.has('baserunning') && (a.speed >= 65 || a.defense >= 65));
}

/** 現在の補強ポイントの区分 key の集合（候補リストのバッジ判定用） */
export function useNeedKeys(state: GameState): ReadonlySet<NeedKey> {
  return useMemo(() => new Set(analyzeTeamNeeds(state, state.playerTeamId).points.map((p) => p.key)), [state]);
}

/** 補強ポイントの区分 key → 深刻度（並び替え用） */
export function useNeedSeverity(state: GameState): ReadonlyMap<NeedKey, 'high' | 'mid'> {
  return useMemo(() => new Map(analyzeTeamNeeds(state, state.playerTeamId).points.map((p) => [p.key, p.severity] as const)), [state]);
}

/** 選手が補強ポイントに当てはまる度合い（2=深刻な弱点に該当、1=やや弱い区分に該当、0=該当なし） */
export function needScore(sev: ReadonlyMap<NeedKey, 'high' | 'mid'>, p: Player, abilities: boolean): number {
  let best = 0;
  for (const [k, v] of sev) if (fitsNeed(new Set([k]), p, abilities)) best = Math.max(best, v === 'high' ? 2 : 1);
  return best;
}

export function NeedBadge({ show }: { show: boolean }) {
  return show ? <span className="tag need-tag">補強◎</span> : null;
}
