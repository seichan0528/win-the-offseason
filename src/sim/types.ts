/** ドメイン型。 */

export type Rank = 'S' | 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';

/** 選手の出身区分（ドラフト候補の区分 + プロ在籍） */
export type AgeOrigin = 'highschool' | 'university' | 'corporate' | 'independent' | 'pro';

export type GrowthType = 'early' | 'normal' | 'late';

/** 向上心 / お金重視 / チーム愛 / 標準 */
export type Personality = 'ambitious' | 'money' | 'loyal' | 'balanced';

/** 支配下（70人枠に数える）/ 育成（枠外、年俸が安い。支配下登録しないと一軍に出られない） */
export type Squad = 'regular' | 'development';

export type PitcherRole = 'starter' | 'reliever' | 'closer';

/** 伸びしろの偏り */
export type BatterArchetype = 'power' | 'contact' | 'speedster' | 'defender' | 'balanced';
export type PitcherArchetype = 'fastball' | 'finesse' | 'balanced';

export type BatterPosition = 'C' | '1B' | '2B' | '3B' | 'SS' | 'LF' | 'CF' | 'RF';
export type Position = BatterPosition | 'P';

/** ドラフト候補の階層：SS=数年に1人の超大物、S=即戦力、A=数年で一軍の可能性、B=素材型（伸びしろ大）、C=育成レベル */
export type DraftTier = 'SS' | 'S' | 'A' | 'B' | 'C';

/** 能力値は 1〜100 の整数 */
export interface BatterAbilities {
  contact: number;
  power: number;
  speed: number;
  defense: number;
  arm: number;
}

export interface PitcherAbilities {
  velocity: number;
  control: number;
  breaking: number;
  stamina: number;
}

export interface PlayerName {
  family: string;
  given: string;
}

export interface Contract {
  /** 年俸（万円） */
  salary: number;
  /** 残り契約年数。0 は契約満了（契約更改の対象） */
  yearsLeft: number;
}

export interface FaRights {
  /** 通算一軍登録日数 */
  serviceDays: number;
  /** FA権取得済みか */
  acquired: boolean;
}

interface PlayerBase {
  id: string;
  name: PlayerName;
  age: number;
  origin: AgeOrigin;
  growthType: GrowthType;
  personality: Personality;
  squad: Squad;
  contract: Contract;
  faRights: FaRights;
  /** 覚醒の素質（隠れた潜在総合力。表には出さない。UI・スカウト評・AI の指名評価は使わない）。覚醒すると潜在がこの値まで上がる */
  hiddenCeiling?: number;
  /** 覚醒した年度（state.year。覚醒済みなら素質は使い切り） */
  awakenedYear?: number;
  /** ドラフトの指名巡（1位=1。育成は育成の巡） */
  draftRound?: number;
  /** ドラフトでの指名区分（支配下指名 / 育成指名） */
  draftedAs?: Squad;
  /** 短期決戦（CS・日本シリーズ）の経験値（未設定は0。移籍しても残る）。球団の経験は一軍メンバーの平均（experience.ts） */
  postseasonExp?: number;
  /** 他球団へ流出した履歴（元所属。FA移籍・トレードで出ていった選手。formerStarsOf で参照） */
  departedFrom?: { teamId: string; year: number; reason: 'fa' | 'trade' };
  /** モチベーション 0〜100（保留や減俸で低下。FA宣言確率・更改受諾ラインに影響） */
  morale: number;
  /** 現在の球団での在籍年数（功労者の判定用。移籍・新人入団で0） */
  yearsWithTeam: number;
  /** プロ何年目（ドラフト入団1年目のシーズンが1。advanceYear で+1。移籍・自由契約でも継続。yearsWithTeam とは別） */
  proYears: number;
  /** キャリアハイ（過去のシーズンの一軍成績のベスト。career.ts）。未設定は記録なし */
  /** ドラフト候補の「原石」（現在は低いが潜在を引き上げた素材型。スカウト評が素材を褒める文言になる）。draft.ts */
  gem?: true;
  /** 原石のうち、スカウト評に「何かを持っている」と書かれる候補（潜在ランクの分布が良い。DRAFT.gem.specialWeights）。draft.ts */
  special?: true;
  /** 「見るたびに上手くなる」候補（入団後すぐ上達。成長倍率 GROWTH.quickStudyMult。スカウト評の同文言と必ず一致）。draft.ts */
  quickStudy?: true;
  careerHigh?: CareerHigh;
  /** 直近の一軍成績（最大3件、新しい順。一軍で成績が残ったシーズンのみ）。career.ts の recentFirstTeamLines で直近3年に絞って読む。自由契約の★判定などに使う */
  recentFirst?: { year: number; line: BattingLine | PitchingLine }[];
  /** 二軍のキャリアハイ（二軍成績のベストシーズン。一軍のキャリアハイがない選手の代わりに表示する）。career.ts */
  farmCareerHigh?: CareerHigh;
  /** ドラフト候補の真の階層（SS/S/A/B/C）。スカウト未実装のため UI ではぼかして表示する。候補以外は undefined */
  draftTier?: DraftTier;
  /** ドラフト入団した年度（state.year）。新人保護の判定用。開始時の選手・移籍者は undefined */
  draftYear?: number;
}

export interface Batter extends PlayerBase {
  kind: 'batter';
  position: BatterPosition;
  abilities: BatterAbilities;
  /** 能力別の真の潜在値（1〜100）。表示上の幅はスカウト側で扱う。総合は calcPotentialOverall */
  potential: BatterAbilities;
  archetype: BatterArchetype;
  /** 自動コンバート（convert.ts）。year=行った年度（再コンバートの間隔判定に使う）、defensePenalty=初年度に下げた守備（翌シーズン開始時に戻す。0なら戻し済み） */
  converted?: { year: number; defensePenalty: number };
}

export interface Pitcher extends PlayerBase {
  kind: 'pitcher';
  position: 'P';
  abilities: PitcherAbilities;
  potential: PitcherAbilities;
  archetype: PitcherArchetype;
  pitcherRole: PitcherRole;
}

export type Player = Batter | Pitcher;

/** 開始前の球団史の1年分（year は 1年目より前：-1, 0） */
export interface PreHistoryEntry {
  year: number;
  rank: number;
  wins: number;
  losses: number;
  champion: boolean;
  note: string;
}

/** 1年の流れの段階 */
export type OffseasonPhase = 'summary' | 'draft' | 'release' | 'fa' | 'contracts' | 'ready';

export type LeagueId = 'east' | 'west';

/** 違約金（契約が残っている選手を戦力外にした分）。残り契約年数ぶんの年俸を一括で、翌シーズンの使える予算から引く（今季分は含まない） */
export interface DeadMoney {
  playerId: string;
  name: PlayerName;
  /** 控除額（万円）＝年俸 × 残り契約年数 × CONTRACTS.releasePenaltyRatio（一括） */
  annual: number;
  /** 控除が続くシーズン数（一括なので 1。シーズンを終えるごとに-1し、0で消える） */
  yearsLeft: number;
  /** 切ったオフの年度（state.year。今オフに発生した違約金の判定用） */
  releasedYear: number;
}

export interface Team {
  id: string;
  /** 例：港町シーガルズ */
  name: string;
  city: string;
  nickname: string;
  league: LeagueId;
  /** 年俸予算（万円） */
  budget: number;
  /** 人気 0〜100 */
  popularity: number;
  /** 支配下 + 育成 */
  players: Player[];
  /** 違約金（翌シーズンの予算から一括で引く。実際に使える予算は constraints.teamBudget） */
  deadMoney: DeadMoney[];
}

export interface GameState {
  seed: string;
  /** 1始まりのシーズン */
  year: number;
  teams: Team[];
  playerTeamId: string;
  /** 乱数状態（保存対象） */
  rng: { s: number };
  /** 次に採番する選手ID番号 */
  nextPlayerId: number;
  /** 自由契約選手プール（戦力外・契約満了で未契約の選手） */
  freeAgentPool: PoolEntry[];
  /** 直近シーズンの個人成績（開始前は year=0 で空）。一軍出場なしの選手は含まれない */
  lastSeasonStats: SeasonStats;
  /**
   * 直近シーズンの最終順位表（開始時は生成した「前年」の順位表。ウェーバー順・オーナー評価の前年比に使う）。
   * playSeason が終わるたびに今季の final に更新される
   */
  lastSeasonRecords: StandingRow[];
  /**
   * 1年の流れの段階（開始時も同じ流れ）：
   *   'summary'（シーズンのまとめ。startGame 直後・playSeason 後）→ 'draft'（ドラフト。advanceToDraft 後）
   *   → 'release'（戦力外。finishDraft 後）→ 'fa'（FA＋自由契約。finishRelease 後。openFaMarket で市場を開く）
   *   → 'contracts'（契約更改。finishFaPhase 後）→ 'ready'（次のシーズンへ進める。finishOffseason 後）。
   * playSeason は 'ready' から呼ぶ（強制はしない）。
   */
  phase: OffseasonPhase;
  /** 開始前の球団史（year -1=2年前の日本一、0=前年の最下位）。シーズンのまとめ・負けた原因の分析で「優勝 → 主力流出 → 最下位」の流れを示す */
  preHistory: PreHistoryEntry[];
  /** オーナー評価・ゲーム進行状態 */
  owner: OwnerState;
  /** 開催中のFA市場（なければ null） */
  fa: FaMarket | null;
}

/** ---- シーズン結果 ---- */

export interface BattingLine {
  games: number;
  ab: number;
  hits: number;
  hr: number;
  rbi: number;
  sb: number;
  /** hits / ab */
  avg: number;
}

export interface PitchingLine {
  games: number;
  gamesStarted: number;
  /** 投球回（実数を小数1桁に丸めた値。野球表記の 150.1 などではない） */
  ip: number;
  wins: number;
  losses: number;
  saves: number;
  /** ホールド（主に中継ぎ。先発は0） */
  holds: number;
  era: number;
}

export interface StandingRow {
  teamId: string;
  league: LeagueId;
  wins: number;
  losses: number;
  /** 引き分け（NPB 程度：1球団あたり年0〜5試合ほど）。表示は「勝-敗-分」 */
  ties: number;
  /** 消化試合数（勝＋敗＋分。シーズン終了時は143） */
  games: number;
  /** 勝率＝勝 ÷（勝＋敗）。引き分けは含めない */
  pct: number;
  /** リーグ内順位（1始まり） */
  rank: number;
  /** 首位との差＝（勝ち数差＋負け数差）÷2（引き分けは数えないので .5 刻み） */
  gamesBehind: number;
}

export interface LeagueAwards {
  mvp: string | null;
  battingAvg: string | null;
  homeRuns: string | null;
  rbi: string | null;
  steals: string | null;
  wins: string | null;
  era: string | null;
  saves: string | null;
  /** 最優秀中継ぎ（最多ホールド） */
  holds: string | null;
}

export interface SeasonResult {
  year: number;
  /** 月ごと（4月〜）の累計順位表。最終月が最終順位 */
  monthly: StandingRow[][];
  final: StandingRow[];
  /** 一軍選手の個人成績（playerId → 成績） */
  batting: Record<string, BattingLine>;
  pitching: Record<string, PitchingLine>;
  /** 二軍成績（一軍出場がない／少ない選手。育成を含む）。表彰・FA登録日数・オーナー評価には使わない */
  farmBatting: Record<string, BattingLine>;
  farmPitching: Record<string, PitchingLine>;
  /** 出場がなかった選手の理由（SeasonStats.absences と同じ） */
  absences: Record<string, Absence>;
  awards: Record<LeagueId, LeagueAwards>;
  /** チームの戦力値（teamId → 戦力） */
  strength: Record<string, number>;
}

export interface SeriesResult {
  teamA: string;
  teamB: string;
  /** 短期決戦の経験の差で teamA の1試合の勝率に加わった補正（経験なし・ペナントでは省略または0） */
  experienceEdge?: number;
  winsA: number;
  winsB: number;
  winner: string;
}

export interface PostseasonResult {
  year: number;
  /** リーグ別 CS 進出（順位順） */
  csTeams: Record<LeagueId, string[]>;
  firstStage: Record<LeagueId, SeriesResult>;
  finalStage: Record<LeagueId, SeriesResult>;
  japanSeries: SeriesResult;
  champion: string;
  /** 出場球団の短期決戦の経験値（試合前。teamId → 値）。UI 表示・分析用 */
  experience?: Record<string, number>;
}

/** 自由契約選手プールの1人分 */
export interface PoolEntry {
  /** 契約年数は0。年齢・能力は自由契約になった時点のまま（プール内では成長・衰えしない） */
  player: Player;
  fromTeamId: string;
  /** 自由契約になった年度（シーズン年度） */
  releasedYear: number;
  /** 経過したオフ数（上限を超えると引退扱いで消える） */
  offseasons: number;
  /** 獲得評価値（AIの獲得判断用。自由契約時に算出） */
  score: number;
}

/** 年度別の個人成績（playerId → 成績）。一軍出場なし（育成・二軍）の選手はキーがない */
/** キャリアハイ（過去のシーズンの一軍成績のベスト） */
export interface CareerHigh {
  /** そのシーズンの年度（開始前の過去は 0 以下） */
  year: number;
  kind: 'batter' | 'pitcher';
  /** 打者は BattingLine、投手は PitchingLine */
  line: BattingLine | PitchingLine;
}

/** 出場しなかった理由 */
export interface Absence {
  kind: 'injury' | 'development_noplay';
  /** 表示用（例：右肘のけが / 出場無し） */
  label: string;
  /** 故障の部位（injury のとき） */
  part?: string;
  /** true：出場が極端に少ない（自由契約プールのランクA・B・Sの選手：一軍10試合未満など）。false／省略：出場なし */
  limited?: boolean;
}

export interface SeasonStats {
  /** シーズン年度。開始前（成績なし）は 0 */
  year: number;
  batting: Record<string, BattingLine>;
  pitching: Record<string, PitchingLine>;
  /** 二軍成績（SeasonResult.farmBatting / farmPitching と同じ） */
  farmBatting: Record<string, BattingLine>;
  farmPitching: Record<string, PitchingLine>;
  /** 前年に出場がなかった選手の理由（一軍・二軍とも成績がない選手のうち、故障・育成で出場機会なし）。入団前（新人）は含まない（absenceReason が補う） */
  absences?: Record<string, Absence>;
  /** 各リーグの MVP の選手ID（契約更改の査定用。開始時は省略） */
  mvp?: string[];
}

/** UI向け：選手1人の直近シーズン成績の1行。野手・投手で判別。level で一軍／二軍を区別 */
export type PlayerSeasonLine =
  | ({ kind: 'batter'; year: number; level: 'first' | 'farm' } & BattingLine)
  | ({ kind: 'pitcher'; year: number; level: 'first' | 'farm' } & PitchingLine);

/** UI向け：選手1人の直近シーズン成績（一軍・二軍。どちらもなければ両方 null） */
export interface PlayerSeasonStats {
  first: PlayerSeasonLine | null;
  farm: PlayerSeasonLine | null;
}

/** ---- オーナー評価 ---- */

export type OwnerGoalKind = 'maxDebt' | 'rank' | 'cs' | 'csFinal' | 'japanSeries' | 'improve' | 'champion';
export type GameStatus = 'playing' | 'cleared' | 'fired' | 'timeUp';
/** そのシーズンで到達した段階 */
export type SeasonReach = 'missedPostseason' | 'csFirst' | 'csFinal' | 'japanSeries' | 'champion';

export interface OwnerGoal {
  year: number;
  kind: OwnerGoalKind;
  /** maxDebt: 許容する借金数 / rank: 順位 / それ以外は 0（improve は前年より勝率向上、champion は日本一） */
  value: number;
  /** 表示用（例：借金25以内） */
  text: string;
}

export interface OwnerEvaluation {
  year: number;
  goal: OwnerGoal;
  achieved: boolean;
  /** 評価コメント用の材料 */
  rank: number;
  wins: number;
  losses: number;
  /** 引き分け（勝敗の表示用。借金＝敗−勝には含めない） */
  ties: number;
  pct: number;
  /** 借金（負け越し数。貯金なら負の値） */
  debt: number;
  reached: SeasonReach;
  /** 目標との差。maxDebt: 借金-許容（正=未達） / rank: 順位-目標順位 / ステージ目標: 必要段階 - 到達段階（正=未達） */
  goalGap: number;
  champion: boolean;
  /** この評価の結果（ゲーム状態） */
  statusAfter: GameStatus;
  /** 評価後の連続未達数 */
  consecutiveMisses: number;
  /** 前年（開始年は生成された前年成績）の勝利数・順位 */
  prevWins: number;
  prevRank: number;
  /** 勝利数の前年比（+は向上）と順位の向上幅（+は上昇） */
  winsDelta: number;
  rankDelta: number;
  /** 目標未達だが成績が大幅に向上しているため連続未達に数えず続投（UI表示用） */
  retainedByImprovement: boolean;
  /** 警告（未達1回目で解任ではない） */
  warning: boolean;
}

export interface FinanceReport {
  year: number;
  /** 収入の内訳（万円） */
  gate: number;
  goods: number;
  broadcast: number;
  /** スポンサー収入（人気連動・勝敗の影響小） */
  sponsor: number;
  /** 飲食・球場内売上（観客動員＝入場料に連動） */
  concessions: number;
  /** ファンクラブ会費（人気連動） */
  fanClub: number;
  postseason: number;
  total: number;
  budgetBefore: number;
  budgetAfter: number;
  popularityBefore: number;
  popularityAfter: number;
}

export interface OwnerState {
  status: GameStatus;
  /** 今年（state.year）のオーナー目標。年初に表示する */
  goal: OwnerGoal;
  consecutiveMisses: number;
  /** 直近評価が警告（未達1回目）か */
  warning: boolean;
  history: OwnerEvaluation[];
  finance: FinanceReport[];
}

/** ---- FA ---- */

export type FaPromise = 'none' | 'starter';

export interface FaAsk {
  salary: number;
  years: number;
}

export interface FaOffer {
  teamId: string;
  playerId: string;
  salary: number;
  years: number;
  /** 起用の約束（starter=レギュラー保証） */
  promise: FaPromise;
}

export interface FaEntry {
  /** 契約年数0、FA権取得済み。市場にいる間は球団に所属しない */
  player: Player;
  fromTeamId: string;
  ask: FaAsk;
  /** 獲得評価値（keepScore） */
  score: number;
}

export interface FaMarket {
  year: number;
  entries: FaEntry[];
  offers: FaOffer[];
  /** 市場開始時の球団戦力（teamId → 戦力）。選手の移籍先評価に使う */
  strength: Record<string, number>;
}

export interface FaSigning {
  teamId: string;
  playerId: string;
  salary: number;
  years: number;
  promise: FaPromise;
  /** 元球団への残留か */
  retained: boolean;
}
