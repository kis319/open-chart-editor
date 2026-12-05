import { useEffect, useRef, useState } from "react";

interface Props {
  /** bpm：0より大きい数／offsetUs：任意の数／count：min〜max の整数 */
  field: "bpm" | "offsetUs" | "count";
  value: number;
  label?: string;
  min?: number;
  max?: number;
  disabled: boolean;
  onCommit: (value: number) => void;
  onError: (message: string) => void;
}

export function TimingInput({ field, value, disabled, onCommit, onError, ...props }: Props) {
  const [draft, setDraft] = useState(String(value));
  const cancelBlurRef = useRef(false);
  const label = props.label ?? (field === "bpm" ? "BPM" : field === "offsetUs" ? "Offset µs" : "値");

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = () => {
    if (cancelBlurRef.current) {
      cancelBlurRef.current = false;
      return;
    }
    if (!draft.trim()) {
      onError(`${label}を入力してください。`);
      setDraft(String(value));
      return;
    }
    const next = Number(draft);
    const min = props.min ?? 1;
    const max = props.max ?? Number.MAX_SAFE_INTEGER;
    if (!Number.isFinite(next) || (field === "bpm" && next <= 0) || (field === "count" && (!Number.isInteger(next) || next < min || next > max))) {
      onError(field === "bpm" ? "BPMは0より大きい数値で指定してください。" : field === "count" ? `${label}は${min}〜${max}の整数で指定してください。` : "Offsetは有限の数値で指定してください。");
      setDraft(String(value));
      return;
    }
    if (next !== value) onCommit(next);
    setDraft(String(next));
    onError("");
  };

  return <input
    aria-label={label}
    title="Enterまたは入力欄からフォーカスを外して確定。Escで取り消し。"
    type="number"
    min={field === "bpm" ? 1 : field === "count" ? props.min ?? 1 : undefined}
    max={field === "count" ? props.max : undefined}
    step={field === "bpm" ? 0.001 : field === "count" ? 1 : 1000}
    value={draft}
    disabled={disabled}
    onChange={(event) => setDraft(event.target.value)}
    onBlur={commit}
    onKeyDown={(event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        event.currentTarget.blur();
      } else if (event.key === "Escape") {
        event.preventDefault();
        cancelBlurRef.current = true;
        setDraft(String(value));
        event.currentTarget.blur();
      }
    }}
  />;
}
