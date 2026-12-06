import { Component, type ReactNode } from 'react';
import { clearSave, SAVE_ENABLED } from './saveGame';

/** 画面で例外が起きても、黙ってタイトルへ戻さない。直前のセーブから再開するか、最初からやり直すかを選べる */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null; n: number }> {
  state = { error: null as Error | null, n: 0 };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error(error); }
  render() {
    if (this.state.error) {
      return (
        <main className="app">
          <section className="screen">
            <h2>エラーが発生しました</h2>
            <p className="notice">{SAVE_ENABLED ? "直前のセーブから続きを再開できます。何度も起きるときは「最初から」を選んでください。" : "お手数ですが「最初から」を選んでください。"}</p>
            <div className="over small">{this.state.error.message}</div>
            {SAVE_ENABLED && <button type="button" className="btn primary" onClick={() => this.setState({ error: null, n: this.state.n + 1 })}>続きから再開</button>}
            <button type="button" className="btn" onClick={() => { clearSave(); this.setState({ error: null, n: this.state.n + 1 }); }}>最初から</button>
          </section>
        </main>
      );
    }
    return <div key={this.state.n}>{this.props.children}</div>;
  }
}
