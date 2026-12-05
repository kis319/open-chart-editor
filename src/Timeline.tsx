import { PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { ChartNote, PPQ, TimingSpec, gridStepTicks, positionKey } from "./model";
import { NoteColors, NoteImages, NoteSkin, loadNoteImages } from "./noteSkins";
import { moveSelected } from "./editorState";
import { TimelineLayout, localPositionInColumn, tickAtColumnPosition, timelineColumnCount, timelineColumnRange, timelinePositionAtTick } from "./timelineLayout";
import { measureToTick, meterAtMeasure, normalizeTempoChanges, secondsToTick } from "./timing";

const HEIGHT = 720;
const TOP = 24;
const BOTTOM = 28;
const LANE_WIDTH = 34;
const GUTTER = 28;
const COLUMN_GAP = 18;
// 左端の余白（列数）。0 なので、再生の最初はカーソルが3列目へ進んでから追従が始まる。
const AUTO_SCROLL_LEADING_COLUMNS = 0;
const AUTO_SCROLL_TRAILING_COLUMNS = 4;
const AUTO_SCROLL_CURSOR_COLUMN = 2;

interface Point {
  lane: number;
  tick: number;
}

interface DragState {
  start: Point;
  current: Point;
  hitId?: string;
  moved: boolean;
}

interface Props {
  notes: ChartNote[];
  selectedIds: Set<string>;
  cursorTick: number;
  isPreviewPlaying: boolean;
  autoScrollEnabled: boolean;
  noteSkin: NoteSkin;
  noteColors: NoteColors;
  locked: boolean;
  measuresPerColumn: number;
  columnHeadMeasure: number;
  grid: number;
  durationSeconds: number;
  timing: TimingSpec;
  laneCount: number;
  onCursorChange: (tick: number) => void;
  onPlace: (lane: number, tick: number) => void;
  onSelect: (ids: Set<string>) => void;
  onMove: (laneDelta: number, tickDelta: number) => void;
  onDelete: (id: string) => void;
}

const yAtLocal = (local: number) => HEIGHT - BOTTOM - local * (HEIGHT - TOP - BOTTOM);

const columnWidthFor = (laneCount: number) => GUTTER + LANE_WIDTH * laneCount + COLUMN_GAP;

function coordinates(lane: number, tick: number, layout: TimelineLayout, laneCount: number): { x: number; y: number } {
  const COLUMN_WIDTH = columnWidthFor(laneCount);
  const { column, local } = timelinePositionAtTick(tick, layout);
  return {
    x: column * COLUMN_WIDTH + GUTTER + lane * LANE_WIDTH + LANE_WIDTH / 2,
    y: yAtLocal(local),
  };
}

function pointFromEvent(event: PointerEvent<HTMLCanvasElement>, grid: number, layout: TimelineLayout, laneCount: number): Point | null {
  const COLUMN_WIDTH = columnWidthFor(laneCount);
  const rect = event.currentTarget.getBoundingClientRect();
  const x = ((event.clientX - rect.left) / rect.width) * event.currentTarget.width;
  const y = ((event.clientY - rect.top) / rect.height) * event.currentTarget.height;
  const column = Math.floor(x / COLUMN_WIDTH);
  const localX = x - column * COLUMN_WIDTH - GUTTER;
  const lane = Math.floor(localX / LANE_WIDTH);
  if (lane < 0 || lane >= laneCount || y < TOP || y > HEIGHT - BOTTOM) return null;
  const rawTick = tickAtColumnPosition(column, (HEIGHT - BOTTOM - y) / (HEIGHT - TOP - BOTTOM), layout);
  if (rawTick < 0) return null;
  const step = gridStepTicks(grid);
  return { lane, tick: Math.max(0, Math.round(rawTick / step) * step) };
}

export function Timeline(props: Props) {
  const LANE_COUNT = props.laneCount;
  const COLUMN_WIDTH = columnWidthFor(LANE_COUNT);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [noteImages, setNoteImages] = useState<NoteImages>();
  const meterChanges = props.timing.meterChanges;
  const layout = useMemo<TimelineLayout>(() => ({
    measuresPerColumn: props.measuresPerColumn,
    columnHeadMeasure: props.columnHeadMeasure,
    meter: { meterChanges },
  }), [meterChanges, props.columnHeadMeasure, props.measuresPerColumn]);
  const tempoChanges = useMemo(() => normalizeTempoChanges(props.timing.tempoChanges), [props.timing.tempoChanges]);
  const maxTick = Math.max(
    timelineColumnRange(0, layout).endTick,
    ...props.notes.map((note) => note.tick + PPQ * 4),
    secondsToTick(Math.max(0, props.durationSeconds), props.timing),
  );
  const columns = timelineColumnCount(maxTick, layout);
  const width = columns * COLUMN_WIDTH;
  const trackWidth = width + (AUTO_SCROLL_LEADING_COLUMNS + AUTO_SCROLL_TRAILING_COLUMNS) * COLUMN_WIDTH;
  const noteByPosition = useMemo(() => new Map(props.notes.map((note) => [positionKey(note.lane, note.tick), note])), [props.notes]);
  const displayedNotes = useMemo(() => {
    if (!drag?.hitId || !drag.moved) return props.notes;
    const selection = props.selectedIds.has(drag.hitId) ? props.selectedIds : new Set([drag.hitId]);
    try {
      return moveSelected(props.notes, selection, drag.current.lane - drag.start.lane, drag.current.tick - drag.start.tick, LANE_COUNT);
    } catch {
      return props.notes;
    }
  }, [drag, props.notes, props.selectedIds]);

  useEffect(() => {
    if (props.locked) setDrag(null);
  }, [props.locked]);

  useEffect(() => {
    if (!props.isPreviewPlaying || !props.autoScrollEnabled) return;
    const scroll = scrollRef.current;
    if (!scroll) return;
    const cursorPosition = timelinePositionAtTick(props.cursorTick, layout);
    const cursorY = coordinates(0, props.cursorTick, layout, LANE_COUNT).y;
    const upperFollowLine = scroll.scrollTop + scroll.clientHeight * 0.25;
    const lowerFollowLine = scroll.scrollTop + scroll.clientHeight * 0.75;
    if (cursorY < upperFollowLine) {
      scroll.scrollTop = Math.max(0, cursorY - scroll.clientHeight * 0.25);
    } else if (cursorY > lowerFollowLine) {
      const maxScrollTop = Math.max(0, scroll.scrollHeight - scroll.clientHeight);
      scroll.scrollTop = Math.min(maxScrollTop, cursorY - scroll.clientHeight * 0.75);
    }

    const cursorColumnPosition = cursorPosition.column + cursorPosition.local;
    const targetScrollLeft = (
      AUTO_SCROLL_LEADING_COLUMNS
      + cursorColumnPosition
      - AUTO_SCROLL_CURSOR_COLUMN
    ) * COLUMN_WIDTH;
    const maxScrollLeft = Math.max(0, scroll.scrollWidth - scroll.clientWidth);
    scroll.scrollLeft = Math.min(maxScrollLeft, Math.max(0, targetScrollLeft));
  }, [COLUMN_WIDTH, LANE_COUNT, layout, props.autoScrollEnabled, props.cursorTick, props.isPreviewPlaying]);

  useEffect(() => {
    let cancelled = false;
    setNoteImages(undefined);
    void loadNoteImages(props.noteSkin, props.noteColors).then((images) => { if (!cancelled) setNoteImages(images); });
    return () => { cancelled = true; };
  }, [props.noteColors, props.noteSkin]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, width, HEIGHT);
    context.fillStyle = "#121214";
    context.fillRect(0, 0, width, HEIGHT);
    const images = props.noteSkin === "simple" ? undefined : noteImages;
    const step = gridStepTicks(props.grid);
    for (let column = 0; column < columns; column += 1) {
      const left = column * COLUMN_WIDTH + GUTTER;
      const range = timelineColumnRange(column, layout);
      context.fillStyle = "#17171a";
      context.fillRect(left, TOP, LANE_WIDTH * LANE_COUNT, HEIGHT - TOP - BOTTOM);
      for (let lane = 0; lane <= LANE_COUNT; lane += 1) {
        context.strokeStyle = lane === 0 || lane === LANE_COUNT ? "#4a4a52" : "#26262b";
        context.beginPath();
        context.moveTo(left + lane * LANE_WIDTH, TOP);
        context.lineTo(left + lane * LANE_WIDTH, HEIGHT - BOTTOM);
        context.stroke();
      }
      const yAt = (tick: number) => yAtLocal(localPositionInColumn(tick, range, layout));
      const drawLine = (y: number, color: string, lineWidth = 1) => {
        context.strokeStyle = color;
        context.lineWidth = lineWidth;
        context.beginPath();
        context.moveTo(left, y);
        context.lineTo(left + LANE_WIDTH * LANE_COUNT, y);
        context.stroke();
      };
      // グリッド線（全音符を分母で割った間隔）
      for (let tick = Math.max(0, Math.ceil(range.startTick / step) * step); tick <= range.endTick; tick += step) {
        drawLine(yAt(tick), "#222226");
      }
      // 拍線と小節線（拍子に合わせる）
      const firstMeasure = Math.max(0, Math.floor(range.startMeasure));
      for (let measure = firstMeasure; measure <= Math.ceil(range.endMeasure); measure += 1) {
        const measureStart = measureToTick(measure, layout.meter ?? {});
        if (measureStart > range.endTick) break;
        const segment = meterAtMeasure(measure, layout.meter ?? {});
        for (let beat = 1; beat < segment.numerator; beat += 1) {
          const beatTick = measureStart + beat * segment.beatTicks;
          if (beatTick >= range.startTick && beatTick <= range.endTick) drawLine(yAt(beatTick), "#34343b");
        }
        if (measureStart < range.startTick) continue;
        const y = yAt(measureStart);
        drawLine(y, "#5c5c66", 1.5);
        if (measure < range.endMeasure) {
          context.fillStyle = "#8a8a94";
          context.font = "600 11px Cascadia Mono, Consolas, monospace";
          context.textAlign = "right";
          context.fillText(String(measure + 1), left - 5, y + 4);
          if (segment.measure === measure && (measure > 0 || segment.numerator !== 4 || segment.denominator !== 4)) {
            context.fillStyle = "#6fb3ff";
            context.font = "600 10px Cascadia Mono, Consolas, monospace";
            context.fillText(`${segment.numerator}/${segment.denominator}`, left - 5, y - 6);
          }
        }
      }
      // BPM 変化
      for (const change of tempoChanges) {
        if (change.tick < range.startTick || change.tick >= range.endTick) continue;
        const y = yAt(change.tick);
        context.save();
        context.setLineDash([4, 3]);
        drawLine(y, "#ff8f3f", 1.5);
        context.restore();
        const label = `♩${Number(change.bpm.toFixed(3))}`;
        context.font = "600 10px Cascadia Mono, Consolas, monospace";
        const labelWidth = context.measureText(label).width + 8;
        const labelRight = left + LANE_WIDTH * LANE_COUNT;
        context.fillStyle = "#ff8f3f";
        context.beginPath();
        context.roundRect(labelRight - labelWidth, y - 14, labelWidth, 13, 3);
        context.fill();
        context.fillStyle = "#201205";
        context.textAlign = "right";
        context.fillText(label, labelRight - 4, y - 4);
      }
    }

    const longStarts = new Map(displayedNotes.filter((note) => note.kind === "long-start").map((note) => [note.longId, note]));
    for (const end of displayedNotes.filter((note) => note.kind === "long-end")) {
      const start = longStarts.get(end.longId);
      if (!start) continue;
      const firstColumn = timelinePositionAtTick(start.tick, layout).column;
      const lastColumn = timelinePositionAtTick(end.tick, layout).column;
      for (let column = firstColumn; column <= lastColumn; column += 1) {
        const range = timelineColumnRange(column, layout);
        const segmentStart = Math.max(start.tick, range.startTick);
        const segmentEnd = Math.min(end.tick, range.endTick);
        const x = column * COLUMN_WIDTH + GUTTER + start.lane * LANE_WIDTH + LANE_WIDTH / 2;
        const yAt = (tick: number) => yAtLocal(localPositionInColumn(tick, range, layout));
        const a = { x, y: yAt(segmentStart) };
        const b = { x, y: yAt(segmentEnd) };
        const top = Math.min(a.y, b.y);
        const height = Math.abs(a.y - b.y);
        context.save();
        context.beginPath();
        context.rect(a.x - 10, top, 20, height);
        context.clip();
        if (images) {
          const tileHeight = 20 * images.longBody.height / images.longBody.width;
          for (let y = top; y < top + height; y += tileHeight) {
            context.drawImage(images.longBody, a.x - 10, y, 20, tileHeight);
          }
        } else {
          context.fillStyle = `${props.noteColors.long}61`;
          context.fillRect(a.x - 10, top, 20, height);
        }
        context.restore();
      }
    }
    for (const note of displayedNotes) {
      const { x, y } = coordinates(note.lane, note.tick, layout, LANE_COUNT);
      const selected = props.selectedIds.has(note.id);
      context.strokeStyle = selected ? "#ff8f3f" : "#ffffff";
      context.lineWidth = selected ? 3 : 1;
      const image = note.kind === "tap" ? images?.tap : images?.longHead;
      if (image) {
        const imageWidth = 28;
        const imageHeight = imageWidth * image.height / image.width;
        context.drawImage(image, x - imageWidth / 2, y - imageHeight / 2, imageWidth, imageHeight);
        context.strokeRect(x - imageWidth / 2 - 1, y - imageHeight / 2 - 1, imageWidth + 2, imageHeight + 2);
      } else {
        context.fillStyle = note.kind === "tap" ? props.noteColors.tap : props.noteColors.long;
        context.beginPath();
        context.roundRect(x - 14, y - 5, 28, 10, 4);
        context.fill();
        context.stroke();
      }
    }
    if (drag?.moved && !drag.hitId) {
      const a = coordinates(drag.start.lane, drag.start.tick, layout, LANE_COUNT);
      const b = coordinates(drag.current.lane, drag.current.tick, layout, LANE_COUNT);
      context.fillStyle = "rgba(255, 143, 63, .12)";
      context.strokeStyle = "#ff8f3f";
      context.lineWidth = 1;
      context.fillRect(Math.min(a.x, b.x) - LANE_WIDTH / 2, Math.min(a.y, b.y), Math.abs(a.x - b.x) + LANE_WIDTH, Math.abs(a.y - b.y));
      context.strokeRect(Math.min(a.x, b.x) - LANE_WIDTH / 2, Math.min(a.y, b.y), Math.abs(a.x - b.x) + LANE_WIDTH, Math.abs(a.y - b.y));
    }
    // カーソルは別要素で描く。再生中にカーソルが動くたびに大きなキャンバス全体を描き直さないため。
  }, [COLUMN_WIDTH, LANE_COUNT, columns, displayedNotes, drag, layout, noteImages, props.grid, props.noteColors, props.noteSkin, props.selectedIds, tempoChanges, width]);

  const cursorPosition = timelinePositionAtTick(props.cursorTick, layout);
  const cursorStyle = {
    left: AUTO_SCROLL_LEADING_COLUMNS * COLUMN_WIDTH + cursorPosition.column * COLUMN_WIDTH + GUTTER,
    top: coordinates(0, props.cursorTick, layout, LANE_COUNT).y - 1,
    width: LANE_WIDTH * LANE_COUNT,
  };

  const handlePointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    const point = pointFromEvent(event, props.grid, layout, LANE_COUNT);
    if (!point) return;
    if (event.button === 1) {
      event.preventDefault();
      props.onCursorChange(point.tick);
      return;
    }
    if (event.button !== 0) return;
    const hit = noteByPosition.get(positionKey(point.lane, point.tick));
    if (props.locked) {
      if (hit) props.onSelect(new Set([hit.id]));
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    if (hit && !props.selectedIds.has(hit.id)) props.onSelect(new Set([hit.id]));
    setDrag({ start: point, current: point, hitId: hit?.id, moved: false });
  };

  const handlePointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!drag) return;
    const point = pointFromEvent(event, props.grid, layout, LANE_COUNT);
    if (!point) return;
    setDrag({ ...drag, current: point, moved: drag.moved || point.lane !== drag.start.lane || point.tick !== drag.start.tick });
  };

  const handlePointerUp = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!drag) return;
    event.currentTarget.releasePointerCapture(event.pointerId);
    if (drag.hitId && drag.moved) {
      props.onMove(drag.current.lane - drag.start.lane, drag.current.tick - drag.start.tick);
    } else if (drag.hitId) {
      props.onSelect(new Set([drag.hitId]));
    } else if (drag.moved) {
      const minLane = Math.min(drag.start.lane, drag.current.lane);
      const maxLane = Math.max(drag.start.lane, drag.current.lane);
      const minTick = Math.min(drag.start.tick, drag.current.tick);
      const maxTick = Math.max(drag.start.tick, drag.current.tick);
      props.onSelect(new Set(props.notes.filter((note) => note.lane >= minLane && note.lane <= maxLane && note.tick >= minTick && note.tick <= maxTick).map((note) => note.id)));
    } else {
      props.onPlace(drag.start.lane, drag.start.tick);
    }
    setDrag(null);
  };

  const handleContextMenu = (event: React.MouseEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    if (props.locked) return;
    const point = pointFromEvent(event as unknown as PointerEvent<HTMLCanvasElement>, props.grid, layout, LANE_COUNT);
    if (!point) return;
    const hit = noteByPosition.get(positionKey(point.lane, point.tick));
    if (hit) props.onDelete(hit.id);
  };

  return (
    <div ref={scrollRef} className="timeline-scroll" aria-label="譜面タイムライン">
      <div className="timeline-track" style={{ width: trackWidth }}>
        <canvas
          ref={canvasRef}
          className={props.locked ? "locked" : undefined}
          aria-disabled={props.locked}
          title={props.locked ? "譜面編集はロックされています。ホイールクリックでカーソルを移動できます。" : undefined}
          style={{ marginLeft: AUTO_SCROLL_LEADING_COLUMNS * COLUMN_WIDTH }}
          width={width}
          height={HEIGHT}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          // ホイールクリックはカーソル移動に使う。ブラウザの「ホイールクリックで自動スクロール」は
          // pointerdown の preventDefault では止まらないので、mousedown でも止める。
          onMouseDown={(event) => { if (event.button === 1) event.preventDefault(); }}
          onAuxClick={(event) => event.preventDefault()}
          onContextMenu={handleContextMenu}
        />
        <div className="timeline-cursor" style={cursorStyle} aria-hidden="true" />
      </div>
    </div>
  );
}
