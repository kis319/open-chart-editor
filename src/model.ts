import { PPQ } from "./timing";

export { PPQ, secondsToTick, tickToSeconds } from "./timing";
export type { MeterChange, TempoChange, TimingSpec } from "./timing";

export const LANE_COUNT = 5;
export const GRID_OPTIONS = [4, 8, 16, 12, 24, 32] as const;

export type NoteKind = "tap" | "long-start" | "long-end";
export type PlacementKind = "tap" | "long";

export interface ChartNote {
  id: string;
  lane: number;
  tick: number;
  kind: NoteKind;
  longId?: string;
}

export interface ClipboardNote {
  /** 貼り付け先のレーン（0始まり）からのずれ。コピー元のレーンをそのまま保つため、貼り付け先は常にレーン0にしている。 */
  laneOffset: number;
  tickOffset: number;
  kind: NoteKind;
  longId?: string;
}

export function newId(prefix = "note"): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

export function gridStepTicks(denominator: number): number {
  if (!Number.isInteger(denominator) || denominator <= 0) {
    throw new Error("グリッド分母は1以上の整数で指定してください。");
  }
  const ticks = (PPQ * 4) / denominator;
  if (!Number.isInteger(ticks)) {
    throw new Error(`1/${denominator} は内部解像度 ${PPQ} PPQ で正確に表せません。`);
  }
  return ticks;
}

export function gridCycleValues(customDenominator: number): number[] {
  return [...GRID_OPTIONS, customDenominator].filter((value, index, values) => values.indexOf(value) === index);
}

export function snapTickToGrid(tick: number, denominator: number): number {
  if (!Number.isFinite(tick)) throw new Error("スナップ対象の時刻が不正です。");
  const step = gridStepTicks(denominator);
  return Math.max(0, Math.round(tick / step) * step);
}

export function adjacentGridTick(tick: number, denominator: number, direction: -1 | 1): number {
  if (!Number.isFinite(tick)) throw new Error("カーソル時刻が不正です。");
  const step = gridStepTicks(denominator);
  if (direction > 0) return (Math.floor(tick / step) + 1) * step;
  return Math.max(0, (Math.ceil(tick / step) - 1) * step);
}

export function shiftOffsetByBeats(offsetUs: number, bpm: number, beats: number): number {
  if (!(bpm > 0)) throw new Error("BPMは0より大きい値で指定してください。");
  if (!Number.isFinite(offsetUs) || !Number.isFinite(beats)) throw new Error("オフセットまたは拍数が不正です。");
  return Math.round(offsetUs + beats * 60_000_000 / bpm);
}

export function positionKey(lane: number, tick: number): string {
  return `${lane}:${tick}`;
}

export function validateNotes(notes: ChartNote[], laneCount = LANE_COUNT): string[] {
  const errors: string[] = [];
  const occupied = new Set<string>();
  const longs = new Map<string, ChartNote[]>();
  for (const note of notes) {
    if (!Number.isInteger(note.lane) || note.lane < 0 || note.lane >= laneCount) {
      errors.push(`不正なレーンです: ${note.lane + 1}`);
    }
    if (!Number.isInteger(note.tick) || note.tick < 0) errors.push(`不正な時刻です: ${note.tick}`);
    const key = positionKey(note.lane, note.tick);
    if (occupied.has(key)) errors.push(`同一座標に複数のノーツがあります: lane=${note.lane + 1}, tick=${note.tick}`);
    occupied.add(key);
    if (note.kind !== "tap") {
      if (!note.longId) errors.push("ロングノーツ端点にlongIdがありません。");
      else longs.set(note.longId, [...(longs.get(note.longId) ?? []), note]);
    }
  }
  for (const [longId, endpoints] of longs) {
    const start = endpoints.find((note) => note.kind === "long-start");
    const end = endpoints.find((note) => note.kind === "long-end");
    if (endpoints.length !== 2 || !start || !end) errors.push(`ロングノーツ ${longId} の開始・終了が対になっていません。`);
    else if (start.lane !== end.lane || start.tick >= end.tick) errors.push(`ロングノーツ ${longId} の範囲が不正です。`);
  }
  return errors;
}
