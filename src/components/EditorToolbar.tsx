import { GRID_OPTIONS, PlacementKind } from "../model";
import { LockIcon, LongIcon, SettingsIcon, TapIcon, UnlockIcon } from "./Icons";

/** 譜面の上のツールバー：難易度タブ・置くノーツ・グリッド・譜面ロック。 */
export function EditorToolbar(props: {
  difficulties: readonly { value: string; label: string }[];
  difficulty: string;
  onDifficulty: (value: string) => void;
  placement: PlacementKind;
  onPlacement: (value: PlacementKind) => void;
  grid: number;
  customGrid: number;
  onGrid: (value: number) => void;
  onCustomGrid: (value: number) => void;
  chartLocked: boolean;
  lockDisabled: boolean;
  onToggleLock: () => void;
  laneCount: number;
  settingsDisabled: boolean;
  onOpenSettings: () => void;
  /** ツールチップに出すキーの名前（キー設定から）。 */
  keyHints: { placementToggle: string; gridFiner: string; gridCoarser: string };
}) {
  const isCustom = !GRID_OPTIONS.includes(props.grid as never);
  return (
    <div className="editor-toolbar">
      <nav className="diff-tabs" aria-label="難易度">
        {props.difficulties.map((item) => (
          <button key={item.value} className={props.difficulty === item.value ? "active" : ""} aria-current={props.difficulty === item.value ? "page" : undefined} onClick={() => props.onDifficulty(item.value)}>{item.label}</button>
        ))}
      </nav>
      <button className="btn ghost small-settings" onClick={props.onOpenSettings} disabled={props.settingsDisabled} title="曲名・レーン数・難易度を変える"><SettingsIcon />{props.laneCount}レーン</button>
      <div className="toolbar-divider" />
      <div className="seg" role="radiogroup" aria-label="置くノーツ" title={`置くノーツ（${props.keyHints.placementToggle} で切替）`}>
        <button role="radio" aria-checked={props.placement === "tap"} className={props.placement === "tap" ? "active tap" : ""} onClick={() => props.onPlacement("tap")}><TapIcon />タップ</button>
        <button role="radio" aria-checked={props.placement === "long"} className={props.placement === "long" ? "active long" : ""} onClick={() => props.onPlacement("long")}><LongIcon />ロング</button>
      </div>
      <div className="tool-group">
        <span className="tool-label">グリッド</span>
        <div className="seg compact" role="radiogroup" aria-label="グリッド" title={`グリッド（${props.keyHints.gridFiner} / ${props.keyHints.gridCoarser} で切替）`}>
          {GRID_OPTIONS.map((value) => <button key={value} role="radio" aria-checked={props.grid === value} className={props.grid === value ? "active" : ""} onClick={() => props.onGrid(value)}>{value}</button>)}
          <label className={`seg-input ${isCustom ? "active" : ""}`} title="分母を自由に指定">
            <input aria-label="グリッドの分母" type="number" min="1" value={props.customGrid} onFocus={() => props.onCustomGrid(props.customGrid)} onChange={(event) => props.onCustomGrid(Number(event.target.value))} />
          </label>
        </div>
      </div>
      <div className="toolbar-spacer" />
      <button className={`btn ghost ${props.chartLocked ? "locked" : ""}`} aria-pressed={props.chartLocked} onClick={props.onToggleLock} disabled={props.lockDisabled} title={props.chartLocked ? "ロックを解除して編集できるようにします" : "この譜面を保存して編集できないようにします"}>
        {props.chartLocked ? <><LockIcon />ロック中</> : <><UnlockIcon />ロック</>}
      </button>
    </div>
  );
}
