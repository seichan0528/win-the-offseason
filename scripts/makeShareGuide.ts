/**
 * シェア画像のガイド（各要素の枠と名前を描いた下敷き）を書き出す。
 *   docs/share-guide.svg            … 縦（1080×1350。保存用）
 *   docs/share-guide-landscape.svg  … 横（1200×675。X 投稿用）
 * 使い方：npx tsx scripts/makeShareGuide.ts
 * 枠の位置は src/data/shareLayout.ts の設定から計算するので、設定を変えたらもう一度実行すると下敷きも更新される。
 */
import { writeFileSync } from 'node:fs';
import { SHARE_LAYOUT, SHARE_LAYOUT_LANDSCAPE, type ShareLayout, type TextEl } from '../src/data/shareLayout';

const COLORS = ['#ff5252', '#ffb300', '#00c853', '#00b0ff', '#d500f9', '#ff6e40', '#64dd17', '#18ffff'];

function guide(L: ShareLayout, title: string): string {
  const parts: string[] = [];
  let n = 0;
  const box = (name: string, x: number, y: number, w: number, h: number) => {
    const col = COLORS[n++ % COLORS.length] as string;
    parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${col}" fill-opacity="0.12" stroke="${col}" stroke-width="3" stroke-dasharray="10 6"/>`);
    parts.push(`<text x="${x + 6}" y="${y + 20}" font-size="18" font-weight="700" fill="${col}">${name}（x=${x}, y=${y}）</text>`);
  };
  /** 文字の要素：y は文字の下端、align で x の意味が変わる。幅は「サンプル文字数 × 文字サイズ」で見積もる */
  const textBox = (name: string, e: TextEl, sampleChars: number) => {
    if (!e.show) return;
    const w = Math.min(e.maxWidth ?? 99999, Math.round(e.size * sampleChars * 0.95));
    const x = e.align === 'center' ? e.x - w / 2 : e.align === 'right' ? e.x - w : e.x;
    box(name, Math.round(x), e.y - e.size, w, Math.round(e.size * 1.25));
  };
  textBox('#オフで勝て！', L.hashtag, 9);
  if (L.badge.show) box('シーズン結果の札', L.badge.x - L.badge.w / 2, L.badge.y - L.badge.h / 2, L.badge.w, L.badge.h);
  if (L.emblem.show) box('GMランクの紋章（画像）', Math.round(L.emblem.x - L.emblem.size / 2), Math.round(L.emblem.y - L.emblem.size / 2), L.emblem.size, L.emblem.size);
  if (L.rankPlate.show) box('GMランクの帯（称号）', L.rankPlate.x - L.rankPlate.w / 2, L.rankPlate.y - L.rankPlate.h / 2, L.rankPlate.w, L.rankPlate.h);
  if (L.logo.show) box('球団ロゴ', L.logo.x, L.logo.y, L.logo.size, L.logo.size);
  textBox('球団名', L.teamName, 7);
  textBox('リーグ名', L.leagueName, 5);
  if (L.headline.show) box('大見出し', Math.round(L.headline.x - L.headline.maxWidth / 2), L.headline.y - L.headline.size, L.headline.maxWidth, Math.round(L.headline.size * 1.2));
  if (L.journey.show) box('5年間の歩み', L.journey.x, L.journey.y, L.journey.w, L.journey.h);
  if (L.panel.show) box('タイトル取得者／主力選手', L.panel.x, L.panel.y, L.panel.w, L.panel.h);
  if (L.stamp.show) box('（Gのみ）解任スタンプ', L.stamp.x - L.stamp.size / 2, L.stamp.y - L.stamp.size / 2, L.stamp.size, L.stamp.size);
  const grid = Array.from({ length: Math.floor(L.width / 100) }, (_, i) => `<line x1="${(i + 1) * 100}" y1="0" x2="${(i + 1) * 100}" y2="${L.height}"/>`).join('') +
    Array.from({ length: Math.floor(L.height / 100) }, (_, i) => `<line x1="0" y1="${(i + 1) * 100}" x2="${L.width}" y2="${(i + 1) * 100}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${L.width}" height="${L.height}" viewBox="0 0 ${L.width} ${L.height}" font-family="'Hiragino Kaku Gothic ProN','Noto Sans JP','Yu Gothic',sans-serif">
<rect width="100%" height="100%" fill="#10172e"/>
<g stroke="#ffffff" stroke-opacity="0.08">${grid}</g>
<rect x="1.5" y="1.5" width="${L.width - 3}" height="${L.height - 3}" fill="none" stroke="#ffffff" stroke-opacity="0.6" stroke-width="3"/>
<text x="${L.width / 2}" y="${L.height - 14}" text-anchor="middle" font-size="18" fill="#ffffff" fill-opacity="0.7">${title}（点線の枠が各要素のおおよその位置・大きさ。100px ごとの薄い線は目安）</text>
${parts.join('\n')}
</svg>
`;
}

writeFileSync('docs/share-guide.svg', guide(SHARE_LAYOUT, `縦 ${SHARE_LAYOUT.width}×${SHARE_LAYOUT.height}`));
writeFileSync('docs/share-guide-landscape.svg', guide(SHARE_LAYOUT_LANDSCAPE, `横 ${SHARE_LAYOUT_LANDSCAPE.width}×${SHARE_LAYOUT_LANDSCAPE.height}`));
console.log('docs/share-guide.svg と docs/share-guide-landscape.svg を書き出しました');
