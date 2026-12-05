import * as BALANCE from '../src/data/balance';

/**
 * 探索用の一時上書き：--set=OWNER.improvement.winsGain=8,FA.ai.maxBids=4（値はJSON）。ファイルは書き換えない。
 * 実行時にだけ定数オブジェクトを書き換える（sim は定数を import して参照するので反映される）。
 */
export function applyOverrides(): void {
  const a = process.argv.slice(2).find((x) => x.startsWith('--set='));
  if (!a) return;
  for (const kv of a.slice(6).split(';')) {
    const i = kv.indexOf('=');
    const path = kv.slice(0, i).split('.');
    const val = JSON.parse(kv.slice(i + 1)) as unknown;
    let o = BALANCE as unknown as Record<string, unknown>;
    for (const k of path.slice(0, -1)) o = o[k] as Record<string, unknown>;
    o[path[path.length - 1]!] = val;
    console.log(`[override] ${kv}`);
  }
}
