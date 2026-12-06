import { useEffect, useMemo, useState } from 'react';
import { ROSTER_LIMIT } from '../data/balance';
import { type Violation } from '../sim/constraints';
import {
  advanceDraft, checkSigning, pendingAction, submitBid, submitPick, type DraftState,
} from '../sim/draftFlow';
import { calcOverall, rankFromOverall } from '../sim/player';
import { scoutingReport } from '../sim/scouting';
import type { GameState, Player } from '../sim/types';
import { ORIGIN_LABEL, formatMoney, playerLabel, roleLabel, teamName, vetClass } from './format';
import { BudgetInfo } from './BudgetInfo';
import { useScrollTop } from './useScrollTop';
import { LongPressHint, usePlayerPopup } from './PlayerPopup';
import { RankBadge } from './RankBadge';

/** スカウト評（特徴・長所短所・コメント）。真の能力値は出さない */
function ScoutLine({ p }: { p: Player }) {
  const r = scoutingReport(p);
  return (
    <span className="small block scout">
      <span className="block">{r.headline}</span>
      {r.traits.map((t, i) => <span key={i} className="block">{t}</span>)}
      <span className="muted block">{r.quote}</span>
    </span>
  );
}

const VIOLATION_TEXT: Record<Violation['code'], (v: Violation) => string> = {
  roster_over: (v) => `支配下枠が上限（${v.limit}人）に達しています`,
  development_over: (v) => `育成枠が上限（${v.limit}人）に達しています`,
  payroll_over: (v) => `年俸総額が予算を超えます（予算 ${formatMoney(v.limit)}）`,
  budget_over_cap: () => '予算の上限を超えます',
};
const reasonText = (vs: Violation[]): string => vs.map((v) => VIOLATION_TEXT[v.code](v)).join(' ／ ');

type Sort = 'overall' | 'age';

export interface Flash { title: string; lines: string[]; tone?: 'win' | 'lose' }

/** 短い演出。2秒で消え、タップで飛ばせる */
export function FlashOverlay({ flash, onClose }: { flash: Flash; onClose: () => void }) {
  useEffect(() => {
    const t = setTimeout(onClose, 1800);
    return () => clearTimeout(t);
  }, [flash, onClose]);
  return (
    <div className="overlay" role="dialog" aria-label={flash.title} onClick={onClose}>
      <div className={`banner flash${flash.tone ? ` ${flash.tone}` : ''}`}>
        <div>{flash.title}</div>
        {flash.lines.map((l, i) => <div key={i} className="small flash-line">{l}</div>)}
        <div className="small flash-hint">タップでスキップ</div>
      </div>
    </div>
  );
}

export function DraftScreen({ game, start, onSync, onFront, onFinish }: { game: GameState; start: DraftState; onSync: (d: DraftState) => void; onFront: () => void; onFinish: (d: DraftState) => void }) {
  const [d, setD] = useState<DraftState>(start);
  const pp = usePlayerPopup(d.game);
  useScrollTop(pendingAction(d).kind === 'done');
  useEffect(() => { onSync(d); }, [d]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sel, setSel] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>('overall');
  const [flash, setFlash] = useState<Flash | null>(null);

  const me = d.game.playerTeamId;
  const pend = pendingAction(d);
  const cand = useMemo(() => new Map(d.candidates.map((c) => [c.id, c] as const)), [d.candidates]);
  const squad = pend.kind === 'pick' ? pend.phase : 'regular';
  const nameOf = (id: string) => { const c = cand.get(id); return c ? playerLabel(c) : id; };
  const teamOf = (id: string) => teamName(d.game.teams, id);

  const cols = useMemo(() => {
    const list = d.remaining.map((id) => cand.get(id) as Player);
    const key = (p: Player) => (sort === 'overall' ? calcOverall(p) : -p.age);
    const order = (a: Player, b: Player) => key(b) - key(a) || calcOverall(b) - calcOverall(a) || (a.id < b.id ? -1 : 1);
    return { pitchers: list.filter((p) => p.kind === 'pitcher').sort(order), batters: list.filter((p) => p.kind === 'batter').sort(order) };
  }, [d.remaining, cand, sort]);
  const total = cols.pitchers.length + cols.batters.length;

  const violations = (id: string): Violation[] => (pend.kind === 'done' ? [] : checkSigning(d, me, id, squad));
  const myPicks = d.picks.filter((k) => k.teamId === me);
  const myRegular = d.game.teams.find((t) => t.id === me)!.players.filter((p) => p.squad === 'regular').length;
  const selVio = sel && d.remaining.includes(sel) ? violations(sel) : [];
  const selOk = !!sel && d.remaining.includes(sel) && selVio.length === 0;

  const title =
    pend.kind === 'firstRoundBid' ? (pend.bidRound > 1 ? `1位 再入札（${pend.bidRound}回目）` : '1位入札')
    : pend.kind === 'pick' ? (pend.phase === 'regular' ? `${pend.round}位指名` : `育成ドラフト ${pend.round}巡目`)
    : 'ドラフト終了';

  const bid = (target: string | null) => {
    const res = submitBid(d, target);
    if (!res.ok) return;
    const nd = res.draft;
    const round = d.round;
    const lines: string[] = [];
    let tone: Flash['tone'];
    let head: string;
    if (target === null) {
      head = '1位指名なし';
    } else {
      const mine = nd.picks.find((k) => k.teamId === me && k.round === 1 && k.bidRound === round);
      const lot = nd.lotteries.find((l) => l.bidRound === round && l.candidateId === target);
      if (lot) lines.push(`${lot.bidders.length}球団が競合 → 抽選`);
      if (mine) {
        head = lot ? '抽選に当たり！交渉権獲得' : '単独指名で交渉権獲得';
        tone = 'win';
        lines.push(nameOf(target));
      } else {
        head = '抽選に外れ…';
        tone = 'lose';
        if (lot) lines.push(`${nameOf(target)} は ${teamOf(lot.winner)} へ`);
        lines.push('もう一度入札します');
      }
    }
    setFlash({ title: head, lines, tone });
    setD(nd);
    setSel(null);
  };

  const pick = (id: string | null) => {
    const res = submitPick(d, id);
    if (!res.ok) return;
    const nd = res.draft;
    const added = nd.picks.slice(d.picks.length);
    const others = added.filter((k) => k.teamId !== me);
    const lines = others.slice(-5).map((k) => `${teamOf(k.teamId)}：${nameOf(k.playerId)}`);
    if (others.length > 5) lines.unshift(`ほか${others.length - 5}件`);
    const mine = added.find((k) => k.teamId === me);
    setFlash({
      title: mine ? `${nameOf(mine.playerId)} を指名` : id === null ? '指名終了' : '他球団の指名',
      lines,
      tone: mine ? 'win' : undefined,
    });
    setD(nd);
    setSel(null);
  };

  const auto = () => {
    setD(advanceDraft(d, { autoPlayer: true }));
    setSel(null);
    setFlash({ title: 'おまかせで指名しました', lines: [] });
  };

  if (pend.kind === 'done' || d.phase === 'done') {
    const mine = d.picks.filter((k) => k.teamId === me);
    return (
      <section className="screen">
        {flash && <FlashOverlay flash={flash} onClose={() => setFlash(null)} />}
        <h2>ドラフト結果</h2>
        <p className="notice">指名した新人は {mine.length} 人です。</p>
        {pp.node}
        <LongPressHint />
        {mine.length === 0 && <div className="card muted">指名はありませんでした</div>}
        <div className="pick-grid">
          {([['支配下指名', mine.filter((k) => k.squad === 'regular')], ['育成指名', mine.filter((k) => k.squad === 'development')]] as const).map(([title, list]) => (
            <div key={title} className="pick-col">
              <div className="cand-head">{title}（{list.length}）</div>
              {list.map((k) => {
                const p = cand.get(k.playerId) as Player;
                return (
                  <div key={k.playerId} {...pp.bind(k.playerId)} className={`lp card cand-sq${vetClass(p)}`}>
                    <span className="row sq-top"><RankBadge rank={rankFromOverall(calcOverall(p))} small /><strong className="sq-name">{playerLabel(p)}</strong></span>
                    <span className="muted sq-meta">{k.squad === 'development' ? '育成' : ''}{k.round}{k.squad === 'development' ? '巡' : '位'} ／ {ORIGIN_LABEL[p.origin]} ／ {p.age}歳 ／ {roleLabel(p)}</span>
                    <ScoutLine p={p} />
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <div className="sticky-bar">
          <button type="button" className="btn primary" onClick={() => onFinish(d)}>戦力外へ</button>
        </div>
      </section>
    );
  }

  const endLabel = pend.kind === 'firstRoundBid' ? '1位指名なし' : '指名終了';
  const actionLabel = !sel
    ? '候補を選んでください'
    : pend.kind === 'firstRoundBid' ? `${nameOf(sel)} を1位で入札`
    : pend.kind === 'pick' && pend.phase === 'development' ? `${nameOf(sel)} を育成で指名` : `${nameOf(sel)} を指名`;

  return (
    <section className="screen tall">
      {flash && <FlashOverlay flash={flash} onClose={() => setFlash(null)} />}
      <header>
        <div className="muted small">{game.year}年目 オフ ドラフト会議</div>
        <h2>{title}</h2>
      </header>
      <BudgetInfo game={d.game} />
      <div className={`small${myRegular > ROSTER_LIMIT ? ' over' : ' muted'}`}>支配下 {myRegular}人<br />（{ROSTER_LIMIT}人を超えた分は、ドラフト後の戦力外で調整が必要です）</div>

      <label className="sort">
        並べ替え
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          <option value="overall">総合力</option>
          <option value="age">若い順</option>
        </select>
        <span className="muted small">残り {total}人</span>
      </label>

      {myPicks.length > 0 && (
        <div className="card small">
          <strong>指名済み（{myPicks.length}）</strong>
          <div>{myPicks.map((k) => `${k.squad === 'development' ? '育成' : ''}${k.round}${k.squad === 'development' ? '巡' : '位'} ${nameOf(k.playerId)}`).join(' ／ ')}</div>
        </div>
      )}
      <div className="cand-grid">
        <div className="cand-head">投手（{cols.pitchers.length}）</div>
        <div className="cand-head">野手（{cols.batters.length}）</div>
        {Array.from({ length: Math.max(cols.pitchers.length, cols.batters.length) }, (_, i) => [cols.pitchers[i], cols.batters[i]] as const).flatMap(([x, y], i) =>
          [x, y].map((p, k) => {
            if (!p) return <div key={`e${i}-${k}`} />;
            const ng = violations(p.id).length > 0;
            return (
              <button
                key={p.id}
                type="button"
                className={`card cand-sq${vetClass(p)}${p.id === sel ? " selected" : ""}${ng ? " ng" : ""}`}
                aria-pressed={p.id === sel}
                onClick={() => setSel(p.id)}
              >
                <span className="row sq-top">
                  <RankBadge rank={rankFromOverall(calcOverall(p))} small />
                  <strong className="sq-name">{playerLabel(p)}</strong>
                </span>
                <span className="muted sq-meta">{ORIGIN_LABEL[p.origin]} ／ {p.age}歳 ／ {roleLabel(p)}</span>
                <ScoutLine p={p} />
                {ng && <span className="over sq-meta">指名不可</span>}
              </button>
            );
          }),
        )}
      </div>

      <div className="sticky-bar col">
        {sel && selVio.length > 0 && <div className="over small" role="alert">指名できません：{reasonText(selVio)}</div>}
        <div className="row">
          <button type="button" className="btn" onClick={onFront}>フロントへ</button>
          <button type="button" className="btn grow btn-fit" onClick={auto}>おまかせ指名</button>
          {pend.kind !== 'firstRoundBid' && <button type="button" className="btn grow" onClick={() => pick(null)}>{endLabel}</button>}
        </div>
        <button type="button" className="btn primary" disabled={!selOk} onClick={() => (pend.kind === 'firstRoundBid' ? bid(sel) : pick(sel))}>
          {actionLabel}
        </button>
      </div>
    </section>
  );

}
