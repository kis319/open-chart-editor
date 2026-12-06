import { RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChartNote, TimingSpec } from "./model";
import { NoteColors, NoteImages, NoteSkin, loadNoteImages } from "./noteSkins";
import { KeyConfig, bindingLabel, codeLabel, matchShortcut, playtestLaneForEvent } from "./keyConfig";
import {
  AUTO_PLAY_SOUND_LOOKAHEAD_SECONDS,
  GREAT_WINDOW_SECONDS,
  PLAYTEST_ADJUST_MS_DEFAULT,
  PLAYTEST_ADJUST_MS_STEP,
  PLAYTEST_LEAD_IN_SECONDS,
  PLAYTEST_SPEED_DEFAULT,
  PLAYTEST_SPEED_MAX,
  PLAYTEST_SPEED_MIN,
  PlaytestJudge,
  PlaytestNote,
  buildPlaytestNotes,
  calculatePlaytestScore,
  clampPlaytestAdjustMs,
  judgePlaytestTiming,
  playtestLeadInChartSeconds,
  playtestAudibleSeconds,
  playtestTimingOffset,
  playtestTravelSeconds,
  shouldDrawPlaytestNote,
  takeDueNotes,
} from "./playtestEngine";

const HEIGHT = 720;
const JUDGE_Y = HEIGHT * 0.7;
const SPEED_STORAGE_KEY = "open-chart-editor:playtest:speed";
const ADJUST_STORAGE_KEY = "open-chart-editor:playtest-adjust-ms";
/**
 * レーン数からステージの寸法を決める（6レーンまでは1レーン100px、7レーン以上は細くする。最小56px）。
 * ノーツ画像はエディタと同じ比率（頭28：帯20）で、レーン幅に合わせて拡大する。
 */
function stageLayout(laneCount: number, keyConfig: KeyConfig) {
  const laneWidth = Math.max(56, Math.min(100, Math.floor(640 / laneCount)));
  const noteImageWidth = laneWidth - 16;
  return { laneCount, laneWidth, width: laneWidth * laneCount, noteImageWidth, longBodyWidth: noteImageWidth * 20 / 28, labels: (keyConfig.playtestLanes[laneCount] ?? []).map((codes) => codes.map(codeLabel).join(" / ") || "—") };
}

type NoteState =
  | { status: "pending" }
  | { status: "holding"; judge: Exclude<PlaytestJudge, "miss">; deltaSeconds: number }
  | { status: "judged"; judge: PlaytestJudge };

interface JudgeFeedback {
  judge: PlaytestJudge;
  timing?: { direction: "FAST" | "LATE"; milliseconds: number };
}

interface Session {
  notes: PlaytestNote[];
  notesByLane: PlaytestNote[][];
  states: Map<string, NoteState>;
  pressedCodes: Set<string>;
  pressedLaneCounts: number[];
  holdingNotes: Map<string, PlaytestNote>;
  visibleNotes: Map<string, PlaytestNote>;
  nextLaneCandidateIndices: number[];
  nextDrawIndex: number;
  nextMissIndex: number;
  lastVisualSeconds: number;
  perfect: number;
  great: number;
  miss: number;
  combo: number;
  maxCombo: number;
  countdownStartedAt: number;
  audioStarted: boolean;
  audioStarting: boolean;
  audioStartFailed: boolean;
  outputLatencySeconds: number;
  /** オートプレイで次に叩くノーツ・次にタップ音を予約するノーツの位置。 */
  nextAutoJudgeIndex: number;
  nextAutoSoundIndex: number;
  lastAutoSoundSeconds: number;
  /** オートプレイで叩いたレーンを光らせておく時刻（曲の秒）。 */
  autoLitUntil: number[];
  /** このプレイで一度でもオートプレイを使ったか（結果に出す）。 */
  autoUsed: boolean;
}

interface Props {
  audioRef: RefObject<HTMLAudioElement | null>;
  notes: ChartNote[];
  timing: TimingSpec;
  laneCount: number;
  keyConfig: KeyConfig;
  startSeconds: number;
  songTitle: string;
  difficulty: string;
  noteSkin: NoteSkin;
  noteColors: NoteColors;
  onPrepareAudio: () => Promise<void>;
  /** 曲とタップ音を通すAudioContextの出力遅延（秒）。onPrepareAudioの後に読む。 */
  getOutputLatencySeconds: () => number;
  /** タップ音を鳴らす。delaySeconds は音源の再生位置から見て何秒後に鳴らすか（0 は今すぐ）。 */
  onHitSound: (delaySeconds: number) => void;
  /** 曲とタップ音の音量（0〜100）。エディタの再生バーと同じ設定。 */
  musicVolume: number;
  onMusicVolume: (value: number) => void;
  tapVolume: number;
  onTapVolume: (value: number) => void;
  onExit: () => void;
}

function initialSpeed(): number {
  const saved = Number(window.localStorage.getItem(SPEED_STORAGE_KEY));
  return Number.isInteger(saved) && saved >= PLAYTEST_SPEED_MIN && saved <= PLAYTEST_SPEED_MAX ? saved : PLAYTEST_SPEED_DEFAULT;
}

function initialAdjustMs(): number {
  try {
    const raw = window.localStorage.getItem(ADJUST_STORAGE_KEY);
    return raw === null ? PLAYTEST_ADJUST_MS_DEFAULT : clampPlaytestAdjustMs(Number(raw));
  } catch {
    return PLAYTEST_ADJUST_MS_DEFAULT;
  }
}

function judgeClass(judge: PlaytestJudge): string {
  return `playtest-judge ${judge}`;
}

export function Playtest(props: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sessionRef = useRef<Session | undefined>(undefined);
  const animationFrameRef = useRef(0);
  const noteImagesRef = useRef<NoteImages | undefined>(undefined);
  const noteSkinRef = useRef(props.noteSkin);
  noteSkinRef.current = props.noteSkin;
  const noteColorsRef = useRef(props.noteColors);
  noteColorsRef.current = props.noteColors;
  const feedbackTimerRef = useRef(0);
  const countdownTimerRef = useRef(0);
  const [phase, setPhase] = useState<"ready" | "countdown" | "playing" | "finished">("ready");
  const [countdown, setCountdown] = useState("");
  const [speed, setSpeed] = useState(initialSpeed);
  const speedRef = useRef(speed);
  const [adjustMs, setAdjustMs] = useState(initialAdjustMs);
  const adjustMsRef = useRef(adjustMs);
  const [feedback, setFeedback] = useState<JudgeFeedback>();
  const [error, setError] = useState("");
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [counts, setCounts] = useState({ perfect: 0, great: 0, miss: 0 });
  const [autoPlay, setAutoPlay] = useState(false);
  const autoPlayRef = useRef(autoPlay);
  autoPlayRef.current = autoPlay;
  const [resultAuto, setResultAuto] = useState(false);
  const keyText = (id: string) => (props.keyConfig.shortcuts[id] ?? []).map(bindingLabel).join(" / ") || "—";
  const layout = useMemo(() => stageLayout(props.laneCount, props.keyConfig), [props.keyConfig, props.laneCount]);
  const playNotes = useMemo(
    () => buildPlaytestNotes(props.notes, props.timing).filter((note) => note.startSeconds >= props.startSeconds - GREAT_WINDOW_SECONDS),
    [props.notes, props.startSeconds, props.timing],
  );

  const audibleSeconds = (audio: HTMLAudioElement, session: Session) =>
    playtestAudibleSeconds(audio.currentTime, session.outputLatencySeconds, adjustMsRef.current);

  const showFeedback = useCallback((judge: PlaytestJudge, deltaSeconds?: number) => {
    window.clearTimeout(feedbackTimerRef.current);
    setFeedback({
      judge,
      timing: judge === "great" && deltaSeconds !== undefined ? playtestTimingOffset(deltaSeconds) : undefined,
    });
    feedbackTimerRef.current = window.setTimeout(() => setFeedback(undefined), 550);
  }, []);

  const syncResult = useCallback((session: Session, note: PlaytestNote, judge: PlaytestJudge, deltaSeconds?: number, silent = false) => {
    session[judge] += 1;
    if (judge === "miss") session.combo = 0;
    else {
      session.combo += 1;
      session.maxCombo = Math.max(session.maxCombo, session.combo);
      if (note.kind === "tap" && !silent) props.onHitSound(0);
    }
    setCounts({ perfect: session.perfect, great: session.great, miss: session.miss });
    setCombo(session.combo);
    setMaxCombo(session.maxCombo);
    setScore(calculatePlaytestScore(session.notes.length, session.perfect, session.great));
    showFeedback(judge, deltaSeconds);
  }, [props, showFeedback]);

  const finishNote = useCallback((session: Session, note: PlaytestNote, judge: PlaytestJudge, deltaSeconds?: number, silent = false) => {
    const state = session.states.get(note.id);
    if (!state || state.status === "judged") return;
    session.states.set(note.id, { status: "judged", judge });
    session.holdingNotes.delete(note.id);
    syncResult(session, note, judge, deltaSeconds, silent);
  }, [syncResult]);

  const draw = useCallback((seconds: number, session: Session) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, layout.width, HEIGHT);
    context.fillStyle = "#0e0e10";
    context.fillRect(0, 0, layout.width, HEIGHT);
    for (let lane = 0; lane < layout.laneCount; lane += 1) {
      const pressed = session.pressedLaneCounts[lane] > 0 || seconds < session.autoLitUntil[lane];
      context.fillStyle = pressed ? "rgba(255, 143, 63, .12)" : lane % 2 ? "#18181b" : "#141416";
      context.fillRect(lane * layout.laneWidth, 0, layout.laneWidth, HEIGHT);
      context.strokeStyle = "#303036";
      context.strokeRect(lane * layout.laneWidth, 0, layout.laneWidth, HEIGHT);
    }

    const travelSeconds = playtestTravelSeconds(speedRef.current);
    const futureBoundary = seconds + travelSeconds * (1 + 70 / JUDGE_Y);
    while (session.nextDrawIndex < session.notes.length && session.notes[session.nextDrawIndex].startSeconds <= futureBoundary) {
      const note = session.notes[session.nextDrawIndex];
      session.visibleNotes.set(note.id, note);
      session.nextDrawIndex += 1;
    }
    const yAt = (noteSeconds: number) => JUDGE_Y - (noteSeconds - seconds) / travelSeconds * JUDGE_Y;
    for (const [noteId, note] of session.visibleNotes) {
      const state = session.states.get(note.id);
      if (!shouldDrawPlaytestNote(note, state?.status === "judged", seconds)) {
        session.visibleNotes.delete(noteId);
        continue;
      }
      const startY = yAt(note.startSeconds);
      const endY = note.endSeconds === undefined ? startY : yAt(note.endSeconds);
      const anchorLongAtJudgeLine = note.kind === "long" && (
        state?.status === "holding"
        || (state?.status === "judged" && state.judge !== "miss")
      );
      const visibleStartY = anchorLongAtJudgeLine ? Math.min(startY, JUDGE_Y) : startY;
      if (Math.min(visibleStartY, endY) > HEIGHT + 70 || Math.max(visibleStartY, endY) < -70) continue;
      const x = note.lane * layout.laneWidth + 8;
      const centerX = note.lane * layout.laneWidth + layout.laneWidth / 2;
      const images = noteSkinRef.current === "simple" ? undefined : noteImagesRef.current;
      if (note.kind === "long") {
        const top = Math.min(visibleStartY, endY);
        const height = Math.max(6, Math.abs(endY - visibleStartY));
        if (images) {
          const tileHeight = layout.longBodyWidth * images.longBody.height / images.longBody.width;
          context.save();
          context.beginPath();
          context.rect(centerX - layout.longBodyWidth / 2, top, layout.longBodyWidth, height);
          context.clip();
          // 帯の模様が画面に対して止まって見えないよう、終点から下へ並べる。
          for (let y = endY; y < top + height; y += tileHeight) {
            context.drawImage(images.longBody, centerX - layout.longBodyWidth / 2, y, layout.longBodyWidth, tileHeight);
          }
          context.restore();
        } else {
          context.fillStyle = `${noteColorsRef.current.long}80`;
          context.fillRect(x + 10, top, layout.laneWidth - 36, height);
        }
      }
      const headImage = note.kind === "tap" ? images?.tap : images?.longHead;
      const heads = note.kind === "long" ? [visibleStartY, endY] : [visibleStartY];
      for (const headY of heads) {
        if (headImage) {
          const imageHeight = layout.noteImageWidth * headImage.height / headImage.width;
          context.drawImage(headImage, centerX - layout.noteImageWidth / 2, headY - imageHeight / 2, layout.noteImageWidth, imageHeight);
        } else {
          context.fillStyle = note.kind === "tap" ? noteColorsRef.current.tap : noteColorsRef.current.long;
          context.strokeStyle = "#ffffff";
          context.lineWidth = 2;
          context.beginPath();
          context.roundRect(x, headY - 7, layout.laneWidth - 16, 14, 5);
          context.fill();
          context.stroke();
        }
      }
    }
    context.strokeStyle = "#ff8f3f";
    context.lineWidth = 4;
    context.beginPath();
    context.moveTo(0, JUDGE_Y);
    context.lineTo(layout.width, JUDGE_Y);
    context.stroke();
    context.fillStyle = "#b0b0b8";
    context.font = "700 18px system-ui";
    context.textAlign = "center";
    for (let lane = 0; lane < layout.labels.length; lane += 1) {
      context.fillText(layout.labels[lane], lane * layout.laneWidth + layout.laneWidth / 2, HEIGHT - 24);
    }
  }, [layout]);

  const finishSession = useCallback(() => {
    const audio = props.audioRef.current;
    if (audio) audio.pause();
    setResultAuto(sessionRef.current?.autoUsed ?? false);
    setCountdown("");
    setPhase("finished");
  }, [props.audioRef]);

  const animate = useCallback(() => {
    const audio = props.audioRef.current;
    const session = sessionRef.current;
    if (!audio || !session) return;
    if (session.audioStartFailed) return;
    if (!session.audioStarted) {
      const elapsedSeconds = (performance.now() - session.countdownStartedAt) / 1000;
      draw(playtestAudibleSeconds(playtestLeadInChartSeconds(props.startSeconds, elapsedSeconds), session.outputLatencySeconds, adjustMsRef.current), session);
      if (elapsedSeconds < PLAYTEST_LEAD_IN_SECONDS) {
        setCountdown(String(Math.max(1, Math.ceil(PLAYTEST_LEAD_IN_SECONDS - elapsedSeconds))));
      } else if (!session.audioStarting) {
        session.audioStarting = true;
        audio.currentTime = Math.max(0, props.startSeconds);
        void audio.play().then(() => {
          if (sessionRef.current !== session) {
            audio.pause();
            return;
          }
          session.audioStarted = true;
          setPhase("playing");
          setCountdown("GO");
          window.clearTimeout(countdownTimerRef.current);
          countdownTimerRef.current = window.setTimeout(() => setCountdown(""), 350);
        }).catch((reason: unknown) => {
          if (sessionRef.current !== session) return;
          session.audioStartFailed = true;
          setCountdown("");
          setPhase("ready");
          setError(reason instanceof Error ? reason.message : String(reason));
        });
      }
      animationFrameRef.current = window.requestAnimationFrame(animate);
      return;
    }
    const seconds = audibleSeconds(audio, session);
    while (
      session.nextMissIndex < session.notes.length
      && seconds > session.notes[session.nextMissIndex].startSeconds + GREAT_WINDOW_SECONDS
    ) {
      const note = session.notes[session.nextMissIndex];
      const state = session.states.get(note.id);
      if (state?.status === "pending") finishNote(session, note, "miss");
      session.nextMissIndex += 1;
    }
    // オートプレイ：タップ音は、プレビューと同じく音源の再生位置から先読みして予約する
    // （叩いた瞬間に鳴らすと、出力の遅れの分だけ曲より遅れて聞こえる）。
    const sounds = takeDueNotes(session.notes, session.nextAutoSoundIndex, audio.currentTime + AUTO_PLAY_SOUND_LOOKAHEAD_SECONDS);
    session.nextAutoSoundIndex = sounds.next;
    if (autoPlayRef.current) {
      for (const note of sounds.due) {
        if (session.states.get(note.id)?.status !== "pending" || note.startSeconds <= session.lastAutoSoundSeconds) continue;
        const delaySeconds = note.startSeconds - audio.currentTime;
        if (delaySeconds < -0.03) continue;
        session.lastAutoSoundSeconds = note.startSeconds;
        props.onHitSound(Math.max(0, delaySeconds));
      }
    }
    // オートプレイ：判定ラインに来たノーツを PERFECT にする（見落としの MISS を付けた後なので、取り逃したものは叩かない）
    const hits = takeDueNotes(session.notes, session.nextAutoJudgeIndex, seconds);
    session.nextAutoJudgeIndex = hits.next;
    if (autoPlayRef.current) {
      for (const note of hits.due) {
        if (session.states.get(note.id)?.status !== "pending") continue;
        session.autoUsed = true;
        session.autoLitUntil[note.lane] = Math.max(session.autoLitUntil[note.lane], note.endSeconds ?? note.startSeconds + 0.08);
        if (note.kind === "tap") finishNote(session, note, "perfect", 0, true);
        else {
          session.states.set(note.id, { status: "holding", judge: "perfect", deltaSeconds: 0 });
          session.holdingNotes.set(note.id, note);
        }
      }
    }
    for (const note of session.holdingNotes.values()) {
      const state = session.states.get(note.id);
      if (state?.status === "holding" && note.successSeconds !== undefined && seconds >= note.successSeconds) {
        finishNote(session, note, state.judge, state.deltaSeconds);
      }
    }
    draw(seconds, session);
    if (audio.ended || seconds >= session.lastVisualSeconds) {
      for (const note of session.notes) {
        if (session.states.get(note.id)?.status !== "judged") finishNote(session, note, "miss");
      }
      finishSession();
      return;
    }
    animationFrameRef.current = window.requestAnimationFrame(animate);
  }, [draw, finishNote, finishSession, props]);

  const start = useCallback(async () => {
    const audio = props.audioRef.current;
    if (!audio || !playNotes.length) return;
    try {
      setError("");
      await props.onPrepareAudio();
      window.cancelAnimationFrame(animationFrameRef.current);
      const notesByLane = Array.from({ length: layout.laneCount }, () => [] as PlaytestNote[]);
      let lastVisualSeconds = 0;
      for (const note of playNotes) {
        notesByLane[note.lane].push(note);
        lastVisualSeconds = Math.max(lastVisualSeconds, note.endSeconds ?? note.startSeconds);
      }
      const session: Session = {
        notes: playNotes,
        notesByLane,
        states: new Map(playNotes.map((note) => [note.id, { status: "pending" } as NoteState])),
        pressedCodes: new Set(),
        pressedLaneCounts: Array(layout.laneCount).fill(0),
        holdingNotes: new Map(),
        visibleNotes: new Map(),
        nextLaneCandidateIndices: Array(layout.laneCount).fill(0),
        nextDrawIndex: 0,
        nextMissIndex: 0,
        lastVisualSeconds: lastVisualSeconds + 0.4,
        perfect: 0,
        great: 0,
        miss: 0,
        combo: 0,
        maxCombo: 0,
        countdownStartedAt: performance.now(),
        audioStarted: false,
        audioStarting: false,
        audioStartFailed: false,
        outputLatencySeconds: props.getOutputLatencySeconds(),
        nextAutoJudgeIndex: 0,
        nextAutoSoundIndex: 0,
        lastAutoSoundSeconds: -Infinity,
        autoLitUntil: Array(layout.laneCount).fill(-Infinity),
        autoUsed: false,
      };
      sessionRef.current = session;
      setCounts({ perfect: 0, great: 0, miss: 0 });
      setScore(0);
      setCombo(0);
      setMaxCombo(0);
      setFeedback(undefined);
      audio.currentTime = Math.max(0, props.startSeconds);
      setCountdown(String(PLAYTEST_LEAD_IN_SECONDS));
      setPhase("countdown");
      animationFrameRef.current = window.requestAnimationFrame(animate);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }, [animate, layout, playNotes, props]);

  useEffect(() => {
    let cancelled = false;
    noteImagesRef.current = undefined;
    void loadNoteImages(props.noteSkin, props.noteColors).then((images) => { if (!cancelled) noteImagesRef.current = images; });
    return () => { cancelled = true; };
  }, [props.noteColors, props.noteSkin]);

  useEffect(() => {
    speedRef.current = speed;
    window.localStorage.setItem(SPEED_STORAGE_KEY, String(speed));
  }, [speed]);

  useEffect(() => {
    adjustMsRef.current = adjustMs;
    try {
      window.localStorage.setItem(ADJUST_STORAGE_KEY, String(adjustMs));
    } catch {
      // 保存できなくても今回のテストプレイには効く。
    }
  }, [adjustMs]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const action = matchShortcut(props.keyConfig, "playtest", event);
      const lane = playtestLaneForEvent(props.keyConfig, layout.laneCount, event.code);
      // プレイ中はレーンのキーを優先する（スタートと同じキーでもよい）
      if (action && !(phase === "playing" && lane !== undefined)) {
        if (action === "playtestSpeedUp" || action === "playtestSpeedDown") {
          event.preventDefault();
          if (event.repeat) return;
          setSpeed((value) => Math.min(PLAYTEST_SPEED_MAX, Math.max(PLAYTEST_SPEED_MIN, value + (action === "playtestSpeedUp" ? 1 : -1))));
          return;
        }
        if (action === "playtestAdjustPlus" || action === "playtestAdjustMinus") {
          event.preventDefault();
          setAdjustMs((value) => clampPlaytestAdjustMs(value + (action === "playtestAdjustPlus" ? PLAYTEST_ADJUST_MS_STEP : -PLAYTEST_ADJUST_MS_STEP)));
          return;
        }
        if (action === "playtestAuto") {
          event.preventDefault();
          if (!event.repeat) setAutoPlay((value) => !value);
          return;
        }
        if (action === "playtestExit") {
          event.preventDefault();
          props.onExit();
          return;
        }
        if (action === "playtestStart" && (phase === "ready" || phase === "finished")) {
          event.preventDefault();
          if (!event.repeat) void start();
          return;
        }
      }
      if (phase !== "playing" || event.repeat) return;
      if (lane === undefined) return;
      event.preventDefault();
      const session = sessionRef.current;
      const audio = props.audioRef.current;
      if (!session || !audio) return;
      if (!session.pressedCodes.has(event.code)) {
        session.pressedCodes.add(event.code);
        session.pressedLaneCounts[lane] += 1;
      }
      const nowSeconds = audibleSeconds(audio, session);
      const laneNotes = session.notesByLane[lane];
      let candidateIndex = session.nextLaneCandidateIndices[lane];
      while (candidateIndex < laneNotes.length) {
        const note = laneNotes[candidateIndex];
        const state = session.states.get(note.id);
        if (state?.status !== "judged" && note.startSeconds >= nowSeconds - GREAT_WINDOW_SECONDS) break;
        candidateIndex += 1;
      }
      session.nextLaneCandidateIndices[lane] = candidateIndex;
      let candidate: { note: PlaytestNote; delta: number } | undefined;
      for (let index = candidateIndex; index < laneNotes.length; index += 1) {
        const note = laneNotes[index];
        if (note.startSeconds > nowSeconds + GREAT_WINDOW_SECONDS) break;
        if (session.states.get(note.id)?.status !== "pending") continue;
        const delta = nowSeconds - note.startSeconds;
        if (!candidate || Math.abs(delta) < Math.abs(candidate.delta)) candidate = { note, delta };
      }
      if (!candidate) return;
      const judge = judgePlaytestTiming(candidate.delta);
      if (!judge) return;
      if (candidate.note.kind === "tap") finishNote(session, candidate.note, judge, candidate.delta);
      else {
        props.onHitSound(0);
        session.states.set(candidate.note.id, { status: "holding", judge, deltaSeconds: candidate.delta });
        session.holdingNotes.set(candidate.note.id, candidate.note);
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      const lane = playtestLaneForEvent(props.keyConfig, layout.laneCount, event.code);
      if (lane === undefined) return;
      const session = sessionRef.current;
      const audio = props.audioRef.current;
      if (!session || !audio) return;
      if (!session.pressedCodes.delete(event.code)) return;
      session.pressedLaneCounts[lane] = Math.max(0, session.pressedLaneCounts[lane] - 1);
      if (session.pressedLaneCounts[lane] > 0) return;
      const nowSeconds = audibleSeconds(audio, session);
      for (const note of session.holdingNotes.values()) {
        if (note.lane !== lane) continue;
        const state = session.states.get(note.id);
        if (state?.status !== "holding") continue;
        if (note.successSeconds !== undefined && nowSeconds < note.successSeconds) finishNote(session, note, "miss");
        else finishNote(session, note, state.judge, state.deltaSeconds);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [finishNote, layout, phase, props, start]);

  useEffect(() => () => {
    window.cancelAnimationFrame(animationFrameRef.current);
    window.clearTimeout(feedbackTimerRef.current);
    window.clearTimeout(countdownTimerRef.current);
    sessionRef.current = undefined;
    props.audioRef.current?.pause();
  }, [props.audioRef]);

  return (
    <section className="playtest-overlay" aria-label="テストプレイ">
      <header className="playtest-header">
        <div><span>TEST PLAY</span><strong>{props.songTitle}</strong><small>{props.difficulty}</small></div>
        <div className="playtest-score"><span>SCORE</span><strong>{String(score).padStart(7, "0")}</strong></div>
        <div className="playtest-speed"><span>SPEED</span><strong>{speed}</strong><small>{keyText("playtestSpeedUp")} / {keyText("playtestSpeedDown")}</small></div>
        <div className="playtest-speed" title="ノーツが音より早く来るなら＋、遅く来るなら−"><span>音ズレ補正</span><strong>{adjustMs > 0 ? "+" : ""}{adjustMs}ms</strong><small>{keyText("playtestAdjustMinus")} / {keyText("playtestAdjustPlus")}</small></div>
        <div className="playtest-actions">
          <label className="playtest-volume" title="曲の音量（タップ音とは別）"><span>曲</span><input type="range" min="0" max="100" step="1" value={props.musicVolume} style={{ "--progress": `${props.musicVolume}%` } as React.CSSProperties} onChange={(event) => props.onMusicVolume(Number(event.target.value))} onKeyDown={(event) => event.preventDefault()} /><output className="mono">{props.musicVolume}</output></label>
          <label className="playtest-volume" title="タップ音の音量"><span>タップ音</span><input type="range" min="0" max="100" step="1" value={props.tapVolume} style={{ "--progress": `${props.tapVolume}%` } as React.CSSProperties} onChange={(event) => props.onTapVolume(Number(event.target.value))} onKeyDown={(event) => event.preventDefault()} /><output className="mono">{props.tapVolume}</output></label>
          <button className={autoPlay ? "playtest-auto active" : "playtest-auto"} aria-pressed={autoPlay} onClick={(event) => { setAutoPlay((value) => !value); event.currentTarget.blur(); }} title="ノーツを自動で叩きます（スコアは参考）">オート {autoPlay ? "ON" : "OFF"} <kbd>{keyText("playtestAuto")}</kbd></button>
          <button onClick={props.onExit}>編集へ戻る <kbd>{keyText("playtestExit")}</kbd></button>
        </div>
      </header>
      <div className="playtest-stage">
        <canvas ref={canvasRef} width={layout.width} height={HEIGHT} style={{ aspectRatio: `${layout.width} / ${HEIGHT}` }} />
        {countdown ? <strong className="playtest-countdown">{countdown}</strong> : null}
        {feedback ? <div className={judgeClass(feedback.judge)}><strong>{feedback.judge.toUpperCase()}</strong>{feedback.timing ? <small>{feedback.timing.direction} {feedback.timing.milliseconds}ms</small> : null}</div> : null}
        {combo > 1 ? <div className="playtest-combo"><strong>{combo}</strong><span>COMBO</span></div> : null}
        {phase === "ready" || phase === "finished" ? (
          <div className="playtest-modal">
            <h2>{phase === "finished" ? "RESULT" : "READY"}</h2>
            {phase === "finished" && resultAuto ? <small className="playtest-auto-note">オートプレイを使ったプレイです</small> : null}
            {phase === "finished" ? <>
              <strong className="result-score">{String(score).padStart(7, "0")}</strong>
              <dl><div><dt>PERFECT</dt><dd>{counts.perfect}</dd></div><div><dt>GREAT</dt><dd>{counts.great}</dd></div><div><dt>MISS</dt><dd>{counts.miss}</dd></div><div><dt>MAX COMBO</dt><dd>{maxCombo}</dd></div></dl>
            </> : <p>{layout.labels.join("　")}<br />{keyText("playtestSpeedUp")} / {keyText("playtestSpeedDown")} で速度変更<br />{keyText("playtestAdjustMinus")} / {keyText("playtestAdjustPlus")} で音ズレ補正（ノーツが音より早いなら＋）<br />{keyText("playtestAuto")} でオートプレイ（自動で叩く）</p>}
            <button className="primary" onClick={() => void start()} disabled={!playNotes.length}>{phase === "finished" ? "リトライ" : "スタート"} <kbd>{keyText("playtestStart")}</kbd></button>
            {!playNotes.length ? <small>カーソル位置以降にノーツがありません。</small> : null}
            {error ? <small>{error}</small> : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
