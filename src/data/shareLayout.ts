/**
 * シェア画像（結果カード）のレイアウト設定。
 * 縦（保存用）は SHARE_LAYOUT（1080×1350）、横（X 投稿用）は SHARE_LAYOUT_LANDSCAPE（1200×675）です。
 * 座標は「左上が (0, 0)」で、x は右へ、y は下へ増えます（単位はピクセル）。数字を書き換えるだけで位置・大きさを変えられます。
 *
 * 用語
 *   show     : true で表示、false で非表示
 *   x, y     : 位置。「中心」「左上」「文字の下端」など、項目ごとに下のコメントに書いてあります
 *   w, h     : 幅と高さ
 *   size     : 文字の大きさ。画像は一辺の大きさ
 *   align    : 'left'（x から右へ）／'center'（x が中心）／'right'（x で終わる）
 *   maxWidth : 文字が長いとき、この幅に収まるよう自動で縮める
 * 色は、ランク別のテーマ（金／銀青／暗）がコードで決まります。
 * 背景は public/share/ の画像（無ければコード製）。テーマ別の画像 share-bg-{gold|silver|dark}-{portrait|landscape}.jpg があれば優先します。
 * 詳しくは docs/share-image.md を見てください。
 */

/**
 * シェア画像の文字に使う明朝体（Google Fonts。index.html で読み込む）。ゲーム画面の UI のフォントは変えません。
 * 読み込めなかったとき（3秒待っても使えないとき）は、ゴシック体で描きます。
 */
export const SHARE_FONT = { serif: 'Shippori Mincho B1', weights: [700, 800] as const, timeoutMs: 3000 };

export type Align = 'left' | 'center' | 'right';

export interface TextEl {
  show: boolean;
  x: number;
  y: number;
  align: Align;
  size: number;
  bold: boolean;
  spacing?: number;
  maxWidth?: number;
}

export interface Rect { show: boolean; x: number; y: number; w: number; h: number }

export interface ShareLayout {
  width: number;
  height: number;
  /** 背景画像を使うか（false なら常にコード製の背景） */
  useBackgroundImage: boolean;
  /** 既定の背景画像（アプリからの相対パス） */
  defaultBackground: string;
  /** テーマ別の背景画像（あれば既定より優先。無ければ既定の画像に色調整） */
  themeBackgrounds: { gold: string; silver: string; dark: string };
  /** 線画の月桂樹の飾りを描くか（今は false。立体の金の月桂樹の部品画像が届いたら戻す） */
  showLaurel: boolean;
  /** コード製の背景のときだけ描く金の枠線 */
  frame: { show: boolean };
  /** 「#オフで勝て！」（斜体・金）。x は中心、y は文字の下端 */
  hashtag: TextEl;
  /** 「シーズン結果」の札。x, y は中心 */
  badge: { show: boolean; x: number; y: number; w: number; h: number; size: number };
  /** GMランクの紋章画像。x, y は中心、size は一辺 */
  emblem: { show: boolean; x: number; y: number; size: number };
  /** 「GMランク」の小札＋称号の帯。x, y は帯の中心。labelSize は小札の文字、titleSize は称号の文字 */
  rankPlate: { show: boolean; x: number; y: number; w: number; h: number; labelSize: number; titleSize: number };
  /** 球団ロゴ。x, y は左上、size は一辺 */
  logo: { show: boolean; x: number; y: number; size: number };
  /** 球団名。x は中心、y は文字の下端 */
  teamName: TextEl;
  /** リーグ名（月桂樹の飾り付き）。x は中心、y は文字の下端 */
  leagueName: TextEl;
  /** 大見出し（「1年目で日本一！」など）。x は中心、y は文字の下端。laurelDx は月桂樹の飾りの位置（中心からの距離） */
  headline: { show: boolean; x: number; y: number; size: number; maxWidth: number; laurelDx: number };
  /** 「5年間の歩み」。x, y, w, h は枠の左上と大きさ。pad は枠の内側の余白、gap は箱の間隔 */
  journey: Rect & { headerSize: number; headerW: number; pad: number; gap: number; yearSize: number; mainSize: number; subSize: number };
  /**
   * 下段の枠（タイトル取得者／主力選手の成績）。x, y, w, h は枠の左上と大きさ。
   * タイトルは2列で最大6件。主力選手は3人（縦は3行、横は3列）。rowH は1行の高さ。
   */
  panel: Rect & { headerSize: number; headerW: number; pad: number; rowH: number; labelSize: number; size: number };
  /** Gランクだけに出る、クリップボードと「解任」のスタンプ。x, y は中心、size は大きさ */
  /** G ランクの「解任」スタンプ。テーマ専用背景（クリップボード入り）のときは bgX, bgY の位置に、スタンプだけを押す */
  stamp: { show: boolean; x: number; y: number; size: number; bgX: number; bgY: number };
}

/** 縦 1080×1350（保存用）。背景は金の枠の内側（x 30〜1050, y 330〜1240）が無地。右下のトロフィー（x 870〜）に重ねない */
export const SHARE_LAYOUT: ShareLayout = {
  width: 1080,
  height: 1350,
  useBackgroundImage: true,
  defaultBackground: './share/share-bg-portrait.jpg',
  themeBackgrounds: {
    gold: './share/share-bg-gold-portrait.jpg',
    silver: './share/share-bg-silver-portrait.jpg',
    dark: './share/share-bg-dark-portrait.jpg',
  },
  showLaurel: false,
  frame: { show: true },
  hashtag: { show: true, x: 540, y: 74, align: 'center', size: 56, bold: true, spacing: 2 },
  badge: { show: true, x: 540, y: 112, w: 300, h: 40, size: 24 },
  emblem: { show: true, x: 540, y: 300, size: 370 },
  rankPlate: { show: true, x: 540, y: 528, w: 640, h: 88, labelSize: 22, titleSize: 54 },
  logo: { show: true, x: 250, y: 575, size: 150 },
  teamName: { show: true, x: 700, y: 645, align: 'center', size: 56, bold: true, spacing: 0, maxWidth: 520 },
  leagueName: { show: true, x: 700, y: 690, align: 'center', size: 28, bold: false, spacing: 1 },
  headline: { show: true, x: 540, y: 810, size: 92, maxWidth: 780, laurelDx: 440 },
  journey: { show: true, x: 60, y: 850, w: 960, h: 175, headerSize: 22, headerW: 210, pad: 18, gap: 16, yearSize: 20, mainSize: 38, subSize: 17 },
  panel: { show: true, x: 200, y: 1050, w: 680, h: 190, headerSize: 22, headerW: 290, pad: 18, rowH: 46, labelSize: 20, size: 22 },
  stamp: { show: true, x: 940, y: 1215, size: 150, bgX: 950, bgY: 1150 },
};

/**
 * 横 1200×675（X 投稿用）。左に紋章と称号、右に球団・見出し・歩み・下段。
 * 背景は中央が夜空で、右下にトロフィー（x 1070〜, y 400〜）があるので、そこには重ねない。
 */
export const SHARE_LAYOUT_LANDSCAPE: ShareLayout = {
  width: 1200,
  height: 675,
  useBackgroundImage: true,
  defaultBackground: './share/share-bg-landscape.jpg',
  themeBackgrounds: {
    gold: './share/share-bg-gold-landscape.jpg',
    silver: './share/share-bg-silver-landscape.jpg',
    dark: './share/share-bg-dark-landscape.jpg',
  },
  showLaurel: false,
  frame: { show: false },
  hashtag: { show: true, x: 60, y: 76, align: 'left', size: 40, bold: true, spacing: 2 },
  badge: { show: true, x: 730, y: 50, w: 260, h: 38, size: 22 },
  emblem: { show: true, x: 200, y: 265, size: 330 },
  rankPlate: { show: true, x: 200, y: 500, w: 370, h: 86, labelSize: 18, titleSize: 36 },
  logo: { show: true, x: 400, y: 80, size: 110 },
  teamName: { show: true, x: 760, y: 135, align: 'center', size: 48, bold: true, spacing: 0, maxWidth: 470 },
  leagueName: { show: true, x: 760, y: 172, align: 'center', size: 24, bold: false, spacing: 1 },
  headline: { show: true, x: 730, y: 262, size: 84, maxWidth: 660, laurelDx: 340 },
  journey: { show: true, x: 400, y: 300, w: 660, h: 150, headerSize: 18, headerW: 190, pad: 14, gap: 10, yearSize: 16, mainSize: 28, subSize: 15 },
  panel: { show: true, x: 400, y: 485, w: 660, h: 140, headerSize: 18, headerW: 240, pad: 14, rowH: 36, labelSize: 17, size: 19 },
  stamp: { show: true, x: 1090, y: 600, size: 120, bgX: 1120, bgY: 490 },
};
