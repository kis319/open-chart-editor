/**
 * 譜面ファイル（.ocep = Open Chart Editor Project）。1曲につき1ファイルで、音源の隣に「音源と同じ名前.ocep」として置く。
 * 中身は JSON で、BPM・拍子・レーン数・難易度の一覧と、全難易度のノーツをまとめて持つ。
 *
 * ノーツは [レーン, tick, 種類] / [レーン, tick, 種類, ロング番号] の配列で保存する（1ノーツ約15文字）。
 * ID は読み込むたびに振り直す（ID は編集中の選択・取り消しにしか使わない）。
 */
import { ChartNote, LANE_COUNT, NoteKind, newId, validateNotes } from "./model";
import { validateLaneCount, MAX_LANES } from "./lanes";
import { TimingSpec, normalizeMeterChanges, normalizeTempoChanges, secondsToTick, tickToSeconds, sameTempo } from "./timing";

export const PROJECT_EXTENSION = "ocep";
export const PROJECT_FORMAT = "open-chart-editor";
export const PROJECT_VERSION = 1;

export interface DifficultyDefinition {
  /** 保存に使う名前（変えない）。 */
  id: string;
  /** 画面と CSV のファイル名に使う名前。 */
  label: string;
}

export const DEFAULT_DIFFICULTIES: DifficultyDefinition[] = [
  { id: "EASY", label: "Easy" },
  { id: "NORMAL", label: "Normal" },
  { id: "HARD", label: "Hard" },
  { id: "EXPERT", label: "Expert" },
];

export interface ChartData {
  notes: ChartNote[];
  locked: boolean;
}

export interface ProjectTiming {
  bpm: number;
  offsetUs: number;
  tempoChanges: NonNullable<TimingSpec["tempoChanges"]>;
  meterChanges: NonNullable<TimingSpec["meterChanges"]>;
}

export interface Project {
  title: string;
  /** 音源ファイルの名前（.ocep と同じフォルダからの相対パス）。 */
  audio: string;
  timing: ProjectTiming;
  laneCount: number;
  difficulties: DifficultyDefinition[];
  charts: Record<string, ChartData>;
}

const KIND_CODES: NoteKind[] = ["tap", "long-start", "long-end"];
type CompactNote = [number, number, number] | [number, number, number, number];

export const DEFAULT_BPM = 120;

export function newProject(title: string, audio: string): Project {
  return {
    title,
    audio,
    timing: { bpm: DEFAULT_BPM, offsetUs: 0, tempoChanges: [], meterChanges: [] },
    laneCount: LANE_COUNT,
    difficulties: DEFAULT_DIFFICULTIES.map((item) => ({ ...item })),
    charts: {},
  };
}

export function chartOf(project: Project, difficulty: string): ChartData {
  return project.charts[difficulty] ?? { notes: [], locked: false };
}

export function withChart(project: Project, difficulty: string, patch: Partial<ChartData>): Project {
  return { ...project, charts: { ...project.charts, [difficulty]: { ...chartOf(project, difficulty), ...patch } } };
}

function encodeNotes(notes: ChartNote[]): CompactNote[] {
  const longIndex = new Map<string, number>();
  return [...notes]
    .sort((a, b) => a.tick - b.tick || a.lane - b.lane)
    .map((note) => {
      const kind = KIND_CODES.indexOf(note.kind);
      if (note.longId === undefined) return [note.lane, note.tick, kind];
      let index = longIndex.get(note.longId);
      if (index === undefined) { index = longIndex.size; longIndex.set(note.longId, index); }
      return [note.lane, note.tick, kind, index];
    });
}

function decodeNotes(value: unknown, laneCount: number, label: string): ChartNote[] {
  if (!Array.isArray(value)) throw new Error(`${label}のノーツ一覧が不正です。`);
  const longIds = new Map<number, string>();
  const notes = value.map((item: unknown) => {
    if (!Array.isArray(item) || (item.length !== 3 && item.length !== 4) || !item.every((part) => Number.isInteger(part))) {
      throw new Error(`${label}に不正なノーツがあります。`);
    }
    const [lane, tick, kindCode, longIndex] = item as number[];
    const kind = KIND_CODES[kindCode];
    if (!kind) throw new Error(`${label}に不正なノーツがあります。`);
    const note: ChartNote = { id: newId(), lane, tick, kind };
    if (longIndex !== undefined) {
      let longId = longIds.get(longIndex);
      if (longId === undefined) { longId = newId("long"); longIds.set(longIndex, longId); }
      note.longId = longId;
    }
    return note;
  });
  const errors = validateNotes(notes, laneCount);
  if (errors.length) throw new Error(`${label}: ${errors.join(" / ")}`);
  return notes;
}

/** 保存する文字列にする。差分が読みやすいよう、ノーツは1行に1つ並べる。 */
export function encodeProject(project: Project): string {
  const charts: Record<string, { locked?: true; notes: CompactNote[] }> = {};
  for (const difficulty of project.difficulties) {
    const chart = project.charts[difficulty.id];
    if (!chart || (!chart.notes.length && !chart.locked)) continue;
    charts[difficulty.id] = { ...(chart.locked ? { locked: true as const } : {}), notes: encodeNotes(chart.notes) };
  }
  const document = {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    title: project.title,
    audio: project.audio,
    timing: {
      bpm: project.timing.bpm,
      offsetUs: project.timing.offsetUs,
      ...(project.timing.tempoChanges.length ? { tempoChanges: project.timing.tempoChanges } : {}),
      ...(project.timing.meterChanges.length ? { meterChanges: project.timing.meterChanges } : {}),
    },
    laneCount: project.laneCount,
    difficulties: project.difficulties,
    charts,
  };
  // ノーツの配列だけは1行に1ノーツで書き、ほかは普通に字下げする。
  // 目印は、曲名などの文字列と重ならないものを選ぶ（重なると、その文字列までノーツに置き換わる）
  const plain = JSON.stringify(document);
  let prefix = "@@notes";
  while (plain.includes(prefix)) prefix = `@${prefix}`;
  const placeholder = new Map<string, string>();
  const json = JSON.stringify(document, (key, value) => {
    if (key === "notes" && Array.isArray(value)) {
      const marker = `${prefix}${placeholder.size}@@`;
      placeholder.set(marker, value.length ? `[\n${value.map((note: CompactNote) => `        ${JSON.stringify(note)}`).join(",\n")}\n      ]` : "[]");
      return marker;
    }
    return value;
  }, 2);
  let result = json;
  for (const [marker, notes] of placeholder) result = result.replace(`"${marker}"`, () => notes);
  return result + "\n";
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** 読み込んで中身を確かめる。おかしいところがあれば理由つきで投げる（元のファイルは変えない）。 */
export function decodeProject(text: string): Project {
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch (error) { throw new Error(`譜面ファイルを JSON として読めません: ${String(error)}`); }
  if (!isObject(parsed) || parsed.format !== PROJECT_FORMAT) throw new Error("Open Chart Editor の譜面ファイルではありません。");
  if (typeof parsed.version !== "number" || parsed.version > PROJECT_VERSION) throw new Error(`この譜面ファイルは新しい版（${String(parsed.version)}）で作られています。アプリを更新してください。`);
  if (typeof parsed.title !== "string" || typeof parsed.audio !== "string") throw new Error("譜面ファイルの曲名・音源名が不正です。");
  const timing = parsed.timing;
  if (!isObject(timing) || typeof timing.bpm !== "number" || !(timing.bpm > 0) || typeof timing.offsetUs !== "number" || !Number.isFinite(timing.offsetUs)) {
    throw new Error("譜面ファイルの BPM・Offset が不正です。");
  }
  const laneCount = parsed.laneCount ?? LANE_COUNT;
  if (typeof laneCount !== "number" || !Number.isInteger(laneCount) || laneCount < 1 || laneCount > MAX_LANES) throw new Error("譜面ファイルのレーン数が不正です。");
  const difficulties = parsed.difficulties ?? DEFAULT_DIFFICULTIES;
  if (!Array.isArray(difficulties) || !difficulties.length || !difficulties.every((item) => isObject(item) && typeof item.id === "string" && item.id && typeof item.label === "string")) {
    throw new Error("譜面ファイルの難易度一覧が不正です。");
  }
  const ids = new Set<string>();
  for (const item of difficulties as DifficultyDefinition[]) {
    if (ids.has(item.id)) throw new Error(`難易度が重複しています: ${item.id}`);
    ids.add(item.id);
  }
  const charts: Record<string, ChartData> = {};
  if (parsed.charts !== undefined && !isObject(parsed.charts)) throw new Error("譜面ファイルの譜面一覧が不正です。");
  for (const [id, chart] of Object.entries(parsed.charts ?? {})) {
    if (!ids.has(id)) throw new Error(`一覧にない難易度の譜面があります: ${id}`);
    if (!isObject(chart)) throw new Error(`${id}の譜面が不正です。`);
    charts[id] = { notes: decodeNotes(chart.notes ?? [], laneCount, id), locked: chart.locked === true };
  }
  return {
    title: parsed.title,
    audio: parsed.audio,
    timing: {
      bpm: timing.bpm,
      offsetUs: timing.offsetUs,
      tempoChanges: normalizeTempoChanges(timing.tempoChanges as ProjectTiming["tempoChanges"] | undefined),
      meterChanges: normalizeMeterChanges(timing.meterChanges as ProjectTiming["meterChanges"] | undefined),
    },
    laneCount,
    difficulties: (difficulties as DifficultyDefinition[]).map(({ id, label }) => ({ id, label })),
    charts,
  };
}

/**
 * タイミングを変える。BPM や途中の変化を変えたときは、置いたノーツが曲の同じ秒に残るよう全難易度の tick を付け直す
 * （keepSeconds=false なら tick を保ち、ノーツはグリッドと一緒に動く。Offset の微調整用）。
 */
export function changeTiming(project: Project, patch: Partial<ProjectTiming>, keepSeconds = true): Project {
  const timing: ProjectTiming = {
    ...project.timing,
    ...patch,
    tempoChanges: normalizeTempoChanges(patch.tempoChanges ?? project.timing.tempoChanges),
    meterChanges: normalizeMeterChanges(patch.meterChanges ?? project.timing.meterChanges),
  };
  if (!keepSeconds || sameTempo(project.timing, timing)) return { ...project, timing };
  const charts: Record<string, ChartData> = {};
  for (const [id, chart] of Object.entries(project.charts)) {
    const notes = chart.notes.map((note) => ({ ...note, tick: secondsToTick(tickToSeconds(note.tick, project.timing), timing) }));
    const errors = validateNotes(notes, project.laneCount);
    if (errors.length) throw new Error(`タイミングを変えるとノーツが重なります（${id}）: ${errors.join(" / ")}`);
    charts[id] = { ...chart, notes };
  }
  return { ...project, timing, charts };
}

/** 音源のパスから、隣に置く譜面ファイルのパス（拡張子を .ocep に替える）。 */
export function projectPathForAudio(audioPath: string): string {
  return audioPath.replace(/\.[^./\\]+$/, "") + `.${PROJECT_EXTENSION}`;
}

export function fileNameOf(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

export function directoryOf(path: string): string {
  const index = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return index >= 0 ? path.slice(0, index) : "";
}

export function joinPath(directory: string, name: string): string {
  if (!directory) return name;
  const separator = directory.includes("\\") ? "\\" : "/";
  return directory.replace(/[\\/]+$/, "") + separator + name.replace(/\//g, separator);
}

export function titleFromFileName(name: string): string {
  return fileNameOf(name).replace(/\.[^.]+$/, "");
}

/**
 * レーン数を変える。増やすのはいつでもできる。減らすときに、消えるレーンへノーツが置いてある難易度があれば、
 * ノーツを失わないよう変えずに理由を返す。
 */
export function setLaneCount(project: Project, laneCount: number): Project {
  validateLaneCount(laneCount);
  const blocked = project.difficulties
    .filter((difficulty) => chartOf(project, difficulty.id).notes.some((note) => note.lane >= laneCount))
    .map((difficulty) => difficulty.label);
  if (blocked.length) {
    throw new Error(`レーン${laneCount + 1}より右にノーツがある難易度があるため、${laneCount}レーンにできません: ${blocked.join("・")}。先にそのノーツを消すか移動してください。`);
  }
  return { ...project, laneCount };
}

function newDifficultyId(project: Project): string {
  for (let index = project.difficulties.length + 1; ; index += 1) {
    const id = `D${index}`;
    if (!project.difficulties.some((item) => item.id === id)) return id;
  }
}

function validateDifficultyLabel(project: Project, label: string, exceptId?: string): string {
  const trimmed = label.trim();
  if (!trimmed) throw new Error("難易度の名前を入れてください。");
  if (/[\\/:*?"<>|]/.test(trimmed)) throw new Error("難易度の名前に \\ / : * ? \" < > | は使えません（CSV のファイル名に使うため）。");
  if (project.difficulties.some((item) => item.id !== exceptId && item.label.toLocaleLowerCase() === trimmed.toLocaleLowerCase())) {
    throw new Error(`「${trimmed}」はもうあります。`);
  }
  return trimmed;
}

export function addDifficulty(project: Project, label: string): { project: Project; id: string } {
  const id = newDifficultyId(project);
  return { project: { ...project, difficulties: [...project.difficulties, { id, label: validateDifficultyLabel(project, label) }] }, id };
}

/** 名前だけを変える（保存に使う id は変えないので、譜面はそのまま）。 */
export function renameDifficulty(project: Project, id: string, label: string): Project {
  const trimmed = validateDifficultyLabel(project, label, id);
  return { ...project, difficulties: project.difficulties.map((item) => item.id === id ? { ...item, label: trimmed } : item) };
}

/** 難易度を消す。その難易度の譜面も消える（呼ぶ側で確認する）。最後の1つは消せない。 */
export function removeDifficulty(project: Project, id: string): Project {
  if (project.difficulties.length <= 1) throw new Error("難易度は1つ以上必要です。");
  const charts = { ...project.charts };
  delete charts[id];
  return { ...project, difficulties: project.difficulties.filter((item) => item.id !== id), charts };
}

export function moveDifficulty(project: Project, id: string, direction: -1 | 1): Project {
  const index = project.difficulties.findIndex((item) => item.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= project.difficulties.length) return project;
  const difficulties = [...project.difficulties];
  [difficulties[index], difficulties[target]] = [difficulties[target], difficulties[index]];
  return { ...project, difficulties };
}
