import { OWNER } from '../data/balance';

export function TitleScreen({ onStart }: { onStart: () => void }) {
  return (
    <section className="screen">
      <h1 className="title">最下位球団を、日本一へ。</h1>
      <p className="muted">GMとして{OWNER.maxYears}シーズン以内の日本一を目指す球団経営ゲーム（仮称）</p>
      <button type="button" className="btn primary" onClick={onStart}>はじめる</button>
    </section>
  );
}
