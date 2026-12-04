import { useEffect, useMemo, useState } from 'react';
import { ROSTER_LIMIT } from '../data/balance';
import { summarizeRoster, type Violation } from '../sim/constraints';
import {
  advanceDraft, checkSigning, pendingAction, submitBid, submitPick, type DraftState,
} from '../sim/draftFlow';
import { calcOverall, calcPotentialOverall, rankFromOverall } from '../sim/player';
import type { GameState, Player, Rank } from '../sim/types';
import { ORIGIN_LABEL, formatMoney, playerLabel, roleLabel, teamName } from './format';
import { RankBadge } from './RankBadge';

/** 潜在のぼかし。選手IDから決まる固定のずれ（±3）を加え、±5の幅で表示する（真値は出さない） */
function potentialEstimate(p: Player): { center: number; label: string } {
  let h = 2166136261;
  for (let i = 0; i < p.id.length; i++) h = Math.imul(h ^ p.id.charCodeAt(i), 16777619);
  const offset = ((h >>> 0) % 7) - 3;
  const center = calcPotentialOverall(p) + offset;
  const lo: Rank = rankFromOverall(center - 5);
  const hi: Rank = rankFromOverall(center + 5);
  return { center, label: lo === hi ? `${lo}?` : `${lo}〜${hi}?` };
}

const VIOLATION_TEXT: Record<Violation['code'], (v: Violation) => string> = {
  roster_over: () => `支配下枠が上限（${ROSTER_LIMIT}人）に達しています`,
  development_over: (v) => `育成枠が上限（${v.limit}人）に達しています`,
  payroll_over: (v) => `年俸総額が予算を超えます（予算 ${formatMoney(v.limit)}）`,
  budget_over_cap: () => '予算の上限を超えます',
};
const reasonText = (vs: Violation[]): string => vs.map((v) => VIOLATION_TEXT[v.code](v)).join(' ／ ');

type Tab = 'all' | 'pitcher' | 'batter';
type Sort = 'overall' | 'potential' | 'age';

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
  useEffect(() => { onSync(d); }, [d]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sel, setSel] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('all');
  const [sort, setSort] = useState<Sort>('overall');
  const [flash, setFlash] = useState<Flash | null>(null);

  const me = d.game.playerTeamId;
  const pend = pendingAction(d);
  const cand = useMemo(() => new Map(d.candidates.map((c) => [c.id, c] as const)), [d.candidates]);
  const myTeam = d.game.teams.find((t) => t.id === me)!;
  const sum = summarizeRoster(myTeam.players);
  const squad = pend.kind === 'pick' ? pend.phase : 'regular';
  const nameOf = (id: string) => { const c = cand.get(id); return c ? playerLabel(c) : id; };
  const teamOf = (id: string) => teamName(d.game.teams, id);

  const rows = useMemo(() => {
    const list = d.remaining.map((id) => cand.get(id) as Player).filter((p) => tab === 'all' || p.kind === tab);
    const key = (p: Player) => (sort === 'overall' ? calcOverall(p) : sort === 'potential' ? potentialEstimate(p).center : -p.age);
    return list.sort((a, b) => key(b) - key(a) || (a.id < b.id ? -1 : 1));
  }, [d.remaining, cand, tab, sort]);

  const violations = (id: string): Violation[] => (pend.kind === 'done' ? [] : checkSigning(d, me, id, squad));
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
        <ul className="list">
          {mine.length === 0 && <li className="card muted">指名はありませんでした</li>}
          {mine.map((k) => {
            const p = cand.get(k.playerId) as Player;
            return (
              <li key={k.playerId} className="card player">
                <RankBadge rank={rankFromOverall(calcOverall(p))} />
                <div className="grow">
                  <strong>{playerLabel(p)}</strong>
                  <div className="muted small">
                    {k.squad === 'development' ? '育成' : ''}{k.round}{k.squad === 'development' ? '巡' : '位'} ／ {ORIGIN_LABEL[p.origin]} ／ {p.age}歳 ／ {roleLabel(p)}
                  </div>
                  <div className="muted small">潜在 {potentialEstimate(p).label}</div>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="sticky-bar">
          <button type="button" className="btn primary" onClick={() => onFinish(d)}>FA・自由契約へ</button>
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
      <div className="card">
        <div className="row between small"><span>支配下</span><strong>{sum.regularCount}/{ROSTER_LIMIT}人 ／ 育成 {sum.developmentCount}人</strong></div>
        <div className="row between small"><span>年俸総額 / 予算</span><strong>{formatMoney(sum.payroll)} / {formatMoney(myTeam.budget)}</strong></div>
      </div>

      <div className="tabs" role="tablist">
        {([['all', '全て'], ['pitcher', '投手'], ['batter', '野手']] as [Tab, string][]).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      <label className="sort">
        並べ替え
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          <option value="overall">総合力</option>
          <option value="potential">潜在</option>
          <option value="age">若い順</option>
        </select>
        <span className="muted small">残り {rows.length}人</span>
      </label>

      <ul className="list">
        {rows.map((p) => {
          const ng = violations(p.id).length > 0;
          return (
            <li key={p.id}>
              <button
                type="button"
                className={`card cand${p.id === sel ? ' selected' : ''}${ng ? ' ng' : ''}`}
                aria-pressed={p.id === sel}
                onClick={() => setSel(p.id)}
              >
                <RankBadge rank={rankFromOverall(calcOverall(p))} />
                <span className="grow">
                  <strong>{playerLabel(p)}</strong>
                  <span className="muted small block">
                    {ORIGIN_LABEL[p.origin]} ／ {p.age}歳 ／ {p.kind === 'pitcher' ? '投手' : '野手'} {roleLabel(p)}
                  </span>
                  <span className="small block">潜在 {potentialEstimate(p).label}{ng ? ' ／ 指名不可' : ''}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <div className="sticky-bar col">
        {sel && selVio.length > 0 && <div className="over small" role="alert">指名できません：{reasonText(selVio)}</div>}
        <div className="row">
          <button type="button" className="btn" onClick={onFront}>フロントへ</button>
          <button type="button" className="btn grow" onClick={auto}>おまかせ指名</button>
          <button type="button" className="btn grow" onClick={() => (pend.kind === 'firstRoundBid' ? bid(null) : pick(null))}>{endLabel}</button>
        </div>
        <button type="button" className="btn primary" disabled={!selOk} onClick={() => (pend.kind === 'firstRoundBid' ? bid(sel) : pick(sel))}>
          {actionLabel}
        </button>
      </div>
    </section>
  );

}
