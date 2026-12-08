import { useMemo } from 'react';
import { LEAGUE_NAMES } from '../data/names';
import { generateLeague, previewTeams } from '../sim/team';
import { TeamLogo } from './TeamLogo';
import type { LeagueId } from '../sim/types';

/** 球団選択の表示順（表示だけの並び。球団ID・sim の並びは変えない） */
const DISPLAY_ORDER = ['team-2', 'team-1', 'team-6', 'team-4', 'team-5', 'team-3', 'team-7', 'team-8', 'team-12', 'team-11', 'team-9', 'team-10'];

interface Props {
  seed: string;
  onBack: () => void;
  onSelect: (teamId: string) => void;
}

/** 球団選択。マスをタップするとそのままゲーム開始（確認なし） */
export function TeamSelectScreen({ seed, onBack, onSelect }: Props) {
  const previews = useMemo(() => previewTeams(generateLeague(seed)), [seed]);
  const orderOf = (id: string) => DISPLAY_ORDER.indexOf(id);
  const leagues: LeagueId[] = ['east', 'west'];

  return (
    <section className="screen team-select">
      <h2>球団を選ぶ</h2>
      <p className="notice"><strong className="goal-line">最下位の球団を、5年以内に日本一へ。</strong><br />球団をタップするとゲームが始まります。どの球団を選んでも、最下位からのスタートです。</p>

      {leagues.map((lg) => (
        <div key={lg} className="league-block">
          <h3 className="league">{LEAGUE_NAMES[lg]}</h3>
          <div className="team-grid">
            {previews.filter((t) => t.league === lg).sort((a, b) => orderOf(a.id) - orderOf(b.id)).map((t) => (
              <button key={t.id} type="button" className="card team-sq" aria-label={t.name} onClick={() => onSelect(t.id)}>
                <span className="team-logo-box"><TeamLogo teamId={t.id} size={96} /></span>
                <span className="team-city">{t.city}</span>
                <span className="team-nick">{t.nickname}</span>
              </button>
            ))}
          </div>
        </div>
      ))}

      <div className="sticky-bar">
        <button type="button" className="btn" onClick={onBack}>戻る（タイトルへ）</button>
      </div>
    </section>
  );
}
