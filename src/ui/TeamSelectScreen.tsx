import { useMemo, useState } from 'react';
import { LEAGUE_NAMES } from '../data/names';
import { generateLeague, previewTeams } from '../sim/team';
import type { LeagueId } from '../sim/types';

interface Props {
  seed: string;
  onBack: () => void;
  onSelect: (teamId: string) => void;
}

export function TeamSelectScreen({ seed, onBack, onSelect }: Props) {
  const previews = useMemo(() => previewTeams(generateLeague(seed)), [seed]);
  const [selected, setSelected] = useState<string | null>(null);
  const leagues: LeagueId[] = ['east', 'west'];

  return (
    <section className="screen">
      <h2>球団を選ぶ</h2>
      <p className="notice">どの球団を選んでも、最下位からのスタートです。他の球団は強豪ぞろいです。</p>

      {leagues.map((lg) => (
        <div key={lg}>
          <h3 className="league">{LEAGUE_NAMES[lg]}</h3>
          <ul className="list">
            {previews.filter((t) => t.league === lg).map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  className={`card team${t.id === selected ? ' selected' : ''}`}
                  aria-pressed={t.id === selected}
                  onClick={() => setSelected(t.id)}
                >
                  <strong>{t.name}</strong>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}

      <div className="sticky-bar">
        <button type="button" className="btn" onClick={onBack}>戻る</button>
        <button type="button" className="btn primary" disabled={!selected} onClick={() => selected && onSelect(selected)}>
          この球団で決定
        </button>
      </div>
    </section>
  );
}
