import { useState } from 'react';
import { startDraft, type DraftState } from '../sim/draftFlow';
import type { ExpiredContract, Retirement } from '../sim/offseason';
import { generateLeague, startGame } from '../sim/team';
import type { GameState, SeasonResult } from '../sim/types';
import { playYear, type YearResult } from '../sim/year';
import { ContractScreen } from './ContractScreen';
import { DraftScreen } from './DraftScreen';
import { EndingScreen } from './EndingScreen';
import { FaScreen } from './FaScreen';
import { enterDraft, enterFa, enterRelease2, enterRelease } from './flow';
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
  | { name: 'select'; seed: string }
  | { name: 'home' }
  | { name: 'step' }
  | { name: 'year'; before: GameState; result: YearResult }
  | { name: 'ending'; before: GameState; result: YearResult };

/** ゲーム進行の状態。各段階の返り値の state を必ずここに保持する（古い state を持ち続けない） */
interface Run {
  game: GameState;
  /** 直近のシーズン結果（ドラフト順・契約更改の成績に使う。開始時は undefined） */
  season?: SeasonResult;
  /** 戦力外の段階で表示する引退者・契約満了者 */
  retired: Retirement[];
  expired: ExpiredContract[];
  /** ドラフトの途中経過（フロントへ戻っても続きから） */
  draft: DraftState | null;
  /** 直前の段階の知らせ（1行） */
  note: string | null;
}

function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'title' });
  const [run, setRun] = useState<Run | null>(null);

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
        return <SummaryScreen game={g} season={r.season} onNext={() => advance({ ...enterRelease(g), note: null })} />;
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
              onFinish={(game, auto) => {
                const e = enterDraft(game, auto);
                advance({ game: e.game, note: `他球団の戦力外 ${e.released.filter((x) => x.fromTeamId !== game.playerTeamId).length}人が自由契約に、${e.toDevelopment.length}人が育成再契約になりました。` });
              }}
            />
          </>
        );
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
              onFinish={(done) => advance({ game: enterRelease2(done), note: null })}
            />
          </>
        );
      }
      case 'release2':
        return (
          <>
            {note}
            <ReleaseScreen
              key={`rel2${g.year}`}
              game={g}
              stage="second"
              retired={[]}
              expired={[]}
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
            onFinish={(game) => advance({ game, note: null }, true)}
          />
        );
      case 'ready':
        return null;
    }
  };

  return (
    <main className="app">
      {screen.name === 'title' && <TitleScreen onStart={() => setScreen({ name: 'select', seed: newSeed() })} />}
      {screen.name === 'select' && (
        <TeamSelectScreen
          seed={screen.seed}
          onBack={() => setScreen({ name: 'title' })}
          onSelect={(teamId) => {
            setRun({ game: startGame(generateLeague(screen.seed), teamId), retired: [], expired: [], draft: null, note: null });
            goHome();
          }}
        />
      )}
      {screen.name === 'home' && run && (
        <HomeScreen
          game={run.game}
          onQuit={() => setScreen({ name: 'title' })}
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
              patch({ game: result.state, season: result.season, draft: null, note: null });
              goStep();
            } else setScreen({ name: 'ending', before: screen.before, result });
          }}
        />
      )}
      {screen.name === 'ending' && <EndingScreen before={screen.before} result={screen.result} onAgain={() => setScreen({ name: 'title' })} />}
    </main>
  );
}

export default App;
