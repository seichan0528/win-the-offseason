import { useMemo } from 'react';
import { LEAGUE_NAMES } from '../data/names';
import { generateLeague, previewTeams } from '../sim/team';
import { TeamLogo } from './TeamLogo';
import type { LeagueId } from '../sim/types';

interface Props {
  seed: string;
  onBack: () => void;
  onSelect: (teamId: string) => void;
}

/** 球団選択。マスをタップするとそのままゲーム開始（確認なし） */
export function TeamSelectScreen({ seed, onBack, onSelect }: Props) {
  const previews = useMemo(() => previewTeams(generateLeague(seed)), [seed]);
  const leagues: LeagueId[] = ['east', 'west'];

  return (
    <section className="screen tall">
      <h2>球団を選ぶ</h2>
      <p className="notice">球団をタップするとゲームが始まります。どの球団でも最下位からのスタートで、他の球団は強豪ぞろいです。</p>

      {leagues.map((lg) => (
        <div key={lg}>
          <h3 className="league">{LEAGUE_NAMES[lg]}</h3>
          <div className="team-grid">
            {previews.filter((t) => t.league === lg).map((t) => (
              <button key={t.id} type="button" className="card team-sq" aria-label={t.name} onClick={() => onSelect(t.id)}>
                <TeamLogo teamId={t.id} size={44} />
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
