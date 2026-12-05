/**
 * .sm / .ssc 形式の読み込み。1つのファイルに複数の譜面があるので、譜面ごとに返す。
 * タップ・ホールド・ロール（ホールドとして）・リフト（タップとして）を読む。地雷・フェイク・停止などは読まない。
 */
import { ImportedChart, ImportedFile, ImportedNote, SourceLane } from "./common";

const STEPS_TYPE_COLUMNS: Record<string, number> = {
  "dance-single": 4, "dance-double": 8, "dance-couple": 8, "dance-solo": 6, "dance-threepanel": 3, "dance-routine": 8,
  "pump-single": 5, "pump-halfdouble": 6, "pump-double": 10, "pump-couple": 10,
  "kb7-single": 7, "techno-single4": 4, "techno-single5": 5, "techno-single8": 8, "techno-double4": 8, "techno-double5": 10,
};
const DANCE_LABELS = ["←", "↓", "↑", "→"];

interface Tag { key: string; value: string }

/** `#KEY:VALUE;` を順に取り出す（値は複数行にまたがる）。 */
function tags(text: string): Tag[] {
  const withoutComments = text.replace(/\/\/[^\n]*/g, "");
  const result: Tag[] = [];
  const pattern = /#([A-Za-z0-9]+):([^;]*);/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(withoutComments))) result.push({ key: match[1].toUpperCase(), value: match[2].trim() });
  return result;
}

function pairs(value: string): [number, number][] {
  return value.split(",").map((item) => item.split("=").map((part) => Number(part.trim()))).filter((item) => item.length >= 2 && item.every(Number.isFinite)).map((item) => [item[0], item[1]]);
}

interface ChartSource {
  stepsType: string;
  difficulty: string;
  description: string;
  meter: string;
  notes: string;
  bpms?: string;
  offset?: string;
  stops?: string;
  timeSignatures?: string;
}

function parseNotes(source: ChartSource, warnings: string[]): { notes: ImportedNote[]; columns: number } {
  const measures = source.notes.split(",").map((measure) => measure.split(/\s+/).map((row) => row.replace(/\[[^\]]*\]|\{[^}]*\}/g, "")).filter(Boolean));
  const width = measures.find((rows) => rows.length)?.[0]?.length ?? 0;
  const columns = STEPS_TYPE_COLUMNS[source.stepsType] ?? width;
  const notes: ImportedNote[] = [];
  const open = new Map<number, ImportedNote>();
  let mines = 0;
  let fakes = 0;
  measures.forEach((rows, measure) => {
    rows.forEach((row, rowIndex) => {
      const beat = measure * 4 + rowIndex / rows.length * 4;
      for (let column = 0; column < Math.min(columns, row.length); column += 1) {
        const char = row[column].toUpperCase();
        if (char === "1" || char === "L") notes.push({ lane: String(column), beat });
        else if (char === "2" || char === "4") { const note = { lane: String(column), beat }; notes.push(note); open.set(column, note); }
        else if (char === "3") { const head = open.get(column); if (head) { head.endBeat = beat; open.delete(column); } }
        else if (char === "M") mines += 1;
        else if (char === "F") fakes += 1;
      }
    });
  });
  if (mines) warnings.push(`地雷 ${mines}個は読み込みません。`);
  if (fakes) warnings.push(`フェイク ${fakes}個は読み込みません。`);
  if (open.size) warnings.push("終点のないホールドはタップとして読みました。");
  return { notes, columns };
}

function meterChangesFrom(value: string | undefined, warnings: string[]) {
  if (!value) return [];
  const changes: { measure: number; numerator: number; denominator: number }[] = [];
  let measure = 0;
  let beat = 0;
  let current = { numerator: 4, denominator: 4 };
  for (const item of value.split(",")) {
    const [atBeat, numerator, denominator] = item.split("=").map((part) => Number(part.trim()));
    if (![atBeat, numerator, denominator].every(Number.isFinite)) continue;
    const measureBeats = current.numerator * 4 / current.denominator;
    const passed = (atBeat - beat) / measureBeats;
    if (Math.abs(passed - Math.round(passed)) > 0.01) { warnings.push("小節の途中で拍子が変わるため、拍子は読み込んでいません。"); return []; }
    measure += Math.round(passed);
    beat = atBeat;
    current = { numerator, denominator };
    changes.push({ measure, numerator, denominator });
  }
  return changes;
}

function toChart(source: ChartSource, song: { bpms: string; offset: string; stops: string; timeSignatures?: string }): ImportedChart {
  const warnings: string[] = [];
  const { notes, columns } = parseNotes(source, warnings);
  const bpms = pairs(source.bpms ?? song.bpms);
  if (!bpms.length) throw new Error("BPM（#BPMS）がありません。");
  const stops = pairs(source.stops ?? song.stops).filter(([, length]) => length !== 0);
  if (stops.length) warnings.push(`停止（#STOPS）${stops.length}か所は読み込みません。`);
  const offsetSeconds = Number(source.offset ?? song.offset) || 0;
  const lanes: SourceLane[] = Array.from({ length: columns }, (_, index) => ({
    id: String(index),
    label: columns === 4 && source.stepsType.startsWith("dance") ? DANCE_LABELS[index] : `${index + 1}`,
  }));
  return {
    name: [source.stepsType, source.difficulty, source.meter && `Lv.${source.meter}`, source.description].filter(Boolean).join(" / "),
    lanes,
    notes,
    timing: {
      bpm: bpms.find(([beat]) => beat <= 0)?.[1] ?? bpms[0][1],
      // .sm / .ssc の #OFFSET は「拍0の時刻」の符号を逆にしたもの
      offsetUs: -offsetSeconds * 1_000_000,
      tempoChanges: bpms.filter(([beat]) => beat > 0).map(([beat, bpm]) => ({ beat, bpm })),
      meterChanges: meterChangesFrom(source.timeSignatures ?? song.timeSignatures, warnings),
    },
    warnings,
  };
}

export function parseSm(text: string): ImportedFile {
  const all = tags(text);
  const song = {
    bpms: all.find((tag) => tag.key === "BPMS")?.value ?? "",
    offset: all.find((tag) => tag.key === "OFFSET")?.value ?? "0",
    stops: all.find((tag) => tag.key === "STOPS")?.value ?? "",
    timeSignatures: all.find((tag) => tag.key === "TIMESIGNATURES")?.value,
  };
  const sources: ChartSource[] = [];
  const noteDataIndex = all.findIndex((tag) => tag.key === "NOTEDATA");
  if (noteDataIndex >= 0) {
    // .ssc：#NOTEDATA から次の #NOTEDATA までが1譜面
    let current: Partial<ChartSource> | undefined;
    for (const tag of all.slice(noteDataIndex)) {
      if (tag.key === "NOTEDATA") { current = {}; continue; }
      if (!current) continue;
      if (tag.key === "STEPSTYPE") current.stepsType = tag.value;
      else if (tag.key === "DIFFICULTY") current.difficulty = tag.value;
      else if (tag.key === "DESCRIPTION") current.description = tag.value;
      else if (tag.key === "METER") current.meter = tag.value;
      else if (tag.key === "BPMS") current.bpms = tag.value;
      else if (tag.key === "OFFSET") current.offset = tag.value;
      else if (tag.key === "STOPS") current.stops = tag.value;
      else if (tag.key === "TIMESIGNATURES") current.timeSignatures = tag.value;
      else if (tag.key === "NOTES") {
        sources.push({ stepsType: current.stepsType ?? "", difficulty: current.difficulty ?? "", description: current.description ?? "", meter: current.meter ?? "", notes: tag.value, bpms: current.bpms, offset: current.offset, stops: current.stops, timeSignatures: current.timeSignatures });
      }
    }
  } else {
    // .sm：#NOTES:種類:説明:難易度:レベル:グルーヴ:ノーツ;
    for (const tag of all.filter((item) => item.key === "NOTES")) {
      const fields = tag.value.split(":").map((field) => field.trim());
      if (fields.length < 6) continue;
      sources.push({ stepsType: fields[0], description: fields[1], difficulty: fields[2], meter: fields[3], notes: fields.slice(5).join(":") });
    }
  }
  if (!sources.length) throw new Error("譜面（#NOTES）が見つかりません。");
  const title = all.find((tag) => tag.key === "TITLETRANSLIT")?.value || all.find((tag) => tag.key === "TITLE")?.value;
  return { format: ".sm / .ssc", title, charts: sources.map((source) => toChart(source, song)) };
}
