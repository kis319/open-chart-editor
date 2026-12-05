/** 拡張子から形式を決めて読み込む。 */
import { ImportedFile, decodeChartText } from "./common";
import { parseBms } from "./bms";
import { parseKsh, parseKson } from "./ksh";
import { parseOsu } from "./osu";
import { parseSm } from "./sm";

export const IMPORT_EXTENSIONS = ["bms", "bme", "bml", "pms", "osu", "sm", "ssc", "ksh", "kson"];

export function parseChartFile(fileName: string, bytes: ArrayBuffer): ImportedFile {
  const extension = fileName.split(".").pop()?.toLowerCase() ?? "";
  const text = decodeChartText(bytes);
  switch (extension) {
    case "bms": case "bme": case "bml": case "pms": return parseBms(text, fileName);
    case "osu": return parseOsu(text);
    case "sm": case "ssc": return parseSm(text);
    case "ksh": return parseKsh(text);
    case "kson": return parseKson(text);
    default: throw new Error(`読み込めない形式です: .${extension}（${IMPORT_EXTENSIONS.map((item) => `.${item}`).join(" ")}）`);
  }
}
