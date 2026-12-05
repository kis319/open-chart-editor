/** ノーツの見た目。simple は色付きの角丸四角、それ以外は public/assets/skins/<名前>/ の画像を使う。 */
export type NoteSkin = "simple" | "neon" | "flat" | "glass" | "outline";

export const NOTE_SKINS: { value: NoteSkin; label: string }[] = [
  { value: "neon", label: "ネオン" },
  { value: "flat", label: "フラット" },
  { value: "glass", label: "ガラス" },
  { value: "outline", label: "アウトライン" },
  { value: "simple", label: "シンプル" },
];

export const DEFAULT_NOTE_SKIN: NoteSkin = "neon";

/** 保存値から読む。知らない値ならネオン。 */
export function parseNoteSkin(raw: string | null | undefined): NoteSkin {
  return NOTE_SKINS.some((skin) => skin.value === raw) ? raw as NoteSkin : DEFAULT_NOTE_SKIN;
}

export function noteSkinLabel(skin: NoteSkin): string {
  return NOTE_SKINS.find((item) => item.value === skin)?.label ?? skin;
}

/**
 * ノーツの色の組み合わせ（タップ・ロング）。original はスキンの絵の色のまま。
 * それ以外は、スキンの絵の明るさ・透けぐあいを残して、色合いだけを塗り替える。
 */
export interface NoteColors {
  id: string;
  label: string;
  tap: string;
  long: string;
}

export const NOTE_COLORS: NoteColors[] = [
  { id: "original", label: "スキンの色", tap: "#ef6f9c", long: "#4fcfa4" },
  { id: "sakura", label: "ピンク×ミント", tap: "#ff6f9f", long: "#4fcfa4" },
  { id: "sunset", label: "オレンジ×スカイ", tap: "#ff9a3c", long: "#4cb8ff" },
  { id: "ocean", label: "ブルー×オレンジ", tap: "#4c8dff", long: "#ff9a3c" },
  { id: "lime", label: "ライム×パープル", tap: "#a6e22e", long: "#a070ff" },
  { id: "crimson", label: "レッド×イエロー", tap: "#ff4f5e", long: "#ffd24a" },
  { id: "aqua", label: "シアン×ピンク", tap: "#39d6e6", long: "#ff6fb5" },
  { id: "mono", label: "モノクロ", tap: "#f2f2f2", long: "#9a9aa6" },
];

export const DEFAULT_NOTE_COLORS = "original";

export function parseNoteColors(raw: string | null | undefined): NoteColors {
  return NOTE_COLORS.find((item) => item.id === raw) ?? NOTE_COLORS[0];
}

export type NoteImageSource = HTMLImageElement | HTMLCanvasElement;

export interface NoteImages {
  tap: NoteImageSource;
  longHead: NoteImageSource;
  longBody: NoteImageSource;
}

const cache = new Map<string, Promise<NoteImages | undefined>>();

function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`ノーツ画像を読み込めません: ${source}`));
    image.src = source;
  });
}

function hexToHsl(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.replace("#", ""), 16);
  return rgbToHsl((value >> 16) & 255, (value >> 8) & 255, value & 255);
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const hue = (p: number, q: number, t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue(p, q, h + 1 / 3) * 255, hue(p, q, h) * 255, hue(p, q, h - 1 / 3) * 255];
}

/**
 * 絵の色合いを塗り替える。明るさと透けぐあいは残し、色のついた部分の色相を目標の色へ、彩度を目標に合わせる。
 * 白っぽいハイライト（彩度の低い部分）はそのまま白く残る。
 */
export function recolorPixels(data: Uint8ClampedArray, target: string): void {
  const [targetH, targetS, targetL] = hexToHsl(target);
  for (let index = 0; index < data.length; index += 4) {
    if (data[index + 3] === 0) continue;
    const [, s, l] = rgbToHsl(data[index], data[index + 1], data[index + 2]);
    const colored = Math.min(1, s / 0.25);
    const nextS = targetS * colored;
    // 中間の明るさの部分だけ、目標の明るさへ少し寄せる（黒い縁と白いハイライトはそのまま）
    const nextL = Math.min(1, Math.max(0, l + (targetL - 0.55) * (1 - Math.abs(2 * l - 1)) * colored));
    const [r, g, b] = hslToRgb(targetH, nextS, nextL);
    data[index] = r; data[index + 1] = g; data[index + 2] = b;
  }
}

function recolor(image: HTMLImageElement, target: string): NoteImageSource {
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return image;
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  recolorPixels(pixels.data, target);
  context.putImageData(pixels, 0, 0);
  return canvas;
}

/** スキンの画像3枚を読み、色を塗り替える。simple や読めない場合は undefined（角丸四角で描く）。同じ組み合わせは一度だけ作る。 */
export function loadNoteImages(skin: NoteSkin, colors: NoteColors = NOTE_COLORS[0]): Promise<NoteImages | undefined> {
  if (skin === "simple") return Promise.resolve(undefined);
  const key = `${skin}:${colors.id}`;
  let pending = cache.get(key);
  if (!pending) {
    const base = `./assets/skins/${skin}/`;
    pending = Promise.all([
      loadImage(`${base}tap.png`),
      loadImage(`${base}long_head.png`),
      loadImage(`${base}long_body.png`),
    ]).then(([tap, longHead, longBody]) => colors.id === "original"
      ? { tap, longHead, longBody }
      : { tap: recolor(tap, colors.tap), longHead: recolor(longHead, colors.long), longBody: recolor(longBody, colors.long) },
    () => undefined);
    cache.set(key, pending);
  }
  return pending;
}
