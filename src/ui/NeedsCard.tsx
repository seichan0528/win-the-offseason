import { useMemo, useState } from 'react';
import { analyzeTeamNeeds, type NeedKey } from '../sim/needs';
import type { GameState, Player } from '../sim/types';
import { calcOverall, rankFromOverall } from '../sim/player';
import { RANK_ORDER } from './format';

/** 補強ポイント：同一リーグ6球団での順位で、弱い区分（4位以下）を最大3つ、1行で。5位以下は赤。タップで全9区分の順位を展開（初期は閉じる）。ドラフト・FA・自由契約の上部に置く */
export function NeedsCard({ state }: { state: GameState }) {
  const needs = useMemo(() => analyzeTeamNeeds(state, state.playerTeamId), [state]);
  const [open, setOpen] = useState(false);
  const { points, categories } = needs;
  return (
    <div className="card needs-card">
      <button type="button" className="needs-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <strong>補強ポイント</strong>
        <span className="needs-chips" style={{ ['--n' as string]: Math.max(1, points.length), ['--c' as string]: Math.max(2, points.reduce((a, p) => a + p.label.length, 0)) } as React.CSSProperties}>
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
  // 戦力にならない選手には付けない：現在の総合力ランクが C 以下は対象外。ドラフト候補は能力が見えないので、即戦力の階層（SS・S）だけ
  if (abilities) { if (RANK_ORDER.indexOf(rankFromOverall(calcOverall(p))) >= RANK_ORDER.indexOf('C')) return false; }
  else if (p.draftTier !== 'SS' && p.draftTier !== 'S') return false;
  // 投手が弱い → 投手なら誰でも、野手が弱い → 野手なら誰でも（ドラフト候補は能力が見えないのでここまで）
  if (p.kind === 'pitcher') return keys.has('pitcher');
  if (keys.has('fielder')) return true;
  if (!abilities) return false;
  const a = p.abilities;
  return (keys.has('power') && a.power >= 65) || (keys.has('defense') && (a.speed + a.defense) / 2 >= 62);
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
