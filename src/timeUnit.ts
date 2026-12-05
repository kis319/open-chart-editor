/** 書き出すときの時間の単位。秒・ミリ秒は音源の時刻（Offset を含む）、拍は譜面の頭（tick 0）からの4分音符の数。 */
import { PPQ, TimingSpec, secondsToTick, tickToSeconds } from "./timing";

export type TimeUnit = "s" | "ms" | "beat";

export const TIME_UNITS: { value: TimeUnit; label: string; csvHeader: string; hint: string }[] = [
  { value: "s", label: "秒", csvHeader: "秒", hint: "音源の頭からの秒（例 12.345678）" },
  { value: "ms", label: "ミリ秒", csvHeader: "ミリ秒", hint: "音源の頭からのミリ秒（例 12345.678）" },
  { value: "beat", label: "拍", csvHeader: "拍", hint: "譜面の頭からの拍（4分音符＝1、例 24.5）" },
];

export function timeUnitLabel(unit: TimeUnit): string {
  return TIME_UNITS.find((item) => item.value === unit)?.label ?? unit;
}

/** 小数の末尾の 0 を落とした文字列（拍・ミリ秒用）。 */
function trimmed(value: number, digits: number): string {
  const fixed = value.toFixed(digits);
  return fixed.includes(".") ? fixed.replace(/0+$/, "").replace(/\.$/, "") : fixed;
}

export function tickToUnit(tick: number, timing: TimingSpec, unit: TimeUnit): number {
  if (unit === "beat") return tick / PPQ;
  const seconds = tickToSeconds(tick, timing);
  return unit === "ms" ? seconds * 1000 : seconds;
}

/** 書き出す文字列。秒は小数6桁、ミリ秒は3桁まで、拍は6桁まで（末尾の 0 は落とす）。 */
export function formatTime(tick: number, timing: TimingSpec, unit: TimeUnit): string {
  const value = tickToUnit(tick, timing, unit);
  if (unit === "s") return value.toFixed(6);
  return trimmed(value, unit === "ms" ? 3 : 6);
}

export function unitToTick(value: number, timing: TimingSpec, unit: TimeUnit): number {
  if (unit === "beat") return Math.round(value * PPQ);
  return secondsToTick(unit === "ms" ? value / 1000 : value, timing);
}
