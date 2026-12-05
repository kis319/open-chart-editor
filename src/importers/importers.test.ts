import { describe, expect, it } from "vitest";
import { parseBms } from "./bms";
import { parseOsu } from "./osu";
import { parseSm } from "./sm";
import { parseKsh, parseKson } from "./ksh";
import { applyImport, defaultMapping } from "./apply";
import { meterFromMeasureLength } from "./common";
import { chartOf, newProject } from "../project";
import { tickToSeconds } from "../timing";

describe(".bms", () => {
  const bms = [
    "#TITLE テスト曲",
    "#BPM 150",
    "#PLAYLEVEL 7",
    "#LNOBJ ZZ",
    "#00111:01000100",
    "#00116:01",
    "#00102:0.75",
    "#00203:B4",
    "#00218:0100ZZ00",
    "#00251:0101",
    "#00209:01",
  ].join("\n");

  it("reads keys, scratch, long notes, measure lengths and BPM changes", () => {
    const file = parseBms(bms, "a.bme");
    const chart = file.charts[0];
    expect(file.title).toBe("テスト曲");
    expect(chart.lanes.map((lane) => lane.label)).toEqual(["1P 1", "1P 6", "1P スクラッチ"]);
    // 1小節目（index 1）は 3/4 なので、その中の2つ目は 4 + 1.5 拍
    expect(chart.notes.filter((note) => note.lane === "11").map((note) => note.beat)).toEqual([4, 5.5, 7]);
    // 1小節目は 3/4（3拍）なので、2小節目（index 2）の頭は 4 + 3 = 7拍
    expect(chart.timing.meterChanges).toEqual([{ measure: 1, numerator: 3, denominator: 4 }, { measure: 2, numerator: 4, denominator: 4 }]);
    expect(chart.timing.tempoChanges).toEqual([{ beat: 7, bpm: 180 }]);
    expect(chart.notes.find((note) => note.lane === "18")).toMatchObject({ beat: 7, endBeat: 9 });
    expect(chart.notes.find((note) => note.lane === "11" && note.endBeat)).toMatchObject({ beat: 7, endBeat: 9 });
    expect(chart.warnings.some((warning) => warning.includes("停止"))).toBe(true);
  });

  it("turns measure lengths into meters", () => {
    expect(meterFromMeasureLength(0.75)).toMatchObject({ numerator: 3, denominator: 4, exact: true });
    expect(meterFromMeasureLength(0.5625)).toMatchObject({ numerator: 9, denominator: 16, exact: true });
    expect(meterFromMeasureLength(0.3).exact).toBe(false);
  });
});

describe(".osu", () => {
  const osu = [
    "osu file format v14",
    "[General]", "Mode: 3",
    "[Metadata]", "Title:Song", "Version:Hard",
    "[Difficulty]", "CircleSize:4",
    "[TimingPoints]", "1000,500,4,1,0,100,1,0", "3000,250,4,1,0,100,1,0", "3500,-100,4,1,0,100,0,0",
    "[HitObjects]", "64,192,1000,1,0,0:0:0:0:", "448,192,1500,128,0,2000:0:0:0:0:", "192,192,3250,1,0,0:0:0:0:",
  ].join("\n");

  it("reads columns, holds and BPM changes, and keeps times in seconds", () => {
    const chart = parseOsu(osu).charts[0];
    expect(chart.name).toBe("Hard");
    expect(chart.lanes).toHaveLength(4);
    expect(chart.timing.bpm).toBe(120);
    expect(chart.timing.offsetUs).toBe(1_000_000);
    expect(chart.notes.map((note) => [note.lane, note.beat, note.endBeat])).toEqual([["0", 0, undefined], ["3", 1, 2], ["1", 5, undefined]]);
    expect(chart.timing.tempoChanges.find((change) => change.bpm === 240)?.beat).toBe(4);
  });

  it("rejects other modes", () => {
    expect(() => parseOsu("[General]\nMode: 0\n")).toThrow("Mode: 3");
  });
});

describe(".sm / .ssc", () => {
  const sm = `#TITLE:Song;\n#OFFSET:-0.250;\n#BPMS:0.000=120.000,8.000=60.000;\n#STOPS:;\n#NOTES:\n     dance-single:\n     :\n     Hard:\n     9:\n     0,0,0,0,0:\n1000\n0200\n0300\nM001\n,\n0010\n0000\n;`;

  it("reads taps, holds and BPM changes and ignores mines", () => {
    const file = parseSm(sm);
    const chart = file.charts[0];
    expect(chart.lanes.map((lane) => lane.label)).toEqual(["←", "↓", "↑", "→"]);
    expect(chart.timing.offsetUs).toBe(250_000);
    expect(chart.timing.tempoChanges).toEqual([{ beat: 8, bpm: 60 }]);
    expect(chart.notes.map((note) => [note.lane, note.beat, note.endBeat])).toEqual([["0", 0, undefined], ["1", 1, 2], ["3", 3, undefined], ["2", 4, undefined]]);
    expect(chart.warnings.some((warning) => warning.includes("地雷"))).toBe(true);
  });
});

describe(".ksh / .kson", () => {
  const ksh = ["title=Song", "t=120", "o=500", "beat=4/4", "difficulty=extended", "level=15", "--",
    "1000|00|--", "2000|02|0-", "2000|10|:-", "0000|10|--", "--",
    "beat=3/4", "t=180", "0001|00|--", "--"].join("\n");

  it("reads BT and FX as six lanes, ignores lasers, and follows meter and BPM changes", () => {
    const chart = parseKsh(ksh).charts[0];
    expect(chart.name).toBe("EXTENDED Lv.15");
    expect(chart.lanes.map((lane) => lane.id)).toEqual(["BT-A", "BT-B", "BT-C", "BT-D", "FX-L", "FX-R"]);
    expect(chart.notes.find((note) => note.lane === "BT-A" && note.endBeat)).toMatchObject({ beat: 1, endBeat: 3 });
    expect(chart.notes.find((note) => note.lane === "FX-R")).toMatchObject({ beat: 1 });
    expect(chart.notes.find((note) => note.lane === "FX-L")).toMatchObject({ beat: 2, endBeat: 4 });
    expect(chart.notes.find((note) => note.lane === "BT-D")).toMatchObject({ beat: 4 });
    expect(chart.timing.meterChanges).toEqual([{ measure: 1, numerator: 3, denominator: 4 }]);
    expect(chart.timing.tempoChanges).toEqual([{ beat: 4, bpm: 180 }]);
    expect(chart.timing.offsetUs).toBe(500_000);
    expect(chart.warnings.some((warning) => warning.includes("つまみ"))).toBe(true);
  });

  it("reads kson", () => {
    const kson = JSON.stringify({ meta: { title: "S", level: 12, difficulty: 2 }, beat: { bpm: [[0, 150]], time_sig: [[0, [4, 4]]] }, note: { bt: [[0, [240, 480]], [], [], []], fx: [[], [[960, 0]]], laser: [[{}], []] }, audio: { bgm: { offset: 100 } } });
    const chart = parseKson(kson).charts[0];
    expect(chart.notes).toEqual([{ lane: "BT-A", beat: 0 }, { lane: "BT-A", beat: 1, endBeat: 3 }, { lane: "FX-R", beat: 4 }]);
    expect(chart.timing).toMatchObject({ bpm: 150, offsetUs: 100_000 });
  });
});

describe("applying an import", () => {
  const chart = parseOsu(["[General]", "Mode: 3", "[Difficulty]", "CircleSize:4", "[TimingPoints]", "0,500,4,1,0,100,1,0",
    "[HitObjects]", "64,192,0,1,0,0:0:0:0:", "192,192,500,1,0,0:0:0:0:", "320,192,1000,128,0,2000:0:0:0:0:", "448,192,1000,1,0,0:0:0:0:"].join("\n")).charts[0];

  it("maps lanes as chosen, skips unmapped lanes and imports timing", () => {
    const project = newProject("s", "s.wav");
    const mapping = { ...defaultMapping(chart, 5), "3": null, "0": 4 };
    const result = applyImport(project, chart, { difficultyId: "HARD", mapping, laneCount: 5, importTiming: true, replace: true });
    const notes = chartOf(result.project, "HARD").notes;
    expect(notes.map((note) => [note.lane, note.tick, note.kind])).toEqual([[4, 0, "tap"], [1, 960, "tap"], [2, 1920, "long-start"], [2, 3840, "long-end"]]);
    expect(result.skipped[0]).toContain("1個");
  });

  it("keeps the sound position when the song timing is kept", () => {
    const project = { ...newProject("s", "s.wav"), timing: { bpm: 60, offsetUs: 0, tempoChanges: [], meterChanges: [] } };
    const result = applyImport(project, chart, { difficultyId: "EASY", mapping: defaultMapping(chart, 5), laneCount: 5, importTiming: false, replace: true });
    const second = chartOf(result.project, "EASY").notes.find((note) => note.lane === 1)!;
    expect(tickToSeconds(second.tick, result.project.timing)).toBeCloseTo(0.5, 3);
  });

  it("does not add notes that collide with existing ones", () => {
    const project = newProject("s", "s.wav");
    const first = applyImport(project, chart, { difficultyId: "HARD", mapping: defaultMapping(chart, 5), laneCount: 5, importTiming: true, replace: true });
    const again = applyImport(first.project, chart, { difficultyId: "HARD", mapping: defaultMapping(chart, 5), laneCount: 5, importTiming: true, replace: false });
    expect(again.added).toBe(0);
    expect(again.skipped.join()).toContain("重なった");
  });
});

describe("review fixes", () => {
  it("uses a BPM change at beat 0 as the initial BPM", () => {
    const file = parseBms(["#BPM 120", "#00003:FF", "#00111:01"].join("\n"), "a.bms");
    const project = newProject("Song", "song.wav");
    const chart = file.charts[0];
    const result = applyImport(project, chart, { difficultyId: "HARD", mapping: defaultMapping(chart, 5), laneCount: 5, importTiming: true, replace: true });
    expect(result.project.timing.bpm).toBe(255);
  });

  it("skips notes that fall before beat 0 of the current song instead of stacking them", () => {
    const chart = parseOsu([
      "osu file format v14", "[General]", "AudioFilename: a.mp3", "Mode: 3", "[Difficulty]", "CircleSize:4",
      "[TimingPoints]", "0,500,4,1,0,100,1,0", "[HitObjects]", "64,192,0,1,0,0:0:0:0:", "64,192,250,1,0,0:0:0:0:", "64,192,1000,1,0,0:0:0:0:",
    ].join("\n")).charts[0];
    const project = newProject("Song", "song.wav");
    const shifted = { ...project, timing: { ...project.timing, offsetUs: 600_000 } };
    const result = applyImport(shifted, chart, { difficultyId: "HARD", mapping: defaultMapping(chart, 5), laneCount: 5, importTiming: false, replace: true });
    expect(chartOf(result.project, "HARD").notes).toHaveLength(1);
    expect(result.skipped.some((item) => item.includes("拍0より前"))).toBe(true);
  });

  it("reads a kson chart that only has FX notes, and warns about stops", () => {
    const file = parseKson(JSON.stringify({ meta: { title: "x" }, beat: { bpm: [[0, 120]], stop: [[240, 240]] }, note: { fx: [[0], [480]] } }));
    expect(file.charts[0].notes.map((note) => note.lane)).toEqual(["FX-L", "FX-R"]);
    expect(file.charts[0].warnings.some((item) => item.includes("停止"))).toBe(true);
  });
});
