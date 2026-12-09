/**
 * ホーム画面のアイコン（apple-touch-icon・PWA）とブラウザのタブのアイコン（favicon）を、タイトル画像から作る。
 * ホーム画面：タイトル画面と同じく、キャッチコピー「采配しない野球ゲーム。勝つチームはオフに作られる。」の上に
 *   ロゴ「オフで勝て！」を重ねた構成（ユーザー指定のイメージ）。間の机は省いて文字を大きくし、濃紺のグラデーションに置く。
 *   輪郭は OS が角丸・丸に切るので枠は付けない。
 * タブ：小さい（16〜32px）ので「オフ」だけを大きく。
 * 実行：npx tsx scripts/makeIcons.ts → public/icons/*.png, public/favicon.png（元：design/icon-master.png）
 */
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

const SRC = 'design/title/title.png';
const S = 1024;
/** タイトル画像（851×1848）での切り出し範囲：キャッチコピー（下の光の線まで。右下の小物は入れない）とロゴ（赤い筆の帯ごと） */
const CATCH = { left: 105, top: 762, width: 680, height: 283 };
const LOGO = { left: 75, top: 1262, width: 710, height: 172 };
/** 横幅（アイコンの幅に対する割合）・端をぼかす割合（横・縦）・2つの間（px） */
const CATCH_W = 0.94, CATCH_FADE = [0.05, 0.06] as const;
const LOGO_W = 1.0, LOGO_FADE = [0.06, 0.12] as const;
const GAP = 6;
/** タブのアイコン用：ロゴの「オフ」の部分 */
const FAV_OF = { left: 163, top: 1294, width: 222, height: 100 };

/** 切り出して幅を合わせ、上下左右の端を背景へぼかす */
async function soft(r: typeof CATCH, wRatio: number, [fx, fy]: readonly [number, number]): Promise<{ buf: Buffer; w: number; h: number }> {
  const img = await sharp(SRC).extract(r).resize({ width: Math.round(S * wRatio) }).ensureAlpha().toBuffer();
  const { width: w, height: h } = await sharp(img).metadata();
  const mask = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs>
<linearGradient id="x" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="${fx}" stop-color="#fff"/><stop offset="${1 - fx}" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<linearGradient id="y" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="${fy}" stop-color="#fff"/><stop offset="${1 - fy}" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<mask id="m"><rect width="100%" height="100%" fill="url(#y)"/></mask></defs><rect width="100%" height="100%" fill="url(#x)" mask="url(#m)"/></svg>`;
  return { buf: await sharp(img).composite([{ input: Buffer.from(mask), blend: 'dest-in' }]).png().toBuffer(), w: w!, h: h! };
}

const bg = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}"><defs><radialGradient id="r" cx="50%" cy="35%" r="75%"><stop offset="0" stop-color="#1d3a86"/><stop offset="0.55" stop-color="#0b1736"/><stop offset="1" stop-color="#050a1c"/></radialGradient></defs><rect width="100%" height="100%" fill="url(#r)"/></svg>`)).png().toBuffer();
const c = await soft(CATCH, CATCH_W, CATCH_FADE);
const l = await soft(LOGO, LOGO_W, LOGO_FADE);
const top = Math.round((S - c.h - l.h - GAP) / 2);
const master = await sharp(bg)
  .composite([{ input: c.buf, left: Math.round((S - c.w) / 2), top }, { input: l.buf, left: Math.round((S - l.w) / 2), top: top + c.h + GAP }])
  .png()
  .toBuffer();
mkdirSync('public/icons', { recursive: true });
await sharp(master).toFile('design/icon-master.png');
for (const [name, size] of [['apple-touch-icon.png', 180], ['icon-192.png', 192], ['icon-512.png', 512]] as const) {
  await sharp(master).resize(size, size).png().toFile(`public/icons/${name}`);
}

// タブのアイコン：「オフ」だけを角丸の濃紺に
const FAV = 256;
const of = await sharp(SRC).extract(FAV_OF).resize({ width: Math.round(FAV * 0.96) }).toBuffer();
const ofh = (await sharp(of).metadata()).height!;
const round = (fill: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${FAV}" height="${FAV}"><rect width="100%" height="100%" rx="${FAV * 0.12}" fill="${fill}"/></svg>`);
const fav = await sharp({ create: { width: FAV, height: FAV, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([{ input: round('#0b1736'), left: 0, top: 0 }, { input: of, left: Math.round(FAV * 0.02), top: Math.round((FAV - ofh) / 2) }])
  .png()
  .toBuffer();
const favRounded = await sharp(fav).composite([{ input: round('#fff'), blend: 'dest-in' }]).png().toBuffer();
await sharp(favRounded).resize(64, 64).png().toFile('public/favicon.png');
console.log('icons done');
