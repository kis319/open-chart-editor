import { playtestLaneForCode } from "./lanes";
import { describe, expect, it } from "vitest";
import { ChartNote } from "./model";
import {
  takeDueNotes,
  GREAT_WINDOW_SECONDS,
  PLAYTEST_ADJUST_MS_DEFAULT,
  LONG_RELEASE_GRACE_SECONDS,
  PERFECT_WINDOW_SECONDS,
  buildPlaytestNotes,
  calculatePlaytestScore,
  clampPlaytestAdjustMs,
  judgePlaytestTiming,
  longSuccessSeconds,
  playtestAudibleSeconds,
  playtestLeadInChartSeconds,
  playtestTimingOffset,
  playtestTravelSeconds,
  shouldDrawPlaytestNote,
} from "./playtestEngine";

describe("playtest input", () => {
  it("maps S D F/J K L to five lanes", () => {
    expect(["KeyS", "KeyD", "KeyF", "KeyJ", "KeyK", "KeyL"].map((code) => playtestLaneForCode(code, 5))).toEqual([0, 1, 2, 2, 3, 4]);
  });

  it("uses ±40 ms for PERFECT and ±80 ms for GREAT", () => {
    expect(PERFECT_WINDOW_SECONDS).toBe(0.04);
    expect(judgePlaytestTiming(0.035)).toBe("perfect");
    expect(judgePlaytestTiming(-0.045)).toBe("great");
    expect(judgePlaytestTiming(PERFECT_WINDOW_SECONDS)).toBe("perfect");
    expect(judgePlaytestTiming(-PERFECT_WINDOW_SECONDS)).toBe("perfect");
    expect(judgePlaytestTiming(GREAT_WINDOW_SECONDS)).toBe("great");
    expect(judgePlaytestTiming(-GREAT_WINDOW_SECONDS)).toBe("great");
    expect(judgePlaytestTiming(GREAT_WINDOW_SECONDS + 0.001)).toBeUndefined();
  });

  it("reports GREAT timing as FAST or LATE in milliseconds", () => {
    expect(playtestTimingOffset(-0.0514)).toEqual({ direction: "FAST", milliseconds: 51 });
    expect(playtestTimingOffset(0.0676)).toEqual({ direction: "LATE", milliseconds: 68 });
  });
});

describe("playtest lead-in", () => {
  it("moves the chart from two seconds before the start position to the exact start", () => {
    expect(playtestLeadInChartSeconds(0, 0)).toBe(-2);
    expect(playtestLeadInChartSeconds(0, 1)).toBe(-1);
    expect(playtestLeadInChartSeconds(0, 2)).toBe(0);
    expect(playtestLeadInChartSeconds(10, 3)).toBe(10);
  });
});

describe("playtest chart conversion", () => {
  it("turns a long pair into one playable note", () => {
    const notes: ChartNote[] = [
      { id: "tap", lane: 0, tick: 0, kind: "tap" },
      { id: "start", lane: 2, tick: 960, kind: "long-start", longId: "long" },
      { id: "end", lane: 2, tick: 1920, kind: "long-end", longId: "long" },
    ];
    expect(buildPlaytestNotes(notes, { bpm: 120, offsetUs: 0 })).toEqual([
      { id: "tap", lane: 0, startSeconds: 0, kind: "tap" },
      { id: "start", lane: 2, startSeconds: 0.5, endSeconds: 1, successSeconds: 0.8, kind: "long" },
    ]);
  });

  it("allows release a fixed number of milliseconds before the long end", () => {
    expect(LONG_RELEASE_GRACE_SECONDS).toBe(0.2);
    expect(longSuccessSeconds(1, 2)).toBe(1.8);
    expect(longSuccessSeconds(1, 1.1)).toBe(1);
  });

  it("hides taps when judged and longs when their end reaches the judge line", () => {
    const tap = { id: "tap", lane: 0, startSeconds: 1, kind: "tap" as const };
    const long = { id: "long", lane: 1, startSeconds: 1, endSeconds: 2, successSeconds: 1.8, kind: "long" as const };
    expect(shouldDrawPlaytestNote(tap, false, 1)).toBe(true);
    expect(shouldDrawPlaytestNote(tap, true, 1)).toBe(false);
    expect(shouldDrawPlaytestNote(long, true, 1.999)).toBe(true);
    expect(shouldDrawPlaytestNote(long, false, 2)).toBe(false);
  });
});

describe("playtest score and speed", () => {
  it("scores GREAT at half the value of PERFECT against one million", () => {
    expect(calculatePlaytestScore(4, 4, 0)).toBe(1_000_000);
    expect(calculatePlaytestScore(4, 2, 2)).toBe(750_000);
    expect(calculatePlaytestScore(4, 0, 4)).toBe(500_000);
    expect(calculatePlaytestScore(4, 0, 0)).toBe(0);
  });

  it("maps speeds 1 to 40 to shorter travel times", () => {
    expect(playtestTravelSeconds(1)).toBeCloseTo(5.2);
    expect(playtestTravelSeconds(20)).toBeCloseTo(1);
    expect(playtestTravelSeconds(40)).toBeCloseTo(0.25);
    expect(playtestTravelSeconds(10)).toBeGreaterThan(playtestTravelSeconds(11));
    expect(playtestTravelSeconds(20)).toBeGreaterThan(playtestTravelSeconds(21));
    expect(playtestTravelSeconds(39)).toBeGreaterThan(playtestTravelSeconds(40));
  });
});

describe("playtest audible clock", () => {
  it("lags the media clock by the tap-sound advance and the output latency, then the manual adjustment", () => {
    expect(playtestAudibleSeconds(10, 0.03, 0)).toBeCloseTo(10 - 0.05 - 0.03, 9);
    expect(playtestAudibleSeconds(10, 0.03, 20)).toBeCloseTo(10 - 0.05 - 0.03 - 0.02, 9);
    expect(playtestAudibleSeconds(10, -1, -50)).toBeCloseTo(10 - 0.05 + 0.05, 9);
    expect(() => playtestAudibleSeconds(Number.NaN, 0, 0)).toThrow();
  });

  it("defaults the manual adjustment to -120 ms", () => {
    expect(PLAYTEST_ADJUST_MS_DEFAULT).toBe(-120);
    expect(clampPlaytestAdjustMs(PLAYTEST_ADJUST_MS_DEFAULT)).toBe(-120);
  });

  it("keeps the manual adjustment on 5 ms steps within ±300 ms", () => {
    expect(clampPlaytestAdjustMs(12)).toBe(10);
    expect(clampPlaytestAdjustMs(999)).toBe(300);
    expect(clampPlaytestAdjustMs(-999)).toBe(-300);
    expect(clampPlaytestAdjustMs(Number.NaN)).toBe(0);
  });
});

describe("オートプレイ", () => {
  const note = (id: string, startSeconds: number) => ({ id, lane: 0, startSeconds, kind: "tap" as const });
  const notes = [note("a", 1), note("b", 1), note("c", 2), note("d", 3)];

  it("指定した時刻までに始まるノーツを、続きから順に取り出す", () => {
    expect(takeDueNotes(notes, 0, 0.5)).toEqual({ due: [], next: 0 });
    const first = takeDueNotes(notes, 0, 1);
    expect(first.due.map((item) => item.id)).toEqual(["a", "b"]);
    const second = takeDueNotes(notes, first.next, 2.5);
    expect(second).toEqual({ due: [notes[2]], next: 3 });
    expect(takeDueNotes(notes, second.next, 10)).toEqual({ due: [notes[3]], next: 4 });
    expect(takeDueNotes(notes, 4, 10)).toEqual({ due: [], next: 4 });
  });
});
