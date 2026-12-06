import { OWNER } from '../data/balance';

/** タイトル画面：夜の球場のシルエットとダイヤモンドを SVG / CSS で描く（外部画像なし） */
export function TitleScreen({ onStart }: { onStart: () => void }) {
  return (
    <section className="screen title-screen">
      <div className="title-art" aria-hidden="true">
        <svg viewBox="0 0 400 260" preserveAspectRatio="xMidYMax slice" className="title-svg">
          <defs>
            <radialGradient id="glowL" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stopColor="#fff8d6" stopOpacity="0.9" /><stop offset="1" stopColor="#fff8d6" stopOpacity="0" /></radialGradient>
            <linearGradient id="turf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1d6b3a" /><stop offset="1" stopColor="#0c3a1f" /></linearGradient>
          </defs>
          <circle cx="60" cy="40" r="70" fill="url(#glowL)" />
          <circle cx="340" cy="40" r="70" fill="url(#glowL)" />
          <g fill="#0a1226">
            <rect x="52" y="40" width="16" height="130" /><rect x="332" y="40" width="16" height="130" />
            <rect x="38" y="30" width="44" height="22" rx="3" /><rect x="318" y="30" width="44" height="22" rx="3" />
          </g>
          <g fill="#fffbe0">
            {[0, 1, 2, 3].map((i) => <circle key={`a${i}`} cx={44 + i * 11} cy={36} r="3.4" />)}
            {[0, 1, 2, 3].map((i) => <circle key={`b${i}`} cx={324 + i * 11} cy={36} r="3.4" />)}
          </g>
          <path d="M0 170 Q200 120 400 170 L400 260 L0 260 Z" fill="#0b1630" />
          <path d="M0 190 Q200 150 400 190 L400 260 L0 260 Z" fill="url(#turf)" />
          <polygon points="200,168 262,215 200,252 138,215" fill="#c9a266" opacity="0.9" />
          <polygon points="200,178 248,215 200,244 152,215" fill="#1a7a40" />
          <g fill="#fff"><rect x="196" y="164" width="8" height="8" transform="rotate(45 200 168)" /><rect x="258" y="211" width="8" height="8" transform="rotate(45 262 215)" /><rect x="134" y="211" width="8" height="8" transform="rotate(45 138 215)" /><rect x="196" y="248" width="8" height="8" transform="rotate(45 200 252)" /></g>
        </svg>
      </div>
      <div className="title-copy">
        <div className="title-catch">采配しない野球ゲーム。</div>
        <div className="title-catch gold">勝つチームはオフに作られる。</div>
      </div>
      <h1 className="title logo">ゼロから<span className="gold">日本一</span></h1>
      <p className="muted small title-sub">GMとして{OWNER.maxYears}シーズン以内の日本一を目指す球団経営ゲーム（仮称）</p>
      <button type="button" className="btn primary big" onClick={onStart}>はじめる</button>
    </section>
  );
}
