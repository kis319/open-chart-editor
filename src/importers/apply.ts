/** 読み込んだ譜面を、レーンの割り当てに従って今の曲の1難易度に入れる。 */
import { ChartNote, newId, validateNotes } from "../model";
import { Project, changeTiming, chartOf, setLaneCount, withChart } from "../project";
import { secondsToTick, tickToSeconds } from "../timing";
import { ImportedChart, beatToTick, importedTimingSpec } from "./common";

/** 元のレーン id → このエディタのレーン番号（0始まり）。null は使わない。 */
export type LaneMapping = Record<string, number | null>;

export interface ImportOptions {
  difficultyId: string;
  mapping: LaneMapping;
  laneCount: number;
  /** 元の譜面の BPM・拍子・Offset で、曲のタイミングを置き換える。 */
  importTiming: boolean;
  /** true なら今の譜面を消して置き換える。false なら足す（重なるノーツは足さない）。 */
  replace: boolean;
}

export interface ImportResult {
  project: Project;
  added: number;
  skipped: string[];
}

/** 割り当ての初期値：元のレーンを左から順に、このエディタのレーンへ。余った元のレーンは使わない。 */
export function defaultMapping(chart: ImportedChart, laneCount: number): LaneMapping {
  const mapping: LaneMapping = {};
  chart.lanes.forEach((lane, index) => { mapping[lane.id] = index < laneCount ? index : null; });
  return mapping;
}

export function applyImport(project: Project, chart: ImportedChart, options: ImportOptions): ImportResult {
  let next = options.laneCount === project.laneCount ? project : setLaneCount(project, options.laneCount);
  const imported = importedTimingSpec(chart.timing);
  if (options.importTiming) next = changeTiming(next, imported);
  // 位置の決め方：タイミングごと読み込むなら拍をそのまま tick に。読み込まないなら、元の譜面での秒を今の曲の tick に直す。
  const toTick = (beat: number) => options.importTiming
    ? beatToTick(beat)
    : secondsToTick(tickToSeconds(beatToTick(beat), imported), next.timing);

  const existing = options.replace ? [] : chartOf(next, options.difficultyId).notes;
  const occupied = new Set(existing.map((note) => `${note.lane}:${note.tick}`));
  const longsByLane = new Map<number, { start: number; end: number }[]>();
  for (const start of existing.filter((note) => note.kind === "long-start")) {
    const end = existing.find((note) => note.kind === "long-end" && note.longId === start.longId);
    if (end) longsByLane.set(start.lane, [...(longsByLane.get(start.lane) ?? []), { start: start.tick, end: end.tick }]);
  }
  const insideLong = (lane: number, tick: number) => (longsByLane.get(lane) ?? []).some((range) => tick >= range.start && tick <= range.end);

  const added: ChartNote[] = [];
  let unmapped = 0;
  let collided = 0;
  let beforeStart = 0;
  const sorted = [...chart.notes].sort((a, b) => a.beat - b.beat);
  for (const note of sorted) {
    const lane = options.mapping[note.lane];
    if (lane === null || lane === undefined) { unmapped += 1; continue; }
    if (lane < 0 || lane >= options.laneCount) { unmapped += 1; continue; }
    const tick = toTick(note.beat);
    const endTick = note.endBeat === undefined ? undefined : toTick(note.endBeat);
    // 今の曲の拍0より前に来るノーツは置けない（先頭に寄せると、別の時刻のノーツが重なってしまう）
    if (tick < 0) { beforeStart += 1; continue; }
    const isLong = endTick !== undefined && endTick > tick;
    const blocked = occupied.has(`${lane}:${tick}`) || insideLong(lane, tick)
      || (isLong && (occupied.has(`${lane}:${endTick}`) || (longsByLane.get(lane) ?? []).some((range) => range.start <= endTick! && range.end >= tick)));
    if (blocked) { collided += 1; continue; }
    if (isLong) {
      const longId = newId("long");
      added.push({ id: newId(), lane, tick, kind: "long-start", longId }, { id: newId(), lane, tick: endTick!, kind: "long-end", longId });
      occupied.add(`${lane}:${tick}`);
      occupied.add(`${lane}:${endTick}`);
      longsByLane.set(lane, [...(longsByLane.get(lane) ?? []), { start: tick, end: endTick! }]);
    } else {
      added.push({ id: newId(), lane, tick, kind: "tap" });
      occupied.add(`${lane}:${tick}`);
    }
  }
  const notes = [...existing, ...added];
  const errors = validateNotes(notes, options.laneCount);
  if (errors.length) throw new Error(`読み込んだノーツに問題があります: ${errors.slice(0, 3).join(" / ")}`);
  const skipped: string[] = [];
  if (unmapped) skipped.push(`割り当てなしのレーンのノーツ ${unmapped}個`);
  if (beforeStart) skipped.push(`今の曲の拍0より前に来るノーツ ${beforeStart}個`);
  if (collided) skipped.push(`同じ位置・ロングの途中に重なったノーツ ${collided}個`);
  return { project: withChart(next, options.difficultyId, { notes }), added: notes.length - existing.length, skipped };
}
