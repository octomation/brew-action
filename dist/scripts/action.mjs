#!/usr/bin/env node

// scripts/action.mjs
import { appendFileSync as appendFileSync2, mkdirSync as mkdirSync3, readFileSync as readFileSync5, realpathSync, statSync as statSync4, writeFileSync as writeFileSync4 } from "node:fs";
import { basename as basename2, dirname as dirname3, isAbsolute, resolve as resolve4 } from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";

// scripts/catalog.mjs
import fs from "node:fs";
import path2 from "node:path";
import { isDeepStrictEqual as isDeepStrictEqual2 } from "node:util";

// scripts/package.mjs
var UsageError = class extends Error {
};
var RefusedError = class extends Error {
};
var KINDS = {
  formula: { dir: "Formula", label: "Formula" },
  cask: { dir: "Casks", label: "Cask" }
};
var REPOSITORY = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
var MAX_SIZE = 1024 * 1024;
var packagePath = (kind, name) => `${KINDS[kind].dir}/${name}.rb`;
var otherKind = (kind) => kind === "formula" ? "cask" : "formula";
var NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
var isPackageName = (name) => typeof name === "string" && name.length <= 100 && NAME.test(name);
function checkName(name) {
  if (!isPackageName(name)) {
    throw new UsageError(`name ${JSON.stringify(name)}: kebab-case, at most 100 characters, e.g. maintainer`);
  }
  return name;
}
function className(name) {
  return (name.charAt(0).toUpperCase() + name.slice(1).toLowerCase()).replace(/[-_.\s]([a-zA-Z0-9])/g, (_, c) => c.toUpperCase()).replaceAll("+", "x").replace(/(.)@(\d)/, "$1AT$2");
}
function parseVersion(tag) {
  const m = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(tag || "");
  return m ? m.slice(1).map(BigInt) : null;
}
var isPrerelease = (tag) => /^v\d+\.\d+\.\d+-/.test(tag || "");
function compareVersions(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}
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
function releaseURL(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const parts = u.pathname.split("/").slice(1);
  if (u.protocol !== "https:" || u.hostname !== "github.com" || u.search || u.hash) return null;
  if (parts.length !== 6 || parts[2] !== "releases" || parts[3] !== "download" || parts.some((p) => !p)) return null;
  return { repository: `${parts[0]}/${parts[1]}`, tag: decodeURIComponent(parts[4]), file: decodeURIComponent(parts[5]) };
}
var expand = (url, version) => url.replaceAll("#{version}", version);
function sourcesOf(text) {
  const { urls, versions } = readPackage(text);
  const version = versions.find((v) => v.literal)?.value ?? "";
  return new Set(urls.map((u) => (u.literal ? releaseURL(expand(u.value, version))?.repository.toLowerCase() : null) ?? "elsewhere"));
}
function parseChecksums(text) {
  return new Map([...String(text).matchAll(/^([0-9a-fA-F]{64}) [ *](\S.*?)\s*$/gm)].map((m) => [m[2], m[1].toLowerCase()]));
}
function checkPackage(text, { kind, name, tag, repository, assets = null, checksums = null }) {
  const label = KINDS[kind].label;
  if (typeof text !== "string" || !text.trim()) return [`the ${label} is empty`];
  if (Buffer.byteLength(text) > MAX_SIZE) return [`the ${label} is larger than ${MAX_SIZE / 1024} KiB`];
  if (text.includes("\0")) return [`the ${label} is not text`];
  const p = readPackage(text);
  const errors = [];
  if (p.kind !== kind) {
    if (p.kind) return [`it is a ${KINDS[p.kind].label}, not a ${label}; pass it as ${p.kind}`];
    return [kind === "formula" ? 'no "class <Name> < Formula" line: not a Formula' : 'no "cask "<token>" do" line: not a Cask'];
  }
  if (kind === "formula") {
    const want = className(name);
    if (p.classes.length !== 1) errors.push(`${p.classes.length} Formula classes; a Formula defines one`);
    else if (p.classes[0] !== want) errors.push(`class ${p.classes[0]} does not match the name ${name}: ${packagePath(kind, name)} defines class ${want}`);
  } else if (p.tokens.length !== 1) errors.push(`${p.tokens.length} cask blocks; a Cask has one`);
  else if (p.tokens[0] !== name) errors.push(`cask "${p.tokens[0]}" does not match the name ${name}: ${packagePath(kind, name)} is cask "${name}"`);
  const version = tag.replace(/^v/, "");
  if (!p.versions.length) errors.push(`no version line; it must say version "${version}"`);
  for (const v of p.versions) {
    if (!v.literal) errors.push(`version ${v.value} is not a fixed version; it must say version "${version}"`);
    else if (v.value !== version) errors.push(`version "${v.value}" is not the release ${tag}; it must say version "${version}"`);
  }
  if (!p.urls.length) errors.push("no url: it downloads nothing");
  for (const u of p.urls) {
    if (!u.literal) {
      errors.push(`url ${u.value} is not a string the action can check`);
      continue;
    }
    const url = expand(u.value, version);
    if (url.includes("#{")) {
      errors.push(`url ${u.value} interpolates more than #{version}; spell the rest out`);
      continue;
    }
    const r = releaseURL(url);
    if (!r || r.repository.toLowerCase() !== repository.toLowerCase()) {
      errors.push(`url ${url} does not download from the releases of ${repository}`);
      continue;
    }
    if (r.tag !== tag) {
      errors.push(`url ${url} downloads from the release ${r.tag}, not ${tag}`);
      continue;
    }
    if (assets && !assets.has(r.file)) errors.push(`url ${url}: the release ${tag} has no asset ${r.file}`);
    if (!u.sums.length) {
      errors.push(`url ${url} has no sha256 in its block`);
      continue;
    }
    if (u.sums.length > 1) {
      errors.push(`url ${url} has ${u.sums.length} sha256 lines in its block; give each download a block of its own`);
      continue;
    }
    const [sum] = u.sums;
    if (!sum.literal) {
      if (!p.noCheck) errors.push(`the sha256 of url ${url} is ${sum.value}, not a checksum`);
      continue;
    }
    if (!/^[0-9a-fA-F]{64}$/.test(sum.value)) {
      errors.push(`the sha256 of url ${url} is "${sum.value}", not 64 hex digits`);
      continue;
    }
    if (checksums) {
      const want = checksums.get(r.file);
      if (!want) errors.push(`url ${url}: ${r.file} is not in the checksums of the release ${tag}`);
      else if (want !== sum.value.toLowerCase()) {
        errors.push(`url ${url}: sha256 ${sum.value.toLowerCase()} is not the checksum of ${r.file} in the release ${tag} (${want}); the ${label} was written for other archives`);
      }
    }
  }
  if (p.noCheck) errors.push("sha256 :no_check: every download needs its checksum");
  return errors;
}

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
  let skipped2 = 0;
  let heredoc = null;
  for (const line of lines) {
    const t = line.trim();
    if (heredoc) {
      if (t === heredoc) heredoc = null;
      continue;
    }
    const here = /<<[~-]?(['"]?)([A-Z_]+)\1\s*$/.exec(t);
    if (skipped2) {
      if (/^end\b/.test(t)) skipped2--;
      else if (opens(line)) skipped2++;
      if (here) heredoc = here[2];
      continue;
    }
    if (/^(?:livecheck|resource|patch)\b.*\bdo\s*(\|[^|]*\|)?\s*$/.test(t)) {
      skipped2 = 1;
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
function serviceOf(facts, { serviceUrl = "", serviceOpen = "" } = {}) {
  if (!facts?.service) return null;
  return { url: serviceUrl || facts.address || null, open: serviceOpen || null };
}
function inapplicable(facts, { serviceUrl = "", serviceOpen = "" } = {}) {
  const given = [serviceUrl && "service-url", serviceOpen && "service-open"].filter(Boolean);
  if (!given.length || facts.service) return null;
  const what = facts.package === "cask" ? "a Cask runs no service" : "the Formula has no service block";
  return `${given.join(" and ")}: ${what}; the input does not apply`;
}
function kindAgainstFact(kind, facts) {
  if (!facts || kind === null || kind === void 0 || kind === "template") return null;
  const label = KINDS[facts.package].label;
  if (facts.service && kind !== "service") return `the ${label} runs a service (service do), but the topics declare kind--${kind}`;
  if (!facts.service && kind === "service") return `the topics declare kind--service, but the ${label} has no service block`;
  if (facts.app && kind !== "app") return `the Cask installs an app, but the topics declare kind--${kind}`;
  if (!facts.app && kind === "app") return `the topics declare kind--app, but the ${label} installs no app`;
  return null;
}
function channelWarnings(project, facts, service) {
  const out = [];
  if (!facts) return out;
  if (facts.license !== null && facts.license !== project.license) {
    out.push(`the Formula's license ${facts.license} is not the repository's ${project.license ?? "(none)"}`);
  }
  if (service && service.url === null) out.push("the service has no address: neither the service-url input nor the caveats name http://<name>.localhost:<port>/");
  return out;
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

// scripts/record.mjs
import { isDeepStrictEqual } from "node:util";

// scripts/schema.mjs
import { mkdtempSync as mkdtempSync2, rmSync as rmSync2, writeFileSync as writeFileSync2 } from "node:fs";
import { tmpdir as tmpdir2 } from "node:os";
import { join as join2 } from "node:path";

// node_modules/@octolab/hugs/record-core/contract.mjs
var CONTRACT = 1;

// scripts/schema.mjs
var SCHEMA = schemaDirectory(import.meta.url);
var PACKAGE = schemaFiles(SCHEMA);
async function requireCue(options) {
  try {
    return await ensureCue(options);
  } catch (err) {
    if (err instanceof CueError) throw new RefusedError(err.message);
    throw err;
  }
}
var named = (line) => line.replace(/(?:\.\.\/)+\S*?(?:schema\/hugs|@octolab\/hugs\/schema)\//g, "schema/hugs/");
function vet(cue, value, definition = "#BrewRecord") {
  const dir = mkdtempSync2(join2(tmpdir2(), "brew-record-"));
  try {
    writeFileSync2(join2(dir, "value.json"), value);
    return vetFiles(cue, definition, PACKAGE, ["value.json"], { cwd: dir }).map(named);
  } finally {
    rmSync2(dir, { recursive: true, force: true });
  }
}
function vetFiles2(cue, files, definition = "#BrewRecord") {
  return vetFiles(cue, definition, PACKAGE, files).map(named);
}

// scripts/record.mjs
var ROOT = "catalog";
var RECORD_FILE = "index.json";
var MEDIA = ["thumb.png", "icon.svg"];
var TYPE = "brew";
var SCHEMA_VERSION = CONTRACT;
var isFormer = (record) => record !== null && typeof record === "object" && !Array.isArray(record) && (Object.hasOwn(record, "publisher") || Object.hasOwn(record, "link") || !Object.hasOwn(record, "type"));
var isNewer = (record) => !isFormer(record) && Number.isInteger(record?.schema) && record.schema > SCHEMA_VERSION;
var isCard = (record) => !isFormer(record) && record?.schema === SCHEMA_VERSION && record?.type === TYPE && record?.project !== null && typeof record?.project === "object";
var recordDir = (name) => `${ROOT}/${name}`;
var recordPath = (name) => `${recordDir(name)}/${RECORD_FILE}`;
var releaseTag = (name, tag) => `${name}--v${String(tag).replace(/^v/, "")}`;
var PUBLISHER = "octomation/brew-action";
var publisherOf = (version) => `${PUBLISHER}@v${version}`;
function recordOf({ profile, writtenBy, name, core, pkg, service, facts, neighbors = [] }) {
  const { title, about, description, emoji, url, kind, theme, family, status, archived, fork, upstream, license, ...extensions } = core.project;
  return {
    schema: SCHEMA_VERSION,
    type: TYPE,
    profile,
    repository_id: core.repository_id,
    repository: core.repository,
    tag: core.tag,
    sha: core.sha,
    published_at: core.published_at,
    slogan: core.slogan,
    links: { release: core.links.release },
    written_by: writtenBy,
    project: { name, title, about, description, emoji, url, kind, theme, family, status, archived, fork, upstream, license, ...extensions },
    neighbors,
    package: pkg,
    service: service ? { url: service.url ?? null, open: service.open ?? null } : null,
    platforms: facts.platforms,
    binaries: facts.binaries,
    apps: facts.apps,
    version_command: facts.version_command,
    macos: facts.macos,
    icon: core.icon,
    thumb: core.thumb
  };
}
var asciiJSON = (value) => JSON.stringify(value, null, 2).replace(/[\u0080-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`) + "\n";
var canonical = asciiJSON;
function parseRecord(bytes) {
  if (!bytes) return null;
  try {
    return JSON.parse(Buffer.from(bytes).toString("utf8"));
  } catch {
    return null;
  }
}
var sameRecord = (a, b) => a !== null && b !== null && isDeepStrictEqual(a, b);
var trailers = ({ repository, sha, publisher }) => [`Source: ${repository}@${sha}`, `Publisher: ${publisher}`];
function parseTrailers(message) {
  const text = message ?? "";
  const source = /^Source: ([^@\s]+)@([0-9a-f]{7,40})\s*$/m.exec(text);
  const publisher = /^Publisher: (\S+)\s*$/m.exec(text);
  return { repository: source?.[1] ?? null, sha: source?.[2] ?? null, publisher: publisher?.[1] ?? null };
}

// scripts/history.mjs
var HISTORY = "history";
var historyDir = (name) => `${HISTORY}/${name}`;
var historyPath = (name, tag) => `${historyDir(name)}/${tag}.json`;
var utc = (d) => new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z");
function versionOf({ repositoryId, tag, sha = null, publishedAt = null, slogan: slogan2 = null, release = null, listedAt = null, notes = null, profile, writtenBy, pkg }) {
  return {
    schema: SCHEMA_VERSION,
    type: TYPE,
    profile,
    repository_id: repositoryId,
    tag,
    sha: sha ?? null,
    published_at: publishedAt ?? null,
    listed_at: listedAt ?? null,
    slogan: slogan2 ?? null,
    links: { release: release ?? null },
    notes: notes ?? null,
    written_by: writtenBy,
    package: pkg
  };
}
function notesOf(neighbors) {
  const n = (Array.isArray(neighbors) ? neighbors : []).find((x) => x?.type === "changelog" && typeof x.notes === "string");
  return n ? { url: n.notes, slogan: n.slogan ?? null } : null;
}

// scripts/link.mjs
import { existsSync, readdirSync as readdirSync2, readFileSync } from "node:fs";
import { join as join4 } from "node:path";

// node_modules/@octolab/hugs/record-core/project.mjs
import { constants, closeSync, fstatSync, lstatSync as lstatSync2, openSync, readSync } from "node:fs";
import { join as join3 } from "node:path";

// node_modules/@octolab/hugs/record-core/fields.mjs
var WS = "\\t\\n\\v\\f\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
var RE_WS = new RegExp(`[${WS}]`, "u");
var RE_WS_RUN = new RegExp(`[${WS}]+`, "gu");
var RE_EDGES = new RegExp(`^[${WS}]+|[${WS}]+$`, "gu");
var RE_LETTER_OR_DIGIT = /^[\p{L}\p{N}]$/u;
var RE_ANY_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
var RE_CC = new RegExp("\\p{Cc}", "u");
var RE_NOT_EMOJI = /[\u0000-\u007f\p{L}\p{N}\p{Z}\p{Cc}]/u;
var RE_URL = /^https:\/\/[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?::[0-9]+)?(?:[/?#][A-Za-z0-9._~:/?#@!$&()*+,;=%-]*)?$/;
var KINDS2 = ["cli", "app", "action", "service", "library", "research", "catalog", "template", "site"];
var THEMES = ["agents", "dev-workflow", "knowledge", "productivity", "go-toolkit", "platform"];
var FAMILIES = ["octolab", "tact", "sparkle", "hugs", "lifeos"];
var STATUSES = ["active", "experimental", "legacy"];
var AXIS_VALUE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
var DICTIONARIES = { kind: KINDS2, theme: THEMES, family: FAMILIES, status: STATUSES };
var GENERIC_TITLES = ["tool", "service", "module", "library", "template", "project"];
var DESCRIPTION_MAX = 400;
var trim = (text) => text.replace(RE_EDGES, "");
var collapse = (text) => trim(text.replace(RE_WS_RUN, " "));
var isWhiteSpace = (ch) => RE_WS.test(ch) && ch.length === 1;
var isLetterOrDigit = (ch) => RE_LETTER_OR_DIGIT.test(ch);
var codePoints = (text) => [...text];
var length = (text) => codePoints(text).length;
var asciiLower = (text) => text.replace(/[A-Z]/g, (ch) => ch.toLowerCase());
function isLine(text) {
  if (typeof text !== "string" || text === "") return false;
  if (text.includes("  ")) return false;
  for (const ch of text) if (isWhiteSpace(ch) && ch !== " " || RE_CC.test(ch)) return false;
  return !isWhiteSpace(text[0]) && !isWhiteSpace(text[text.length - 1]);
}
var isUrl = (text) => RE_URL.test(text);
function note(field, klass, code4, detail) {
  const item2 = { field, class: klass, code: code4 };
  if (detail !== void 0) item2.detail = detail;
  return item2;
}
var warning = (field, code4, detail) => note(field, "warning", code4, detail);
var formError = (field, code4, detail) => note(field, "form-error", code4, detail);
function isEmoji(token) {
  const n = length(token);
  return n >= 1 && n <= 8 && !RE_NOT_EMOJI.test(token);
}
function firstToken(text) {
  const found = RE_WS.exec(text);
  return found === null ? [text, text.length] : [text.slice(0, found.index), found.index];
}
function describe(description) {
  const text = trim(description ?? "");
  if (text === "") {
    return { emoji: null, about: null, diagnostics: [warning("project.emoji", "no-emoji"), warning("project.about", "no-description")] };
  }
  const diagnostics = [];
  const [token, end] = firstToken(text);
  let emoji = null;
  let rest = text;
  if (isEmoji(token) && end < text.length) {
    emoji = token;
    rest = text.slice(end);
  } else {
    diagnostics.push(warning("project.emoji", "no-emoji"));
  }
  let about = collapse(rest);
  if (!isLine(about)) {
    about = null;
    diagnostics.push(warning("project.about", "not-a-line"));
  }
  return { emoji, about, diagnostics };
}
function homepage(value) {
  const text = trim(value ?? "");
  if (text === "") return { url: null, diagnostics: [] };
  if (isUrl(text)) return { url: text, diagnostics: [] };
  return { url: null, diagnostics: [warning("project.url", "invalid-homepage")] };
}
function licenseId(license) {
  const spdx = license?.spdx_id;
  return spdx === void 0 || spdx === null || spdx === "NOASSERTION" ? null : spdx;
}
function axes(topics, isTemplate) {
  const diagnostics = [];
  const one = (axis) => {
    const start = `${axis}--`;
    const values = (Array.isArray(topics) ? topics : []).filter((topic) => typeof topic === "string" && topic.startsWith(start)).map((topic) => topic.slice(start.length));
    const field = `project.${axis}`;
    if (values.length > 1) {
      diagnostics.push(formError(field, "multiple-values", values.join(", ")));
      return [null, values.length];
    }
    if (values.length === 1) {
      const value = values[0];
      if (value === "") {
        diagnostics.push(formError(field, "empty-value"));
        return [null, 1];
      }
      if (!AXIS_VALUE.test(value)) {
        diagnostics.push(formError(field, "invalid-value", value));
        return [null, 1];
      }
      if (axis === "status" && value === "archived") {
        diagnostics.push(formError(field, "archived-is-a-flag"));
        return [null, 1];
      }
    }
    return [values.length ? values[0] : null, values.length];
  };
  let [kind, count] = one("kind");
  if (count === 0) {
    if (isTemplate) kind = "template";
    else diagnostics.push(warning("project.kind", "no-declaration"));
  } else if (kind === "template" && !isTemplate) {
    diagnostics.push(formError("project.kind", "template-without-flag"));
    kind = null;
  } else if (kind !== null && kind !== "template" && isTemplate) {
    diagnostics.push(formError("project.kind", "kind-against-template-flag", kind));
    kind = null;
  }
  const [theme, themes] = one("theme");
  if (themes === 0) diagnostics.push(warning("project.theme", "no-declaration"));
  const [family] = one("family");
  let [status, statuses] = one("status");
  if (statuses === 0) status = "active";
  return { kind, theme, family, status, diagnostics };
}
var S = "[\\t\\n\\f\\r ]";
var NS = "[^\\t\\n\\f\\r ]";
function names(list, loneLower = false) {
  return list.map((name) => loneLower && name.length === 1 ? name : name.replace(/[a-z]/g, (ch) => `[${ch}${ch.toUpperCase()}]`)).join("|");
}
var RE_FENCE = /^(`{3,})[^`]*$|^(~{3,})/;
var RE_HEADING = /^#[ \t]+([^\n]*)$/;
var RE_ONLY_HASHES = /^#+$/;
var RE_CLOSING_HASHES = /[ \t]#+$/;
var RE_SCOPE_END = /^#{1,6}(?:[ \t]|$)/;
var RE_SETEXT = /^(?:=+|-+)[ \t]*$/;
var RE_IMAGE = /!\[[^\]]*\](?:\([^()]*(?:\([^()]*\)[^()]*)*\)|\[[^\]]*\])?/g;
var RE_FOOTNOTE = /\[\^[^\]]*\]/g;
var RE_LINK = /\[([^[\]]*)\](?:\([^()]*(?:\([^()]*\)[^()]*)*\)|\[[^\]]*\])/g;
var RE_LINK_ANY = new RegExp(RE_LINK.source);
var RE_AUTOLINK = /<(https?:\/\/[^\t\n\f\r <>]*)>/g;
var RE_COMMENT = /<!--[^]*?-->/g;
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
var RE_BLOCK_LIST = /^(?:[-*+]|[0-9]{1,9}[.)])(?:[ \t]|$)/;
var RE_BLOCK_TABLE = /^[-|: \t]+$/;
var RE_BLOCK_DEFINITION = new RegExp(`^\\[[^\\]]+\\]:[ \\t]*${NS}`);
var s3 = (text) => text.replace(/^ {0,3}/, "");
var isQuote = (line) => s3(line).startsWith(">");
function unwrap(line) {
  let text = s3(line);
  if (!text.startsWith(">")) return text;
  while (text.startsWith(">")) {
    text = text.slice(1);
    if (text.startsWith(" ")) text = text.slice(1);
  }
  return s3(text);
}
var isIndented = (line) => !isQuote(line) && (line.startsWith("    ") || line.startsWith("	"));
var isEmpty = (line) => trim(line) === "";
function codeAndComments(lines, plain2) {
  const code4 = lines.map(() => false);
  const comment = lines.map(() => false);
  let i = 0;
  while (i < lines.length) {
    const fence = RE_FENCE.exec(plain2[i]);
    if (fence) {
      const mark = fence[1] ?? fence[2];
      const closing = new RegExp(`^${mark[0]}{${mark.length},}[${WS}]*$`, "u");
      code4[i++] = true;
      while (i < lines.length) {
        code4[i++] = true;
        if (closing.test(plain2[i - 1])) break;
      }
    } else if (s3(lines[i]).startsWith("<!--")) {
      while (i < lines.length) {
        comment[i++] = true;
        if (lines[i - 1].includes("-->")) break;
      }
    } else {
      i++;
    }
  }
  return { code: code4, comment };
}
function entity(match, body) {
  if (body[0] !== "#") return ENTITIES[body];
  const hex = body[1] === "x" || body[1] === "X";
  const n = hex ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
  if (!(n <= 1114111) || n >= 55296 && n <= 57343) return match;
  return String.fromCodePoint(n);
}
function emphasis(text) {
  const chars = codePoints(text);
  let out = "";
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch === "*" || ch === "_") {
      const before2 = i > 0 ? chars[i - 1] : " ";
      const after = i + 1 < chars.length ? chars[i + 1] : " ";
      if (ch === "*" && (!isWhiteSpace(before2) || !isWhiteSpace(after))) continue;
      if (ch === "_" && !(isLetterOrDigit(before2) && isLetterOrDigit(after))) continue;
    }
    out += ch;
  }
  return out;
}
function clean(input2) {
  let text = input2.replace(RE_IMAGE, "");
  text = text.replace(RE_FOOTNOTE, "");
  while (RE_LINK_ANY.test(text)) text = text.replace(RE_LINK, "$1");
  text = text.replace(RE_AUTOLINK, "$1");
  text = text.replace(RE_COMMENT, "");
  text = text.replace(RE_ELEMENT, "");
  text = text.replace(RE_TAG, "");
  text = text.replace(RE_ENTITY, entity);
  text = text.replaceAll("`", "").replaceAll("~~", "");
  text = emphasis(text);
  return collapse(text);
}
function emphasized(glue) {
  for (const marker of ["**", "__", "*", "_"]) {
    if (glue.startsWith(marker) && glue.endsWith(marker)) {
      return length(glue) > 2 * marker.length && !glue.slice(marker.length, -marker.length).includes(marker);
    }
  }
  return false;
}
var underlined = (block) => block.slice(1).some((line) => RE_SETEXT.test(s3(line)));
function skipped(block) {
  const first = s3(block[0]);
  const glue = trim(block.join(" "));
  return isIndented(block[0]) || RE_BLOCK_HTML.test(first) || RE_BLOCK_LIST.test(first) || first.startsWith("|") || block.length > 1 && RE_BLOCK_TABLE.test(s3(block[1])) || block.every((line) => RE_BLOCK_DEFINITION.test(s3(line))) || emphasized(glue) || !RE_ANY_LETTER_OR_DIGIT.test(clean(glue));
}
function decodeReadme(data) {
  const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(data);
  return (text.startsWith("\uFEFF") ? text.slice(1) : text).replace(/\r\n?/g, "\n");
}
function readme(text) {
  if (text === null || text === void 0) {
    return { title: null, description: null, diagnostics: [warning("project.title", "no-readme"), warning("project.description", "no-readme")] };
  }
  const lines = text.split("\n");
  const plain2 = lines.map(unwrap);
  const { code: code4, comment } = codeAndComments(lines, plain2);
  const prose = (i) => !code4[i] && !comment[i];
  let heading = -1;
  let headingText = null;
  for (let i = 0; i < lines.length; i++) {
    const match = prose(i) ? RE_HEADING.exec(plain2[i]) : null;
    if (!match) continue;
    const candidate = trim(match[1]);
    headingText = RE_ONLY_HASHES.test(candidate) ? "" : trim(candidate.replace(RE_CLOSING_HASHES, ""));
    heading = i;
    break;
  }
  if (heading < 0) {
    return { title: null, description: null, diagnostics: [warning("project.title", "no-heading"), warning("project.description", "no-heading")] };
  }
  const diagnostics = [];
  let title = clean(headingText);
  const [token, end] = firstToken(title);
  if (isEmoji(token)) title = trim(title.slice(end));
  if (title === "") {
    title = null;
    diagnostics.push(warning("project.title", "empty-heading"));
  } else if (GENERIC_TITLES.includes(asciiLower(title))) {
    title = null;
    diagnostics.push(warning("project.title", "generic-title"));
  } else if (!isLine(title)) {
    title = null;
    diagnostics.push(warning("project.title", "not-a-line"));
  }
  const blocks = [];
  let current = [];
  for (let i = heading + 1; i < lines.length; i++) {
    if (prose(i) && RE_SCOPE_END.test(plain2[i])) break;
    if (!prose(i) || isEmpty(lines[i]) || isQuote(lines[i])) {
      if (current.length) blocks.push(current);
      current = [];
      continue;
    }
    current.push(lines[i]);
  }
  if (current.length) blocks.push(current);
  let description = null;
  let reason = warning("project.description", "no-paragraph");
  for (const block of blocks) {
    if (underlined(block)) break;
    if (skipped(block)) continue;
    description = clean(trim(block.join(" ")));
    const n = length(description);
    if (n > DESCRIPTION_MAX) {
      reason = warning("project.description", "too-long", `${n} characters`);
      description = null;
    } else if (!isLine(description)) {
      reason = warning("project.description", "not-a-line");
      description = null;
    }
    break;
  }
  if (description === null) diagnostics.push(reason);
  return { title, description, diagnostics };
}

// node_modules/@octolab/hugs/record-core/guides.mjs
var file = ".github/hugs.json";
var limit = 4096;
var DeclarationError = class extends Error {
  constructor(field, message) {
    super(message);
    this.name = "DeclarationError";
    this.field = field;
  }
};
var refuse = (reason) => {
  throw new DeclarationError("project.guides", `${file}: ${reason}`);
};
var path = /^[A-Za-z0-9_~-][A-Za-z0-9._~-]*(\/[A-Za-z0-9_~-][A-Za-z0-9._~-]*)*\/?$/;
var plain = (value) => value && typeof value === "object" && !Array.isArray(value);
function directory(url) {
  if (typeof url !== "string" || !isUrl(url) || !URL.canParse(url)) refuse("project.guides needs a valid project.url (HTTPS)");
  const base2 = new URL(url);
  base2.search = base2.hash = "";
  if (!base2.pathname.endsWith("/")) base2.pathname += "/";
  return base2;
}
function resolveGuides({ url, guides }) {
  const base2 = directory(url);
  if (!plain(guides) || !Object.keys(guides).length) refuse("expected human and/or agent guide paths");
  return Object.fromEntries(Object.entries(guides).map(([key, value]) => {
    if (!["human", "agent"].includes(key) || typeof value !== "string" || !path.test(value)) refuse("expected simple relative human and/or agent guide paths");
    return [key, new URL(value, base2).href];
  }));
}
function additions(project, topics = [], bytes) {
  const fields = {};
  const series = (topics ?? []).filter((t) => t.startsWith("series--")).map((t) => t.slice(8));
  if (series.length) {
    if (series.length !== 1 || !AXIS_VALUE.test(series[0]) || !project.family || !AXIS_VALUE.test(project.family))
      throw new DeclarationError("project.series", "project.series needs one series--<slug> and one family--<slug> topic");
    fields.series = series[0];
  }
  if (bytes !== void 0) {
    const shared = typeof SharedArrayBuffer !== "undefined" && bytes instanceof SharedArrayBuffer;
    if (!ArrayBuffer.isView(bytes) && !(bytes instanceof ArrayBuffer) && !shared) {
      throw new TypeError("guideFile must contain bytes");
    }
    if (bytes.byteLength > limit) refuse("over 4096 bytes");
    let config;
    try {
      config = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
      refuse("invalid UTF-8 JSON");
    }
    if (!plain(config) || Object.keys(config).join() !== "guides") refuse("expected only guides");
    resolveGuides({ ...project, guides: config.guides });
    fields.guides = config.guides;
  }
  return fields;
}

// node_modules/@octolab/hugs/record-core/project.mjs
function workingGuide(root) {
  const parent = join3(root, ".github");
  const stat = lstatSync2(parent, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isDirectory()) refuse("expected a regular .github directory");
  const entry = lstatSync2(join3(root, file), { throwIfNoEntry: false });
  if (!entry) return;
  if (!entry.isFile() || entry.size > limit) refuse("expected a regular file up to 4096 bytes");
  const fd = openSync(join3(root, file), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const actual = fstatSync(fd);
    if (!actual.isFile() || actual.ino !== entry.ino || actual.dev !== entry.dev) refuse("file changed");
    const buf = Buffer.alloc(limit + 1);
    let n = 0;
    while (n < buf.length) {
      const read = readSync(fd, buf, n, buf.length - n);
      if (!read) break;
      n += read;
    }
    return buf.subarray(0, n);
  } finally {
    closeSync(fd);
  }
}
var oid = /^[a-f0-9]{40}$/;
async function remoteGuide(rest, repository, commit) {
  if (!oid.test(commit)) refuse("expected a commit SHA");
  const get = (suffix) => rest("GET", `/repos/${repository}/git/${suffix}`);
  let ref = commit;
  for (const name of file.split("/")) {
    const tree = await get(`trees/${ref}`);
    if (tree?.truncated !== false || !Array.isArray(tree.tree)) refuse("cannot verify tree");
    const entry = tree.tree.find((e) => e.path === name);
    if (!entry) return;
    if (!oid.test(entry.sha)) refuse("missing object ID");
    ref = entry.sha;
    if (name === ".github") {
      if (entry.mode !== "040000" || entry.type !== "tree") refuse("expected a .github tree");
    } else if (!/^100(644|755)$/.test(entry.mode) || entry.type !== "blob" || !Number.isInteger(entry.size) || entry.size < 0 || entry.size > limit) {
      refuse("expected a regular file up to 4096 bytes");
    } else {
      const blob = await get(`blobs/${ref}`);
      if (blob?.sha !== ref || blob.encoding !== "base64" || typeof blob.content !== "string") refuse("cannot verify blob");
      const bytes = Buffer.from(blob.content, "base64");
      if (bytes.length !== entry.size) refuse("wrong blob size");
      return bytes;
    }
  }
}

// node_modules/@octolab/hugs/record-core/index.mjs
function projectCard(repo, { readme: input2, guideFile, previewGuide } = {}) {
  if (guideFile !== void 0 && previewGuide !== void 0) {
    throw new TypeError("pass either guideFile or previewGuide");
  }
  if (previewGuide !== void 0 && typeof previewGuide !== "function") {
    throw new TypeError("previewGuide must be a function");
  }
  const { diagnostics: topicNotes, ...topics } = axes(repo.topics, Boolean(repo.is_template));
  const { diagnostics: descriptionNotes, ...description } = describe(repo.description);
  const { diagnostics: siteNotes, url } = homepage(repo.homepage);
  const text = input2 == null || typeof input2 === "string" ? input2 : decodeReadme(input2);
  const { diagnostics: readmeNotes, ...document } = readme(text);
  const project = { ...topics, ...description, ...document, url, license: licenseId(repo.license) };
  const diagnostics = [...topicNotes, ...descriptionNotes, ...siteNotes, ...readmeNotes];
  if (previewGuide) {
    try {
      Object.assign(project, additions(project, repo.topics, previewGuide()));
    } catch (error) {
      if (!(error instanceof DeclarationError)) throw error;
      diagnostics.push(formError(error.field, "invalid-declaration", error.message));
    }
  } else {
    Object.assign(project, additions(project, repo.topics, guideFile));
  }
  return { project, diagnostics };
}

// scripts/core.mjs
var FILES = { readme: "README.md", thumb: "docs/public/thumb.png", icon: "docs/public/icon.svg" };
function flags(repo) {
  const fork = repo?.fork === true;
  const parent = repo?.parent?.full_name;
  const upstream = fork && typeof parent === "string" && parent ? parent : null;
  return { archived: repo?.archived === true, fork, upstream };
}
function slogan(tag, name) {
  const none = { slogan: null, diagnostics: [warning("slogan", "no-slogan")] };
  if (typeof tag !== "string" || typeof name !== "string") return none;
  const head = `${tag} \u2014 `;
  const n = trim(name);
  if (!n.startsWith(head)) return none;
  let text = n.slice(head.length);
  if (text.endsWith(".") && !text.endsWith("..")) text = text.slice(0, -1);
  const len = length(text);
  if (!isLine(text) || len < 1 || len > 48) return none;
  return { slogan: text, diagnostics: [] };
}
function releaseUrl(repository, tag) {
  let out = "";
  for (const b of new TextEncoder().encode(tag)) {
    const c = String.fromCharCode(b);
    out += /[A-Za-z0-9._~\-/]/.test(c) ? c : `%${b.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return `https://github.com/${repository}/releases/tag/${out}`;
}
var RFC3339 = /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?([Zz]|[+-]\d{2}:\d{2})$/;
function utcSeconds(value) {
  const m = RFC3339.exec(value ?? "");
  if (!m) throw new Error(`published_at is not RFC 3339: ${value}`);
  const [, y, mo, d, h, mi, s, zone] = m;
  let ms = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
  if (zone !== "Z" && zone !== "z") {
    const sign = zone[0] === "-" ? -1 : 1;
    ms -= sign * (+zone.slice(1, 3) * 60 + +zone.slice(4, 6)) * 6e4;
  }
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
}
function releaseFields(repository, release) {
  if (release === null || release === void 0) {
    return { tag: null, sha: null, published_at: null, slogan: null, links: { release: null }, diagnostics: [] };
  }
  const tag = release.tag_name;
  const sha = release.sha ?? null;
  if (release.published_at === null || release.published_at === void 0) {
    return {
      tag,
      sha,
      published_at: null,
      slogan: null,
      links: { release: null },
      diagnostics: [warning("published_at", "no-release")]
    };
  }
  const s = slogan(tag, release.name ?? null);
  return {
    tag,
    sha,
    published_at: utcSeconds(release.published_at),
    slogan: s.slogan,
    links: { release: releaseUrl(repository, tag) },
    diagnostics: s.diagnostics
  };
}
function unknownAxes(project) {
  return Object.keys(DICTIONARIES).filter((a) => typeof project?.[a] === "string" && !DICTIONARIES[a].includes(project[a])).map((a) => ({ axis: a, value: project[a] }));
}
var PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
var THUMB_SIZES = ["2400x1260", "1200x630"];
var THUMB_MAX = 2097152;
var ICON_MAX = 65536;
function thumb(bytes) {
  if (bytes === null || bytes === void 0) return { thumb: null, diagnostics: [warning("thumb", "no-file")] };
  const b = bytes;
  const bad = (code4, detail) => ({ thumb: null, diagnostics: [formError("thumb", code4, detail)] });
  if (b.length > THUMB_MAX) return bad("too-large", `${b.length} bytes`);
  if (b.length < 24 || PNG_SIGNATURE.some((v, i) => b[i] !== v)) return bad("not-png");
  if (String.fromCharCode(b[12], b[13], b[14], b[15]) !== "IHDR") return bad("not-png");
  const u32 = (o) => (b[o] << 24 | b[o + 1] << 16 | b[o + 2] << 8 | b[o + 3]) >>> 0;
  const size = `${u32(16)}x${u32(20)}`;
  if (!THUMB_SIZES.includes(size)) return bad("wrong-size", size);
  return { thumb: "thumb.png", diagnostics: [] };
}
var Refused = class extends Error {
  constructor(code4, detail) {
    super(detail === void 0 ? code4 : `${code4}: ${detail}`);
    this.code = code4;
    this.detail = detail;
  }
};
var refuse2 = (code4, detail) => {
  throw new Refused(code4, detail);
};
var NAME_START = "A-Z_a-z:\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD\\u{10000}-\\u{EFFFF}";
var NAME_CHAR = `${NAME_START}\\-.0-9\\u00B7\\u0300-\\u036F\\u203F-\\u2040`;
var NAME2 = new RegExp(`[${NAME_START}][${NAME_CHAR}]*`, "uy");
var XML_S = /[ \t\r\n]*/y;
var BAD_CHAR = /[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/u;
var XML_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function isXmlChar(cp) {
  return cp === 9 || cp === 10 || cp === 13 || cp >= 32 && cp <= 55295 || cp >= 57344 && cp <= 65533 || cp >= 65536 && cp <= 1114111;
}
function parseXml(src, visit) {
  let i = 0;
  const notXml = (why) => refuse2("not-xml", why);
  const startsWith = (s) => src.startsWith(s, i);
  const skipS = () => {
    XML_S.lastIndex = i;
    XML_S.exec(src);
    const moved = XML_S.lastIndex > i;
    i = XML_S.lastIndex;
    return moved;
  };
  const name = () => {
    NAME2.lastIndex = i;
    const m = NAME2.exec(src);
    if (!m) notXml(`a name expected at ${i}`);
    i = NAME2.lastIndex;
    return m[0];
  };
  const reference = () => {
    const end = src.indexOf(";", i);
    if (end < 0) notXml("an unterminated reference");
    const body = src.slice(i + 1, end);
    i = end + 1;
    let m;
    if ((m = /^#([0-9]+)$/.exec(body)) || (m = /^#x([0-9A-Fa-f]+)$/.exec(body))) {
      const digits = m[1].replace(/^0+(?=.)/, "");
      const cp = digits.length > 8 ? -1 : parseInt(digits, body[1] === "x" ? 16 : 10);
      if (!isXmlChar(cp)) notXml(`a reference to a character that is not allowed: &${body};`);
      return String.fromCodePoint(cp);
    }
    if (Object.hasOwn(XML_ENTITIES, body)) return XML_ENTITIES[body];
    return notXml(`an undeclared entity: &${body};`);
  };
  const comment = () => {
    const end = src.indexOf("-->", i + 4);
    if (end < 0) notXml("an unterminated comment");
    const body = src.slice(i + 4, end);
    if (body.includes("--") || body.endsWith("-")) notXml("-- inside a comment");
    i = end + 3;
  };
  const pi = () => {
    i += 2;
    const target = name();
    if (asciiLower(target) === "xml") notXml("an XML declaration out of place");
    if (!skipS() && !startsWith("?>")) notXml("a malformed processing instruction");
    const end = src.indexOf("?>", i);
    if (end < 0) notXml("an unterminated processing instruction");
    i = end + 2;
    refuse2("processing-instruction", target);
  };
  const misc = () => {
    for (; ; ) {
      skipS();
      if (startsWith("<!--")) comment();
      else if (startsWith("<?")) pi();
      else return;
    }
  };
  if (/^<\?xml[ \t\r\n]/.test(src)) {
    const end = src.indexOf("?>");
    if (end < 0) notXml("an unterminated XML declaration");
    const decl = src.slice(5, end);
    const m = /^[ \t\r\n]+version[ \t\r\n]*=[ \t\r\n]*(?:"([^"]*)"|'([^']*)')(?:[ \t\r\n]+encoding[ \t\r\n]*=[ \t\r\n]*(?:"([A-Za-z][A-Za-z0-9._-]*)"|'([A-Za-z][A-Za-z0-9._-]*)'))?(?:[ \t\r\n]+standalone[ \t\r\n]*=[ \t\r\n]*(?:"(?:yes|no)"|'(?:yes|no)'))?[ \t\r\n]*$/.exec(decl);
    if (!m) notXml("a malformed XML declaration");
    const version = m[1] ?? m[2];
    if (version !== "1.0") refuse2("xml-version", version);
    const encoding = m[3] ?? m[4];
    if (encoding !== void 0 && asciiLower(encoding) !== "utf-8") refuse2("not-utf-8", `encoding ${encoding}`);
    i = end + 2;
  }
  misc();
  if (startsWith("<!DOCTYPE")) refuse2("doctype");
  if (!startsWith("<") || startsWith("<!") || startsWith("</")) notXml("no root element");
  const stack = [];
  const resolve5 = (qname, scopes, isAttr) => {
    const parts = qname.split(":");
    if (parts.length > 2 || parts.some((p) => p === "")) notXml(`not a qualified name: ${qname}`);
    if (parts.length === 1) return { prefix: null, local: qname };
    const [prefix, local] = parts;
    if (prefix === "xml" || isAttr && prefix === "xmlns") return { prefix, local };
    if (prefix === "xmlns") notXml(`the element prefix xmlns: ${qname}`);
    if (!scopes.some((s) => s.has(prefix))) refuse2("undeclared-prefix", prefix);
    return { prefix, local };
  };
  let text = "";
  const flushText = () => {
    if (text !== "") visit.text(text, stack.length);
    text = "";
  };
  let done = false;
  while (!done) {
    if (i >= src.length) notXml("an unclosed element");
    if (startsWith("</")) {
      flushText();
      i += 2;
      const qname = name();
      skipS();
      if (!startsWith(">")) notXml("a malformed end tag");
      i++;
      const open = stack.pop();
      if (!open || open.qname !== qname) notXml(`mismatched end tag </${qname}>`);
      visit.end(open);
      if (stack.length === 0) done = true;
    } else if (startsWith("<!--")) {
      if (stack.length === 0) notXml("content before the root");
      flushText();
      comment();
    } else if (startsWith("<![CDATA[")) {
      if (stack.length === 0) notXml("content before the root");
      const end = src.indexOf("]]>", i + 9);
      if (end < 0) notXml("an unterminated CDATA section");
      text += src.slice(i + 9, end);
      i = end + 3;
    } else if (startsWith("<?")) {
      flushText();
      pi();
    } else if (startsWith("<!")) {
      notXml("a declaration inside the document");
    } else if (startsWith("<")) {
      flushText();
      i++;
      const qname = name();
      const attrs = [];
      for (; ; ) {
        const spaced = skipS();
        if (startsWith("/>") || startsWith(">")) break;
        if (!spaced) notXml("attributes must be separated by white space");
        const an = name();
        skipS();
        if (!startsWith("=")) notXml(`no value for the attribute ${an}`);
        i++;
        skipS();
        const q = src[i];
        if (q !== '"' && q !== "'") notXml(`an unquoted value of ${an}`);
        i++;
        let value = "";
        for (; ; ) {
          if (i >= src.length) notXml("an unterminated attribute value");
          const ch = src[i];
          if (ch === q) {
            i++;
            break;
          }
          if (ch === "<") notXml(`< in the value of ${an}`);
          if (ch === "&") value += reference();
          else {
            value += ch === "	" || ch === "\n" || ch === "\r" ? " " : ch;
            i++;
          }
        }
        if (attrs.some((a) => a.qname === an)) notXml(`a duplicate attribute ${an}`);
        attrs.push({ qname: an, value });
      }
      const selfClosing = startsWith("/>");
      i += selfClosing ? 2 : 1;
      const ns = /* @__PURE__ */ new Map();
      for (const a of attrs) {
        if (a.qname === "xmlns") ns.set("", a.value);
        else if (a.qname.startsWith("xmlns:")) {
          if (a.value === "") notXml(`an empty namespace for ${a.qname}`);
          ns.set(a.qname.slice(6), a.value);
        }
      }
      const scopes = [...stack.map((e) => e.ns), ns];
      const el = { qname, ns, ...resolve5(qname, scopes, false), depth: stack.length };
      for (const a of attrs) Object.assign(a, resolve5(a.qname, scopes, true));
      visit.start(el, attrs);
      if (selfClosing) {
        visit.end(el);
        if (stack.length === 0) done = true;
      } else stack.push(el);
    } else if (src[i] === "&") {
      if (stack.length === 0) notXml("content before the root");
      text += reference();
    } else {
      if (stack.length === 0) notXml("text outside the root");
      const next = src.slice(i).search(/[<&]/);
      const chunk = next < 0 ? src.slice(i) : src.slice(i, i + next);
      if (chunk.includes("]]>")) notXml("]]> in text");
      text += chunk;
      i += chunk.length;
    }
  }
  misc();
  if (i < src.length) notXml("content after the root element");
}
function checkCss(value, where) {
  const lower = asciiLower(value);
  for (let at = lower.indexOf("url("); at >= 0; at = lower.indexOf("url(", at + 1)) {
    if (!/^ *['"]? *#/.test(lower.slice(at + 4))) refuse2("external-reference", where);
  }
  if (lower.includes("@import")) refuse2("css-import", where);
  if (lower.includes("image-set(")) refuse2("image-set", where);
}
function checkIcon(bytes) {
  if (bytes.length > ICON_MAX) refuse2("too-large", `${bytes.length} bytes`);
  let src;
  try {
    src = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    refuse2("not-utf-8", "bytes");
  }
  if (src.startsWith("\uFEFF")) src = src.slice(1);
  if (BAD_CHAR.test(src)) refuse2("not-xml", "a character outside XML 1.0");
  let root = null;
  const styles = [];
  parseXml(src, {
    start(el, attrs) {
      const local = asciiLower(el.local);
      if (root === null) {
        root = local;
        if (local !== "svg") refuse2("root-not-svg", local);
      }
      for (const a of attrs) {
        const name = asciiLower(a.local);
        if (name.startsWith("on")) refuse2("event-attribute", name);
      }
      if (local === "script" || local === "foreignobject") refuse2("forbidden-element", local);
      for (const a of attrs) {
        const name = asciiLower(a.local);
        if ((name === "href" || name === "src") && !a.value.startsWith("#")) refuse2("external-reference", a.qname);
        if (name === "attributename" && (a.value === "href" || a.value.endsWith(":href"))) refuse2("animated-href", a.value);
        checkCss(a.value, `attribute ${a.local}`);
        if (a.prefix === null && a.value.includes("\\")) refuse2("backslash", `attribute ${a.local}`);
      }
      styles.push(local === "style" ? { text: "" } : null);
    },
    end() {
      const style = styles.pop();
      if (style) {
        checkCss(style.text, "style element");
        if (style.text.includes("\\")) refuse2("backslash", "style element");
      }
    },
    text(t) {
      for (const s of styles) if (s) s.text += t;
    }
  });
}
function icon(bytes) {
  if (bytes === null || bytes === void 0) return { icon: null, diagnostics: [warning("icon", "no-file")] };
  try {
    checkIcon(bytes);
  } catch (err) {
    if (!(err instanceof Refused)) throw err;
    return { icon: null, diagnostics: [formError("icon", err.code, err.detail)] };
  }
  return { icon: "icon.svg", diagnostics: [] };
}
function coreOf({ repo, guideFile, previewGuide, release = null, readme: readmeFile = null, thumb: thumbFile = null, icon: iconFile = null }) {
  const rel = releaseFields(repo.full_name, release);
  const { project, diagnostics: notes } = projectCard({ ...repo, is_template: repo.is_template === true }, { readme: readmeFile, guideFile, previewGuide });
  const { title, about, description, emoji, url, kind, theme, family, status, license, series, guides } = project;
  const t = thumb(thumbFile);
  const ic = icon(iconFile);
  const core = {
    repository_id: repo.id,
    repository: repo.full_name,
    tag: rel.tag,
    sha: rel.sha,
    published_at: rel.published_at,
    slogan: rel.slogan,
    links: { release: rel.links.release },
    project: {
      title,
      about,
      description,
      emoji,
      url,
      kind,
      theme,
      family,
      status,
      ...flags(repo),
      license,
      ...series !== void 0 && { series },
      ...guides !== void 0 && { guides }
    },
    thumb: t.thumb,
    icon: ic.icon
  };
  const diagnostics = [
    ...notes.filter((d) => d.code !== "invalid-declaration"),
    ...t.diagnostics,
    ...ic.diagnostics,
    ...rel.diagnostics,
    ...notes.filter((d) => d.code === "invalid-declaration")
  ];
  return { core, diagnostics };
}

// scripts/github.mjs
var APIError = class extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
};
var TRANSIENT = /* @__PURE__ */ new Set([500, 502, 503, 504]);
var sleep = (ms) => new Promise((resolve5) => setTimeout(resolve5, ms));
var encodePath = (p) => p.split("/").map(encodeURIComponent).join("/");
function client(token, { env = process.env, wait = sleep } = {}) {
  const api = (env.GITHUB_API_URL || "https://api.github.com").replace(/\/$/, "");
  const graphqlURL = env.GITHUB_GRAPHQL_URL || `${api}/graphql`;
  const headers = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "octomation-brew-action",
    ...token ? { Authorization: `Bearer ${token}` } : {}
  };
  const send = async (url, init) => {
    const retry = init.method === "GET";
    for (let attempt = 1; ; attempt++) {
      let res;
      try {
        res = await fetch(url, { ...init, signal: AbortSignal.timeout(6e4) });
      } catch (err) {
        if (!retry || attempt >= 3) throw new APIError(`${init.method} ${url}: ${err.message}`, 0);
        await wait(1e3 * attempt);
        continue;
      }
      if (retry && TRANSIENT.has(res.status) && attempt < 3) {
        await wait(1e3 * attempt);
        continue;
      }
      return res;
    }
  };
  const rest = async (method, path3, body) => {
    const res = await send(`${api}${path3}`, {
      method,
      headers: body ? { ...headers, "Content-Type": "application/json" } : headers,
      body: body ? JSON.stringify(body) : void 0
    });
    if (res.status === 404 && method === "GET") return null;
    const text = await res.text();
    if (!res.ok) throw new APIError(`${method} ${path3}: ${res.status} ${text.slice(0, 500)}`, res.status, text);
    return text ? JSON.parse(text) : null;
  };
  const graphql = async (query, variables) => {
    const res = await send(graphqlURL, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables })
    });
    const text = await res.text();
    let json2;
    try {
      json2 = JSON.parse(text);
    } catch {
      throw new APIError(`graphql: ${res.status} ${text.slice(0, 500)}`, res.status, text);
    }
    if (!res.ok || json2.errors) {
      const err = new APIError(`graphql: ${res.status} ${JSON.stringify(json2.errors || json2).slice(0, 1e3)}`, res.status, text);
      err.graphql = json2.errors || [];
      throw err;
    }
    return json2.data;
  };
  const asset = async (path3) => {
    const res = await send(`${api}${path3}`, { method: "GET", headers: { ...headers, Accept: "application/octet-stream" }, redirect: "manual" });
    if (res.status === 404) return null;
    let body = res;
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) throw new APIError(`GET ${path3}: ${res.status} without a location`, res.status);
      const { Authorization: _, ...anonymous } = headers;
      body = await send(new URL(location, `${api}/`).href, { method: "GET", headers: { ...anonymous, Accept: "application/octet-stream" } });
    }
    if (!body.ok) throw new APIError(`GET ${path3}: ${body.status} ${(await body.text()).slice(0, 500)}`, body.status);
    return Buffer.from(await body.arrayBuffer());
  };
  return { rest, graphql, asset };
}

// scripts/source.mjs
var EntityError = class extends Error {
  constructor(message, code4) {
    super(message);
    this.code = code4;
  }
};
var refuse3 = (message) => {
  throw new RefusedError(message);
};
async function fileAt(rest, repository, path3, ref) {
  const q = ref ? `?ref=${encodeURIComponent(ref)}` : "";
  const res = await rest("GET", `/repos/${repository}/contents/${encodePath(path3)}${q}`);
  if (!res) return null;
  if (Array.isArray(res)) return { type: "dir", entries: res };
  if (res.type !== "file") return { type: res.type };
  let { content, encoding } = res;
  if (encoding !== "base64") {
    const blob = await rest("GET", `/repos/${repository}/git/blobs/${res.sha}`);
    if (!blob) refuse3(`${repository}: blob ${res.sha} of ${path3} not found`);
    content = blob.content;
    encoding = blob.encoding;
  }
  return { type: "file", bytes: Buffer.from(content, encoding === "utf-8" ? "utf8" : "base64") };
}
var bytesAt = async (rest, repository, path3, ref) => {
  const f = await fileAt(rest, repository, path3, ref);
  return f?.type === "file" ? f.bytes : null;
};
async function tagCommit(rest, repository, tag) {
  const ref = await rest("GET", `/repos/${repository}/git/ref/tags/${encodePath(tag)}`);
  if (!ref) return null;
  let object = ref.object;
  for (let depth = 0; object?.type === "tag" && depth < 5; depth++) object = (await rest("GET", `/repos/${repository}/git/tags/${object.sha}`))?.object;
  if (object?.type !== "commit" || !object.sha) return null;
  return object.sha;
}
async function releaseOf(rest, repository, tag) {
  const release = await rest("GET", `/repos/${repository}/releases/tags/${encodePath(tag)}`);
  if (!release || release.draft) return null;
  return release;
}
async function releaseMark(rest, repository, tag) {
  const release = await rest("GET", `/repos/${repository}/releases/tags/${encodePath(tag)}`);
  if (release) return release.draft ? "draft" : release.prerelease ? "prerelease" : null;
  for (let page = 1; page <= 20; page++) {
    const list = await rest("GET", `/repos/${repository}/releases?per_page=100&page=${page}`);
    const found = Array.isArray(list) ? list.find((r) => r.tag_name === tag) : null;
    if (found) return found.draft ? "draft" : found.prerelease ? "prerelease" : null;
    if (!Array.isArray(list) || list.length < 100) return null;
  }
  return null;
}
var CHECKSUMS = /checksums\.txt$/i;
async function checksumsOf(src, repository, release) {
  let checksums = null;
  for (const a of (release.assets || []).filter((x) => CHECKSUMS.test(x.name))) {
    const bytes = await src.asset(`/repos/${repository}/releases/assets/${a.id}`);
    if (!bytes) refuse3(`${repository} ${release.tag_name}: ${a.name} could not be downloaded`);
    checksums ??= /* @__PURE__ */ new Map();
    for (const [file2, sum] of parseChecksums(bytes.toString("utf8"))) {
      if (checksums.has(file2) && checksums.get(file2) !== sum) refuse3(`${repository} ${release.tag_name}: the checksums files of the release disagree on ${file2}`);
      checksums.set(file2, sum);
    }
  }
  return checksums;
}
async function coreAt(rest, repo, { tag = null, sha = null, release = null } = {}) {
  if (tag !== null && sha === null) {
    sha = await tagCommit(rest, repo.full_name, tag);
    if (!sha) throw new EntityError(`cannot resolve ${repo.full_name} ${tag}`);
  }
  const ref = tag === null ? null : sha;
  const [readme2, thumb2, icon2] = await Promise.all(Object.values(FILES).map((p) => bytesAt(rest, repo.full_name, p, ref)));
  const input2 = tag === null ? null : { tag_name: tag, sha, published_at: release?.published_at ?? null, name: release?.name ?? null };
  const commit = ref ?? (await rest("GET", `/repos/${encodePath(repo.full_name)}/commits/${encodeURIComponent(repo.default_branch)}`))?.sha;
  const guideFile = await remoteGuide(rest, repo.full_name, commit);
  const built = coreOf({ repo, release: input2, readme: readme2, thumb: thumb2, icon: icon2, guideFile });
  return { ...built, files: { thumb: built.core.thumb ? thumb2 : null, icon: built.core.icon ? icon2 : null } };
}
var REREAD = ["emoji", "about", "url", "license", "archived", "fork", "upstream", "kind", "theme", "family", "status"];
var REREAD_DIAGNOSTICS = /* @__PURE__ */ new Set([...REREAD.map((f) => `project.${f}`), "slogan", "published_at"]);
var STABLE = /^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
async function latestStable(rest, repository) {
  const names2 = [];
  for (let page = 1; page <= 20; page++) {
    const got = await rest("GET", `/repos/${repository}/releases?per_page=100&page=${page}`);
    if (!Array.isArray(got) || !got.length) break;
    names2.push(...got.filter((r) => !r.draft && !r.prerelease).map((r) => r.tag_name));
    if (got.length < 100) break;
  }
  const key = (t) => STABLE.exec(t).slice(1).map(Number);
  return names2.filter((t) => STABLE.test(t)).sort((a, b) => {
    const [x, y] = [key(a), key(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  }).at(-1) ?? null;
}

// scripts/link.mjs
var CHANNEL = TYPE;
var TYPES = ["install", "brew", "vanity", "skills", "changelog"];
var indentOf = (l) => /^ */.exec(l)[0].length;
var blank = (l) => /^\s*(#.*)?$/.test(l);
function scalar(rest) {
  const s = rest.trim();
  if (s.startsWith("'")) {
    const m = /^'((?:[^']|'')*)'\s*(#.*)?$/.exec(s);
    return m ? m[1].replace(/''/g, "'") : null;
  }
  if (s.startsWith('"')) {
    const m = /^"((?:[^"\\]|\\.)*)"\s*(#.*)?$/.exec(s);
    if (!m) return null;
    try {
      return JSON.parse(`"${m[1]}"`);
    } catch {
      return null;
    }
  }
  if (/^[[{&*!|>]/.test(s)) return null;
  return s.replace(/\s+#.*$/, "");
}
function mapping(lines, at) {
  const out = {};
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (blank(l) || indentOf(l) !== at) continue;
    const m = /^ *([A-Za-z_][\w-]*):(?:\s+(.*))?$/.exec(l);
    if (!m) continue;
    const rest = (m[2] ?? "").replace(/^#.*$/, "").trim();
    const body = [];
    let j = i + 1;
    while (j < lines.length && (blank(lines[j]) || indentOf(lines[j]) > at)) body.push(lines[j++]);
    if (/^[|>][-+]?$/.test(rest)) {
      const deep = body.filter((x) => x.trim()).map(indentOf);
      const cut = deep.length ? Math.min(...deep) : 0;
      const text = body.map((x) => x.slice(cut)).join("\n").replace(/\s+$/, "");
      out[m[1]] = rest.startsWith(">") ? text.replace(/([^\n])\n(?=[^\n ])/g, "$1 ") : text;
    } else if (rest === "") out[m[1]] = body.some((x) => !blank(x)) ? true : null;
    else out[m[1]] = scalar(rest);
    i = j - 1;
  }
  return out;
}
function goreleaserEntries(text, section) {
  const lines = String(text).replace(/\r\n?/g, "\n").split("\n");
  const top = mapping(lines, 0);
  const project = typeof top.project_name === "string" ? top.project_name : null;
  const start = lines.findIndex((l) => new RegExp(`^${section}:\\s*(#.*)?$`).test(l));
  if (start < 0) return { project, entries: [] };
  const block = [];
  for (let i = start + 1; i < lines.length && (blank(lines[i]) || indentOf(lines[i]) > 0 || /^- /.test(lines[i])); i++) block.push(lines[i]);
  const first = block.find((l) => /^ *- /.test(l));
  if (!first) return { project, entries: [] };
  const dash = indentOf(first);
  const items = [];
  for (const l of block) {
    if (!blank(l) && indentOf(l) === dash && /^ *- /.test(l)) items.push([l.replace(/^( *)- /, "$1  ")]);
    else if (items.length) items.at(-1).push(l);
  }
  return { project, entries: items.map((it) => mapping(it, dash + 2)) };
}
var template = (s, project) => {
  if (typeof s !== "string") return null;
  const out = s.replace(/\{\{-?\s*\.ProjectName\s*-?\}\}/g, project ?? "{{");
  return out.includes("{{") ? null : out;
};
function goreleaserFacts(text, { kind, name, repository }) {
  const section = kind === "formula" ? "brews" : "homebrew_casks";
  const { project: declared, entries } = goreleaserEntries(text, section);
  const project = declared ?? repository?.split("/")[1] ?? null;
  const entry = entries.find((e) => (e.name === void 0 ? project : template(e.name, project)) === name);
  if (!entry) return { found: false };
  const service = kind === "formula" && entry.service !== void 0 && entry.service !== null && entry.service !== "";
  return { found: true, service, caveats: typeof entry.caveats === "string" ? template(entry.caveats, project) : null };
}
function refOf({ catalog, name, tag, kind, service }) {
  if (!REPOSITORY.test(catalog || "")) throw new UsageError(`catalog-repository ${catalog || "(none)"} is not owner/name`);
  if (!KINDS[kind]) throw new UsageError(`kind ${JSON.stringify(kind ?? null)}: formula or cask`);
  return { type: CHANNEL, showcase: catalog, name: checkName(name), tag: tag ?? null, package: kind, service: kind === "formula" && service === true };
}
async function link(opts, deps = {}) {
  const { catalog, repository, kind } = opts;
  let tag = opts.tag;
  if (!REPOSITORY.test(catalog || "")) throw new UsageError(`catalog-repository ${catalog || "(none)"} is not owner/name: name the tap the channel publishes into`);
  if (!REPOSITORY.test(repository || "")) throw new UsageError(`the repository ${repository || "(none)"} is not owner/name`);
  if (!KINDS[kind]) throw new UsageError("one of the inputs formula or cask is required, as for publish");
  const name = checkName(opts.name);
  const rest = deps.sourceClient.rest;
  if (!tag) {
    tag = await latestStable(rest, repository);
    if (!tag) return { link: null, reason: `${repository} has no stable vX.Y.Z release` };
  }
  if (isPrerelease(tag)) return { link: null, reason: `${tag} is a prerelease: the tap publishes stable releases only` };
  if (!parseVersion(tag)) throw new UsageError(`tag ${tag}: release tags look like vX.Y.Z`);
  const mark = await releaseMark(rest, repository, tag);
  if (mark) return { link: null, reason: `the release ${tag} is marked a ${mark}: the tap publishes stable releases only` };
  const repo = await rest("GET", `/repos/${repository}`);
  if (!repo) return { link: null, reason: `${repository} is not readable with the github-token` };
  if (repo.private || repo.visibility && repo.visibility !== "public") return { link: null, reason: `${repository} is not public: its links stay out of the neighbours' records` };
  const at = join4(opts.cwd || process.cwd(), ".goreleaser.yml");
  const alt = join4(opts.cwd || process.cwd(), ".goreleaser.yaml");
  const file2 = existsSync(at) ? at : existsSync(alt) ? alt : null;
  let facts = { found: false };
  if (file2) facts = goreleaserFacts(readFileSync(file2, "utf8"), { kind, name, repository: repo.full_name || repository });
  const service = kind === "formula" && facts.found && facts.service === true;
  let note2 = null;
  if (kind === "formula" && !facts.found) note2 = file2 ? `${file2.split("/").pop()} has no brews entry ${name}: service is false` : "no .goreleaser.yml at the tag: service is false";
  return { link: refOf({ catalog, name, tag, kind, service }), reason: null, note: note2 };
}
var REVOKED = /^[ \t]*(disable|deprecate)!(?:\s*\([^)]*?\bbecause:\s*(["'])revoked\b|(?:[ \t(][^\n]*?,[ \t]*\n)*[^\n]*?\bbecause:\s*(["'])revoked\b)/m;
var isRevoked = (text) => REVOKED.test(String(text).split("\n").filter((l) => !/^\s*#/.test(l)).join("\n"));
var isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
var order = (n) => [TYPES.indexOf(n.type), String(n.showcase)];
function neighborsOf(input2, { catalog } = {}) {
  const warnings = [];
  const errors = [];
  const text = typeof input2 === "string" ? input2.trim() : "";
  if (!text) return { neighbors: [], warnings: ["links: none given; the record has no neighbours"], errors };
  let all;
  try {
    all = JSON.parse(text);
  } catch {
    return { neighbors: [], warnings, errors: ["links: the input is not JSON; it is the list of the links of the release, jq -s . .hub-links/*.json"] };
  }
  if (!Array.isArray(all)) return { neighbors: [], warnings, errors: ["links: the input is not a JSON list; it is the list of the links of the release, jq -s . .hub-links/*.json"] };
  const own = String(catalog ?? "").toLowerCase();
  const seen = /* @__PURE__ */ new Map();
  const kept = [];
  all.forEach((l, i) => {
    if (!isObject(l)) {
      errors.push(`links[${i}]: not an object, a link of the contract`);
      return;
    }
    if (typeof l.showcase === "string" && l.showcase.toLowerCase() === own) return;
    const pair = `${l.type} ${typeof l.showcase === "string" ? l.showcase.toLowerCase() : l.showcase}`;
    if (seen.has(pair)) {
      errors.push(`links[${i}]: a second link of ${l.type} into ${l.showcase} (the first is links[${seen.get(pair)}]); a record keeps one link of a type into a showcase`);
      return;
    }
    seen.set(pair, i);
    kept.push(l);
  });
  kept.sort((a, b) => {
    const [ta, sa] = order(a);
    const [tb, sb] = order(b);
    return ta - tb || (sa < sb ? -1 : sa > sb ? 1 : 0);
  });
  return { neighbors: kept, warnings, errors };
}

// scripts/ownership.mjs
var FILE = "ownership.yml";
var LABEL = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
var ID = /^[1-9][0-9]*$/;
var LINE = /^([^:\s"'{}]+): \{"([^"]*)": "([^"]*)"\}$/;
var EXPECTED = `expected <name>: {"<repository id>": "owner/repo"}`;
var MISSING = `${FILE} is missing; every showcase holds its names in it`;
var isId = (s) => ID.test(s) && Number.isSafeInteger(Number(s));
var before = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) < 0;
var OwnershipError = class extends Error {
};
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
function readOwnership(bytes, opts) {
  if (bytes === null || bytes === void 0) throw new OwnershipError(MISSING);
  const { entries, problems } = parseOwnership(Buffer.isBuffer(bytes) ? bytes.toString("utf8") : bytes, opts);
  if (problems.length) throw new OwnershipError(problems[0]);
  return entries;
}
var lineOf = (name, id, label) => `${name}: {${JSON.stringify(String(id))}: ${JSON.stringify(label)}}`;
function formatOwnership(entries) {
  const names2 = [...entries.keys()].sort(byBytes);
  return names2.map((n) => `${lineOf(n, entries.get(n).id, entries.get(n).label)}
`).join("");
}
var heldBy = (name, e) => `${name} is held by ${e.label} (repository ${e.id}) in ${FILE}; choose another name, or a maintainer moves the line`;
var noLine = (name) => `${name} has records but no line in ${FILE}`;
var notHolder = (path3, id, name, e) => `${path3}: repository ${id} does not hold ${name}; ${FILE} gives it to ${e.label} (${e.id})`;
function claim(entries, name, id, label) {
  const e = entries.get(name);
  if (e && e.id !== String(id)) return { status: "held", entries, entry: e };
  if (!e) {
    const next = new Map(entries).set(name, { id: String(id), label });
    return { status: "claimed", entries: next, notice: `${name}: claimed in ${FILE} for ${label} (repository ${id})` };
  }
  if (e.label !== label) {
    const next = new Map(entries).set(name, { ...e, label });
    return { status: "relabelled", entries: next, notice: `${name}: the line of ${FILE} named ${e.label}, now ${label} (repository ${id}); rewritten` };
  }
  return { status: "yours", entries };
}
function checkRecords(entries, names2) {
  const problems = [];
  for (const name of [...names2.keys()].sort(byBytes)) {
    const e = entries.get(name);
    if (!e) {
      problems.push(noLine(name));
      continue;
    }
    for (const r of names2.get(name)) {
      if (r.id !== void 0 && String(r.id) !== e.id) problems.push(notHolder(r.path, r.id, name, e));
    }
  }
  return problems;
}
var UNCHECKED = `${FILE} is not checked: no catalog-repository`;
async function rawOwnership(showcase) {
  try {
    const res = await fetch(`https://raw.githubusercontent.com/${showcase}/HEAD/${FILE}`, { signal: AbortSignal.timeout(3e4) });
    return res.ok ? await res.text() : null;
  } catch {
    return null;
  }
}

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
async function checkCatalog(root, { cue, lenient = false }) {
  const dir = path2.join(root, "catalog");
  const problems = [];
  const warnings = [];
  const outOfStep = lenient ? [] : problems;
  const forCue = [];
  const records = /* @__PURE__ */ new Map();
  const skipHistory = /* @__PURE__ */ new Set();
  const owned = /* @__PURE__ */ new Map();
  const own = (name, rel, id) => owned.set(name, [...owned.get(name) ?? [], { path: rel, id }]);
  const entries = (base2, label) => {
    if (!fs.existsSync(base2)) return [];
    const all = fs.readdirSync(base2).filter((n) => !n.startsWith(".")).sort();
    for (const n of all) if (!isDir(path2.join(base2, n))) problems.push(`${label}/${n}: not a directory; a card and its history are directories of the tap`);
    return all.filter((n) => isDir(path2.join(base2, n)));
  };
  const names2 = entries(dir, "catalog");
  let count = 0;
  for (const name of names2) {
    const file2 = path2.join(dir, name, "index.json");
    const rel = path2.relative(root, file2);
    if (!fs.existsSync(file2)) {
      own(name, `catalog/${name}/`, void 0);
      problems.push(`${path2.relative(root, path2.join(dir, name))}: no index.json`);
      continue;
    }
    count++;
    let record;
    try {
      record = JSON.parse(fs.readFileSync(file2, "utf8"));
    } catch (err) {
      own(name, rel, void 0);
      problems.push(`${rel}: not JSON: ${err.message}`);
      continue;
    }
    own(name, rel, idOf(record));
    if (isNewer(record)) {
      skipHistory.add(name);
      warnings.push(`${rel}: contract ${record.schema}, newer than 1, which this check knows; left to the check of that version`);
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
    if (record.project.name !== name) problems.push(`${rel}: the name is ${JSON.stringify(record.project.name)}, the directory ${name}`);
    const want = new Set([record.thumb, record.icon].filter(Boolean));
    const have = new Set(fs.readdirSync(path2.join(dir, name)).filter((f) => f !== "index.json"));
    for (const f of have) if (!want.has(f)) problems.push(`${rel}: ${f} is next to the record, which does not name it`);
    for (const f of want) if (!have.has(f)) problems.push(`${rel}: names ${f}, which is not there`);
    if (!isPackageName(name)) problems.push(`${rel}: the directory ${JSON.stringify(name)} is not a package name, kebab-case of at most 100 characters`);
  }
  const tap = Object.values(KINDS).some((k) => isDir(path2.join(root, k.dir)));
  const held = /* @__PURE__ */ new Map();
  for (const kind of Object.keys(KINDS)) {
    const kdir = path2.join(root, KINDS[kind].dir);
    for (const f of fs.existsSync(kdir) ? fs.readdirSync(kdir).filter((x) => x.endsWith(".rb")).sort() : []) {
      const text = fs.readFileSync(path2.join(kdir, f), "utf8");
      const was = held.get(f.slice(0, -3));
      if (was) problems.push(`${KINDS[kind].dir}/${f}: ${KINDS[was.kind].dir}/${was.f} holds the name too; a name is either a Formula or a Cask`);
      held.set(f.slice(0, -3), { kind, f, text, version: packageVersion(text) });
      own(f.slice(0, -3), `${KINDS[kind].dir}/${f}`, void 0);
    }
  }
  const hroot = path2.join(root, HISTORY);
  const forVersion = [];
  for (const name of entries(hroot, HISTORY)) {
    if (skipHistory.has(name)) continue;
    const record = records.get(name);
    if (!record) problems.push(`${HISTORY}/${name}/: no card catalog/${name}/index.json of contract 1; a revocation removes both`);
    const files = fs.readdirSync(path2.join(hroot, name)).sort();
    if (!files.length) own(name, `${HISTORY}/${name}/`, void 0);
    for (const f of files) {
      const rel = `${HISTORY}/${name}/${f}`;
      if (!f.endsWith(".json")) {
        own(name, rel, void 0);
        problems.push(`${rel}: not a file of a version, <tag>.json`);
        continue;
      }
      let v;
      try {
        v = JSON.parse(fs.readFileSync(path2.join(hroot, name, f), "utf8"));
      } catch (err) {
        own(name, rel, void 0);
        problems.push(`${rel}: not JSON: ${err.message}`);
        continue;
      }
      own(name, rel, idOf(v));
      if (isFormer(v)) {
        outOfStep.push(`${rel}: a file of the contract before number 1 (${formerSign(v)}): publish ${name} again with brew-action v0.2.4 or later, or describe writes the history anew`);
        continue;
      }
      forVersion.push(path2.join(hroot, name, f));
      if (v?.tag !== f.slice(0, -5)) problems.push(`${rel}: its tag is ${JSON.stringify(v?.tag)}, the file name ${f}`);
      if (record && v?.tag === record.tag) {
        const pairs = [["tag"], ["sha"], ["published_at"], ["slogan"], ["links", "release"], ["profile"], ["written_by"], ["package"]];
        for (const k of pairs) {
          const a = k.reduce((o, x) => o?.[x], v);
          const b = k.reduce((o, x) => o?.[x], record);
          if (JSON.stringify(a) !== JSON.stringify(b)) problems.push(`${rel}: ${k.join(".")} ${JSON.stringify(a)}, the record's ${JSON.stringify(b)}`);
        }
        const want = notesOf(record.neighbors);
        if (JSON.stringify(v?.notes ?? null) !== JSON.stringify(want)) problems.push(`${rel}: notes ${JSON.stringify(v?.notes ?? null)}, the record's changelog neighbour gives ${JSON.stringify(want)}`);
      }
    }
  }
  for (const [name, record] of records) {
    if (tap && !held.has(name)) problems.push(`catalog/${name}/index.json: no Formula/${name}.rb or Casks/${name}.rb; a card goes with its package file, and a revocation keeps the file with the sign`);
    if (record.profile === "published" && typeof record.tag === "string" && !fs.existsSync(path2.join(hroot, name, `${record.tag}.json`))) {
      warnings.push(`catalog/${name}/index.json: version ${record.tag} has no file ${HISTORY}/${name}/${record.tag}.json; the next publication writes it`);
    }
  }
  for (const [name, { kind, f, text, version }] of held) {
    const at = `${KINDS[kind].dir}/${f}`;
    const record = records.get(name);
    if (isRevoked(text)) {
      if (fs.existsSync(path2.join(dir, name)) || fs.existsSync(path2.join(hroot, name))) problems.push(`${at}: revoked, but catalog/${name}/ or ${HISTORY}/${name}/ is still there`);
      continue;
    }
    if (!fs.existsSync(path2.join(dir, name))) {
      outOfStep.push(`${at}: no card catalog/${name}/index.json; the project publishes it with brew-action, or describe writes a derived one`);
      continue;
    }
    if (!record) continue;
    if (record.package !== kind) {
      problems.push(`catalog/${name}/index.json: package ${record.package}, the file is ${at}`);
      continue;
    }
    if (version && record.tag !== `v${version}`) {
      outOfStep.push(`catalog/${name}/index.json: the card is of ${record.tag}, ${at} is at ${version}; publish ${name} v${version} again (its Hubs workflow by hand), or describe writes a derived card of it`);
      continue;
    }
    const facts = cardFacts(text, kind);
    if (!facts.platforms.length) problems.push(`${at}: ${NO_PLATFORMS}`);
    for (const k of FACTS) {
      if (!isDeepStrictEqual2(record[k], facts[k])) problems.push(`catalog/${name}/index.json: ${k} ${JSON.stringify(record[k] ?? null)}, ${at} says ${JSON.stringify(facts[k])}`);
    }
    const { service } = factsOf(text, kind, name);
    if (record.service !== null !== service) problems.push(`catalog/${name}/index.json: service ${JSON.stringify(record.service)}, ${at} ${service ? "has" : "has no"} service block`);
  }
  const ownership = path2.join(root, FILE);
  if (!fs.existsSync(ownership)) problems.push(MISSING);
  else if (!fs.lstatSync(ownership).isFile()) problems.push(`${FILE}: not a file; ${MISSING}`);
  else {
    const { entries: entries2, problems: grammar } = parseOwnership(fs.readFileSync(ownership, "utf8"), { isName: isPackageName });
    problems.push(...grammar);
    if (!grammar.length) {
      const unlined = new Set([...owned.keys()].filter((n) => !entries2.has(n)).map(noLine));
      for (const p of checkRecords(entries2, owned)) (unlined.has(p) ? outOfStep : problems).push(p);
    }
  }
  for (const [files, definition] of [[forVersion, "#BrewVersion"], [forCue, "#BrewRecord"]]) {
    if (!files.length) continue;
    let bin = null;
    try {
      bin = await cue();
    } catch (err) {
      problems.push(`cue: ${err.message}`);
    }
    if (!bin) continue;
    try {
      const lines = vetFiles2(bin, files, definition);
      if (lines.length) problems.push(lines.join("\n"));
    } catch (err) {
      if (!(err instanceof CueError)) throw err;
      problems.push(`cue: ${err.message}`);
    }
  }
  return { count, problems, warnings, outOfStep: lenient ? outOfStep : [] };
}

// scripts/check.mjs
import { existsSync as existsSync2, readFileSync as readFileSync3, statSync as statSync2 } from "node:fs";
import { basename, resolve as resolve2 } from "node:path";

// scripts/event.mjs
import { readFileSync as readFileSync2, statSync } from "node:fs";
import { resolve } from "node:path";
var REPOSITORY2 = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
var VISIBILITIES = ["public", "private", "internal"];
var EventInputError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "EventInputError";
  }
};
var isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
function validateRepository(repo, label = "repository", { requireVisibility = false } = {}) {
  if (!isPlainObject(repo)) throw new EventInputError(`${label}: expected a JSON object`);
  if (typeof repo.id !== "number" || !Number.isSafeInteger(repo.id) || repo.id <= 0) {
    throw new EventInputError(`${label}: id must be a positive safe integer`);
  }
  if (typeof repo.full_name !== "string" || !REPOSITORY2.test(repo.full_name)) {
    throw new EventInputError(`${label}: full_name must be owner/name`);
  }
  if (repo.topics === void 0) {
    throw new EventInputError(`${label}: topics is required and must be an array of strings`);
  }
  if (!Array.isArray(repo.topics) || !repo.topics.every((t) => typeof t === "string")) {
    throw new EventInputError(`${label}: topics must be an array of strings`);
  }
  for (const flag of ["is_template", "archived", "fork"]) {
    if (typeof repo[flag] !== "boolean") {
      throw new EventInputError(`${label}: ${flag} must be a boolean`);
    }
  }
  for (const field of ["description", "homepage", "default_branch"]) {
    if (repo[field] !== void 0 && repo[field] !== null && typeof repo[field] !== "string") {
      throw new EventInputError(`${label}: ${field} must be a string or null`);
    }
  }
  if (repo.private !== void 0 && typeof repo.private !== "boolean") {
    throw new EventInputError(`${label}: private must be a boolean`);
  }
  if (repo.visibility === void 0) {
    if (requireVisibility) {
      throw new EventInputError(`${label}: visibility is required and must be one of ${VISIBILITIES.join(", ")}`);
    }
  } else if (typeof repo.visibility !== "string" || !VISIBILITIES.includes(repo.visibility)) {
    throw new EventInputError(`${label}: visibility must be one of ${VISIBILITIES.join(", ")}`);
  }
  if (repo.license !== void 0 && repo.license !== null) {
    if (!isPlainObject(repo.license)) throw new EventInputError(`${label}: license must be an object or null`);
    if (repo.license.spdx_id !== void 0 && repo.license.spdx_id !== null && typeof repo.license.spdx_id !== "string") {
      throw new EventInputError(`${label}: license.spdx_id must be a string or null`);
    }
  }
  if (repo.parent !== void 0 && repo.parent !== null) {
    if (!isPlainObject(repo.parent)) throw new EventInputError(`${label}: parent must be an object or null`);
    if (repo.parent.full_name !== void 0 && repo.parent.full_name !== null && typeof repo.parent.full_name !== "string") {
      throw new EventInputError(`${label}: parent.full_name must be a string or null`);
    }
  }
  return repo;
}
function repositoryFromEvent(payload, label = "event-file", opts = {}) {
  if (!isPlainObject(payload)) throw new EventInputError(`${label}: expected a JSON object`);
  if (!isPlainObject(payload.repository)) {
    throw new EventInputError(`${label}: event payload has no repository object (events such as schedule omit .repository; pass repository-file instead)`);
  }
  return validateRepository(payload.repository, `${label} (.repository)`, opts);
}
function checkRepositoryIdentity(repo, { repository, repositoryId } = {}) {
  const refusals = [];
  if (repository !== void 0 && repository !== null && repository !== "") {
    if (String(repository).toLowerCase() !== repo.full_name.toLowerCase()) {
      refusals.push(`${repo.full_name} does not match repository ${repository}`);
    }
  }
  if (repositoryId !== void 0 && repositoryId !== null && repositoryId !== "") {
    const wantId = Number(repositoryId);
    if (!Number.isSafeInteger(wantId) || wantId <= 0 || wantId !== repo.id) {
      refusals.push(`${repo.full_name} has id ${repo.id}, but the workflow runs in repository ${repositoryId}`);
    }
  }
  return refusals;
}
function readJsonInput(path3, label, { cwd, allowStdin = false, stdin }) {
  let raw;
  if (allowStdin && path3 === "-") {
    try {
      raw = stdin !== void 0 ? String(stdin) : readFileSync2(0, "utf8");
    } catch (err) {
      throw new EventInputError(`${label} -: ${err.message}`);
    }
  } else {
    const resolved = resolve(cwd, path3);
    try {
      if (!statSync(resolved).isFile()) throw new EventInputError(`${label} ${path3}: not a file`);
      raw = readFileSync2(resolved, "utf8");
    } catch (err) {
      if (err instanceof EventInputError) throw err;
      throw new EventInputError(`${label} ${path3}: ${err.code === "ENOENT" ? "no such file" : err.message}`);
    }
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new EventInputError(`${label} ${path3}: not valid JSON`);
  }
  if (!isPlainObject(parsed)) throw new EventInputError(`${label} ${path3}: expected a JSON object`);
  return parsed;
}
function loadRepository({
  eventFile = "",
  repositoryFile = "",
  cwd = process.cwd(),
  allowStdin = false,
  stdin,
  requireVisibility = false
} = {}) {
  const hasEvent = Boolean(eventFile);
  const hasRepo = Boolean(repositoryFile);
  if (hasEvent && hasRepo) throw new EventInputError("event-file and repository-file exclude each other");
  if (!hasEvent && !hasRepo) throw new EventInputError("one of event-file or repository-file is required");
  if (hasEvent) {
    const payload2 = readJsonInput(eventFile, "event-file", { cwd, allowStdin, stdin });
    return repositoryFromEvent(payload2, `event-file ${eventFile}`, { requireVisibility });
  }
  const payload = readJsonInput(repositoryFile, "repository-file", { cwd, allowStdin, stdin });
  return validateRepository(payload, `repository-file ${repositoryFile}`, { requireVisibility });
}

// scripts/log.mjs
var escape = (s) => String(s).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
var escapeProperty = (s) => escape(s).replace(/:/g, "%3A").replace(/,/g, "%2C");
var TOPIC = "Brew";
var annotation = (kind, message, title = "") => `::${kind}${title ? ` title=${escapeProperty(title)}` : ""}::${escape(message)}`;
var printWarning = (log) => (m, { title = TOPIC } = {}) => log(annotation("warning", m, title));
function logger(deps = {}) {
  const log = deps.log || console.log;
  const notice = deps.notice || ((m) => log(annotation("notice", m)));
  const raw = deps.warning || printWarning(log);
  let n = 0;
  const warn = (m, how) => {
    n++;
    raw(m, how);
  };
  return { log, notice, warn, count: () => n };
}
var md = (s) => String(s).replace(/\s*[\r\n]+\s*/g, " ").replace(/[\\`*[\]<>|]/g, (c) => `\\${c}`);
function code3(s) {
  const text = String(s).replace(/\s*[\r\n]+\s*/g, " ");
  const fence = "`".repeat(Math.max(0, ...(text.match(/`+/g) || []).map((x) => x.length)) + 1);
  const pad = text.startsWith("`") || text.endsWith("`") ? " " : "";
  return `${fence}${pad}${text}${pad}${fence}`;
}
function attention(warnings) {
  if (!warnings.length) return "";
  const bullets = warnings.map(({ message, title = TOPIC, command }) => {
    const at = command ? String(message).indexOf(command) : -1;
    const text = !command ? md(message) : at < 0 ? `${md(message)} ${code3(command)}` : `${md(message.slice(0, at))}${code3(command)}${md(message.slice(at + command.length))}`;
    return `- **${md(title)}**: ${text}`;
  });
  return `### Needs attention

${bullets.join("\n")}

`;
}
var HINTS = {
  "project.kind no-declaration": "no kind--\u2026 topic: add one, e.g. kind--cli, kind--app, kind--service",
  "project.theme no-declaration": "no theme--\u2026 topic: add one, e.g. theme--agents, theme--dev-workflow",
  "project.kind multiple-values": "more than one kind--\u2026 topic",
  "project.theme multiple-values": "more than one theme--\u2026 topic",
  "project.family multiple-values": "more than one family--\u2026 topic",
  "project.status multiple-values": "more than one status--\u2026 topic",
  "project.kind empty-value": "the topic kind-- has no value",
  "project.theme empty-value": "the topic theme-- has no value",
  "project.family empty-value": "the topic family-- has no value",
  "project.status empty-value": "the topic status-- has no value",
  "project.kind invalid-value": "the kind--\u2026 value is not lowercase letters and digits with single hyphens",
  "project.theme invalid-value": "the theme--\u2026 value is not lowercase letters and digits with single hyphens",
  "project.family invalid-value": "the family--\u2026 value is not lowercase letters and digits with single hyphens",
  "project.status invalid-value": "the status--\u2026 value is not lowercase letters and digits with single hyphens",
  "project.kind template-without-flag": "kind--template, but the repository is not a template",
  "project.kind kind-against-template-flag": "the repository is a template, but a kind--\u2026 topic declares another kind",
  "project.status archived-is-a-flag": "status--archived: an archived project is declared by the Archived flag",
  "project.emoji no-emoji": "the description of the repository does not start with an emoji",
  "project.about no-description": "the repository has no description",
  "project.about not-a-line": "the description of the repository is not one line of text",
  "project.url invalid-homepage": "the homepage of the repository is not a plain https URL",
  "project.title no-readme": "no README.md",
  "project.title no-heading": "README.md has no level-one heading",
  "project.title empty-heading": "the heading of README.md is empty after cleaning",
  "project.title generic-title": "the heading of README.md is a generic word",
  "project.title not-a-line": "the heading of README.md is not one line of text",
  "project.description no-readme": "no README.md",
  "project.description no-heading": "README.md has no level-one heading",
  "project.description no-paragraph": "README.md has no paragraph of prose after its heading",
  "project.description too-long": "the first paragraph of README.md is longer than 400 characters",
  "project.description not-a-line": "the first paragraph of README.md is not one line of text",
  "thumb not-png": "docs/public/thumb.png is not a PNG",
  "thumb too-large": "docs/public/thumb.png is larger than 2 MiB",
  "thumb wrong-size": "docs/public/thumb.png is not 2400\xD71260 or 1200\xD7630",
  "thumb no-file": "no docs/public/thumb.png",
  "icon no-file": "no docs/public/icon.svg",
  "slogan no-slogan": 'the name of the release does not read "<tag> \u2014 <Slogan>."',
  "published_at no-release": "the tag has no GitHub release"
};
function diagnosticText(d, { refused = false } = {}) {
  const hint = HINTS[`${d.field} ${d.code}`] ?? (d.field === "icon" ? `docs/public/icon.svg does not pass its check: ${d.code}` : d.code);
  const cls = d.class === "form-error" ? "form error" : "warning";
  const detail = d.detail !== void 0 ? ` (${typeof d.detail === "string" ? d.detail : JSON.stringify(d.detail)})` : "";
  return `${d.field}: ${cls}, ${hint}${detail}${refused ? "" : "; the field is null"}`;
}

// scripts/check.mjs
var TOPICS = 20;
var AXES = ["kind", "theme", "family", "status"];
var readLocal = (cwd, path3) => {
  const p = resolve2(cwd, path3);
  return existsSync2(p) && statSync2(p).isFile() ? readFileSync3(p) : null;
};
function mapEventError(fn) {
  try {
    return fn();
  } catch (err) {
    if (err instanceof EventInputError) throw new UsageError(err.message);
    throw err;
  }
}
function validateRepository2(repo, label = "repository", opts) {
  return mapEventError(() => validateRepository(repo, label, opts));
}
function loadRepository2(opts) {
  return mapEventError(() => loadRepository(opts));
}
function occupancy(topics, isTemplate) {
  const used = topics.length;
  const declared = (axis) => topics.filter((t) => t.startsWith(`${axis}--`)).length;
  const missing = (declared("kind") === 0 && !isTemplate ? 1 : 0) + (declared("theme") === 0 ? 1 : 0);
  const surplus = AXES.reduce((n, a) => n + Math.max(0, declared(a) - 1), 0);
  const extra = missing - surplus;
  const short = Math.max(0, used + extra - TOPICS);
  return { used, free: TOPICS - used, short, text: `topics: ${used} of ${TOPICS} places taken; ${short ? `${short} short of what the axes need` : "room for the axes"}` };
}
function check(opts = {}) {
  const cwd = opts.cwd || process.cwd();
  if (opts.repository && !REPOSITORY.test(opts.repository)) {
    throw new UsageError(`the repository ${opts.repository} is not owner/name`);
  }
  if (opts.serviceUrl && !SERVICE_URL.test(opts.serviceUrl)) {
    throw new UsageError(`service-url ${opts.serviceUrl} is not http://<name>.localhost:<port>/`);
  }
  if (opts.serviceOpen && (opts.serviceOpen !== opts.serviceOpen.trim() || /\s{2}|[\p{Cc}]/u.test(opts.serviceOpen))) {
    throw new UsageError("service-open: one line of text with single spaces");
  }
  const given = ["formula", "cask"].filter((k) => opts[k]);
  if (given.length > 1) throw new UsageError("formula and cask exclude each other");
  const kindGiven = given[0] ?? null;
  const name = checkName(opts.name || (kindGiven ? basename(opts[kindGiven], ".rb") : ""));
  let repo;
  if (opts.repo !== void 0) {
    if (opts.eventFile || opts.repositoryFile) {
      throw new UsageError("repo cannot be combined with event-file or repository-file");
    }
    repo = validateRepository2(opts.repo, "repository");
  } else {
    repo = loadRepository2({
      eventFile: opts.eventFile,
      repositoryFile: opts.repositoryFile,
      cwd,
      allowStdin: opts.allowStdin === true,
      stdin: opts.stdin
    });
  }
  const refusals = [];
  const warnings = [];
  const notes = [];
  refusals.push(...checkRepositoryIdentity(repo, { repository: opts.repository, repositoryId: opts.repositoryId }));
  const { core, diagnostics } = coreOf({
    repo,
    previewGuide: () => workingGuide(cwd),
    readme: readLocal(cwd, FILES.readme),
    thumb: readLocal(cwd, FILES.thumb),
    icon: readLocal(cwd, FILES.icon)
  });
  let facts = null;
  let text = null;
  let kindMatches = false;
  if (kindGiven) {
    const p2 = resolve2(cwd, opts[kindGiven]);
    try {
      if (!statSync2(p2).isFile()) throw new UsageError(`${kindGiven} ${opts[kindGiven]}: not a file`);
      text = readFileSync3(p2, "utf8");
    } catch (err) {
      if (err instanceof UsageError) throw err;
      throw new UsageError(`${kindGiven} ${opts[kindGiven]}: ${err.code === "ENOENT" ? "no such file" : err.message}`);
    }
    const parsed = readPackage(text);
    kindMatches = parsed.kind === kindGiven;
    if (!kindMatches) {
      refusals.push(
        parsed.kind ? `it is a ${KINDS[parsed.kind].label}, not a ${KINDS[kindGiven].label}; pass it as ${parsed.kind}` : kindGiven === "formula" ? 'no "class <Name> < Formula" line: not a Formula' : 'no "cask "<token>" do" line: not a Cask'
      );
    }
    facts = factsOf(text, kindGiven, name);
  }
  const packageChecked = facts !== null;
  const service = facts ? serviceOf(facts, opts) : null;
  const card = facts ? cardFacts(text, facts.package) : { platforms: null, binaries: null, apps: null, version_command: null, macos: null };
  if (facts && kindMatches && !card.platforms.length) refusals.push(`the ${facts.package} of ${name}: ${NO_PLATFORMS}`);
  const preview = {
    repository_id: core.repository_id,
    repository: core.repository,
    project: { name, ...core.project },
    thumb: core.thumb,
    icon: core.icon,
    package: facts ? facts.package : null,
    service,
    ...card
  };
  const formErrors = diagnostics.filter((d) => d.class === "form-error");
  if (formErrors.some((d) => d.field === "project.series" || AXES.some((a) => d.field === `project.${a}`))) {
    refusals.push(occupancy(repo.topics, repo.is_template).text);
  }
  for (const d of formErrors) refusals.push(diagnosticText(d, { refused: true }));
  if (facts) {
    const mismatch = kindAgainstFact(core.project.kind, facts);
    if (mismatch) refusals.push(mismatch);
    const why = inapplicable(facts, opts);
    if (why) refusals.push(why);
  } else if (opts.serviceUrl || opts.serviceOpen) {
    warnings.push("service-url and service-open are not checked against a package file: there is none");
  }
  for (const d of diagnostics.filter((x) => x.class === "warning")) warnings.push(diagnosticText(d));
  if (facts) warnings.push(...channelWarnings(core.project, facts, service));
  const p = core.project;
  notes.push(`axes: kind ${p.kind ?? "-"}, theme ${p.theme ?? "-"}, family ${p.family ?? "-"}, status ${p.status ?? "-"}`);
  for (const u of unknownAxes(p)) {
    notes.push(`${u.axis}--${u.value}: not among the values in use (${DICTIONARIES[u.axis].join(", ")}); the catalog shows it as it is`);
  }
  if (repo.fork && !p.upstream) {
    notes.push("project.upstream is null: repository is a fork, but parent.full_name is not in the input; publish reads it from the GitHub API");
  }
  if (!packageChecked) {
    notes.push("package not checked: no formula or cask input; pass one to compare the declared kind and read package facts");
  }
  return { name, preview, diagnostics, warnings, refusals, notes, packageChecked };
}

// scripts/offline.mjs
import { createHash as createHash2 } from "node:crypto";
import { appendFileSync, existsSync as existsSync3, mkdirSync as mkdirSync2, readdirSync as readdirSync3, readFileSync as readFileSync4, rmSync as rmSync3, statSync as statSync3, writeFileSync as writeFileSync3 } from "node:fs";
import { dirname as dirname2, join as join5, relative, resolve as resolve3, sep } from "node:path";
var sha1 = (s) => createHash2("sha1").update(s).digest("hex");
var json = (p) => JSON.parse(readFileSync4(p, "utf8"));
var maybe = (p) => existsSync3(p) ? readFileSync4(p) : null;
var fileAnswer = (path3, bytes) => ({ type: "file", name: path3.split("/").at(-1), path: path3, sha: sha1(bytes), size: bytes.length, encoding: "base64", content: bytes.toString("base64") });
var refuseMethod = (method, path3) => {
  throw new APIError(`${method} ${path3}: the snapshots answer GET requests only`, 405);
};
var SNAPSHOT_FILES = { "README.md": "README.md", "docs/public/thumb.png": "thumb.png", "docs/public/icon.svg": "icon.svg" };
function loadSnapshots(dir, { overlay = null } = {}) {
  const over = overlay && existsSync3(join5(overlay, "overlay-target.json")) ? json(join5(overlay, "overlay-target.json")).projects ?? {} : {};
  const repos = /* @__PURE__ */ new Map();
  for (const entry of readdirSync3(dir).sort()) {
    const base2 = join5(dir, entry);
    if (!statSync3(base2).isDirectory() || !existsSync3(join5(base2, "repo.json"))) continue;
    const variants = [];
    const add = (path3, kind, block) => {
      if (!existsSync3(join5(path3, "repo.json"))) return;
      const repo = json(join5(path3, "repo.json"));
      const o = over[repo.full_name];
      if (o?.add_topics) repo.topics = [...repo.topics ?? [], ...o.add_topics];
      const media = o?.thumb && overlay ? join5(overlay, "media", block, "thumb.png") : null;
      variants.push({
        kind,
        block,
        dir: path3,
        repo,
        release: existsSync3(join5(path3, "release.json")) ? json(join5(path3, "release.json")) : null,
        files: existsSync3(join5(path3, "files.json")) ? json(join5(path3, "files.json")) : {},
        thumb: media && existsSync3(media) ? media : null
      });
    };
    add(base2, "main", entry);
    add(join5(base2, "head"), "head", `${entry}--head`);
    const tags = join5(base2, "tags");
    if (existsSync3(tags)) for (const t of readdirSync3(tags).sort()) add(join5(tags, t), "tag", `${entry}--${t}`);
    const main2 = variants[0];
    repos.set(main2.repo.full_name.toLowerCase(), { entry, repo: main2.repo, variants });
  }
  return repos;
}
function readVariantFile(v, path3) {
  if (path3 === "docs/public/thumb.png" && v.thumb) return readFileSync4(v.thumb);
  const name = SNAPSHOT_FILES[path3];
  return name ? maybe(join5(v.dir, name)) : null;
}
function replayClient(dir, { assets = null, overlay = null, variant = null } = {}) {
  const repos = loadSnapshots(dir, { overlay });
  const byId = new Map([...repos.values()].map((r) => [r.repo.id, r]));
  const requests = [];
  const assetFiles = /* @__PURE__ */ new Map();
  const releaseAssets = (r, tag) => {
    const sums = assets ? join5(assets, r.entry, tag, "checksums.txt") : null;
    if (!sums || !existsSync3(sums)) return [];
    const names2 = [...readFileSync4(sums, "utf8").matchAll(/^[0-9a-fA-F]{64} [ *](\S.*?)\s*$/gm)].map((m) => m[1]);
    return [...names2, "checksums.txt"].map((name) => {
      const id = Number.parseInt(sha1(`${r.entry}/${tag}/${name}`).slice(0, 12), 16);
      assetFiles.set(id, name === "checksums.txt" ? sums : null);
      return { id, name };
    });
  };
  const tagged = (r, tag) => r.variants.find((v) => v.kind !== "head" && v.release?.tag_name === tag);
  const atRef = (r, ref) => {
    if (ref && ref !== r.repo.default_branch) {
      return r.variants.find((v) => v.kind !== "head" && (v.release?.tag_name === ref || v.release?.sha === ref)) ?? r.variants.find((v) => v.files.ref_sha === ref) ?? null;
    }
    if (variant) return r.variants.find((v) => v.kind === variant) ?? null;
    return r.variants.find((v) => v.kind === "main" && v.files.ref_kind === "default_branch") ?? r.variants.find((v) => v.kind === "head") ?? null;
  };
  const tagObject = (sha) => sha1(`tag object ${sha}`);
  const rest = async (method, path3) => {
    requests.push({ method, path: path3 });
    if (method !== "GET") refuseMethod(method, path3);
    const url = new URL(path3, "http://replay");
    const p = decodeURIComponent(url.pathname);
    let m;
    if (m = /^\/repositories\/(\d+)$/.exec(p)) {
      const r2 = byId.get(Number(m[1]));
      return r2 ? structuredClone(r2.repo) : null;
    }
    if (!(m = /^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/.exec(p))) return null;
    const r = repos.get(`${m[1]}/${m[2]}`.toLowerCase());
    if (!r) return null;
    const rest2 = m[3] ?? "";
    if (rest2 === "") return structuredClone(r.repo);
    const commitOf = (v) => v.files.ref_sha ?? v.release?.sha ?? sha1(v.block);
    if (rest2.startsWith("/commits/")) {
      const v = atRef(r, rest2.slice("/commits/".length));
      return v ? { sha: commitOf(v) } : null;
    }
    if (rest2.startsWith("/git/trees/")) {
      const ref = rest2.slice("/git/trees/".length);
      const v = r.variants.find((v2) => commitOf(v2) === ref);
      if (v) {
        const guide = workingGuide(v.dir);
        return { truncated: false, tree: guide ? [{ path: ".github", type: "tree", mode: "040000", sha: sha1(v.dir) }] : [] };
      }
      const parent = r.variants.find((v2) => sha1(v2.dir) === ref);
      if (!parent) return null;
      const bytes = workingGuide(parent.dir);
      return { truncated: false, tree: [{ path: "hugs.json", type: "blob", mode: "100644", sha: sha1(bytes), size: bytes.length }] };
    }
    if (rest2.startsWith("/git/blobs/")) {
      for (const v of r.variants) {
        const bytes = workingGuide(v.dir);
        if (bytes && rest2 === `/git/blobs/${sha1(bytes)}`) return fileAnswer(".github/hugs.json", bytes);
      }
    }
    if (rest2 === "/tags") {
      const f = join5(dir, r.entry, "tags.json");
      if ((url.searchParams.get("page") ?? "1") !== "1" || !existsSync3(f)) return [];
      return (json(f).names ?? []).map((name) => ({ name }));
    }
    if (rest2 === "/releases") {
      if ((url.searchParams.get("page") ?? "1") !== "1") return [];
      return r.variants.filter((v) => v.kind !== "head" && v.release?.published_at).map((v) => ({ tag_name: v.release.tag_name, draft: false, prerelease: v.release.prerelease === true }));
    }
    if (m = /^\/releases\/tags\/(.+)$/.exec(rest2)) {
      const v = tagged(r, m[1]);
      if (!v || !v.release.published_at) return null;
      const { tag_name, name, published_at, prerelease } = v.release;
      return { tag_name, name, published_at, prerelease: prerelease === true, draft: false, assets: releaseAssets(r, tag_name) };
    }
    if (m = /^\/git\/ref\/tags\/(.+)$/.exec(rest2)) {
      const v = tagged(r, m[1]);
      if (!v) return null;
      const annotated = v.release.tag_object === "annotated";
      return { ref: `refs/tags/${m[1]}`, object: annotated ? { type: "tag", sha: tagObject(v.release.sha) } : { type: "commit", sha: v.release.sha } };
    }
    if (m = /^\/git\/tags\/([0-9a-f]{40})$/.exec(rest2)) {
      const v = r.variants.find((x) => x.release?.sha && tagObject(x.release.sha) === m[1]);
      return v ? { sha: m[1], object: { type: "commit", sha: v.release.sha } } : null;
    }
    if (m = /^\/contents\/(.+)$/.exec(rest2)) {
      const v = atRef(r, url.searchParams.get("ref"));
      if (!v) return null;
      const bytes = readVariantFile(v, m[1]);
      return bytes ? fileAnswer(m[1], bytes) : null;
    }
    return null;
  };
  const graphql = async () => {
    throw new APIError("graphql: the snapshots are read-only", 405);
  };
  const asset = async (path3) => {
    requests.push({ method: "GET", path: path3 });
    const m = /\/releases\/assets\/(\d+)$/.exec(path3);
    if (!m || !assetFiles.has(Number(m[1]))) return null;
    const file2 = assetFiles.get(Number(m[1]));
    return file2 ? readFileSync4(file2) : Buffer.alloc(0);
  };
  return { rest, graphql, asset, requests, repos };
}
var ROOT_COMMIT = sha1("brew-action local tap root");
function localTapClient(dir, { catalog, gate, journal = join5(dir, ".brew-action") } = {}) {
  const root = resolve3(dir);
  const jdir = resolve3(journal);
  const commitsFile = join5(jdir, "commits.jsonl");
  const tagsFile = join5(jdir, "tags.json");
  const commits = () => existsSync3(commitsFile) ? readFileSync4(commitsFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  const head = () => commits().at(-1)?.oid ?? ROOT_COMMIT;
  const tags = () => existsSync3(tagsFile) ? json(tagsFile) : {};
  const known = (sha) => sha === ROOT_COMMIT || commits().some((c) => c.oid === sha);
  const inside = (path3) => {
    const abs = resolve3(root, path3);
    if (abs !== root && !abs.startsWith(root + sep)) throw new APIError(`${path3}: outside the tap`, 422);
    if (abs === jdir || abs.startsWith(jdir + sep)) throw new APIError(`${path3}: the journal is not a file of the tap`, 422);
    return abs;
  };
  const prefix = `/repos/${catalog}`;
  const rest = async (method, path3, body) => {
    const url = new URL(path3, "http://local");
    const p = decodeURIComponent(url.pathname);
    if (!p.startsWith(`${prefix}/`)) return null;
    const sub = p.slice(prefix.length);
    let m;
    if (method === "GET" && sub === "/git/ref/heads/main") return { ref: "refs/heads/main", object: { sha: head(), type: "commit" } };
    if (method === "GET" && sub === "/actions/organization-variables") {
      const variables = gate === void 0 ? [] : [{ name: "PUB_BREW", value: gate }];
      return { total_count: variables.length, variables };
    }
    if (method === "GET" && (m = /^\/contents\/(.+)$/.exec(sub))) {
      const ref = url.searchParams.get("ref");
      if (ref && !known(ref) && ref !== "main") return null;
      if (ref && ref !== "main" && ref !== head()) throw new APIError(`GET ${path3}: the local tap keeps main only, not ${ref}`, 422);
      const abs = inside(m[1]);
      if (!existsSync3(abs)) return null;
      if (statSync3(abs).isDirectory()) {
        return readdirSync3(abs).sort().filter((n) => resolve3(abs, n) !== jdir).map((n) => ({
          type: statSync3(join5(abs, n)).isDirectory() ? "dir" : "file",
          name: n,
          path: `${m[1]}/${n}`
        }));
      }
      return fileAnswer(m[1], readFileSync4(abs));
    }
    if (method === "GET" && (m = /^\/git\/ref\/tags\/(.+)$/.exec(sub))) {
      const sha = tags()[m[1]];
      return sha ? { ref: `refs/tags/${m[1]}`, object: { sha, type: "commit" } } : null;
    }
    if (method === "POST" && sub === "/git/refs") {
      const tag = String(body?.ref ?? "").replace(/^refs\/tags\//, "");
      const all = tags();
      if (all[tag]) throw new APIError(`POST ${path3}: 422 Reference already exists`, 422);
      if (!known(body.sha)) throw new APIError(`POST ${path3}: 422 Object does not exist`, 422);
      all[tag] = body.sha;
      mkdirSync2(jdir, { recursive: true });
      writeFileSync3(tagsFile, `${JSON.stringify(all, null, 2)}
`);
      return { ref: body.ref, object: { sha: body.sha, type: "commit" } };
    }
    if (method === "GET" && (m = /^\/commits\/([0-9a-f]{40})$/.exec(sub))) {
      const c = commits().find((x) => x.oid === m[1]);
      if (!c) return m[1] === ROOT_COMMIT ? { sha: m[1], commit: { message: "root", verification: { verified: false, reason: "unsigned" } } } : null;
      return { sha: c.oid, commit: { message: c.message, verification: { verified: true, reason: "valid" } } };
    }
    if (method === "GET" && sub === "/commits") {
      const all = commits();
      const at = all.findIndex((c) => c.oid === url.searchParams.get("sha"));
      const file2 = url.searchParams.get("path");
      const hit = all.slice(0, at + 1).reverse().find((c) => c.additions.includes(file2) || c.deletions.includes(file2));
      return hit ? [{ sha: hit.oid }] : [];
    }
    if (method === "GET") return null;
    throw new APIError(`${method} ${path3}: the local tap does not answer it`, 405);
  };
  const graphql = async (query, variables) => {
    const input2 = variables?.input;
    if (!/createCommitOnBranch/.test(query) || !input2) throw new APIError("graphql: the local tap answers createCommitOnBranch only", 405);
    const now = head();
    if (input2.expectedHeadOid !== now) {
      const err = new APIError(`graphql: Expected branch to point to "${input2.expectedHeadOid}" but it did not`, 200);
      err.graphql = [{ type: "STALE_DATA", message: err.message }];
      throw err;
    }
    const additions2 = input2.fileChanges?.additions ?? [];
    const deletions = input2.fileChanges?.deletions ?? [];
    for (const d of deletions) {
      if (!existsSync3(inside(d.path))) {
        const err = new APIError(`graphql: A path was requested for deletion which does not exist as of commit oid \`${now}\``, 200);
        err.graphql = [{ type: "UNPROCESSABLE", message: err.message }];
        throw err;
      }
    }
    for (const a of additions2) {
      const abs = inside(a.path);
      mkdirSync2(dirname2(abs), { recursive: true });
      writeFileSync3(abs, Buffer.from(a.contents, "base64"));
    }
    for (const d of deletions) {
      const abs = inside(d.path);
      rmSync3(abs);
      for (let up = dirname2(abs); up !== root && readdirSync3(up).length === 0; up = dirname2(up)) rmSync3(up, { recursive: true });
    }
    const message = input2.message.body ? `${input2.message.headline}

${input2.message.body}` : input2.message.headline;
    const oid2 = sha1(`${now}
${message}
${JSON.stringify(additions2.map((a) => [a.path, sha1(a.contents)]))}
${JSON.stringify(deletions)}`);
    mkdirSync2(jdir, { recursive: true });
    appendFileSync(commitsFile, `${JSON.stringify({ oid: oid2, parent: now, message, additions: additions2.map((a) => a.path), deletions: deletions.map((d) => d.path) })}
`);
    return { createCommitOnBranch: { commit: { oid: oid2, url: `file://${root}#${oid2}` } } };
  };
  const asset = async () => null;
  return { rest, graphql, asset, dir: root, journal: jdir, head, commits, tags };
}
function clientsFromEnv(env, { token = "", githubToken = "", catalog = "" } = {}) {
  const source = env.BREW_ACTION_SNAPSHOTS ? replayClient(env.BREW_ACTION_SNAPSHOTS, { assets: env.BREW_ACTION_ASSETS || null, overlay: env.BREW_ACTION_OVERLAY || null }) : client(githubToken);
  const tap = env.BREW_ACTION_TAP_DIR ? localTapClient(env.BREW_ACTION_TAP_DIR, { catalog, gate: env.BREW_ACTION_PUB_BREW, journal: env.BREW_ACTION_TAP_JOURNAL || void 0 }) : client(token);
  const offline = Boolean(env.BREW_ACTION_SNAPSHOTS || env.BREW_ACTION_TAP_DIR);
  const github = (env.GITHUB_API_URL || "https://api.github.com").replace(/\/$/, "") === "https://api.github.com";
  return { source, tap, offline, raw: offline || !github ? null : rawOwnership };
}

// scripts/gate.mjs
var VARIABLE = "PUB_BREW";
var FORM = '{"<repository id>": "owner/repo"}';
var ID2 = /^[1-9][0-9]*$/;
var OWNER_REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
var isId2 = (key) => ID2.test(key) && Number.isSafeInteger(Number(key));
function registryOf(value) {
  let registry;
  try {
    registry = JSON.parse(value);
  } catch {
    return { error: `${VARIABLE} is not valid JSON` };
  }
  if (!registry || typeof registry !== "object" || Array.isArray(registry)) return { error: `${VARIABLE} is not a JSON object; the gate is ${FORM}` };
  if (!Object.keys(registry).every(isId2)) return { error: `${VARIABLE}: a key is not a repository id; the gate is ${FORM}` };
  if (!Object.values(registry).every((v) => typeof v === "string" && OWNER_REPO.test(v))) {
    return { error: `${VARIABLE}: a value is not an owner/repo string; the gate is ${FORM}` };
  }
  return { registry };
}
function decide(registry, { repositoryId, repository }) {
  const key = String(repositoryId);
  if (!Object.hasOwn(registry, key)) return { admitted: false };
  return { admitted: true, stale: registry[key].toLowerCase() !== String(repository).toLowerCase() };
}
var FORM_GUARD = 'type == "object" and (keys | all(test("^[1-9][0-9]*$"))) and all(.[]; type == "string")';
var FORM_ERROR = `error("${VARIABLE} is not in the form {\\"<repository id>\\": \\"owner/repo\\"}")`;
function registration({ catalog, repository, first = false }) {
  const [org, repo] = catalog.split("/");
  const id = `id="$(gh api repos/${repository} -q .id)"`;
  const check2 = `gh variable get ${VARIABLE} --org ${org} | jq -e --arg id "$id" '.[$id] != null'`;
  if (first) {
    return `gh api orgs/${org}/actions/variables/${VARIABLE} 2>&1 >/dev/null | grep -q 'HTTP 404' && ${id} && v="$(jq -cn --arg id "$id" --arg r ${repository} '{($id): $r}')" && gh variable set ${VARIABLE} --org ${org} --visibility selected --repos ${repo} --body "$v" && ${check2}`;
  }
  return `${id} && v="$(gh variable get ${VARIABLE} --org ${org})" && v="$(printf '%s' "$v" | jq -ce --arg id "$id" --arg r ${repository} 'if ${FORM_GUARD} then . + {($id): $r} else ${FORM_ERROR} end')" && gh api -X PATCH orgs/${org}/actions/variables/${VARIABLE} -f value="$v" >/dev/null && ${check2}`;
}
function sharing({ catalog }) {
  const org = catalog.split("/")[0];
  return `gh api -X PUT orgs/${org}/actions/variables/${VARIABLE}/repositories/$(gh api repos/${catalog} -q .id)`;
}
async function admitted({ rest, catalog, repository, repositoryId }) {
  let found = null;
  try {
    for (let page = 1; page <= 50 && found === null; page++) {
      const res = await rest("GET", `/repos/${catalog}/actions/organization-variables?per_page=30&page=${page}`);
      if (!res) return { status: "refused", reason: `${catalog}: the organization variables are not readable (404); install the App on it, then run the job again` };
      const vars = res.variables ?? [];
      found = vars.find((v) => v.name === VARIABLE) ?? null;
      if (!vars.length || page * 30 >= (res.total_count ?? 0)) break;
    }
  } catch (err) {
    const status = Number(err?.status ?? 0);
    if (status === 401 || status === 403) {
      return {
        status: "refused",
        reason: `${catalog}: the token cannot read the organization variables shared with it (${status}); grant the App the repository permission Variables: read and mint the token without permission-* inputs, or wait out a rate limit, then run the job again`
      };
    }
    return { status: "refused", reason: `${catalog}: the organization variables could not be read (${status || "no response"}); run the job again` };
  }
  if (!found) {
    return {
      status: "refused",
      reason: `${catalog} has no ${VARIABLE} shared with it, so it admits no repository. The owner of ${catalog.split("/")[0]} shares the variable with the tap, if the organization has one: ${sharing({ catalog })}; or creates it with the first repository: ${registration({ catalog, repository, first: true })}. Then run the job again.`
    };
  }
  const parsed = registryOf(found.value);
  if (parsed.error) return { status: "refused", reason: `${catalog}: ${parsed.error}; the owner fixes the variable` };
  const command = registration({ catalog, repository });
  const d = decide(parsed.registry, { repositoryId, repository });
  if (!d.admitted) {
    return { status: "refused", reason: `${catalog} does not admit ${repository} (repository ${repositoryId}). The owner admits it: ${command}. Then run the job again.` };
  }
  return {
    status: "admitted",
    warning: d.stale ? `${catalog} admits ${repository} by its id, but the value of its key in ${VARIABLE} does not name ${repository}; the owner may bring it up to date: ${command}` : null,
    command: d.stale ? command : null
  };
}

// scripts/tap.mjs
var ATTEMPTS = 5;
var refuse4 = (message) => {
  throw new RefusedError(message);
};
var isStale = (err) => (err.graphql || []).some((e) => e.type === "STALE_DATA" || /expected branch to point to/i.test(e.message || ""));
var backoff = (attempt) => 1e3 * 2 ** (attempt - 1) + Math.floor(Math.random() * 500);
var CREATE_COMMIT = `
mutation ($input: CreateCommitOnBranchInput!) {
  createCommitOnBranch(input: $input) {
    commit { oid url }
  }
}`;
async function headOf(rest, catalog) {
  const ref = await rest("GET", `/repos/${catalog}/git/ref/heads/main`);
  if (!ref) refuse4(`${catalog}: no main branch, or the token can't read it`);
  return ref.object.sha;
}
async function tapFile(rest, catalog, path3, ref) {
  const f = await fileAt(rest, catalog, path3, ref);
  if (f && f.type !== "file") refuse4(`${catalog}: ${path3} is not a file; a maintainer has to look at it`);
  return f?.bytes ?? null;
}
async function tapList(rest, catalog, path3, ref) {
  const f = await fileAt(rest, catalog, path3, ref);
  if (!f) return [];
  if (f.type !== "dir") refuse4(`${catalog}: ${path3} is not a directory; a maintainer has to look at it`);
  return f.entries.map((e) => ({ type: e.type, name: e.name ?? e.path.split("/").at(-1), path: e.path }));
}
async function commitOn(graphql, catalog, { head, headline, body, additions: additions2, deletions }) {
  try {
    const data = await graphql(CREATE_COMMIT, {
      input: {
        branch: { repositoryNameWithOwner: catalog, branchName: "main" },
        message: { headline, body },
        expectedHeadOid: head,
        fileChanges: { additions: additions2, deletions }
      }
    });
    return data.createCommitOnBranch.commit;
  } catch (err) {
    if (isStale(err)) return null;
    throw err;
  }
}
async function lastCommit(rest, catalog, path3, head) {
  const commits = await rest("GET", `/repos/${catalog}/commits?sha=${head}&path=${encodeURIComponent(path3)}&per_page=1`);
  return commits?.[0]?.sha ?? null;
}
async function notPublication(rest, catalog, sha, { name, tag, caller, sources = [caller], publishers = [PUBLISHER] }) {
  const c = await rest("GET", `/repos/${catalog}/commits/${sha}`);
  if (!c) return `${sha} is not a commit of ${catalog}`;
  const message = c.commit?.message ?? "";
  const headline = message.split("\n")[0];
  const t = parseTrailers(message);
  const why = [];
  if (headline !== `chore(${name}): publish ${tag}`) why.push(`its headline is "${headline}"`);
  if (!publishers.some((p) => t.publisher?.startsWith(`${p}@`))) why.push(`it has no Publisher trailer of ${publishers.join(" or ")}`);
  if (!sources.some((s) => t.repository?.toLowerCase() === s.toLowerCase())) why.push(`its Source is ${t.repository ?? "missing"}, not ${caller}`);
  if (!c.commit?.verification?.verified) why.push("GitHub does not verify it");
  return why.length ? `${sha.slice(0, 12)}: ${why.join(", ")}` : null;
}
async function existingTag(rest, catalog, ctag, who) {
  const ref = await rest("GET", `/repos/${catalog}/git/ref/tags/${encodePath(ctag)}`);
  if (!ref) return null;
  let sha = ref.object.sha;
  if (ref.object.type === "tag") sha = (await rest("GET", `/repos/${catalog}/git/tags/${sha}`))?.object?.sha ?? sha;
  const why = await notPublication(rest, catalog, sha, who);
  if (why) {
    refuse4(`${catalog}: ${ctag} already tags a commit that is not a publication of ${who.name} ${who.tag} by brew-action (${why}); a tag never moves, a maintainer has to look at it`);
  }
  return sha;
}
async function createTag(rest, catalog, ctag, sha, who, log) {
  try {
    await rest("POST", `/repos/${catalog}/git/refs`, { ref: `refs/tags/${ctag}`, sha });
  } catch (err) {
    if (err.status !== 422) throw err;
    const again = await existingTag(rest, catalog, ctag, who);
    if (!again) throw err;
    log(`${ctag} was created meanwhile at ${again}`);
    return again;
  }
  log(`tagged ${sha} ${ctag}`);
  return sha;
}
async function tagHeld(rest, catalog, ctag, paths, head, who, { log, warn }) {
  const reasons = [];
  for (const sha of new Set(await Promise.all(paths.map((p) => lastCommit(rest, catalog, p, head))))) {
    if (!sha) continue;
    const why = await notPublication(rest, catalog, sha, who);
    if (!why) return createTag(rest, catalog, ctag, sha, who, log);
    reasons.push(why);
  }
  warn(`${catalog} holds ${who.name} ${who.tag}, but no publication commit of brew-action wrote it (${reasons.join("; ") || "no commit found"}); ${ctag} is not created: it tags publications only`);
  return "";
}
function diff(before2, after) {
  const a = before2 ? before2.split("\n") : [];
  const b = after.split("\n");
  if (a.length * b.length > 4e6) return [...a.map((l) => `- ${l}`), ...b.map((l) => `+ ${l}`)].join("\n");
  const n = a.length;
  const m = b.length;
  const lcs = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i2 = n - 1; i2 >= 0; i2--) for (let j2 = m - 1; j2 >= 0; j2--) lcs[i2][j2] = a[i2] === b[j2] ? lcs[i2 + 1][j2 + 1] + 1 : Math.max(lcs[i2 + 1][j2], lcs[i2][j2 + 1]);
  const out = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      out.push(`  ${a[i]}`);
      i++;
      j++;
    } else if (j < m && (i >= n || lcs[i][j + 1] >= lcs[i + 1][j])) out.push(`+ ${b[j++]}`);
    else out.push(`- ${a[i++]}`);
  }
  return out.join("\n");
}

// scripts/showcase.mjs
var CONFIG = "hugs.json";
var refuse5 = (message) => {
  throw new RefusedError(message);
};
function acceptsOf(text, { catalog }) {
  if (text === null || text === void 0) return `${catalog} has no ${CONFIG}: it is not a showcase of Hugs; its owner adds the configuration of a tap, {"schema": ${CONTRACT}, "type": "${TYPE}", "site": "https://<host>"}`;
  let config;
  try {
    config = JSON.parse(text);
  } catch {
    return `${catalog}: ${CONFIG} is not JSON; its owner fixes it`;
  }
  if (config === null || typeof config !== "object" || Array.isArray(config)) return `${catalog}: ${CONFIG} is not a JSON object; its owner fixes it`;
  if (config.type !== TYPE) return `${catalog} is a showcase of type ${JSON.stringify(config.type ?? null)}, not ${TYPE}: brew-action publishes into a tap; name the tap in catalog-repository`;
  if (!Number.isInteger(config.schema)) return `${catalog}: ${CONFIG} names no contract number (schema); its owner fixes it`;
  if (config.schema < CONTRACT) return `${catalog} accepts contract ${config.schema}, and this action writes contract ${CONTRACT}: the tap moves to a version of Hugs that accepts ${CONTRACT} first`;
  return null;
}
async function checkShowcase(rest, catalog, ref) {
  const bytes = await tapFile(rest, catalog, CONFIG, ref);
  const text = bytes === null ? null : bytes.toString("utf8");
  const why = acceptsOf(text, { catalog });
  if (why) refuse5(why);
  return JSON.parse(text);
}

// scripts/publish.mjs
var sleep2 = (ms) => new Promise((resolve5) => setTimeout(resolve5, ms));
var refuse6 = (message) => {
  throw new RefusedError(message);
};
var revokedInTap = (name) => `${name} is revoked in the tap; a maintainer lifts the revocation first`;
var isId3 = (id) => Number.isSafeInteger(id) && id > 0;
function recordId(catalog, path3, bytes) {
  const r = parseRecord(bytes);
  if (r === null || typeof r !== "object" || Array.isArray(r)) refuse6(`${catalog}: ${path3} is not a JSON object; a maintainer has to look at it`);
  if (isId3(r.repository_id)) return r.repository_id;
  if (isFormer(r) && r.repository_id === void 0 && typeof r.repository === "string") return void 0;
  refuse6(`${catalog}: ${path3} names no repository_id of a repository; a maintainer has to look at it`);
}
async function recordsOf(rest, catalog, name, ref) {
  const out = [];
  const card = await tapFile(rest, catalog, recordPath(name), ref);
  if (card) out.push({ path: recordPath(name), id: recordId(catalog, recordPath(name), card) });
  const dir = historyDir(name);
  for (const e of await tapList(rest, catalog, dir, ref)) {
    const at = `${dir}/${e.name}`;
    if (e.type !== "file" || !e.name.endsWith(".json")) refuse6(`${catalog}: ${at} is not a file of a version; a maintainer has to look at it`);
    const v = parseRecord(await tapFile(rest, catalog, at, ref));
    if (v === null || typeof v !== "object" || !isId3(v.repository_id)) refuse6(`${catalog}: ${at} names no repository_id of a repository; a maintainer has to look at it`);
    out.push({ path: at, id: v.repository_id });
  }
  return out;
}
async function owning(rest, catalog, name, head, repo, src = null) {
  let entries;
  try {
    entries = readOwnership(await tapFile(rest, catalog, FILE, head), { isName: isPackageName });
  } catch (err) {
    if (err instanceof OwnershipError) refuse6(`${catalog}: ${err.message}`);
    throw err;
  }
  const c = claim(entries, name, repo.id, repo.full_name);
  if (c.status === "held") refuse6(heldBy(name, c.entry));
  const line = entries.get(name);
  const records = await recordsOf(rest, catalog, name, head);
  for (const r of records) {
    if (line && r.id !== void 0 && String(r.id) !== line.id) refuse6(`${catalog}: ${notHolder(r.path, r.id, name, line)}`);
    if (!line && r.id !== repo.id) {
      refuse6(`${catalog}: ${r.path} is of ${r.id === void 0 ? "a repository named only by name" : `repository ${r.id}`}, and ${FILE} has no line of ${name}; the tap is inconsistent, a maintainer fixes it`);
    }
  }
  if (!line && !records.some((r) => r.path === recordPath(name))) {
    for (const k of Object.values(KINDS)) {
      const p = `${k.dir}/${name}.rb`;
      const b = await tapFile(rest, catalog, p, head);
      if (b && !await installsFrom(b.toString("utf8"), repo, src)) refuse6(`${catalog}: ${p} is in the tap, and neither ${FILE} nor a card of this repository says whose ${name} is; the tap is inconsistent, a maintainer fixes it`);
    }
  }
  return c.status === "yours" ? null : { bytes: Buffer.from(formatOwnership(c.entries)), notice: c.notice };
}
async function installsFrom(text, repo, src) {
  const sources = sourcesOf(text);
  if (sources.size !== 1) return false;
  const [only] = sources;
  if (only === repo.full_name.toLowerCase()) return true;
  const found = src ? await src("GET", `/repos/${only}`).catch(() => null) : null;
  return found?.id === repo.id;
}
var publisherRepository = (publisher) => /^([A-Za-z0-9-]+\/[A-Za-z0-9._-]+)@v\d+\.\d+\.\d+$/.exec(publisher || "")?.[1] ?? null;
var publisherVersion = (publisher, publishers = [PUBLISHER]) => {
  const m = /^([^@\s]+)@(v\d+\.\d+\.\d+)$/.exec(publisher || "");
  return m && publishers.includes(m[1]) ? m[2] : null;
};
async function sourceRepository(rest, repository, repositoryId) {
  const repo = await rest("GET", `/repos/${repository}`);
  if (!repo) refuse6(`${repository}: the repository is not readable with the github-token`);
  if (repositoryId && Number(repositoryId) !== repo.id) refuse6(`${repository} has id ${repo.id}, but the workflow runs in repository ${repositoryId}`);
  return repo;
}
async function sourceRelease(src, repository, tag, sha = "") {
  const release = await releaseOf(src.rest, repository, tag);
  if (!release) refuse6(`${repository}: no published release ${tag}; run the brew job after the release is published`);
  if (release.prerelease) refuse6(`${repository} ${tag}: GitHub marks the release as a prerelease; the tap takes stable releases only`);
  const commit = await tagCommit(src.rest, repository, tag);
  if (!commit) refuse6(`${repository}: no tag ${tag}, or it names no commit`);
  if (sha && sha !== commit) refuse6(`${repository} ${tag} points at ${commit}, but the workflow runs on ${sha}`);
  const checksums = await checksumsOf(src, repository, release);
  return { release, assets: new Set((release.assets || []).map((a) => a.name)), sha: commit, checksums };
}
function acceptedNeighbors(input2, { catalog, name, cue, check: check2 = vet, warn }) {
  const accepted = neighborsOf(input2, { catalog });
  for (const w of accepted.warnings) warn(`${name}: ${w}`);
  if (accepted.errors.length) refuse6(`${name}: ${accepted.errors.join("; ")}`);
  if (accepted.neighbors.length) {
    const invalid = check2(cue, JSON.stringify(accepted.neighbors), "#Neighbors");
    if (invalid.length) refuse6(`${name}: links: a link of no form of the contract (#Neighbor):
${invalid.join("\n")}`);
  }
  return accepted.neighbors;
}
function checkServiceInputs(facts, { serviceUrl = "", serviceOpen = "" }) {
  if (serviceUrl && !SERVICE_URL.test(serviceUrl)) throw new UsageError(`service-url ${serviceUrl} is not http://<name>.localhost:<port>/`);
  if (serviceOpen && (serviceOpen !== serviceOpen.trim() || /\s{2}|[\p{Cc}]/u.test(serviceOpen))) throw new UsageError("service-open: one line of text with single spaces");
  const why = inapplicable(facts, { serviceUrl, serviceOpen });
  if (why) refuse6(why);
}
async function publish(opts, deps = {}) {
  const { log, notice, warn, count } = logger(deps);
  const wait = deps.wait || sleep2;
  const catalog = opts.catalog;
  const caller = opts.callerRepository;
  let tag = opts.sourceTag;
  const kind = opts.kind;
  if (!KINDS[kind]) throw new UsageError(`kind must be formula or cask, not ${kind}`);
  if (!REPOSITORY.test(caller || "")) throw new UsageError(`the caller repository ${caller} is not owner/name`);
  if (!REPOSITORY.test(catalog || "")) throw new UsageError(`catalog-repository ${catalog || "(none)"} is not owner/name: name the tap, e.g. acme/homebrew-tap`);
  if (!opts.publisher) throw new UsageError("the publisher is not known");
  const name = checkName(opts.name);
  const cat = deps.catalogClient;
  const src = deps.sourceClient;
  if (!tag) {
    tag = await latestStable(src.rest, caller);
    if (!tag) refuse6(`${caller} has no stable vX.Y.Z release to publish again`);
    log(`tag: empty input, the latest stable release of ${caller} is ${tag}`);
  }
  if (!parseVersion(tag) && !isPrerelease(tag)) throw new UsageError(`tag ${tag}: release tags look like vX.Y.Z`);
  const label = KINDS[kind].label;
  const path3 = packagePath(kind, name);
  const ctag = releaseTag(name, tag);
  const base2 = { name, version: tag, "catalog-tag": ctag, kind, path: path3 };
  const done = (decision, fields) => {
    log(`decision: ${decision}${opts.dryRun ? " (dry run, nothing written)" : ""}`);
    return { ...base2, decision, changed: false, "catalog-commit": "", warnings: count(), ...fields };
  };
  if (isPrerelease(tag)) {
    notice(`${tag} is a prerelease: the tap publishes stable releases only; nothing to do`);
    return done("skip", { "catalog-tag": "" });
  }
  await checkShowcase(cat.rest, catalog);
  log(`${catalog} is a tap of contract 1 and later`);
  const repo = await sourceRepository(src.rest, caller, opts.repositoryId);
  const gate = await admitted({ rest: cat.rest, catalog, repository: caller, repositoryId: repo.id });
  if (gate.status !== "admitted") refuse6(gate.reason);
  log(`${catalog} admits ${caller}`);
  if (gate.warning) warn(gate.warning, { title: VARIABLE, command: gate.command });
  const mark = await releaseMark(src.rest, caller, tag);
  if (mark) {
    notice(`the release ${tag} is marked a ${mark}: the tap publishes stable releases only; nothing to do`);
    return done("skip", { "catalog-tag": "" });
  }
  const release = await sourceRelease(src, caller, tag, opts.sourceSha);
  if (!release.checksums) log(`${caller} ${tag} has no checksums file: the sums of the ${label} are not compared with it`);
  const now = deps.now || (() => /* @__PURE__ */ new Date());
  const startHead = await headOf(cat.rest, catalog);
  const held = (await tapFile(cat.rest, catalog, path3, startHead))?.toString("utf8") ?? null;
  if (held !== null && isRevoked(held)) refuse6(revokedInTap(name));
  await owning(cat.rest, catalog, name, startHead, repo, src.rest);
  const heldVersion = held === null ? null : packageVersion(held);
  if (heldVersion && parseVersion(`v${heldVersion}`) && compareVersions(`v${heldVersion}`, tag) > 0) {
    return olderTag({ opts, deps, name, tag, kind, path: path3, repo, release, base: base2, done, log, notice, warn, now });
  }
  let text = opts.text;
  if (text === null || text === void 0) {
    if (heldVersion !== tag.slice(1)) refuse6(`no ${label} of ${tag}: the artifact of the release run is not here${held === null ? ` and ${catalog} has no ${path3}` : `, and ${catalog} holds ${path3} of ${heldVersion ?? "an unknown version"}`}; publish from the release run`);
    log(`${opts.file || path3}: not in the workspace; the ${label} of ${tag} is the tap's ${path3}`);
    text = held;
  } else if (held !== null && heldVersion === tag.slice(1) && held !== text) {
    refuse6(`${catalog} holds ${path3} of ${tag} with other content: the artifact of a version never changes; a maintainer has to look at it`);
  }
  const facts = factsOf(text, kind, name);
  checkServiceInputs(facts, opts);
  let fileRepository = caller;
  const named2 = sourcesOf(text);
  if (named2.size === 1 && !named2.has(caller.toLowerCase())) {
    const [former] = named2;
    const found = await src.rest("GET", `/repos/${former}`).catch(() => null);
    if (found?.id === repo.id) fileRepository = former;
  }
  const problems = checkPackage(text, { kind, name, tag, repository: fileRepository, assets: release.assets, checksums: release.checksums });
  if (problems.length) refuse6(`${opts.file || path3}: ${problems.join("; ")}`);
  log(`${caller} ${tag} (${release.sha.slice(0, 12)}) \u2192 ${catalog} ${path3}`);
  const built = await coreAt(src.rest, repo, { tag, sha: release.sha, release: release.release });
  for (const d of built.diagnostics) warn(`${name}: ${diagnosticText(d)}`);
  const service = serviceOf(facts, opts);
  const mismatch = kindAgainstFact(built.core.project.kind, facts);
  if (mismatch) warn(`${name}: ${mismatch}; the record keeps the declared kind`);
  for (const w of channelWarnings(built.core.project, facts, service)) warn(`${name}: ${w}`);
  const cue = deps.cue || await requireCue();
  const neighbors = acceptedNeighbors(opts.links, { catalog, name, cue, check: deps.vet || vet, warn });
  const record = recordOf({ profile: "published", writtenBy: opts.publisher, name, core: built.core, pkg: kind, service, facts: cardFacts(text, kind), neighbors });
  const bytes = Buffer.from(canonical(record));
  const invalid = (deps.vet || vet)(cue, bytes.toString("utf8"), "#BrewRecord");
  if (invalid.length) refuse6(`the record of ${name} does not pass the contract (#BrewRecord):
${invalid.join("\n")}`);
  const dir = recordDir(name);
  const files = /* @__PURE__ */ new Map([[path3, Buffer.from(text)], [recordPath(name), bytes]]);
  if (built.files.thumb) files.set(`${dir}/thumb.png`, built.files.thumb);
  if (built.files.icon) files.set(`${dir}/icon.svg`, built.files.icon);
  const before2 = parseRecord(await tapFile(cat.rest, catalog, recordPath(name), await headOf(cat.rest, catalog)));
  const formerly = before2?.repository_id === repo.id && typeof before2.repository === "string" ? before2.repository : null;
  const publishers = [...new Set([PUBLISHER, publisherRepository(opts.publisher)].filter(Boolean))];
  const who = { name, tag, caller, sources: [.../* @__PURE__ */ new Set([caller, ...formerly ? [formerly] : [], ...fileRepository !== caller ? [fileRepository] : []])], publishers };
  const tagged = await existingTag(cat.rest, catalog, ctag, who);
  const hpath = historyPath(name, tag);
  const hbefore = parseRecord(await tapFile(cat.rest, catalog, hpath, startHead));
  if (hbefore?.sha && hbefore.sha !== release.sha) refuse6(`${catalog}: ${hpath} names ${hbefore.sha}, but ${tag} points at ${release.sha}; a version never changes its commit`);
  const listedAt = hbefore?.listed_at ?? (tagged ? await tagDate(cat.rest, catalog, tagged) : null) ?? utc(now());
  const version = versionOf({
    repositoryId: repo.id,
    tag,
    sha: release.sha,
    publishedAt: record.published_at,
    slogan: record.slogan,
    release: record.links.release,
    listedAt,
    notes: notesOf(neighbors),
    profile: "published",
    writtenBy: opts.publisher,
    pkg: kind
  });
  const vinvalid = (deps.vet || vet)(cue, canonical(version), "#BrewVersion");
  if (vinvalid.length) refuse6(`the file of version ${tag} of ${name} does not pass the contract (#BrewVersion):
${vinvalid.join("\n")}`);
  files.set(hpath, Buffer.from(canonical(version)));
  const textBytes = Buffer.from(text);
  const keepTag = () => {
    log(`${ctag} already tags ${tagged}; a tag never moves`);
    return tagged;
  };
  for (let attempt = 1; ; attempt++) {
    const head = await headOf(cat.rest, catalog);
    const read = (p) => tapFile(cat.rest, catalog, p, head);
    const want = new Map(files);
    const owned = await owning(cat.rest, catalog, name, head, repo, src.rest);
    if (owned) want.set(FILE, owned.bytes);
    const other = packagePath(otherKind(kind), name);
    if (await read(other)) refuse6(`${catalog} holds ${other}: a name is either a Formula or a Cask; a maintainer moves it first`);
    const current = (await read(path3))?.toString("utf8") ?? null;
    if (current !== null && isRevoked(current)) refuse6(revokedInTap(name));
    if (current !== null) {
      const sources = sourcesOf(current);
      if (sources.size === 1 && !who.sources.some((x) => sources.has(x.toLowerCase()))) {
        const [former] = sources;
        const found = await src.rest("GET", `/repos/${former}`).catch(() => null);
        if (found?.id === repo.id) who.sources.push(former);
      }
      const ours2 = who.sources.map((x) => x.toLowerCase());
      if (sources.size !== 1 || !ours2.some((x) => sources.has(x))) {
        const from = [...sources].filter((x) => !ours2.includes(x)).join(", ");
        refuse6(`${catalog}: ${path3} installs from ${from}, not from the releases of ${caller}; set the name input, or a maintainer moves it`);
      }
      const have = packageVersion(current);
      if (have && parseVersion(`v${have}`) && compareVersions(`v${have}`, tag) > 0) {
        refuse6(`${catalog}: ${name} ${have} was published meanwhile, newer than ${tag}; run it again to write the file of ${tag} only`);
      }
      if (have === tag.slice(1) && !Buffer.from(current).equals(textBytes)) refuse6(`${catalog} holds ${path3} of ${tag} with other content: the artifact of a version never changes; a maintainer has to look at it`);
    }
    const hnow = parseRecord(await read(hpath));
    const rnow = parseRecord(await read(recordPath(name)));
    if ((isCard(rnow) || isFormer(rnow)) && rnow.tag === tag && rnow.sha && rnow.sha !== release.sha) refuse6(`${catalog}: ${recordPath(name)} names ${rnow.sha} for ${tag}, but it points at ${release.sha}; a version never changes its commit`);
    if (hnow?.sha && hnow.sha !== release.sha) refuse6(`${catalog}: ${hpath} names ${hnow.sha}, but ${tag} points at ${release.sha}; a version never changes its commit`);
    if (hnow?.listed_at && hnow.listed_at !== version.listed_at) want.set(hpath, Buffer.from(canonical({ ...version, listed_at: hnow.listed_at })));
    const recordBytes = await read(recordPath(name));
    const recorded = parseRecord(recordBytes);
    const ours = publisherVersion(opts.publisher, publishers);
    const theirs = publisherVersion(recorded?.written_by, publishers);
    if (current !== null && packageVersion(current) === tag.slice(1) && recorded?.profile === "published" && recorded?.tag === tag && ours && theirs && compareVersions(theirs, ours) > 0) {
      notice(`${recordPath(name)} of ${tag} was written by ${recorded.written_by}, newer than ${opts.publisher}; nothing to do`);
      const sha2 = tagged ? keepTag() : opts.dryRun ? "" : await tagHeld(cat.rest, catalog, ctag, [recordPath(name), path3], head, who, { log, warn });
      return done("unchanged", { "tagged-commit": sha2 });
    }
    const additions2 = [];
    for (const [p, b] of want) {
      const was = p === path3 ? current === null ? null : Buffer.from(current) : p === recordPath(name) ? recordBytes : await read(p);
      if (was && (was.equals(b) || p.endsWith(".json") && sameRecord(parseRecord(was), parseRecord(b)))) continue;
      additions2.push({ path: p, contents: b.toString("base64") });
      if (p.endsWith(".png") || p.endsWith(".svg")) log(`${p}: ${was ? "replaced" : "added"}, ${b.length} bytes`);
      else log(`${p}:
${diff(was?.toString("utf8") ?? "", b.toString("utf8"))}`);
    }
    const deletions = [];
    for (const e of await tapList(cat.rest, catalog, dir, head)) {
      if (want.has(e.path)) continue;
      if (e.type !== "file") refuse6(`${catalog}: ${e.path} is not a file; a maintainer has to look at it`);
      deletions.push({ path: e.path });
      log(`${e.path}: removed, the record names ${MEDIA.includes(e.name) ? "none" : "only index.json, thumb.png and icon.svg"}`);
    }
    if (!additions2.length && !deletions.length) {
      log(`${catalog} already holds this ${label} and its record`);
      if (tagged) return done("unchanged", { "tagged-commit": keepTag() });
      if (opts.dryRun) return done("unchanged");
      const sha2 = await tagHeld(cat.rest, catalog, ctag, [recordPath(name), path3], head, who, { log, warn });
      return done("unchanged", { "tagged-commit": sha2 });
    }
    if (opts.dryRun) {
      if (owned) log(`would write ${FILE}: ${owned.notice}`);
      log(`would commit ${additions2.length + deletions.length} change(s)${tagged ? `; ${ctag} stays at ${tagged}` : ` and tag ${ctag}`}`);
      return done("publish", { record });
    }
    const created = await commitOn(cat.graphql, catalog, {
      head,
      headline: `chore(${name}): publish ${tag}`,
      body: trailers({ repository: caller, sha: release.sha, publisher: opts.publisher }).join("\n"),
      additions: additions2,
      deletions
    });
    if (!created) {
      if (attempt >= ATTEMPTS) refuse6(`main of ${catalog} kept moving; ${ATTEMPTS} attempts failed, run it again`);
      log(`main moved while publishing (attempt ${attempt}); retrying`);
      await wait(backoff(attempt));
      continue;
    }
    log(`published ${created.url}`);
    if (owned) notice(owned.notice);
    const sha = tagged ? keepTag() : await createTag(cat.rest, catalog, ctag, created.oid, who, log);
    return done("publish", { changed: true, "catalog-commit": created.oid, "tagged-commit": sha, record });
  }
}
async function tagDate(rest, catalog, sha) {
  const c = await rest("GET", `/repos/${catalog}/commits/${sha}`).catch(() => null);
  const d = c?.commit?.committer?.date ?? c?.commit?.author?.date;
  return d ? utc(d) : null;
}
async function olderTag({ opts, deps, name, tag, kind, path: path3, repo, release, base: base2, done, log, notice, warn, now }) {
  const cat = deps.catalogClient;
  const src = deps.sourceClient;
  const catalog = opts.catalog;
  const caller = opts.callerRepository;
  const wait = deps.wait || sleep2;
  log(`${catalog} holds a newer ${name} than ${tag}: only ${historyPath(name, tag)} is written; the record, ${path3} and the tags stay`);
  const built = await coreAt(src.rest, repo, { tag, sha: release.sha, release: release.release });
  const hpath = historyPath(name, tag);
  const cue = deps.cue || await requireCue();
  const neighbors = acceptedNeighbors(opts.links, { catalog, name, cue, check: deps.vet || vet, warn });
  for (let attempt = 1; ; attempt++) {
    const head = await headOf(cat.rest, catalog);
    const before2 = parseRecord(await tapFile(cat.rest, catalog, hpath, head));
    const recorded = parseRecord(await tapFile(cat.rest, catalog, recordPath(name), head));
    if (!isCard(recorded)) refuse6(`${catalog} has no card of contract 1 for ${name}; publish its current version first, then ${tag} writes its file of the version`);
    const owned = await owning(cat.rest, catalog, name, head, repo, src.rest);
    if (before2?.sha && before2.sha !== release.sha) refuse6(`${catalog}: ${hpath} names ${before2.sha}, but ${tag} points at ${release.sha}; a version never changes its commit`);
    const ctag = releaseTag(name, tag);
    const tref = await cat.rest("GET", `/repos/${catalog}/git/ref/tags/${ctag}`);
    const listedAt = before2?.listed_at ?? (tref?.object?.type === "commit" ? await tagDate(cat.rest, catalog, tref.object.sha) : null);
    if (recorded.tag === tag && recorded.sha !== release.sha) refuse6(`${catalog}: ${recordPath(name)} names ${recorded.sha} for ${tag}, but it points at ${release.sha}; a version never changes its commit`);
    const of = recorded.tag === tag;
    if (of) log(`${recordPath(name)} is of ${tag}: its file of the version follows the record`);
    const version = of ? versionOf({
      repositoryId: repo.id,
      tag,
      sha: recorded.sha,
      publishedAt: recorded.published_at,
      slogan: recorded.slogan,
      release: recorded.links?.release ?? null,
      listedAt,
      notes: notesOf(recorded.neighbors),
      profile: recorded.profile,
      writtenBy: recorded.written_by,
      pkg: recorded.package
    }) : versionOf({
      repositoryId: repo.id,
      tag,
      sha: release.sha,
      publishedAt: built.core.published_at,
      slogan: built.core.slogan,
      release: built.core.links.release,
      listedAt,
      notes: notesOf(neighbors),
      profile: "published",
      writtenBy: opts.publisher,
      pkg: kind
    });
    const bytes = Buffer.from(canonical(version));
    const invalid = (deps.vet || vet)(cue, bytes.toString("utf8"), "#BrewVersion");
    if (invalid.length) refuse6(`the file of version ${tag} of ${name} does not pass the contract (#BrewVersion):
${invalid.join("\n")}`);
    if (before2 && sameRecord(before2, version) && !owned) {
      log(`${catalog} already holds ${hpath}`);
      return done("unchanged", { "catalog-tag": "" });
    }
    const additions2 = [];
    if (!(before2 && sameRecord(before2, version))) {
      log(`${hpath}:
${diff(before2 ? canonical(before2) : "", bytes.toString("utf8"))}`);
      additions2.push({ path: hpath, contents: bytes.toString("base64") });
    }
    if (owned) {
      log(`${opts.dryRun ? "would write " : ""}${FILE}: ${owned.notice}`);
      additions2.push({ path: FILE, contents: owned.bytes.toString("base64") });
    }
    if (opts.dryRun) return done("history", { "catalog-tag": "" });
    const created = await commitOn(cat.graphql, catalog, {
      head,
      headline: `chore(${name}): record ${tag}`,
      body: trailers({ repository: caller, sha: release.sha, publisher: opts.publisher }).join("\n"),
      additions: additions2,
      deletions: []
    });
    if (!created) {
      if (attempt >= ATTEMPTS) refuse6(`main of ${catalog} kept moving; ${ATTEMPTS} attempts failed, run it again`);
      await wait(backoff(attempt));
      continue;
    }
    log(`published ${created.url}`);
    if (owned) notice(owned.notice);
    return done("history", { changed: true, "catalog-commit": created.oid, "catalog-tag": "" });
  }
}

// scripts/action.mjs
var VERSION = JSON.parse(readFileSync5(new URL("../package.json", import.meta.url), "utf8")).version;
var input = (name, env = process.env) => (env[`INPUT_${name.replace(/ /g, "_").toUpperCase()}`] || "").trim();
var OUTPUTS = ["decision", "changed", "catalog-commit", "catalog-tag", "name", "version", "link", "package-checked"];
function writeOutputs(out, env) {
  if (!env.GITHUB_OUTPUT) return;
  const lines = [];
  for (const k of OUTPUTS.filter((x) => out[x] !== void 0)) {
    const v = Array.isArray(out[k]) ? out[k].join("\n") : String(out[k]);
    if (v.includes("\n")) {
      const eof = `EOF_${Math.random().toString(36).slice(2)}`;
      lines.push(`${k}<<${eof}
${v}
${eof}
`);
    } else lines.push(`${k}=${v}
`);
  }
  appendFileSync2(env.GITHUB_OUTPUT, lines.join(""));
}
var cell = (s) => String(s ?? "").replace(/[|\r\n<>`]/g, " ");
function summaryOf(command, out, subject, dryRun) {
  let rows;
  if (command === "publish") {
    rows = [
      "| Package | Release | Decision | Tag |",
      "|:--|:--|:--|:--|",
      `| ${cell(out.path)} | ${cell(out.version)} | ${cell(out.decision)}${dryRun ? " (dry run)" : ""} | ${cell(out["catalog-tag"])} |`
    ];
  } else {
    rows = [
      "| Package | Package checked | Refusals | Warnings |",
      "|:--|:--|:--|:--|",
      `| ${cell(out.name)} | ${out.packageChecked ? "true" : "false"} | ${out.refusals.length} | ${out.warnings.length} |`
    ];
  }
  return `### ${cell(subject)} \xB7 ${command}

${rows.join("\n")}
`;
}
var boolean = (name, env) => {
  const v = input(name, env) || "false";
  if (!["true", "false"].includes(v)) throw new UsageError(`${name} must be true or false, not ${v}`);
  return v === "true";
};
function packageFile(env, at) {
  const given = ["formula", "cask"].filter((k) => input(k, env));
  if (given.length !== 1) {
    throw new UsageError(given.length ? "formula and cask exclude each other" : "one of the inputs formula or cask is required, e.g. formula: dist/homebrew/Formula/<name>.rb");
  }
  const kind = given[0];
  const file2 = input(kind, env);
  if (!file2.endsWith(".rb")) throw new UsageError(`${kind} ${file2}: a Ruby file, <name>.rb`);
  let text;
  try {
    text = readFileSync5(at(file2), "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return { kind, file: file2, text: null };
    throw new UsageError(`${kind} ${file2}: ${err.message}`);
  }
  return { kind, file: file2, text };
}
var COMMANDS = ["check", "publish", "link", "vet"];
var FOREIGN = {
  check: ["catalog-repository", "token", "tag", "dry-run", "links", "link-file"],
  publish: ["event-file", "repository-file", "link-file"],
  link: ["event-file", "repository-file", "dry-run", "links", "service-url", "service-open"]
};
function printCheck(out, log, warn) {
  log(`the record the catalog would get, before the release:
${asciiJSON(out.preview).trimEnd()}`);
  for (const n of out.notes ?? []) log(`${out.name}: ${n}`);
  for (const w of out.warnings) warn(`${out.name}: ${w}`);
  for (const r of out.refusals) log(annotation("error", r.startsWith(`${out.name}: `) ? r : `${out.name}: ${r}`));
}
async function main(env = process.env, deps = {}) {
  const workspace = env.GITHUB_WORKSPACE || process.cwd();
  const at = (p) => isAbsolute(p) ? p : resolve4(workspace, p);
  const log = deps.log || console.log;
  const publisher = publisherOf(VERSION);
  const warnings = [];
  const print = deps.warning || printWarning(log);
  const warning2 = (message, how = {}) => {
    warnings.push({ ...how, message });
    print(message, how);
  };
  let summary = "";
  const command = input("command", env) || "publish";
  try {
    if (command === "describe") throw new UsageError("describe is no command of the action any more: it fills a tap once, locally (npx \u2026 describe --hub <tap>); a project publishes again by hand instead (cd.hub.yml)");
    if (!COMMANDS.includes(command)) throw new UsageError(`command must be one of ${COMMANDS.join(", ")}, not ${command}`);
    if (command === "vet") {
      const root = at(input("path", env) || ".");
      if (!statSync4(root, { throwIfNoEntry: false })?.isDirectory()) throw new RefusedError(`${root}: no such directory; name the root of the tap`);
      const result = await checkCatalog(root, { cue: () => ensureCue({ env }) });
      for (const problem of result.problems) log(annotation("error", problem));
      for (const note2 of result.warnings) warning2(note2);
      const ok = result.problems.length === 0;
      writeOutputs({ decision: ok ? "pass" : "refuse", changed: false }, env);
      log(ok ? `OK ${result.count} record(s)` : `FAIL ${result.count} record(s), ${result.problems.length} problem(s)`);
      return ok ? 0 : 1;
    }
    const foreign = FOREIGN[command].filter((n) => input(n, env) && !(n === "dry-run" && input(n, env) === "false"));
    if (foreign.length) throw new UsageError(`${command} does not take the input(s): ${foreign.join(", ")}`);
    if (command === "check") {
      const given = ["formula", "cask"].filter((k) => input(k, env));
      const out2 = check({
        cwd: workspace,
        eventFile: input("event-file", env),
        repositoryFile: input("repository-file", env),
        repository: env.GITHUB_REPOSITORY || void 0,
        repositoryId: env.GITHUB_REPOSITORY_ID || void 0,
        name: input("name", env),
        ...Object.fromEntries(given.map((k) => [k, input(k, env)])),
        serviceUrl: input("service-url", env),
        serviceOpen: input("service-open", env)
      });
      printCheck(out2, log, warning2);
      writeOutputs(
        {
          decision: out2.refusals.length ? "refuse" : "pass",
          changed: false,
          name: out2.name,
          "package-checked": out2.packageChecked
        },
        env
      );
      summary = summaryOf(command, out2, out2.preview.repository, false);
      return out2.refusals.length ? 1 : 0;
    }
    const catalog = input("catalog-repository", env);
    if (!catalog) throw new UsageError("the action needs the input catalog-repository");
    const clients = deps.clients || clientsFromEnv(env, { token: input("token", env), githubToken: input("github-token", env), catalog });
    if (clients.offline) log("offline: the API answers from local files (BREW_ACTION_SNAPSHOTS, BREW_ACTION_TAP_DIR)");
    const common = { catalogClient: clients.tap, sourceClient: clients.source, raw: clients.raw ?? null, ...deps, warning: warning2 };
    let out;
    if (command === "link") {
      const given = ["formula", "cask"].filter((k) => input(k, env));
      if (given.length !== 1) throw new UsageError(given.length ? "formula and cask exclude each other" : "one of the inputs formula or cask is required, as for publish");
      const file3 = input(given[0], env);
      const answer = await link(
        {
          catalog,
          repository: env.GITHUB_REPOSITORY,
          kind: given[0],
          name: input("name", env) || basename2(file3, ".rb"),
          tag: input("tag", env),
          cwd: workspace
        },
        common
      );
      const target = input("link-file", env);
      if (answer.note) log(answer.note);
      if (answer.link) {
        const text2 = JSON.stringify(answer.link);
        log(`link: ${text2}`);
        if (target) {
          mkdirSync3(dirname3(at(target)), { recursive: true });
          writeFileSync4(at(target), `${text2}
`);
        }
        writeOutputs({ decision: "link", changed: false, link: text2 }, env);
      } else {
        log(`no link: ${answer.reason}`);
        writeOutputs({ decision: "none", changed: false, link: "" }, env);
      }
      return 0;
    }
    if (!input("token", env) && !clients.offline) throw new UsageError("publish needs the input token");
    const { kind, file: file2, text } = packageFile(env, at);
    out = await publish(
      {
        kind,
        file: file2,
        text,
        name: input("name", env) || basename2(file2, ".rb"),
        // empty: the latest stable vX.Y.Z of the repository
        sourceTag: input("tag", env),
        // the released commit is the one the workflow runs on only when it
        // runs on the tag; a run from a branch publishes the tag as it is
        sourceSha: input("tag", env) && env.GITHUB_REF === `refs/tags/${input("tag", env)}` ? env.GITHUB_SHA : "",
        links: input("links", env),
        callerRepository: env.GITHUB_REPOSITORY,
        repositoryId: env.GITHUB_REPOSITORY_ID,
        catalog,
        serviceUrl: input("service-url", env),
        serviceOpen: input("service-open", env),
        dryRun: boolean("dry-run", env),
        publisher
      },
      common
    );
    writeOutputs(out, env);
    summary = summaryOf(command, out, catalog, boolean("dry-run", env));
    return 0;
  } catch (err) {
    if (command === "vet") writeOutputs({ decision: "refuse", changed: false }, env);
    log(annotation("error", err.message));
    if (!(err instanceof UsageError || err instanceof RefusedError || err instanceof CueError || err?.status !== void 0)) log(escape(err.stack || ""));
    return err instanceof UsageError ? 2 : 1;
  } finally {
    const text = attention(warnings) + summary;
    if (env.GITHUB_STEP_SUMMARY && text) appendFileSync2(env.GITHUB_STEP_SUMMARY, text);
  }
}
function isMain() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath2(import.meta.url));
  } catch {
    return false;
  }
}
if (isMain()) process.exitCode = await main();
export {
  VERSION,
  escape,
  main,
  printCheck
};
