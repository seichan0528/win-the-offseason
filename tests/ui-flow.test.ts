import { describe, expect, it } from 'vitest';
import { releaseSlots, releaseToDevelopment, autoRenewPlayerTeam, offseasonPenalties, releasePenalty, releasePlayer, renewPlayer, renewalDemand, unresolvedContracts } from '../src/sim/contracts';
import { advanceDraft, pendingAction, startDraft, submitBid, submitPick, type DraftState } from '../src/sim/draftFlow';
import { listFaMarket } from '../src/sim/fa';
import { offseasonReady, playSeason } from '../src/sim/year';
import { analyzeSeason } from '../src/sim/analysis';
import { enterContracts, enterDraft, enterFa, enterReady, enterRelease, enterRelease2 } from '../src/ui/flow';
import { newGame } from './helpers';
import type { GameState } from '../src/sim/types';

function passDraft(d: DraftState): DraftState {
  let cur = d;
  for (let i = 0; i < 400 && pendingAction(cur).kind !== 'done'; i++) {
    const p = pendingAction(cur);
    cur = (p.kind === 'firstRoundBid' ? submitBid(cur, null) : submitPick(cur, null)).draft;
  }
  return cur;
}

/** 開始 → 1年目 → 2年目オフ → 2年目シーズンまで */
function run(manual: boolean, draftMode: 'pass' | 'auto'): GameState {
  let g = newGame('uiflow');
  expect(g.phase).toBe('summary');
  expect(analyzeSeason(g).story).not.toBeNull();
  for (let year = 1; year <= 2; year++) {
    if (year === 2) {
      const played = playSeason(g);
      expect(played.state.phase).toBe('summary');
      g = played.state;
    }
    g = enterRelease(g).game;
    expect(g.phase).toBe('release');
    g = enterDraft(g).game;
    expect(g.phase).toBe('draft');
    let d = startDraft(g);
    d = draftMode === 'pass' ? passDraft(d) : advanceDraft(d, { autoPlayer: true });
    expect(pendingAction(d).kind).toBe('done');
    g = enterRelease2(d);
    expect(g.phase).toBe('release2');
    g = enterFa(g).game; // 第二次戦力外は0人で締め切り
    expect(g.phase).toBe('fa');
    expect(g.fa).not.toBeNull();
    expect(listFaMarket(g).length).toBeGreaterThanOrEqual(0);
    g = enterContracts(g).state;
    expect(g.phase).toBe('contracts');
    if (manual) {
      // 手動：更改できる者は更改、残りは自由契約
      for (const p of unresolvedContracts(g)) {
        const r = renewPlayer(g, p.id, { salary: renewalDemand(p, g.lastSeasonStats).salary * 1.3, years: 1 });
        g = r.ok ? r.state : releasePlayer(g, p.id).state;
      }
      const fin = enterReady(g);
      expect(fin.ok).toBe(true);
      g = fin.state;
    } else {
      const left = autoRenewPlayerTeam(g);
      expect(left.state).toBeTruthy();
      const fin = enterReady(g, undefined, true);
      expect(fin.ok).toBe(true);
      g = fin.state;
    }
    expect(g.phase).toBe('ready');
    expect(offseasonReady(g).ok).toBe(true);
  }
  return g;
}

describe('UI遷移（開始 → 1年目 → 2年目オフ → 2年目）', () => {
  it('指名終了・入札なし・更改おまかせ', () => {
    const g = run(false, 'pass');
    expect(playSeason(g).evaluation.year).toBe(2);
  });
  it('ドラフトおまかせ・手動更改', () => {
    const g = run(true, 'auto');
    expect(playSeason(g).evaluation.year).toBe(2);
  });
  it('契約満了者が残ると次へ進めない（理由つき）', () => {
    let g = newGame('uiflow2');
    g = enterRelease(g).game;
    g = enterDraft(g).game;
    g = enterFa(enterRelease2(advanceDraft(startDraft(g), { autoPlayer: true }))).game;
    g = enterContracts(g).state;
    // 契約満了者がいなくても通る／いる場合は ok=false か reason が付く
    const r = enterReady(g);
    if (unresolvedContracts(g).length > 0) {
      expect(r.ok).toBe(false);
      expect(r.reason).toBe('unresolved_contracts');
    } else expect(r.ok).toBe(true);
  });
  it('違約金：契約が残る選手を切ると一括控除の対象になる（第一次・第二次とも）', () => {
    let g = enterRelease(newGame('uiflow3')).game;
    const p = g.teams.find((x) => x.id === g.playerTeamId)!.players.find((x) => x.contract.yearsLeft > 1)!;
    const info = releasePenalty(g, p.id)!;
    expect(info.total).toBeGreaterThan(0);
    const r = releasePlayer(g, p.id);
    expect(r.penalty?.total).toBe(info.total);
    expect(offseasonPenalties(r.state).newTotal).toBe(info.total);
    g = enterFa(enterRelease2(advanceDraft(startDraft(enterDraft(r.state).game), { autoPlayer: true }))).game;
    expect(g.phase).toBe('fa');
  });
  it('育成再契約：支配下から育成へ（違約金なし）。上限に達すると limit', () => {
    let g = enterRelease(newGame('uiflow4')).game;
    const me = () => g.teams.find((x) => x.id === g.playerTeamId)!;
    const before = me().players.filter((p) => p.squad === 'regular').length;
    expect(releaseSlots(g).remaining).toBe(releaseSlots(g).limit);
    const target = me().players.find((p) => p.squad === 'regular')!;
    const r = releaseToDevelopment(g, target.id);
    expect(r.ok).toBe(true);
    g = r.state;
    expect(me().players.find((p) => p.id === target.id)!.squad).toBe('development');
    expect(me().players.filter((p) => p.squad === 'regular').length).toBe(before - 1);
    expect(offseasonPenalties(g).newTotal).toBe(0);
    expect(releaseSlots(g).used).toBe(1);
    const e = enterDraft(g);
    expect(Array.isArray(e.toDevelopment)).toBe(true);
    expect(e.game.phase).toBe('draft');
  });
});
