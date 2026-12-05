/**
 * ファイルの読み書きとファイル選択の画面。アプリ（Tauri）の中でだけ動く。
 * 読み書きの本体は src-tauri/src/lib.rs の命令。
 */
import { invoke, isTauri } from "@tauri-apps/api/core";
import { ask, open, save } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";

export const AUDIO_EXTENSIONS = ["wav", "mp3", "ogg", "m4a", "aac", "flac"];

export interface FolderEntry {
  relativePath: string;
  path: string;
  kind: "audio" | "project";
}

export function isDesktopApp(): boolean {
  return isTauri();
}

function requireDesktop(): void {
  if (!isTauri()) throw new Error("ファイルを開くには、デスクトップアプリ（npm run app）で起動してください。");
}

export async function pickAudioFile(): Promise<string | null> {
  requireDesktop();
  return await open({ multiple: false, directory: false, title: "音源ファイルを開く", filters: [{ name: "音源", extensions: AUDIO_EXTENSIONS }] });
}

export async function pickProjectFile(): Promise<string | null> {
  requireDesktop();
  return await open({ multiple: false, directory: false, title: "譜面ファイルを開く", filters: [{ name: "譜面ファイル", extensions: ["ocep"] }] });
}

export async function pickFolder(title: string): Promise<string | null> {
  requireDesktop();
  return await open({ multiple: false, directory: true, title });
}

export async function pickCsvToOpen(): Promise<string | null> {
  requireDesktop();
  return await open({ multiple: false, directory: false, title: "CSV を読み込む", filters: [{ name: "CSV", extensions: ["csv"] }] });
}

export async function pickChartToImport(extensions: string[]): Promise<string | null> {
  requireDesktop();
  return await open({ multiple: false, directory: false, title: "他の形式の譜面を読み込む", filters: [{ name: "譜面（.bms・.osu・.sm・.ksh など）", extensions }] });
}

export async function pickSaveFile(defaultPath: string, name: string, extension: string): Promise<string | null> {
  requireDesktop();
  return await save({ title: "書き出す", defaultPath, filters: [{ name, extensions: [extension] }] });
}

export async function confirmDialog(message: string, title = "確認"): Promise<boolean> {
  if (!isTauri()) return window.confirm(message);
  return await ask(message, { title, kind: "warning", okLabel: "続ける", cancelLabel: "やめる" });
}

/** フォルダの一覧で読むファイル数の上限（src-tauri/src/lib.rs の MAX_ENTRIES と同じ）。深さは8階層まで。 */
export const FOLDER_ENTRY_LIMIT = 5000;

export async function listFolder(path: string): Promise<FolderEntry[]> {
  requireDesktop();
  return await invoke<FolderEntry[]>("list_folder", { path });
}

/** テキストを読む。ファイルがなければ null。 */
export async function readTextFile(path: string): Promise<string | null> {
  requireDesktop();
  return await invoke<string | null>("read_text_file", { path });
}

export async function writeTextFile(path: string, contents: string): Promise<void> {
  requireDesktop();
  await invoke("write_text_file", { path, contents });
}

export async function writeBinaryFile(path: string, contents: Uint8Array): Promise<void> {
  requireDesktop();
  await invoke("write_binary_file", { path, contents: Array.from(contents) });
}

export async function readBinaryFile(path: string): Promise<ArrayBuffer> {
  requireDesktop();
  return await invoke<ArrayBuffer>("read_binary_file", { path });
}

export async function pathExists(path: string): Promise<boolean> {
  requireDesktop();
  return await invoke<boolean>("path_exists", { path });
}

/**
 * ダブルクリックなどで開くよう頼まれた譜面ファイルを受け取る。
 * 起動したときと、起動中に頼まれたとき（open-requested の知らせ）に呼ぶ。受け取ったものはアプリ側から消える。
 */
export async function takeOpenRequests(): Promise<string[]> {
  if (!isTauri()) return [];
  return await invoke<string[]>("take_open_requests");
}

/** 開くよう頼まれたときに呼ぶ。止めるための関数を返す。 */
export async function onOpenRequested(handler: () => void): Promise<() => void> {
  if (!isTauri()) return () => {};
  return await listen("open-requested", handler);
}
