/**
 * キー設定。レーンのキー（エディタ用・テストプレイ用、レーン数ごと）とショートカットを、アプリの設定として保存する。
 * キーは押した位置（KeyboardEvent.code）で覚えるので、JIS 配列でも US 配列でも同じ場所のキーになる。
 */
import { IS_MAC } from "./keys";
import { MAX_LANES, MIN_LANES, defaultEditorLaneCodes, defaultPlaytestLaneCodes } from "./lanes";

export interface KeyBinding {
  code: string;
  /** Ctrl（Mac は ⌘）。 */
  mod?: boolean;
  shift?: boolean;
  alt?: boolean;
}

export type ShortcutScope = "editor" | "playtest";

export interface ShortcutDefinition {
  id: string;
  scope: ShortcutScope;
  label: string;
  /** Shift を押したときに別の動きになる操作（照合では Shift を見ない）。 */
  shiftVariant?: string;
  /** レーンのキーと同じでもよい（テストプレイの開始は、プレイ中でないときだけ効くため）。 */
  laneOverlapOk?: boolean;
  defaults: KeyBinding[];
}

export const SHORTCUTS: ShortcutDefinition[] = [
  { id: "playPause", scope: "editor", label: "再生／停止", shiftVariant: "Shift と一緒に押すと、停止して開始位置へ戻る", defaults: [{ code: "Space" }] },
  { id: "placementToggle", scope: "editor", label: "タップ／ロングを切り替え", defaults: [{ code: "Tab" }] },
  { id: "gridFiner", scope: "editor", label: "グリッドを細かく", defaults: [{ code: "Equal" }, { code: "Equal", shift: true }, { code: "Semicolon", shift: true }, { code: "NumpadAdd" }] },
  { id: "gridCoarser", scope: "editor", label: "グリッドを粗く", defaults: [{ code: "Minus" }, { code: "Minus", shift: true }, { code: "NumpadSubtract" }] },
  { id: "cursorUp", scope: "editor", label: "カーソル・選択を上へ", shiftVariant: "Shift と一緒に押すと、時間で範囲選択", defaults: [{ code: "ArrowUp" }] },
  { id: "cursorDown", scope: "editor", label: "カーソル・選択を下へ", shiftVariant: "Shift と一緒に押すと、時間で範囲選択", defaults: [{ code: "ArrowDown" }] },
  { id: "laneLeft", scope: "editor", label: "選択を左のレーンへ", defaults: [{ code: "ArrowLeft" }] },
  { id: "laneRight", scope: "editor", label: "選択を右のレーンへ", defaults: [{ code: "ArrowRight" }] },
  { id: "deleteSelection", scope: "editor", label: "選択を消す", defaults: [{ code: "Delete" }, { code: "Backspace" }] },
  { id: "clearSelection", scope: "editor", label: "選択を解除", defaults: [{ code: "Enter" }, { code: "Escape" }] },
  { id: "selectAll", scope: "editor", label: "すべて選択", defaults: [{ code: "KeyA", mod: true }] },
  { id: "copy", scope: "editor", label: "コピー", defaults: [{ code: "KeyC", mod: true }] },
  { id: "cut", scope: "editor", label: "切り取り", defaults: [{ code: "KeyX", mod: true }] },
  { id: "paste", scope: "editor", label: "貼り付け（カーソル位置へ）", defaults: [{ code: "KeyV", mod: true }] },
  { id: "mirror", scope: "editor", label: "左右反転", defaults: [{ code: "KeyR", mod: true }] },
  { id: "undo", scope: "editor", label: "元に戻す", defaults: [{ code: "KeyZ", mod: true }] },
  { id: "redo", scope: "editor", label: "やり直し", defaults: [{ code: "KeyY", mod: true }, { code: "KeyZ", mod: true, shift: true }] },
  { id: "save", scope: "editor", label: "譜面ファイルに保存", defaults: [{ code: "KeyS", mod: true }] },
  { id: "tapSound", scope: "editor", label: "タップ音 ON／OFF", defaults: [{ code: "KeyM" }] },
  { id: "playtestStart", scope: "playtest", label: "スタート／リトライ", laneOverlapOk: true, defaults: [{ code: "Enter" }, { code: "KeyJ" }] },
  { id: "playtestExit", scope: "playtest", label: "編集へ戻る", defaults: [{ code: "Escape" }] },
  { id: "playtestSpeedUp", scope: "playtest", label: "ノーツを速く", defaults: [{ code: "ArrowUp" }] },
  { id: "playtestSpeedDown", scope: "playtest", label: "ノーツを遅く", defaults: [{ code: "ArrowDown" }] },
  { id: "playtestAdjustPlus", scope: "playtest", label: "音ズレ補正 ＋", defaults: [{ code: "ArrowRight" }] },
  { id: "playtestAdjustMinus", scope: "playtest", label: "音ズレ補正 −", defaults: [{ code: "ArrowLeft" }] },
  { id: "playtestAuto", scope: "playtest", label: "オートプレイ ON／OFF", defaults: [{ code: "Tab" }] },
];

export interface KeyConfig {
  /** レーン数 → レーンごとのキー（エディタでカーソル位置に置く）。 */
  editorLanes: Record<number, string[][]>;
  /** レーン数 → レーンごとのキー（テストプレイで叩く）。 */
  playtestLanes: Record<number, string[][]>;
  shortcuts: Record<string, KeyBinding[]>;
}

const STORAGE_KEY = "open-chart-editor:key-config";

export function defaultKeyConfig(): KeyConfig {
  const editorLanes: Record<number, string[][]> = {};
  const playtestLanes: Record<number, string[][]> = {};
  for (let count = MIN_LANES; count <= MAX_LANES; count += 1) {
    editorLanes[count] = defaultEditorLaneCodes(count).map((code) => [code]);
    playtestLanes[count] = defaultPlaytestLaneCodes(count).map((codes) => [...codes]);
  }
  const shortcuts: Record<string, KeyBinding[]> = {};
  for (const shortcut of SHORTCUTS) shortcuts[shortcut.id] = shortcut.defaults.map((binding) => ({ ...binding }));
  return { editorLanes, playtestLanes, shortcuts };
}

function isCodeLists(value: unknown, laneCount: number): value is string[][] {
  return Array.isArray(value) && value.length === laneCount && value.every((codes) => Array.isArray(codes) && codes.every((code) => typeof code === "string"));
}

function isBindings(value: unknown): value is KeyBinding[] {
  return Array.isArray(value) && value.every((binding) => binding && typeof binding === "object" && typeof (binding as KeyBinding).code === "string");
}

/** 保存した設定を読む。足りない・壊れたところは初期設定で埋める。 */
export function loadKeyConfig(): KeyConfig {
  const config = defaultKeyConfig();
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<KeyConfig> | null;
    if (!parsed) return config;
    for (let count = MIN_LANES; count <= MAX_LANES; count += 1) {
      if (isCodeLists(parsed.editorLanes?.[count], count)) config.editorLanes[count] = parsed.editorLanes![count];
      if (isCodeLists(parsed.playtestLanes?.[count], count)) config.playtestLanes[count] = parsed.playtestLanes![count];
    }
    for (const shortcut of SHORTCUTS) {
      const saved = parsed.shortcuts?.[shortcut.id];
      if (isBindings(saved)) config.shortcuts[shortcut.id] = saved.map(({ code, mod, shift, alt }) => ({ code, ...(mod ? { mod } : {}), ...(shift ? { shift } : {}), ...(alt ? { alt } : {}) }));
    }
  } catch { /* 読めなければ初期設定 */ }
  return config;
}

export function saveKeyConfig(config: KeyConfig): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(config)); } catch { /* 保存できなくても今は効く */ }
}

interface KeyEventLike { code: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }

function bindingMatches(binding: KeyBinding, event: KeyEventLike, ignoreShift: boolean): boolean {
  return binding.code === event.code
    && Boolean(binding.mod) === (event.ctrlKey || event.metaKey)
    && Boolean(binding.alt) === event.altKey
    && (ignoreShift || Boolean(binding.shift) === event.shiftKey);
}

/** 押したキーに当たるショートカットの id。 */
export function matchShortcut(config: KeyConfig, scope: ShortcutScope, event: KeyEventLike): string | undefined {
  for (const shortcut of SHORTCUTS) {
    if (shortcut.scope !== scope) continue;
    if ((config.shortcuts[shortcut.id] ?? []).some((binding) => bindingMatches(binding, event, Boolean(shortcut.shiftVariant)))) return shortcut.id;
  }
  return undefined;
}

/** エディタで置くレーン（修飾キーなし。Shift は見ない）。 */
export function editorLaneForEvent(config: KeyConfig, laneCount: number, event: KeyEventLike): number | undefined {
  if (event.ctrlKey || event.metaKey || event.altKey) return undefined;
  const index = (config.editorLanes[laneCount] ?? []).findIndex((codes) => codes.includes(event.code));
  return index >= 0 ? index : undefined;
}

/** テストプレイで叩くレーン（修飾キーは見ない）。 */
export function playtestLaneForEvent(config: KeyConfig, laneCount: number, code: string): number | undefined {
  const index = (config.playtestLanes[laneCount] ?? []).findIndex((codes) => codes.includes(code));
  return index >= 0 ? index : undefined;
}

const CODE_LABELS: Record<string, string> = {
  Space: "Space", Enter: "Enter", Escape: "Esc", Tab: "Tab", Backspace: "BS", Delete: "Del",
  ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→",
  Semicolon: ";", Quote: ":", Comma: ",", Period: ".", Slash: "/", Backslash: "\\", IntlRo: "\\", IntlYen: "¥",
  BracketLeft: "@", BracketRight: "[", Backquote: "半/全", Minus: "-", Equal: "^", NumpadAdd: "Num+", NumpadSubtract: "Num-",
  ShiftLeft: "左Shift", ShiftRight: "右Shift", ControlLeft: "左Ctrl", ControlRight: "右Ctrl", AltLeft: "左Alt", AltRight: "右Alt",
};

/** キーの名前（JIS 配列で見える文字に寄せる）。 */
export function codeLabel(code: string): string {
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Numpad") && /\d$/.test(code)) return `Num${code.slice(6)}`;
  return CODE_LABELS[code] ?? code;
}

export function bindingLabel(binding: KeyBinding): string {
  const parts: string[] = [];
  if (binding.mod) parts.push(IS_MAC ? "⌘" : "Ctrl");
  if (binding.alt) parts.push(IS_MAC ? "⌥" : "Alt");
  if (binding.shift) parts.push("Shift");
  parts.push(codeLabel(binding.code));
  return parts.join("+");
}

export function bindingFromEvent(event: KeyEventLike): KeyBinding {
  return { code: event.code, ...(event.ctrlKey || event.metaKey ? { mod: true } : {}), ...(event.shiftKey ? { shift: true } : {}), ...(event.altKey ? { alt: true } : {}) };
}

export function sameBinding(a: KeyBinding, b: KeyBinding): boolean {
  return a.code === b.code && Boolean(a.mod) === Boolean(b.mod) && Boolean(a.shift) === Boolean(b.shift) && Boolean(a.alt) === Boolean(b.alt);
}

/** 同じ場面で同じキーを2つ以上の操作に使っていたら、その説明を返す。 */
export function keyConflicts(config: KeyConfig, laneCount: number): string[] {
  const conflicts: string[] = [];
  const check = (scope: ShortcutScope, lanes: string[][], laneName: string) => {
    const uses = new Map<string, string[]>();
    const add = (key: string, what: string) => uses.set(key, [...(uses.get(key) ?? []), what]);
    lanes.forEach((codes, index) => codes.forEach((code) => add(`${code}|`, `${laneName} ${index + 1}`)));
    for (const shortcut of SHORTCUTS.filter((item) => item.scope === scope && !item.laneOverlapOk)) {
      for (const binding of config.shortcuts[shortcut.id] ?? []) {
        // レーンのキーは修飾キーなしで照合するので、修飾キーなしのショートカットだけがぶつかる
        add(`${binding.code}|${binding.mod ? "m" : ""}${binding.alt ? "a" : ""}${binding.shift && !shortcut.shiftVariant ? "s" : ""}`, shortcut.label);
      }
    }
    for (const [key, whats] of uses) {
      const unique = [...new Set(whats)];
      if (unique.length > 1) conflicts.push(`${codeLabel(key.split("|")[0])}：${unique.join("・")}`);
    }
  };
  check("editor", config.editorLanes[laneCount] ?? [], "置くキー レーン");
  check("playtest", config.playtestLanes[laneCount] ?? [], "テストプレイ レーン");
  return conflicts;
}
