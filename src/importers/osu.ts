/**
 * .osu 形式（鍵盤の譜面、Mode: 3）の読み込み。
 * キー数は CircleSize、列は x 座標から決める。BPM は赤線（uninherited の TimingPoints）から読む。
 * 時刻は ms なので、赤線をもとに拍の位置へ直す。
 */
import { ImportedFile, ImportedNote, SourceLane } from "./common";

interface RedLine {
  time: number;
  beatLength: number;
  meter: number;
}

function sections(text: string): Map<string, string[]> {
  const result = new Map<string, string[]>();
  let current = "";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("//")) continue;
    const header = /^\[(.+)\]$/.exec(line);
    if (header) { current = header[1]; result.set(current, []); continue; }
    result.get(current)?.push(line);
  }
  return result;
}

function keyValues(lines: string[] | undefined): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of lines ?? []) {
    const index = line.indexOf(":");
    if (index > 0) map.set(line.slice(0, index).trim(), line.slice(index + 1).trim());
  }
  return map;
}

export function parseOsu(text: string): ImportedFile {
  const parts = sections(text);
  const general = keyValues(parts.get("General"));
  if (general.get("Mode") !== "3") throw new Error("鍵盤の譜面（Mode: 3）ではありません。");
  const metadata = keyValues(parts.get("Metadata"));
  const keys = Math.round(Number(keyValues(parts.get("Difficulty")).get("CircleSize")));
  if (!(keys >= 1 && keys <= 18)) throw new Error("キー数（CircleSize）が読めません。");

  const redLines: RedLine[] = [];
  for (const line of parts.get("TimingPoints") ?? []) {
    const [time, beatLength, meter, , , , uninherited] = line.split(",").map(Number);
    const isRed = uninherited === undefined || Number.isNaN(uninherited) ? beatLength > 0 : uninherited === 1;
    if (isRed && beatLength > 0) redLines.push({ time, beatLength, meter: meter > 0 ? meter : 4 });
  }
  if (!redLines.length) throw new Error("BPM（赤線）がありません。");
  redLines.sort((a, b) => a.time - b.time);

  const rawNotes: { column: number; time: number; endTime?: number }[] = [];
  for (const line of parts.get("HitObjects") ?? []) {
    const fields = line.split(",");
    const x = Number(fields[0]);
    const time = Number(fields[2]);
    const type = Number(fields[3]);
    const column = Math.min(keys - 1, Math.max(0, Math.floor(x * keys / 512)));
    if (type & 128) rawNotes.push({ column, time, endTime: Number(fields[5]?.split(":")[0]) });
    else rawNotes.push({ column, time });
  }

  // 拍0の時刻：最初の赤線から、最初のノーツより前になるまで小節単位でさかのぼる
  const first = redLines[0];
  const firstMeasureMs = first.beatLength * first.meter;
  let originMs = first.time;
  const earliest = Math.min(first.time, ...rawNotes.map((note) => note.time));
  while (originMs > earliest + 0.5) originMs -= firstMeasureMs;

  // 赤線ごとの拍の位置
  const anchors: { time: number; beat: number; beatLength: number }[] = [];
  let beat = (first.time - originMs) / first.beatLength;
  anchors.push({ time: originMs, beat: 0, beatLength: first.beatLength });
  anchors.push({ time: first.time, beat, beatLength: first.beatLength });
  for (let index = 1; index < redLines.length; index += 1) {
    const previous = redLines[index - 1];
    beat += (redLines[index].time - previous.time) / previous.beatLength;
    anchors.push({ time: redLines[index].time, beat, beatLength: redLines[index].beatLength });
  }
  const beatAt = (time: number) => {
    let anchor = anchors[0];
    for (const item of anchors) if (item.time <= time) anchor = item;
    return anchor.beat + (time - anchor.time) / anchor.beatLength;
  };

  // 拍子：赤線が小節の頭に来るときだけ置ける
  const warnings: string[] = [];
  const meterChanges: { measure: number; numerator: number; denominator: number }[] = [];
  let measureCount = (first.time - originMs) / firstMeasureMs;
  let meterOk = true;
  if (first.meter !== 4) meterChanges.push({ measure: 0, numerator: first.meter, denominator: 4 });
  for (let index = 1; index < redLines.length; index += 1) {
    const previous = redLines[index - 1];
    measureCount += (redLines[index].time - previous.time) / (previous.beatLength * previous.meter);
    if (redLines[index].meter !== previous.meter) {
      if (Math.abs(measureCount - Math.round(measureCount)) > 0.01) meterOk = false;
      else meterChanges.push({ measure: Math.round(measureCount), numerator: redLines[index].meter, denominator: 4 });
    }
  }
  if (!meterOk) warnings.push("小節の途中で拍子が変わる赤線があったため、拍子は読み込んでいません（ノーツの位置は元のまま）。");

  const tempoChanges = anchors.slice(1).map((anchor) => ({ beat: anchor.beat, bpm: 60000 / anchor.beatLength }));
  const notes: ImportedNote[] = rawNotes.map((note) => ({
    lane: String(note.column),
    beat: beatAt(note.time),
    ...(note.endTime !== undefined && note.endTime > note.time ? { endBeat: beatAt(note.endTime) } : {}),
  }));
  const lanes: SourceLane[] = Array.from({ length: keys }, (_, index) => ({ id: String(index), label: `${keys}K ${index + 1}` }));
  const title = metadata.get("TitleUnicode") || metadata.get("Title");
  return {
    format: ".osu",
    title,
    charts: [{
      name: metadata.get("Version") || `${keys}K`,
      lanes,
      notes,
      timing: { bpm: 60000 / first.beatLength, offsetUs: originMs * 1000, tempoChanges, meterChanges: meterOk ? meterChanges : [] },
      warnings,
    }],
  };
}
