/**
 * 譜面の書き出し（CSV・JSON・MIDI）。
 * - CSV：1行が1つの時刻、列がレーン（csv.ts）。
 * - JSON：ノーツを1つずつ並べた形。時刻の単位を選べる。
 * - MIDI：レーンを音の高さに、ロングを音の長さにする。テンポと拍子も入れる（単位の指定は使わない）。
 */
import { exportChartCsv } from "./csv";
import { ChartNote, validateNotes } from "./model";
import { Project, chartOf } from "./project";
import { PPQ, measureToTick, normalizeMeterChanges, normalizeTempoChanges } from "./timing";
import { TimeUnit, tickToUnit } from "./timeUnit";

export type ExportFormat = "csv" | "json" | "midi";

export const EXPORT_FORMATS: { value: ExportFormat; label: string; extension: string; hint: string }[] = [
  { value: "csv", label: "CSV", extension: "csv", hint: "1行が1つの時刻、列がレーン（0=なし 1=タップ 2=ロング開始 3=ロング終了）" },
  { value: "json", label: "JSON", extension: "json", hint: "ノーツを1つずつ並べた形。BPM・拍子の変化も入ります" },
  { value: "midi", label: "MIDI", extension: "mid", hint: "レーンを音の高さ、ロングを音の長さにします。テンポと拍子も入ります" },
];

export interface ExportOptions {
  format: ExportFormat;
  unit: TimeUnit;
  /** MIDI でレーン1に当てる音の高さ（60 = C4）。 */
  midiBaseNote: number;
}

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = { format: "csv", unit: "s", midiBaseNote: 60 };

export function exportExtension(format: ExportFormat): string {
  return EXPORT_FORMATS.find((item) => item.value === format)?.extension ?? format;
}

function round(value: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function longPairs(notes: ChartNote[]): { lane: number; tick: number; endTick?: number }[] {
  const ends = new Map(notes.filter((note) => note.kind === "long-end").map((note) => [note.longId, note.tick]));
  return notes
    .filter((note) => note.kind !== "long-end")
    .map((note) => ({ lane: note.lane, tick: note.tick, ...(note.kind === "long-start" ? { endTick: ends.get(note.longId) } : {}) }))
    .sort((a, b) => a.tick - b.tick || a.lane - b.lane);
}

/** JSON。lane は 0 始まり。time（と endTime）は選んだ単位。 */
export function exportChartJson(project: Project, difficultyId: string, unit: TimeUnit): string {
  const chart = chartOf(project, difficultyId);
  const errors = validateNotes(chart.notes, project.laneCount);
  if (errors.length) throw new Error(errors.join("\n"));
  const timing = project.timing;
  const digits = unit === "ms" ? 3 : 6;
  const time = (tick: number) => round(tickToUnit(tick, timing, unit), digits);
  const difficulty = project.difficulties.find((item) => item.id === difficultyId);
  const document = {
    format: "open-chart-editor-export",
    version: 1,
    title: project.title,
    difficulty: difficulty?.label ?? difficultyId,
    laneCount: project.laneCount,
    timeUnit: unit,
    timing: {
      bpm: timing.bpm,
      offsetMs: round(timing.offsetUs / 1000, 3),
      tempoChanges: normalizeTempoChanges(timing.tempoChanges).map((change) => ({ time: time(change.tick), beat: round(change.tick / PPQ, 6), bpm: change.bpm })),
      meterChanges: normalizeMeterChanges(timing.meterChanges).map((change) => {
        const tick = measureToTick(change.measure, timing);
        return { measure: change.measure + 1, time: time(tick), beat: round(tick / PPQ, 6), numerator: change.numerator, denominator: change.denominator };
      }),
    },
    notes: longPairs(chart.notes).map((note) => ({
      lane: note.lane,
      type: note.endTick === undefined ? "tap" : "long",
      time: time(note.tick),
      ...(note.endTick === undefined ? {} : { endTime: time(note.endTick) }),
    })),
  };
  return JSON.stringify(document, null, 2) + "\n";
}

// ---- MIDI ----

function variableLength(value: number): number[] {
  const bytes = [value & 0x7f];
  let rest = value >> 7;
  while (rest > 0) { bytes.unshift((rest & 0x7f) | 0x80); rest >>= 7; }
  return bytes;
}

function textBytes(text: string): number[] {
  return [...new TextEncoder().encode(text)];
}

interface MidiEvent { tick: number; order: number; bytes: number[] }

function track(events: MidiEvent[]): number[] {
  const sorted = [...events].sort((a, b) => a.tick - b.tick || a.order - b.order);
  const body: number[] = [];
  let last = 0;
  for (const event of sorted) {
    body.push(...variableLength(event.tick - last), ...event.bytes);
    last = event.tick;
  }
  body.push(0x00, 0xff, 0x2f, 0x00);
  return [0x4d, 0x54, 0x72, 0x6b, (body.length >>> 24) & 0xff, (body.length >>> 16) & 0xff, (body.length >>> 8) & 0xff, body.length & 0xff, ...body];
}

function metaText(tick: number, type: number, text: string): MidiEvent {
  const bytes = textBytes(text);
  return { tick, order: 0, bytes: [0xff, type, ...variableLength(bytes.length), ...bytes] };
}

/**
 * MIDI（SMF 形式1）。1トラック目にテンポ・拍子、続くトラックに難易度ごとのノーツ（difficultyIds の順）。
 * タップは16分音符の長さ（同じレーンの次のノーツより前で切る）。Offset は MIDI に入らないので、文字として残す。
 */
export function exportChartMidi(project: Project, difficultyIds: string[], baseNote: number): Uint8Array {
  if (!Number.isInteger(baseNote) || baseNote < 0 || baseNote + project.laneCount - 1 > 127) throw new Error("MIDI の音の高さは 0〜127 に収まるようにしてください。");
  const timing = project.timing;
  const conductor: MidiEvent[] = [
    metaText(0, 0x03, project.title),
    metaText(0, 0x01, `Open Chart Editor / offset ${round(timing.offsetUs / 1000, 3)} ms`),
  ];
  const tempo = (tick: number, bpm: number): MidiEvent => {
    const micro = Math.max(1, Math.min(0xffffff, Math.round(60_000_000 / bpm)));
    return { tick, order: 1, bytes: [0xff, 0x51, 0x03, (micro >> 16) & 0xff, (micro >> 8) & 0xff, micro & 0xff] };
  };
  conductor.push(tempo(0, timing.bpm), ...normalizeTempoChanges(timing.tempoChanges).map((change) => tempo(change.tick, change.bpm)));
  const meters = normalizeMeterChanges(timing.meterChanges);
  if (!meters.some((meter) => meter.measure === 0)) meters.unshift({ measure: 0, numerator: 4, denominator: 4 });
  for (const meter of meters) {
    conductor.push({ tick: measureToTick(meter.measure, timing), order: 1, bytes: [0xff, 0x58, 0x04, meter.numerator, Math.log2(meter.denominator), 24, 8] });
  }

  const tracks = [track(conductor)];
  for (const difficultyId of difficultyIds) {
    const chart = chartOf(project, difficultyId);
    const label = project.difficulties.find((item) => item.id === difficultyId)?.label ?? difficultyId;
    const notes = longPairs(chart.notes);
    const events: MidiEvent[] = [metaText(0, 0x03, label)];
    const nextOnLane = (lane: number, tick: number) => notes.find((note) => note.lane === lane && note.tick > tick)?.tick;
    for (const note of notes) {
      const pitch = baseNote + note.lane;
      const next = nextOnLane(note.lane, note.tick);
      let end = note.endTick ?? note.tick + PPQ / 4;
      if (next !== undefined) end = Math.min(end, next);
      end = Math.max(end, note.tick + 1);
      events.push({ tick: note.tick, order: 3, bytes: [0x90, pitch, 100] });
      events.push({ tick: end, order: 2, bytes: [0x80, pitch, 0] });
    }
    tracks.push(track(events));
  }
  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, (tracks.length >> 8) & 0xff, tracks.length & 0xff, (PPQ >> 8) & 0xff, PPQ & 0xff];
  return new Uint8Array([...header, ...tracks.flat()]);
}

/** 1つの難易度を書き出す。CSV・JSON は文字列、MIDI はバイト列。 */
export function exportDifficulty(project: Project, difficultyId: string, options: ExportOptions): string | Uint8Array {
  if (options.format === "midi") return exportChartMidi(project, [difficultyId], options.midiBaseNote);
  if (options.format === "json") return exportChartJson(project, difficultyId, options.unit);
  return "﻿" + exportChartCsv(chartOf(project, difficultyId).notes, project.timing, project.laneCount, options.unit);
}
