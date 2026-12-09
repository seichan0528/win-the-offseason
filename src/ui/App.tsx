import { useEffect, useState } from 'react';
import { startDraft, type DraftState } from '../sim/draftFlow';
import type { AwakeningRecord } from '../sim/awakening';
import type { ExpiredContract, Retirement } from '../sim/offseason';
import { generateLeague, startGame } from '../sim/team';
import type { GameState, SeasonResult } from '../sim/types';
import { playYear, type YearResult } from '../sim/year';
import { clearSave, readSave, writeSave } from './saveGame';
import { PHASE_STAGE, StageBar } from './StageBar';
import { PreviewEnding } from './PreviewEnding';
import { startBgm, warmUpAudio } from './sound';
import { preloadShareFont, preloadShareForTeam } from './shareImage';
import { useScrollTop } from './useScrollTop';
import { teamAccent } from './TeamLogo';
import { ContractScreen } from './ContractScreen';
import { DraftScreen } from './DraftScreen';
import { EndingScreen } from './EndingScreen';
import { FaScreen } from './FaScreen';
import { enterDraft, enterFa, enterRelease } from './flow';
import { HomeScreen } from './HomeScreen';
import { ReleaseScreen } from './ReleaseScreen';
import { newSeed } from './seed';
import { SummaryScreen } from './SummaryScreen';
import { TeamSelectScreen } from './TeamSelectScreen';
import { TitleScreen } from './TitleScreen';
import { YearFlow } from './YearFlow';
import './ui.css';

type Screen =
  | { name: 'title' }
  | { name: 'preview' }
  | { name: 'select'; seed: string }
  | { name: 'home' }
  | { name: 'step' }
  | { name: 'year'; before: GameState; result: YearResult }
  | { name: 'ending'; before: GameState; result: YearResult };

/** ゲーム進行の状態。各段階の返り値の state を必ずここに保持する（古い state を持ち続けない） */
export interface Run {
  game: GameState;
  /** 直近のシーズン結果（ドラフト順・契約更改の成績に使う。開始時は undefined） */
  season?: SeasonResult;
  /** 戦力外の段階で表示する引退者・契約満了者 */
  retired: Retirement[];
  expired: ExpiredContract[];
  /** ドラフトの途中経過（フロントへ戻っても続きから） */
  draft: DraftState | null;
  /** 契約更改後の覚醒ニュース（フロントで演出して消す） */
  awakenings?: AwakeningRecord[];
  /** 直前の段階の知らせ（1行） */
  note: string | null;
}

/** 画面切り替えのアニメーションの全体の長さ（ms）。ui.css の .screen > * の時間＋段差と合わせる */
const ANIM_TOTAL_MS = 950;

preloadShareFont();

/** Claude.ai 版だけ、タイトルのロゴ5回タップで確認用プレビューを開ける（.env.artifact の VITE_PREVIEW） */
const PREVIEW_TAP = import.meta.env.VITE_PREVIEW === '1';

function App() {
  // 起動時に BGM・効果音の音源を読み込んでおく（「はじめる」を押した瞬間に BGM が鳴るように）
  useEffect(() => { warmUpAudio(); }, []);
  // 起動時：確認用プレビュー、なければ直前のセーブから再開（リロードしても続きから）、なければタイトル
  // 確認用プレビュー：開発中（npm run dev）は ?preview=ending、Claude.ai 版（npm run build:artifact）はタイトルのロゴを5回タップ。
  // 一般公開版（Cloudflare Pages）では開けない
  const isPreview = import.meta.env.DEV && new URLSearchParams(window.location.search).get('preview') === 'ending';
  const [boot] = useState(() => (isPreview ? null : readSave()));
  const [screen, setScreen] = useState<Screen>(() => (isPreview ? { name: 'preview' } : boot ? { name: boot.screen } : { name: 'title' }));
  const [run, setRun] = useState<Run | null>(boot?.run ?? null);

  // 画面切り替えのアニメーション中だけ、透明な全面レイヤーでタップを受けて、即座に最後の状態にする（下のボタンは押されない）
  const transKey = `${screen.name}:${run && screen.name === 'step' ? run.game.phase : ''}`;
  const [animating, setAnimating] = useState(false);
  const [skipped, setSkipped] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    setSkipped(false);
    if (screen.name === 'title' || screen.name === 'preview') { setAnimating(false); return; }
    setAnimating(true);
    const t = window.setTimeout(() => setAnimating(false), ANIM_TOTAL_MS);
    return () => window.clearTimeout(t);
  }, [transKey]);
  const skipAnim = (e: React.SyntheticEvent) => { e.preventDefault(); e.stopPropagation(); setSkipped(true); setAnimating(false); };

  // 自動セーブ：フロントとオフの各段階で保存する。シーズン経過・評価・結果の途中は、シーズン開始前（フロント）の状態を保存する
  useEffect(() => {
    if (!run) return;
    const saved = screen.name === 'home' ? 'home' : screen.name === 'step' ? 'step' : screen.name === 'year' || screen.name === 'ending' ? 'home' : null;
    if (!saved) return;
    const t = window.setTimeout(() => { writeSave(run, saved); }, 400);
    return () => window.clearTimeout(t);
  }, [run, screen.name]);

  useScrollTop(screen.name, run?.game.phase);
  const patch = (p: Partial<Run>) => setRun((r) => (r ? { ...r, ...p } : r));
  const goStep = () => setScreen(run?.game.phase === 'ready' ? { name: 'home' } : { name: 'step' });
  const goHome = () => setScreen({ name: 'home' });
  /** 段階が ready になったらフロントへ、そうでなければ次の段階の画面へ */
  const advance = (p: Partial<Run>, ready = false) => {
    patch({ draft: null, ...p });
    setScreen(ready ? { name: 'home' } : { name: 'step' });
  };

  const renderStep = (r: Run) => {
    const g = r.game;
    const note = r.note && <p className="notice">{r.note}</p>;
    switch (g.phase) {
      case 'summary':
        return <SummaryScreen game={g} season={r.season} onNext={() => advance({ ...enterDraft(g), note: null })} onFront={goHome} />;
      case 'draft': {
        const d = r.draft ?? startDraft(g, r.season);
        return (
          <>
            {note}
            <DraftScreen
              key={`dr${g.year}`}
              game={g}
              start={d}
              onSync={(draft) => patch({ draft })}
              onFront={goHome}
              onFinish={(done) => advance({ game: enterRelease(done), note: null })}
            />
          </>
        );
      }
      case 'release':
        return (
          <>
            {note}
            <ReleaseScreen
              key={`rel${g.year}`}
              game={g}
              retired={r.retired}
              expired={r.expired}
              onSync={(game) => patch({ game })}
              onFront={goHome}
              onFinish={(game, auto) => advance({ game: enterFa(game, auto).game, note: null })}
            />
          </>
        );
      case 'fa':
        return (
          <FaScreen
            key={`fa${g.year}`}
            game={g}
            season={r.season}
            onSync={(game) => patch({ game })}
            onFront={goHome}
            onFinish={(game) => advance({ game, note: null })}
          />
        );
      case 'contracts':
        return (
          <ContractScreen
            key={`ct${g.year}`}
            game={g}
            season={r.season}
            onSync={(game) => patch({ game })}
            onFront={goHome}
            onFinish={(game, awakenings) => advance({ game, awakenings, note: null }, true)}
          />
        );
      case 'ready':
        return null;
    }
  };

  // 1年の流れのバー：フロント・オフの各段階・シーズン経過〜評価で表示（タイトル・球団選択・結果・プレビューでは非表示）
  const barOn = !!run && (screen.name === 'home' || screen.name === 'step' || screen.name === 'year');
  const initialYear = !!run && run.game.lastSeasonStats.year === 0;
  const barLabel = run ? (run.game.phase === 'ready' ? `${run.game.year}年目` : initialYear ? '開始' : `${run.game.year - 1}年目`) : '';
  return (
    <main className={`app${barOn ? ' has-bar' : ''}${skipped ? ' skip-anim' : ''}`} style={{ ['--team' as string]: run && screen.name !== 'title' && screen.name !== 'select' ? teamAccent(run.game.playerTeamId) : '#f5c542' } as React.CSSProperties}>
      {run && (screen.name === 'home' || screen.name === 'step') && <StageBar label={barLabel} current={PHASE_STAGE[run.game.phase]} initial={initialYear && run.game.phase !== 'ready'} />}
      {animating && !skipped && <div className="anim-catcher" aria-hidden="true" onPointerDown={skipAnim} onClick={skipAnim} />}

      {screen.name === 'title' && <TitleScreen onStart={() => { startBgm(); setScreen({ name: 'select', seed: newSeed() }); }} onSecret={PREVIEW_TAP ? () => setScreen({ name: 'preview' }) : undefined} />}
      {screen.name === 'preview' && <PreviewEnding onClose={() => setScreen({ name: 'title' })} />}
      {screen.name === 'select' && (
        <TeamSelectScreen
          seed={screen.seed}
          onBack={() => setScreen({ name: 'title' })}
          onSelect={(teamId) => {
            preloadShareForTeam(teamId);
            setRun({ game: startGame(generateLeague(screen.seed), teamId), retired: [], expired: [], draft: null, note: null });
            setScreen({ name: 'step' });
          }}
        />
      )}
      {screen.name === 'home' && run && (
        <HomeScreen
          game={run.game}
          awakenings={run.awakenings}
          onAwakeningsClose={() => patch({ awakenings: [] })}
          onQuit={() => { clearSave(); setScreen({ name: 'title' }); }}
          onStep={goStep}
          onPlay={() => {
            const result = playYear(run.game);
            setScreen({ name: 'year', before: run.game, result });
          }}
        />
      )}
      {screen.name === 'step' && run && renderStep(run)}
      {screen.name === 'year' && (
        <YearFlow
          key={screen.before.year}
          before={screen.before}
          result={screen.result}
          onDone={() => {
            const result = screen.result;
            if (result.state.owner.status === 'playing') {
              const e = enterDraft(result.state);
              patch({ game: e.game, season: result.season, retired: e.retired, expired: e.expired, draft: null, note: null });
              setScreen({ name: 'step' });
            } else setScreen({ name: 'ending', before: screen.before, result });
          }}
        />
      )}
      {screen.name === 'ending' && <EndingScreen before={screen.before} result={screen.result} onAgain={() => { clearSave(); setScreen({ name: 'title' }); }} />}
    </main>
  );
}

export default App;
