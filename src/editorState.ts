import { ChartNote, ClipboardNote, LANE_COUNT, PPQ, PlacementKind, newId, positionKey, validateNotes } from "./model";

export function placeNote(notes: ChartNote[], placement: PlacementKind, lane: number, tick: number): ChartNote[] {
  if (notes.some((note) => positionKey(note.lane, note.tick) === positionKey(lane, tick))) {
    throw new Error("同じ座標には複数のノーツを配置できません。");
  }
  if (placement === "tap") return [...notes, { id: newId(), lane, tick, kind: "tap" }];
  const endTick = tick + PPQ;
  if (notes.some((note) => positionKey(note.lane, note.tick) === positionKey(lane, endTick))) {
    throw new Error("ロング終了位置に既存ノーツがあります。");
  }
  const longId = newId("long");
  return [
    ...notes,
    { id: newId(), lane, tick, kind: "long-start", longId },
    { id: newId(), lane, tick: endTick, kind: "long-end", longId },
  ];
}

export function deleteNoteById(notes: ChartNote[], id: string): ChartNote[] {
  const target = notes.find((note) => note.id === id);
  if (!target) return notes;
  if (!target.longId) return notes.filter((note) => note.id !== id);
  return notes.filter((note) => note.longId !== target.longId);
}

export function toggleNoteAt(notes: ChartNote[], placement: PlacementKind, lane: number, tick: number): ChartNote[] {
  const existing = notes.find((note) => note.lane === lane && note.tick === tick);
  return existing ? deleteNoteById(notes, existing.id) : placeNote(notes, placement, lane, tick);
}

export function notesAtSelection(notes: ChartNote[], selectedIds: Set<string>): ChartNote[] {
  return notes.filter((note) => selectedIds.has(note.id));
}

export function expandLongSelection(notes: ChartNote[], ids: Set<string>): Set<string> {
  const longIds = new Set(notes.filter((note) => ids.has(note.id) && note.longId).map((note) => note.longId!));
  return new Set(notes.filter((note) => ids.has(note.id) || (note.longId && longIds.has(note.longId))).map((note) => note.id));
}

export function moveSelected(
  notes: ChartNote[],
  selectedIds: Set<string>,
  laneDelta: number,
  tickDelta: number,
  laneCount = LANE_COUNT,
): ChartNote[] {
  const movingIds = new Set(selectedIds);
  if (laneDelta !== 0) {
    const selectedLongIds = new Set(notes.filter((note) => selectedIds.has(note.id) && note.longId).map((note) => note.longId!));
    for (const note of notes) if (note.longId && selectedLongIds.has(note.longId)) movingIds.add(note.id);
  }
  const moving = notes.filter((note) => movingIds.has(note.id));
  if (moving.some((note) => note.lane + laneDelta < 0 || note.lane + laneDelta >= laneCount)) {
    throw new Error("選択ノーツは譜面範囲外へ移動できません。");
  }
  if (moving.some((note) => note.tick + (selectedIds.has(note.id) ? tickDelta : 0) < 0)) {
    throw new Error("選択ノーツは譜面範囲外へ移動できません。");
  }
  const fixedPositions = new Set(notes.filter((note) => !movingIds.has(note.id)).map((note) => positionKey(note.lane, note.tick)));
  const movedPositions = new Set<string>();
  for (const note of moving) {
    const key = positionKey(note.lane + laneDelta, note.tick + (selectedIds.has(note.id) ? tickDelta : 0));
    if (fixedPositions.has(key) || movedPositions.has(key)) throw new Error("移動先に既存ノーツがあります。");
    movedPositions.add(key);
  }
  const result = notes.map((note) => movingIds.has(note.id) ? {
    ...note,
    lane: note.lane + laneDelta,
    tick: note.tick + (selectedIds.has(note.id) ? tickDelta : 0),
  } : note);
  const errors = validateNotes(result, laneCount);
  if (errors.length) throw new Error(errors[0]);
  return result;
}

export function mirrorSelected(notes: ChartNote[], selectedIds: Set<string>, laneCount = LANE_COUNT): ChartNote[] {
  const movingIds = expandLongSelection(notes, selectedIds);
  if (!movingIds.size) return notes;
  const fixedPositions = new Set(notes.filter((note) => !movingIds.has(note.id)).map((note) => positionKey(note.lane, note.tick)));
  const mirroredPositions = new Set<string>();
  for (const note of notes.filter((note) => movingIds.has(note.id))) {
    const key = positionKey(laneCount - 1 - note.lane, note.tick);
    if (fixedPositions.has(key) || mirroredPositions.has(key)) throw new Error("左右反転先に既存ノーツがあります。");
    mirroredPositions.add(key);
  }
  const result = notes.map((note) => movingIds.has(note.id) ? { ...note, lane: laneCount - 1 - note.lane } : note);
  const errors = validateNotes(result, laneCount);
  if (errors.length) throw new Error(errors[0]);
  return result;
}

export function copySelection(notes: ChartNote[], selectedIds: Set<string>): ClipboardNote[] {
  const selected = notesAtSelection(notes, expandLongSelection(notes, selectedIds));
  if (!selected.length) return [];
  const minTick = Math.min(...selected.map((note) => note.tick));
  // レーンはコピー元のまま保つ（時刻だけをカーソル位置へずらす）
  return selected.map((note) => ({
    laneOffset: note.lane,
    tickOffset: note.tick - minTick,
    kind: note.kind,
    longId: note.longId,
  }));
}

export function pasteClipboard(
  notes: ChartNote[],
  clipboard: ClipboardNote[],
  targetLane: number,
  targetTick: number,
  laneCount = LANE_COUNT,
): { notes: ChartNote[]; selectedIds: Set<string> } {
  if (!clipboard.length) return { notes, selectedIds: new Set() };
  const longIdMap = new Map<string, string>();
  const additions = clipboard.map((item) => {
    const lane = targetLane + item.laneOffset;
    const tick = targetTick + item.tickOffset;
    if (lane < 0 || lane >= laneCount || tick < 0) throw new Error("貼り付け先が譜面範囲外です。");
    let longId: string | undefined;
    if (item.longId) {
      longId = longIdMap.get(item.longId) ?? newId("long");
      longIdMap.set(item.longId, longId);
    }
    return { id: newId(), lane, tick, kind: item.kind, longId } satisfies ChartNote;
  });
  const positions = new Set(notes.map((note) => positionKey(note.lane, note.tick)));
  for (const note of additions) {
    const key = positionKey(note.lane, note.tick);
    if (positions.has(key)) throw new Error("貼り付け先に既存ノーツがあります。");
    positions.add(key);
  }
  return { notes: [...notes, ...additions], selectedIds: new Set(additions.map((note) => note.id)) };
}
