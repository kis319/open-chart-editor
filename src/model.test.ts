import { describe, expect, it } from "vitest";
import { chartCsvFileName, exportChartCsv, importChartCsv } from "./csv";
import { copySelection, mirrorSelected, moveSelected, pasteClipboard, placeNote, toggleNoteAt } from "./editorState";
import { ChartNote, adjacentGridTick, gridCycleValues, gridStepTicks, shiftOffsetByBeats, snapTickToGrid, tickToSeconds, validateNotes } from "./model";

import { compensateTapProcessingDelay, findAttackOffsetSeconds, playableNoteTicksBetween, previewStartSecondsAtCursor } from "./preview";

const notes: ChartNote[] = [
  { id: "tap", lane: 2, tick: 0, kind: "tap" },
  { id: "start", lane: 4, tick: 120, kind: "long-start", longId: "long" },
  { id: "end", lane: 4, tick: 480, kind: "long-end", longId: "long" },
];

describe("grid", () => {
  it("supports the preset denominators exactly", () => {
    expect([4, 8, 16, 12, 24, 32].map(gridStepTicks)).toEqual([960, 480, 240, 320, 160, 120]);
  });

  it("cycles presets in UI order with custom N last", () => {
    expect(gridCycleValues(20)).toEqual([4, 8, 16, 12, 24, 32, 20]);
    expect(gridCycleValues(16)).toEqual([4, 8, 16, 12, 24, 32]);
  });

  it("rejects a denominator that PPQ cannot represent", () => {
    expect(() => gridStepTicks(7)).toThrow("正確に表せません");
  });

  it("snaps a preview stop position to the nearest active grid", () => {
    expect(snapTickToGrid(350, 16)).toBe(240);
    expect(snapTickToGrid(370, 16)).toBe(480);
    expect(snapTickToGrid(-50, 16)).toBe(0);
  });

  it("moves an off-grid cursor to the adjacent grid line", () => {
    expect(adjacentGridTick(350, 16, 1)).toBe(480);
    expect(adjacentGridTick(350, 16, -1)).toBe(240);
    expect(adjacentGridTick(480, 16, 1)).toBe(720);
    expect(adjacentGridTick(480, 16, -1)).toBe(240);
    expect(adjacentGridTick(50, 16, -1)).toBe(0);
  });
});

describe("offset", () => {
  it("shifts the offset by exactly one BPM-relative beat", () => {
    expect(shiftOffsetByBeats(250_000, 120, 1)).toBe(750_000);
    expect(shiftOffsetByBeats(250_000, 120, -1)).toBe(-250_000);
  });

  it("rounds fractional microseconds for decimal BPM", () => {
    expect(shiftOffsetByBeats(0, 140, 1)).toBe(428_571);
  });
});

describe("CSV", () => {
  it("uses a lowercase difficulty in the exported file name", () => {
    expect(chartCsvFileName("Song", "EXPERT")).toBe("Song_expert.csv");
  });

  it("round-trips tap and long notes", () => {
    const csv = exportChartCsv(notes, { bpm: 120, offsetUs: 1000 });
    const imported = importChartCsv(csv, { bpm: 120, offsetUs: 1000 });
    expect(imported.map(({ lane, tick, kind }) => ({ lane, tick, kind }))).toEqual(
      notes.map(({ lane, tick, kind }) => ({ lane, tick, kind })),
    );
  });

  it("merges lanes at the same timestamp", () => {
    const csv = exportChartCsv([
      { id: "a", lane: 0, tick: 0, kind: "tap" },
      { id: "b", lane: 1, tick: 0, kind: "tap" },
    ], { bpm: 120, offsetUs: 1000 });
    expect(csv).toContain("0.001000, 1, 1, 0, 0, 0");
  });

  it("applies positive offset as delayed music time", () => {
    expect(tickToSeconds(0, { bpm: 120, offsetUs: 250_000 })).toBe(0.25);
  });
});

describe("editing", () => {
  it("places a long note with its end exactly one beat later", () => {
    const placed = placeNote([], "long", 2, 240);
    expect(placed.map(({ lane, tick, kind }) => ({ lane, tick, kind }))).toEqual([
      { lane: 2, tick: 240, kind: "long-start" },
      { lane: 2, tick: 1200, kind: "long-end" },
    ]);
    expect(validateNotes(placed)).toEqual([]);
  });

  it("removes an existing note instead of placing from a lane key", () => {
    expect(toggleNoteAt(notes, "tap", 2, 0)).toEqual(notes.filter((note) => note.id !== "tap"));
  });

  it("removes both endpoints when a lane key hits a long endpoint", () => {
    expect(toggleNoteAt(notes, "long", 4, 120)).toEqual([notes[0]]);
    expect(toggleNoteAt(notes, "long", 4, 480)).toEqual([notes[0]]);
  });

  it("resizes a long note when one endpoint moves vertically", () => {
    const moved = moveSelected(notes, new Set(["start"]), 0, 120);
    expect(moved.filter((note) => note.longId === "long").map(({ lane, tick }) => ({ lane, tick })))
      .toEqual([{ lane: 4, tick: 240 }, { lane: 4, tick: 480 }]);
  });

  it("moves both endpoints to the same lane when one endpoint moves horizontally", () => {
    const moved = moveSelected(notes, new Set(["start"]), -1, 0);
    expect(moved.filter((note) => note.longId === "long").map(({ lane, tick }) => ({ lane, tick })))
      .toEqual([{ lane: 3, tick: 120 }, { lane: 3, tick: 480 }]);
  });

  it("rejects zero-length or reversed long notes", () => {
    expect(() => moveSelected(notes, new Set(["start"]), 0, 360)).toThrow();
    expect(() => moveSelected(notes, new Set(["start"]), 0, 480)).toThrow("範囲が不正");
  });

  it("copies and pastes a complete long note", () => {
    const clipboard = copySelection(notes, new Set(["end"]));
    const result = pasteClipboard([], clipboard, 0, 960);
    expect(result.notes).toHaveLength(2);
    expect(validateNotes(result.notes)).toEqual([]);
  });

  it("keeps the original lanes when pasting a selection that does not start at lane 1", () => {
    const source: ChartNote[] = [
      { id: "x", lane: 2, tick: 0, kind: "tap" },
      { id: "y", lane: 4, tick: 240, kind: "tap" },
    ];
    const result = pasteClipboard(source, copySelection(source, new Set(["x", "y"])), 0, 3840);
    expect(result.notes.filter((note) => result.selectedIds.has(note.id)).map((note) => [note.lane, note.tick])).toEqual([[2, 3840], [4, 4080]]);
  });

  it("rejects collisions while moving", () => {
    expect(() => moveSelected(notes, new Set(["tap"]), 2, 120)).toThrow("既存ノーツ");
  });

  it("mirrors selected notes across five lanes and keeps long endpoints together", () => {
    const mirrored = mirrorSelected(notes, new Set(["tap", "start"]));
    expect(mirrored.map(({ id, lane }) => ({ id, lane }))).toEqual([
      { id: "tap", lane: 2 },
      { id: "start", lane: 0 },
      { id: "end", lane: 0 },
    ]);
  });

  it("rejects a mirror collision with an unselected note", () => {
    const collisionNotes: ChartNote[] = [
      { id: "left", lane: 0, tick: 0, kind: "tap" },
      { id: "right", lane: 4, tick: 0, kind: "tap" },
    ];
    expect(() => mirrorSelected(collisionNotes, new Set(["left"]))).toThrow("既存ノーツ");
  });
});

describe("preview", () => {
  it("starts preview from the cursor and clamps it to the audio range", () => {
    expect(previewStartSecondsAtCursor(960, { bpm: 120, offsetUs: 250_000 }, 10)).toBe(0.75);
    expect(previewStartSecondsAtCursor(0, { bpm: 120, offsetUs: -250_000 }, 10)).toBe(0);
    expect(previewStartSecondsAtCursor(96_000, { bpm: 120, offsetUs: 0 }, 10)).toBe(10);
  });

  it("plays taps and long starts once per timestamp, but not long ends", () => {
    expect(playableNoteTicksBetween(notes, -1, 480)).toEqual([0, 120]);
  });

  it("only returns notes newly crossed by the preview window", () => {
    expect(playableNoteTicksBetween(notes, 0, 119)).toEqual([]);
    expect(playableNoteTicksBetween(notes, 0, 120)).toEqual([120]);
  });

  it("schedules tap audio 50 ms early after cancelling the limiter pre-delay", () => {
    expect(compensateTapProcessingDelay(0.1)).toBeCloseTo(0.044);
    expect(compensateTapProcessingDelay(0.003)).toBe(0);
  });

  it("finds the audible attack and retains a short pre-roll", () => {
    const samples = new Float32Array(1000);
    samples[560] = 0.8;
    expect(findAttackOffsetSeconds([samples], 10_000)).toBeCloseTo(0.055);
  });

  it("rejects a silent tap sound", () => {
    expect(() => findAttackOffsetSeconds([new Float32Array(100)], 48_000)).toThrow("無音");
  });
});

describe("csv offset", () => {
  it("writes the time including the offset", () => {
    const notes: ChartNote[] = [{ id: "a", kind: "tap", lane: 0, tick: 0 }];
    expect(exportChartCsv(notes, { bpm: 120, offsetUs: 250_000 }).split(/\r?\n/).find((line) => /^\d/.test(line))).toMatch(/^0\.250000,/);
  });
});
