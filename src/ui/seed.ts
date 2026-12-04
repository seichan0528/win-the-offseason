/** 新規ゲームのシード。ゲーム内乱数ではなく初期エントロピーのみに使う（プレイヤーには見せない） */
export function newSeed(): string {
  const a = new Uint32Array(3);
  crypto.getRandomValues(a);
  return Array.from(a, (n) => n.toString(36)).join('-');
}
