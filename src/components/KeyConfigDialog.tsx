import { useEffect, useState } from "react";
import { MAX_LANES, MIN_LANES } from "../lanes";
import { KeyBinding, KeyConfig, SHORTCUTS, ShortcutScope, bindingFromEvent, bindingLabel, codeLabel, defaultKeyConfig, keyConflicts, sameBinding } from "../keyConfig";

type Tab = "editorLanes" | "playtestLanes" | "editor" | "playtest";

const TABS: { value: Tab; label: string }[] = [
  { value: "editorLanes", label: "置くキー（エディタ）" },
  { value: "playtestLanes", label: "叩くキー（テストプレイ）" },
  { value: "editor", label: "ショートカット（エディタ）" },
  { value: "playtest", label: "ショートカット（テストプレイ）" },
];

/** 次に押したキーを受け取る相手。 */
type Capture =
  | { kind: "lane"; which: "editorLanes" | "playtestLanes"; lane: number }
  | { kind: "shortcut"; id: string };

const MODIFIER_CODES = new Set(["ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight", "AltLeft", "AltRight", "MetaLeft", "MetaRight"]);

/**
 * キー設定の画面。レーンのキー（レーン数ごと）とショートカットを、押して登録する。
 * 変更はすぐに効き、アプリの設定として保存する。
 */
export function KeyConfigDialog(props: {
  config: KeyConfig;
  initialLaneCount: number;
  onChange: (config: KeyConfig) => void;
  onClose: () => void;
}) {
  const { config } = props;
  const [tab, setTab] = useState<Tab>("editorLanes");
  const [laneCount, setLaneCount] = useState(props.initialLaneCount);
  const [capture, setCapture] = useState<Capture | null>(null);
  const conflicts = keyConflicts(config, laneCount);

  // 登録を待っている間は、押したキーをすべて受け取る（Esc もキーとして登録できる。やめるときはボタンで）
  useEffect(() => {
    if (!capture) return;
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (MODIFIER_CODES.has(event.code)) return;
      if (capture.kind === "lane") {
        const lanes = config[capture.which][laneCount].map((codes) => [...codes]);
        if (!lanes[capture.lane].includes(event.code)) lanes[capture.lane].push(event.code);
        props.onChange({ ...config, [capture.which]: { ...config[capture.which], [laneCount]: lanes } });
      } else {
        const binding = bindingFromEvent(event);
        const current = config.shortcuts[capture.id] ?? [];
        if (!current.some((item) => sameBinding(item, binding))) props.onChange({ ...config, shortcuts: { ...config.shortcuts, [capture.id]: [...current, binding] } });
      }
      setCapture(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [capture, config, laneCount, props]);

  useEffect(() => {
    if (capture) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopImmediatePropagation(); props.onClose(); } };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [capture, props]);

  const removeLaneKey = (which: "editorLanes" | "playtestLanes", lane: number, code: string) => {
    const lanes = config[which][laneCount].map((codes, index) => index === lane ? codes.filter((item) => item !== code) : codes);
    props.onChange({ ...config, [which]: { ...config[which], [laneCount]: lanes } });
  };
  const removeBinding = (id: string, binding: KeyBinding) => {
    props.onChange({ ...config, shortcuts: { ...config.shortcuts, [id]: (config.shortcuts[id] ?? []).filter((item) => !sameBinding(item, binding)) } });
  };
  const resetTab = () => {
    const defaults = defaultKeyConfig();
    if (tab === "editorLanes" || tab === "playtestLanes") props.onChange({ ...config, [tab]: { ...config[tab], [laneCount]: defaults[tab][laneCount] } });
    else {
      const shortcuts = { ...config.shortcuts };
      for (const shortcut of SHORTCUTS.filter((item) => item.scope === tab)) shortcuts[shortcut.id] = defaults.shortcuts[shortcut.id];
      props.onChange({ ...config, shortcuts });
    }
  };

  const waiting = (target: Capture) => capture !== null && JSON.stringify(capture) === JSON.stringify(target);
  const addButton = (target: Capture) => waiting(target)
    ? <button className="btn small capture-waiting" onClick={() => setCapture(null)}>キーを押してください…（やめる）</button>
    : <button className="btn ghost small" onClick={() => setCapture(target)}>＋ 追加</button>;

  const laneRows = (which: "editorLanes" | "playtestLanes") => (
    <>
      <div className="import-lane-count">
        <span>レーン数</span>
        <button className="btn small" disabled={laneCount <= MIN_LANES} onClick={() => setLaneCount(laneCount - 1)}>−</button>
        <strong className="mono">{laneCount}</strong>
        <button className="btn small" disabled={laneCount >= MAX_LANES} onClick={() => setLaneCount(laneCount + 1)}>＋</button>
        <span className="settings-note">レーン数ごとに別々に覚えます</span>
      </div>
      <table className="mapping-table key-table">
        <tbody>
          {(config[which][laneCount] ?? []).map((codes, lane) => (
            <tr key={lane}>
              <td className="key-name">レーン {lane + 1}</td>
              <td>
                <div className="key-chips">
                  {codes.map((code) => <span key={code} className="key-chip">{codeLabel(code)}<button aria-label={`${codeLabel(code)} を外す`} onClick={() => removeLaneKey(which, lane, code)}>×</button></span>)}
                  {!codes.length ? <span className="settings-note">なし</span> : null}
                  {addButton({ kind: "lane", which, lane })}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );

  const shortcutRows = (scope: ShortcutScope) => (
    <table className="mapping-table key-table">
      <tbody>
        {SHORTCUTS.filter((item) => item.scope === scope).map((shortcut) => (
          <tr key={shortcut.id}>
            <td className="key-name">{shortcut.label}{shortcut.shiftVariant ? <small>{shortcut.shiftVariant}</small> : null}</td>
            <td>
              <div className="key-chips">
                {(config.shortcuts[shortcut.id] ?? []).map((binding) => <span key={bindingLabel(binding)} className="key-chip">{bindingLabel(binding)}<button aria-label={`${bindingLabel(binding)} を外す`} onClick={() => removeBinding(shortcut.id, binding)}>×</button></span>)}
                {!(config.shortcuts[shortcut.id] ?? []).length ? <span className="settings-note">なし</span> : null}
                {addButton({ kind: "shortcut", id: shortcut.id })}
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <div className="dialog-backdrop" onPointerDown={(event) => { if (event.target === event.currentTarget && !capture) props.onClose(); }}>
      <section className="settings-dialog import-dialog key-dialog" role="dialog" aria-modal="true" aria-label="キー設定">
        <header>
          <h2>キー設定</h2>
          <button className="btn ghost" onClick={props.onClose} disabled={Boolean(capture)}>閉じる <kbd>Esc</kbd></button>
        </header>
        <nav className="diff-tabs key-tabs" aria-label="キー設定の種類">
          {TABS.map((item) => <button key={item.value} className={tab === item.value ? "active" : ""} onClick={() => { setCapture(null); setTab(item.value); }}>{item.label}</button>)}
        </nav>
        <div className="settings-body">
          <section className="settings-section">
            {tab === "editorLanes" ? laneRows("editorLanes") : tab === "playtestLanes" ? laneRows("playtestLanes") : shortcutRows(tab)}
            <p className="settings-note">キーは押した位置で覚えます（JIS 配列・US 配列のどちらでも同じ場所）。1つの操作に複数のキーを割り当てられます。変更はすぐに効きます。</p>
          </section>
          {conflicts.length ? <section className="settings-section">
            <h3 className="warn-text">同じキーを2つ以上の操作に使っています（{laneCount}レーン）</h3>
            <ul className="warning-list">{conflicts.map((item) => <li key={item}>{item}</li>)}</ul>
            <p className="settings-note">重なっていると、レーンのキーよりショートカットが優先されます。</p>
          </section> : null}
        </div>
        <footer className="dialog-footer">
          <span className="settings-note" />
          <button className="btn ghost" onClick={resetTab}>このタブを初期設定に戻す{tab === "editorLanes" || tab === "playtestLanes" ? `（${laneCount}レーン）` : ""}</button>
          <button className="btn primary" onClick={props.onClose} disabled={Boolean(capture)}>完了</button>
        </footer>
      </section>
    </div>
  );
}
