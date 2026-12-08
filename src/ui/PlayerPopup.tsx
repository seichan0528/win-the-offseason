import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { ProYears } from './ProYears';
import { calcOverall, rankFromOverall } from '../sim/player';
import type { GameState, Player } from '../sim/types';
import { careerHighLine, formatMoney, playerLabel, playerLines, roleLabel } from './format';
import { RankBadge } from './RankBadge';
import { poolAsking } from '../sim/contracts';

const LONG_PRESS_MS = 500;
const MOVE_TOLERANCE = 10;

/** 市場・自由契約・ドラフト候補を含め、画面上の選手を探す */
function findAnyPlayer(state: GameState, id: string): Player | undefined {
  for (const t of state.teams) {
    const p = t.players.find((x) => x.id === id);
    if (p) return p;
  }
  return state.freeAgentPool.find((e) => e.player.id === id)?.player ?? state.fa?.entries.find((e) => e.player.id === id)?.player;
}

/**
 * 長押し（約0.5秒。指が動いたらキャンセル）／右クリックで、選手の詳細ポップアップを出す共通部品。
 * 使い方：const pp = usePlayerPopup(state); 行の要素に {...pp.bind(id)} を付け、画面に {pp.node} を置く。
 * 通常のタップ（クリック）は従来どおり。長押しが成立したあとのクリックだけ打ち消す。
 */
/** キャリアハイの行：画面幅に合わせて文字を縮め、必ず1行に収める（最小 9px） */
const fitOneLine = (el: HTMLDivElement | null): void => {
  if (!el) return;
  el.style.fontSize = '';
  let size = parseFloat(getComputedStyle(el).fontSize) || 14;
  while (el.scrollWidth > el.clientWidth + 0.5 && size > 9) {
    size -= 0.5;
    el.style.fontSize = `${size}px`;
  }
};

export function usePlayerPopup(state: GameState, extra?: (p: Player) => ReactNode, lookup?: (id: string) => Player | undefined) {
  const [id, setId] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  const cancel = () => {
    window.clearTimeout(timer.current);
    start.current = null;
  };

  const bind = (pid: string) => ({
    onPointerDown: (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      fired.current = false;
      start.current = { x: e.clientX, y: e.clientY };
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        fired.current = true;
        setId(pid);
      }, LONG_PRESS_MS);
    },
    onPointerMove: (e: PointerEvent) => {
      const s = start.current;
      if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > MOVE_TOLERANCE) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onClickCapture: (e: MouseEvent) => {
      if (fired.current) {
        e.preventDefault();
        e.stopPropagation();
        fired.current = false;
      }
    },
    onContextMenu: (e: MouseEvent) => {
      e.preventDefault();
      cancel();
      setId(pid);
    },
    className: 'lp',
  });

  const p = id ? (lookup?.(id) ?? findAnyPlayer(state, id)) : undefined;
  const node = p ? <PlayerPopup state={state} p={p} extra={extra?.(p)} onClose={() => setId(null)} /> : null;
  return { bind, node };
}

/** 契約の行：球団所属は「年俸・残り年数」。自由契約プール・FA 市場の選手は契約が無いので、状態に合った表示にする */
function contractLine(state: GameState, p: Player): string {
  if (state.teams.some((t) => t.players.some((x) => x.id === p.id))) return `年俸 ${formatMoney(p.contract.salary)}・残り${p.contract.yearsLeft}年`;
  const fa = state.fa?.entries.find((e) => e.player.id === p.id);
  if (fa) return `FA宣言中（希望 ${formatMoney(fa.ask.salary)}・${fa.ask.years}年）`;
  if (state.freeAgentPool.some((e) => e.player.id === p.id)) {
    const a = poolAsking(p);
    return `自由契約（目安額 ${formatMoney(a.salary)}・${a.years}年）`;
  }
  return 'ドラフト候補（未契約）';
}

function PlayerPopup({ state, p, extra, onClose }: { state: GameState; p: Player; extra?: ReactNode; onClose: () => void }) {
  const ch = careerHighLine(state, p.id);
  // 表示中は背後の一覧をスクロールさせない
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);
  return (
    <div className="overlay" role="dialog" aria-label={`${playerLabel(p)}の詳細`} onClick={onClose}>
      <div className="card popup" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="popup-close btn" aria-label="閉じる" onClick={onClose}>×</button>
        <div className="row">
          <RankBadge rank={rankFromOverall(calcOverall(p))} />
          <strong>{playerLabel(p)}</strong>
        </div>
        <div className="small muted">{p.age}歳・<ProYears n={p.proYears} />・{roleLabel(p)}・{p.squad === 'regular' ? '支配下' : '育成'}</div>
        <div className="small">{contractLine(state, p)}</div>
        {extra}
        {playerLines(state, p.id).map((l, i) => (
          <div key={i} className="small">{l.label ? <span className="tag">{l.label}</span> : <span className="tag">前年</span>}{l.text}</div>
        ))}
        <div className="small po-ch" ref={fitOneLine}>
          <span className="tag">{ch ? ch.label : 'キャリアハイ'}</span>
          {ch ? <>{ch.text}<span className="when">（{ch.when}）</span></> : p.proYears === 1 ? '新人（プロ1年目）' : '記録なし'}
        </div>
      </div>
    </div>
  );
}

export const LongPressHint = () => <div className="lp-hint">長押しで詳細（キャリアハイなど）</div>;
