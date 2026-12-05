import { MeterChange, TempoChange, TimingSpec } from "../model";
import { METER_DENOMINATORS, bpmAtTick, measureToTick, meterAtMeasure, normalizeMeterChanges, normalizeTempoChanges, tickToMeasure } from "../timing";
import { TimingInput } from "../TimingInput";

/** tick を「5小節 3拍」のように表す（拍の途中なら「+1/2」を付ける）。 */
export function formatMusicalPosition(tick: number, timing: Pick<TimingSpec, "meterChanges">): string {
  const measure = Math.floor(tickToMeasure(tick, timing) + 1e-9);
  const segment = meterAtMeasure(measure, timing);
  const inMeasure = tick - measureToTick(measure, timing);
  const beat = Math.floor(inMeasure / segment.beatTicks + 1e-9);
  const rest = inMeasure - beat * segment.beatTicks;
  const fraction = rest > 0 ? ` +${rest}/${segment.beatTicks}` : "";
  return `${measure + 1}小節 ${beat + 1}拍${fraction}`;
}

/** 再生バーの BPM・Offset を押すと開く調整欄。最初の BPM・Offset と、途中の BPM・拍子の変化を編集する。 */
export function TimingPanel(props: {
  songKey: string;
  timing: TimingSpec;
  cursorTick: number;
  disabled: boolean;
  onChange: (patch: Partial<TimingSpec>, message: string) => void;
  onShiftOffset: (beats: number) => void;
  onNudgeOffset: (milliseconds: number) => void;
  onSeek: (tick: number) => void;
  onError: (message: string) => void;
  onClose: () => void;
}) {
  const { timing, cursorTick, disabled } = props;
  const tempoChanges = normalizeTempoChanges(timing.tempoChanges);
  const meterChanges = normalizeMeterChanges(timing.meterChanges);
  const cursorMeasure = Math.floor(tickToMeasure(cursorTick, timing) + 1e-9);
  const setTempoChanges = (next: TempoChange[], message: string) => props.onChange({ tempoChanges: normalizeTempoChanges(next) }, message);
  const setMeterChanges = (next: MeterChange[], message: string) => props.onChange({ meterChanges: normalizeMeterChanges(next) }, message);
  const cursorHasTempo = cursorTick === 0 || tempoChanges.some((change) => change.tick === cursorTick);
  const cursorHasMeter = meterChanges.some((change) => change.measure === cursorMeasure);
  const firstMeter = meterAtMeasure(0, timing);

  return (
    <div className="timing-panel" role="group" aria-label="BPMと拍子の調整">
      <div className="timing-panel-head">
        <span className="timing-panel-title">タイミング調整</span>
        <span className="timing-panel-note">BPM を変えても、置いたノーツは曲の同じ時刻に残ります。</span>
        <div className="toolbar-spacer" />
        <button className="btn primary small" onClick={props.onClose}>完了</button>
      </div>
      <div className="timing-panel-body">
        <section className="timing-section">
          <h4>曲の始まり</h4>
          <div className="timing-row">
            <label className="field-row">BPM<TimingInput key={`${props.songKey}:bpm`} field="bpm" value={timing.bpm} onCommit={(value) => props.onChange({ bpm: value }, `最初のBPMを${value}にしました。`)} onError={props.onError} disabled={disabled} /></label>
            <label className="field-row">拍子
              <TimingInput key={`${props.songKey}:meter0:${firstMeter.numerator}`} field="count" label="拍子の分子" min={1} max={64} value={firstMeter.numerator} onCommit={(value) => setMeterChanges([...meterChanges.filter((change) => change.measure !== 0), { measure: 0, numerator: value, denominator: firstMeter.denominator }], `最初の拍子を${value}/${firstMeter.denominator}にしました。`)} onError={props.onError} disabled={disabled} />
              <span className="unit">/</span>
              <select aria-label="拍子の分母" value={firstMeter.denominator} disabled={disabled} onChange={(event) => setMeterChanges([...meterChanges.filter((change) => change.measure !== 0), { measure: 0, numerator: firstMeter.numerator, denominator: Number(event.target.value) }], `最初の拍子を${firstMeter.numerator}/${event.target.value}にしました。`)}>
                {METER_DENOMINATORS.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
          </div>
          <div className="timing-row">
            <label className="field-row">Offset<TimingInput key={`${props.songKey}:offset`} field="offsetUs" value={timing.offsetUs} onCommit={(value) => props.onChange({ offsetUs: value }, `Offsetを${value.toLocaleString("ja-JP")}µsにしました。`)} onError={props.onError} disabled={disabled} /><span className="unit">µs</span></label>
          </div>
          <div className="seg" aria-label="オフセットの移動">
            <button onClick={() => props.onShiftOffset(-1)} disabled={disabled} title="グリッドを1拍前へ（ノーツの秒は保つ）">−1拍</button>
            <button onClick={() => props.onNudgeOffset(-10)} disabled={disabled} title="グリッドとノーツを10ms前へ">−10ms</button>
            <button onClick={() => props.onNudgeOffset(10)} disabled={disabled} title="グリッドとノーツを10ms後ろへ">＋10ms</button>
            <button onClick={() => props.onShiftOffset(1)} disabled={disabled} title="グリッドを1拍後ろへ（ノーツの秒は保つ）">＋1拍</button>
          </div>
        </section>

        <section className="timing-section">
          <h4>BPM の変化<small>{tempoChanges.length}</small></h4>
          <ul className="change-list">
            {tempoChanges.map((change) => (
              <li key={change.tick}>
                <button className="change-position mono" onClick={() => props.onSeek(change.tick)} title="カーソルをここへ移動">{formatMusicalPosition(change.tick, timing)}</button>
                <label className="field-row">BPM<TimingInput key={`${props.songKey}:tempo:${change.tick}`} field="bpm" value={change.bpm} onCommit={(value) => setTempoChanges(tempoChanges.map((item) => item.tick === change.tick ? { ...item, bpm: value } : item), `${formatMusicalPosition(change.tick, timing)}のBPMを${value}にしました。`)} onError={props.onError} disabled={disabled} /></label>
                <button className="btn ghost small" disabled={disabled} onClick={() => setTempoChanges(tempoChanges.filter((item) => item.tick !== change.tick), `${formatMusicalPosition(change.tick, timing)}のBPM変化を消しました。`)}>削除</button>
              </li>
            ))}
          </ul>
          <button className="btn small" disabled={disabled || cursorHasTempo} title={cursorTick === 0 ? "曲の始まりの BPM は上の欄で変えます" : cursorHasTempo ? "この位置にはもう BPM 変化があります" : "カーソル位置から BPM を変えます"}
            onClick={() => setTempoChanges([...tempoChanges, { tick: cursorTick, bpm: bpmAtTick(cursorTick, timing) }], `${formatMusicalPosition(cursorTick, timing)}にBPM変化を追加しました。BPMの値を入れてください。`)}>
            ＋ カーソル位置（{formatMusicalPosition(cursorTick, timing)}）に追加
          </button>
        </section>

        <section className="timing-section">
          <h4>拍子の変化<small>{meterChanges.filter((change) => change.measure > 0).length}</small></h4>
          <ul className="change-list">
            {meterChanges.filter((change) => change.measure > 0).map((change) => (
              <li key={change.measure}>
                <button className="change-position mono" onClick={() => props.onSeek(measureToTick(change.measure, timing))} title="カーソルをここへ移動">{change.measure + 1}小節</button>
                <label className="field-row">拍子
                  <TimingInput key={`${props.songKey}:meter:${change.measure}:${change.numerator}`} field="count" label="拍子の分子" min={1} max={64} value={change.numerator} onCommit={(value) => setMeterChanges(meterChanges.map((item) => item.measure === change.measure ? { ...item, numerator: value } : item), `${change.measure + 1}小節の拍子を${value}/${change.denominator}にしました。`)} onError={props.onError} disabled={disabled} />
                  <span className="unit">/</span>
                  <select aria-label="拍子の分母" value={change.denominator} disabled={disabled} onChange={(event) => setMeterChanges(meterChanges.map((item) => item.measure === change.measure ? { ...item, denominator: Number(event.target.value) } : item), `${change.measure + 1}小節の拍子を${change.numerator}/${event.target.value}にしました。`)}>
                    {METER_DENOMINATORS.map((value) => <option key={value} value={value}>{value}</option>)}
                  </select>
                </label>
                <button className="btn ghost small" disabled={disabled} onClick={() => setMeterChanges(meterChanges.filter((item) => item.measure !== change.measure), `${change.measure + 1}小節の拍子変化を消しました。`)}>削除</button>
              </li>
            ))}
          </ul>
          <button className="btn small" disabled={disabled || cursorMeasure === 0 || cursorHasMeter} title={cursorMeasure === 0 ? "1小節目の拍子は「曲の始まり」で変えます" : cursorHasMeter ? "この小節にはもう拍子変化があります" : "カーソルのある小節の頭から拍子を変えます"}
            onClick={() => { const current = meterAtMeasure(cursorMeasure, timing); setMeterChanges([...meterChanges, { measure: cursorMeasure, numerator: current.numerator, denominator: current.denominator }], `${cursorMeasure + 1}小節に拍子変化を追加しました。拍子を入れてください。`); }}>
            ＋ カーソルの小節（{cursorMeasure + 1}小節）に追加
          </button>
          <p className="timing-panel-note">拍子を変えると小節線だけが動き、ノーツの位置は変わりません。</p>
        </section>
      </div>
    </div>
  );
}
