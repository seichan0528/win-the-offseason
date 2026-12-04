import { describe, expect, it } from 'vitest';
import { autoRenewPlayerTeam, releasePlayer, renewPlayer, renewalDemand, unresolvedContracts } from '../src/sim/contracts';
import { advanceDraft, pendingAction, startDraft, submitBid, submitPick, type DraftState } from '../src/sim/draftFlow';
import { listFaMarket } from '../src/sim/fa';
import { offseasonReady, playSeason } from '../src/sim/year';
import { analyzeSeason } from '../src/sim/analysis';
import { enterContracts, enterDraft, enterFa, enterReady, enterRelease } from '../src/ui/flow';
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
    g = enterFa(d);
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
    g = enterFa(advanceDraft(startDraft(g), { autoPlayer: true }));
    g = enterContracts(g).state;
    // 契約満了者がいなくても通る／いる場合は ok=false か reason が付く
    const r = enterReady(g);
    if (unresolvedContracts(g).length > 0) {
      expect(r.ok).toBe(false);
      expect(r.reason).toBe('unresolved_contracts');
    } else expect(r.ok).toBe(true);
  });
});
