/**
 * 「おまかせ」（autoPlayerTeam）の自球団の判断。AI 球団の判断（aiReleaseCandidates など）とは別のロジック。
 * プレイヤーが見える情報（総合力・成績・年齢・要求額）だけで判断し、潜在値や覚醒の素質は使わない。
 *   ・戦力外：枠と予算を空けるために、一軍に入らない低能力で伸びしろのない選手を必要な分だけ（autoReleasePlayerTeam）
 *   ・補強：チームの戦力値が最も上がる即戦力を、自由契約プールとFAから予算・枠の範囲で（autoSignPlayerTeam）
 */
import { AUTO_MANAGER, ROSTER_LIMIT } from '../data/balance';
import { teamBudget } from './constraints';
import { poolAsking, isRecentDraftee, isRookieProtected, releasePenalty, releasePlayer, signFromPool } from './contracts';
import { faOfferInterest, submitFaOffer } from './fa';
import { calcOverall } from './player';
import { selectFirstTeam, teamStrength } from './season';
import type { GameState, Player, Team } from './types';

const myTeam = (s: GameState): Team => s.teams.find((t) => t.id === s.playerTeamId)!;
const payrollOf = (t: Team): number => t.players.reduce((a, p) => a + p.contract.salary, 0);
const regularCount = (t: Team): number => t.players.filter((p) => p.squad === 'regular').length;

/** 一軍（先発野手・控え・先発・救援・抑え）に入っている選手のID */
function firstTeamIds(t: Team): Set<string> {
  const ft = selectFirstTeam(t);
  return new Set([...ft.lineup, ...ft.bench, ...ft.rotation, ...ft.bullpen, ...(ft.closer ? [ft.closer] : [])].map((p) => p.id));
}

/** 戦力外にしてよい選手（切る順：総合力が低く、年俸が高い順）。見える情報だけで判断：伸びしろ＝若さ（25歳以下）で代用 */
function cutCandidates(state: GameState): Player[] {
  const cfg = AUTO_MANAGER.release;
  const t = myTeam(state);
  const keep = firstTeamIds(t);
  return t.players
    .filter((p) => p.squad === 'regular' && !keep.has(p.id) && !isRecentDraftee(p, state.year) && !isRookieProtected(p, state.year) && calcOverall(p) <= cfg.maxOverall)
    .filter((p) => p.age >= 26 || calcOverall(p) < 40)
    .filter((p) => (releasePenalty(state, p.id)?.total ?? 0) <= cfg.maxPenalty)
    .sort((a, b) => calcOverall(a) - calcOverall(b) || b.contract.salary - a.contract.salary || (a.id < b.id ? -1 : 1));
}

/** 戦力外（おまかせ）：支配下が targetRegular 人になるまで、最大 maxCuts 人。新人（今年・前年のドラフト）は対象外 */
export function autoReleasePlayerTeam(state: GameState): GameState {
  const cfg = AUTO_MANAGER.release;
  let cur = state;
  let cuts = 0;
  for (const p of cutCandidates(state)) {
    if (cuts >= cfg.maxCuts || regularCount(myTeam(cur)) <= cfg.targetRegular) break;
    const r = releasePlayer(cur, p.id);
    if (r.ok) {
      cur = r.state;
      cuts++;
    }
  }
  // ドラフトで70人を超えた分は、必ず70人以下になるまで（総合力の低い順に。新人・保護中は除く）
  while (regularCount(myTeam(cur)) > ROSTER_LIMIT) {
    const t = myTeam(cur);
    const victim = t.players
      .filter((p) => p.squad === 'regular' && !isRecentDraftee(p, cur.year) && !isRookieProtected(p, cur.year))
      .sort((a, b) => calcOverall(a) - calcOverall(b) || (a.id < b.id ? -1 : 1))[0];
    if (!victim) break;
    const r = releasePlayer(cur, victim.id);
    if (!r.ok) break;
    cur = r.state;
  }
  return cur;
}

/**
 * 補強（おまかせ）：チームの戦力値（teamStrength）が最も上がる即戦力を、自由契約プール（その場で契約）とFA（入札）から、
 * 予算と支配下枠の範囲で最大 maxSignings 人。枠が埋まっていれば不要な選手を戦力外にして空ける。FA の入札は、受けてくれそうな条件（脈あり）で行う。
 */
export function autoSignPlayerTeam(state: GameState): GameState {
  const cfg = AUTO_MANAGER.sign;
  let cur = state;
  const pendingFa: Player[] = []; // 入札中のFA選手（獲得できたものとして以降の判断に織り込む）
  let pendingSalary = 0;
  const skip = new Set<string>();
  const offeredIds = new Set((cur.fa?.offers ?? []).filter((o) => o.teamId === cur.playerTeamId).map((o) => o.playerId));
  // 開始時のオフは補強の余地が大きいので多く、以降の年は控えめ
  const limit = state.lastSeasonStats.year === 0 ? cfg.maxSignings : cfg.laterSignings;
  for (let n = 0; n < limit; n++) {
    const team = myTeam(cur);
    const hyp = [...team.players, ...pendingFa];
    const base = teamStrength({ ...team, players: hyp });
    const room = teamBudget(team) - payrollOf(team) - pendingSalary;
    type Cand = { kind: 'pool' | 'fa'; player: Player; cost: number; score: number; delta: number };
    let best: Cand | null = null;
    // 一軍の最低ライン（これより低い選手は戦力値を上げない）：野手は先発野手、投手は先発・救援の最低の総合力
    const ft = selectFirstTeam({ ...team, players: hyp });
    const minBat = Math.min(...ft.lineup.map(calcOverall));
    const minPit = Math.min(...[...ft.rotation, ...ft.bullpen].map(calcOverall));
    const consider = (kind: Cand['kind'], player: Player, cost: number): void => {
      if (skip.has(player.id) || cost > room) return;
      if (calcOverall(player) <= (player.kind === 'batter' ? minBat : minPit)) return;
      const delta = teamStrength({ ...team, players: [...hyp, { ...player, squad: 'regular' }] }) - base;
      if (delta < cfg.minGain) return;
      const score = (delta * 10000) / (cost + 2000);
      if (!best || score > best.score) best = { kind, player, cost, delta, score };
    };
    for (const e of cur.freeAgentPool) {
      if (e.fromTeamId === cur.playerTeamId) continue; // 元球団は支配下では獲得できない
      consider('pool', e.player, poolAsking(e.player).salary);
    }
    for (const e of cur.fa?.entries ?? []) {
      if (offeredIds.has(e.player.id)) continue;
      consider('fa', e.player, Math.round(e.ask.salary * cfg.faFactors[0]!));
    }
    if (!best) break;
    const pick = best as Cand;
    skip.add(pick.player.id);
    // 支配下枠が埋まっていれば、不要な選手を戦力外にして空ける
    if (regularCount(team) + pendingFa.length >= ROSTER_LIMIT) {
      const victim = cutCandidates(cur)[0];
      if (!victim) continue;
      const r = releasePlayer(cur, victim.id);
      if (!r.ok) continue;
      cur = r.state;
    }
    if (pick.kind === 'pool') {
      const ask = poolAsking(pick.player);
      const r = signFromPool(cur, cur.playerTeamId, pick.player.id, { ...ask, squad: 'regular' });
      if (r.ok) cur = r.state;
    } else {
      const entry = cur.fa?.entries.find((e) => e.player.id === pick.player.id);
      if (!entry) continue;
      for (const f of cfg.faFactors) {
        const salary = Math.round(entry.ask.salary * f);
        if (salary > room) break;
        const offer = { teamId: cur.playerTeamId, playerId: entry.player.id, salary, years: entry.ask.years, promise: 'starter' as const };
        if (faOfferInterest(cur, offer) === 'low') continue;
        const r = submitFaOffer(cur, offer);
        if (r.ok) {
          cur = r.state;
          pendingFa.push({ ...entry.player, squad: 'regular', contract: { salary, yearsLeft: entry.ask.years } });
          pendingSalary += salary;
        }
        break;
      }
    }
  }
  return cur;
}
