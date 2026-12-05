import { useMemo } from "react";
import { LibraryItem, LibrarySource, sourceLabel } from "../library";
import { ReloadIcon, SearchIcon } from "./Icons";

/** 左の曲一覧。フォルダごとに見出しを付けて並べる。 */
export function SongList(props: {
  source: LibrarySource | null;
  items: LibraryItem[];
  totalCount: number;
  activePath: string;
  filter: string;
  onFilter: (value: string) => void;
  onReload: () => void;
  onSelect: (item: LibraryItem) => void;
}) {
  const groups = useMemo(() => {
    const map = new Map<string, LibraryItem[]>();
    for (const item of props.items) {
      const list = map.get(item.folder) ?? [];
      list.push(item);
      map.set(item.folder, list);
    }
    return [...map.entries()];
  }, [props.items]);

  return (
    <aside className="sidebar">
      <div className="sidebar-head">
        <span className="sidebar-title" title={props.source?.path}>{props.source ? sourceLabel(props.source) : "曲"}</span>
        <span className="sidebar-count">{props.totalCount}</span>
        <div className="toolbar-spacer" />
        {props.source?.kind === "folder" ? <button className="btn ghost icon small-icon" onClick={props.onReload} title="フォルダを読み直す（増えた音源を一覧に入れる）" aria-label="フォルダを読み直す"><ReloadIcon size={14} /></button> : null}
      </div>
      {props.totalCount > 6 ? <label className="search">
        <SearchIcon size={14} />
        <input aria-label="曲を検索" placeholder="曲名・フォルダで絞り込む" value={props.filter} onChange={(event) => props.onFilter(event.target.value)} />
      </label> : null}
      <div className="song-list">
        {groups.map(([folder, items]) => (
          <section key={folder || "(root)"} className="song-group">
            {folder ? <h3 className="song-group-title" title={folder}>{folder}</h3> : null}
            {items.map((item) => (
              <button key={item.projectPath} className={item.projectPath === props.activePath ? "song active" : "song"} title={item.projectPath} onClick={() => props.onSelect(item)}>
                <span className="song-title">{item.title}</span>
                {!item.audioPath && item.hasProject ? <span className="song-flag missing">音源?</span> : !item.hasProject ? <span className="song-flag unchecked">未作成</span> : null}
              </button>
            ))}
          </section>
        ))}
        {!props.items.length ? <p className="sidebar-empty">{props.totalCount ? "一致する曲がありません" : props.source ? "音源が見つかりませんでした。" : "音源ファイルかフォルダを開くと、ここに曲が並びます。"}</p> : null}
      </div>
    </aside>
  );
}
