import { describe, expect, it } from 'vitest';
import { advanceDraft, startDraft } from '../src/sim/draftFlow';
import { playYear } from '../src/sim/year';
import { enterDraft, enterFa, enterRelease } from '../src/ui/flow';
import { clearSave, readSave, validateSave, writeSave, SAVE_VERSION, type Storage } from '../src/ui/saveGame';
import type { Run } from '../src/ui/App';
import { newGame } from './helpers';

const memory = (): Storage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
};
const mkRun = (game = newGame('save1')): Run => ({ game, retired: [], expired: [], draft: null, note: null });

describe('セーブ・再開', () => {
  it('保存して読み込める。リロード後も sim が同じ結果になる（決定的）', () => {
    const store = memory();
    // オフの途中（ドラフトの段階）で保存 → 読み込み
    const g = enterDraft(newGame('save2')).game;
    expect(writeSave(mkRun(g), 'step', store)).toBe(true);
    const loaded = readSave(store)!;
    expect(loaded.screen).toBe('step');
    expect(loaded.run.game.phase).toBe('draft');
    // 読み込んだ状態から最後まで進めても、元の状態から進めた結果と同じ
    const finish = (x: typeof g) => enterFa(enterRelease(advanceDraft(startDraft(x), { autoPlayer: true }))).game.teams.map((t) => t.players.length);
    expect(finish(loaded.run.game)).toEqual(finish(g));
  });
  it('シーズン開始前（ready）の保存を読み込んで、同じシーズン結果が再現される', () => {
    const store = memory();
    const ready = playYear(newGame('save3'), { autoPlayerTeam: true }).state;
    expect(ready.phase).toBe('ready');
    writeSave(mkRun(ready), 'home', store);
    const loaded = readSave(store)!;
    expect(playYear(loaded.run.game).evaluation).toEqual(playYear(ready).evaluation);
  });
  it('ready の状態で「段階の画面」が保存されていても、フロントから再開する', () => {
    const ready = playYear(newGame('save4'), { autoPlayerTeam: true }).state;
    const data = JSON.parse(JSON.stringify({ v: SAVE_VERSION, screen: 'step', run: mkRun(ready) }));
    expect(validateSave(data)!.screen).toBe('home');
  });
  it('壊れた・古い形式のセーブは使わない（例外にならない）', () => {
    const store = memory();
    store.setItem('zero-kara-nihonichi-save', '{ここは壊れたJSON');
    expect(readSave(store)).toBeNull();
    store.setItem('zero-kara-nihonichi-save', JSON.stringify({ v: SAVE_VERSION - 1, screen: 'home', run: mkRun() }));
    expect(readSave(store)).toBeNull();
    expect(validateSave({ v: SAVE_VERSION, screen: 'home', run: { game: { teams: [] } } })).toBeNull();
    clearSave(store);
    expect(readSave(store)).toBeNull();
  });
  it('保存に失敗しても例外にならない（容量超過など）', () => {
    const bad: Storage = { getItem: () => null, setItem: () => { throw new Error('quota'); }, removeItem: () => {} };
    expect(writeSave(mkRun(), 'home', bad)).toBe(false);
  });
});
