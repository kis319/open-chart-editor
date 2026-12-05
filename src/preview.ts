import { ChartNote, TimingSpec, tickToSeconds } from "./model";

// タップ音のリミッター（DynamicsCompressor）の先読みで遅れる分
export const TAP_LIMITER_PRE_DELAY_SECONDS = 0.006;
// 音源の再生位置が実際に聞こえる音より先に進む分。タップ音とテストプレイの判定をこの分早める
export const TAP_FIXED_ADVANCE_SECONDS = 0.05;
// プレビュー中、この秒数先までのタップ音を予約しておく
export const TAP_SCHEDULE_LOOKAHEAD_SECONDS = 0.12;

export function compensateTapProcessingDelay(delaySeconds: number): number {
  return Math.max(0, delaySeconds - TAP_LIMITER_PRE_DELAY_SECONDS - TAP_FIXED_ADVANCE_SECONDS);
}

export function findAttackOffsetSeconds(
  channels: readonly Float32Array[],
  sampleRate: number,
  thresholdRatio = 0.08,
  preRollSeconds = 0.001,
): number {
  if (!channels.length || !(sampleRate > 0)) throw new Error("タップ音の波形またはサンプルレートが不正です。");
  let peak = 0;
  for (const channel of channels) {
    for (const sample of channel) peak = Math.max(peak, Math.abs(sample));
  }
  if (peak === 0) throw new Error("タップ音源が無音です。");
  const threshold = peak * thresholdRatio;
  const length = Math.max(...channels.map((channel) => channel.length));
  for (let index = 0; index < length; index += 1) {
    if (channels.some((channel) => Math.abs(channel[index] ?? 0) >= threshold)) {
      return Math.max(0, index / sampleRate - preRollSeconds);
    }
  }
  throw new Error("タップ音源のアタックを検出できませんでした。");
}

export function previewStartSecondsAtCursor(
  cursorTick: number,
  timing: TimingSpec,
  durationSeconds: number,
): number {
  if (!(durationSeconds >= 0) || !Number.isFinite(durationSeconds)) throw new Error("楽曲の長さが不正です。");
  return Math.min(durationSeconds, Math.max(0, tickToSeconds(cursorTick, timing)));
}

export function playableNoteTicksBetween(notes: ChartNote[], fromExclusive: number, toInclusive: number): number[] {
  if (toInclusive <= fromExclusive) return [];
  return [...new Set(notes
    .filter((note) => (note.kind === "tap" || note.kind === "long-start") && note.tick > fromExclusive && note.tick <= toInclusive)
    .map((note) => note.tick))]
    .sort((left, right) => left - right);
}
