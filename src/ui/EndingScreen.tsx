import { useEffect, useState } from 'react';
import { OWNER } from '../data/balance';
import { LEAGUE_NAMES } from '../data/names';
import type { GameState } from '../sim/types';
import type { YearResult } from '../sim/year';
import { TeamLogo } from './TeamLogo';
import { RankEmblem, preloadRankImages } from './RankEmblem';
import { gmRank } from './gmRank';
import { renderResultCard, renderResultCardLandscape } from './shareImage';
import type { SeasonReach } from '../sim/types';
import { findPlayer, fmtAvg, playerLabel } from './format';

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

preloadRankImages();

interface Props { before: GameState; result: YearResult; onAgain: () => void }

export function buildShareText(before: GameState, result: YearResult): string {
  const st = result.state;
  const me = st.teams.find((t) => t.id === st.playerTeamId)!;
  const ev = result.evaluation;
  const mvpId = result.season.awards[me.league].mvp;
  const mvp = findPlayer(before.teams, mvpId);
  const mvpName = mvp ? playerLabel(mvp) : 'なし';
  const head =
    st.owner.status === 'cleared'
      ? `最下位球団を${ev.year}年目で日本一に！`
      : st.owner.status === 'fired'
        ? `${ev.year}年目で解任… 最終順位${ev.rank}位`
        : `${OWNER.maxYears}年で日本一に届かず…`;
  const gm = gmRank(st.owner);
  return `${head}
GMランク：${gm.grade} ${gm.title}
球団：${me.name}
MVP：${mvpName}
#オフで勝て`;
}

export function EndingScreen({ before, result, onAgain }: Props) {
  const st = result.state;
  const me = st.teams.find((t) => t.id === st.playerTeamId)!;
  const status = st.owner.status;
  const ev = result.evaluation;
  const gm = gmRank(st.owner);
  const title = status === 'cleared' ? `${ev.year}年目で日本一！` : status === 'fired' ? `${ev.year}年目に解任` : `${OWNER.maxYears}年で日本一に届かず`;

  const [imgUrl, setImgUrl] = useState<string | null>(null);
  const [imgMsg, setImgMsg] = useState<string | null>(null);
  useEffect(() => () => { if (imgUrl) URL.revokeObjectURL(imgUrl); }, [imgUrl]);
  const saveImage = async () => {
    try {
      const blob = await renderResultCard(before, result);
      const url = URL.createObjectURL(blob);
      setImgUrl(url);
      // ダウンロードを試す。制限された環境では下に表示した画像を長押しで保存する
      try {
        const a = document.createElement('a');
        a.href = url;
        a.download = 'ofu-de-kate.png';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setImgMsg('画像を保存しました。保存されない場合は、下の画像を長押ししてください。');
      } catch {
        setImgMsg('下の画像を長押しして保存してください。');
      }
    } catch {
      setImgMsg('画像を作成できませんでした。');
    }
  };

  // 横画像（X 投稿用）は、押したときに待たずに共有できるよう、画面を開いたときに先に作っておく
  const [wide, setWide] = useState<Blob | null>(null);
  useEffect(() => {
    let on = true;
    renderResultCardLandscape(before, result).then((b) => { if (on) setWide(b); }).catch(() => undefined);
    return () => { on = false; };
  }, [before, result]);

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

  /** Xで共有：横画像とツイート文を一緒に（共有シートが使えれば）。使えなければ、画像を保存して投稿画面を開く */
  const share = async () => {
    const text = buildShareText(before, result);
    let blob = wide;
    try {
      if (!blob) blob = await renderResultCardLandscape(before, result);
    } catch {
      blob = null;
    }
    if (blob) {
      const file = new File([blob], 'ofu-de-kate.png', { type: 'image/png' });
      try {
        if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], text });
          return;
        }
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return; // ユーザーがキャンセルしたとき
        // それ以外の失敗は、下の保存＋投稿画面にもどる
      }
      try {
        download(blob, 'ofu-de-kate-x.png');
        setImgMsg('画像を保存しました。投稿画面で画像を添付してください。');
      } catch {
        setImgMsg('画像を保存できませんでした。「結果を画像で保存」から保存してください。');
      }
    }
    window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  };

  return (
    <section className="screen tall">
      <div className="gm-rank" style={{ borderColor: gm.color }}>
        <RankEmblem grade={gm.grade} size={220} color={gm.color} />
        <div className="gm-title">{gm.title}</div>
        <div className="muted small">{gm.desc}</div>
      </div>
      <div className={`banner${status === 'cleared' ? ' win' : ' lose'}`}>{title}</div>
      <div className="muted row"><TeamLogo teamId={me.id} size={36} />{me.name} ／ {LEAGUE_NAMES[me.league]}</div>
      <div className="card">
        <strong>年表</strong>
        <div className="tbl-scroll">
          <table className="stat-table timeline">
            <thead><tr><th>年目</th><th>順位</th><th>勝-敗-分</th><th className="l">到達</th><th>目標</th></tr></thead>
            <tbody>
              {st.owner.history.map((h) => (
                <tr key={h.year}>
                  <td>{h.year}</td><td>{h.rank}位</td>
                  <td>{h.wins}-{h.losses}{h.ties > 0 ? `-${h.ties}` : ""}</td>
                  <td className="l nm">{REACH_SHORT[h.reached]}</td>
                  <td>{h.achieved ? "達成" : "未達"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {status === 'cleared' && <SeasonStats result={result} />}
      <div className="card">
        <button type="button" className="btn" onClick={saveImage}>画像を保存</button>
        {imgMsg && <div className="small" role="status">{imgMsg}</div>}
        {imgUrl && <a href={imgUrl} target="_blank" rel="noopener"><img src={imgUrl} alt="結果カード（長押しで保存）" className="result-img" /></a>}
      </div>
      <div className="sticky-bar">
        <button className="btn" onClick={onAgain}>もう一度</button>
        <button className="btn primary" onClick={share}>Xで共有</button>
      </div>
    </section>
  );
}
