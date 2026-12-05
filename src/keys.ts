/** Mac では Ctrl の代わりに ⌘（Command）を使う。表示も合わせる。 */
export const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
export const MOD_LABEL = IS_MAC ? "⌘" : "Ctrl";

/** Ctrl（Mac では ⌘ も）が押されているか。 */
export function isModKey(event: { ctrlKey: boolean; metaKey: boolean }): boolean {
  return event.ctrlKey || event.metaKey;
}
