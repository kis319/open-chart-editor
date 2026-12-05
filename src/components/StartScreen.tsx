import { LibrarySource } from "../library";
import { fileNameOf } from "../project";
import { FileIcon, FolderIcon, MusicIcon } from "./Icons";

const KIND_LABEL: Record<LibrarySource["kind"], string> = { folder: "フォルダ", audio: "音源", project: "譜面" };

/** 何も開いていないときの画面。開き方3つと、最近開いたもの。 */
export function StartScreen(props: {
  desktop: boolean;
  hasSource: boolean;
  recent: LibrarySource[];
  onOpenAudio: () => void;
  onOpenFolder: () => void;
  onOpenProject: () => void;
  onOpenRecent: (source: LibrarySource) => void;
  onForgetRecent: (source: LibrarySource) => void;
}) {
  return (
    <div className="start-screen">
      <div className="start-inner">
        <h2>{props.hasSource ? "左の一覧から曲を選んでください" : "はじめる"}</h2>
        {!props.desktop ? <p className="start-warning">ブラウザで開いています。ファイルを開くには、デスクトップアプリ（<code>npm run app</code>）で起動してください。</p> : null}
        <div className="start-actions">
          <button className="start-card" onClick={props.onOpenAudio} disabled={!props.desktop}>
            <MusicIcon size={20} /><strong>音源ファイルを開く</strong><small>1曲だけ作るとき。音源の隣に譜面ファイル（.ocep）を作ります</small>
          </button>
          <button className="start-card" onClick={props.onOpenFolder} disabled={!props.desktop}>
            <FolderIcon size={20} /><strong>フォルダを開く</strong><small>中の音源が1曲ずつ一覧に並びます</small>
          </button>
          <button className="start-card" onClick={props.onOpenProject} disabled={!props.desktop}>
            <FileIcon size={20} /><strong>譜面ファイルを開く</strong><small>作りかけの .ocep を開きます</small>
          </button>
        </div>
        {props.recent.length ? <section className="recent-list">
          <h3>最近開いたもの</h3>
          <ul>{props.recent.map((item) => (
            <li key={item.path}>
              <button className="recent-item" onClick={() => props.onOpenRecent(item)} disabled={!props.desktop} title={item.path}>
                <span className="recent-kind">{KIND_LABEL[item.kind]}</span>
                <strong>{fileNameOf(item.path)}</strong>
                <small className="mono">{item.path}</small>
              </button>
              <button className="btn ghost small" onClick={() => props.onForgetRecent(item)} title="一覧から消します（ファイルは消しません）">×</button>
            </li>
          ))}</ul>
        </section> : null}
      </div>
    </div>
  );
}
