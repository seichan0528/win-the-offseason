/**
 * ホーム画面のアイコン（apple-touch-icon・PWA）とブラウザのタブのアイコン（favicon）を作る。
 * ホーム画面：ユーザー指定の画像（design/home-icon-src.png：金のダイヤモンドと選手カード、濃紺の背景）。
 *   輪郭は OS が角丸・丸に切るので、正方形のまま縮小する。
 * タブ：ユーザー指定の金の盾と野球ボールの画像（design/favicon-src.png・透過）。
 * 実行：npx tsx scripts/makeIcons.ts → public/icons/*.png, public/favicon.png, public/favicon-32.png
 */
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

const HOME_SRC = 'design/home-icon-src.png';
const FAV_SRC = 'design/favicon-src.png';

mkdirSync('public/icons', { recursive: true });
const home = await sharp(HOME_SRC).flatten({ background: '#0a1428' }).toBuffer();
for (const [name, size] of [['apple-touch-icon.png', 180], ['icon-192.png', 192], ['icon-512.png', 512]] as const) {
  await sharp(home).resize(size, size, { fit: 'cover' }).png().toFile(`public/icons/${name}`);
}

const fav = await sharp(FAV_SRC).trim().toBuffer();
for (const [file, size] of [['public/favicon.png', 64], ['public/favicon-32.png', 32]] as const) {
  await sharp(fav).resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toFile(file);
}
console.log('icons done');
