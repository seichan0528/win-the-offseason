import { useSyncExternalStore } from 'react';
import { isMuted, setMuted, subscribeMuted, unlockAudio } from './sound';

/** 画面右上の消音ボタン（BGM と効果音をまとめてオン／オフ。設定は保存される） */
export function SoundToggle() {
  const muted = useSyncExternalStore(subscribeMuted, isMuted, isMuted);
  return (
    <button type="button" className="sound-toggle" aria-pressed={muted} aria-label={muted ? '音をオンにする' : '音を消す'} onClick={() => { unlockAudio(); setMuted(!muted); }}>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" />
        {muted ? <path d="M16 9l5 6M21 9l-5 6" /> : <><path d="M16 9a4 4 0 0 1 0 6" /><path d="M18.5 6.5a8 8 0 0 1 0 11" /></>}
      </svg>
    </button>
  );
}
