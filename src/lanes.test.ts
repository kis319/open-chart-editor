import { describe, expect, it } from "vitest";
import { MAX_LANES, defaultEditorLaneCodes, playtestLaneForCode, playtestLaneLabels } from "./lanes";
import { addDifficulty, chartOf, moveDifficulty, newProject, removeDifficulty, renameDifficulty, setLaneCount, withChart } from "./project";
import { exportChartCsv, importChartCsv } from "./csv";
import { mirrorSelected } from "./editorState";
import { ChartNote } from "./model";

describe("lane keys", () => {
  it("has a default layout for every supported lane count", () => {
    expect(defaultEditorLaneCodes(5)).toEqual(["KeyA", "KeyW", "KeyS", "KeyE", "KeyD"]);
    expect(playtestLaneLabels(5)).toEqual(["S", "D", "F / J", "K", "L"]);
    for (let count = 1; count <= MAX_LANES; count += 1) {
      expect(playtestLaneLabels(count)).toHaveLength(count);
      expect(defaultEditorLaneCodes(count)).toHaveLength(count);
    }
    expect(playtestLaneForCode("Semicolon", 8)).toBe(7);
    expect(playtestLaneForCode("KeyA", 5)).toBeUndefined();
  });
});

describe("lane count", () => {
  const notes: ChartNote[] = [{ id: "a", lane: 6, tick: 0, kind: "tap" }, { id: "b", lane: 0, tick: 960, kind: "tap" }];

  it("refuses to drop lanes that still have notes", () => {
    const project = withChart(setLaneCount(newProject("s", "s.wav"), 7), "HARD", { notes });
    expect(() => setLaneCount(project, 6)).toThrow("Hard");
    expect(setLaneCount(project, 8).laneCount).toBe(8);
  });

  it("writes and reads CSV with as many columns as lanes", () => {
    const csv = exportChartCsv(notes, { bpm: 120, offsetUs: 0 }, 7);
    expect(csv.split("\r\n")[0]).toBe("#秒, レーン1, レーン2, レーン3, レーン4, レーン5, レーン6, レーン7");
    expect(importChartCsv(csv, { bpm: 120, offsetUs: 0 }, 7).map((note) => note.lane).sort()).toEqual([0, 6]);
    expect(() => importChartCsv(csv, { bpm: 120, offsetUs: 0 }, 5)).toThrow("列");
  });

  it("mirrors around the middle of the current lane count", () => {
    expect(mirrorSelected(notes, new Set(["a", "b"]), 7).map((note) => note.lane)).toEqual([0, 6]);
  });
});

describe("difficulties", () => {
  it("adds, renames, reorders and removes difficulties without touching other charts", () => {
    let project = withChart(newProject("s", "s.wav"), "EASY", { notes: [{ id: "x", lane: 0, tick: 0, kind: "tap" }] });
    const added = addDifficulty(project, " Master ");
    project = added.project;
    expect(project.difficulties.at(-1)).toEqual({ id: added.id, label: "Master" });
    expect(() => addDifficulty(project, "master")).toThrow("もうあります");
    expect(() => addDifficulty(project, "a/b")).toThrow("使えません");
    project = renameDifficulty(project, "EASY", "Beginner");
    expect(chartOf(project, "EASY").notes).toHaveLength(1);
    project = moveDifficulty(project, added.id, -1);
    expect(project.difficulties.map((item) => item.label)).toEqual(["Beginner", "Normal", "Hard", "Master", "Expert"]);
    project = removeDifficulty(project, "EASY");
    expect(project.charts.EASY).toBeUndefined();
    expect(project.difficulties).toHaveLength(4);
  });
});
