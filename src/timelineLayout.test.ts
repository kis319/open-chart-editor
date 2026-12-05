import { describe, expect, it } from "vitest";
import { PPQ } from "./model";
import { tickAtColumnPosition, timelineColumnCount, timelineColumnRange, timelinePositionAtTick, validateTimelineLayout } from "./timelineLayout";

const measure = PPQ * 4;

describe("timeline layout", () => {
  it("lays out four measures per column", () => {
    const layout = { measuresPerColumn: 4, columnHeadMeasure: 1 };
    expect(timelinePositionAtTick(0, layout)).toEqual({ column: 0, local: 0 });
    expect(timelinePositionAtTick(4 * measure, layout)).toEqual({ column: 1, local: 0 });
    expect(timelinePositionAtTick(measure, layout)).toEqual({ column: 0, local: 0.25 });
  });

  it("raises visual density speed by using fewer measures per column", () => {
    const layout = { measuresPerColumn: 2, columnHeadMeasure: 1 };
    expect(timelinePositionAtTick(2 * measure, layout)).toEqual({ column: 1, local: 0 });
    expect(timelineColumnCount(8 * measure, layout)).toBe(4);
  });

  it("places measures one and two in a partial column when measure three is the column head", () => {
    const layout = { measuresPerColumn: 4, columnHeadMeasure: 3 };
    expect(timelineColumnRange(0, layout)).toMatchObject({ startTick: -2 * measure, endTick: 2 * measure });
    expect(timelinePositionAtTick(0, layout)).toEqual({ column: 0, local: 0.5 });
    expect(timelinePositionAtTick(2 * measure, layout)).toEqual({ column: 1, local: 0 });
  });

  it("continues regular column breaks after the selected head measure", () => {
    const layout = { measuresPerColumn: 4, columnHeadMeasure: 3 };
    expect(timelineColumnRange(1, layout)).toMatchObject({ startTick: 2 * measure, endTick: 6 * measure });
    expect(timelinePositionAtTick(6 * measure, layout)).toEqual({ column: 2, local: 0 });
  });

  it("rejects a column head outside the selected column density", () => {
    expect(() => validateTimelineLayout({ measuresPerColumn: 4, columnHeadMeasure: 5 })).toThrow("1〜4");
  });

  it("fits whole measures into each column when the meter changes", () => {
    // 3小節目（measure 2）から 3/4。4/4 が2小節で 7680 tick、3/4 は1小節 2880 tick。
    const layout = { measuresPerColumn: 4, columnHeadMeasure: 1, meter: { meterChanges: [{ measure: 2, numerator: 3, denominator: 4 }] } };
    expect(timelineColumnRange(0, layout)).toMatchObject({ startTick: 0, endTick: 2 * measure + 2 * 2880 });
    expect(timelinePositionAtTick(2 * measure + 2 * 2880, layout)).toEqual({ column: 1, local: 0 });
    expect(timelinePositionAtTick(2 * measure + 1440, layout)).toEqual({ column: 0, local: 0.625 });
    expect(tickAtColumnPosition(0, 0.625, layout)).toBe(2 * measure + 1440);
  });
});
