import { ChartNote, LANE_COUNT, TimingSpec, newId, validateNotes } from "./model";
import { TIME_UNITS, TimeUnit, formatTime, unitToTick } from "./timeUnit";

const VALUE_BY_KIND = { tap: 1, "long-start": 2, "long-end": 3 } as const;

/**
 * ファイル名に使えない文字（区切り文字・Windows の禁止文字・制御文字）を _ に替える。
 * 曲名に「../」などがあっても、選んだフォルダの外へ書かないように。
 */
export function safeFileName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/[. ]+$/, "").trim();
  if (!cleaned || cleaned === "." || cleaned === "..") return "_";
  // Windows の予約名（CON・NUL・COM1 など）はファイル名にできないので _ を足す
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(cleaned) ? `${cleaned}_` : cleaned;
}

export function chartCsvFileName(title: string, difficulty: string, extension = "csv"): string {
  return `${safeFileName(`${title}_${difficulty.toLowerCase()}`)}.${extension}`;
}

/**
 * 1行が1つの時刻。1列目が時刻、続く列がレーンごとの値（0=なし、1=タップ、2=ロング開始、3=ロング終了）。
 * 見出し行の1列目（#秒・#ミリ秒・#拍）で時刻の単位を表す。
 */
export function exportChartCsv(notes: ChartNote[], timing: TimingSpec, laneCount = LANE_COUNT, unit: TimeUnit = "s"): string {
  const errors = validateNotes(notes, laneCount);
  if (errors.length) throw new Error(errors.join("\n"));
  const rows = new Map<number, number[]>();
  for (const note of notes) {
    const row = rows.get(note.tick) ?? Array<number>(laneCount).fill(0);
    row[note.lane] = VALUE_BY_KIND[note.kind];
    rows.set(note.tick, row);
  }
  const body = [...rows.entries()]
    .sort(([a], [b]) => a - b)
    .map(([tick, lanes]) => `${formatTime(tick, timing, unit)}, ${lanes.join(", ")}`);
  const header = TIME_UNITS.find((item) => item.value === unit)?.csvHeader ?? "秒";
  return [`#${header}, ${Array.from({ length: laneCount }, (_, lane) => `レーン${lane + 1}`).join(", ")}`, ...body].join("\r\n") + "\r\n";
}

/** 見出し行から時刻の単位を読む。見出しがない・分からないときは秒。 */
export function csvTimeUnit(csv: string): TimeUnit {
  const header = csv.replace(/^\uFEFF/, "").split(/\r?\n/).find((line) => line.trim().startsWith("#"));
  const first = header?.trim().slice(1).split(",")[0].trim().toLowerCase() ?? "";
  if (first === "ミリ秒" || first === "ms") return "ms";
  if (first === "拍" || first === "beat") return "beat";
  return "s";
}

export function importChartCsv(csv: string, timing: TimingSpec, laneCount = LANE_COUNT): ChartNote[] {
  const unit = csvTimeUnit(csv);
  const notes: ChartNote[] = [];
  const openLong = new Map<number, { id: string; note: ChartNote }>();
  const lines = csv.replace(/^\uFEFF/, "").split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (!line || line.startsWith("#")) continue;
    const cells = line.split(",").map((cell) => cell.trim());
    if (cells.length !== laneCount + 1) throw new Error(`${index + 1}行目: ${laneCount + 1}列（時刻とレーン${laneCount}つ）必要です。この曲のレーン数と CSV の列数が合っているか確かめてください。`);
    const time = Number(cells[0]);
    if (!Number.isFinite(time)) throw new Error(`${index + 1}行目: 時刻が数値ではありません。`);
    const tick = unitToTick(time, timing, unit);
    for (let lane = 0; lane < laneCount; lane += 1) {
      const value = Number(cells[lane + 1]);
      if (![0, 1, 2, 3].includes(value)) throw new Error(`${index + 1}行目: レーン${lane + 1}の値が不正です。`);
      if (value === 0) continue;
      if (value === 1) notes.push({ id: newId(), lane, tick, kind: "tap" });
      if (value === 2) {
        if (openLong.has(lane)) throw new Error(`${index + 1}行目: レーン${lane + 1}でロングが重複開始しています。`);
        const longId = newId("long");
        const note: ChartNote = { id: newId(), lane, tick, kind: "long-start", longId };
        openLong.set(lane, { id: longId, note });
        notes.push(note);
      }
      if (value === 3) {
        const start = openLong.get(lane);
        if (!start) throw new Error(`${index + 1}行目: レーン${lane + 1}に開始のないロング終了があります。`);
        notes.push({ id: newId(), lane, tick, kind: "long-end", longId: start.id });
        openLong.delete(lane);
      }
    }
  }
  if (openLong.size) throw new Error("終了していないロングノーツがあります。");
  const errors = validateNotes(notes, laneCount);
  if (errors.length) throw new Error(errors.join("\n"));
  return notes;
}
