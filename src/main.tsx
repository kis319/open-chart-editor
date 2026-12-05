import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";
/**
 * 描画中に想定外のエラーが起きても、背景だけの操作できない画面にしないための受け皿。
 * 譜面は編集の少し後（約0.6秒）に自動保存しているので、多くの場合は開き直せば直前の状態に戻れる。
 */
class CrashScreen extends React.Component<{ children: React.ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error("画面の描画に失敗しました", error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="crash-screen" role="alert">
        <h1>画面の表示でエラーが起きました</h1>
        <p>譜面は編集の約0.6秒後に自動保存しています。エラーの直前の編集は保存されていないことがあります。再読み込みすると、保存されたところから続けられます。</p>
        <pre>{this.state.error.message}</pre>
        <button className="btn" onClick={() => window.location.reload()}>再読み込み</button>
      </div>
    );
  }
}

ReactDOM.createRoot(document.getElementById("root")!).render(<React.StrictMode><CrashScreen><App /></CrashScreen></React.StrictMode>);
