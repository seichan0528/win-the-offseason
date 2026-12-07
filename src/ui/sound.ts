/**
 * BGM と効果音（Web Audio API）。
 * 音源ファイル public/audio/bgm.mp3、public/audio/se-{draft,release,sign,summary,result,result-wait,fail}.mp3 があればそれを使い、
 * 無いときは Web Audio で合成した音を使う（差し替え方法は docs/sound.md）。
 * ブラウザの自動再生制限のため、最初の操作（タイトルの「はじめる」）で unlockAudio()・startBgm() を呼ぶ。
 */
export type SeName = 'draft' | 'release' | 'sign' | 'summary' | 'result' | 'result-wait' | 'fail';

/** BGM の音量：合成のループ音のとき／音源ファイル（bgm.mp3）のとき。ファイルは音が大きいので小さめ */
const BGM_VOL_SYNTH = 0.13;
const BGM_VOL_FILE = 0.10;
let BGM_VOL = BGM_VOL_SYNTH;
const BGM_DUCK_VOL = 0.05;
const SE_VOL = 0.4;
const STORE_KEY = 'ofu-sound-muted';

let ctx: AudioContext | null = null;
let bgmGain: GainNode | null = null;
let seGain: GainNode | null = null;
let muted = readMuted();
let bgmStarted = false;
let userPaused = false;
const listeners = new Set<() => void>();

function readMuted(): boolean {
  try { return typeof localStorage !== 'undefined' && localStorage.getItem(STORE_KEY) === '1'; } catch { return false; }
}

export const isMuted = (): boolean => muted;
export function subscribeMuted(f: () => void): () => void { listeners.add(f); return () => { listeners.delete(f); }; }

export function setMuted(m: boolean): void {
  muted = m;
  try { localStorage.setItem(STORE_KEY, m ? '1' : '0'); } catch { /* 保存できなくても動く */ }
  if (ctx && bgmGain && seGain) {
    const t = ctx.currentTime;
    bgmGain.gain.cancelScheduledValues(t); bgmGain.gain.setTargetAtTime(m ? 0 : BGM_VOL, t, 0.05);
    seGain.gain.setTargetAtTime(m ? 0 : SE_VOL, t, 0.02);
  }
  listeners.forEach((f) => f());
}

/** 最初の操作で呼ぶ。AudioContext を作って再開する（失敗しても例外は出さない） */
/**
 * ページを開いた時点で音の準備だけしておく（AudioContext は停止状態のまま作れる）。
 * BGM と効果音の音源を先に読み込んでデコードしておくので、「はじめる」を押した瞬間に BGM が鳴る。
 */
export function warmUpAudio(): void {
  try {
    ensureCtx();
    if (!ctx) return;
    void loadBuffer('./audio/bgm.mp3');
    preloadSe();
  } catch { /* 音が出なくてもゲームは続ける */ }
}

function ensureCtx(): void {
  if (ctx) return;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  bgmGain = ctx.createGain(); bgmGain.gain.value = muted ? 0 : BGM_VOL; bgmGain.connect(ctx.destination);
  seGain = ctx.createGain(); seGain.gain.value = muted ? 0 : SE_VOL; seGain.connect(ctx.destination);
}

export function unlockAudio(): void {
  try {
    ensureCtx();
    if (!ctx) return;
    if (ctx.state === 'suspended' && !document.hidden) void ctx.resume();
    preloadSe();
  } catch { /* 音が出なくてもゲームは続ける */ }
}

/** 効果音の音源を先に読み込んでデコードしておく（初回だけ音が遅れるのを防ぐ。2回目以降の呼び出しはキャッシュ済みで何もしない） */
const SE_PRELOAD = ['sign', 'release', 'summary', 'result', 'result-wait', 'fail'];
function preloadSe(): void {
  for (const n of SE_PRELOAD) void loadBuffer(`./audio/se-${n}.mp3`);
}

// ---- 音源（mp3）の読み込み。無ければ null ----
const buffers = new Map<string, Promise<AudioBuffer | null>>();
function loadBuffer(url: string): Promise<AudioBuffer | null> {
  let p = buffers.get(url);
  if (!p) {
    p = (async () => {
      try {
        if (!ctx) return null;
        const r = await fetch(url);
        const type = r.headers.get('content-type') ?? '';
        if (!r.ok || type.includes('text/html')) return null;
        return await ctx.decodeAudioData(await r.arrayBuffer());
      } catch { return null; }
    })();
    buffers.set(url, p);
  }
  return p;
}

// ---- 合成の部品 ----
const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

function tone(dest: AudioNode, o: { f: number; t: number; dur: number; type?: OscillatorType; vol?: number; to?: number; attack?: number; lp?: number }): void {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.f, o.t);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, o.t + o.dur);
  const a = o.attack ?? 0.01;
  g.gain.setValueAtTime(0.0001, o.t);
  g.gain.linearRampToValueAtTime(o.vol ?? 0.3, o.t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, o.t + o.dur);
  let node: AudioNode = osc;
  if (o.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; osc.connect(f); node = f; }
  node.connect(g); g.connect(dest);
  osc.start(o.t); osc.stop(o.t + o.dur + 0.05);
}

function noise(dest: AudioNode, t: number, dur: number, vol: number, lp: number): void {
  if (!ctx) return;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len); // 効果音の質感だけの乱数（ゲームの乱数とは無関係）
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp;
  const g = ctx.createGain(); g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(dest);
  src.start(t);
}

const SE_SYNTH: Record<SeName, (d: AudioNode, t: number) => number> = {
  // 明るいチャイム
  draft: (d, t) => { [84, 88, 91, 96].forEach((m, i) => tone(d, { f: mtof(m), t: t + i * 0.08, dur: 0.7, vol: 0.28 })); return 0.9; },
  // 低めの短い「ドン」
  release: (d, t) => { tone(d, { f: 130, to: 42, t, dur: 0.32, vol: 0.7 }); noise(d, t, 0.12, 0.25, 500); return 0.4; },
  // コイン風＋短いファンファーレ
  sign: (d, t) => {
    tone(d, { f: mtof(83), t, dur: 0.08, type: 'square', vol: 0.12 }); tone(d, { f: mtof(88), t: t + 0.07, dur: 0.4, type: 'square', vol: 0.12 });
    [72, 76, 79, 84].forEach((m, i) => tone(d, { f: mtof(m), t: t + 0.2 + i * 0.09, dur: i === 3 ? 0.45 : 0.14, type: 'triangle', vol: 0.3 }));
    return 0.9;
  },
  // 太鼓風のアクセント＋短い上昇音
  summary: (d, t) => { tone(d, { f: 110, to: 55, t, dur: 0.3, vol: 0.6 }); noise(d, t, 0.08, 0.2, 900); tone(d, { f: 300, to: 900, t: t + 0.12, dur: 0.4, type: 'sawtooth', vol: 0.1, lp: 1800 }); return 0.6; },
  // 結果画面：華やかなファンファーレ（ランクに関係なく共通）
  result: (d, t) => {
    const n: [number, number, number][] = [[72, 0, 0.14], [72, 0.15, 0.14], [72, 0.3, 0.14], [76, 0.45, 0.3], [79, 0.75, 0.3], [84, 1.05, 0.9]];
    n.forEach(([m, dt, dur]) => { tone(d, { f: mtof(m), t: t + dt, dur, type: 'triangle', vol: 0.3 }); tone(d, { f: mtof(m + 12), t: t + dt, dur, type: 'square', vol: 0.07, lp: 2500 }); });
    return 2;
  },
  // 結果画像を待つあいだ：やわらかい脈動
  'result-wait': (d, t) => { [0, 0.6, 1.2].forEach((dt) => { tone(d, { f: mtof(57), t: t + dt, dur: 0.5, vol: 0.18, attack: 0.15 }); tone(d, { f: mtof(64), t: t + dt + 0.1, dur: 0.45, vol: 0.1, attack: 0.15 }); }); return 1.8; },
  // 残念な下降音（獲得ゼロ・抽選に外れたとき）
  fail: (d, t) => {
    [64, 63, 62].forEach((m, i) => tone(d, { f: mtof(m), t: t + i * 0.28, dur: 0.35, type: 'sawtooth', vol: 0.14, lp: 900 }));
    tone(d, { f: mtof(61), to: mtof(55), t: t + 0.84, dur: 0.9, type: 'sawtooth', vol: 0.16, lp: 700 });
    return 1.8;
  },
};

/** 別の効果音と同じ音源を使うもの（ドラフトで獲得したときは FA 獲得と同じ音） */
const SE_FILE: Partial<Record<SeName, string>> = { draft: 'sign' };

/** いま鳴っている効果音（止められるように覚えておく） */
const playing = new Map<SeName, { gain: GainNode; stop: () => void }>();
const stopGen = new Map<SeName, number>();

/** 効果音を短くフェードアウトして止める（鳴り始める前の呼び出しは、鳴らさないよう取り消す） */
export function stopSe(name: SeName, fade = 0.15): void {
  try {
    stopGen.set(name, (stopGen.get(name) ?? 0) + 1);
    const p = playing.get(name);
    if (!p || !ctx) return;
    playing.delete(name);
    const t = ctx.currentTime;
    p.gain.gain.cancelScheduledValues(t);
    p.gain.gain.setValueAtTime(p.gain.gain.value, t);
    p.gain.gain.linearRampToValueAtTime(0, t + fade);
    window.setTimeout(p.stop, fade * 1000 + 50);
  } catch { /* 無視 */ }
}

/** 効果音を鳴らす。BGM は効果音の間だけ少し下げる。消音中・未解除なら何もしない */
export function playSe(name: SeName): void {
  try {
    if (!ctx || !seGain || !bgmGain || muted) return;
    const c = ctx, sg = seGain, bg = bgmGain;
    const gen = stopGen.get(name) ?? 0;
    void (async () => {
      const buf = await loadBuffer(`./audio/se-${SE_FILE[name] ?? name}.mp3`);
      if (muted || (stopGen.get(name) ?? 0) !== gen) return;
      const t = c.currentTime + 0.02;
      const g = c.createGain(); g.connect(sg);
      let len: number;
      let stop = () => undefined as void;
      if (buf) {
        const s = c.createBufferSource(); s.buffer = buf; s.connect(g); s.start(t); len = buf.duration;
        stop = () => { try { s.stop(); } catch { /* 無視 */ } };
      } else {
        len = SE_SYNTH[name](g, t);
      }
      playing.set(name, { gain: g, stop });
      window.setTimeout(() => { if (playing.get(name)?.gain === g) playing.delete(name); }, len * 1000 + 100);
      bg.gain.cancelScheduledValues(c.currentTime);
      bg.gain.setTargetAtTime(BGM_DUCK_VOL, c.currentTime, 0.05);
      bg.gain.setTargetAtTime(muted ? 0 : BGM_VOL, c.currentTime + len, 0.4);
    })();
  } catch { /* 音が出なくてもゲームは続ける */ }
}

// ---- BGM ----
// 代替BGM：4和音のパッド＋軽いアルペジオ。BPM 80・4拍・8小節（24秒）のループ
const BPM = 80;
const BAR = (60 / BPM) * 4;
const LOOP_BARS = 8;
const CHORDS: number[][] = [[57, 60, 64, 67], [53, 57, 60, 64], [48, 55, 60, 64], [55, 59, 62, 65]]; // Am7 Fmaj7 C(add) G(sus寄り)
let synthTimer: number | undefined;
let nextLoopAt = 0;

function scheduleSynthLoop(t0: number): void {
  if (!ctx || !bgmGain) return;
  const filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 1100; filt.connect(bgmGain);
  for (let bar = 0; bar < LOOP_BARS; bar++) {
    const chord = CHORDS[bar % 4] as number[];
    const t = t0 + bar * BAR;
    chord.forEach((m) => tone(filt, { f: mtof(m - 12), t, dur: BAR * 1.05, type: 'sine', vol: 0.14, attack: 0.9 }));
    for (let i = 0; i < 8; i++) {
      const m = (chord[[0, 1, 2, 3, 2, 1, 3, 2][i] as number] as number) + 12;
      tone(filt, { f: mtof(m), t: t + i * (BAR / 8), dur: 0.5, type: 'triangle', vol: 0.05, lp: 1500 });
    }
  }
}

function startSynthBgm(): void {
  if (!ctx) return;
  nextLoopAt = ctx.currentTime + 0.1;
  const tick = () => {
    if (!ctx) return;
    if (ctx.currentTime > nextLoopAt - 3) { scheduleSynthLoop(nextLoopAt); nextLoopAt += BAR * LOOP_BARS; }
  };
  tick();
  synthTimer = window.setInterval(tick, 1000);
}

/** BGM を始める（unlockAudio のあとに呼ぶ。2回目以降は何もしない） */
export function startBgm(): void {
  try {
    unlockAudio();
    if (!ctx || !bgmGain || bgmStarted) return;
    bgmStarted = true;
    const c = ctx, bg = bgmGain;
    void loadBuffer('./audio/bgm.mp3').then((buf) => {
      if (buf) {
        BGM_VOL = BGM_VOL_FILE; // 音源ファイルは音が大きいので、合成のときより小さく
        if (!muted) bg.gain.setTargetAtTime(BGM_VOL, c.currentTime, 0.1);
        playBgmLoop(c, bg, buf, true);
      }
      else startSynthBgm();
    });
  } catch { /* 音が出なくてもゲームは続ける */ }
}

/** 2周目以降のBGMの入り（フェードイン）と、1周の終わりのフェードアウトの秒数 */
const BGM_LOOP_FADE_IN = 3;
const BGM_LOOP_FADE_OUT = 1.5;

/** BGM を1周ずつ鳴らす。1周目はそのまま、2周目以降は少しフェードインして入る（終わりは短くフェードアウト） */
function playBgmLoop(c: AudioContext, dest: GainNode, buf: AudioBuffer, first: boolean): void {
  const g = c.createGain();
  g.connect(dest);
  const s = c.createBufferSource();
  s.buffer = buf;
  s.connect(g);
  const t0 = c.currentTime + 0.05;
  if (first) g.gain.setValueAtTime(1, t0);
  else { g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(1, t0 + BGM_LOOP_FADE_IN); }
  const end = t0 + buf.duration;
  g.gain.setValueAtTime(1, Math.max(t0, end - BGM_LOOP_FADE_OUT));
  g.gain.linearRampToValueAtTime(0, end);
  s.onended = () => { try { g.disconnect(); playBgmLoop(c, dest, buf, false); } catch { /* 無視 */ } };
  s.start(t0);
}

// タブが見えなくなったら BGM（と音全体）を一時停止し、戻ったら再開する
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) { userPaused = true; void ctx.suspend(); }
    else if (userPaused) { userPaused = false; void ctx.resume(); }
  });
}
void synthTimer;
