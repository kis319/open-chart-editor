import { useEffect, useState } from "react";
import { MAX_LANES, MIN_LANES } from "../lanes";
import { KeyConfig, codeLabel } from "../keyConfig";
import { Project, chartOf } from "../project";
import { MOD_LABEL } from "../keys";

/** Enter・フォーカスを外したときに確定する文字入力。Esc で元に戻す。 */
function CommitInput(props: { value: string; label: string; disabled?: boolean; onCommit: (value: string) => boolean }) {
  const [draft, setDraft] = useState(props.value);
  useEffect(() => setDraft(props.value), [props.value]);
  return (
    <input
      aria-label={props.label}
      value={draft}
      disabled={props.disabled}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => { if (draft !== props.value && !props.onCommit(draft)) setDraft(props.value); }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") { setDraft(props.value); event.stopPropagation(); }
      }}
    />
  );
}

/**
 * 曲の設定：曲名・レーン数・難易度の一覧。変更はその場で譜面ファイルに入る（自動保存）。
 * どの操作も、失敗したときは onError で理由を出して何も変えない。
 */
export function SongSettingsDialog(props: {
  project: Project;
  currentDifficulty: string;
  keyConfig: KeyConfig;
  onOpenKeyConfig: () => void;
  onRename: (title: string) => void;
  onLaneCount: (count: number) => void;
  onAddDifficulty: (label: string) => void;
  onRenameDifficulty: (id: string, label: string) => void;
  onRemoveDifficulty: (id: string) => void;
  onMoveDifficulty: (id: string, direction: -1 | 1) => void;
  onClose: () => void;
}) {
  const { project } = props;
  const [newLabel, setNewLabel] = useState("");
  const anyLocked = project.difficulties.some((item) => chartOf(project, item.id).locked);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") props.onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [props]);

  const tryRun = (run: () => void) => {
    try { run(); return true; } catch { return false; }
  };

  return (
    <div className="dialog-backdrop" onPointerDown={(event) => { if (event.target === event.currentTarget) props.onClose(); }}>
      <section className="settings-dialog" role="dialog" aria-modal="true" aria-label="曲の設定">
        <header>
          <h2>曲の設定</h2>
          <button className="btn ghost" onClick={props.onClose}>閉じる <kbd>Esc</kbd></button>
        </header>
        <div className="settings-body">
          <section className="settings-section">
            <h3>曲名</h3>
            <p className="settings-note">CSV のファイル名（曲名_難易度.csv）に使います。音源・譜面ファイルの名前は変わりません。</p>
            <CommitInput label="曲名" value={project.title} onCommit={(value) => tryRun(() => props.onRename(value))} />
          </section>

          <section className="settings-section">
            <h3>レーン数</h3>
            <div className="lane-count-row">
              <button className="btn" disabled={anyLocked || project.laneCount <= MIN_LANES} onClick={() => props.onLaneCount(project.laneCount - 1)} aria-label="レーンを減らす">−</button>
              <strong className="mono">{project.laneCount}</strong>
              <button className="btn" disabled={anyLocked || project.laneCount >= MAX_LANES} onClick={() => props.onLaneCount(project.laneCount + 1)} aria-label="レーンを増やす">＋</button>
              <span className="settings-note">{MIN_LANES}〜{MAX_LANES}レーン{anyLocked ? "（ロック中の難易度があるため変えられません）" : ""}</span>
            </div>
            <dl className="lane-keys">
              <div><dt>置くキー</dt><dd>{(props.keyConfig.editorLanes[project.laneCount] ?? []).map((codes, index) => <kbd key={index}>{codes.map(codeLabel).join(" / ") || "—"}</kbd>)}</dd></div>
              <div><dt>テストプレイ</dt><dd>{(props.keyConfig.playtestLanes[project.laneCount] ?? []).map((codes, index) => <kbd key={index}>{codes.map(codeLabel).join(" / ") || "—"}</kbd>)}</dd></div>
              <div><dt></dt><dd><button className="btn ghost small" onClick={props.onOpenKeyConfig}>キー設定を開く…</button></dd></div>
            </dl>
            <p className="settings-note">減らすときは、消えるレーンにノーツがない場合だけ変えられます。左右反転（{MOD_LABEL}+R）はレーン数に合わせて折り返します。</p>
          </section>

          <section className="settings-section">
            <h3>難易度</h3>
            <ul className="difficulty-list">
              {project.difficulties.map((item, index) => {
                const chart = chartOf(project, item.id);
                return (
                  <li key={item.id} className={item.id === props.currentDifficulty ? "current" : ""}>
                    <CommitInput label="難易度の名前" value={item.label} onCommit={(value) => tryRun(() => props.onRenameDifficulty(item.id, value))} />
                    <span className="difficulty-meta mono">{chart.notes.length}ノーツ{chart.locked ? "・ロック" : ""}</span>
                    <button className="btn ghost small" disabled={index === 0} onClick={() => props.onMoveDifficulty(item.id, -1)} aria-label="上へ">↑</button>
                    <button className="btn ghost small" disabled={index === project.difficulties.length - 1} onClick={() => props.onMoveDifficulty(item.id, 1)} aria-label="下へ">↓</button>
                    <button className="btn ghost small danger-text" disabled={project.difficulties.length <= 1 || chart.locked} onClick={() => props.onRemoveDifficulty(item.id)}>削除</button>
                  </li>
                );
              })}
            </ul>
            <form className="difficulty-add" onSubmit={(event) => { event.preventDefault(); if (tryRun(() => props.onAddDifficulty(newLabel))) setNewLabel(""); }}>
              <input aria-label="追加する難易度の名前" placeholder="例：Master" value={newLabel} onChange={(event) => setNewLabel(event.target.value)} />
              <button className="btn" type="submit" disabled={!newLabel.trim()}>＋ 追加</button>
            </form>
            <p className="settings-note">名前を変えても譜面はそのままです（中では別の名前で持っています）。削除すると、その難易度の譜面も消えます。</p>
          </section>
        </div>
      </section>
    </div>
  );
}
