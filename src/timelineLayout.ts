import { TimingSpec, measureToTick, tickToMeasure } from "./timing";

/**
 * タイムラインの列への割り付け。位置は tick ではなく「何小節目か」で計算するので、
 * 拍子が変わっても各列はちょうど measuresPerColumn 小節ずつになり、小節線が列の頭にそろう。
 */
export interface TimelineLayout {
  measuresPerColumn: number;
  columnHeadMeasure: number;
  /** 拍子の変化。省略すると 4/4。 */
  meter?: Pick<TimingSpec, "meterChanges">;
}

export interface TimelinePosition {
  column: number;
  /** 列の下端を 0、上端を 1 とした位置。 */
  local: number;
}

export interface TimelineColumnRange {
  startTick: number;
  endTick: number;
  /** 列の下端・上端の小節位置（0始まり）。先頭の列は負になることがある。 */
  startMeasure: number;
  endMeasure: number;
}

const NO_METER: Pick<TimingSpec, "meterChanges"> = {};

export function validateTimelineLayout(layout: TimelineLayout): void {
  if (!Number.isInteger(layout.measuresPerColumn) || layout.measuresPerColumn < 1) {
    throw new Error("1列あたりの小節数は1以上の整数で指定してください。");
  }
  if (!Number.isInteger(layout.columnHeadMeasure) || layout.columnHeadMeasure < 1 || layout.columnHeadMeasure > layout.measuresPerColumn) {
    throw new Error(`列頭小節は1〜${layout.measuresPerColumn}の範囲で指定してください。`);
  }
}

function alignmentMeasure(layout: TimelineLayout): number {
  validateTimelineLayout(layout);
  return layout.columnHeadMeasure - 1;
}

export function timelinePositionAtTick(tick: number, layout: TimelineLayout): TimelinePosition {
  if (!Number.isFinite(tick) || tick < 0) throw new Error("タイムライン位置のtickが不正です。");
  const perColumn = layout.measuresPerColumn;
  const aligned = alignmentMeasure(layout);
  const measure = tickToMeasure(tick, layout.meter ?? NO_METER);
  if (aligned > 0 && measure < aligned) {
    return { column: 0, local: (measure - (aligned - perColumn)) / perColumn };
  }
  const relative = measure - aligned;
  const column = Math.floor(relative / perColumn);
  return {
    column: (aligned > 0 ? 1 : 0) + column,
    local: (relative - column * perColumn) / perColumn,
  };
}

export function timelineColumnRange(column: number, layout: TimelineLayout): TimelineColumnRange {
  if (!Number.isInteger(column) || column < 0) throw new Error("タイムラインの列番号が不正です。");
  const perColumn = layout.measuresPerColumn;
  const aligned = alignmentMeasure(layout);
  const startMeasure = aligned > 0 && column === 0
    ? aligned - perColumn
    : aligned + (column - (aligned > 0 ? 1 : 0)) * perColumn;
  const endMeasure = startMeasure + perColumn;
  const meter = layout.meter ?? NO_METER;
  return { startMeasure, endMeasure, startTick: measureToTick(startMeasure, meter), endTick: measureToTick(endMeasure, meter) };
}

/** 列の中の位置（0〜1）から tick（丸めない）。 */
export function tickAtColumnPosition(column: number, local: number, layout: TimelineLayout): number {
  const range = timelineColumnRange(column, layout);
  return measureToTick(range.startMeasure + local * layout.measuresPerColumn, layout.meter ?? NO_METER);
}

/** tick がその列のどこにあるか（0〜1。列の外なら範囲外の値）。 */
export function localPositionInColumn(tick: number, range: TimelineColumnRange, layout: TimelineLayout): number {
  return (tickToMeasure(tick, layout.meter ?? NO_METER) - range.startMeasure) / layout.measuresPerColumn;
}

export function timelineColumnCount(maxTick: number, layout: TimelineLayout): number {
  return timelinePositionAtTick(Math.max(0, Math.ceil(maxTick) - 1), layout).column + 1;
}
