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
 * 背景画像は public/share/share-bg.png（1080×1350）を置くと使われます。無ければコードで描いた夜の球場の背景です。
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

export const SHARE_LAYOUT = {
  /** 画像のサイズ（変えないでください） */
  width: 1080,
  height: 1350,

  /** 背景画像を使うか（true: public/share/share-bg.png があれば使う。false: 常にコード製の背景） */
  useBackgroundImage: true,
  /** 背景画像の読み込み先（アプリからの相対パス） */
  backgroundPath: './share/share-bg.png',
  /** コード製の背景のときだけ描く金色の枠線 */
  frame: { show: true },

  /** キャッチコピー（画像の一番上の小さな文字） */
  tagline: { show: true, x: 540, y: 108, align: 'center', size: 26, color: '#aab6d8', bold: false } satisfies TextEl,

  /** 球団ロゴ。x, y は左上の位置、size は縦横の大きさ（正方形） */
  logo: { show: true, x: 90, y: 105, size: 120 },

  /** 球団名（長いときは maxWidth に収まるよう縮みます） */
  teamName: { show: true, x: 620, y: 205, align: 'center', size: 88, color: '#ffffff', bold: true, spacing: 2, maxWidth: 740 } satisfies TextEl,

  /** リーグ名（東リーグ／西リーグ） */
  leagueName: { show: true, x: 620, y: 252, align: 'center', size: 28, color: '#aab6d8', bold: false, spacing: 6 } satisfies TextEl,

  /** GMランクのエンブレム。x, y は中心、radius は大きさ（外径） */
  emblem: { show: true, x: 540, y: 430, radius: 112 },

  /** GMランクの称号（例：電撃再建の立役者） */
  gmTitle: { show: true, x: 540, y: 700, align: 'center', size: 52, color: '#ffffff', bold: true } satisfies TextEl,

  /** 見出し（例：3年目で日本一！）。colorWin は日本一のとき、colorLose はそれ以外の色 */
  headline: { show: true, x: 540, y: 770, align: 'center', size: 56, color: '#ffd54a', bold: true, colorLose: '#ffb4ab' } satisfies TextEl & { colorLose: string },

  /** MVP の表示（タイトル獲得者リストにも MVP が出るので、初期値は非表示） */
  mvp: { show: false, x: 540, y: 830, align: 'center', size: 36, color: '#ffd54a', bold: true } satisfies TextEl,

  /** 年表（横一列のタイムライン）。y は線の高さ、xLeft〜xRight が線の左右の端 */
  timeline: { show: true, y: 905, xLeft: 130, xRight: 950, yearSize: 26, rankSize: 36, recordSize: 26, reachSize: 28, color: '#ffffff', subColor: '#c9d3f0', goldColor: '#ffd54a' },

  /**
   * タイトル獲得者のリスト（MVP・首位打者など。いなければ主力選手）。
   * x, y は見出しの左端と高さ、width は一覧の幅、lineHeight は行の間隔、max は最大人数。
   */
  titles: {
    show: true, x: 90, y: 1100, width: 900, lineHeight: 50, max: 4,
    headerShow: true, headerSize: 26, headerColor: '#ffd54a',
    labelSize: 26, labelColor: '#ffd54a', nameX: 200, nameSize: 34, nameColor: '#ffffff', statSize: 30, statColor: '#e6ecff',
  },

  /** ハッシュタグ */
  hashtag: { show: true, x: 540, y: 1280, align: 'center', size: 36, color: '#ffd54a', bold: true, spacing: 4 } satisfies TextEl,
};

export type ShareLayout = typeof SHARE_LAYOUT;
