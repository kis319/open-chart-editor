/**
 * 他のエディタ・ゲームの譜面を読み込むときの共通の形。
 * 各形式の読み込み（bms.ts など）は、元の譜面の「レーン（鍵盤）」ごとにノーツを拍の位置で返す。
 * どのレーンをこのエディタのどのレーンに当てるかは、読み込み画面で選ぶ（apply.ts）。
 */
import { MeterChange, PPQ, TempoChange, TimingSpec, normalizeMeterChanges, normalizeTempoChanges } from "../timing";

export interface SourceLane {
  id: string;
  label: string;
}

/** 元の譜面のノーツ。位置は拍（4分音符＝1）。endBeat があればロング。 */
export interface ImportedNote {
  lane: string;
  beat: number;
  endBeat?: number;
}

export interface ImportedTiming {
  bpm: number;
  /** 拍0が音源の何秒目か（µs）。 */
  offsetUs: number;
  tempoChanges: { beat: number; bpm: number }[];
  /** 小節番号（0始まり）ごとの拍子。 */
  meterChanges: MeterChange[];
}

export interface ImportedChart {
  /** 難易度名など、画面で選ぶときの名前。 */
  name: string;
  lanes: SourceLane[];
  notes: ImportedNote[];
  timing: ImportedTiming;
  /** 読み込めなかったもの（つまみ・地雷・停止など）の説明。 */
  warnings: string[];
}

export interface ImportedFile {
  format: string;
  title?: string;
  charts: ImportedChart[];
}

/** UTF-8 として読めなければ Shift_JIS として読む（.bms や古い .ksh の譜面は Shift_JIS が多い）。 */
export function decodeChartText(bytes: ArrayBuffer): string {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder("shift_jis").decode(bytes);
  }
  return text.replace(/^﻿/, "");
}

/** 4/4 を1とした小節の長さ（.bms の #xxx02 など）を拍子にする。分母は 4・8・16・32 の中で割り切れるものを選ぶ。 */
export function meterFromMeasureLength(length: number): { numerator: number; denominator: number; exact: boolean } {
  for (const denominator of [4, 8, 16, 32]) {
    const numerator = length * denominator;
    if (Math.abs(numerator - Math.round(numerator)) < 1e-6 && Math.round(numerator) >= 1) {
      return { numerator: Math.round(numerator), denominator, exact: true };
    }
  }
  return { numerator: Math.max(1, Math.round(length * 32)), denominator: 32, exact: false };
}

/** 拍を tick にする。 */
export function beatToTick(beat: number): number {
  return Math.round(beat * PPQ);
}

/** 読み込んだタイミングを、このエディタのタイミング（tick 単位）にする。 */
export function importedTimingSpec(timing: ImportedTiming): Required<TimingSpec> {
  const changes = timing.tempoChanges
    .map((change): TempoChange => ({ tick: beatToTick(change.beat), bpm: change.bpm }))
    .sort((a, b) => a.tick - b.tick);
  // 拍0にある BPM 変化は、最初の BPM として使う（.bms の #00003 など）
  const initial = changes.filter((change) => change.tick <= 0).at(-1)?.bpm ?? timing.bpm;
  return {
    bpm: initial,
    offsetUs: Math.round(timing.offsetUs),
    tempoChanges: normalizeTempoChanges(changes.filter((change) => change.tick > 0)),
    meterChanges: normalizeMeterChanges(timing.meterChanges),
  };
}

/** 拍子が小節ごとに決まる形式（.bms など）の、小節番号ごとの拍子の並びを、変化点だけの一覧にする。 */
export function compressMeters(perMeasure: { numerator: number; denominator: number }[]): MeterChange[] {
  const changes: MeterChange[] = [];
  let previous = { numerator: 4, denominator: 4 };
  perMeasure.forEach((meter, measure) => {
    if (meter.numerator !== previous.numerator || meter.denominator !== previous.denominator) {
      changes.push({ measure, numerator: meter.numerator, denominator: meter.denominator });
      previous = meter;
    }
  });
  return changes;
}

export function countNotesByLane(chart: ImportedChart): Map<string, number> {
  const counts = new Map<string, number>();
  for (const note of chart.notes) counts.set(note.lane, (counts.get(note.lane) ?? 0) + 1);
  return counts;
}
