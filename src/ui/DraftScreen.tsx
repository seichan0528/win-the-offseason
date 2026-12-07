import { useEffect, useMemo, useState } from 'react';
import { type Violation } from '../sim/constraints';
import {
  advanceDraft, checkSigning, pendingAction, submitBid, submitPick, type DraftState,
} from '../sim/draftFlow';
import { calcOverall, calcPotentialOverall, rankFromOverall } from '../sim/player';
import { scoutingReport } from '../sim/scouting';
import type { GameState, Player } from '../sim/types';
import { ORIGIN_LABEL, formatMoney, playerLabel, roleLabel, teamName, vetClass } from './format';
import { BudgetInfo } from './BudgetInfo';
import { useScrollTop } from './useScrollTop';
import { NeedBadge, NeedsCard, fitsNeed, needScore, useNeedKeys, useNeedSeverity } from './NeedsCard';
import { LongPressHint, usePlayerPopup } from './PlayerPopup';
import { playSe } from './sound';
import { DEBUG_SHOW_DRAFT_ABILITIES } from './debugFlags';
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

type Sort = 'overall' | 'need';

/** 一時的な確認用（debugFlags.ts の DEBUG_SHOW_DRAFT_ABILITIES）：スカウト寸評の確認のため、全能力値・潜在・ランクを出す */
const ABILITY_JP: Record<string, string> = { contact: 'ミート', power: 'パワー', speed: '走力', defense: '守備', arm: '肩', velocity: '球速', control: '制球', breaking: '変化球', stamina: 'スタミナ' };
function DraftAbilities({ p }: { p: Player }) {
  const cur = p.abilities as unknown as Record<string, number>;
  const pot = p.potential as unknown as Record<string, number>;
  return (
    <div className="small debug-abil">
      <div><span className="tag">確認用</span>総合 {Math.round(calcOverall(p))}（{rankFromOverall(calcOverall(p))}）／ 潜在総合 {Math.round(calcPotentialOverall(p))}（{rankFromOverall(calcPotentialOverall(p))}）{p.draftTier ? ` ／ 階層 ${p.draftTier}` : ''}</div>
      {Object.keys(cur).map((k) => <div key={k}>{ABILITY_JP[k] ?? k}：{cur[k]} ／ 潜在 {pot[k]}</div>)}
    </div>
  );
}

export interface Flash { title: string; lines: string[]; tone?: 'win' | 'lose' | 'dev' }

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
      </div>
    </div>
  );
}

export function DraftScreen({ game, start, onSync, onFront, onFinish }: { game: GameState; start: DraftState; onSync: (d: DraftState) => void; onFront: () => void; onFinish: (d: DraftState) => void }) {
  const [d, setD] = useState<DraftState>(start);
  const needKeys = useNeedKeys(d.game);
  const needSev = useNeedSeverity(d.game);
  // 指名が確定して次の手番（2位以降・巡目の変わり目・自分の番）に移るたびに、一覧の先頭へ戻す
  useScrollTop(pendingAction(d).kind, d.phase, d.round, d.picks.length);
  useEffect(() => { onSync(d); }, [d]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sel, setSel] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>('overall');
  const [flash, setFlash] = useState<Flash | null>(null);
  const [flashQueue, setFlashQueue] = useState<Flash[]>([]);
  /** 演出を順に出す（先頭を今出し、残りは閉じたあとに続けて出す） */
  const showFlashes = (list: Flash[]) => { setFlash(list[0] ?? null); setFlashQueue(list.slice(1)); };
  const closeFlash = () => { setFlash(flashQueue[0] ?? null); setFlashQueue(flashQueue.slice(1)); };
  /** 支配下の指名が終わり、育成ドラフトに切り替わるか */
  const toDevelopment = (prev: DraftState, next: DraftState): boolean => {
    const a = pendingAction(prev);
    const b = pendingAction(next);
    return (a.kind === 'firstRoundBid' || (a.kind === 'pick' && a.phase === 'regular')) && b.kind === 'pick' && b.phase === 'development';
  };
  const devBanner: Flash = { title: '育成ドラフト開始', lines: [], tone: 'dev' };

  const me = d.game.playerTeamId;
  const pend = pendingAction(d);
  const cand = useMemo(() => new Map(d.candidates.map((c) => [c.id, c] as const)), [d.candidates]);
  const pp = usePlayerPopup(d.game, DEBUG_SHOW_DRAFT_ABILITIES ? (p) => <DraftAbilities p={p} /> : undefined, (id) => cand.get(id));
  const squad = pend.kind === 'pick' ? pend.phase : 'regular';
  const nameOf = (id: string) => { const c = cand.get(id); return c ? playerLabel(c) : id; };
  const teamOf = (id: string) => teamName(d.game.teams, id);

  const cols = useMemo(() => {
    const list = d.remaining.map((id) => cand.get(id) as Player);
    // 総合力順。補強順は、補強ポイントに当てはまる選手（深刻な弱点→やや弱い区分）を上に、その中は総合力順
    const key = (p: Player) => (sort === 'need' ? needScore(needSev, p, false) : 0);
    const order = (a: Player, b: Player) => key(b) - key(a) || calcOverall(b) - calcOverall(a) || (a.id < b.id ? -1 : 1);
    return { pitchers: list.filter((p) => p.kind === 'pitcher').sort(order), batters: list.filter((p) => p.kind === 'batter').sort(order) };
  }, [d.remaining, cand, sort, needSev]);
  const total = cols.pitchers.length + cols.batters.length;

  const violations = (id: string): Violation[] => (pend.kind === 'done' ? [] : checkSigning(d, me, id, squad));
  const selVio = sel && d.remaining.includes(sel) ? violations(sel) : [];
  const selOk = !!sel && d.remaining.includes(sel) && selVio.length === 0;

  const title =
    pend.kind === 'firstRoundBid' ? (pend.bidRound > 1 ? `1位 再入札（${pend.bidRound}回目）` : '1位入札')
    : pend.kind === 'pick' ? (pend.phase === 'regular' ? `${pend.round}位指名` : `育成ドラフト ${pend.round}位`)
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
        head = `【1位】${nameOf(target)}を指名！`;
        playSe('draft');
        tone = 'win';
      } else {
        head = '抽選に外れ…';
        tone = 'lose';
        if (lot) lines.push(`${nameOf(target)} は ${teamOf(lot.winner)} へ`);
        lines.push('もう一度入札します');
      }
    }
    showFlashes([{ title: head, lines, tone }, ...(toDevelopment(d, nd) ? [devBanner] : [])]);
    setD(nd);
    setSel(null);
  };

  const pick = (id: string | null) => {
    const res = submitPick(d, id);
    if (!res.ok) return;
    const nd = res.draft;
    // 自分の指名だけ短い演出を出す（他球団の指名情報は出さない）
    const mine = nd.picks.slice(d.picks.length).find((k) => k.teamId === me);
    const list: Flash[] = [];
    if (mine) playSe('draft');
    if (mine) list.push({ title: `【${mine.squad === 'development' ? '育成' : ''}${mine.round}位】${nameOf(mine.playerId)}を指名！`, lines: [], tone: 'win' });
    if (toDevelopment(d, nd)) list.push(devBanner);
    if (list.length > 0) showFlashes(list);
    setD(nd);
    setSel(null);
  };

  const auto = () => {
    setD(advanceDraft(d, { autoPlayer: true }));
    setSel(null);
  };

  if (pend.kind === 'done' || d.phase === 'done') {
    const mine = d.picks.filter((k) => k.teamId === me);
    return (
      <section className="screen">
        {flash && <FlashOverlay flash={flash} onClose={closeFlash} />}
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
      {pp.node}
      {flash && <FlashOverlay flash={flash} onClose={closeFlash} />}
      <header>
        <div className="muted small">{game.year}年目 オフ ドラフト会議</div>
        <h2 className={pend.kind === 'pick' && pend.phase === 'development' ? 'dev-title' : undefined}>{title}</h2>
      </header>
      <BudgetInfo game={d.game} />
      <NeedsCard state={d.game} />
      <p className="notice">候補を選んで指名しよう。即戦力は来季すぐ戦力に、素材型は数年後の主力候補。育成指名は年俸が安く、支配下の枠外です。</p>

      <label className="sort">
        並べ替え
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          <option value="overall">総合力</option>
          <option value="need">補強順</option>
        </select>
        <span className="muted small">残り {total}人</span>
      </label>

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
                {...pp.bind(p.id)}
                type="button"
                className={`lp card cand-sq${vetClass(p)}${p.id === sel ? " selected" : ""}${ng ? " ng" : ""}`}
                aria-pressed={p.id === sel}
                onClick={() => setSel(p.id)}
              >
                <span className="row sq-top">
                  <RankBadge rank={rankFromOverall(calcOverall(p))} small />
                  <strong className="sq-name">{playerLabel(p)}</strong>
                  <NeedBadge show={fitsNeed(needKeys, p, false)} />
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
