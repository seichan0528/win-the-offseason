import { describe, expect, it } from 'vitest';
import { clubAppraisal, promoteToRoster, promotionOffer, releasableRoster, releaseToDevelopment, autoRenewPlayerTeam, offseasonPenalties, releasePenalty, releasePlayer, renewPlayer, unresolvedContracts } from '../src/sim/contracts';
import { advanceDraft, autoPlayerAction, pendingAction, startDraft, submitPick, type DraftState } from '../src/sim/draftFlow';
import { listFaMarket } from '../src/sim/fa';
import { offseasonReady, playSeason } from '../src/sim/year';
import { analyzeSeason } from '../src/sim/analysis';
import { enterContracts, enterDraft, enterFa, enterReady, enterRelease } from '../src/ui/flow';
import { newGame } from './helpers';
import { autoReleasePlayerTeam } from '../src/sim/autoManager';

const me = (g: GameState) => g.teams.find((t) => t.id === g.playerTeamId)!;
import type { GameState } from '../src/sim/types';

function passDraft(d: DraftState): DraftState {
  let cur = d;
  for (let i = 0; i < 400 && pendingAction(cur).kind !== 'done'; i++) {
    const p = pendingAction(cur);
    cur = p.kind === 'firstRoundBid' ? autoPlayerAction(cur) : submitPick(cur, null).draft; // 1位は必ず入札（UI に「1位指名なし」はない）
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
    g = enterDraft(g).game;
    expect(g.phase).toBe('draft');
    let d = startDraft(g);
    d = draftMode === 'pass' ? passDraft(d) : advanceDraft(d, { autoPlayer: true });
    expect(pendingAction(d).kind).toBe('done');
    g = enterRelease(d);
    expect(g.phase).toBe('release');
    expect(enterFa(g).game.phase).toBe(me(g).players.filter((p) => p.squad === 'regular').length > 70 ? 'release' : 'fa'); // 70人超は進めない
    g = enterFa(autoReleasePlayerTeam(g)).game; // 70人以下にして締め切り
    expect(g.phase).toBe('fa');
    expect(g.fa).not.toBeNull();
    expect(listFaMarket(g).length).toBeGreaterThanOrEqual(0);
    g = enterContracts(g).state;
    expect(g.phase).toBe('contracts');
    if (manual) {
      // 手動：更改できる者は更改、残りは自由契約
      for (const p of unresolvedContracts(g)) {
        const r = renewPlayer(g, p.id, { salary: (clubAppraisal(g, p.id)?.salary ?? 0) * 1.1, years: 1 });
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
    g = enterDraft(g).game;
    g = enterFa(enterRelease(advanceDraft(startDraft(g), { autoPlayer: true }))).game;
    g = enterContracts(g).state;
    // 契約満了者がいなくても通る／いる場合は ok=false か reason が付く
    const r = enterReady(g);
    if (unresolvedContracts(g).length > 0) {
      expect(r.ok).toBe(false);
      expect(r.reason).toBe('unresolved_contracts');
    } else expect(r.ok).toBe(true);
  });
  /** 開始 → まとめ → ドラフト（おまかせ）→ 戦力外の段階 */
  const atRelease = (seed: string): GameState => enterRelease(advanceDraft(startDraft(enterDraft(newGame(seed)).game), { autoPlayer: true }));
  const mine = (g: GameState) => g.teams.find((x) => x.id === g.playerTeamId)!;

  it('違約金：契約が残る選手を切ると一括控除の対象になる。今年のドラフト指名選手は一覧に出ず切れない', () => {
    let g = atRelease('uiflow3');
    expect(g.phase).toBe('release');
    const list = releasableRoster(g);
    const draftee = mine(g).players.find((p) => p.draftYear === g.year)!;
    if (draftee) {
      expect(list.some((e) => e.player.id === draftee.id)).toBe(false);
      expect(releasePlayer(g, draftee.id).reason).toBe('recent_draftee');
    }
    const p = list.find((e) => e.player.contract.yearsLeft > 1)!.player;
    const info = releasePenalty(g, p.id)!;
    expect(info.total).toBeGreaterThan(0);
    const r = releasePlayer(g, p.id);
    expect(r.penalty?.total).toBe(info.total);
    expect(offseasonPenalties(r.state).newTotal).toBe(info.total);
    g = enterFa(autoReleasePlayerTeam(r.state)).game;
    expect(g.phase).toBe('fa');
  });
  it('育成再契約：支配下から育成へ（違約金なし）', () => {
    let g = atRelease('uiflow4');
    const before = mine(g).players.filter((p) => p.squad === 'regular').length;
    const entry = releasableRoster(g).find((e) => e.canToDevelopment)!;
    const r = releaseToDevelopment(g, entry.player.id);
    expect(r.ok).toBe(true);
    g = r.state;
    expect(mine(g).players.find((p) => p.id === entry.player.id)!.squad).toBe('development');
    expect(mine(g).players.filter((p) => p.squad === 'regular').length).toBe(before - 1);
    expect(offseasonPenalties(g).newTotal).toBe(0);
    expect(enterFa(autoReleasePlayerTeam(g)).game.phase).toBe('fa');
  });
  it('契約更改：球団査定の額で提示でき、育成選手を支配下に登録できる', () => {
    let g = enterContracts(enterFa(autoReleasePlayerTeam(atRelease('uiflow5'))).game).state;
    expect(g.phase).toBe('contracts');
    for (const p of unresolvedContracts(g)) {
      const a = clubAppraisal(g, p.id)!;
      expect(['bigUp', 'up', 'flat', 'down', 'bigDown']).toContain(a.band);
      const r = renewPlayer(g, p.id, { salary: a.salary, years: a.years });
      g = r.ok ? r.state : releasePlayer(g, p.id).state;
    }
    const dev = mine(g).players.find((p) => p.squad === 'development');
    if (dev) {
      const r = promoteToRoster(g, dev.id, promotionOffer(dev));
      if (r.ok) g = r.state;
      else expect(['constraint', 'bad_offer']).toContain(r.reason);
    }
    expect(enterReady(g).ok).toBe(true);
  });
  it('複数人をまとめて戦力外：成功分は反映され、違約金は合計と一致する', () => {
    let g = atRelease('uiflow6');
    const picks = releasableRoster(g).filter((e) => e.player.squad === 'regular').slice(0, 3);
    expect(picks.length).toBe(3);
    const expectTotal = picks.reduce((s, e) => s + e.penalty.total, 0);
    const before = mine(g).players.length;
    let penalty = 0;
    for (const e of picks) {
      const r = releasePlayer(g, e.player.id);
      expect(r.ok).toBe(true);
      g = r.state;
      penalty += r.penalty?.total ?? 0;
    }
    expect(penalty).toBe(expectTotal);
    expect(mine(g).players.length).toBe(before - 3);
    expect(offseasonPenalties(g).newTotal).toBe(expectTotal);
    expect(g.freeAgentPool.filter((e) => picks.some((p) => p.player.id === e.player.id)).length).toBe(3);
  });
  it('FA 結果：同じ選手が獲得・残留・自由契約に重複して出ない', () => {
    const g = enterFa(atRelease('uiflow7')).game;
    const rows = listFaMarket(g);
    expect(new Set(rows.map((r) => r.player.id)).size).toBe(rows.length);
    const fin = enterContracts(g);
    const sign = fin.fa.signings.map((s) => s.playerId);
    const lists = [sign, fin.fa.stayedAfterDeclaring, fin.fa.unsigned];
    for (const l of lists) expect(new Set(l).size).toBe(l.length);
    const all = lists.flat();
    expect(new Set(all).size).toBe(all.length);
  });
});
