/**
 * シェア画像（結果カード）のレイアウト設定。
 * 画像は 横1080 × 縦1350 ピクセル。座標は「左上が (0, 0)」で、x は右へ、y は下へ増えます。
 * 数字を書き換えるだけで、位置・大きさ・色・表示/非表示を変えられます（プログラムの知識は不要です）。
 *   show   : true で表示、false で非表示
 *   x, y   : 位置（ピクセル）。文字は「y の線の上に乗る」ように描かれます（y は文字の下端あたり）
 *   align  : 'left'（x から右へ）／'center'（x を中心）／'right'（x で終わる）
 *   size   : 文字の大きさ（ピクセル）
 *   color  : 文字の色（'#ffffff' のような色コード）
 *   bold   : true で太字
 *   maxWidth : 文字が長いときに、この幅（ピクセル）に収まるよう自動で小さくする（省略可）
 * 縦（保存用）は SHARE_LAYOUT（1080×1350、背景 public/share/share-bg-portrait.jpg）、
 * 横（X 投稿用）は SHARE_LAYOUT_LANDSCAPE（1200×675、背景 public/share/share-bg-landscape.jpg）です。
 * 背景画像が無い・読み込めないときは、コードで描いた夜の球場の背景になります。
 * 詳しくは docs/share-image.md を見てください。
 */

export type Align = 'left' | 'center' | 'right';

export interface TextEl {
  show: boolean;
  x: number;
  y: number;
  align: Align;
  size: number;
  color: string;
  bold: boolean;
  /** 文字間（ピクセル）。省略は 0 */
  spacing?: number;
  /** この幅に収まるよう文字サイズを自動で縮める。省略可 */
  maxWidth?: number;
}

export interface ShareLayout {
  width: number;
  height: number;
  useBackgroundImage: boolean;
  backgroundPath: string;
  frame: { show: boolean };
  tagline: TextEl;
  logo: { show: boolean; x: number; y: number; size: number };
  teamName: TextEl;
  leagueName: TextEl;
  emblem: { show: boolean; x: number; y: number; radius: number };
  gmTitle: TextEl;
  headline: TextEl & { colorLose: string };
  mvp: TextEl;
  timeline: { show: boolean; y: number; xLeft: number; xRight: number; yearSize: number; rankSize: number; recordSize: number; reachSize: number; color: string; subColor: string; goldColor: string };
  titles: { show: boolean; x: number; y: number; width: number; lineHeight: number; max: number; headerShow: boolean; headerSize: number; headerColor: string; labelSize: number; labelColor: string; nameX: number; nameSize: number; nameColor: string; statSize: number; statColor: string };
  hashtag: TextEl;
  chronicle: TextEl;
}

export const SHARE_LAYOUT: ShareLayout = {
  /** 画像のサイズ（変えないでください） */
  width: 1080,
  height: 1350,

  /** 背景画像を使うか（true: 下の画像があれば使う。false: 常にコード製の背景） */
  useBackgroundImage: true,
  /** 背景画像の読み込み先（アプリからの相対パス） */
  backgroundPath: './share/share-bg-portrait.jpg',
  /** コード製の背景のときだけ描く金色の枠線 */
  frame: { show: true },

  /** キャッチコピー（画像の一番上の小さな文字） */
  tagline: { show: false, x: 540, y: 108, align: 'center', size: 26, color: '#aab6d8', bold: false },

  /** 球団ロゴ。x, y は左上の位置、size は縦横の大きさ（正方形） */
  logo: { show: true, x: 70, y: 385, size: 120 },

  /** 球団名（長いときは maxWidth に収まるよう縮みます） */
  teamName: { show: true, x: 620, y: 460, align: 'center', size: 70, color: '#ffffff', bold: true, spacing: 2, maxWidth: 600 },

  /** リーグ名（東リーグ／西リーグ） */
  leagueName: { show: true, x: 620, y: 502, align: 'center', size: 26, color: '#aab6d8', bold: false, spacing: 6 },

  /** GMランクの紋章（画像）。x, y は中心、radius × 3 が画像の一辺 */
  emblem: { show: true, x: 540, y: 585, radius: 82 },

  /** GMランクの称号（例：電撃再建の立役者） */
  gmTitle: { show: true, x: 540, y: 775, align: 'center', size: 44, color: '#ffffff', bold: true },

  /** 見出し（例：3年目で日本一！）。colorWin は日本一のとき、colorLose はそれ以外の色 */
  headline: { show: true, x: 540, y: 833, align: 'center', size: 48, color: '#ffd54a', bold: true, colorLose: '#ffb4ab' },

  /** MVP の表示（タイトル獲得者リストにも MVP が出るので、初期値は非表示） */
  mvp: { show: false, x: 540, y: 880, align: 'center', size: 36, color: '#ffd54a', bold: true },

  /** 年表（横一列のタイムライン）。y は線の高さ、xLeft〜xRight が線の左右の端 */
  timeline: { show: true, y: 910, xLeft: 130, xRight: 910, yearSize: 24, rankSize: 32, recordSize: 24, reachSize: 26, color: '#ffffff', subColor: '#c9d3f0', goldColor: '#ffd54a' },

  /**
   * タイトル獲得者のリスト（MVP・首位打者など。いなければ主力選手）。
   * x, y は見出しの左端と高さ、width は一覧の幅、lineHeight は行の間隔、max は最大人数。
   */
  titles: {
    show: true, x: 70, y: 1085, width: 800, lineHeight: 42, max: 3,
    headerShow: true, headerSize: 26, headerColor: '#ffd54a',
    labelSize: 24, labelColor: '#ffd54a', nameX: 190, nameSize: 30, nameColor: '#ffffff', statSize: 26, statColor: '#e6ecff',
  },

  /** ハッシュタグ */
  hashtag: { show: true, x: 540, y: 1270, align: 'center', size: 30, color: '#ffd54a', bold: true, spacing: 4 },

  /** 年表の一行まとめ（例：1年目 6位 → 2年目 4位 → …）。横画像用。縦では初期値は非表示 */
  chronicle: { show: false, x: 540, y: 1200, align: 'center', size: 24, color: '#c9d3f0', bold: false, maxWidth: 800 },
};


/**
 * 横画像（X 投稿用）1200×675 の配置。書式は縦と同じです。
 * 背景 public/share/share-bg-landscape.jpg の中央の夜空（およそ x 150〜1050, y 40〜540）に文字を置きます。
 * 右下のトロフィー（x 1070〜）と下部のグラウンドには重ねません。
 */
export const SHARE_LAYOUT_LANDSCAPE: ShareLayout = {
  width: 1200,
  height: 675,
  useBackgroundImage: true,
  backgroundPath: './share/share-bg-landscape.jpg',
  frame: { show: false },
  tagline: { show: false, x: 600, y: 60, align: 'center', size: 24, color: '#aab6d8', bold: false },
  logo: { show: true, x: 430, y: 70, size: 96 },
  teamName: { show: true, x: 550, y: 122, align: 'left', size: 56, color: '#ffffff', bold: true, spacing: 2, maxWidth: 470 },
  leagueName: { show: true, x: 552, y: 164, align: 'left', size: 24, color: '#aab6d8', bold: false, spacing: 4 },
  emblem: { show: true, x: 275, y: 255, radius: 110 },
  gmTitle: { show: true, x: 275, y: 500, align: 'center', size: 30, color: '#ffffff', bold: true, maxWidth: 260 },
  headline: { show: true, x: 430, y: 240, align: 'left', size: 50, color: '#ffd54a', bold: true, colorLose: '#ffb4ab', maxWidth: 600 },
  mvp: { show: false, x: 430, y: 280, align: 'left', size: 30, color: '#ffd54a', bold: true },
  timeline: { show: false, y: 470, xLeft: 450, xRight: 1000, yearSize: 20, rankSize: 26, recordSize: 20, reachSize: 22, color: '#ffffff', subColor: '#c9d3f0', goldColor: '#ffd54a' },
  titles: {
    show: true, x: 430, y: 295, width: 590, lineHeight: 44, max: 3,
    headerShow: true, headerSize: 22, headerColor: '#ffd54a',
    labelSize: 22, labelColor: '#ffd54a', nameX: 160, nameSize: 28, nameColor: '#ffffff', statSize: 24, statColor: '#e6ecff',
  },
  hashtag: { show: true, x: 1040, y: 48, align: 'right', size: 24, color: '#ffd54a', bold: true, spacing: 3 },
  chronicle: { show: true, x: 430, y: 500, align: 'left', size: 22, color: '#c9d3f0', bold: false, maxWidth: 600 },
};
