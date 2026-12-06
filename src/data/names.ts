/** 架空の日本人風の姓・名（組み合わせ生成用）。実在選手との偶然の一致は避けきれないため、有名選手と一致しやすい組は後で除外リストを足せる。 */

export const FAMILY_NAMES: readonly string[] = [
  '佐倉', '青木', '森田', '高坂', '石渡', '三好', '堀内', '柴崎', '中条', '宮下',
  '浅野', '川端', '菅原', '岡部', '久保田', '大庭', '小野寺', '藤堂', '千葉', '戸田',
  '日向', '武居', '野村', '内海', '水野', '古賀', '榎本', '八木', '安達', '平林',
  '須藤', '北条', '梶原', '谷口', '松永', '原田', '白石', '長谷部', '本間', '篠崎',
  '遠山', '神谷', '井筒', '円城', '坂口', '桐山', '設楽', '堤', '早乙女', '真壁',
  '添田', '瀬戸', '田代', '土屋', '二宮', '羽田', '福士', '牧野', '箕輪', '吉岡',
];

export const GIVEN_NAMES: readonly string[] = [
  '翔', '大輔', '健太', '拓海', '隼人', '蓮', '悠真', '颯太', '陸', '誠',
  '晴人', '亮', '直樹', '康介', '悟', '航', '修平', '涼', '駿', '剛',
  '勇気', '賢治', '和也', '雄大', '光', '優斗', '慎吾', '龍之介', '圭', '孝太',
  '哲也', '裕介', '尚', '智也', '岳', '渉', '光輝', '匠', '祐樹', '朔',
  '凛太郎', '宗一郎', '俊', '耕平', '稜', '潤', '新', '築', '楓', '湊',
];

/** 固定の12球団（承認済み。並び順＝球団ID team-1..team-12。前半6が東リーグ、後半6が西リーグ） */
export const TEAM_DEFS: readonly { readonly city: string; readonly nickname: string; readonly league: 'east' | 'west' }[] = [
  { city: '水道橋', nickname: 'ビガーズ', league: 'east' },
  { city: '西宮', nickname: 'チーターズ', league: 'east' },
  { city: '名古屋', nickname: 'ワイバーンズ', league: 'east' },
  { city: '安芸', nickname: 'サーモンズ', league: 'east' },
  { city: '外苑', nickname: 'バードズ', league: 'east' },
  { city: '横浜', nickname: 'シースターズ', league: 'east' },
  { city: '博多', nickname: 'ファルコンズ', league: 'west' },
  { city: '所沢', nickname: 'ジャガーズ', league: 'west' },
  { city: '幕張', nickname: 'セイラーズ', league: 'west' },
  { city: '仙台', nickname: 'トンビーズ', league: 'west' },
  { city: '浪速', nickname: 'バイソンズ', league: 'west' },
  { city: '北広島', nickname: 'フォックス', league: 'west' },
];

/** リーグ表示名（実在リーグ名は使わない） */
export const LEAGUE_NAMES: Record<'east' | 'west', string> = { east: '東リーグ', west: '西リーグ' };
