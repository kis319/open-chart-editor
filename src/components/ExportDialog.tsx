import { useEffect, useMemo, useState } from "react";
import { DEFAULT_EXPORT_OPTIONS, EXPORT_FORMATS, ExportFormat, ExportOptions, exportDifficulty } from "../exporters";
import { Project, chartOf } from "../project";
import { TIME_UNITS, TimeUnit } from "../timeUnit";

export type ExportScope = "chart" | "song" | "library";

export interface ExportRequest {
  options: ExportOptions;
  scope: ExportScope;
  /** MIDI で、曲の全難易度を1つのファイルにまとめる（難易度ごとのトラック）。 */
  midiCombine: boolean;
}

const OPTIONS_KEY = "open-chart-editor:export-options";

function loadOptions(): ExportOptions {
  try {
    const parsed = JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? "null") as Partial<ExportOptions> | null;
    return {
      format: EXPORT_FORMATS.some((item) => item.value === parsed?.format) ? parsed!.format! : DEFAULT_EXPORT_OPTIONS.format,
      unit: TIME_UNITS.some((item) => item.value === parsed?.unit) ? parsed!.unit! : DEFAULT_EXPORT_OPTIONS.unit,
      midiBaseNote: Number.isInteger(parsed?.midiBaseNote) ? parsed!.midiBaseNote! : DEFAULT_EXPORT_OPTIONS.midiBaseNote,
    };
  } catch { return DEFAULT_EXPORT_OPTIONS; }
}

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
function noteName(number: number): string {
  return `${NOTE_NAMES[((number % 12) + 12) % 12]}${Math.floor(number / 12) - 1}`;
}

/** 書き出し画面。形式・時間の単位・対象を選ぶ。CSV・JSON は今の難易度の頭の部分を見本として見せる。 */
export function ExportDialog(props: {
  project: Project;
  difficultyId: string;
  libraryCount: number;
  onExport: (request: ExportRequest) => void;
  onClose: () => void;
}) {
  const [options, setOptions] = useState<ExportOptions>(loadOptions);
  const [scope, setScope] = useState<ExportScope>("chart");
  const [midiCombine, setMidiCombine] = useState(true);
  const difficultyLabel = props.project.difficulties.find((item) => item.id === props.difficultyId)?.label ?? props.difficultyId;
  const chartNotes = chartOf(props.project, props.difficultyId).notes.length;
  const songCharts = props.project.difficulties.filter((item) => chartOf(props.project, item.id).notes.length).length;

  const preview = useMemo(() => {
    if (options.format === "midi") return "";
    try {
      const data = exportDifficulty(props.project, props.difficultyId, options);
      const text = typeof data === "string" ? data.replace(/^﻿/, "") : "";
      const lines = text.split(/\r?\n/);
      return lines.slice(0, options.format === "json" ? 40 : 12).join("\n") + (lines.length > 40 ? "\n…" : "");
    } catch (reason) { return reason instanceof Error ? reason.message : String(reason); }
  }, [options, props.difficultyId, props.project]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") props.onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [props]);

  const setFormat = (format: ExportFormat) => setOptions({ ...options, format });
  const setUnit = (unit: TimeUnit) => setOptions({ ...options, unit });
  const submit = () => {
    try { localStorage.setItem(OPTIONS_KEY, JSON.stringify(options)); } catch { /* 覚えられなくても書き出せる */ }
    props.onExport({ options, scope, midiCombine });
  };
  const nothing = scope === "chart" ? !chartNotes : scope === "song" ? !songCharts : false;

  return (
    <div className="dialog-backdrop" onPointerDown={(event) => { if (event.target === event.currentTarget) props.onClose(); }}>
      <section className="settings-dialog import-dialog" role="dialog" aria-modal="true" aria-label="書き出す">
        <header>
          <h2>書き出す</h2>
          <button className="btn ghost" onClick={props.onClose}>やめる <kbd>Esc</kbd></button>
        </header>
        <div className="settings-body">
          <section className="settings-section">
            <h3>形式</h3>
            <div className="format-cards" role="radiogroup" aria-label="形式">
              {EXPORT_FORMATS.map((item) => (
                <button key={item.value} role="radio" aria-checked={options.format === item.value} className={`format-card ${options.format === item.value ? "active" : ""}`} onClick={() => setFormat(item.value)}>
                  <strong>{item.label}</strong><small>{item.hint}</small>
                </button>
              ))}
            </div>
          </section>

          <section className="settings-section">
            <h3>時間の単位</h3>
            {options.format === "midi" ? <p className="settings-note">MIDI は拍とテンポで書くので、単位の指定はありません。Offset は MIDI に入らないため、1トラック目に文字として残します。</p> : <>
              <div className="seg" role="radiogroup" aria-label="時間の単位">
                {TIME_UNITS.map((item) => <button key={item.value} role="radio" aria-checked={options.unit === item.value} className={options.unit === item.value ? "active" : ""} onClick={() => setUnit(item.value)}>{item.label}</button>)}
              </div>
              <p className="settings-note">{TIME_UNITS.find((item) => item.value === options.unit)?.hint}。秒・ミリ秒は Offset と BPM の変化を含めた音源の時刻、拍は BPM に関係しない譜面上の位置です。</p>
            </>}
            {options.format === "midi" ? <label className="field-row midi-base">レーン1の音
              <input type="number" min="0" max={127 - props.project.laneCount + 1} value={options.midiBaseNote} onChange={(event) => setOptions({ ...options, midiBaseNote: Math.trunc(Number(event.target.value)) || 0 })} />
              <span className="unit">{noteName(options.midiBaseNote)}〜{noteName(options.midiBaseNote + props.project.laneCount - 1)}（レーンごとに半音ずつ上）</span>
            </label> : null}
          </section>

          <section className="settings-section">
            <h3>書き出すもの</h3>
            <div className="import-mode">
              <label><input type="radio" checked={scope === "chart"} onChange={() => setScope("chart")} />この難易度（{difficultyLabel}・{chartNotes}ノーツ）</label>
              <label><input type="radio" checked={scope === "song"} onChange={() => setScope("song")} />この曲のすべての難易度（{songCharts}譜面）</label>
              <label><input type="radio" checked={scope === "library"} disabled={props.libraryCount <= 1} onChange={() => setScope("library")} />一覧のすべての曲（{props.libraryCount}曲）</label>
            </div>
            {options.format === "midi" && scope !== "chart" ? <label className="check-row"><input type="checkbox" checked={midiCombine} onChange={(event) => setMidiCombine(event.target.checked)} />1曲を1つの MIDI にまとめる（難易度ごとのトラック）</label> : null}
            <p className="settings-note">{scope === "chart" ? "保存先のファイルを選びます。" : "保存先のフォルダを選びます。ファイル名は「曲名_難易度」です。同じ名前のファイルがあるときは確認してから上書きします。"}</p>
          </section>

          {preview ? <section className="settings-section">
            <h3>見本（{difficultyLabel} の頭の部分）</h3>
            <pre className="export-preview mono">{preview}</pre>
          </section> : null}
        </div>
        <footer className="dialog-footer">
          <span className="settings-note">{nothing ? "書き出すノーツがありません" : ""}</span>
          <button className="btn ghost" onClick={props.onClose}>やめる</button>
          <button className="btn primary" disabled={nothing} onClick={submit}>書き出す…</button>
        </footer>
      </section>
    </div>
  );
}
