import { describe, expect, it } from "vitest";
import { exportChartJson, exportChartMidi, exportDifficulty } from "./exporters";
import { csvTimeUnit, importChartCsv } from "./csv";
import { changeTiming, newProject, withChart } from "./project";
import { ChartNote } from "./model";

const notes: ChartNote[] = [
  { id: "a", lane: 0, tick: 0, kind: "tap" },
  { id: "b", lane: 2, tick: 960, kind: "long-start", longId: "L" },
  { id: "c", lane: 2, tick: 2880, kind: "long-end", longId: "L" },
];
const project = withChart(changeTiming(newProject("曲", "曲.wav"), { bpm: 120, offsetUs: 500_000, tempoChanges: [{ tick: 1920, bpm: 240 }], meterChanges: [{ measure: 1, numerator: 3, denominator: 4 }] }), "HARD", { notes });

describe("CSV with time units", () => {
  it("writes seconds, milliseconds or beats and reads them back", () => {
    const seconds = exportDifficulty(project, "HARD", { format: "csv", unit: "s", midiBaseNote: 60 }) as string;
    const ms = exportDifficulty(project, "HARD", { format: "csv", unit: "ms", midiBaseNote: 60 }) as string;
    const beats = exportDifficulty(project, "HARD", { format: "csv", unit: "beat", midiBaseNote: 60 }) as string;
    expect(seconds.split("\r\n")[2]).toBe("1.000000, 0, 0, 2, 0, 0");
    // 1拍目 1.0秒、2拍目まで 120BPM、その先 240BPM → 3拍目は 1.5 + 0.25 = 1.75秒
    expect(ms.split("\r\n").slice(0, 4)).toEqual(["﻿#ミリ秒, レーン1, レーン2, レーン3, レーン4, レーン5", "500, 1, 0, 0, 0, 0", "1000, 0, 0, 2, 0, 0", "1750, 0, 0, 3, 0, 0"]);
    expect(beats.split("\r\n")[3]).toBe("3, 0, 0, 3, 0, 0");
    for (const csv of [seconds, ms, beats]) {
      expect(importChartCsv(csv, project.timing, 5).map((note) => [note.lane, note.tick, note.kind])).toEqual(notes.map((note) => [note.lane, note.tick, note.kind]));
    }
    expect(csvTimeUnit(beats)).toBe("beat");
    expect(csvTimeUnit("1.0, 1")).toBe("s");
  });
});

describe("JSON", () => {
  it("lists notes with the chosen unit and the timing", () => {
    const json = JSON.parse(exportChartJson(project, "HARD", "ms"));
    expect(json).toMatchObject({ title: "曲", difficulty: "Hard", laneCount: 5, timeUnit: "ms" });
    expect(json.notes).toEqual([{ lane: 0, type: "tap", time: 500 }, { lane: 2, type: "long", time: 1000, endTime: 1750 }]);
    expect(json.timing.tempoChanges).toEqual([{ time: 1500, beat: 2, bpm: 240 }]);
    expect(json.timing.meterChanges).toEqual([{ measure: 2, time: 1500 + 500, beat: 4, numerator: 3, denominator: 4 }]);
  });
});

describe("MIDI", () => {
  const bytes = exportChartMidi(project, ["HARD"], 60);
  const text = (start: number, length: number) => String.fromCharCode(...bytes.slice(start, start + length));

  it("writes a format 1 file with 960 ticks per quarter and a track per difficulty", () => {
    expect(text(0, 4)).toBe("MThd");
    expect([...bytes.slice(8, 14)]).toEqual([0, 1, 0, 2, 3, 192]);
  });

  it("contains tempo, time signature and the notes", () => {
    const all = [...bytes];
    const find = (sequence: number[]) => all.findIndex((_, index) => sequence.every((value, offset) => all[index + offset] === value));
    expect(find([0xff, 0x51, 0x03, 0x07, 0xa1, 0x20])).toBeGreaterThan(0); // 120 BPM = 500000 µs
    expect(find([0xff, 0x51, 0x03, 0x03, 0xd0, 0x90])).toBeGreaterThan(0); // 240 BPM = 250000 µs
    expect(find([0xff, 0x58, 0x04, 3, 2, 24, 8])).toBeGreaterThan(0); // 3/4
    expect(find([0x90, 60, 100])).toBeGreaterThan(0);
    expect(find([0x90, 62, 100])).toBeGreaterThan(0);
  });

  it("rejects notes outside the MIDI range", () => {
    expect(() => exportChartMidi(project, ["HARD"], 125)).toThrow("0〜127");
  });
});
