import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { chartCsvFileName, exportChartCsv, importChartCsv, safeFileName } from "./csv";
import { EXPORT_FORMATS, exportChartMidi, exportDifficulty, exportExtension } from "./exporters";
import { ExportDialog, ExportRequest } from "./components/ExportDialog";
import { copySelection, deleteNoteById, expandLongSelection, mirrorSelected, moveSelected, pasteClipboard, placeNote, toggleNoteAt } from "./editorState";
import { ChartNote, ClipboardNote, PlacementKind, adjacentGridTick, gridCycleValues, gridStepTicks, secondsToTick, shiftOffsetByBeats, snapTickToGrid, tickToSeconds } from "./model";
import { NoteColors, NoteSkin, noteSkinLabel, parseNoteColors, parseNoteSkin } from "./noteSkins";
import { EditorToolbar } from "./components/EditorToolbar";
import { LogoMark, PlayIcon } from "./components/Icons";
import { FileMenu, HelpMenu, ViewMenu } from "./components/Menus";
import { SongList } from "./components/SongList";
import { StartScreen } from "./components/StartScreen";
import { SongSettingsDialog } from "./components/SongSettingsDialog";
import { KeyConfigDialog } from "./components/KeyConfigDialog";
import { LicenseDialog } from "./components/LicenseDialog";
import { ImportDialog, ImportRequest } from "./components/ImportDialog";
import { IMPORT_EXTENSIONS, parseChartFile } from "./importers";
import { ImportedFile } from "./importers/common";
import { applyImport } from "./importers/apply";
import { TransportBar, formatTime } from "./components/TransportBar";
import { TimingPanel } from "./components/TimingPanel";
import { bpmAtTick, meterAtMeasure, tickToMeasure } from "./timing";
import { KeyConfig, bindingLabel, editorLaneForEvent, loadKeyConfig, matchShortcut, saveKeyConfig } from "./keyConfig";
import { TAP_SCHEDULE_LOOKAHEAD_SECONDS, compensateTapProcessingDelay, findAttackOffsetSeconds, playableNoteTicksBetween, previewStartSecondsAtCursor } from "./preview";
import { Timeline } from "./Timeline";
import { Playtest } from "./Playtest";
import { Project, ProjectTiming, addDifficulty, changeTiming, moveDifficulty, removeDifficulty, renameDifficulty, setLaneCount, chartOf, decodeProject, directoryOf, encodeProject, fileNameOf, joinPath, newProject, projectPathForAudio, withChart } from "./project";
import { LibraryItem, LibrarySource, forgetRecentSource, libraryFromAudio, libraryFromFolder, libraryFromProject, loadRecentSources, rememberRecentSource } from "./library";
import { FOLDER_ENTRY_LIMIT, confirmDialog, isDesktopApp, listFolder, onOpenRequested, takeOpenRequests, pathExists, pickAudioFile, pickChartToImport, pickCsvToOpen, pickFolder, pickProjectFile, pickSaveFile, readBinaryFile, readTextFile, writeBinaryFile, writeTextFile } from "./platform";

const CLAP_VOLUME_STORAGE_KEY = "open-chart-editor:clap-volume";
const TAP_SOUND_ENABLED_STORAGE_KEY = "open-chart-editor:tap-sound-enabled";
const MUSIC_VOLUME_STORAGE_KEY = "open-chart-editor:music-volume";

/** 保存した音量（0〜100）を読む。なければ・壊れていれば fallback。 */
function loadVolume(key: string, fallback: number): number {
  try {
    const saved = window.localStorage.getItem(key);
    if (saved === null) return fallback;
    const value = Number(saved);
    return Number.isFinite(value) && value >= 0 && value <= 100 ? value : fallback;
  } catch {
    return fallback;
  }
}
const AUTO_SCROLL_ENABLED_STORAGE_KEY = "open-chart-editor:auto-scroll-enabled";
const NOTE_SKIN_STORAGE_KEY = "open-chart-editor:note-skin";
const NOTE_COLORS_STORAGE_KEY = "open-chart-editor:note-colors";
const TIMELINE_MEASURES_PER_COLUMN_STORAGE_KEY = "open-chart-editor:timeline:measures-per-column";
const TIMELINE_COLUMN_HEAD_MEASURE_STORAGE_KEY = "open-chart-editor:timeline-column-head-measure";
/** 編集してから譜面ファイルに書くまでの待ち時間。 */
const AUTOSAVE_DELAY_MS = 600;

function loadStoredInteger(key: string, fallback: number, min: number, max: number): number {
  const value = Number(window.localStorage.getItem(key));
  return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;
}

function fileNameKey(name: string): string {
  return name.normalize("NFKC").toLocaleLowerCase("ja-JP");
}

function errorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

async function confirmOverwrite(subject: string, fileNames: string[]): Promise<boolean> {
  if (!fileNames.length) return true;
  const shown = fileNames.slice(0, 12).map((name) => `・${name}`).join("\n");
  const remainder = fileNames.length > 12 ? `\nほか${fileNames.length - 12}件` : "";
  return await confirmDialog(`${subject}と内容が一致しない譜面が${fileNames.length}件あります。\n\n${shown}${remainder}\n\n上書きしてもよろしいですか？`, "上書きの確認");
}

/** 音源のパスを決める。一覧で見つかった音源がなければ、譜面ファイルに書かれた名前で隣を探す。 */
async function resolveAudioPath(item: LibraryItem, project: Project): Promise<string | undefined> {
  if (item.audioPath) return item.audioPath;
  if (!project.audio) return undefined;
  const candidate = joinPath(directoryOf(item.projectPath), project.audio);
  return await pathExists(candidate) ? candidate : undefined;
}

/** 起動時の処理は1回だけ（開発時の StrictMode で effect が2回動いても、開き直しを重ねない）。 */
let startupHandled = false;

export default function App() {
  const [source, setSource] = useState<LibrarySource | null>(null);
  const [library, setLibrary] = useState<LibraryItem[]>([]);
  const [recent, setRecent] = useState<LibrarySource[]>(loadRecentSources);
  const [currentPath, setCurrentPath] = useState("");
  const [project, setProject] = useState<Project | null>(null);
  const [projectError, setProjectError] = useState("");
  const [isLoadingProject, setIsLoadingProject] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [audioPath, setAudioPath] = useState<string>();
  const [audioLoaded, setAudioLoaded] = useState(false);
  const [difficulty, setDifficulty] = useState("EASY");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [placement, setPlacement] = useState<PlacementKind>("tap");
  const [grid, setGrid] = useState(16);
  const [customGrid, setCustomGrid] = useState(20);
  const [cursorTick, setCursorTick] = useState(0);
  const [duration, setDuration] = useState(0);
  const [previewSeconds, setPreviewSeconds] = useState(0);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [isPlaytestOpen, setIsPlaytestOpen] = useState(false);
  const [isBulkChartProcessing, setIsBulkChartProcessing] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [keyConfig, setKeyConfig] = useState<KeyConfig>(loadKeyConfig);
  const [keyConfigOpen, setKeyConfigOpen] = useState(false);
  const [licensesOpen, setLicensesOpen] = useState(false);
  const [importing, setImporting] = useState<{ fileName: string; file: ImportedFile } | null>(null);
  const [clapVolume, setClapVolume] = useState(() => loadVolume(CLAP_VOLUME_STORAGE_KEY, 80));
  // 曲の音量（タップ音とは別）。曲を下げてタップ音だけを聞きたいときに使う。
  const [musicVolume, setMusicVolume] = useState(() => loadVolume(MUSIC_VOLUME_STORAGE_KEY, 100));
  const musicVolumeRef = useRef(musicVolume);
  musicVolumeRef.current = musicVolume;
  const [tapSoundEnabled, setTapSoundEnabled] = useState(() => window.localStorage.getItem(TAP_SOUND_ENABLED_STORAGE_KEY) !== "false");
  const [autoScrollEnabled, setAutoScrollEnabled] = useState(() => window.localStorage.getItem(AUTO_SCROLL_ENABLED_STORAGE_KEY) !== "false");
  const [noteSkin, setNoteSkin] = useState<NoteSkin>(() => { try { return parseNoteSkin(window.localStorage.getItem(NOTE_SKIN_STORAGE_KEY)); } catch { return parseNoteSkin(null); } });
  const [noteColors, setNoteColors] = useState<NoteColors>(() => { try { return parseNoteColors(window.localStorage.getItem(NOTE_COLORS_STORAGE_KEY)); } catch { return parseNoteColors(null); } });
  const [measuresPerColumn, setMeasuresPerColumn] = useState(() => loadStoredInteger(TIMELINE_MEASURES_PER_COLUMN_STORAGE_KEY, 2, 1, 16));
  const [columnHeadMeasure, setColumnHeadMeasure] = useState(() => loadStoredInteger(TIMELINE_COLUMN_HEAD_MEASURE_STORAGE_KEY, 1, 1, measuresPerColumn));
  const [timingUnlocked, setTimingUnlocked] = useState(false);
  const [status, setStatus] = useState(isDesktopApp() ? "音源ファイルか、曲の入ったフォルダを開いてください。" : "ブラウザでは表示の確認だけできます。ファイルを開くにはデスクトップアプリ（npm run app）で起動してください。");
  const [error, setError] = useState("");
  const [songFilter, setSongFilter] = useState("");
  const clipboardRef = useRef<ClipboardNote[]>([]);
  const historyRef = useRef<ChartNote[][]>([]);
  const futureRef = useRef<ChartNote[][]>([]);
  const audioRef = useRef<HTMLAudioElement>(null);
  const audioUrlRef = useRef<string | undefined>(undefined);
  const shiftAnchorRef = useRef<number | undefined>(undefined);
  const tapAudioContextRef = useRef<AudioContext | undefined>(undefined);
  const musicAudioSourceRef = useRef<MediaElementAudioSourceNode | undefined>(undefined);
  const musicGainRef = useRef<GainNode | undefined>(undefined);
  const tapSoundBufferRef = useRef<AudioBuffer | undefined>(undefined);
  const tapSoundAttackOffsetRef = useRef(0);
  const tapSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const scheduledThroughTickRef = useRef<number | undefined>(undefined);
  const previewStartSecondsRef = useRef<number | undefined>(undefined);
  const previewStartTickRef = useRef<number | undefined>(undefined);
  /** 保存処理から最新の状態を読むための写し（保存は非同期で、古い描画の値を使わないように）。 */
  const projectRef = useRef<Project | null>(null);
  const currentPathRef = useRef("");
  const dirtyRef = useRef(false);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  /** 曲を開く要求の番号（後から開いた曲の読み込みだけを使う）。 */
  const openRequestRef = useRef(0);
  projectRef.current = project;
  currentPathRef.current = currentPath;
  dirtyRef.current = dirty;

  const currentItem = library.find((item) => item.projectPath === currentPath);
  const timing: ProjectTiming | undefined = project?.timing;
  const chart = project ? chartOf(project, difficulty) : undefined;
  const notes = useMemo(() => chart?.notes ?? [], [chart]);
  const chartLocked = chart?.locked ?? false;
  const laneCount = project?.laneCount ?? 5;
  // 一括の読み込み・書き出しの間は編集しない（処理の前に取った写しで上書きしないように）
  const chartReady = Boolean(project) && !projectError && !isLoadingProject && !isBulkChartProcessing;
  const difficulties = project?.difficulties ?? [];
  const difficultyLabel = difficulties.find((item) => item.id === difficulty)?.label ?? difficulty;

  const showError = useCallback((value: unknown) => {
    setError(errorMessage(value));
  }, []);

  /** 譜面ファイルへ書く。保存は1つずつ順番に行い、書いている間に入った変更も書き終えてから戻る。 */
  const flushProject = useCallback(async (): Promise<void> => {
    const run = async () => {
      setSaving(true);
      try {
        for (;;) {
          const target = projectRef.current;
          const path = currentPathRef.current;
          if (!target || !path || !dirtyRef.current) return;
          await writeTextFile(path, encodeProject(target));
          setLibrary((items) => items.map((item) => item.projectPath === path ? { ...item, hasProject: true } : item));
          if (projectRef.current === target && currentPathRef.current === path) { dirtyRef.current = false; setDirty(false); return; }
        }
      } finally {
        setSaving(false);
      }
    };
    saveChainRef.current = saveChainRef.current.then(run, run);
    await saveChainRef.current;
  }, []);

  useEffect(() => {
    if (!dirty || !project) return;
    const timer = window.setTimeout(() => { flushProject().catch(showError); }, AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [dirty, flushProject, project, showError]);

  // ウィンドウを閉じるときは、まだ書いていない変更を書いてから閉じる。
  useEffect(() => {
    if (!isDesktopApp()) return;
    let unlisten: (() => void) | undefined;
    void getCurrentWindow().onCloseRequested(async (event) => {
      try {
        await flushProject();
      } catch (reason) {
        // 書けなかったときは、知らせずに閉じない（閉じるかどうかを選んでもらう）
        if (!await confirmDialog(`譜面を保存できませんでした。
${errorMessage(reason)}

保存せずに閉じますか？（最後の変更は失われます）`, "保存できませんでした")) {
          event.preventDefault();
          showError(reason);
        }
      }
    }).then((stop) => { unlisten = stop; });
    return () => unlisten?.();
  }, [flushProject, showError]);

  /** 譜面を変える。編集の取り消し履歴に積み、保存の予約をする。 */
  const updateProject = useCallback((update: (current: Project) => Project) => {
    setProject((current) => {
      if (!current) return current;
      const next = update(current);
      if (next !== current) { dirtyRef.current = true; setDirty(true); }
      return next;
    });
  }, []);

  const setNotes = useCallback((next: ChartNote[]) => {
    updateProject((current) => withChart(current, difficulty, { notes: next }));
  }, [difficulty, updateProject]);

  const commitNotes = useCallback((next: ChartNote[]) => {
    if (!chartReady) return;
    if (chartLocked) {
      setStatus("譜面編集がロックされています。編集するにはロックを解除してください。");
      return;
    }
    historyRef.current.push(notes);
    if (historyRef.current.length > 100) historyRef.current.shift();
    futureRef.current = [];
    setNotes(next);
  }, [chartLocked, chartReady, notes, setNotes]);

  useEffect(() => {
    historyRef.current = [];
    futureRef.current = [];
    setSelectedIds(new Set());
  }, [currentPath, difficulty]);

  useEffect(() => () => {
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    for (const source of tapSourcesRef.current) {
      try { source.stop(); } catch { /* source may already have ended */ }
    }
    musicAudioSourceRef.current?.disconnect();
    void tapAudioContextRef.current?.close();
  }, []);

  useEffect(() => { window.localStorage.setItem(CLAP_VOLUME_STORAGE_KEY, String(clapVolume)); }, [clapVolume]);
  useEffect(() => {
    try { window.localStorage.setItem(MUSIC_VOLUME_STORAGE_KEY, String(musicVolume)); } catch { /* 保存できなくても今は効く */ }
    const gain = musicGainRef.current;
    if (gain) gain.gain.setTargetAtTime(musicVolume / 100, gain.context.currentTime, 0.015);
  }, [musicVolume]);
  useEffect(() => { window.localStorage.setItem(TAP_SOUND_ENABLED_STORAGE_KEY, String(tapSoundEnabled)); }, [tapSoundEnabled]);
  useEffect(() => { window.localStorage.setItem(AUTO_SCROLL_ENABLED_STORAGE_KEY, String(autoScrollEnabled)); }, [autoScrollEnabled]);
  useEffect(() => { try { window.localStorage.setItem(NOTE_SKIN_STORAGE_KEY, noteSkin); } catch { /* 保存できなくても今の表示には効く */ } }, [noteSkin]);
  useEffect(() => { try { window.localStorage.setItem(NOTE_COLORS_STORAGE_KEY, noteColors.id); } catch { /* 同上 */ } }, [noteColors]);
  useEffect(() => { window.localStorage.setItem(TIMELINE_MEASURES_PER_COLUMN_STORAGE_KEY, String(measuresPerColumn)); }, [measuresPerColumn]);
  useEffect(() => { window.localStorage.setItem(TIMELINE_COLUMN_HEAD_MEASURE_STORAGE_KEY, String(columnHeadMeasure)); }, [columnHeadMeasure]);
  useEffect(() => { if (columnHeadMeasure > measuresPerColumn) setColumnHeadMeasure(measuresPerColumn); }, [columnHeadMeasure, measuresPerColumn]);
  useEffect(() => { setTimingUnlocked(false); }, [currentPath]);

  const prepareTapAudio = useCallback(async () => {
    const context = tapAudioContextRef.current ?? new AudioContext();
    tapAudioContextRef.current = context;
    const audio = audioRef.current;
    if (!audio) throw new Error("楽曲プレビューの音声要素がありません。");
    if (!musicAudioSourceRef.current) {
      const musicSource = context.createMediaElementSource(audio);
      const musicGain = context.createGain();
      musicGain.gain.value = musicVolumeRef.current / 100;
      musicSource.connect(musicGain).connect(context.destination);
      musicAudioSourceRef.current = musicSource;
      musicGainRef.current = musicGain;
    }
    if (!tapSoundBufferRef.current) {
      const response = await fetch("./assets/sfx/acoustic-side-stick-82280-hq.mp3");
      if (!response.ok) throw new Error(`タップ音を読み込めませんでした: HTTP ${response.status}`);
      const buffer = await context.decodeAudioData(await response.arrayBuffer());
      tapSoundBufferRef.current = buffer;
      tapSoundAttackOffsetRef.current = findAttackOffsetSeconds(
        Array.from({ length: buffer.numberOfChannels }, (_, channel) => buffer.getChannelData(channel)),
        buffer.sampleRate,
      );
    }
    if (context.state === "suspended") await context.resume();
  }, []);

  const cancelTapSounds = useCallback(() => {
    for (const source of tapSourcesRef.current) {
      try { source.stop(); } catch { /* source may already have ended */ }
    }
    tapSourcesRef.current.clear();
  }, []);

  const toggleTapSound = useCallback(() => {
    setTapSoundEnabled((enabled) => {
      const next = !enabled;
      setStatus(`タップ音を${next ? "ON" : "OFF"}にしました。`);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!tapSoundEnabled) cancelTapSounds();
  }, [cancelTapSounds, tapSoundEnabled]);

  const playTapSound = useCallback((delaySeconds: number) => {
    const context = tapAudioContextRef.current;
    const buffer = tapSoundBufferRef.current;
    if (!tapSoundEnabled || !context || !buffer || context.state !== "running" || clapVolume <= 0) return;
    const start = context.currentTime + compensateTapProcessingDelay(delaySeconds);
    const source = context.createBufferSource();
    const presence = context.createBiquadFilter();
    const highShelf = context.createBiquadFilter();
    const gain = context.createGain();
    const limiter = context.createDynamicsCompressor();
    const outputGain = 2.4 * clapVolume / 100;
    source.buffer = buffer;
    presence.type = "peaking";
    presence.frequency.setValueAtTime(3800, start);
    presence.Q.setValueAtTime(0.9, start);
    presence.gain.setValueAtTime(4.5, start);
    highShelf.type = "highshelf";
    highShelf.frequency.setValueAtTime(7000, start);
    highShelf.gain.setValueAtTime(7, start);
    gain.gain.setValueAtTime(outputGain, start);
    gain.gain.setValueAtTime(outputGain, start + 0.115);
    gain.gain.linearRampToValueAtTime(0, start + 0.14);
    limiter.threshold.setValueAtTime(-4, start);
    limiter.knee.setValueAtTime(0, start);
    limiter.ratio.setValueAtTime(20, start);
    limiter.attack.setValueAtTime(0.001, start);
    limiter.release.setValueAtTime(0.025, start);
    source.connect(presence);
    presence.connect(highShelf);
    highShelf.connect(gain);
    gain.connect(limiter);
    limiter.connect(context.destination);
    tapSourcesRef.current.add(source);
    source.onended = () => tapSourcesRef.current.delete(source);
    source.start(start, tapSoundAttackOffsetRef.current);
    source.stop(start + 0.14);
  }, [clapVolume, tapSoundEnabled]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !timing || !isPreviewPlaying || isPlaytestOpen) return;
    let animationFrame = 0;
    const animate = () => {
      const seconds = audio.currentTime;
      const cursor = secondsToTick(seconds, timing);
      const horizonSeconds = seconds + TAP_SCHEDULE_LOOKAHEAD_SECONDS;
      const horizonTick = secondsToTick(horizonSeconds, timing);
      const scheduledThrough = scheduledThroughTickRef.current ?? cursor - 1;
      for (const tick of playableNoteTicksBetween(notes, scheduledThrough, horizonTick)) {
        playTapSound(tickToSeconds(tick, timing) - seconds);
      }
      scheduledThroughTickRef.current = horizonTick;
      setPreviewSeconds(seconds);
      setCursorTick(Math.max(0, cursor));
      animationFrame = window.requestAnimationFrame(animate);
    };
    animationFrame = window.requestAnimationFrame(animate);
    return () => {
      window.cancelAnimationFrame(animationFrame);
      cancelTapSounds();
    };
  }, [cancelTapSounds, timing, isPlaytestOpen, isPreviewPlaying, notes, playTapSound]);

  // ---- 開く・読み込む ----

  const unloadAudio = () => {
    const audio = audioRef.current;
    audio?.pause();
    setIsPreviewPlaying(false);
    setPreviewSeconds(0);
    setDuration(0);
    setAudioLoaded(false);
    previewStartSecondsRef.current = undefined;
    previewStartTickRef.current = undefined;
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    audioUrlRef.current = undefined;
    if (audio) { audio.removeAttribute("src"); audio.load(); }
  };

  const loadAudioBytes = (path: string, bytes: ArrayBuffer) => {
    const extension = path.split(".").pop()?.toLowerCase() ?? "";
    const type = { wav: "audio/wav", mp3: "audio/mpeg", ogg: "audio/ogg", m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac" }[extension] ?? "";
    audioUrlRef.current = URL.createObjectURL(new Blob([bytes], { type }));
    if (audioRef.current) {
      audioRef.current.src = audioUrlRef.current;
      audioRef.current.load();
    }
  };

  /** 曲を開く。今の曲の書いていない変更は先に書く。続けて開いたときは、最後に開いたものだけを使う。 */
  const openItem = async (item: LibraryItem) => {
    const request = ++openRequestRef.current;
    const stale = () => openRequestRef.current !== request;
    try {
      await flushProject();
    } catch (reason) {
      if (!stale()) showError(`今の曲を保存できなかったため、切り替えをやめました: ${errorMessage(reason)}`);
      return;
    }
    if (stale()) return;
    unloadAudio();
    setCurrentPath(item.projectPath);
    currentPathRef.current = item.projectPath;
    setProject(null);
    projectRef.current = null;
    setProjectError("");
    setDirty(false);
    dirtyRef.current = false;
    setCursorTick(0);
    setAudioPath(undefined);
    setIsLoadingProject(true);
    try {
      const text = item.hasProject ? await readTextFile(item.projectPath) : null;
      if (stale()) return;
      const loaded = text === null ? newProject(item.title, item.audioPath ? fileNameOf(item.audioPath) : "") : decodeProject(text);
      setProject(loaded);
      projectRef.current = loaded;
      setDifficulty((current) => loaded.difficulties.some((entry) => entry.id === current) ? current : loaded.difficulties[0].id);
      const resolvedAudio = await resolveAudioPath(item, loaded);
      if (stale()) return;
      setAudioPath(resolvedAudio);
      if (resolvedAudio) {
        const bytes = await readBinaryFile(resolvedAudio);
        if (stale()) return;
        loadAudioBytes(resolvedAudio, bytes);
      }
      setError("");
      setStatus(text === null
        ? `「${item.title}」を新しく開きました。編集すると、音源の隣に ${fileNameOf(item.projectPath)} を作って保存します。`
        : `「${item.title}」を開きました。`);
    } catch (reason) {
      if (stale()) return;
      setProject(null);
      projectRef.current = null;
      setProjectError(errorMessage(reason));
    } finally {
      if (!stale()) setIsLoadingProject(false);
    }
  };

  const applyLibrary = async (next: LibrarySource, items: LibraryItem[], firstPath?: string) => {
    setSource(next);
    setLibrary(items);
    setRecent(rememberRecentSource(next));
    const first = items.find((item) => item.projectPath === firstPath) ?? items[0];
    if (first) await openItem(first);
    else {
      unloadAudio();
      setProject(null);
      setCurrentPath("");
      setStatus("このフォルダには音源も譜面ファイルも見つかりませんでした。");
    }
  };

  const openSource = async (next: LibrarySource) => {
    // 続けて開いたときは、最後に開いたものだけを使う（曲の読み込みと同じ番号を使う）
    const request = ++openRequestRef.current;
    const applySource = async (...args: Parameters<typeof applyLibrary>) => {
      if (openRequestRef.current === request) await applyLibrary(...args);
    };
    try {
      setError("");
      await flushProject();
      if (next.kind === "folder") {
        const entries = await listFolder(next.path);
        const items = libraryFromFolder(entries);
        await applySource(next, items, currentPathRef.current);
        const truncated = entries.length >= FOLDER_ENTRY_LIMIT ? `ファイルが多いため、先頭の${FOLDER_ENTRY_LIMIT}件だけを読みました。フォルダを分けて開いてください。` : "";
        if (openRequestRef.current === request) setStatus(`「${fileNameOf(next.path)}」を開きました。${items.length}曲あります。${truncated}`);
      } else if (next.kind === "audio") {
        if (!await pathExists(next.path)) throw new Error(`音源が見つかりません: ${next.path}`);
        await applySource(next, libraryFromAudio(next.path, await pathExists(projectPathForAudio(next.path))));
      } else {
        if (!next.path.toLowerCase().endsWith(".ocep")) throw new Error(`譜面ファイル（.ocep）ではありません: ${fileNameOf(next.path)}`);
        const text = await readTextFile(next.path);
        if (text === null) throw new Error(`譜面ファイルが見つかりません: ${next.path}`);
        const audioName = decodeProject(text).audio;
        const audioExists = audioName ? await pathExists(joinPath(directoryOf(next.path), audioName)) : false;
        await applySource(next, libraryFromProject(next.path, audioName, audioExists));
      }
    } catch (reason) { showError(reason); }
  };

  // ダブルクリックした譜面ファイル（.ocep）を開く。起動したとき（引数）と、起動中（2つ目は起動せず知らせが来る）に来る。
  // ダイアログを開いている間は、閉じてから開く（読み込みや設定の途中で曲が替わらないように）。
  const openSourceRef = useRef(openSource);
  openSourceRef.current = openSource;
  const dialogOpen = isBulkChartProcessing || Boolean(importing) || exportOpen || isSettingsOpen || keyConfigOpen || licensesOpen || isPlaytestOpen;
  const dialogOpenRef = useRef(dialogOpen);
  dialogOpenRef.current = dialogOpen;
  const heldOpenRef = useRef<string | undefined>(undefined);
  const openRequestedPath = useCallback(async (path: string) => {
    if (dialogOpenRef.current) {
      heldOpenRef.current = path;
      setStatus(`開いている画面を閉じると、${fileNameOf(path)} を開きます。`);
      return;
    }
    await openSourceRef.current({ kind: "project", path });
  }, []);
  useEffect(() => {
    if (dialogOpen || !heldOpenRef.current) return;
    const path = heldOpenRef.current;
    heldOpenRef.current = undefined;
    void openRequestedPath(path).catch(showError);
  }, [dialogOpen, openRequestedPath, showError]);
  useEffect(() => {
    if (!isDesktopApp()) return;
    let disposed = false;
    let stop: (() => void) | undefined;
    const drain = async () => {
      const path = (await takeOpenRequests()).at(-1);
      if (path) await openRequestedPath(path);
      return path;
    };
    void (async () => {
      // 知らせを受け取れるようにしてから、溜まっている要求を取りに行く（間に来た要求を取りこぼさないように）
      const unlisten = await onOpenRequested(() => { void drain().catch(showError); });
      if (disposed) { unlisten(); return; }
      stop = unlisten;
      const requested = await drain();
      // 起動したときに渡された譜面がなければ、前回開いていたものを開き直す（1回だけ）
      if (!startupHandled) {
        startupHandled = true;
        const last = loadRecentSources()[0];
        if (!requested && last) await openSourceRef.current(last);
      }
    })().catch(showError);
    return () => { disposed = true; stop?.(); };
  }, [openRequestedPath, showError]);

  const chooseAndOpen = async (kind: LibrarySource["kind"]) => {
    try {
      const path = kind === "folder" ? await pickFolder("曲の入ったフォルダを開く") : kind === "audio" ? await pickAudioFile() : await pickProjectFile();
      if (path) await openSource({ kind, path });
    } catch (reason) { showError(reason); }
  };

  const reloadSource = () => { if (source) void openSource(source); };

  // ---- タイミング ----

  const updateTiming = (patch: Partial<ProjectTiming>, keepSeconds = true) => {
    if (!project) return;
    if (chartLocked) { setStatus("譜面編集がロックされているため、BPM・オフセットを変更できません。"); return; }
    try {
      updateProject((current) => changeTiming(current, patch, keepSeconds));
      historyRef.current = [];
      futureRef.current = [];
    } catch (reason) { showError(reason); }
  };

  const shiftOffset = (beats: number) => {
    if (!timing) return;
    try {
      updateTiming({ offsetUs: shiftOffsetByBeats(timing.offsetUs, timing.bpm, beats) });
      setError("");
      setStatus(`オフセットを${beats > 0 ? "+" : ""}${beats}拍移動しました。`);
    } catch (reason) { showError(reason); }
  };

  // 音に合わせた微調整なので、全難易度の置いたノーツをグリッドと一緒に動かす（±1拍は秒を保つ）。
  const nudgeOffset = (milliseconds: number) => {
    if (!timing) return;
    const toOffsetUs = timing.offsetUs + milliseconds * 1000;
    updateTiming({ offsetUs: toOffsetUs }, false);
    setError("");
    setStatus(`オフセットを${milliseconds > 0 ? "+" : ""}${milliseconds}ms移動しました（${toOffsetUs.toLocaleString("ja-JP")} µs）。置いたノーツもグリッドと一緒に動かしました。`);
  };

  const toggleChartLock = () => {
    if (!project) return;
    const next = !chartLocked;
    updateProject((current) => withChart(current, difficulty, { locked: next }));
    if (next) {
      setTimingUnlocked(false);
      setSelectedIds(new Set());
    }
    setError("");
    setStatus(next ? "この譜面を編集ロックしました。" : "この譜面の編集ロックを解除しました。");
  };

  // ---- 再生 ----

  const playPreview = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio || !audioLoaded || !timing) return;
    try {
      setError("");
      await prepareTapAudio();
      const startSeconds = previewStartSecondsAtCursor(cursorTick, timing, audio.duration || duration);
      previewStartSecondsRef.current = startSeconds;
      previewStartTickRef.current = cursorTick;
      audio.currentTime = startSeconds;
      setPreviewSeconds(startSeconds);
      scheduledThroughTickRef.current = cursorTick - 1;
      await audio.play();
      setIsPreviewPlaying(true);
    } catch (reason) { showError(reason); }
  }, [audioLoaded, cursorTick, duration, prepareTapAudio, showError, timing]);

  const stopPreview = () => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    cancelTapSounds();
    scheduledThroughTickRef.current = undefined;
    previewStartSecondsRef.current = undefined;
    previewStartTickRef.current = undefined;
    if (audio.currentSrc) audio.currentTime = 0;
    setPreviewSeconds(0);
    setCursorTick(0);
    setIsPreviewPlaying(false);
  };

  const placeAt = useCallback((lane: number, tick: number) => {
    if (chartLocked) { setStatus("譜面編集がロックされています。"); return; }
    try {
      setError("");
      commitNotes(placeNote(notes, placement, lane, tick));
      setSelectedIds(new Set());
    } catch (reason) { showError(reason); }
  }, [chartLocked, commitNotes, notes, placement, showError]);

  const deleteNote = useCallback((id: string) => {
    if (chartLocked) { setStatus("譜面編集がロックされています。"); return; }
    const next = deleteNoteById(notes, id);
    if (next === notes) return;
    commitNotes(next);
    setSelectedIds(new Set());
  }, [chartLocked, commitNotes, notes]);

  const toggleAt = useCallback((lane: number, tick: number) => {
    if (chartLocked) { setStatus("譜面編集がロックされています。"); return; }
    try {
      setError("");
      commitNotes(toggleNoteAt(notes, placement, lane, tick));
      setSelectedIds(new Set());
    } catch (reason) { showError(reason); }
  }, [chartLocked, commitNotes, notes, placement, showError]);

  const move = useCallback((laneDelta: number, tickDelta: number) => {
    if (chartLocked) { setStatus("譜面編集がロックされています。"); return; }
    if (!selectedIds.size || (!laneDelta && !tickDelta)) return;
    try { commitNotes(moveSelected(notes, selectedIds, laneDelta, tickDelta, laneCount)); }
    catch (reason) { showError(reason); }
  }, [chartLocked, commitNotes, laneCount, notes, selectedIds, showError]);

  const removeSelection = useCallback(() => {
    if (chartLocked) { setStatus("譜面編集がロックされています。"); return; }
    if (!selectedIds.size) return;
    const expanded = expandLongSelection(notes, selectedIds);
    commitNotes(notes.filter((note) => !expanded.has(note.id)));
    setSelectedIds(new Set());
  }, [chartLocked, commitNotes, notes, selectedIds]);

  const mirrorSelection = useCallback(() => {
    if (chartLocked) { setStatus("譜面編集がロックされています。"); return; }
    if (!selectedIds.size) return;
    try {
      setError("");
      commitNotes(mirrorSelected(notes, selectedIds, laneCount));
      setStatus(`${selectedIds.size}ノーツを左右反転しました。`);
    } catch (reason) { showError(reason); }
  }, [chartLocked, commitNotes, laneCount, notes, selectedIds, showError]);

  const selectAllNotes = useCallback(() => {
    setSelectedIds(new Set(notes.map((note) => note.id)));
    setStatus(`${notes.length}ノーツを全選択しました。`);
  }, [notes]);

  const undo = useCallback(() => {
    if (chartLocked) { setStatus("譜面編集がロックされています。"); return; }
    const previous = historyRef.current.pop();
    if (!previous) return;
    futureRef.current.push(notes);
    setNotes(previous);
    setSelectedIds(new Set());
  }, [chartLocked, notes]);

  const redo = useCallback(() => {
    if (chartLocked) { setStatus("譜面編集がロックされています。"); return; }
    const next = futureRef.current.pop();
    if (!next) return;
    historyRef.current.push(notes);
    setNotes(next);
    setSelectedIds(new Set());
  }, [chartLocked, notes]);

  /** 音源の長さが分かっているとき、曲の終わりより後ろにノーツがあれば理由を返す。 */
  const beyondSongEnd = useCallback((candidate: ChartNote[]): string | undefined => {
    if (!timing || !(duration > 0) || !audioLoaded) return undefined;
    const last = candidate.reduce((max, note) => Math.max(max, note.tick), 0);
    if (tickToSeconds(last, timing) <= duration) return undefined;
    return `曲の終わり（${formatTime(duration)}）より後ろにはみ出します。`;
  }, [audioLoaded, duration, timing]);

  const paste = useCallback(() => {
    if (chartLocked) { setStatus("譜面編集がロックされています。"); return; }
    try {
      const result = pasteClipboard(notes, clipboardRef.current, 0, cursorTick, laneCount);
      const beyond = beyondSongEnd(result.notes.filter((note) => result.selectedIds.has(note.id)));
      if (beyond) throw new Error(`貼り付けられません：${beyond}カーソルを前に戻すか、コピーする範囲を減らしてください。`);
      commitNotes(result.notes);
      setSelectedIds(result.selectedIds);
    } catch (reason) { showError(reason); }
  }, [beyondSongEnd, chartLocked, commitNotes, cursorTick, laneCount, notes, showError]);

  const cycleGrid = useCallback((delta: number) => {
    const values = gridCycleValues(customGrid);
    const index = values.indexOf(grid);
    setGrid(values[(index + delta + values.length) % values.length]);
  }, [customGrid, grid]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isPlaytestOpen || isSettingsOpen || importing || exportOpen || keyConfigOpen || licensesOpen || !chartReady) return;
      // 文字を打っている欄（BPM など）では、キーを入力に使う
      if (isTypingTarget(event.target)) return;
      const action = matchShortcut(keyConfig, "editor", event);
      const lane = editorLaneForEvent(keyConfig, laneCount, event);
      if (lane !== undefined && !action) { event.preventDefault(); toggleAt(lane, cursorTick); return; }
      if (!action) return;
      event.preventDefault();
      const step = gridStepTicks(grid);
      switch (action) {
        case "selectAll": selectAllNotes(); return;
        case "mirror": mirrorSelection(); return;
        case "tapSound": if (!event.repeat) toggleTapSound(); return;
        case "undo": undo(); return;
        case "redo": redo(); return;
        case "copy": clipboardRef.current = copySelection(notes, selectedIds); setStatus(`${clipboardRef.current.length}ノーツをコピーしました。`); return;
        case "cut": clipboardRef.current = copySelection(notes, selectedIds); removeSelection(); return;
        case "paste": paste(); return;
        case "save": void flushProject(); return;
        case "placementToggle": setPlacement((value) => value === "tap" ? "long" : "tap"); return;
        case "deleteSelection": removeSelection(); return;
        case "clearSelection": setSelectedIds(new Set()); return;
        case "gridFiner": cycleGrid(1); return;
        case "gridCoarser": cycleGrid(-1); return;
        case "playPause": {
          const audio = audioRef.current;
          if (!audio) return;
          if (audio.paused) { void playPreview(); return; }
          const stoppedSeconds = audio.currentTime;
          audio.pause();
          cancelTapSounds();
          scheduledThroughTickRef.current = undefined;
          if (event.shiftKey) {
            const startSeconds = previewStartSecondsRef.current ?? 0;
            const startTick = previewStartTickRef.current ?? 0;
            audio.currentTime = startSeconds;
            setPreviewSeconds(startSeconds);
            setCursorTick(startTick);
          } else if (timing) {
            const stoppedTick = secondsToTick(stoppedSeconds, timing);
            const snappedTick = snapTickToGrid(stoppedTick, grid);
            const snappedSeconds = previewStartSecondsAtCursor(snappedTick, timing, audio.duration || duration);
            audio.currentTime = snappedSeconds;
            setCursorTick(snappedTick);
            setPreviewSeconds(snappedSeconds);
          }
          return;
        }
        case "cursorUp":
        case "cursorDown": {
          const direction = action === "cursorUp" ? 1 : -1;
          if (event.shiftKey) {
            shiftAnchorRef.current ??= cursorTick;
            setCursorTick((tick) => adjacentGridTick(tick, grid, direction));
          } else if (selectedIds.size) move(0, step * direction);
          else setCursorTick((tick) => adjacentGridTick(tick, grid, direction));
          return;
        }
        case "laneLeft": if (selectedIds.size) move(-1, 0); return;
        case "laneRight": if (selectedIds.size) move(1, 0); return;
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (isPlaytestOpen || isSettingsOpen || importing || exportOpen || keyConfigOpen || licensesOpen || !chartReady) return;
      if (event.key !== "Shift" || shiftAnchorRef.current === undefined) return;
      const min = Math.min(shiftAnchorRef.current, cursorTick);
      const max = Math.max(shiftAnchorRef.current, cursorTick);
      setSelectedIds(new Set(notes.filter((note) => note.tick >= min && note.tick <= max).map((note) => note.id)));
      shiftAnchorRef.current = undefined;
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => { window.removeEventListener("keydown", onKeyDown); window.removeEventListener("keyup", onKeyUp); };
  }, [cancelTapSounds, chartReady, flushProject, timing, cursorTick, cycleGrid, duration, exportOpen, grid, importing, isPlaytestOpen, isSettingsOpen, keyConfig, keyConfigOpen, laneCount, licensesOpen, mirrorSelection, move, notes, paste, placeAt, playPreview, redo, removeSelection, selectAllNotes, selectedIds, toggleAt, toggleTapSound, undo]);

  // ---- 曲の設定 ----

  /** 今の譜面に変更を当てる。失敗したら理由を出して投げ直す（設定画面が入力を元に戻すため）。 */
  const applyProjectChange = (change: (current: Project) => Project, message: string) => {
    const current = projectRef.current;
    if (!current) return;
    try {
      const next = change(current);
      updateProject(() => next);
      setError("");
      setStatus(message);
    } catch (reason) {
      showError(reason);
      throw reason;
    }
  };

  const removeDifficultyWithConfirm = async (id: string) => {
    const current = projectRef.current;
    if (!current) return;
    const entry = current.difficulties.find((item) => item.id === id);
    const count = chartOf(current, id).notes.length;
    if (count && !await confirmDialog(`難易度「${entry?.label ?? id}」と、その譜面（${count}ノーツ）を消します。元に戻せません。`, "難易度の削除")) return;
    try {
      applyProjectChange((project) => removeDifficulty(project, id), `難易度「${entry?.label ?? id}」を消しました。`);
      if (id === difficulty) setDifficulty(current.difficulties.find((item) => item.id !== id)!.id);
    } catch { /* 理由は表示済み */ }
  };

  // ---- 他の形式の譜面 ----

  const chooseImportFile = async () => {
    try {
      const path = await pickChartToImport(IMPORT_EXTENSIONS);
      if (!path) return;
      const file = parseChartFile(path, await readBinaryFile(path));
      if (!file.charts.some((item) => item.notes.length)) throw new Error("この譜面ファイルには、読み込めるノーツがありません。");
      setError("");
      setImporting({ fileName: fileNameOf(path), file });
    } catch (reason) { showError(reason); }
  };

  const runImport = async (request: ImportRequest) => {
    const current = projectRef.current;
    const startPath = currentPathRef.current;
    if (!current || !importing) return;
    const chartToImport = importing.file.charts[request.chartIndex];
    try {
      let target = current;
      let targetId = request.difficultyId;
      if (targetId === null) {
        const added = addDifficulty(target, request.newDifficultyLabel);
        target = added.project;
        targetId = added.id;
      }
      const existingCount = chartOf(target, targetId).notes.length;
      if (request.replace && existingCount && !await confirmDialog(`「${target.difficulties.find((item) => item.id === targetId)?.label}」の今の${existingCount}ノーツを消して、読み込んだ譜面に置き換えます。`, "置き換えの確認")) return;
      // 確認の間に曲が切り替わったら、別の曲へ書かないようにやめる
      if (currentPathRef.current !== startPath || projectRef.current !== current) { setImporting(null); setStatus("確認の間に曲や譜面が変わったため、読み込みをやめました。"); return; }
      const result = applyImport(target, chartToImport, { difficultyId: targetId, mapping: request.mapping, laneCount: request.laneCount, importTiming: request.importTiming, replace: request.replace });
      updateProject(() => result.project);
      historyRef.current = [];
      futureRef.current = [];
      setDifficulty(targetId);
      setImporting(null);
      setError("");
      setStatus(`「${importing.fileName}」から${result.added}ノーツを読み込みました。${result.skipped.length ? `入れなかったもの：${result.skipped.join("・")}。` : ""}`);
    } catch (reason) { showError(reason); }
  };

  // ---- CSV ----

  const importCsv = async () => {
    if (!timing || !chartReady) return;
    if (chartLocked) { setStatus("譜面編集がロックされています。CSVを読み込むにはロックを解除してください。"); return; }
    const startPath = currentPathRef.current;
    const startProject = projectRef.current;
    try {
      const path = await pickCsvToOpen();
      if (!path) return;
      const text = await readTextFile(path);
      if (text === null) throw new Error(`CSV が見つかりません: ${path}`);
      // ファイルを選んでいる間に曲が切り替わったら、別の曲へ書かないようにやめる
      if (currentPathRef.current !== startPath || projectRef.current !== startProject) { setStatus("ファイルを選んでいる間に曲や譜面が変わったため、CSV の読み込みをやめました。"); return; }
      const imported = importChartCsv(text, timing, laneCount);
      commitNotes(imported);
      setSelectedIds(new Set());
      setStatus(`${imported.length}ノーツを「${fileNameOf(path)}」から読み込みました。`);
    } catch (reason) { showError(reason); }
  };

  /** 一覧の曲の譜面を読む（今開いている曲は画面の内容を使う）。譜面ファイルがなければ新しく作った状態で返す。 */
  const loadProjectFor = async (item: LibraryItem): Promise<Project> => {
    if (item.projectPath === currentPath && project) return project;
    const text = item.hasProject ? await readTextFile(item.projectPath) : null;
    return text === null ? newProject(item.title, item.audioPath ? fileNameOf(item.audioPath) : "") : decodeProject(text);
  };

  /** 書き出す。1つならファイルを、複数ならフォルダを選ぶ。同じ名前のファイルがあれば確認してから上書きする。 */
  const runExport = async (request: ExportRequest) => {
    if (!project) return;
    const { options, scope } = request;
    const extension = exportExtension(options.format);
    const formatLabel = EXPORT_FORMATS.find((item) => item.value === options.format)?.label ?? extension;
    try {
      await flushProject();
      if (scope === "chart") {
        const data = exportDifficulty(project, difficulty, options);
        const path = await pickSaveFile(joinPath(directoryOf(currentPath), chartCsvFileName(project.title, difficultyLabel, extension)), formatLabel, extension);
        if (!path) return;
        if (typeof data === "string") await writeTextFile(path, data); else await writeBinaryFile(path, data);
        setExportOpen(false);
        setStatus(`${formatLabel}を書き出しました: ${path}`);
        return;
      }
      const folder = await pickFolder("書き出し先のフォルダ");
      if (!folder) return;
      setIsBulkChartProcessing(true);
      const items = scope === "song" ? library.filter((item) => item.projectPath === currentPath) : library.filter((item) => item.hasProject || item.projectPath === currentPath);
      const outputs: { fileName: string; data: string | Uint8Array }[] = [];
      const owners = new Map<string, string>();
      const addOutput = (fileName: string, data: string | Uint8Array) => {
        const key = fileNameKey(fileName);
        if (owners.has(key)) throw new Error(`書き出すファイル名が重なります: ${fileName}（曲名か難易度名を変えてください）`);
        owners.set(key, fileName);
        outputs.push({ fileName, data });
      };
      for (const item of items) {
        const target = scope === "song" ? project : await loadProjectFor(item);
        const withNotes = target.difficulties.filter((entry) => chartOf(target, entry.id).notes.length);
        if (!withNotes.length) continue;
        if (options.format === "midi" && request.midiCombine) {
          addOutput(`${safeFileName(target.title)}.${extension}`, exportChartMidi(target, withNotes.map((entry) => entry.id), options.midiBaseNote));
        } else {
          for (const entry of withNotes) addOutput(chartCsvFileName(target.title, entry.label, extension), exportDifficulty(target, entry.id, options));
        }
      }
      if (!outputs.length) throw new Error("書き出せる譜面がありません。");
      const existing: string[] = [];
      for (const output of outputs) if (await pathExists(joinPath(folder, output.fileName))) existing.push(output.fileName);
      if (existing.length && !await confirmDialog(`同じ名前のファイルが${existing.length}件あります。上書きしますか？\n\n${existing.slice(0, 12).map((name) => `・${name}`).join("\n")}${existing.length > 12 ? `\nほか${existing.length - 12}件` : ""}`, "上書きの確認")) {
        setStatus("書き出しをやめました。ファイルは変更していません。");
        return;
      }
      for (const output of outputs) {
        const path = joinPath(folder, output.fileName);
        if (typeof output.data === "string") await writeTextFile(path, output.data); else await writeBinaryFile(path, output.data);
      }
      setExportOpen(false);
      setStatus(`${outputs.length}件の${formatLabel}を書き出しました。${existing.length ? `（${existing.length}件を上書き）` : ""}`);
    } catch (reason) { showError(reason); }
    finally { setIsBulkChartProcessing(false); }
  };

  const bulkImportCharts = async () => {
    if (isBulkChartProcessing || !library.length) return;
    try {
      const folder = await pickFolder("CSV の入ったフォルダ");
      if (!folder) return;
      setIsBulkChartProcessing(true);
      await flushProject();
      const updates: { item: LibraryItem; project: Project; changed: string[] }[] = [];
      const conflicts: string[] = [];
      const locked: string[] = [];
      for (const item of library) {
        let target = await loadProjectFor(item);
        const changed: string[] = [];
        for (const entry of target.difficulties) {
          const fileName = chartCsvFileName(target.title, entry.label);
          const text = await readTextFile(joinPath(folder, fileName));
          if (text === null) continue;
          const imported = importChartCsv(text, target.timing, target.laneCount);
          const existing = chartOf(target, entry.id);
          if (existing.notes.length && exportChartCsv(existing.notes, target.timing, target.laneCount) === exportChartCsv(imported, target.timing, target.laneCount)) continue;
          if (existing.locked) { locked.push(fileName); continue; }
          if (existing.notes.length) conflicts.push(fileName);
          target = withChart(target, entry.id, { notes: imported });
          changed.push(entry.id);
        }
        if (changed.length) updates.push({ item, project: target, changed });
      }
      if (locked.length) throw new Error(`編集ロック中のため読み込めない譜面があります。先にロックを解除してください。\n${locked.slice(0, 12).map((name) => `・${name}`).join("\n")}`);
      if (!updates.length) { setStatus("読み込む CSV がありませんでした（曲名_難易度.csv の名前で探します）。"); return; }
      if (!await confirmOverwrite("今の譜面", conflicts)) {
        setStatus("一括読み込みをやめました。譜面は変更していません。");
        return;
      }
      for (const update of updates) {
        if (update.item.projectPath === currentPathRef.current) {
          setProject(update.project);
          projectRef.current = update.project;
          dirtyRef.current = true;
          setDirty(true);
          historyRef.current = [];
          futureRef.current = [];
        } else {
          await writeTextFile(update.item.projectPath, encodeProject(update.project));
        }
      }
      setLibrary((items) => items.map((item) => updates.some((update) => update.item.projectPath === item.projectPath) ? { ...item, hasProject: true } : item));
      const count = updates.reduce((sum, update) => sum + update.changed.length, 0);
      setStatus(`${count}譜面を読み込みました。${conflicts.length ? ` ${conflicts.length}件を確認後に上書きしました。` : ""}`);
    } catch (reason) { showError(reason); }
    finally { setIsBulkChartProcessing(false); }
  };

  const selectedCount = selectedIds.size;
  /** ツールチップ用：その操作に割り当てたキー（先頭のもの）。 */
  const keyHint = (id: string) => { const first = keyConfig.shortcuts[id]?.[0]; return first ? bindingLabel(first) : "キーなし"; };
  const gridLabel = `1/${grid}`;

  useEffect(() => {
    // メニューの外を押したら閉じる。
    const onPointerDown = (event: globalThis.PointerEvent) => {
      document.querySelectorAll("details.menu[open]").forEach((menu) => {
        if (!menu.contains(event.target as Node)) menu.removeAttribute("open");
      });
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);
  const cursorSeconds = timing ? tickToSeconds(cursorTick, timing) : 0;
  const meterLabel = timing?.meterChanges.length ? (() => { const meter = meterAtMeasure(Math.floor(tickToMeasure(cursorTick, timing) + 1e-9), timing); return `${meter.numerator}/${meter.denominator}`; })() : "";
  const visibleItems = useMemo(() => library.filter((item) => `${item.title} ${item.folder}`.toLocaleLowerCase("ja-JP").includes(songFilter.toLocaleLowerCase("ja-JP"))), [library, songFilter]);

  const seekCursor = (tick: number) => {
    setCursorTick(tick);
    scheduledThroughTickRef.current = tick - 1;
    if (audioRef.current && timing && audioLoaded) {
      audioRef.current.currentTime = Math.max(0, tickToSeconds(tick, timing));
    }
  };

  const seekPreview = (seconds: number) => {
    if (audioRef.current) audioRef.current.currentTime = seconds;
    setPreviewSeconds(seconds);
    if (timing) {
      const tick = Math.max(0, secondsToTick(seconds, timing));
      setCursorTick(tick);
      scheduledThroughTickRef.current = tick - 1;
    }
  };

  const saveState = saving ? "保存中…" : dirty ? "未保存" : currentItem?.hasProject ? "保存済み" : "新規";

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand"><LogoMark /><span>Open Chart Editor</span></div>
        <div className="now-editing">
          {currentItem ? <>
            {currentItem.folder ? <span className="crumb-folder">{currentItem.folder}<span className="crumb-sep">/</span></span> : null}
            <strong title={currentItem.projectPath}>{project?.title ?? currentItem.title}</strong>
            {project && !audioPath ? <span className="badge danger">音源なし</span> : null}
            {chartLocked ? <span className="badge warn">ロック中</span> : null}
            {project ? <span className={`save-state ${dirty || saving ? "pending" : ""}`} title={currentItem.projectPath}>{saveState}</span> : null}
          </> : <span className="muted">{source ? "左の一覧から曲を選んでください" : "音源ファイルかフォルダを開いてください"}</span>}
        </div>
        <div className="top-actions">
          <FileMenu
            recent={recent}
            chartReady={chartReady}
            chartLocked={chartLocked}
            hasLibrary={library.length > 0}
            bulkBusy={isBulkChartProcessing}
            onOpenAudio={() => void chooseAndOpen("audio")}
            onOpenFolder={() => void chooseAndOpen("folder")}
            onOpenProject={() => void chooseAndOpen("project")}
            onOpenRecent={(item) => void openSource(item)}
            onSave={() => { flushProject().then(() => setStatus("保存しました。"), showError); }}
            onImportCsv={() => void importCsv()}
            onExport={() => setExportOpen(true)}
            onImportOther={() => void chooseImportFile()}
            onBulkImport={() => void bulkImportCharts()}
          />
          <ViewMenu
            noteSkin={noteSkin}
            onNoteSkin={(next) => { setNoteSkin(next); setStatus(`ノーツスキンを${noteSkinLabel(next)}にしました。譜面データには影響しません。`); }}
            noteColors={noteColors}
            onNoteColors={(next) => { setNoteColors(next); setStatus(`ノーツの色を「${next.label}」にしました。譜面データには影響しません。`); }}
            measuresPerColumn={measuresPerColumn}
            onMeasuresPerColumn={(raw) => { const value = Math.min(16, Math.max(1, Math.trunc(raw) || 1)); setMeasuresPerColumn(value); setColumnHeadMeasure((current) => Math.min(current, value)); }}
            columnHeadMeasure={columnHeadMeasure}
            onColumnHeadMeasure={(raw) => { const value = Math.min(measuresPerColumn, Math.max(1, Math.trunc(raw) || 1)); setColumnHeadMeasure(value); }}
          />
          <HelpMenu keyConfig={keyConfig} laneCount={laneCount} onOpenKeyConfig={() => setKeyConfigOpen(true)} onOpenLicenses={() => setLicensesOpen(true)} />
          <button className="btn primary" onClick={() => { audioRef.current?.pause(); cancelTapSounds(); setIsPreviewPlaying(false); setIsPlaytestOpen(true); }} disabled={!chartReady || !audioLoaded || !notes.length} title="カーソル位置から試遊します"><PlayIcon size={12} />テストプレイ</button>
        </div>
      </header>
      <section className="workspace">
        <SongList
          source={source}
          items={visibleItems}
          totalCount={library.length}
          activePath={currentPath}
          filter={songFilter}
          onFilter={setSongFilter}
          onReload={reloadSource}
          onSelect={(item) => { if (isBulkChartProcessing) return; if (item.projectPath === currentPath && isPreviewPlaying) stopPreview(); else if (item.projectPath !== currentPath) { stopPreview(); void openItem(item); } }}
        />
        <section className="editor-area">
          {project || projectError || isLoadingProject ? <EditorToolbar
            difficulties={difficulties.map((item) => ({ value: item.id, label: item.label }))}
            difficulty={difficulty}
            onDifficulty={setDifficulty}
            placement={placement}
            onPlacement={setPlacement}
            grid={grid}
            customGrid={customGrid}
            onGrid={setGrid}
            onCustomGrid={(value) => { setCustomGrid(value); try { gridStepTicks(value); setGrid(value); setError(""); } catch (reason) { showError(reason); } }}
            chartLocked={chartLocked}
            lockDisabled={!project}
            onToggleLock={toggleChartLock}
            laneCount={laneCount}
            settingsDisabled={!project}
            onOpenSettings={() => setIsSettingsOpen(true)}
            keyHints={{ placementToggle: keyHint("placementToggle"), gridFiner: keyHint("gridFiner"), gridCoarser: keyHint("gridCoarser") }}
          /> : null}
          <div className="timeline-area">
            {projectError ? <div className="empty-state chart-recovery" role="alert">
              <h2>譜面ファイルを開けませんでした</h2>
              <p className="mono">{currentPath}</p>
              <p className="error">{projectError}</p>
              <p>ファイルは変更していません。テキストエディタで直すか、別の場所へ退避してから開き直してください。</p>
              <div><button onClick={() => { if (currentItem) void openItem(currentItem); }}>開き直す</button></div>
            </div> : project && timing ? <Timeline notes={notes} selectedIds={selectedIds} cursorTick={cursorTick} isPreviewPlaying={isPreviewPlaying} autoScrollEnabled={autoScrollEnabled} noteSkin={noteSkin} noteColors={noteColors} locked={chartLocked} measuresPerColumn={measuresPerColumn} columnHeadMeasure={columnHeadMeasure} grid={grid} durationSeconds={duration} timing={timing} laneCount={laneCount} onCursorChange={seekCursor} onPlace={placeAt} onSelect={setSelectedIds} onMove={move} onDelete={deleteNote} />
              : isLoadingProject ? <div className="empty-state"><h2>読み込んでいます…</h2></div>
              : <StartScreen
                desktop={isDesktopApp()}
                hasSource={Boolean(source)}
                recent={recent}
                onOpenAudio={() => void chooseAndOpen("audio")}
                onOpenFolder={() => void chooseAndOpen("folder")}
                onOpenProject={() => void chooseAndOpen("project")}
                onOpenRecent={(item) => void openSource(item)}
                onForgetRecent={(item) => setRecent(forgetRecentSource(item.path))}
              />}
          </div>
          {timingUnlocked && timing ? <TimingPanel
            songKey={currentPath}
            timing={timing}
            cursorTick={cursorTick}
            disabled={chartLocked}
            onChange={(patch, message) => { updateTiming(patch); setError(""); setStatus(message); }}
            onShiftOffset={shiftOffset}
            onNudgeOffset={nudgeOffset}
            onSeek={seekCursor}
            onError={setError}
            onClose={() => setTimingUnlocked(false)}
          /> : null}
          <audio ref={audioRef} preload="metadata" onLoadedMetadata={(event) => { const nextDuration = event.currentTarget.duration; if (!Number.isFinite(nextDuration) || nextDuration <= 0) { setDuration(0); setAudioLoaded(false); setError("音源の長さを取得できません。"); return; } setDuration(nextDuration); setAudioLoaded(true); }} onTimeUpdate={(event) => { if (event.currentTarget.paused && !isPlaytestOpen) setPreviewSeconds(event.currentTarget.currentTime); }} onPlay={() => { if (!isPlaytestOpen) setIsPreviewPlaying(true); }} onPause={() => setIsPreviewPlaying(false)} onEnded={() => setIsPreviewPlaying(false)} />
          <TransportBar
            playing={isPreviewPlaying}
            canPlay={audioLoaded}
            onPlay={playPreview}
            onStop={stopPreview}
            position={previewSeconds}
            duration={duration}
            onSeek={seekPreview}
            timing={<button className="timing-readout mono" onClick={() => setTimingUnlocked((value) => !value)} disabled={!timing || chartLocked} aria-pressed={timingUnlocked} title="BPM・オフセットを調整">
              <span className="readout-label">BPM</span><strong>{timing ? Number(bpmAtTick(cursorTick, timing).toFixed(3)) : "—"}</strong>
              {timing && meterLabel ? <><span className="readout-label">拍子</span><strong>{meterLabel}</strong></> : null}
              <span className="readout-label">Offset</span><strong>{timing ? timing.offsetUs.toLocaleString("ja-JP") : "—"}</strong><span className="readout-sub">µs</span>
            </button>}
            cursorSeconds={cursorSeconds}
            gridLabel={gridLabel}
            autoScroll={autoScrollEnabled}
            onToggleAutoScroll={() => { setAutoScrollEnabled((value) => { const next = !value; setStatus(`再生中の追従を${next ? "ON" : "OFF"}にしました。`); return next; }); }}
            tapSound={tapSoundEnabled}
            onToggleTapSound={toggleTapSound}
            volume={clapVolume}
            onVolume={setClapVolume}
            musicVolume={musicVolume}
            onMusicVolume={setMusicVolume}
            keyHints={{ playPause: keyHint("playPause"), tapSound: keyHint("tapSound") }}
          />
          <footer className="statusbar"><span className="status-message">{error ? <strong className="error">{error}</strong> : status}</span><span className="status-counts mono">ノーツ {notes.length}<span className="sep">·</span>選択 {selectedCount}</span></footer>
        </section>
      </section>
      {isSettingsOpen && project ? <SongSettingsDialog
        project={project}
        currentDifficulty={difficulty}
        keyConfig={keyConfig}
        onOpenKeyConfig={() => setKeyConfigOpen(true)}
        onRename={(title) => applyProjectChange((current) => {
          const trimmed = title.trim();
          if (!trimmed) throw new Error("曲名を入れてください。");
          return { ...current, title: trimmed };
        }, `曲名を「${title.trim()}」にしました。`)}
        onLaneCount={(count) => { try { applyProjectChange((current) => setLaneCount(current, count), `${count}レーンにしました。`); } catch { /* 理由は表示済み */ } }}
        onAddDifficulty={(label) => {
          let added = "";
          applyProjectChange((current) => { const result = addDifficulty(current, label); added = result.id; return result.project; }, `難易度「${label.trim()}」を足しました。`);
          if (added) setDifficulty(added);
        }}
        onRenameDifficulty={(id, label) => applyProjectChange((current) => renameDifficulty(current, id, label), `難易度の名前を「${label.trim()}」にしました。`)}
        onRemoveDifficulty={(id) => void removeDifficultyWithConfirm(id)}
        onMoveDifficulty={(id, direction) => applyProjectChange((current) => moveDifficulty(current, id, direction), "難易度の順番を変えました。")}
        onClose={() => setIsSettingsOpen(false)}
      /> : null}
      {keyConfigOpen ? <KeyConfigDialog
        config={keyConfig}
        initialLaneCount={laneCount}
        onChange={(next) => { setKeyConfig(next); saveKeyConfig(next); }}
        onClose={() => setKeyConfigOpen(false)}
      /> : null}
      {isBulkChartProcessing ? <div className="busy-overlay" role="alert" aria-busy="true"><div className="busy-box">処理中です。終わるまでお待ちください…</div></div> : null}
      {licensesOpen ? <LicenseDialog onClose={() => setLicensesOpen(false)} /> : null}
      {exportOpen && project ? <ExportDialog
        project={project}
        difficultyId={difficulty}
        libraryCount={library.length}
        onExport={(request) => void runExport(request)}
        onClose={() => setExportOpen(false)}
      /> : null}
      {importing && project ? <ImportDialog
        fileName={importing.fileName}
        file={importing.file}
        project={project}
        currentDifficulty={difficulty}
        onImport={(request) => void runImport(request)}
        onClose={() => setImporting(null)}
      /> : null}
      {isPlaytestOpen && project && timing ? <Playtest
        audioRef={audioRef}
        notes={notes}
        timing={timing}
        laneCount={laneCount}
        keyConfig={keyConfig}
        startSeconds={Math.max(0, cursorSeconds)}
        songTitle={project.title}
        difficulty={difficultyLabel}
        noteSkin={noteSkin}
        noteColors={noteColors}
        onPrepareAudio={prepareTapAudio}
        getOutputLatencySeconds={() => {
          const context = tapAudioContextRef.current;
          return context ? (context.outputLatency || 0) + (context.baseLatency || 0) : 0;
        }}
        onHitSound={playTapSound}
        musicVolume={musicVolume}
        onMusicVolume={setMusicVolume}
        tapVolume={tapSoundEnabled ? clapVolume : 0}
        onTapVolume={(value) => { setClapVolume(value); if (value > 0) setTapSoundEnabled(true); }}
        onExit={() => {
          const audio = audioRef.current;
          if (audio) {
            audio.pause();
            audio.currentTime = Math.max(0, cursorSeconds);
          }
          setPreviewSeconds(Math.max(0, cursorSeconds));
          setIsPlaytestOpen(false);
        }}
      /> : null}
    </main>
  );
}
