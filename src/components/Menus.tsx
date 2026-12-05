import { LibrarySource } from "../library";
import { NOTE_COLORS, NOTE_SKINS, NoteColors, NoteSkin } from "../noteSkins";
import { fileNameOf } from "../project";
import { MOD_LABEL } from "../keys";
import { KeyConfig, SHORTCUTS, bindingLabel, codeLabel } from "../keyConfig";
import { ChevronIcon } from "./Icons";

/** 開いているドロップダウンをすべて閉じる（メニュー内のボタンを押した後に使う）。 */
export function closeMenus() {
  document.querySelectorAll("details.menu[open]").forEach((menu) => menu.removeAttribute("open"));
}

function MenuButton(props: { label: string; hint?: string; disabled?: boolean; onClick: () => void }) {
  return <button className="menu-item" disabled={props.disabled} onClick={() => { closeMenus(); props.onClick(); }}><span>{props.label}</span>{props.hint ? <small>{props.hint}</small> : null}</button>;
}

export function FileMenu(props: {
  recent: LibrarySource[];
  chartReady: boolean;
  chartLocked: boolean;
  hasLibrary: boolean;
  bulkBusy: boolean;
  onOpenAudio: () => void;
  onOpenFolder: () => void;
  onOpenProject: () => void;
  onOpenRecent: (source: LibrarySource) => void;
  onSave: () => void;
  onImportCsv: () => void;
  onExport: () => void;
  onImportOther: () => void;
  onBulkImport: () => void;
}) {
  return (
    <details className="menu">
      <summary className="btn ghost">ファイル<ChevronIcon /></summary>
      <div className="menu-panel align-right file-panel">
        <MenuButton label="音源ファイルを開く…" onClick={props.onOpenAudio} />
        <MenuButton label="フォルダを開く…" onClick={props.onOpenFolder} />
        <MenuButton label="譜面ファイルを開く…" onClick={props.onOpenProject} />
        <MenuButton label="保存" hint={`${MOD_LABEL}+S`} disabled={!props.chartReady} onClick={props.onSave} />
        <MenuButton label="書き出す…" hint="CSV・JSON・MIDI" disabled={!props.chartReady || props.bulkBusy} onClick={props.onExport} />
        {props.recent.length ? <>
          <hr />
          <span className="menu-heading">最近開いたもの</span>
          {props.recent.slice(0, 6).map((item) => <MenuButton key={item.path} label={fileNameOf(item.path)} hint={item.kind === "folder" ? "フォルダ" : item.kind === "audio" ? "音源" : "譜面"} onClick={() => props.onOpenRecent(item)} />)}
        </> : null}
        <hr />
        <span className="menu-heading">読み込む（この譜面へ）</span>
        <MenuButton label="他の形式の譜面を読み込む…" hint=".bms・.osu・.sm・.ksh など" disabled={!props.chartReady} onClick={props.onImportOther} />
        <MenuButton label="CSVを読み込む…" disabled={!props.chartReady || props.chartLocked} onClick={props.onImportCsv} />
        <hr />
        <span className="menu-heading">読み込む（一覧のすべての曲へ）</span>
        <MenuButton label={props.bulkBusy ? "処理中…" : "CSVを一括で読み込む…"} disabled={!props.hasLibrary || props.bulkBusy} onClick={props.onBulkImport} />
      </div>
    </details>
  );
}

export function ViewMenu(props: {
  noteSkin: NoteSkin;
  onNoteSkin: (skin: NoteSkin) => void;
  noteColors: NoteColors;
  onNoteColors: (colors: NoteColors) => void;
  measuresPerColumn: number;
  onMeasuresPerColumn: (value: number) => void;
  columnHeadMeasure: number;
  onColumnHeadMeasure: (value: number) => void;
}) {
  return (
    <details className="menu">
      <summary className="btn ghost">表示<ChevronIcon /></summary>
      <div className="menu-panel align-right view-panel">
        <span className="menu-heading">ノーツのスキン</span>
        <div className="skin-grid" role="radiogroup" aria-label="ノーツのスキン">
          {NOTE_SKINS.map((skin) => (
            <button key={skin.value} role="radio" aria-checked={props.noteSkin === skin.value} className={`skin-option ${props.noteSkin === skin.value ? "active" : ""}`} onClick={() => props.onNoteSkin(skin.value)}>
              <span className={`skin-swatch ${skin.value}`} aria-hidden="true" />
              {skin.label}
            </button>
          ))}
        </div>
        <span className="menu-heading">ノーツの色</span>
        <div className="skin-grid" role="radiogroup" aria-label="ノーツの色">
          {NOTE_COLORS.map((colors) => (
            <button key={colors.id} role="radio" aria-checked={props.noteColors.id === colors.id} className={`skin-option ${props.noteColors.id === colors.id ? "active" : ""}`} onClick={() => props.onNoteColors(colors)}>
              {colors.id === "original" ? <span className={`skin-swatch ${props.noteSkin}`} aria-hidden="true" /> : <span className="color-swatch" aria-hidden="true"><i style={{ background: colors.tap }} /><i style={{ background: colors.long }} /></span>}
              {colors.label}
            </button>
          ))}
        </div>
        <hr />
        <span className="menu-heading">タイムライン</span>
        <label className="menu-field">1列の小節数<input type="number" min="1" max="16" step="1" value={props.measuresPerColumn} onChange={(event) => props.onMeasuresPerColumn(Number(event.target.value))} /></label>
        <label className="menu-field" title="指定した小節を2列目の先頭に揃えます">列の先頭にする小節<input type="number" min="1" max={props.measuresPerColumn} step="1" value={props.columnHeadMeasure} onChange={(event) => props.onColumnHeadMeasure(Number(event.target.value))} /></label>
        <p className="menu-note">表示だけの設定で、譜面データには影響しません。</p>
      </div>
    </details>
  );
}

/** 「?」メニュー：今のキー設定の一覧と、キー設定を開くボタン。 */
export function HelpMenu(props: { keyConfig: KeyConfig; laneCount: number; onOpenKeyConfig: () => void; onOpenLicenses: () => void }) {
  const rows: [string, string][] = [
    [(props.keyConfig.editorLanes[props.laneCount] ?? []).map((codes) => codes.map(codeLabel).join("/") || "—").join(" "), `レーン1〜${props.laneCount}に置く／消す`],
    ...SHORTCUTS.filter((item) => item.scope === "editor").map((item): [string, string] => [(props.keyConfig.shortcuts[item.id] ?? []).map(bindingLabel).join(" / ") || "—", item.label]),
    ["ホイールクリック", "カーソルを移動"],
    ["右クリック", "ノーツを消す"],
  ];
  return (
    <details className="menu">
      <summary className="btn ghost icon" title="ショートカット" aria-label="ショートカット">?</summary>
      <div className="menu-panel align-right shortcut-panel">
        <span className="menu-heading">ショートカット</span>
        <dl>{rows.map(([keys, label]) => <div key={label}><dt><kbd>{keys}</kbd></dt><dd>{label}</dd></div>)}</dl>
        <button className="menu-item" onClick={() => { closeMenus(); props.onOpenKeyConfig(); }}><span>キー設定…</span></button>
        <button className="menu-item" onClick={() => { closeMenus(); props.onOpenLicenses(); }}><span>ライセンス…</span></button>
      </div>
    </details>
  );
}
