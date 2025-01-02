#!/usr/bin/env node

// scripts/check-tap.mjs
import fs2 from "node:fs";
import path2 from "node:path";

// scripts/catalog.mjs
import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";

// scripts/package.mjs
var KINDS = {
  formula: { dir: "Formula", label: "Formula" },
  cask: { dir: "Casks", label: "Cask" }
};
var MAX_SIZE = 1024 * 1024;
var NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
var isPackageName = (name) => typeof name === "string" && name.length <= 100 && NAME.test(name);
function code(text) {
  const out = [];
  let end = null;
  for (const line of text.split("\n")) {
    if (end !== null) {
      if (end.test(line)) end = null;
      continue;
    }
    if (/^\s*#/.test(line)) continue;
    const m = /^(\s*)livecheck\s+do\s*$/.exec(line);
    if (m) {
      end = new RegExp(`^${m[1]}end\\s*$`);
      continue;
    }
    out.push(line);
  }
  return out;
}
var item = (m) => m[1] ? { value: m[2], literal: true } : { value: m[3], literal: false };
var VALUE = String.raw`\s+(?:(["'])([^"']*)\1|(\S+))`;
var indent = (line) => /^\s*/.exec(line)[0].length;
function siblings(lines, at) {
  const depth = indent(lines[at]);
  const inside = (l) => !l.trim() || indent(l) >= depth;
  let from = at;
  while (from > 0 && inside(lines[from - 1])) from--;
  let to = at;
  while (to < lines.length - 1 && inside(lines[to + 1])) to++;
  return lines.slice(from, to + 1).filter((l) => l.trim() && indent(l) === depth);
}
function readPackage(text) {
  const lines = code(text);
  const src = lines.join("\n");
  const classes = [...src.matchAll(/^class\s+([A-Za-z0-9_]+)\s*<\s*Formula\s*$/gm)].map((m) => m[1]);
  const tokens = [...src.matchAll(/^cask\s+(["'])([^"']+)\1\s+do\s*$/gm)].map((m) => m[2]);
  const kind = classes.length && !tokens.length ? "formula" : tokens.length && !classes.length ? "cask" : null;
  const versions = [...src.matchAll(new RegExp(`^\\s*version${VALUE}`, "gm"))].map(item);
  const urls = [];
  lines.forEach((line, at) => {
    const m = new RegExp(`^\\s*(?:url|mirror)${VALUE}`).exec(line);
    if (!m) return;
    const sums = siblings(lines, at).map((l) => new RegExp(`^\\s*sha256${VALUE}`).exec(l)).filter(Boolean).map(item);
    urls.push({ ...item(m), sums });
  });
  return { kind, classes, tokens, versions, urls, noCheck: /^\s*sha256\s+:no_check\b/m.test(src) };
}
var packageVersion = (text) => readPackage(text).versions.find((v) => v.literal)?.value ?? null;

// scripts/channel.mjs
var SERVICE_URL = /^http:\/\/[a-z0-9]+(-[a-z0-9]+)*\.localhost:[1-9][0-9]{0,4}\/$/;
var code2 = (text) => String(text).split("\n").filter((l) => !/^\s*#/.test(l));
function caveatsOf(text) {
  const lines = code2(text);
  const at = lines.findIndex((l) => /^\s*def\s+caveats\b/.test(l));
  if (at >= 0) {
    const indent2 = /^\s*/.exec(lines[at])[0];
    const end = lines.findIndex((l, i) => i > at && new RegExp(`^${indent2}end\\s*$`).test(l));
    return lines.slice(at + 1, end < 0 ? void 0 : end).join("\n");
  }
  const here = lines.findIndex((l) => /^\s*caveats\s+<<[~-]?(['"]?)([A-Z_]+)\1\s*$/.test(l));
  if (here >= 0) {
    const word = /<<[~-]?(['"]?)([A-Z_]+)\1/.exec(lines[here])[2];
    const end = lines.findIndex((l, i) => i > here && l.trim() === word);
    return lines.slice(here + 1, end < 0 ? void 0 : end).join("\n");
  }
  const one = lines.map((l) => /^\s*caveats\s+(["'])(.*)\1\s*$/.exec(l)).find(Boolean);
  return one ? one[2] : "";
}
var escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function caveatsAddress(text, name) {
  const m = new RegExp(`http://${escapeRe(name)}\\.localhost:[1-9][0-9]{0,4}/`).exec(caveatsOf(text));
  return m && SERVICE_URL.test(m[0]) ? m[0] : null;
}
function factsOf(text, kind, name) {
  const src = code2(text).join("\n");
  const license = kind === "formula" ? /^\s*license\s+(["'])([^"']+)\1\s*$/m.exec(src)?.[2] ?? null : null;
  return {
    package: kind,
    service: kind === "formula" && /^\s*service\s+do\b/m.test(src),
    app: kind === "cask" && /^\s*app\s+["']/m.test(src),
    license,
    address: kind === "formula" ? caveatsAddress(text, name) : null
  };
}
var ARCH = { arm: "arm64", intel: "amd64" };
var VERSION_COMMAND = /^[A-Za-z0-9._+-]+( [A-Za-z0-9._+=:/@-]+)*$/;
var VERSION_FLAGS = /* @__PURE__ */ new Set(["version", "--version", "-version", "-v", "-V"]);
var BINARY = /^[A-Za-z0-9._+-]+$/;
var PLATFORM = /^[a-z0-9]+\/[a-z0-9]+$/;
var MACOS = /^[a-z]+(_[a-z]+)*$/;
var isApp = (a) => /^\S/.test(a) && /\S$/.test(a) && !/[\p{Cc}\u2028\u2029]/u.test(a) && !/\s{2}/.test(a) && !/[\t\u0085\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/.test(a) && !a.includes("/") && [...a].length <= 256;
var OTHER = { darwin: { os: "linux" }, linux: { os: "darwin" }, arm64: { arch: "amd64" }, amd64: { arch: "arm64" } };
function opens(line) {
  const l = line.trim();
  let m = /^on_(macos|linux|arm|intel)\s+do\b/.exec(l);
  if (m) return m[1] === "macos" ? { os: "darwin" } : m[1] === "linux" ? { os: "linux" } : { arch: ARCH[m[1]] };
  m = /^if\s+(.*)$/.exec(l);
  if (m) {
    const c = m[1];
    if (/\|\||\bor\b|\bnot\b|!(?!=)/.test(c)) return { unreadable: true };
    const out = {};
    const arm = /Hardware::CPU\.arm\?/.test(c);
    const intel = /Hardware::CPU\.intel\?/.test(c);
    if (arm !== intel) out.arch = arm ? "arm64" : "amd64";
    const mac = /\bOS\.mac\?/.test(c);
    const linux = /\bOS\.linux\?/.test(c);
    if (mac !== linux) out.os = mac ? "darwin" : "linux";
    return out;
  }
  if (/^unless\b/.test(l) && !/\bend\s*$/.test(l)) return { unreadable: true };
  if (/^(?:case|begin|def|class|module|while|until)\b/.test(l) && !/\bend\s*$/.test(l)) return {};
  if (/(?:\bdo|\{)\s*(\|[^|]*\|)?\s*$/.test(l) && !/^#/.test(l)) return {};
  return null;
}
function platformsOf(text, kind) {
  const lines = code2(text);
  const src = lines.join("\n");
  const onlyOs = /^\s*depends_on\s+:macos\b/m.test(src) ? "darwin" : /^\s*depends_on\s+:linux\b/m.test(src) ? "linux" : null;
  const archDep = /^\s*depends_on\s+arch:\s+:(\w+)/m.exec(src)?.[1];
  const onlyArch = archDep ? { arm64: "arm64", arm: "arm64", intel: "amd64", x86_64: "amd64" }[archDep] ?? null : null;
  const out = /* @__PURE__ */ new Set();
  const stack = [];
  let skipped = 0;
  let heredoc = null;
  for (const line of lines) {
    const t = line.trim();
    if (heredoc) {
      if (t === heredoc) heredoc = null;
      continue;
    }
    const here = /<<[~-]?(['"]?)([A-Z_]+)\1\s*$/.exec(t);
    if (skipped) {
      if (/^end\b/.test(t)) skipped--;
      else if (opens(line)) skipped++;
      if (here) heredoc = here[2];
      continue;
    }
    if (/^(?:livecheck|resource|patch)\b.*\bdo\s*(\|[^|]*\|)?\s*$/.test(t)) {
      skipped = 1;
      continue;
    }
    if (/^end\b/.test(t)) {
      stack.pop();
      continue;
    }
    if (/^(?:elsif|else)\b/.test(t)) {
      const was = stack.pop() ?? {};
      const other = was.unreadable ? { unreadable: true } : was.os && was.arch ? {} : OTHER[was.os ?? was.arch] ?? {};
      stack.push(/^elsif\b/.test(t) ? opens(t.replace(/^elsif/, "if")) : other);
      continue;
    }
    if (/^url\s+["']/.test(t) && !stack.some((b2) => b2.unreadable)) {
      const os = [...stack].reverse().find((b2) => b2.os)?.os ?? onlyOs;
      const arch = [...stack].reverse().find((b2) => b2.arch)?.arch ?? onlyArch;
      for (const o of os ? [os] : kind === "cask" ? ["darwin"] : ["darwin", "linux"]) for (const a of arch ? [arch] : ["amd64", "arm64"]) if (PLATFORM.test(`${o}/${a}`)) out.add(`${o}/${a}`);
    }
    const b = opens(line);
    if (b) stack.push(b);
    if (here) heredoc = here[2];
  }
  return [...out].sort();
}
var targets = (args) => {
  const out = [];
  const re = /(["'])([^"']*)\1(?:\s*=>\s*(["'])([^"']*)\3)?/g;
  for (const m of args.matchAll(re)) out.push(m[4] ?? m[2]);
  return out;
};
var base = (p) => p.split("/").at(-1);
var sortedUnique = (xs) => [...new Set(xs)].sort();
function binariesOf(text, kind) {
  const src = code2(text).join("\n");
  const out = [];
  if (kind === "formula") for (const m of src.matchAll(/^\s*bin\.install\s+(.+)$/gm)) out.push(...targets(m[1]).map(base));
  else {
    for (const m of src.matchAll(/^\s*binary\s+(["'])([^"']+)\1(?:\s*,\s*target:\s*(["'])([^"']+)\3)?/gm)) out.push(base(m[4] ?? m[2]));
  }
  return sortedUnique(out.filter((b) => BINARY.test(b) && b !== "." && b !== ".."));
}
function appsOf(text, kind) {
  if (kind !== "cask") return [];
  const src = code2(text).join("\n");
  return sortedUnique([...src.matchAll(/^\s*app\s+(["'])([^"']+)\1(?:\s*,\s*target:\s*(["'])([^"']+)\3)?/gm)].map((m) => base(m[4] ?? m[2])).filter(isApp));
}
function versionCommandOf(text, kind, binaries = binariesOf(text, kind)) {
  if (kind !== "formula") return null;
  const lines = code2(text);
  const at = lines.findIndex((l) => /^\s*test\s+do\b/.test(l));
  if (at < 0) return null;
  const indent2 = /^\s*/.exec(lines[at])[0];
  const end = lines.findIndex((l, i) => i > at && new RegExp(`^${indent2}end\\s*$`).test(l));
  const call = lines.slice(at + 1, end < 0 ? void 0 : end).map((l) => /^\s*system\s+(.+)$/.exec(l)).find(Boolean);
  if (!call) return null;
  call[1] = call[1].replace(/^bin\s*\/\s*"([^"\\#{}]+)"/, '"#{bin}/$1"');
  const args = [...call[1].matchAll(/"([^"\\]*)"/g)].map((m) => m[1]);
  const first = /^#\{bin\}\/(.+)$/.exec(args[0] ?? "");
  if (!first || !/^"[^"]*"(\s*,\s*"[^"]*")*\s*$/.test(call[1])) return null;
  const command = [first[1], ...args.slice(1)].join(" ");
  if (!VERSION_COMMAND.test(command) || [...command].length > 128) return null;
  const [, ...rest] = command.split(" ");
  if (rest.length !== 1 || !VERSION_FLAGS.has(rest[0])) return null;
  return binaries.includes(command.split(" ")[0]) ? command : null;
}
function macosOf(text) {
  const m = /^\s*depends_on\s+macos:\s+(?:(["'])>=\s*:([a-z_]+)\1|:([a-z_]+))\s*$/m.exec(code2(text).join("\n"));
  const name = m ? m[2] ?? m[3] : null;
  return name && MACOS.test(name) ? name : null;
}
var NO_PLATFORMS = "its platforms are not said clearly: no url the blocks of the file place (on_macos, on_linux, on_arm, on_intel, if OS.mac? or Hardware::CPU.arm?), and a card names one platform at least";
function cardFacts(text, kind) {
  const binaries = binariesOf(text, kind);
  return {
    platforms: platformsOf(text, kind),
    binaries,
    apps: appsOf(text, kind),
    version_command: versionCommandOf(text, kind, binaries),
    macos: macosOf(text)
  };
}

// node_modules/@octolab/hugs/record-core/cue.mjs
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
var CUE_VERSION = "v0.18.0";
var CUE_SHA256 = {
  "darwin-amd64": "d122cb6717bc6b80240882a3a85ae5d364e5483e57829c185d58214bd93206e9",
  "darwin-arm64": "9f8959a8a8bee82db08facd890b138f285c0b850b8b18125086761c0fded58a5",
  "linux-amd64": "6f763cc20c42174344fbead70737714d63a50c3fa7ec71179e67974c4f9c5f81",
  "linux-arm64": "20b99a70821f358413318d80c956d36214aa98f61307af19130d31c3490b8451"
};
var CueError = class extends Error {
};
function cuePlatform(platform = process.platform, arch = process.arch) {
  const os = { darwin: "darwin", linux: "linux" }[platform];
  const cpu = { x64: "amd64", arm64: "arm64" }[arch];
  return os && cpu ? `${os}-${cpu}` : null;
}
function onPath(env) {
  try {
    const out = execFileSync("cue", ["version"], { env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return out.split("\n")[0].trim() === `cue version ${CUE_VERSION}` ? "cue" : null;
  } catch {
    return null;
  }
}
function trusted(path3, kind) {
  let st;
  try {
    st = lstatSync(path3);
  } catch {
    return false;
  }
  if (kind === "dir" ? !st.isDirectory() : !st.isFile()) return false;
  if (typeof process.getuid === "function" && st.uid !== process.getuid()) return false;
  return (st.mode & 18) === 0;
}
async function step(what, fn) {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof CueError) throw err;
    throw new CueError(`${what}: ${String(err.stderr || err.message).trim()}`);
  }
}
async function ensureCue({ env = process.env, fetcher = fetch, platform = process.platform, arch = process.arch } = {}) {
  if (env.CUE_BIN) return env.CUE_BIN;
  const local = onPath(env);
  if (local) return local;
  const p = cuePlatform(platform, arch);
  if (!p) throw new CueError(`cue ${CUE_VERSION} has no pinned build for ${platform}/${arch}; run the job on Linux or macOS`);
  const base2 = env.RUNNER_TEMP || tmpdir();
  const cache = join(base2, `octolab-cue-${CUE_VERSION}-${p}`);
  const bin = join(cache, "cue");
  try {
    mkdirSync(cache, { recursive: true, mode: 448 });
  } catch {
  }
  const ours = trusted(cache, "dir");
  if (ours && trusted(bin, "file")) return bin;
  const [os, cpu] = p.split("-");
  const name = `cue_${CUE_VERSION}_${os}_${cpu}.tar.gz`;
  const res = await step(`downloading ${name}`, () => fetcher(`https://github.com/cue-lang/cue/releases/download/${CUE_VERSION}/${name}`, { signal: AbortSignal.timeout(12e4) }));
  if (!res.ok) throw new CueError(`downloading ${name}: ${res.status}`);
  const bytes = await step(`downloading ${name}`, async () => Buffer.from(await res.arrayBuffer()));
  const sum = createHash("sha256").update(bytes).digest("hex");
  if (sum !== CUE_SHA256[p]) throw new CueError(`${name}: sha256 ${sum} is not the pinned ${CUE_SHA256[p]}`);
  const own = await step(`unpacking ${name}`, () => mkdtempSync(join(ours ? cache : base2, "octolab-cue-")));
  let keep = false;
  try {
    await step(`unpacking ${name}`, () => {
      const archive = join(own, name);
      writeFileSync(archive, bytes);
      execFileSync("tar", ["-xzf", archive, "-C", own, "cue"], { stdio: ["ignore", "ignore", "pipe"] });
      rmSync(archive, { force: true });
    });
    if (!ours) {
      keep = true;
      return join(own, "cue");
    }
    await step(`caching ${name}`, () => renameSync(join(own, "cue"), bin));
  } finally {
    if (!keep) rmSync(own, { recursive: true, force: true });
  }
  return bin;
}
function cueVet(cue, args, { cwd, maxBuffer = 64 << 20 } = {}) {
  try {
    execFileSync(cue, ["vet", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer });
    return [];
  } catch (err) {
    if (err.status === void 0 || err.status === null) throw new CueError(`running ${cue} vet: ${err.message}`);
    const text = `${err.stderr || ""}${err.stdout || ""}`.trim();
    return text ? text.split("\n") : [`cue vet exited with ${err.status}`];
  }
}
function schemaDirectory(caller = import.meta.url) {
  const url = true ? new URL("../schema/hugs/", caller) : new URL("../schema/", import.meta.url);
  return dirname(fileURLToPath(new URL("core.cue", url)));
}
function schemaFiles(directory2) {
  return readdirSync(directory2).filter((name) => name.endsWith(".cue")).sort().map((name) => join(directory2, name));
}
function vetFiles(cue, definition, schemas, files, options) {
  if (files.length === 0) return [];
  const positional = [...schemas, ...files].map((file2) => file2.startsWith("-") ? `./${file2}` : file2);
  return cueVet(cue, ["-c", "-d", definition, ...positional], options);
}

// node_modules/@octolab/hugs/record-core/contract.mjs
var CONTRACT = 1;

// scripts/schema.mjs
var SCHEMA = schemaDirectory(import.meta.url);
var PACKAGE = schemaFiles(SCHEMA);
var named = (line) => line.replace(/(?:\.\.\/)+\S*?(?:schema\/hugs|@octolab\/hugs\/schema)\//g, "schema/hugs/");
function vetFiles2(cue, files, definition = "#BrewRecord") {
  return vetFiles(cue, definition, PACKAGE, files).map(named);
}

// scripts/record.mjs
var TYPE = "brew";
var SCHEMA_VERSION = CONTRACT;
var isFormer = (record) => record !== null && typeof record === "object" && !Array.isArray(record) && (Object.hasOwn(record, "publisher") || Object.hasOwn(record, "link") || !Object.hasOwn(record, "type"));
var isNewer = (record) => !isFormer(record) && Number.isInteger(record?.schema) && record.schema > SCHEMA_VERSION;
var isCard = (record) => !isFormer(record) && record?.schema === SCHEMA_VERSION && record?.type === TYPE && record?.project !== null && typeof record?.project === "object";

// scripts/history.mjs
var HISTORY = "history";
function notesOf(neighbors) {
  const n = (Array.isArray(neighbors) ? neighbors : []).find((x) => x?.type === "changelog" && typeof x.notes === "string");
  return n ? { url: n.notes, slogan: n.slogan ?? null } : null;
}

// node_modules/@octolab/hugs/record-core/fields.mjs
var WS = "\\t\\n\\v\\f\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
var RE_WS = new RegExp(`[${WS}]`, "u");
var RE_WS_RUN = new RegExp(`[${WS}]+`, "gu");
var RE_EDGES = new RegExp(`^[${WS}]+|[${WS}]+$`, "gu");
var RE_CC = new RegExp("\\p{Cc}", "u");
var S = "[\\t\\n\\f\\r ]";
var NS = "[^\\t\\n\\f\\r ]";
function names(list, loneLower = false) {
  return list.map((name) => loneLower && name.length === 1 ? name : name.replace(/[a-z]/g, (ch) => `[${ch}${ch.toUpperCase()}]`)).join("|");
}
var RE_LINK = /\[([^[\]]*)\](?:\([^()]*(?:\([^()]*\)[^()]*)*\)|\[[^\]]*\])/g;
var RE_LINK_ANY = new RegExp(RE_LINK.source);
var REMOVED_NAMES = ["sup", "sub", "picture", "svg", "style", "script"];
var BLOCK_NAMES = [
  "address",
  "article",
  "aside",
  "blockquote",
  "center",
  "details",
  "dialog",
  "div",
  "dl",
  "fieldset",
  "figure",
  "footer",
  "form",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "main",
  "nav",
  "ol",
  "p",
  "pre",
  "section",
  "summary",
  "table",
  "ul"
];
var INLINE_NAMES = [
  "a",
  "abbr",
  "b",
  "bdi",
  "bdo",
  "br",
  "cite",
  "code",
  "del",
  "dfn",
  "em",
  "font",
  "i",
  "img",
  "ins",
  "kbd",
  "mark",
  "q",
  "s",
  "samp",
  "small",
  "span",
  "strike",
  "strong",
  "tt",
  "u",
  "var",
  "wbr"
];
var RE_ELEMENT = new RegExp(`<(?:${names(REMOVED_NAMES)})(?:${S}[^>]*)?>[^]*?</(?:${names(REMOVED_NAMES)})${S}*>`, "g");
var RE_TAG = new RegExp(`</?(?:${names([...BLOCK_NAMES, ...INLINE_NAMES], true)})(?:${S}[^<>]*)?/?>`, "g");
var ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\xA0",
  mdash: "\u2014",
  ndash: "\u2013",
  hellip: "\u2026",
  copy: "\xA9",
  reg: "\xAE",
  trade: "\u2122"
};
var RE_ENTITY = new RegExp(`&(${Object.keys(ENTITIES).join("|")}|#[0-9]+|#[xX][0-9A-Fa-f]+);`, "g");
var RE_BLOCK_HTML = new RegExp(`^</?(?:${names(BLOCK_NAMES)})(?:${S}|[/>]|$)`);
var RE_BLOCK_DEFINITION = new RegExp(`^\\[[^\\]]+\\]:[ \\t]*${NS}`);

// scripts/core.mjs
var NAME_START = "A-Z_a-z:\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD\\u{10000}-\\u{EFFFF}";
var NAME_CHAR = `${NAME_START}\\-.0-9\\u00B7\\u0300-\\u036F\\u203F-\\u2040`;
var NAME2 = new RegExp(`[${NAME_START}][${NAME_CHAR}]*`, "uy");

// scripts/source.mjs
var REREAD = ["emoji", "about", "url", "license", "archived", "fork", "upstream", "kind", "theme", "family", "status"];
var REREAD_DIAGNOSTICS = /* @__PURE__ */ new Set([...REREAD.map((f) => `project.${f}`), "slogan", "published_at"]);

// scripts/link.mjs
var REVOKED = /^[ \t]*(disable|deprecate)!(?:\s*\([^)]*?\bbecause:\s*(["'])revoked\b|(?:[ \t(][^\n]*?,[ \t]*\n)*[^\n]*?\bbecause:\s*(["'])revoked\b)/m;
var isRevoked = (text) => REVOKED.test(String(text).split("\n").filter((l) => !/^\s*#/.test(l)).join("\n"));

// scripts/ownership.mjs
var FILE = "ownership.yml";
var LABEL = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
var ID = /^[1-9][0-9]*$/;
var LINE = /^([^:\s"'{}]+): \{"([^"]*)": "([^"]*)"\}$/;
var EXPECTED = `expected <name>: {"<repository id>": "owner/repo"}`;
var MISSING = `${FILE} is missing; every showcase holds its names in it`;
var isId = (s) => ID.test(s) && Number.isSafeInteger(Number(s));
var before = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) < 0;
var byBytes = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b));
function parseOwnership(text, { isName = () => true } = {}) {
  const entries = /* @__PURE__ */ new Map();
  if (text === "") return { entries, problems: [] };
  const lines = text.split("\n");
  const tail = lines.pop();
  if (tail !== "") lines.push(null);
  let last = null;
  for (let i = 0; i < lines.length; i++) {
    const n = i + 1;
    const m = lines[i] === null ? null : LINE.exec(lines[i]);
    if (!m || !isName(m[1]) || !isId(m[2]) || !LABEL.test(m[3])) return { entries, problems: [`${FILE}:${n}: ${EXPECTED}`] };
    const [, name, id, label] = m;
    if (entries.has(name)) return { entries, problems: [`${FILE}:${n}: ${name} appears twice`] };
    if (last !== null && !before(last, name)) return { entries, problems: [`${FILE}:${n}: ${name} is out of order; lines are sorted by name`] };
    entries.set(name, { id, label, line: n });
    last = name;
  }
  return { entries, problems: [] };
}
var noLine = (name) => `${name} has records but no line in ${FILE}`;
var notHolder = (path3, id, name, e) => `${path3}: repository ${id} does not hold ${name}; ${FILE} gives it to ${e.label} (${e.id})`;
function checkRecords(entries, names2) {
  const problems2 = [];
  for (const name of [...names2.keys()].sort(byBytes)) {
    const e = entries.get(name);
    if (!e) {
      problems2.push(noLine(name));
      continue;
    }
    for (const r of names2.get(name)) {
      if (r.id !== void 0 && String(r.id) !== e.id) problems2.push(notHolder(r.path, r.id, name, e));
    }
  }
  return problems2;
}
var UNCHECKED = `${FILE} is not checked: no catalog-repository`;

// scripts/catalog.mjs
var FACTS = ["platforms", "binaries", "apps", "version_command", "macos"];
var isDir = (p) => {
  try {
    return fs.lstatSync(p).isDirectory();
  } catch {
    return false;
  }
};
var idOf = (r) => r !== null && typeof r === "object" && Number.isSafeInteger(r.repository_id) ? r.repository_id : void 0;
var formerSign = (r) => Object.hasOwn(r, "publisher") ? "it names its writer in publisher" : Object.hasOwn(r, "link") ? "it carries a link" : "it has no type";
async function checkCatalog(root2, { cue, lenient = false }) {
  const dir = path.join(root2, "catalog");
  const problems2 = [];
  const warnings2 = [];
  const outOfStep = lenient ? [] : problems2;
  const forCue = [];
  const records = /* @__PURE__ */ new Map();
  const skipHistory = /* @__PURE__ */ new Set();
  const owned = /* @__PURE__ */ new Map();
  const own = (name, rel, id) => owned.set(name, [...owned.get(name) ?? [], { path: rel, id }]);
  const entries = (base2, label) => {
    if (!fs.existsSync(base2)) return [];
    const all = fs.readdirSync(base2).filter((n) => !n.startsWith(".")).sort();
    for (const n of all) if (!isDir(path.join(base2, n))) problems2.push(`${label}/${n}: not a directory; a card and its history are directories of the tap`);
    return all.filter((n) => isDir(path.join(base2, n)));
  };
  const names2 = entries(dir, "catalog");
  let count2 = 0;
  for (const name of names2) {
    const file2 = path.join(dir, name, "index.json");
    const rel = path.relative(root2, file2);
    if (!fs.existsSync(file2)) {
      own(name, `catalog/${name}/`, void 0);
      problems2.push(`${path.relative(root2, path.join(dir, name))}: no index.json`);
      continue;
    }
    count2++;
    let record;
    try {
      record = JSON.parse(fs.readFileSync(file2, "utf8"));
    } catch (err) {
      own(name, rel, void 0);
      problems2.push(`${rel}: not JSON: ${err.message}`);
      continue;
    }
    own(name, rel, idOf(record));
    if (isNewer(record)) {
      skipHistory.add(name);
      warnings2.push(`${rel}: contract ${record.schema}, newer than 1, which this check knows; left to the check of that version`);
      continue;
    }
    if (isFormer(record)) {
      skipHistory.add(name);
      outOfStep.push(`${rel}: a record of the contract before number 1 (${formerSign(record)}): publish ${name} again with brew-action v0.2.4 or later, or describe writes a derived card in its place`);
      continue;
    }
    forCue.push(file2);
    if (!isCard(record)) continue;
    records.set(name, record);
    if (record.project.name !== name) problems2.push(`${rel}: the name is ${JSON.stringify(record.project.name)}, the directory ${name}`);
    const want = new Set([record.thumb, record.icon].filter(Boolean));
    const have = new Set(fs.readdirSync(path.join(dir, name)).filter((f) => f !== "index.json"));
    for (const f of have) if (!want.has(f)) problems2.push(`${rel}: ${f} is next to the record, which does not name it`);
    for (const f of want) if (!have.has(f)) problems2.push(`${rel}: names ${f}, which is not there`);
    if (!isPackageName(name)) problems2.push(`${rel}: the directory ${JSON.stringify(name)} is not a package name, kebab-case of at most 100 characters`);
  }
  const tap = Object.values(KINDS).some((k) => isDir(path.join(root2, k.dir)));
  const held = /* @__PURE__ */ new Map();
  for (const kind of Object.keys(KINDS)) {
    const kdir = path.join(root2, KINDS[kind].dir);
    for (const f of fs.existsSync(kdir) ? fs.readdirSync(kdir).filter((x) => x.endsWith(".rb")).sort() : []) {
      const text = fs.readFileSync(path.join(kdir, f), "utf8");
      const was = held.get(f.slice(0, -3));
      if (was) problems2.push(`${KINDS[kind].dir}/${f}: ${KINDS[was.kind].dir}/${was.f} holds the name too; a name is either a Formula or a Cask`);
      held.set(f.slice(0, -3), { kind, f, text, version: packageVersion(text) });
      own(f.slice(0, -3), `${KINDS[kind].dir}/${f}`, void 0);
    }
  }
  const hroot = path.join(root2, HISTORY);
  const forVersion = [];
  for (const name of entries(hroot, HISTORY)) {
    if (skipHistory.has(name)) continue;
    const record = records.get(name);
    if (!record) problems2.push(`${HISTORY}/${name}/: no card catalog/${name}/index.json of contract 1; a revocation removes both`);
    const files = fs.readdirSync(path.join(hroot, name)).sort();
    if (!files.length) own(name, `${HISTORY}/${name}/`, void 0);
    for (const f of files) {
      const rel = `${HISTORY}/${name}/${f}`;
      if (!f.endsWith(".json")) {
        own(name, rel, void 0);
        problems2.push(`${rel}: not a file of a version, <tag>.json`);
        continue;
      }
      let v;
      try {
        v = JSON.parse(fs.readFileSync(path.join(hroot, name, f), "utf8"));
      } catch (err) {
        own(name, rel, void 0);
        problems2.push(`${rel}: not JSON: ${err.message}`);
        continue;
      }
      own(name, rel, idOf(v));
      if (isFormer(v)) {
        outOfStep.push(`${rel}: a file of the contract before number 1 (${formerSign(v)}): publish ${name} again with brew-action v0.2.4 or later, or describe writes the history anew`);
        continue;
      }
      forVersion.push(path.join(hroot, name, f));
      if (v?.tag !== f.slice(0, -5)) problems2.push(`${rel}: its tag is ${JSON.stringify(v?.tag)}, the file name ${f}`);
      if (record && v?.tag === record.tag) {
        const pairs = [["tag"], ["sha"], ["published_at"], ["slogan"], ["links", "release"], ["profile"], ["written_by"], ["package"]];
        for (const k of pairs) {
          const a = k.reduce((o, x) => o?.[x], v);
          const b = k.reduce((o, x) => o?.[x], record);
          if (JSON.stringify(a) !== JSON.stringify(b)) problems2.push(`${rel}: ${k.join(".")} ${JSON.stringify(a)}, the record's ${JSON.stringify(b)}`);
        }
        const want = notesOf(record.neighbors);
        if (JSON.stringify(v?.notes ?? null) !== JSON.stringify(want)) problems2.push(`${rel}: notes ${JSON.stringify(v?.notes ?? null)}, the record's changelog neighbour gives ${JSON.stringify(want)}`);
      }
    }
  }
  for (const [name, record] of records) {
    if (tap && !held.has(name)) problems2.push(`catalog/${name}/index.json: no Formula/${name}.rb or Casks/${name}.rb; a card goes with its package file, and a revocation keeps the file with the sign`);
    if (record.profile === "published" && typeof record.tag === "string" && !fs.existsSync(path.join(hroot, name, `${record.tag}.json`))) {
      warnings2.push(`catalog/${name}/index.json: version ${record.tag} has no file ${HISTORY}/${name}/${record.tag}.json; the next publication writes it`);
    }
  }
  for (const [name, { kind, f, text, version }] of held) {
    const at = `${KINDS[kind].dir}/${f}`;
    const record = records.get(name);
    if (isRevoked(text)) {
      if (fs.existsSync(path.join(dir, name)) || fs.existsSync(path.join(hroot, name))) problems2.push(`${at}: revoked, but catalog/${name}/ or ${HISTORY}/${name}/ is still there`);
      continue;
    }
    if (!fs.existsSync(path.join(dir, name))) {
      outOfStep.push(`${at}: no card catalog/${name}/index.json; the project publishes it with brew-action, or describe writes a derived one`);
      continue;
    }
    if (!record) continue;
    if (record.package !== kind) {
      problems2.push(`catalog/${name}/index.json: package ${record.package}, the file is ${at}`);
      continue;
    }
    if (version && record.tag !== `v${version}`) {
      outOfStep.push(`catalog/${name}/index.json: the card is of ${record.tag}, ${at} is at ${version}; publish ${name} v${version} again (its Hubs workflow by hand), or describe writes a derived card of it`);
      continue;
    }
    const facts = cardFacts(text, kind);
    if (!facts.platforms.length) problems2.push(`${at}: ${NO_PLATFORMS}`);
    for (const k of FACTS) {
      if (!isDeepStrictEqual(record[k], facts[k])) problems2.push(`catalog/${name}/index.json: ${k} ${JSON.stringify(record[k] ?? null)}, ${at} says ${JSON.stringify(facts[k])}`);
    }
    const { service } = factsOf(text, kind, name);
    if (record.service !== null !== service) problems2.push(`catalog/${name}/index.json: service ${JSON.stringify(record.service)}, ${at} ${service ? "has" : "has no"} service block`);
  }
  const ownership = path.join(root2, FILE);
  if (!fs.existsSync(ownership)) problems2.push(MISSING);
  else if (!fs.lstatSync(ownership).isFile()) problems2.push(`${FILE}: not a file; ${MISSING}`);
  else {
    const { entries: entries2, problems: grammar } = parseOwnership(fs.readFileSync(ownership, "utf8"), { isName: isPackageName });
    problems2.push(...grammar);
    if (!grammar.length) {
      const unlined = new Set([...owned.keys()].filter((n) => !entries2.has(n)).map(noLine));
      for (const p of checkRecords(entries2, owned)) (unlined.has(p) ? outOfStep : problems2).push(p);
    }
  }
  for (const [files, definition] of [[forVersion, "#BrewVersion"], [forCue, "#BrewRecord"]]) {
    if (!files.length) continue;
    let bin = null;
    try {
      bin = await cue();
    } catch (err) {
      problems2.push(`cue: ${err.message}`);
    }
    if (!bin) continue;
    try {
      const lines = vetFiles2(bin, files, definition);
      if (lines.length) problems2.push(lines.join("\n"));
    } catch (err) {
      if (!(err instanceof CueError)) throw err;
      problems2.push(`cue: ${err.message}`);
    }
  }
  return { count: count2, problems: problems2, warnings: warnings2, outOfStep: lenient ? outOfStep : [] };
}

// scripts/check-tap.mjs
var root = path2.resolve(process.argv[2] ?? ".");
if (!fs2.existsSync(root) || !fs2.statSync(root).isDirectory()) {
  console.error(`${process.argv[2] ?? "."}: no such directory; name the root of the tap`);
  console.log("FAIL 0 record(s), 1 problem(s)");
  process.exit(1);
}
var { count, problems, warnings } = await checkCatalog(root, { cue: () => ensureCue() });
for (const w of warnings) console.error(`warning: ${w}`);
for (const p of problems) console.error(p);
console.log(problems.length ? `FAIL ${count} record(s), ${problems.length} problem(s)` : `OK ${count} record(s)`);
process.exit(problems.length ? 1 : 0);
