/**
 * 開いているもの（フォルダ1つ、または音源・譜面ファイル1つ）と、左の曲一覧。
 * 曲は「音源」と「同じ名前の .ocep」の組。片方だけでも一覧に並ぶ。
 */
import { FolderEntry } from "./platform";
import { directoryOf, fileNameOf, joinPath, projectPathForAudio, titleFromFileName } from "./project";

export interface LibrarySource {
  kind: "folder" | "audio" | "project";
  path: string;
}

export interface LibraryItem {
  /** 譜面ファイルのパス（まだ無くてもよい）。曲を見分けるキーにも使う。 */
  projectPath: string;
  title: string;
  /** 開いたフォルダからの、曲の入っているフォルダ（相対）。直下は空文字。 */
  folder: string;
  /** 見つかった音源のパス。 */
  audioPath?: string;
  hasProject: boolean;
}

function keyOf(path: string): string {
  return path.replace(/\\/g, "/").normalize("NFKC").toLocaleLowerCase("ja-JP");
}

/** フォルダの中身から曲一覧を作る。音源と、同じ名前の .ocep を1曲にまとめる。 */
export function libraryFromFolder(entries: FolderEntry[]): LibraryItem[] {
  const byProject = new Map<string, LibraryItem>();
  for (const entry of entries) {
    const projectPath = entry.kind === "project" ? entry.path : projectPathForAudio(entry.path);
    const relativeFolder = entry.relativePath.includes("/") ? entry.relativePath.slice(0, entry.relativePath.lastIndexOf("/")) : "";
    const key = keyOf(projectPath);
    const item = byProject.get(key) ?? { projectPath, title: titleFromFileName(entry.path), folder: relativeFolder, hasProject: false };
    if (entry.kind === "project") item.hasProject = true;
    else item.audioPath ??= entry.path;
    byProject.set(key, item);
  }
  return [...byProject.values()].sort((a, b) => a.folder.localeCompare(b.folder, "ja") || a.title.localeCompare(b.title, "ja"));
}

/** 音源ファイル1つを開いたときの曲一覧（1曲）。 */
export function libraryFromAudio(audioPath: string, projectExists: boolean): LibraryItem[] {
  return [{ projectPath: projectPathForAudio(audioPath), title: titleFromFileName(audioPath), folder: "", audioPath, hasProject: projectExists }];
}

/** 譜面ファイル1つを開いたときの曲一覧（1曲）。音源は譜面ファイルに書かれた名前で探す。 */
export function libraryFromProject(projectPath: string, audioName: string | undefined, audioExists: boolean): LibraryItem[] {
  return [{
    projectPath,
    title: titleFromFileName(projectPath),
    folder: "",
    audioPath: audioName && audioExists ? joinPath(directoryOf(projectPath), audioName) : undefined,
    hasProject: true,
  }];
}

export function sourceLabel(source: LibrarySource): string {
  return fileNameOf(source.path) || source.path;
}

const RECENT_KEY = "open-chart-editor:recent";
const RECENT_LIMIT = 10;

export function loadRecentSources(): LibrarySource[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    // v0.2.0 までの譜面ファイル（.ocp）は開かない
    return parsed.filter((item): item is LibrarySource => Boolean(item) && typeof item.path === "string" && ["folder", "audio", "project"].includes(item.kind)
      && !(item.kind === "project" && !item.path.toLowerCase().endsWith(".ocep")));
  } catch {
    return [];
  }
}

export function rememberRecentSource(source: LibrarySource): LibrarySource[] {
  const next = [source, ...loadRecentSources().filter((item) => keyOf(item.path) !== keyOf(source.path))].slice(0, RECENT_LIMIT);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* 覚えられなくても開くのには困らない */ }
  return next;
}

export function forgetRecentSource(path: string): LibrarySource[] {
  const next = loadRecentSources().filter((item) => keyOf(item.path) !== keyOf(path));
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* 同上 */ }
  return next;
}
