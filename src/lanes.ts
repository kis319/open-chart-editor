/** レーン数と、レーンごとのキーの割り当て。 */
export const MIN_LANES = 1;
export const MAX_LANES = 10;

export function validateLaneCount(count: number): void {
  if (!Number.isInteger(count) || count < MIN_LANES || count > MAX_LANES) {
    throw new Error(`レーン数は${MIN_LANES}〜${MAX_LANES}の整数で指定してください。`);
  }
}

/** エディタでカーソル位置に置くキーの初期設定（KeyboardEvent.code）。5レーンは A W S E D、ほかは数字キー。 */
export function defaultEditorLaneCodes(laneCount: number): string[] {
  if (laneCount === 5) return ["KeyA", "KeyW", "KeyS", "KeyE", "KeyD"];
  return ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Digit0"].slice(0, laneCount);
}

/** テストプレイのキー（event.code）。1レーンに複数のキーを割り当てられる。 */
const PLAYTEST_LAYOUTS: Record<number, string[][]> = {
  1: [["Space"]],
  2: [["KeyF"], ["KeyJ"]],
  3: [["KeyF"], ["Space"], ["KeyJ"]],
  4: [["KeyD"], ["KeyF"], ["KeyJ"], ["KeyK"]],
  5: [["KeyS"], ["KeyD"], ["KeyF", "KeyJ"], ["KeyK"], ["KeyL"]],
  6: [["KeyS"], ["KeyD"], ["KeyF"], ["KeyJ"], ["KeyK"], ["KeyL"]],
  7: [["KeyS"], ["KeyD"], ["KeyF"], ["Space"], ["KeyJ"], ["KeyK"], ["KeyL"]],
  8: [["KeyA"], ["KeyS"], ["KeyD"], ["KeyF"], ["KeyJ"], ["KeyK"], ["KeyL"], ["Semicolon"]],
  9: [["KeyA"], ["KeyS"], ["KeyD"], ["KeyF"], ["Space"], ["KeyJ"], ["KeyK"], ["KeyL"], ["Semicolon"]],
  10: [["KeyA"], ["KeyS"], ["KeyD"], ["KeyF"], ["KeyV"], ["KeyN"], ["KeyJ"], ["KeyK"], ["KeyL"], ["Semicolon"]],
};

/** テストプレイのキーの初期設定。 */
export function defaultPlaytestLaneCodes(laneCount: number): string[][] {
  return playtestLaneCodes(laneCount);
}

export function playtestLaneCodes(laneCount: number): string[][] {
  validateLaneCount(laneCount);
  return PLAYTEST_LAYOUTS[laneCount];
}

export function playtestLaneForCode(code: string, laneCount: number): number | undefined {
  const index = playtestLaneCodes(laneCount).findIndex((codes) => codes.includes(code));
  return index >= 0 ? index : undefined;
}

function codeLabel(code: string): string {
  if (code.startsWith("Key")) return code.slice(3);
  if (code === "Semicolon") return ";";
  return code;
}

/** 画面に出すキーの名前（例：「F / J」）。 */
export function playtestLaneLabels(laneCount: number): string[] {
  return playtestLaneCodes(laneCount).map((codes) => codes.map(codeLabel).join(" / "));
}

/** テストプレイの曲を始める・やり直すキーが、どれかのレーンと重なるか。重なるときは Enter だけで始める。 */
export function playtestStartUsesJ(laneCount: number): boolean {
  return playtestLaneForCode("KeyJ", laneCount) !== undefined;
}
