import { useEffect, useRef, useState } from 'react';
import { OWNER } from '../data/balance';
import { LEAGUE_NAMES } from '../data/names';
import type { GameState } from '../sim/types';
import type { YearResult } from '../sim/year';
import { TeamLogo } from './TeamLogo';
import { gmRank } from './gmRank';
import { playSe, stopSe } from './sound';
import { prepareResultImages } from './shareCache';
import { prepareShareLink, shareLinkWithin } from './shareLink';
import type { SeasonReach } from '../sim/types';
import { fmtAvg, playerLabel } from './format';

const REACH_SHORT: Record<SeasonReach, string> = { missedPostseason: '圏外', csFirst: 'CS1次', csFinal: 'CS決勝', japanSeries: '日本S', champion: '日本一' };

const AWARD_NAMES: [string, string][] = [['mvp', 'MVP'], ['battingAvg', '首位打者'], ['homeRuns', '本塁打王'], ['rbi', '打点王'], ['steals', '盗塁王'], ['wins', '最多勝'], ['era', '防御率1位'], ['saves', 'セーブ王'], ['holds', '中継ぎ王']];

/** 日本一のシーズンの自球団の選手成績（一軍成績のある選手のみ） */
function SeasonStats({ result }: { result: YearResult }) {
  const [showAll, setShowAll] = useState(false);
  const st = result.state;
  const me = st.teams.find((t) => t.id === st.playerTeamId)!;
  const aw = result.season.awards[me.league] as unknown as Record<string, string | null>;
  const marks = (id: string) => AWARD_NAMES.filter(([k]) => aw[k] === id).map(([, l]) => l);
  const allBat = me.players.filter((p) => p.kind === 'batter' && result.season.batting[p.id]).sort((a, b) => (result.season.batting[b.id]!.ab - result.season.batting[a.id]!.ab));
  const allPit = me.players.filter((p) => p.kind === 'pitcher' && result.season.pitching[p.id]).sort((a, b) => (result.season.pitching[b.id]!.ip - result.season.pitching[a.id]!.ip));
  const top = <T extends { id: string }>(list: T[]) => (showAll ? list : list.filter((p, i) => i < 5 || marks(p.id).length > 0));
  const batters = top(allBat);
  const pitchers = top(allPit);
  const Name = ({ id, p }: { id: string; p: Parameters<typeof playerLabel>[0] }) => (
    <td className="l nm">{playerLabel(p)}{marks(id).length > 0 && <span className="star" title={marks(id).join('・')}>★</span>}</td>
  );
  return (
    <div className="card">
      <strong>{result.evaluation.year}年目 優勝シーズンの成績</strong>
      <div className="muted small">★ = MVP・タイトル獲得 ／ 野手（打席数の多い順{showAll ? '' : '・上位5人とタイトル獲得者'}）</div>
      <div>
        <table className="stat-table compact">
          <thead><tr><th className="l">選手</th><th>試合</th><th>打率</th><th>本</th><th>打点</th><th>盗塁</th></tr></thead>
          <tbody>
            {batters.map((p) => { const b = result.season.batting[p.id]!; return (
              <tr key={p.id}><Name id={p.id} p={p} /><td>{b.games}</td><td>{fmtAvg(b.avg)}</td><td>{b.hr}</td><td>{b.rbi}</td><td>{b.sb}</td></tr>
            ); })}
          </tbody>
        </table>
      </div>
      <div className="muted small">投手（投球回の多い順）</div>
      <div>
        <table className="stat-table compact">
          <thead><tr><th className="l">選手</th><th>登板</th><th>勝</th><th>敗</th><th>S</th><th>H</th><th>防御率</th><th>回</th></tr></thead>
          <tbody>
            {pitchers.map((p) => { const q = result.season.pitching[p.id]!; return (
              <tr key={p.id}><Name id={p.id} p={p} /><td>{q.games}</td><td>{q.wins}</td><td>{q.losses}</td><td>{q.saves}</td><td>{q.holds}</td><td>{q.era.toFixed(2)}</td><td>{q.ip.toFixed(1)}</td></tr>
            ); })}
          </tbody>
        </table>
      </div>
      <button type="button" className="btn" onClick={() => setShowAll(!showAll)}>{showAll ? '上位だけ表示' : '全選手を見る'}</button>
    </div>
  );
}

/** 結果待ちの音が鳴らせないとき（サウンドOFF・読み込めない）の、めくるまでの待ち時間（ms） */
const RESULT_REVEAL_MS = 1500;
/** 待機アニメを止めてからめくり始めるまでの間（ms）。止めるのと同時だと、めくる動きが出ない */
const FLIP_GAP_MS = 120;

/** 結果が振るわなかったとき（E・F・G）に出す、次回に役立つヒント */
const HINTS = [
  '開始時（1年目のオフ）の自由契約には、ケガで出場が少なかっただけの能力の高い選手がいる（★が目印）。',
  'FA は提示額を上げるほど来てくれやすい。複数年契約や起用の約束も効く。',
  '補強ポイント（赤）を埋める選手を優先すると勝ちやすい。',
  'ドラフトの「即戦力」は1年目から戦力に。「何かを持っている」「見るたびに上手くなる」と書かれた選手は化けることがある。',
  '自球団の FA 宣言選手は、希望額以上を出せば残留しやすい。',
  '戦力外で枠を空けて、予算を補強に回す。',
];

interface Props { before: GameState; result: YearResult; onAgain: () => void }

/** 投稿文に入れるゲームの URL。公開先は .env.production の VITE_SITE_URL（未設定なら Claude の Artifact の URL） */
export const SHARE_URL: string = import.meta.env.VITE_SITE_URL || 'https://claude.ai/artifact/C6YYf72Muav5uNkjdeAfZf';

/** スマホ・タブレットか（共有シートで X アプリに渡せる端末）。iPadOS は Mac として名乗るのでタッチ対応で見分ける */
function isMobileDevice(): boolean {
  const nav = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
  if (nav.userAgentData?.mobile) return true;
  const ua = navigator.userAgent;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

/** 投稿文。url は結果の共有リンク（あれば。無ければゲームの URL） */
export function buildShareText(_before: GameState, result: YearResult, url: string = SHARE_URL): string {
  const st = result.state;
  const me = st.teams.find((t) => t.id === st.playerTeamId)!;
  const ev = result.evaluation;
  const head =
    st.owner.status === 'cleared'
      ? `最下位球団を${ev.year}年目で日本一に！`
      : st.owner.status === 'fired'
        ? `${ev.year}年目で解任…`
        : `${OWNER.maxYears}年で日本一に届かず…`;
  const gm = gmRank(st.owner);
  return [
    `【オフで勝て！】${head}`,
    `GMランク：${gm.grade} ${gm.title}`,
    `球団：${me.name}`,
    '#オフで勝て #采配をしない野球ゲーム',
    url,
  ].join('\n');
}

export function EndingScreen({ before, result, onAgain }: Props) {
  const st = result.state;
  const me = st.teams.find((t) => t.id === st.playerTeamId)!;
  const gm = gmRank(st.owner);

  // 縦のシェア画像（画面の主役）。作り終わるまでは裏面を見せ、できたらめくる
  const [tall, setTall] = useState<{ blob: Blob; url: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [flipped, setFlipped] = useState(false);
  /** 待ち終わり（音が鳴り終わり、画像もできた）。ここで待機のゆらゆらを止め、少し後にめくる */
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    let on = true;
    let url: string | null = null;
    setTall(null); setFailed(false); setFlipped(false); setSettled(false);
    // 結果待ちの音を最後まで鳴らしてから、結果の音と一緒にめくる（画像の生成がそれより遅ければ生成完了まで待つ）。
    // 音が出ないとき（OFF・読み込み失敗）は RESULT_REVEAL_MS 待つ
    const waitP = playSe('result-wait').then((len) => new Promise<void>((r) => window.setTimeout(r, len > 0 ? len * 1000 : RESULT_REVEAL_MS)));
    const readyP = prepareResultImages(before, result).tall.then((blob) => {
      if (!on) return;
      url = URL.createObjectURL(blob);
      setTall({ blob, url });
    });
    Promise.all([readyP, waitP])
      .then(() => {
        if (!on) return;
        // 待機中のゆらゆら（アニメーション）を止めるのと同じ瞬間にめくると、めくりの動きが出ずに一瞬で切り替わるので、少し間を空ける
        setSettled(true);
        window.setTimeout(() => {
          if (!on) return;
          setFlipped(true); stopSe('result-wait'); void playSe('result');
        }, FLIP_GAP_MS);
      })
      .catch(() => { if (on) { setFailed(true); stopSe('result-wait'); } });
    return () => { on = false; stopSe('result-wait'); if (url) URL.revokeObjectURL(url); };
  }, [before, result]);

  const [msg, setMsg] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [hint, setHint] = useState(false);
  const toastTimer = useRef<number | undefined>(undefined);
  /** 数秒だけ出すお知らせ */
  const toast = (m: string, ms = 2000) => { setMsg(m); window.clearTimeout(toastTimer.current); toastTimer.current = window.setTimeout(() => setMsg(null), ms); };
  // 詳細を開いている間は、後ろの画面をスクロールさせない。Esc でも閉じる
  useEffect(() => {
    if (!open && !hint) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); setHint(false); } };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey); };
  }, [open, hint]);

  const download = (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  const saveImage = async () => {
    try {
      const blob = tall?.blob ?? (await prepareResultImages(before, result).tall);
      download(blob, 'result.png');
      toast('画像を保存しました。保存されない場合は、画像を長押ししてください。');
    } catch {
      setMsg('画像を作成できませんでした。');
    }
  };

  // 横画像（X 投稿用）は、押したときに待たずに共有できるよう、画面を開いたときに先に作っておく
  const [wide, setWide] = useState<Blob | null>(null);
  useEffect(() => {
    let on = true;
    prepareResultImages(before, result).wide.then((b) => { if (on) setWide(b); }).catch(() => undefined);
    // 結果の共有リンク（貼るとこの結果の横画像がカードに出る）も先に作っておく
    void prepareShareLink(before, result, SHARE_URL);
    return () => { on = false; };
  }, [before, result]);

  /**
   * Xで共有（スマホでは「X・LINEで共有」：共有シートから LINE なども選べる）。
   * スマホ：共有シートで横画像とツイート文を一緒に渡す（X アプリを選べば画像付きで投稿できる）。
   * PC：X の投稿画面を開く（共有リンクのカードに結果画像が出る）。共有リンクが無いときは画像をコピー／保存して貼ってもらう。
   * PC の共有シート（Windows の共有ウィンドウなど）は X に投稿できないので使わない。
   */
  const share = async () => {
    const intent = (t: string) => `https://twitter.com/intent/tweet?text=${encodeURIComponent(t)}`;
    // PC：ポップアップがブロックされないよう、押した瞬間に投稿画面用のタブを開いておき、文ができたら移る
    const mobile = isMobileDevice();
    const tab = mobile ? null : window.open('', '_blank');
    if (tab) tab.opener = null;
    const openIntent = (t: string) => { if (tab) tab.location.href = intent(t); else window.open(intent(t), '_blank', 'noopener'); };
    const link = await shareLinkWithin(prepareShareLink(before, result, SHARE_URL));
    const text = buildShareText(before, result, link ?? SHARE_URL);
    if (!mobile && link) { openIntent(text); return; }
    let blob = wide;
    try {
      if (!blob) blob = await prepareResultImages(before, result).wide;
    } catch {
      blob = null;
    }
    if (blob) {
      const file = new File([blob], 'result.png', { type: 'image/png' });
      // (a) スマホで共有シートが使えれば、横画像と文を一緒に渡す
      try {
        if (mobile && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], text });
          return;
        }
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return; // ユーザーがキャンセルしたとき
        // 埋め込み表示などで拒否されたときは、次の手段へ
      }
      // 共有リンクがあれば、投稿のカードに結果画像が出るので、画像のコピー・保存はしない
      if (link) { openIntent(text); return; }
      // (b) 画像をクリップボードにコピーして、投稿画面で貼り付けてもらう
      let copied = false;
      try {
        if (navigator.clipboard && typeof ClipboardItem !== 'undefined') {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          copied = true;
          toast('画像をコピーしました。投稿欄に貼り付けてください（Ctrl+V／長押しで貼り付け）。');
        }
      } catch { /* 次の手段へ */ }
      // (c) どちらも使えなければ、画像を保存して添付してもらう
      if (!copied) {
        try {
          download(blob, 'result.png');
          toast('画像を保存しました。保存した画像を投稿画面で添付してください。');
        } catch {
          toast('画像を保存できませんでした。「画像を保存」から保存してください。');
        }
      }
    }
    openIntent(text);
  };

  return (
    <section className="screen tall end-screen list-screen">
      <div className="end-stage">
      <div className={`flip-wrap${flipped ? ' flipped' : ''}${settled ? '' : ' waiting'}${failed ? ' failed' : ''}`}>
        <div className="flip-inner">
          <div className="flip-face flip-back" aria-hidden={flipped}>
            <div className="flip-back-in">
              <div className="flip-back-sub">球団フロント経営シミュレーション</div>
              <div className="flip-back-title">オフで勝て！</div>
              {failed && <div className="flip-back-note" role="status">画像を作れませんでした</div>}
            </div>
          </div>
          <div className="flip-face flip-front">
            {tall && <img src={tall.url} alt={`結果カード：${gm.grade} ${gm.title}（長押しで保存）`} className="flip-img" />}
          </div>
        </div>
      </div>
      </div>
      <div className="end-actions">
        <button type="button" className="btn primary" onClick={share}>{isMobileDevice() ? 'X・LINEで共有' : 'Xで共有'}</button>
        <button type="button" className="btn" onClick={saveImage} disabled={failed}>画像を保存</button>
        <button type="button" className="btn" aria-haspopup="dialog" onClick={() => setOpen(true)}>詳細</button>
      </div>
      {msg && <div className="end-toast small" role="status">{msg}</div>}
      {hint && (
        <div className="overlay" role="dialog" aria-label="ヒント" onClick={() => setHint(false)}>
          <div className="detail-modal" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="popup-close btn" aria-label="閉じる" onClick={() => setHint(false)}>×</button>
            <div className="detail-body">
              <strong className="detail-title">ヒント</strong>
              <ul className="small hint-list">
                {HINTS.map((h) => <li key={h}>{h}</li>)}
              </ul>
            </div>
          </div>
        </div>
      )}
      {open && (
        <div className="overlay" role="dialog" aria-label="詳細" onClick={() => setOpen(false)}>
          <div className="detail-modal" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="popup-close btn" aria-label="閉じる" onClick={() => setOpen(false)}>×</button>
            <div className="detail-body">
              <strong className="detail-title">詳細</strong>
          <div className="muted row"><TeamLogo teamId={me.id} size={36} />{me.name} ／ {LEAGUE_NAMES[me.league]}</div>
          <div className="muted small">GMランク：{gm.grade} {gm.title}（{gm.desc}）</div>
          <div className="card">
            <strong>年表</strong>
            <div className="tbl-scroll">
              <table className="stat-table timeline">
                <thead><tr><th>年</th><th>順位</th><th>勝-敗-分</th><th className="l">到達</th><th>目標</th></tr></thead>
                <tbody>
                  {st.owner.history.map((h) => (
                    <tr key={h.year}>
                      <td className="nm">{h.year}年目</td><td>{h.rank}位</td>
                      <td>{h.wins}-{h.losses}{h.ties > 0 ? `-${h.ties}` : ''}</td>
                      <td className="l nm">{REACH_SHORT[h.reached]}</td>
                      <td>{h.achieved ? '達成' : '未達'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          {st.owner.status === 'cleared' && <SeasonStats result={result} />}
            </div>
          </div>
        </div>
      )}
      <div className="sticky-bar">
        {['E', 'F', 'G'].includes(gm.grade) && <button type="button" className="btn grow" aria-haspopup="dialog" onClick={() => setHint(true)}>ヒント</button>}
        <button className="btn grow" onClick={onAgain}>もう一度</button>
      </div>
      <p className="end-credit">音楽：魔王魂 ／ 効果音：効果音ラボ、音ロジック</p>
    </section>
  );
}
