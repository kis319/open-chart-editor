// 配布物に入るライブラリのライセンス一覧（public/THIRD_PARTY_LICENSES.txt）を作る。
// 依存を変えたら `npm run licenses` で作り直し、生成物もコミットする。
//
// - npm：package.json の dependencies（アプリに入るもの）から辿れるパッケージ
// - Rust：配布する各ターゲットで、src-tauri から通常の依存（build・dev を除く）で辿れる crate
// ライセンス本文は各パッケージに入っている LICENSE などのファイルから取り、同じ本文はまとめて1回だけ載せる。
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const output = join(root, "public", "THIRD_PARTY_LICENSES.txt");
const RUST_TARGETS = ["x86_64-pc-windows-msvc", "aarch64-apple-darwin", "x86_64-apple-darwin"];
const LICENSE_FILE = /^(licen[cs]e|copying|unlicense|notice)([-._].*)?$/i;

/**
 * パッケージに本文のファイルが入っていない crate の補い（scripts/license-overrides/ に元リポジトリの本文を置いている）。
 * 複数のライセンスから選べる crate（Zlib OR Apache-2.0 OR MIT）は MIT を選ぶ。
 */
const OVERRIDES = [
  { name: /^alloc-stdlib$/, file: "alloc-stdlib.txt", note: "https://github.com/dropbox/rust-alloc-no-stdlib/blob/master/LICENSE" },
  { name: /^(objc2.*|block2|dispatch2)$/, file: "objc2-MIT.txt", note: "https://github.com/madsmtm/objc2/blob/main/LICENSE-MIT.txt (MIT is chosen where several licenses are offered)" },
  { name: /^webview2-com.*$/, file: "webview2-rs.txt", note: "https://github.com/wravery/webview2-rs/blob/main/LICENSE" },
  { name: /^selectors$/, file: "MPL-2.0.txt", note: "Source code: https://github.com/servo/stylo/tree/main/selectors (also available from https://crates.io/crates/selectors)" },
];

const readText = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n").trim();

function licenseTexts(dir, declaredFile, crateName) {
  const files = existsSync(dir) ? readdirSync(dir).filter((name) => LICENSE_FILE.test(name)) : [];
  if (declaredFile && !files.includes(declaredFile) && existsSync(join(dir, declaredFile))) files.push(declaredFile);
  if (files.length) return files.sort().map((name) => readText(join(dir, name)));
  const override = crateName ? OVERRIDES.find((item) => item.name.test(crateName)) : undefined;
  if (!override) return [];
  return [`(${override.note})\n\n${readText(join(root, "scripts", "license-overrides", override.file))}`];
}

/** npm：dependencies から辿る。 */
function npmPackages() {
  const result = new Map();
  const visit = (name, fromDir) => {
    // node_modules を親へ向かって探す（npm の解決と同じ順）
    let dir = fromDir;
    let found;
    for (;;) {
      const candidate = join(dir, "node_modules", name);
      if (existsSync(join(candidate, "package.json"))) { found = candidate; break; }
      const parent = dirname(dir);
      if (parent === dir) throw new Error(`見つからない npm パッケージ：${name}`);
      dir = parent;
    }
    const pkg = JSON.parse(readFileSync(join(found, "package.json"), "utf8"));
    const key = `${pkg.name}@${pkg.version}`;
    if (result.has(key)) return;
    const repository = typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url;
    result.set(key, { name: pkg.name, version: pkg.version, license: pkg.license ?? "", repository: repository ?? pkg.homepage ?? "", texts: licenseTexts(found) });
    for (const dep of Object.keys(pkg.dependencies ?? {})) visit(dep, found);
  };
  const top = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  for (const name of Object.keys(top.dependencies ?? {})) visit(name, root);
  return [...result.values()];
}

/** Rust：ターゲットごとの依存グラフを辿り、まとめる。 */
function rustPackages() {
  const result = new Map();
  for (const target of RUST_TARGETS) {
    const json = execFileSync("cargo", ["metadata", "--format-version", "1", "--locked", "--filter-platform", target], { cwd: join(root, "src-tauri"), maxBuffer: 256 * 1024 * 1024 }).toString();
    const metadata = JSON.parse(json);
    const packages = new Map(metadata.packages.map((pkg) => [pkg.id, pkg]));
    const nodes = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));
    const rootId = metadata.resolve.root;
    const stack = [rootId];
    const seen = new Set();
    while (stack.length) {
      const id = stack.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      for (const dep of nodes.get(id).deps) {
        if (dep.dep_kinds.some((kind) => kind.kind === null)) stack.push(dep.pkg);
      }
    }
    seen.delete(rootId);
    for (const id of seen) {
      const pkg = packages.get(id);
      const key = `${pkg.name}@${pkg.version}`;
      if (result.has(key)) continue;
      result.set(key, { name: pkg.name, version: pkg.version, license: pkg.license ?? "", repository: pkg.repository ?? pkg.homepage ?? "", texts: licenseTexts(dirname(pkg.manifest_path), pkg.license_file ?? undefined, pkg.name) });
    }
  }
  return [...result.values()];
}

const all = [...npmPackages(), ...rustPackages()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
const missing = all.filter((pkg) => !pkg.texts.length);
if (missing.length) {
  console.error("ライセンス本文が見つからないパッケージ：");
  for (const pkg of missing) console.error(`  ${pkg.name}@${pkg.version} (${pkg.license})`);
  process.exit(1);
}

// 同じ本文をまとめる
const groups = new Map();
for (const pkg of all) {
  const text = pkg.texts.join("\n\n----\n\n");
  // 空白・改行の違いだけの本文は同じものとして扱う（載せるのは最初の本文）
  const key = text.replace(/\s+/g, " ");
  if (!groups.has(key)) groups.set(key, { text, packages: [] });
  groups.get(key).packages.push(pkg);
}

const rule = "=".repeat(72);
const lines = [
  "Open Chart Editor — Third-party licenses",
  "",
  "This application includes the following third-party software.",
  "このアプリは、次のサードパーティ製ソフトウェアを含んでいます。",
  "",
  "Packages under the MPL-2.0 are used without modification. Their source code is available",
  "from the repository listed for each package and from https://crates.io/.",
  "MPL-2.0 のパッケージは改変せずに使っています。ソースコードは、各パッケージの欄にあるリポジトリと crates.io から入手できます。",
  "",
  `Packages: ${all.length}`,
  "",
  ...all.map((pkg) => `- ${pkg.name} ${pkg.version} (${pkg.license || "see license text"})${pkg.repository ? ` ${pkg.repository}` : ""}`),
  "",
  "Sound: acoustic side stick.wav by KEVOY (https://freesound.org/people/KEVOY/sounds/82280/), CC0 1.0 Universal.",
  "",
];
for (const { text, packages } of groups.values()) {
  lines.push(rule, ...packages.map((pkg) => `${pkg.name} ${pkg.version}`), rule, "", text, "");
}
writeFileSync(output, lines.join("\n"), "utf8");
console.log(`${all.length} パッケージ、本文 ${groups.size} 種類を ${output} に書きました。`);
