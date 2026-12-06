import { autoReleasePlayerTeam } from '../src/sim/autoManager';
import { generateLeague, startGame } from '../src/sim/team';
import { runAutoDraft } from '../src/sim/draftFlow';
import { openFaMarket } from '../src/sim/fa';
import { advanceToDraft, finishFaPhase, finishOffseason, finishRelease } from '../src/sim/offseasonFlow';
import type { GameState, SeasonResult } from '../src/sim/types';

/** テスト用：固定の球団（既定 team-3）を選んで開始する（開始時ドラフトは未実施の状態） */
export function newGame(seed: string, teamId = 'team-3'): GameState {
  return startGame(generateLeague(seed), teamId);
}

/**
 * fn の CPU 時間（ms。user+system）。並列テスト実行中にワーカーが待たされても、実処理時間だけを測れる。
 * 速度テスト用：壁時計では他テストとの競合で揺らぐため、CPU時間の最小値で判定する。
 */
export function cpuMs(fn: () => void): number {
  // tsconfig に node 型を入れていないので最小限の型で参照する
  type Usage = { user: number; system: number };
  const proc = (globalThis as unknown as { process: { cpuUsage(prev?: Usage): Usage } }).process;
  const t0 = proc.cpuUsage();
  fn();
  const d = proc.cpuUsage(t0);
  return (d.user + d.system) / 1000;
}

/** 副作用のない fn を n 回実行したときの CPU 時間の最小値（ms）。並列実行時のキャッシュ競合・GC による外れ値を除く */
export function cpuMsBest(fn: () => void, n = 5): number {
  let best = Infinity;
  for (let i = 0; i < n; i++) best = Math.min(best, cpuMs(fn));
  return best;
}

/** 新しい流れ（戦力外 → ドラフト → FA＋自由契約 → 契約更改 → 次のシーズンへ）を、プレイヤー球団も含めて全自動で通す */
export function autoOffseason(state: GameState, season?: SeasonResult): GameState {
  const auto = { autoPlayerTeam: true };
  const adv = advanceToDraft(state).state;
  const drafted = runAutoDraft(adv, season).state;
  const opened = openFaMarket(finishRelease(drafted, auto).state, auto);
  return finishOffseason(finishFaPhase(opened, auto).state, auto).state;
}

/**
 * マシンの混み具合の目安（1以上）。固定の計算（3千万回の加算。空いているマシンで約30ms）の CPU 時間との比。
 * 他のプロセスが CPU を使っていて全体が遅いとき、速度テストの上限をその分だけ緩めるために使う（空いていれば1）。
 */
let slowdownCache: number | undefined;
export function machineSlowdown(): number {
  if (slowdownCache !== undefined) return slowdownCache;
  let best = Infinity;
  for (let k = 0; k < 3; k++) {
    best = Math.min(
      best,
      cpuMs(() => {
        let x = 0;
        for (let i = 0; i < 3e7; i++) x += i;
        if (x < 0) throw new Error('unreachable');
      }),
    );
  }
  slowdownCache = Math.min(10, Math.max(1, best / 30));
  return slowdownCache;
}

/** 手動の戦力外締め切り用：ドラフトで70人を超えていたら、おまかせの判断で70人以下にしてから finishRelease する */
export function finishReleaseTrim(state: GameState, opts: { autoPlayerTeam?: boolean } = {}): ReturnType<typeof finishRelease> {
  const t = state.teams.find((x) => x.id === state.playerTeamId)!;
  const over = t.players.filter((p) => p.squad === 'regular').length > 70;
  return finishRelease(over && !opts.autoPlayerTeam ? autoReleasePlayerTeam(state) : state, opts);
}
