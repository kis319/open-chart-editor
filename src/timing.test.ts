import { describe, expect, it } from "vitest";
import { bpmAtTick, measureToTick, normalizeMeterChanges, normalizeTempoChanges, sameTempo, secondsToTick, tickToMeasure, tickToSeconds } from "./timing";
import { changeTiming, chartOf, newProject, withChart } from "./project";

describe("tempo map", () => {
  const timing = { bpm: 120, offsetUs: 500_000, tempoChanges: [{ tick: 3840, bpm: 240 }] };

  it("converts ticks to seconds across a BPM change", () => {
    expect(tickToSeconds(0, timing)).toBeCloseTo(0.5, 9);
    expect(tickToSeconds(3840, timing)).toBeCloseTo(2.5, 9); // 120BPM で4拍 = 2秒
    expect(tickToSeconds(3840 + 960, timing)).toBeCloseTo(2.75, 9); // 240BPM で1拍 = 0.25秒
  });

  it("converts seconds back to ticks across a BPM change", () => {
    expect(secondsToTick(2.5, timing)).toBe(3840);
    expect(secondsToTick(2.75, timing)).toBe(4800);
    expect(secondsToTick(1.5, timing)).toBe(1920);
  });

  it("reports the BPM in effect at a tick", () => {
    expect(bpmAtTick(3839, timing)).toBe(120);
    expect(bpmAtTick(3840, timing)).toBe(240);
  });

  it("rejects invalid tempo changes and sorts them", () => {
    expect(normalizeTempoChanges([{ tick: 960, bpm: 90 }, { tick: 480, bpm: 100 }]).map((change) => change.tick)).toEqual([480, 960]);
    expect(() => normalizeTempoChanges([{ tick: 0, bpm: 90 }])).toThrow();
    expect(() => normalizeTempoChanges([{ tick: 960, bpm: 0 }])).toThrow();
  });

  it("compares tempo maps ignoring order", () => {
    expect(sameTempo(timing, { ...timing, tempoChanges: [{ tick: 3840, bpm: 240 }] })).toBe(true);
    expect(sameTempo(timing, { bpm: 120, offsetUs: 500_000 })).toBe(false);
  });

  it("keeps the seconds of notes when a BPM change is added", () => {
    const project = withChart(newProject("s", "s.wav"), "EASY", { notes: [{ id: "a", lane: 0, tick: 7680, kind: "tap" }] });
    const retimed = changeTiming(project, { tempoChanges: [{ tick: 3840, bpm: 240 }] });
    expect(chartOf(retimed, "EASY").notes[0].tick).toBe(3840 + 7680);
    expect(retimed.timing.tempoChanges).toEqual([{ tick: 3840, bpm: 240 }]);
  });
});

describe("meter map", () => {
  const meter = { meterChanges: [{ measure: 2, numerator: 3, denominator: 4 }, { measure: 4, numerator: 7, denominator: 8 }] };

  it("converts measures to ticks with changing meters", () => {
    expect(measureToTick(2, meter)).toBe(7680);
    expect(measureToTick(3, meter)).toBe(7680 + 2880);
    expect(measureToTick(4, meter)).toBe(7680 + 5760);
    expect(measureToTick(5, meter)).toBe(7680 + 5760 + 3360);
  });

  it("converts ticks to fractional measures", () => {
    expect(tickToMeasure(7680 + 1440, meter)).toBeCloseTo(2.5, 9);
    expect(tickToMeasure(1920, meter)).toBeCloseTo(0.5, 9);
  });

  it("rejects invalid meters", () => {
    expect(() => normalizeMeterChanges([{ measure: 1, numerator: 3, denominator: 3 }])).toThrow();
    expect(() => normalizeMeterChanges([{ measure: -1, numerator: 3, denominator: 4 }])).toThrow();
  });
});
