import { useEffect, useMemo, useState } from 'react';
import { TEAM_DEFS } from '../data/names';
import { EndingScreen } from './EndingScreen';
import { GM_RANKS, type GmRankKey } from './gmRank';
import { PREVIEW_KEYS, applyRankKey, simulatePreview } from './previewData';
import { newSeed } from './seed';
import { renderResultCard, renderResultCardLandscape } from './shareImage';

/** 確認用プレビュー：開発中（npm run dev）に ?preview=ending で開く。公開版では開けない。通常のプレイには影響しない */
export function PreviewEnding({ onClose }: { onClose: () => void }) {
  const [seed, setSeed] = useState(() => newSeed());
  const [teamId, setTeamId] = useState('team-8');
  const [key, setKey] = useState<GmRankKey>('win3');
  const [img, setImg] = useState<string | null>(null);
  const [imgWide, setImgWide] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const data = useMemo(() => {
    try {
      const sim = simulatePreview(seed, teamId);
      return { before: sim.before, result: applyRankKey(sim.result, key), error: null as string | null };
    } catch (e) {
      return { before: null, result: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [seed, teamId, key]);
  useEffect(() => () => { if (img) URL.revokeObjectURL(img); }, [img]);
  useEffect(() => () => { if (imgWide) URL.revokeObjectURL(imgWide); }, [imgWide]);

  const gen = async () => {
    if (!data.before || !data.result) return;
    setBusy(true); setErr(null);
    try {
      setImg(URL.createObjectURL(await renderResultCard(data.before, data.result)));
      setImgWide(URL.createObjectURL(await renderResultCardLandscape(data.before, data.result)));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="card preview-panel">
        <strong>プレビュー（確認用）</strong>
        <label className="sort">球団
          <select value={teamId} onChange={(e) => setTeamId(e.target.value)}>
            {TEAM_DEFS.map((t, i) => <option key={i} value={`team-${i + 1}`}>{t.city}{t.nickname}</option>)}
          </select>
        </label>
        <label className="sort">GMランク
          <select value={key} onChange={(e) => setKey(e.target.value as GmRankKey)}>
            {PREVIEW_KEYS.map((k) => <option key={k} value={k}>{GM_RANKS[k].grade} {GM_RANKS[k].title}</option>)}
          </select>
        </label>
        <div className="row">
          <button type="button" className="btn grow" onClick={() => { setSeed(newSeed()); setImg(null); setImgWide(null); }}>別の結果で試す</button>
          <button type="button" className="btn primary grow" disabled={busy || !data.result} onClick={gen}>{busy ? '生成中…' : '画像を生成'}</button>
          <button type="button" className="btn" onClick={onClose}>閉じる</button>
        </div>
        {(err || data.error) && <div className="over small" role="alert">{err ?? data.error}</div>}
        {img && <img src={img} alt="生成したシェア画像（縦）" className="result-img" />}
        {imgWide && <img src={imgWide} alt="生成したシェア画像（横）" className="result-img" />}
      </div>
      {data.before && data.result && <EndingScreen before={data.before} result={data.result} onAgain={onClose} />}
    </div>
  );
}
