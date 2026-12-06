/**
 * シェア画像のガイド（各要素の枠と名前を描いた下敷き）を docs/share-guide.svg に書き出す。
 * 使い方：npx tsx scripts/makeShareGuide.ts
 * 枠の位置は src/data/shareLayout.ts の設定から計算するので、設定を変えたらもう一度実行すると下敷きも更新される。
 */
import { writeFileSync } from 'node:fs';
import { SHARE_LAYOUT as L, type TextEl } from '../src/data/shareLayout';

const parts: string[] = [];
let n = 0;
const COLORS = ['#ff5252', '#ffb300', '#00c853', '#00b0ff', '#d500f9', '#ff6e40', '#64dd17', '#18ffff'];

function box(name: string, x: number, y: number, w: number, h: number): void {
  const col = COLORS[n++ % COLORS.length] as string;
  parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${col}" fill-opacity="0.12" stroke="${col}" stroke-width="3" stroke-dasharray="10 6"/>`);
  parts.push(`<text x="${x + 6}" y="${y + 24}" font-size="22" font-weight="700" fill="${col}">${name}（x=${x}, y=${y}）</text>`);
}

/** 文字の要素：y は文字の下端、align で x の意味が変わる。幅は「サンプル文字数 × 文字サイズ」で見積もる */
function textBox(name: string, e: TextEl, sampleChars: number): void {
  if (!e.show) return;
  const w = Math.min(e.maxWidth ?? 99999, Math.round(e.size * sampleChars * 0.95));
  const x = e.align === 'center' ? e.x - w / 2 : e.align === 'right' ? e.x - w : e.x;
  box(name, Math.round(x), e.y - e.size, w, Math.round(e.size * 1.25));
}

textBox('キャッチコピー', L.tagline, 24);
if (L.logo.show) box('球団ロゴ', L.logo.x, L.logo.y, L.logo.size, L.logo.size);
textBox('球団名', L.teamName, 7);
textBox('リーグ名', L.leagueName, 5);
if (L.emblem.show) {
  const r = L.emblem.radius * 1.3;
  box('GMランクのエンブレム', Math.round(L.emblem.x - r), Math.round(L.emblem.y - r), Math.round(r * 2), Math.round(r * 2.4));
}
textBox('称号（GMランク）', L.gmTitle, 9);
textBox('見出し（◯年目で日本一！）', L.headline, 9);
textBox('MVP', L.mvp, 12);
if (L.timeline.show) box('年表（タイムライン）', L.timeline.xLeft - 70, L.timeline.y - 70, L.timeline.xRight - L.timeline.xLeft + 140, 220);
if (L.titles.show) box('タイトル獲得者リスト', L.titles.x, L.titles.y - L.titles.headerSize, L.titles.width, L.titles.lineHeight * L.titles.max + 40);
textBox('ハッシュタグ', L.hashtag, 9);

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${L.width}" height="${L.height}" viewBox="0 0 ${L.width} ${L.height}" font-family="'Hiragino Kaku Gothic ProN','Noto Sans JP','Yu Gothic',sans-serif">
<rect width="100%" height="100%" fill="#10172e"/>
<g stroke="#ffffff" stroke-opacity="0.08">${Array.from({ length: 14 }, (_, i) => `<line x1="${(i + 1) * 77}" y1="0" x2="${(i + 1) * 77}" y2="${L.height}"/>`).join('')}${Array.from({ length: 17 }, (_, i) => `<line x1="0" y1="${(i + 1) * 77}" x2="${L.width}" y2="${(i + 1) * 77}"/>`).join('')}</g>
<rect x="1.5" y="1.5" width="${L.width - 3}" height="${L.height - 3}" fill="none" stroke="#ffffff" stroke-opacity="0.6" stroke-width="3"/>
<text x="${L.width / 2}" y="${L.height - 24}" text-anchor="middle" font-size="26" fill="#ffffff" fill-opacity="0.7">ガイド画像 ${L.width}×${L.height}（点線の枠が各要素のおおよその位置・大きさ。この上に背景を作り、public/share/share-bg.png として保存）</text>
${parts.join('\n')}
</svg>
`;
writeFileSync('docs/share-guide.svg', svg);
console.log('docs/share-guide.svg を書き出しました');
