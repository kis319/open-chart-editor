import { describe, expect, it } from "vitest";
import { ChartNote } from "./model";
import { changeTiming, chartOf, decodeProject, encodeProject, joinPath, newProject, projectPathForAudio, withChart } from "./project";
import { libraryFromFolder } from "./library";
import { chartCsvFileName, safeFileName } from "./csv";
import { tickToSeconds } from "./timing";

const notes: ChartNote[] = [
  { id: "a", lane: 0, tick: 0, kind: "tap" },
  { id: "b", lane: 2, tick: 960, kind: "long-start", longId: "L" },
  { id: "c", lane: 2, tick: 1920, kind: "long-end", longId: "L" },
];

describe("project file", () => {
  it("round-trips timing, charts and locks", () => {
    let project = newProject("曲", "曲.wav");
    project = changeTiming(project, { bpm: 150, offsetUs: 12_000, tempoChanges: [{ tick: 3840, bpm: 200 }], meterChanges: [{ measure: 2, numerator: 3, denominator: 4 }] });
    project = withChart(project, "HARD", { notes, locked: true });
    const loaded = decodeProject(encodeProject(project));
    expect(loaded.timing).toEqual(project.timing);
    expect(loaded.audio).toBe("曲.wav");
    expect(chartOf(loaded, "HARD").locked).toBe(true);
    expect(chartOf(loaded, "HARD").notes.map((note) => [note.lane, note.tick, note.kind])).toEqual(notes.map((note) => [note.lane, note.tick, note.kind]));
    const longIds = chartOf(loaded, "HARD").notes.filter((note) => note.longId).map((note) => note.longId);
    expect(new Set(longIds).size).toBe(1);
    expect(chartOf(loaded, "EASY").notes).toEqual([]);
  });

  it("writes one note per line so diffs stay readable", () => {
    const text = encodeProject(withChart(newProject("s", "s.wav"), "EASY", { notes }));
    expect(text).toContain("        [0,0,0],\n");
    expect(text).toContain('"format": "open-chart-editor"');
  });

  it("rejects files that are not projects or are damaged", () => {
    expect(() => decodeProject("{}")).toThrow("譜面ファイルではありません");
    expect(() => decodeProject("not json")).toThrow("JSON");
    const text = encodeProject(withChart(newProject("s", "s.wav"), "EASY", { notes }));
    expect(() => decodeProject(text.replace("[0,0,0]", "[9,0,0]"))).toThrow();
    expect(() => decodeProject(text.replace('"version": 1', '"version": 99'))).toThrow("新しい版");
  });

  it("keeps note seconds when the BPM changes and keeps ticks when nudging the offset", () => {
    const project = withChart(newProject("s", "s.wav"), "EASY", { notes });
    const faster = changeTiming(project, { bpm: 240 });
    expect(tickToSeconds(chartOf(faster, "EASY").notes[1].tick, faster.timing)).toBeCloseTo(tickToSeconds(960, project.timing), 6);
    const nudged = changeTiming(project, { offsetUs: 10_000 }, false);
    expect(chartOf(nudged, "EASY").notes.map((note) => note.tick)).toEqual([0, 960, 1920]);
  });

  it("puts the project next to the audio", () => {
    expect(projectPathForAudio("C:\\music\\a.song.wav")).toBe("C:\\music\\a.song.ocep");
    expect(projectPathForAudio("/Users/me/a.mp3")).toBe("/Users/me/a.ocep");
    expect(joinPath("C:\\music", "sub/a.wav")).toBe("C:\\music\\sub\\a.wav");
    expect(joinPath("/Users/me", "a.wav")).toBe("/Users/me/a.wav");
  });
});

describe("library", () => {
  it("pairs audio with the project of the same name and keeps project-only songs", () => {
    const items = libraryFromFolder([
      { relativePath: "B/two.mp3", path: "D:\\m\\B\\two.mp3", kind: "audio" },
      { relativePath: "one.wav", path: "D:\\m\\one.wav", kind: "audio" },
      { relativePath: "one.ocep", path: "D:\\m\\one.ocep", kind: "project" },
      { relativePath: "lost.ocep", path: "D:\\m\\lost.ocep", kind: "project" },
    ]);
    expect(items.map((item) => [item.folder, item.title, item.hasProject, Boolean(item.audioPath)])).toEqual([
      ["", "lost", true, false],
      ["", "one", true, true],
      ["B", "two", false, true],
    ]);
  });
});

describe("review fixes", () => {
  it("keeps a title that looks like the internal notes marker", () => {
    const project = withChart(newProject("@@notes0@@", "@@notes1@@"), "HARD", { notes: [{ id: "a", lane: 0, tick: 0, kind: "tap" }] });
    const decoded = decodeProject(encodeProject(project));
    expect(decoded.title).toBe("@@notes0@@");
    expect(decoded.audio).toBe("@@notes1@@");
    expect(chartOf(decoded, "HARD").notes).toHaveLength(1);
  });

  it("does not let a song title leave the export folder", () => {
    expect(chartCsvFileName("../outside", "HARD")).toBe(".._outside_hard.csv");
    expect(safeFileName("..")).toBe("_");
    expect(safeFileName("a:b*c?")).toBe("a_b_c_");
    expect(safeFileName("CON")).toBe("CON_");
    expect(safeFileName("nul.txt")).toBe("nul.txt_");
  });
});
