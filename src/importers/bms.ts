/**
 * .bms / .bme / .bml / .pms 形式の読み込み。
 * 鍵盤のチャンネル（11〜19・21〜29）と、ロングノーツ（51〜69 の LNTYPE 1、#LNOBJ）を読む。
 * 小節の長さ（02）と BPM 変化（03・08）も読む。停止（09）と BGM・地雷などは読まない。
 */
import { ImportedChart, ImportedFile, ImportedNote, SourceLane, compressMeters, meterFromMeasureLength } from "./common";

const LANE_NAMES: Record<string, string> = {
  "11": "1P 1", "12": "1P 2", "13": "1P 3", "14": "1P 4", "15": "1P 5", "18": "1P 6", "19": "1P 7", "16": "1P スクラッチ", "17": "1P フリーゾーン",
  "21": "2P 1", "22": "2P 2", "23": "2P 3", "24": "2P 4", "25": "2P 5", "28": "2P 6", "29": "2P 7", "26": "2P スクラッチ", "27": "2P フリーゾーン",
};
/** 割り当ての初期値の順（鍵盤を先、スクラッチを後）。 */
const LANE_ORDER = ["11", "12", "13", "14", "15", "18", "19", "16", "17", "21", "22", "23", "24", "25", "28", "29", "26", "27"];
/** .pms は 11〜15・22〜25 の9鍵。 */
const PMS_NAMES: Record<string, string> = { "11": "1", "12": "2", "13": "3", "14": "4", "15": "5", "22": "6", "23": "7", "24": "8", "25": "9" };
const PMS_ORDER = ["11", "12", "13", "14", "15", "22", "23", "24", "25"];

interface DataLine {
  measure: number;
  channel: string;
  objects: { position: number; value: string }[];
}

function parseObjects(data: string): { position: number; value: string }[] {
  const clean = data.replace(/\s/g, "");
  const count = Math.floor(clean.length / 2);
  const objects: { position: number; value: string }[] = [];
  for (let index = 0; index < count; index += 1) {
    const value = clean.slice(index * 2, index * 2 + 2).toUpperCase();
    if (value !== "00") objects.push({ position: index / count, value });
  }
  return objects;
}

export function parseBms(text: string, fileName = ""): ImportedFile {
  const isPms = /\.pms$/i.test(fileName);
  const headers = new Map<string, string>();
  const extendedBpm = new Map<string, number>();
  const lines: DataLine[] = [];
  const measureLengths = new Map<number, number>();
  const warnings: string[] = [];
  let maxMeasure = 0;
  let hasRandom = false;

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line.startsWith("#")) continue;
    const data = /^#(\d{3})([0-9A-Za-z]{2}):(.*)$/.exec(line);
    if (data) {
      const measure = Number(data[1]);
      const channel = data[2].toUpperCase();
      maxMeasure = Math.max(maxMeasure, measure);
      if (channel === "02") { measureLengths.set(measure, Number(data[3])); continue; }
      lines.push({ measure, channel, objects: parseObjects(data[3]) });
      continue;
    }
    const header = /^#(\w+)\s+(.*)$/.exec(line);
    if (!header) continue;
    const key = header[1].toUpperCase();
    if (/^BPM[0-9A-Z]{2}$/.test(key)) extendedBpm.set(key.slice(3), Number(header[2]));
    else if (key === "RANDOM" || key === "SETRANDOM") hasRandom = true;
    else headers.set(key, header[2].trim());
  }
  if (hasRandom) warnings.push("#RANDOM（分岐）は、すべての分岐をまとめて読んでいます。");

  // 小節の頭の拍
  const measureStart: number[] = [0];
  const meters: { numerator: number; denominator: number }[] = [];
  let inexactMeter = false;
  for (let measure = 0; measure <= maxMeasure + 1; measure += 1) {
    const length = measureLengths.get(measure) ?? 1;
    const meter = meterFromMeasureLength(length);
    if (!meter.exact) inexactMeter = true;
    meters.push({ numerator: meter.numerator, denominator: meter.denominator });
    measureStart.push(measureStart[measure] + length * 4);
  }
  if (inexactMeter) warnings.push("割り切れない小節の長さがあり、拍子は近いもので表しています（ノーツの位置は元のまま）。");
  const beatAt = (measure: number, position: number) => measureStart[measure] + position * (measureStart[measure + 1] - measureStart[measure]);

  const bpm = Number(headers.get("BPM") ?? 120);
  const tempoChanges: { beat: number; bpm: number }[] = [];
  let stops = 0;
  let mines = 0;
  const lnObject = headers.get("LNOBJ")?.toUpperCase();
  const visible = new Map<string, { beat: number; value: string }[]>();
  const longChannel = new Map<string, number[]>();

  for (const line of lines) {
    for (const object of line.objects) {
      const beat = beatAt(line.measure, object.position);
      const channel = line.channel;
      if (channel === "03") tempoChanges.push({ beat, bpm: parseInt(object.value, 16) });
      else if (channel === "08") { const value = extendedBpm.get(object.value); if (value) tempoChanges.push({ beat, bpm: value }); }
      else if (channel === "09") stops += 1;
      else if (/^[12][1-9]$/.test(channel)) visible.set(channel, [...(visible.get(channel) ?? []), { beat, value: object.value }]);
      else if (/^[56][1-9]$/.test(channel)) {
        const lane = (channel[0] === "5" ? "1" : "2") + channel[1];
        longChannel.set(lane, [...(longChannel.get(lane) ?? []), beat]);
      } else if (/^[DE][1-9]$/.test(channel)) mines += 1;
    }
  }
  if (stops) warnings.push(`停止（STOP）${stops}か所は読み込みません。`);
  if (mines) warnings.push(`地雷ノーツ ${mines}個は読み込みません。`);

  const notes: ImportedNote[] = [];
  for (const [lane, objects] of visible) {
    objects.sort((a, b) => a.beat - b.beat);
    for (let index = 0; index < objects.length; index += 1) {
      const object = objects[index];
      if (lnObject && object.value === lnObject) {
        // #LNOBJ：直前のノーツがロングの始点、これが終点
        const previous = notes.filter((note) => note.lane === lane).at(-1);
        if (previous && previous.endBeat === undefined) previous.endBeat = object.beat;
        continue;
      }
      notes.push({ lane, beat: object.beat });
    }
  }
  for (const [lane, beats] of longChannel) {
    beats.sort((a, b) => a - b);
    for (let index = 0; index + 1 < beats.length; index += 2) notes.push({ lane, beat: beats[index], endBeat: beats[index + 1] });
    if (beats.length % 2) warnings.push(`終点のないロングノーツがありました（${lane}）。`);
  }

  const order = isPms ? PMS_ORDER : LANE_ORDER;
  const names = isPms ? PMS_NAMES : LANE_NAMES;
  const used = new Set(notes.map((note) => note.lane));
  const lanes: SourceLane[] = order.filter((id) => used.has(id)).map((id) => ({ id, label: names[id] ?? id }));
  for (const id of used) if (!order.includes(id)) lanes.push({ id, label: `ch${id}` });

  const offsetWarning = "この形式には音源の開始位置がないため、Offset は 0 にしています。曲に合わせて調整してください。";
  const chart: ImportedChart = {
    name: headers.get("PLAYLEVEL") ? `Lv.${headers.get("PLAYLEVEL")}` : "bms",
    lanes,
    notes,
    timing: { bpm, offsetUs: 0, tempoChanges, meterChanges: compressMeters(meters) },
    warnings: [...warnings, offsetWarning],
  };
  return { format: isPms ? ".pms" : ".bms", title: headers.get("TITLE"), charts: [chart] };
}
