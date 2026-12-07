import { useSyncExternalStore } from 'react';
import { isMuted, setMuted, subscribeMuted, unlockAudio } from './sound';

/** タイトル画面右上の「サウンド ON/OFF」スイッチ（BGM と効果音をまとめて切り替え。設定は保存される） */
export function SoundToggle() {
  const muted = useSyncExternalStore(subscribeMuted, isMuted, isMuted);
  const on = !muted;
  return (
    <button type="button" role="switch" aria-checked={on} aria-label="サウンド" className={`sound-switch${on ? ' on' : ''}`} onClick={() => { unlockAudio(); setMuted(on); }}>
      <span className="sound-switch-label">サウンド</span>
      <span className="sound-switch-track" aria-hidden="true">
        <span className="sound-switch-text">{on ? 'ON' : 'OFF'}</span>
        <span className="sound-switch-knob" />
      </span>
    </button>
  );
}
