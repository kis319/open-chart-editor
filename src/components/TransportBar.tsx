import { ReactNode } from "react";
import { FollowIcon, PlayIcon, SpeakerIcon, StopIcon } from "./Icons";

export function formatTime(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const minutes = Math.floor(safe / 60);
  const rest = safe - minutes * 60;
  return `${minutes}:${rest.toFixed(3).padStart(6, "0")}`;
}

/** 画面下の再生バー：再生・位置・タイミング・カーソル・追従・タップ音。 */
export function TransportBar(props: {
  playing: boolean;
  canPlay: boolean;
  onPlay: () => void;
  onStop: () => void;
  position: number;
  duration: number;
  onSeek: (seconds: number) => void;
  timing: ReactNode;
  cursorSeconds: number;
  gridLabel: string;
  autoScroll: boolean;
  onToggleAutoScroll: () => void;
  tapSound: boolean;
  onToggleTapSound: () => void;
  volume: number;
  onVolume: (value: number) => void;
  musicVolume: number;
  onMusicVolume: (value: number) => void;
  /** ツールチップに出すキーの名前（キー設定から）。 */
  keyHints: { playPause: string; tapSound: string };
}) {
  const max = props.duration || 0;
  const value = Math.min(props.position, max);
  const progress = max > 0 ? value / max * 100 : 0;
  return (
    <div className="transport">
      {props.playing
        ? <button className="play-button playing" onClick={props.onStop} disabled={!props.canPlay} title={`停止（${props.keyHints.playPause}）`} aria-label="停止"><StopIcon size={14} /></button>
        : <button className="play-button" onClick={props.onPlay} disabled={!props.canPlay} title={`カーソル位置から再生（${props.keyHints.playPause}）`} aria-label="再生"><PlayIcon size={14} /></button>}
      <div className="time-readout mono"><strong>{formatTime(value)}</strong><span>/ {formatTime(props.duration)}</span></div>
      <input className="seek" style={{ "--progress": `${progress}%` } as React.CSSProperties} aria-label="再生位置" type="range" min="0" max={max} step="0.001" value={value} disabled={!props.canPlay} onChange={(event) => props.onSeek(Number(event.target.value))} />
      <div className="transport-divider" />
      {props.timing}
      <div className="transport-divider" />
      <div className="cursor-readout mono" title="カーソル位置と今のグリッド"><span className="readout-label">カーソル</span><strong>{props.cursorSeconds.toFixed(3)}s</strong><span className="readout-sub">{props.gridLabel}</span></div>
      <div className="transport-divider" />
      <button className={`icon-toggle ${props.autoScroll ? "on" : ""}`} aria-pressed={props.autoScroll} onClick={props.onToggleAutoScroll} title="再生中にタイムラインを追従させる"><FollowIcon />追従</button>
      <div className={`tap-control music-control ${props.musicVolume > 0 ? "on" : ""}`} title={`曲の音量 ${props.musicVolume}%（タップ音とは別）`}>
        <span className="readout-label">曲</span>
        <input className="volume" style={{ "--progress": `${props.musicVolume}%` } as React.CSSProperties} aria-label="曲の音量" type="range" min="0" max="100" step="1" value={props.musicVolume} onChange={(event) => props.onMusicVolume(Number(event.target.value))} />
        <output className="mono">{props.musicVolume}</output>
      </div>
      <div className={`tap-control ${props.tapSound ? "on" : ""}`}>
        <button className={`icon-toggle ${props.tapSound ? "on" : ""}`} aria-pressed={props.tapSound} onClick={props.onToggleTapSound} title={`タップ音 ON/OFF（${props.keyHints.tapSound}）`}><SpeakerIcon muted={!props.tapSound} />タップ音</button>
        <input className="volume" style={{ "--progress": `${props.volume}%` } as React.CSSProperties} aria-label="タップ音量" type="range" min="0" max="100" step="1" value={props.volume} onChange={(event) => props.onVolume(Number(event.target.value))} disabled={!props.tapSound} title={`タップ音量 ${props.volume}%`} />
        <output className="mono">{props.volume}</output>
      </div>
    </div>
  );
}
