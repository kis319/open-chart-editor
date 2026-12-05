import { useEffect, useMemo, useState } from "react";
import { MAX_LANES, MIN_LANES } from "../lanes";
import { Project, chartOf } from "../project";
import { ImportedFile, countNotesByLane } from "../importers/common";
import { LaneMapping, defaultMapping } from "../importers/apply";

export interface ImportRequest {
  chartIndex: number;
  /** 既存の難易度の id。新しく作るときは null で、newDifficultyLabel を使う。 */
  difficultyId: string | null;
  newDifficultyLabel: string;
  laneCount: number;
  mapping: LaneMapping;
  importTiming: boolean;
  replace: boolean;
}

const MAPPING_STORAGE_PREFIX = "open-chart-editor:import-mapping:";

function mappingKey(format: string, laneIds: string[], laneCount: number): string {
  return `${MAPPING_STORAGE_PREFIX}${format}:${laneCount}:${laneIds.join(",")}`;
}

function loadMapping(key: string): LaneMapping | undefined {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    return parsed && typeof parsed === "object" ? parsed as LaneMapping : undefined;
  } catch { return undefined; }
}

/**
 * 他の形式の譜面を読み込む画面。元の譜面のレーンを1本ずつ、このエディタのどのレーンに当てるか（使わないか）を選ぶ。
 * 同じ形式・同じレーン構成で前回選んだ割り当ては覚えておく。
 */
export function ImportDialog(props: {
  fileName: string;
  file: ImportedFile;
  project: Project;
  currentDifficulty: string;
  onImport: (request: ImportRequest) => void;
  onClose: () => void;
}) {
  const { file, project } = props;
  const [chartIndex, setChartIndex] = useState(0);
  const chart = file.charts[chartIndex];
  const counts = useMemo(() => countNotesByLane(chart), [chart]);
  const usedLanes = chart.lanes.filter((lane) => counts.get(lane.id));
  const [laneCount, setLaneCount] = useState(project.laneCount);
  const [mapping, setMapping] = useState<LaneMapping>(() => defaultMapping(chart, project.laneCount));
  const [difficultyId, setDifficultyId] = useState<string | null>(props.currentDifficulty);
  const [newLabel, setNewLabel] = useState(chart.name);
  const projectEmpty = project.difficulties.every((item) => !chartOf(project, item.id).notes.length);
  const [importTiming, setImportTiming] = useState(projectEmpty);
  const targetNotes = difficultyId ? chartOf(project, difficultyId).notes.length : 0;
  const targetLocked = difficultyId ? chartOf(project, difficultyId).locked : false;
  const [replace, setReplace] = useState(true);
  const storageKey = mappingKey(file.format, chart.lanes.map((lane) => lane.id), laneCount);

  // 譜面・レーン数を変えたら、覚えている割り当てか、左から順の割り当てに戻す
  useEffect(() => {
    const remembered = loadMapping(storageKey);
    setMapping(remembered ?? defaultMapping({ ...chart, lanes: usedLanes.length ? usedLanes : chart.lanes }, laneCount));
    setNewLabel(chart.name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartIndex, laneCount]);

  const assignInOrder = (reverse: boolean) => {
    const lanes = usedLanes.length ? usedLanes : chart.lanes;
    const next: LaneMapping = {};
    chart.lanes.forEach((lane) => { next[lane.id] = null; });
    lanes.forEach((lane, index) => { if (index < laneCount) next[lane.id] = reverse ? laneCount - 1 - index : index; });
    setMapping(next);
  };

  const targetUse = new Map<number, string[]>();
  for (const lane of chart.lanes) {
    const target = mapping[lane.id];
    if (target !== null && target !== undefined && counts.get(lane.id)) targetUse.set(target, [...(targetUse.get(target) ?? []), lane.label]);
  }
  const shared = [...targetUse.entries()].filter(([, labels]) => labels.length > 1);
  const mappedNotes = chart.lanes.reduce((sum, lane) => sum + (mapping[lane.id] !== null && mapping[lane.id] !== undefined ? counts.get(lane.id) ?? 0 : 0), 0);
  const removingLanes = laneCount < project.laneCount;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") props.onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [props]);

  const submit = () => {
    try { localStorage.setItem(storageKey, JSON.stringify(mapping)); } catch { /* 覚えられなくても読み込める */ }
    props.onImport({ chartIndex, difficultyId, newDifficultyLabel: newLabel, laneCount, mapping, importTiming, replace });
  };

  return (
    <div className="dialog-backdrop" onPointerDown={(event) => { if (event.target === event.currentTarget) props.onClose(); }}>
      <section className="settings-dialog import-dialog" role="dialog" aria-modal="true" aria-label="他の形式の譜面を読み込む">
        <header>
          <div>
            <h2>譜面を読み込む</h2>
            <p className="settings-note">{props.fileName}（{file.format}{file.title ? `・${file.title}` : ""}）</p>
          </div>
          <button className="btn ghost" onClick={props.onClose}>やめる <kbd>Esc</kbd></button>
        </header>
        <div className="settings-body">
          {file.charts.length > 1 ? <section className="settings-section">
            <h3>読み込む譜面</h3>
            <select className="wide-select" value={chartIndex} onChange={(event) => setChartIndex(Number(event.target.value))}>
              {file.charts.map((item, index) => <option key={index} value={index}>{item.name}（{item.lanes.length}レーン・{item.notes.length}ノーツ）</option>)}
            </select>
          </section> : null}

          <section className="settings-section">
            <h3>レーンの割り当て</h3>
            <div className="import-lane-count">
              <span>この曲のレーン数</span>
              <button className="btn small" disabled={laneCount <= MIN_LANES} onClick={() => setLaneCount(laneCount - 1)}>−</button>
              <strong className="mono">{laneCount}</strong>
              <button className="btn small" disabled={laneCount >= MAX_LANES} onClick={() => setLaneCount(laneCount + 1)}>＋</button>
              {usedLanes.length && usedLanes.length <= MAX_LANES && usedLanes.length !== laneCount ? <button className="btn ghost small" onClick={() => setLaneCount(usedLanes.length)}>元の譜面に合わせる（{usedLanes.length}）</button> : null}
              <div className="toolbar-spacer" />
              <button className="btn ghost small" onClick={() => assignInOrder(false)}>左から順に</button>
              <button className="btn ghost small" onClick={() => assignInOrder(true)}>左右逆に</button>
            </div>
            <table className="mapping-table">
              <thead><tr><th>元のレーン</th><th>ノーツ</th><th>当てるレーン</th></tr></thead>
              <tbody>
                {chart.lanes.map((lane) => {
                  const count = counts.get(lane.id) ?? 0;
                  const target = mapping[lane.id];
                  return (
                    <tr key={lane.id} className={count ? "" : "empty"}>
                      <td>{lane.label}</td>
                      <td className="mono">{count}</td>
                      <td>
                        <select value={target === null || target === undefined ? "" : String(target)} onChange={(event) => setMapping({ ...mapping, [lane.id]: event.target.value === "" ? null : Number(event.target.value) })}>
                          <option value="">使わない</option>
                          {Array.from({ length: laneCount }, (_, index) => <option key={index} value={index}>レーン {index + 1}</option>)}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="lane-preview" style={{ gridTemplateColumns: `repeat(${laneCount}, 1fr)` }} aria-label="割り当ての結果">
              {Array.from({ length: laneCount }, (_, index) => (
                <div key={index} className={targetUse.has(index) ? "filled" : ""}>
                  <span className="mono">{index + 1}</span>
                  <small>{targetUse.get(index)?.join(" + ") ?? "—"}</small>
                </div>
              ))}
            </div>
            {shared.length ? <p className="settings-note warn-text">1つのレーンに複数の元レーンを当てています。同じ位置に重なったノーツは1つだけ入ります。</p> : null}
            {removingLanes ? <p className="settings-note warn-text">レーン数を減らすので、消えるレーンにノーツがある難易度があると読み込めません。</p> : null}
          </section>

          <section className="settings-section">
            <h3>入れる先</h3>
            <div className="import-target">
              <select value={difficultyId ?? ""} onChange={(event) => setDifficultyId(event.target.value || null)}>
                {project.difficulties.map((item) => <option key={item.id} value={item.id}>{item.label}（{chartOf(project, item.id).notes.length}ノーツ{chartOf(project, item.id).locked ? "・ロック中" : ""}）</option>)}
                <option value="">新しい難易度を作る</option>
              </select>
              {difficultyId === null ? <input aria-label="新しい難易度の名前" value={newLabel} onChange={(event) => setNewLabel(event.target.value)} /> : null}
            </div>
            {difficultyId !== null && targetNotes ? <div className="import-mode">
              <label><input type="radio" checked={replace} onChange={() => setReplace(true)} />今の{targetNotes}ノーツを消して置き換える</label>
              <label><input type="radio" checked={!replace} onChange={() => setReplace(false)} />今のノーツに足す（重なる位置は足さない）</label>
            </div> : null}
            <label className="check-row"><input type="checkbox" checked={importTiming} onChange={(event) => setImportTiming(event.target.checked)} />BPM・拍子・Offset も元の譜面に合わせる</label>
            <p className="settings-note">{importTiming
              ? `曲のタイミングを置き換えます（BPM ${Number(chart.timing.bpm.toFixed(3))}${chart.timing.tempoChanges.length ? `・変化${chart.timing.tempoChanges.length}か所` : ""}）。ほかの難易度のノーツは曲の同じ秒に残ります。`
              : "今の曲のタイミングのまま、元の譜面で鳴る秒と同じ位置にノーツを置きます。"}</p>
          </section>

          {chart.warnings.length ? <section className="settings-section">
            <h3>読み込まないもの</h3>
            <ul className="warning-list">{chart.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
          </section> : null}
        </div>
        <footer className="dialog-footer">
          <span className="settings-note">{mappedNotes}ノーツを読み込みます</span>
          <button className="btn ghost" onClick={props.onClose}>やめる</button>
          <button className="btn primary" onClick={submit} disabled={!mappedNotes || targetLocked || (difficultyId === null && !newLabel.trim())} title={targetLocked ? "入れる先の難易度がロックされています" : undefined}>読み込む</button>
        </footer>
      </section>
    </div>
  );
}
