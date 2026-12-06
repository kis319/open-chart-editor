import { ChartNote, TimingSpec, tickToSeconds } from "./model";
import { TAP_FIXED_ADVANCE_SECONDS } from "./preview";

// 判定の幅：PERFECT ±40ms、GREAT ±80ms。
export const PERFECT_WINDOW_SECONDS = 0.04;
export const GREAT_WINDOW_SECONDS = 0.08;
export const LONG_RELEASE_GRACE_SECONDS = 0.2;
export const PLAYTEST_LEAD_IN_SECONDS = 2;
export const PLAYTEST_SPEED_MIN = 1;
export const PLAYTEST_SPEED_MAX = 40;
export const PLAYTEST_SPEED_DEFAULT = 30;
export const PLAYTEST_ADJUST_MS_MIN = -300;
export const PLAYTEST_ADJUST_MS_MAX = 300;
export const PLAYTEST_ADJUST_MS_STEP = 5;
// 音ズレ補正の初期値（保存値がないとき）。環境によってずれ方が違うので、テストプレイ中に変えられる。
export const PLAYTEST_ADJUST_MS_DEFAULT = -120;

export type PlaytestJudge = "perfect" | "great" | "miss";

export interface PlaytestNote {
  id: string;
  lane: number;
  startSeconds: number;
  endSeconds?: number;
  successSeconds?: number;
  kind: "tap" | "long";
}

export function judgePlaytestTiming(deltaSeconds: number): Exclude<PlaytestJudge, "miss"> | undefined {
  const absolute = Math.abs(deltaSeconds);
  if (absolute <= PERFECT_WINDOW_SECONDS) return "perfect";
  if (absolute <= GREAT_WINDOW_SECONDS) return "great";
  return undefined;
}

export function longSuccessSeconds(startSeconds: number, endSeconds: number): number {
  if (!(endSeconds > startSeconds)) throw new Error("ロングノーツの終了時刻は開始時刻より後である必要があります。");
  return Math.max(startSeconds, endSeconds - LONG_RELEASE_GRACE_SECONDS);
}

export function buildPlaytestNotes(notes: ChartNote[], timing: TimingSpec): PlaytestNote[] {
  const ends = new Map(notes
    .filter((note) => note.kind === "long-end" && note.longId)
    .map((note) => [note.longId, note]));
  return notes.flatMap((note): PlaytestNote[] => {
    const startSeconds = tickToSeconds(note.tick, timing);
    if (note.kind === "tap") return [{ id: note.id, lane: note.lane, startSeconds, kind: "tap" }];
    if (note.kind === "long-end") return [];
    const end = note.longId ? ends.get(note.longId) : undefined;
    if (!end) throw new Error(`ロングノーツ ${note.longId ?? note.id} の終点がありません。`);
    const endSeconds = tickToSeconds(end.tick, timing);
    return [{
      id: note.id,
      lane: note.lane,
      startSeconds,
      endSeconds,
      successSeconds: longSuccessSeconds(startSeconds, endSeconds),
      kind: "long",
    }];
  }).sort((left, right) => left.startSeconds - right.startSeconds || left.lane - right.lane);
}

export function calculatePlaytestScore(totalNotes: number, perfect: number, great: number): number {
  if (!Number.isInteger(totalNotes) || totalNotes < 0) throw new Error("総ノーツ数が不正です。");
  if (![perfect, great].every((value) => Number.isInteger(value) && value >= 0)) throw new Error("判定数が不正です。");
  if (perfect + great > totalNotes) throw new Error("判定数が総ノーツ数を超えています。");
  if (totalNotes === 0) return 0;
  return Math.round(1_000_000 * (perfect + great * 0.5) / totalNotes);
}

export function playtestTimingOffset(deltaSeconds: number): { direction: "FAST" | "LATE"; milliseconds: number } {
  if (!Number.isFinite(deltaSeconds)) throw new Error("判定誤差が不正です。");
  return {
    direction: deltaSeconds < 0 ? "FAST" : "LATE",
    milliseconds: Math.round(Math.abs(deltaSeconds) * 1000),
  };
}

export function playtestLeadInChartSeconds(startSeconds: number, elapsedSeconds: number): number {
  if (![startSeconds, elapsedSeconds].every(Number.isFinite) || elapsedSeconds < 0) {
    throw new Error("プレロール時刻が不正です。");
  }
  return startSeconds - PLAYTEST_LEAD_IN_SECONDS + Math.min(PLAYTEST_LEAD_IN_SECONDS, elapsedSeconds);
}

export function shouldDrawPlaytestNote(note: PlaytestNote, judged: boolean, currentSeconds: number): boolean {
  if (!Number.isFinite(currentSeconds)) throw new Error("描画時刻が不正です。");
  if (note.kind === "tap") return !judged;
  if (note.endSeconds === undefined) throw new Error(`ロングノーツ ${note.id} の終了時刻がありません。`);
  return currentSeconds < note.endSeconds;
}

export function playtestTravelSeconds(speed: number): number {
  if (!Number.isInteger(speed) || speed < PLAYTEST_SPEED_MIN || speed > PLAYTEST_SPEED_MAX) {
    throw new Error(`ノーツ速度は${PLAYTEST_SPEED_MIN}〜${PLAYTEST_SPEED_MAX}で指定してください。`);
  }
  // ノーツが画面の上から判定ラインまで流れる秒数。1〜20 は 5.2秒→1秒、21〜40 は 1秒→0.25秒。
  if (speed <= 20) return 5.2 - (speed - PLAYTEST_SPEED_MIN) * 4.2 / 19;
  return 1 - (speed - 20) * 0.75 / 20;
}

/**
 * テストプレイの時計（耳に届いている曲の位置）。
 * audio.currentTime は実際に聞こえる音より先に進む。曲はタップ音と同じAudioContextを通るので、
 * プレビューのタップ音と同じ固定遅れ（TAP_FIXED_ADVANCE_SECONDS）と、AudioContextの出力遅延を引く。
 * adjustMs は環境差の手動補正で、＋にするとノーツが遅れて判定線に来る。
 */
export function playtestAudibleSeconds(mediaSeconds: number, outputLatencySeconds: number, adjustMs: number): number {
  if (![mediaSeconds, outputLatencySeconds, adjustMs].every(Number.isFinite)) throw new Error("テストプレイの時刻が不正です。");
  return mediaSeconds - TAP_FIXED_ADVANCE_SECONDS - Math.max(0, outputLatencySeconds) - adjustMs / 1000;
}

/** オートプレイで、タップ音をこの秒数先まで予約しておく（プレビューと同じ）。 */
export const AUTO_PLAY_SOUND_LOOKAHEAD_SECONDS = 0.12;

/**
 * 開始時刻順に並んだノーツの index 番目から、untilSeconds までに始まるノーツを取り出す。
 * オートプレイで「今叩くノーツ」「今予約するタップ音」を順に拾うのに使う。
 */
export function takeDueNotes(notes: readonly PlaytestNote[], index: number, untilSeconds: number): { due: PlaytestNote[]; next: number } {
  const due: PlaytestNote[] = [];
  let next = index;
  while (next < notes.length && notes[next].startSeconds <= untilSeconds) {
    due.push(notes[next]);
    next += 1;
  }
  return { due, next };
}

export function clampPlaytestAdjustMs(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const stepped = Math.round(value / PLAYTEST_ADJUST_MS_STEP) * PLAYTEST_ADJUST_MS_STEP;
  return Math.min(PLAYTEST_ADJUST_MS_MAX, Math.max(PLAYTEST_ADJUST_MS_MIN, stepped));
}
