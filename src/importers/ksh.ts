/**
 * .ksh / .kson 形式の読み込み。
 * BT（4本）と FX（2本）を6本のレーンとして読む。つまみ（レーザー）・カメラ・エフェクトは読まない。
 */
import { ImportedFile, ImportedNote, SourceLane, compressMeters } from "./common";

const LANES: SourceLane[] = [
  { id: "BT-A", label: "BT-A" }, { id: "BT-B", label: "BT-B" }, { id: "BT-C", label: "BT-C" }, { id: "BT-D", label: "BT-D" },
  { id: "FX-L", label: "FX-L" }, { id: "FX-R", label: "FX-R" },
];
const DIFFICULTY_NAMES: Record<string, string> = { light: "LIGHT", challenge: "CHALLENGE", extended: "EXTENDED", infinite: "INFINITE" };

function parseMeter(value: string): { numerator: number; denominator: number } | undefined {
  const match = /^(\d+)\/(\d+)$/.exec(value.trim());
  return match ? { numerator: Number(match[1]), denominator: Number(match[2]) } : undefined;
}

export function parseKsh(text: string): ImportedFile {
  const lines = text.split(/\r?\n/);
  const header = new Map<string, string>();
  let index = 0;
  for (; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (line === "--") break;
    const at = line.indexOf("=");
    if (at > 0) header.set(line.slice(0, at), line.slice(at + 1));
  }
  const initialBpm = Number((header.get("t") ?? "120").split("-")[0]);
  if (!(initialBpm > 0)) throw new Error("BPM（t=）が読めません。");
  let meter = parseMeter(header.get("beat") ?? "4/4") ?? { numerator: 4, denominator: 4 };

  // 小節ごとに行を集める（「--」で区切る）
  const measures: string[][] = [];
  let current: string[] = [];
  for (index += 1; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (line === "--") { measures.push(current); current = []; continue; }
    if (line && !line.startsWith("//")) current.push(line);
  }
  if (current.length) measures.push(current);

  const notes: ImportedNote[] = [];
  const tempoChanges: { beat: number; bpm: number }[] = [];
  const meters: { numerator: number; denominator: number }[] = [];
  const openLong = new Map<string, ImportedNote>();
  let laserPoints = 0;
  let stops = 0;
  let measureStartBeat = 0;

  measures.forEach((rows) => {
    // 小節の頭の beat= は、その小節から効く
    for (const row of rows) {
      if (row.includes("|")) break;
      if (row.startsWith("beat=")) meter = parseMeter(row.slice(5)) ?? meter;
    }
    meters.push(meter);
    const measureBeats = meter.numerator * 4 / meter.denominator;
    const chartRows = rows.filter((row) => row.includes("|"));
    const rowBeats = chartRows.length ? measureBeats / chartRows.length : measureBeats;
    let chartRowIndex = 0;
    for (const row of rows) {
      const beat = measureStartBeat + chartRowIndex * rowBeats;
      if (!row.includes("|")) {
        if (row.startsWith("t=")) { const bpm = Number(row.slice(2)); if (bpm > 0) tempoChanges.push({ beat, bpm }); }
        else if (row.startsWith("stop=")) stops += 1;
        continue;
      }
      const [bt = "", fx = "", laser = ""] = row.split("|");
      const cells: [string, string, "chip" | "long" | "none"][] = [];
      for (let lane = 0; lane < 4; lane += 1) cells.push([LANES[lane].id, bt[lane] ?? "0", bt[lane] === "1" ? "chip" : bt[lane] === "2" ? "long" : "none"]);
      for (let lane = 0; lane < 2; lane += 1) cells.push([LANES[4 + lane].id, fx[lane] ?? "0", fx[lane] === "2" ? "chip" : fx[lane] === "0" || fx[lane] === undefined ? "none" : "long"]);
      for (const [lane, , kind] of cells) {
        const open = openLong.get(lane);
        if (kind !== "long" && open) { open.endBeat = beat; openLong.delete(lane); }
        if (kind === "chip") notes.push({ lane, beat });
        else if (kind === "long" && !open) { const note: ImportedNote = { lane, beat }; notes.push(note); openLong.set(lane, note); }
      }
      laserPoints += [...laser.slice(0, 2)].filter((char) => char !== "-" && char !== ":").length;
      chartRowIndex += 1;
    }
    measureStartBeat += measureBeats;
  });
  for (const open of openLong.values()) open.endBeat = measureStartBeat;

  const warnings: string[] = [];
  if (laserPoints) warnings.push(`つまみ（レーザー）は読み込みません（${laserPoints}点）。`);
  if (stops) warnings.push(`停止 ${stops}か所は読み込みません。`);
  const difficulty = header.get("difficulty") ?? "";
  return {
    format: ".ksh",
    title: header.get("title"),
    charts: [{
      name: [DIFFICULTY_NAMES[difficulty] ?? difficulty, header.get("level") && `Lv.${header.get("level")}`].filter(Boolean).join(" ") || "ksh",
      lanes: LANES,
      notes,
      timing: { bpm: tempoChanges.find((change) => change.beat === 0)?.bpm ?? initialBpm, offsetUs: Number(header.get("o") ?? 0) * 1000, tempoChanges: tempoChanges.filter((change) => change.beat > 0), meterChanges: compressMeters(meters) },
      warnings,
    }],
  };
}

type KsonNote = number | [number, number] | { y: number; l?: number };

/** kson：1拍 = 240 パルス。 */
export function parseKson(text: string): ImportedFile {
  const data = JSON.parse(text);
  const resolution = 240;
  // bt（4本）・fx（2本）はどちらも省略できる。省略したほうはノーツなしとして、レーンの位置を揃える
  const bt: KsonNote[][] = Array.isArray(data?.note?.bt) ? data.note.bt : [];
  const fx: KsonNote[][] = Array.isArray(data?.note?.fx) ? data.note.fx : [];
  if (!Array.isArray(data?.note?.bt) && !Array.isArray(data?.note?.fx)) throw new Error("kson の譜面（note.bt・note.fx）が見つかりません。");
  const lanesNotes: KsonNote[][] = [0, 1, 2, 3].map((lane) => bt[lane] ?? []).concat([0, 1].map((lane) => fx[lane] ?? []));
  const notes: ImportedNote[] = [];
  lanesNotes.forEach((laneNotes, laneIndex) => {
    for (const item of laneNotes ?? []) {
      const [y, length] = typeof item === "number" ? [item, 0] : Array.isArray(item) ? item : [item.y, item.l ?? 0];
      notes.push({ lane: LANES[laneIndex]?.id ?? String(laneIndex), beat: y / resolution, ...(length > 0 ? { endBeat: (y + length) / resolution } : {}) });
    }
  });
  const bpms: [number, number][] = (data?.beat?.bpm ?? []).map((item: [number, number] | { y: number; v: number }) => Array.isArray(item) ? item : [item.y, item.v]);
  const timeSigs: [number, [number, number]][] = (data?.beat?.time_sig ?? []).map((item: [number, [number, number]] | { idx: number; v: { n: number; d: number } }) => Array.isArray(item) ? item : [item.idx, [item.v.n, item.v.d]]);
  const laserCount = [...(data?.note?.laser?.[0] ?? []), ...(data?.note?.laser?.[1] ?? [])].length;
  const warnings = laserCount ? [`つまみ（レーザー）は読み込みません（${laserCount}本）。`] : [];
  const stopCount = Array.isArray(data?.beat?.stop) ? data.beat.stop.length : 0;
  if (stopCount) warnings.push(`停止 ${stopCount}か所は読み込みません。`);
  const level = data?.meta?.level;
  const difficultyIndex = data?.meta?.difficulty;
  const difficultyName = typeof difficultyIndex === "number" ? ["LIGHT", "CHALLENGE", "EXTENDED", "INFINITE"][difficultyIndex] : difficultyIndex?.name;
  return {
    format: ".kson",
    title: data?.meta?.title,
    charts: [{
      name: [difficultyName, level && `Lv.${level}`].filter(Boolean).join(" ") || "kson",
      lanes: LANES,
      notes,
      timing: {
        bpm: bpms.find(([y]) => y === 0)?.[1] ?? bpms[0]?.[1] ?? 120,
        offsetUs: Number(data?.audio?.bgm?.offset ?? 0) * 1000,
        tempoChanges: bpms.filter(([y]) => y > 0).map(([y, bpm]) => ({ beat: y / resolution, bpm })),
        meterChanges: timeSigs.map(([measure, [numerator, denominator]]) => ({ measure, numerator, denominator })),
      },
      warnings,
    }],
  };
}
