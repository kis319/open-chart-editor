/**
 * 曲の時間の地図（テンポマップ）。tick と秒、tick と小節の変換はすべてここを通す。
 *
 * - BPM は tick 0 の値（bpm）と、途中の変化（tempoChanges）で表す。変化は tick で置く。
 * - 拍子は小節番号（0始まり）で置く（meterChanges）。小節の頭にしか置けないので、tick ではなく小節で持つ。
 *   変化がなければ 4/4。
 * - offsetUs は tick 0 が曲のどの時刻に当たるか（µs）。
 */
export const PPQ = 960;
/** 4分音符4つ分（全音符）の tick。グリッドの「1/16」などはこれを割った長さ。 */
export const WHOLE_NOTE_TICKS = PPQ * 4;

export interface TempoChange {
  tick: number;
  bpm: number;
}

export interface MeterChange {
  /** 0始まりの小節番号（画面の「1小節目」は 0）。 */
  measure: number;
  numerator: number;
  denominator: number;
}

export interface TimingSpec {
  bpm: number;
  offsetUs: number;
  tempoChanges?: TempoChange[];
  meterChanges?: MeterChange[];
}

interface TempoSegment {
  tick: number;
  bpm: number;
  startSeconds: number;
}

export interface MeterSegment {
  measure: number;
  tick: number;
  numerator: number;
  denominator: number;
  measureTicks: number;
  beatTicks: number;
}

export const METER_DENOMINATORS = [1, 2, 4, 8, 16, 32] as const;

function assertBpm(bpm: number): void {
  if (!(bpm > 0) || !Number.isFinite(bpm)) throw new Error("BPMは0より大きい値で指定してください。");
}

export function validateMeter(numerator: number, denominator: number): void {
  if (!Number.isInteger(numerator) || numerator < 1 || numerator > 64) throw new Error("拍子の分子は1〜64の整数で指定してください。");
  if (!METER_DENOMINATORS.includes(denominator as never)) throw new Error("拍子の分母は1・2・4・8・16・32のどれかで指定してください。");
}

/** 変化点を並べ替え、重複・不正な値を弾く。保存前と読み込み時に使う。 */
export function normalizeTempoChanges(changes: readonly TempoChange[] | undefined): TempoChange[] {
  const byTick = new Map<number, number>();
  for (const change of changes ?? []) {
    if (!Number.isInteger(change.tick) || change.tick <= 0) throw new Error(`BPM変化の位置が不正です: ${change.tick}`);
    assertBpm(change.bpm);
    byTick.set(change.tick, change.bpm);
  }
  return [...byTick.entries()].sort(([a], [b]) => a - b).map(([tick, bpm]) => ({ tick, bpm }));
}

export function normalizeMeterChanges(changes: readonly MeterChange[] | undefined): MeterChange[] {
  const byMeasure = new Map<number, MeterChange>();
  for (const change of changes ?? []) {
    if (!Number.isInteger(change.measure) || change.measure < 0) throw new Error(`拍子変化の小節が不正です: ${change.measure}`);
    validateMeter(change.numerator, change.denominator);
    byMeasure.set(change.measure, { measure: change.measure, numerator: change.numerator, denominator: change.denominator });
  }
  return [...byMeasure.values()].sort((a, b) => a.measure - b.measure);
}

const tempoCache = new WeakMap<object, TempoSegment[]>();
const meterCache = new WeakMap<object, MeterSegment[]>();

function tempoSegments(spec: TimingSpec): TempoSegment[] {
  const cached = tempoCache.get(spec);
  if (cached) return cached;
  assertBpm(spec.bpm);
  const segments: TempoSegment[] = [{ tick: 0, bpm: spec.bpm, startSeconds: spec.offsetUs / 1_000_000 }];
  for (const change of spec.tempoChanges ?? []) {
    const last = segments[segments.length - 1];
    if (change.tick <= last.tick) continue;
    assertBpm(change.bpm);
    const startSeconds = last.startSeconds + (change.tick - last.tick) / PPQ * 60 / last.bpm;
    if (change.bpm === last.bpm) continue;
    segments.push({ tick: change.tick, bpm: change.bpm, startSeconds });
  }
  tempoCache.set(spec, segments);
  return segments;
}

export function meterSegments(spec: Pick<TimingSpec, "meterChanges">): MeterSegment[] {
  const cached = meterCache.get(spec);
  if (cached) return cached;
  const make = (measure: number, tick: number, numerator: number, denominator: number): MeterSegment => {
    const beatTicks = WHOLE_NOTE_TICKS / denominator;
    return { measure, tick, numerator, denominator, beatTicks, measureTicks: beatTicks * numerator };
  };
  const segments: MeterSegment[] = [make(0, 0, 4, 4)];
  for (const change of spec.meterChanges ?? []) {
    const last = segments[segments.length - 1];
    if (change.measure < last.measure) continue;
    const tick = last.tick + (change.measure - last.measure) * last.measureTicks;
    const next = make(change.measure, tick, change.numerator, change.denominator);
    if (change.measure === last.measure) segments[segments.length - 1] = next;
    else if (last.numerator !== change.numerator || last.denominator !== change.denominator) segments.push(next);
  }
  meterCache.set(spec, segments);
  return segments;
}

function findLast<T>(items: T[], accept: (item: T) => boolean): T {
  let low = 0;
  let high = items.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (accept(items[middle])) low = middle;
    else high = middle - 1;
  }
  return items[low];
}

export function tickToSeconds(tick: number, spec: TimingSpec): number {
  const segment = findLast(tempoSegments(spec), (item) => item.tick <= tick);
  return segment.startSeconds + (tick - segment.tick) / PPQ * 60 / segment.bpm;
}

/** 秒から tick（整数に丸める）。 */
export function secondsToTick(seconds: number, spec: TimingSpec): number {
  const segment = findLast(tempoSegments(spec), (item) => item.startSeconds <= seconds);
  return Math.round(segment.tick + (seconds - segment.startSeconds) * segment.bpm * PPQ / 60);
}

/** その tick で鳴っている BPM。 */
export function bpmAtTick(tick: number, spec: TimingSpec): number {
  return findLast(tempoSegments(spec), (item) => item.tick <= tick).bpm;
}

/** tick を「何小節目か」（0始まり、小数つき）に変える。 */
export function tickToMeasure(tick: number, spec: Pick<TimingSpec, "meterChanges">): number {
  const segment = findLast(meterSegments(spec), (item) => item.tick <= tick);
  return segment.measure + (tick - segment.tick) / segment.measureTicks;
}

export function measureToTick(measure: number, spec: Pick<TimingSpec, "meterChanges">): number {
  const segment = findLast(meterSegments(spec), (item) => item.measure <= measure);
  return segment.tick + (measure - segment.measure) * segment.measureTicks;
}

export function meterAtMeasure(measure: number, spec: Pick<TimingSpec, "meterChanges">): MeterSegment {
  return findLast(meterSegments(spec), (item) => item.measure <= measure);
}

/** 2つのタイミングが同じ秒の対応を持つか（保存された譜面を作り直す必要があるかの判定）。 */
export function sameTempo(a: TimingSpec, b: TimingSpec): boolean {
  if (a.bpm !== b.bpm || a.offsetUs !== b.offsetUs) return false;
  const left = normalizeTempoChanges(a.tempoChanges);
  const right = normalizeTempoChanges(b.tempoChanges);
  return left.length === right.length && left.every((change, index) => change.tick === right[index].tick && change.bpm === right[index].bpm);
}

/** 保存や比較に使う、変化点まで含めたタイミングの写し。 */
export function timingSnapshot(spec: TimingSpec): Required<TimingSpec> {
  return {
    bpm: spec.bpm,
    offsetUs: spec.offsetUs,
    tempoChanges: normalizeTempoChanges(spec.tempoChanges),
    meterChanges: normalizeMeterChanges(spec.meterChanges),
  };
}

/** 曲の中に BPM・拍子の変化があるか。 */
export function hasTimingChanges(spec: TimingSpec): boolean {
  return Boolean(spec.tempoChanges?.length || spec.meterChanges?.length);
}
