#!/usr/bin/env node

// scripts/cli.mjs
import { execFileSync as execFileSync3 } from "node:child_process";
import { readFileSync as readFileSync6 } from "node:fs";
import { basename as basename2, resolve as resolve4 } from "node:path";
import { parseArgs } from "node:util";

// node_modules/@octolab/hugs/record-core/project.mjs
import { constants, closeSync, fstatSync, lstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";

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
var KINDS = ["cli", "app", "action", "service", "library", "research", "catalog", "template", "site"];
var THEMES = ["agents", "dev-workflow", "knowledge", "productivity", "go-toolkit", "platform"];
var FAMILIES = ["octolab", "tact", "sparkle", "hugs", "lifeos"];
var STATUSES = ["active", "experimental", "legacy"];
var AXIS_VALUE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
var DICTIONARIES = { kind: KINDS, theme: THEMES, family: FAMILIES, status: STATUSES };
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
function note(field, klass, code3, detail) {
  const item2 = { field, class: klass, code: code3 };
  if (detail !== void 0) item2.detail = detail;
  return item2;
}
var warning = (field, code3, detail) => note(field, "warning", code3, detail);
var formError = (field, code3, detail) => note(field, "form-error", code3, detail);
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
  const code3 = lines.map(() => false);
  const comment = lines.map(() => false);
  let i = 0;
  while (i < lines.length) {
    const fence = RE_FENCE.exec(plain2[i]);
    if (fence) {
      const mark = fence[1] ?? fence[2];
      const closing = new RegExp(`^${mark[0]}{${mark.length},}[${WS}]*$`, "u");
      code3[i++] = true;
      while (i < lines.length) {
        code3[i++] = true;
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
  return { code: code3, comment };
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
function clean(input) {
  let text = input.replace(RE_IMAGE, "");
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
  const { code: code3, comment } = codeAndComments(lines, plain2);
  const prose = (i) => !code3[i] && !comment[i];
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
  const parent = join(root, ".github");
  const stat = lstatSync(parent, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isDirectory()) refuse("expected a regular .github directory");
  const entry = lstatSync(join(root, file), { throwIfNoEntry: false });
  if (!entry) return;
  if (!entry.isFile() || entry.size > limit) refuse("expected a regular file up to 4096 bytes");
  const fd = openSync(join(root, file), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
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

// scripts/check.mjs
import { existsSync, readFileSync as readFileSync2, statSync as statSync2 } from "node:fs";
import { basename, resolve as resolve2 } from "node:path";

// scripts/package.mjs
var UsageError = class extends Error {
};
var RefusedError = class extends Error {
};
var KINDS2 = {
  formula: { dir: "Formula", label: "Formula" },
  cask: { dir: "Casks", label: "Cask" }
};
var REPOSITORY = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
var MAX_SIZE = 1024 * 1024;
var packagePath = (kind, name) => `${KINDS2[kind].dir}/${name}.rb`;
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
function parseChecksums(text) {
  return new Map([...String(text).matchAll(/^([0-9a-fA-F]{64}) [ *](\S.*?)\s*$/gm)].map((m) => [m[2], m[1].toLowerCase()]));
}
function checkPackage(text, { kind, name, tag, repository, assets = null, checksums = null }) {
  const label = KINDS2[kind].label;
  if (typeof text !== "string" || !text.trim()) return [`the ${label} is empty`];
  if (Buffer.byteLength(text) > MAX_SIZE) return [`the ${label} is larger than ${MAX_SIZE / 1024} KiB`];
  if (text.includes("\0")) return [`the ${label} is not text`];
  const p = readPackage(text);
  const errors = [];
  if (p.kind !== kind) {
    if (p.kind) return [`it is a ${KINDS2[p.kind].label}, not a ${label}; pass it as ${p.kind}`];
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
  const label = KINDS2[facts.package].label;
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

// node_modules/@octolab/hugs/record-core/index.mjs
function projectCard(repo, { readme: input, guideFile, previewGuide } = {}) {
  if (guideFile !== void 0 && previewGuide !== void 0) {
    throw new TypeError("pass either guideFile or previewGuide");
  }
  if (previewGuide !== void 0 && typeof previewGuide !== "function") {
    throw new TypeError("previewGuide must be a function");
  }
  const { diagnostics: topicNotes, ...topics } = axes(repo.topics, Boolean(repo.is_template));
  const { diagnostics: descriptionNotes, ...description } = describe(repo.description);
  const { diagnostics: siteNotes, url } = homepage(repo.homepage);
  const text = input == null || typeof input === "string" ? input : decodeReadme(input);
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
  const bad = (code3, detail) => ({ thumb: null, diagnostics: [formError("thumb", code3, detail)] });
  if (b.length > THUMB_MAX) return bad("too-large", `${b.length} bytes`);
  if (b.length < 24 || PNG_SIGNATURE.some((v, i) => b[i] !== v)) return bad("not-png");
  if (String.fromCharCode(b[12], b[13], b[14], b[15]) !== "IHDR") return bad("not-png");
  const u32 = (o) => (b[o] << 24 | b[o + 1] << 16 | b[o + 2] << 8 | b[o + 3]) >>> 0;
  const size = `${u32(16)}x${u32(20)}`;
  if (!THUMB_SIZES.includes(size)) return bad("wrong-size", size);
  return { thumb: "thumb.png", diagnostics: [] };
}
var Refused = class extends Error {
  constructor(code3, detail) {
    super(detail === void 0 ? code3 : `${code3}: ${detail}`);
    this.code = code3;
    this.detail = detail;
  }
};
var refuse2 = (code3, detail) => {
  throw new Refused(code3, detail);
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

// scripts/event.mjs
import { readFileSync, statSync } from "node:fs";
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
      raw = stdin !== void 0 ? String(stdin) : readFileSync(0, "utf8");
    } catch (err) {
      throw new EventInputError(`${label} -: ${err.message}`);
    }
  } else {
    const resolved = resolve(cwd, path3);
    try {
      if (!statSync(resolved).isFile()) throw new EventInputError(`${label} ${path3}: not a file`);
      raw = readFileSync(resolved, "utf8");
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
  return existsSync(p) && statSync2(p).isFile() ? readFileSync2(p) : null;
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
      text = readFileSync2(p2, "utf8");
    } catch (err) {
      if (err instanceof UsageError) throw err;
      throw new UsageError(`${kindGiven} ${opts[kindGiven]}: ${err.code === "ENOENT" ? "no such file" : err.message}`);
    }
    const parsed = readPackage(text);
    kindMatches = parsed.kind === kindGiven;
    if (!kindMatches) {
      refusals.push(
        parsed.kind ? `it is a ${KINDS2[parsed.kind].label}, not a ${KINDS2[kindGiven].label}; pass it as ${parsed.kind}` : kindGiven === "formula" ? 'no "class <Name> < Formula" line: not a Formula' : 'no "cask "<token>" do" line: not a Cask'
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

// scripts/describe.mjs
import { execFileSync as execFileSync2 } from "node:child_process";
import { cpSync, existsSync as existsSync3, lstatSync as lstatSync3, mkdirSync as mkdirSync2, mkdtempSync as mkdtempSync3, readdirSync as readdirSync3, readFileSync as readFileSync4, rmSync as rmSync3, writeFileSync as writeFileSync3 } from "node:fs";
import { tmpdir as tmpdir3 } from "node:os";
import { dirname as dirname2, join as join5 } from "node:path";

// scripts/catalog.mjs
import fs from "node:fs";
import path2 from "node:path";
import { isDeepStrictEqual as isDeepStrictEqual2 } from "node:util";

// node_modules/@octolab/hugs/record-core/cue.mjs
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync as lstatSync2, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join as join2 } from "node:path";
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
    st = lstatSync2(path3);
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
  const cache = join2(base2, `octolab-cue-${CUE_VERSION}-${p}`);
  const bin = join2(cache, "cue");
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
  const own = await step(`unpacking ${name}`, () => mkdtempSync(join2(ours ? cache : base2, "octolab-cue-")));
  let keep = false;
  try {
    await step(`unpacking ${name}`, () => {
      const archive = join2(own, name);
      writeFileSync(archive, bytes);
      execFileSync("tar", ["-xzf", archive, "-C", own, "cue"], { stdio: ["ignore", "ignore", "pipe"] });
      rmSync(archive, { force: true });
    });
    if (!ours) {
      keep = true;
      return join2(own, "cue");
    }
    await step(`caching ${name}`, () => renameSync(join2(own, "cue"), bin));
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
  return readdirSync(directory2).filter((name) => name.endsWith(".cue")).sort().map((name) => join2(directory2, name));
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
import { join as join3 } from "node:path";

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
  const dir = mkdtempSync2(join3(tmpdir2(), "brew-record-"));
  try {
    writeFileSync2(join3(dir, "value.json"), value);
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
import { existsSync as existsSync2, readdirSync as readdirSync2, readFileSync as readFileSync3 } from "node:fs";
import { join as join4 } from "node:path";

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
  constructor(message, code3) {
    super(message);
    this.code = code3;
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
  const input = tag === null ? null : { tag_name: tag, sha, published_at: release?.published_at ?? null, name: release?.name ?? null };
  const commit = ref ?? (await rest("GET", `/repos/${encodePath(repo.full_name)}/commits/${encodeURIComponent(repo.default_branch)}`))?.sha;
  const guideFile = await remoteGuide(rest, repo.full_name, commit);
  const built = coreOf({ repo, release: input, readme: readme2, thumb: thumb2, icon: icon2, guideFile });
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
  if (!KINDS2[kind]) throw new UsageError(`kind ${JSON.stringify(kind ?? null)}: formula or cask`);
  return { type: CHANNEL, showcase: catalog, name: checkName(name), tag: tag ?? null, package: kind, service: kind === "formula" && service === true };
}
async function link(opts, deps = {}) {
  const { catalog, repository, kind } = opts;
  let tag = opts.tag;
  if (!REPOSITORY.test(catalog || "")) throw new UsageError(`catalog-repository ${catalog || "(none)"} is not owner/name: name the tap the channel publishes into`);
  if (!REPOSITORY.test(repository || "")) throw new UsageError(`the repository ${repository || "(none)"} is not owner/name`);
  if (!KINDS2[kind]) throw new UsageError("one of the inputs formula or cask is required, as for publish");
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
  const file2 = existsSync2(at) ? at : existsSync2(alt) ? alt : null;
  let facts = { found: false };
  if (file2) facts = goreleaserFacts(readFileSync3(file2, "utf8"), { kind, name, repository: repo.full_name || repository });
  const service = kind === "formula" && facts.found && facts.service === true;
  let note2 = null;
  if (kind === "formula" && !facts.found) note2 = file2 ? `${file2.split("/").pop()} has no brews entry ${name}: service is false` : "no .goreleaser.yml at the tag: service is false";
  return { link: refOf({ catalog, name, tag, kind, service }), reason: null, note: note2 };
}
var REVOKED = /^[ \t]*(disable|deprecate)!(?:\s*\([^)]*?\bbecause:\s*(["'])revoked\b|(?:[ \t(][^\n]*?,[ \t]*\n)*[^\n]*?\bbecause:\s*(["'])revoked\b)/m;
var isRevoked = (text) => REVOKED.test(String(text).split("\n").filter((l) => !/^\s*#/.test(l)).join("\n"));
function hubLinks(dir, { catalog } = {}) {
  const root = join4(dir, ROOT);
  if (!existsSync2(dir)) throw new UsageError(`--hub ${dir}: no such directory`);
  if (!REPOSITORY.test(catalog || "")) throw new UsageError(`--catalog ${catalog || "(none)"}: name the tap the working copy is of, owner/name`);
  const notes = [];
  const by = /* @__PURE__ */ new Map();
  for (const name of existsSync2(root) ? readdirSync2(root).sort() : []) {
    const record = parseRecord(existsSync2(join4(root, name, RECORD_FILE)) ? readFileSync3(join4(root, name, RECORD_FILE)) : null);
    if (!record) continue;
    if (!isCard(record)) {
      notes.push(`${name}: not a card of contract 1, left out`);
      continue;
    }
    const kind = record.package;
    const pkg = join4(dir, KINDS2[kind]?.dir ?? "Formula", `${name}.rb`);
    if (!KINDS2[kind] || !existsSync2(pkg)) {
      notes.push(`${name}: no package file ${KINDS2[kind]?.dir ?? "?"}/${name}.rb, left out`);
      continue;
    }
    if (isRevoked(readFileSync3(pkg, "utf8"))) {
      notes.push(`${name}: revoked, left out`);
      continue;
    }
    const ref = refOf({ catalog, name, tag: record.tag, kind, service: record.service !== null });
    const id = String(record.repository_id);
    if (!by.has(id)) by.set(id, []);
    by.get(id).push({ entry: { repository: record.repository, ...ref }, tag: parseVersion(record.tag) ? record.tag : null });
  }
  const links = {};
  for (const [id, all] of [...by].sort(([a], [b]) => Number(a) - Number(b))) {
    const main = mainOf(all);
    if (all.length > 1) {
      const others = all.filter((x) => x !== main).map((x) => x.entry.name);
      notes.push(`${main.entry.repository}: ${main.entry.name} and ${others.join(", ")} share the repository; the link is ${main.entry.name}'s, ${others.join(", ")} left out`);
    }
    links[id] = main.entry;
  }
  return { links, notes };
}
function mainOf(all) {
  const named2 = all.find((x) => x.entry.name.toLowerCase() === String(x.entry.repository).split("/")[1]?.toLowerCase());
  if (named2) return named2;
  return [...all].sort((a, b) => {
    if (a.tag && b.tag) {
      const c = compareVersions(b.tag, a.tag);
      if (c) return c;
    } else if (a.tag || b.tag) return a.tag ? -1 : 1;
    return a.entry.name < b.entry.name ? -1 : a.entry.name > b.entry.name ? 1 : 0;
  })[0];
}
var isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
var order = (n) => [TYPES.indexOf(n.type), String(n.showcase)];
function neighborsOf(input, { catalog } = {}) {
  const warnings = [];
  const errors = [];
  const text = typeof input === "string" ? input.trim() : "";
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
  const tap = Object.values(KINDS2).some((k) => isDir(path2.join(root, k.dir)));
  const held = /* @__PURE__ */ new Map();
  for (const kind of Object.keys(KINDS2)) {
    const kdir = path2.join(root, KINDS2[kind].dir);
    for (const f of fs.existsSync(kdir) ? fs.readdirSync(kdir).filter((x) => x.endsWith(".rb")).sort() : []) {
      const text = fs.readFileSync(path2.join(kdir, f), "utf8");
      const was = held.get(f.slice(0, -3));
      if (was) problems.push(`${KINDS2[kind].dir}/${f}: ${KINDS2[was.kind].dir}/${was.f} holds the name too; a name is either a Formula or a Cask`);
      held.set(f.slice(0, -3), { kind, f, text, version: packageVersion(text) });
      own(f.slice(0, -3), `${KINDS2[kind].dir}/${f}`, void 0);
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
    const at = `${KINDS2[kind].dir}/${f}`;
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

// scripts/describe.mjs
var entity2 = (message, code3) => {
  throw new EntityError(message, code3);
};
function releaseSource(text, version) {
  const { urls } = readPackage(text);
  const found = /* @__PURE__ */ new Map();
  for (const u of urls) {
    const url = u.value.replaceAll("#{version}", version);
    const r = u.literal && !url.includes("#{") ? releaseURL(url) : null;
    if (!r) entity2(`the download ${u.value} is not one of a GitHub release`, "elsewhere");
    found.set(`${r.repository.toLowerCase()}@${r.tag}`, { repository: r.repository, tag: r.tag });
  }
  if (found.size === 0) entity2("the package file downloads nothing", "no-download");
  if (found.size > 1) entity2(`the downloads come from several releases: ${[...found.keys()].join(", ")}`, "several-sources");
  return [...found.values()][0];
}
async function sameRepository(src, downloads, repo, warnings) {
  if (downloads.toLowerCase() === repo.full_name.toLowerCase()) return;
  const other = await src.rest("GET", `/repos/${downloads}`);
  if (!other || other.id !== repo.id) {
    entity2(`the package downloads from ${downloads}${other ? ` (repository ${other.id})` : ""}, not from repository ${repo.id} (${repo.full_name})`, "other-repository");
  }
  warnings.push(`the package downloads from ${downloads}, the repository ${repo.id} is now ${repo.full_name}: renamed`);
}
function linkFiles(files = []) {
  const out = [];
  for (const file2 of files) {
    let value;
    try {
      value = JSON.parse(readFileSync4(file2, "utf8"));
    } catch (err) {
      throw new UsageError(`--links ${file2}: ${err.code === "ENOENT" ? "no such file" : err.message}`);
    }
    if (value === null || typeof value !== "object" || Array.isArray(value)) throw new UsageError(`--links ${file2}: not an object keyed by repository_id`);
    out.push(value);
  }
  return out;
}
function neighborsFor(files, repo, catalog) {
  const links = [];
  for (const all of files) {
    const hit = all[String(repo.id)] ?? Object.values(all).find((l) => typeof l?.repository === "string" && l.repository.toLowerCase() === repo.full_name.toLowerCase());
    if (hit === null || typeof hit !== "object" || Array.isArray(hit)) continue;
    const { repository: _, ...ref } = hit;
    links.push(ref);
  }
  if (!links.length) return { neighbors: [], warnings: [] };
  const { neighbors, warnings, errors } = neighborsOf(JSON.stringify(links), { catalog });
  if (errors.length) entity2(`--links: ${errors.join("; ")}`, "links");
  return { neighbors, warnings };
}
async function describeOne({ name, kind, text, previous }, { src, publisher, catalog, links = [] }) {
  const warnings = [];
  if (isNewer(previous)) {
    return { action: "skipped", reason: `contract ${previous.schema} is newer than ${SCHEMA_VERSION}, which this action writes`, record: previous, media: null, warnings };
  }
  if (isFormer(previous) && previous?.profile === "published") {
    warnings.push("a published record of the contract before number 1: a derived card takes its place; the project publishes again with brew-action v0.2.4 or later for the published one");
  }
  if (previous !== null && typeof previous === "object" && !isFormer(previous) && previous.profile === "published") {
    const v = packageVersion(text);
    if (v && previous.tag !== `v${v}`) warnings.push(`stale record: the published record is of ${previous.tag}, the package file of ${v}; the next publication fixes it`);
    return { action: "kept", reason: null, record: previous, media: null, warnings };
  }
  if (isRevoked(text)) return { action: "skipped", reason: "revoked: the package file carries the sign of a revocation", record: previous, media: null, warnings };
  const version = packageVersion(text);
  if (!version) entity2(`${packagePath(kind, name)} has no version line`, "no-version");
  const fileTag = `v${version}`;
  const from = releaseSource(text, version);
  if (from.tag !== fileTag) entity2(`the downloads come from the release ${from.tag}, not v${version} of the version line`, "tag-not-version");
  const facts = factsOf(text, kind, name);
  let repo;
  if ((isCard(previous) || isFormer(previous)) && Number.isSafeInteger(previous?.repository_id)) {
    repo = await src.rest("GET", `/repositories/${previous.repository_id}`);
    if (!repo) entity2(`repository ${previous.repository_id} is not visible to the token`, "repository-not-visible");
  } else {
    repo = await src.rest("GET", `/repos/${from.repository}`);
    if (!repo) entity2(`${from.repository} is not visible to the token`, "repository-not-visible");
  }
  await sameRepository(src, from.repository, repo, warnings);
  const sha = await tagCommit(src.rest, repo.full_name, fileTag);
  if (!sha) entity2(`${repo.full_name} has no tag ${fileTag}`, "no-tag");
  const release = await releaseOf(src.rest, repo.full_name, fileTag);
  const built = await coreAt(src.rest, repo, { tag: fileTag, sha, release });
  for (const d of built.diagnostics) warnings.push(diagnosticText(d));
  const service = serviceOf(facts);
  const mismatch = kindAgainstFact(built.core.project.kind, facts);
  if (mismatch) warnings.push(`${mismatch}; the record keeps the declared kind`);
  for (const w of channelWarnings(built.core.project, facts, service)) warnings.push(w);
  const nb = neighborsFor(links, repo, catalog);
  warnings.push(...nb.warnings);
  const record = recordOf({ profile: "derived", writtenBy: publisher, name, core: built.core, pkg: kind, service, facts: cardFacts(text, kind), neighbors: nb.neighbors });
  const media = { "thumb.png": built.files.thumb, "icon.svg": built.files.icon };
  return { action: previous ? "replaced-by-derived" : "written", record, media, warnings };
}
var git = (dir, args) => execFileSync2("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 << 20 });
function versionsHeld(dir, name, kind) {
  const out = /* @__PURE__ */ new Map();
  const path3 = packagePath(kind, name);
  let shas = [];
  try {
    shas = git(dir, ["log", "--format=%H", "--", path3]).split("\n").filter(Boolean);
  } catch {
    return out;
  }
  for (const sha of shas) {
    let text = "";
    try {
      text = git(dir, ["show", `${sha}:${path3}`]);
    } catch {
      continue;
    }
    const v = packageVersion(text);
    if (v) out.set(`v${v}`, null);
  }
  const prefix = `${name}--v`;
  for (const line of git(dir, ["for-each-ref", "--format=%(refname:short) %(creatordate:iso-strict)", `refs/tags/${prefix}*`]).split("\n").filter(Boolean)) {
    const [ref, date] = line.split(" ");
    const tag = `v${ref.slice(prefix.length)}`;
    if (!/^v\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(tag)) continue;
    out.set(tag, date ? utc(date) : null);
  }
  return out;
}
async function historyOf(dir, { name, kind, repo, publisher, src, skip, record, warnings = [] }) {
  const out = /* @__PURE__ */ new Map();
  const held = versionsHeld(dir, name, kind);
  const hdir = join5(dir, dirname2(historyPath(name, "v0.0.0")));
  for (const f of existsSync3(hdir) ? readdirSync3(hdir).sort() : []) {
    const tag = f.replace(/\.json$/, "");
    if (f === tag || held.has(tag) || !/^v\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(tag)) continue;
    const v = parseRecord(readFileSync4(join5(hdir, f)));
    if (v && isFormer(v)) held.set(tag, null);
  }
  for (let [tag, listedAt] of held) {
    const path3 = historyPath(name, tag);
    if (tag === skip) continue;
    const there = existsSync3(join5(dir, path3));
    if (record && tag === record.tag) {
      const held2 = there ? parseRecord(readFileSync4(join5(dir, path3))) : null;
      const v2 = versionOf({ repositoryId: repo.id, tag, sha: record.sha, publishedAt: record.published_at, slogan: record.slogan, release: record.links?.release ?? null, listedAt: held2?.listed_at ?? listedAt, notes: notesOf(record.neighbors), profile: "derived", writtenBy: publisher, pkg: kind });
      if (!held2 || !sameRecord(held2, v2)) out.set(path3, Buffer.from(canonical(v2)));
      continue;
    }
    const former = there ? parseRecord(readFileSync4(join5(dir, path3))) : null;
    if (there && former && !isFormer(former)) continue;
    if (former?.listed_at) listedAt = former.listed_at;
    const sha = await tagCommit(src.rest, repo.full_name, tag);
    let facts = {};
    if (sha) {
      const release = await releaseOf(src.rest, repo.full_name, tag);
      const { core } = coreOf({ repo, release: { tag_name: tag, sha, published_at: release?.published_at ?? null, name: release?.name ?? null } });
      facts = { sha, publishedAt: core.published_at, slogan: core.slogan, release: core.links.release };
    }
    const was = former && isFormer(former) ? former : null;
    if (was?.sha && facts.sha && was.sha !== facts.sha) warnings.push(`${path3}: the tag ${tag} is at ${facts.sha} now, the file said ${was.sha}; written with the commit of the tag`);
    const notes = was && typeof was.notes?.url === "string" ? { url: was.notes.url, slogan: typeof was.notes.slogan === "string" ? was.notes.slogan : null } : null;
    const v = versionOf({
      repositoryId: repo.id,
      tag,
      sha: facts.sha ?? was?.sha,
      publishedAt: facts.publishedAt ?? was?.published_at,
      slogan: facts.slogan ?? was?.slogan,
      release: facts.release ?? was?.links?.release,
      listedAt,
      notes,
      profile: "derived",
      writtenBy: publisher,
      pkg: kind
    });
    out.set(path3, Buffer.from(canonical(v)));
  }
  return out;
}
function packagesIn(dir) {
  const out = [];
  for (const kind of Object.keys(KINDS2)) {
    const d = join5(dir, KINDS2[kind].dir);
    if (!existsSync3(d)) continue;
    for (const f of readdirSync3(d).sort()) if (f.endsWith(".rb")) out.push({ name: f.slice(0, -3), kind, path: `${KINDS2[kind].dir}/${f}` });
  }
  return out.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : a.kind < b.kind ? -1 : 1);
}
function seedOwnership(dir) {
  const ids = /* @__PURE__ */ new Map();
  const labels = /* @__PURE__ */ new Map();
  const add = (name, id) => {
    if (!Number.isSafeInteger(id) || id <= 0) return;
    if (!ids.has(name)) ids.set(name, /* @__PURE__ */ new Set());
    ids.get(name).add(id);
  };
  const root = join5(dir, ROOT);
  for (const name of existsSync3(root) ? readdirSync3(root).sort() : []) {
    const p = join5(root, name, "index.json");
    const r = existsSync3(p) ? parseRecord(readFileSync4(p)) : null;
    if (!r || typeof r !== "object") continue;
    add(name, r.repository_id);
    if (typeof r.repository === "string") labels.set(name, r.repository);
  }
  const hroot = join5(dir, HISTORY);
  for (const name of existsSync3(hroot) ? readdirSync3(hroot).sort() : []) {
    const hdir = join5(hroot, name);
    if (!lstatSync3(hdir).isDirectory()) continue;
    for (const f of readdirSync3(hdir).filter((x) => x.endsWith(".json"))) add(name, parseRecord(readFileSync4(join5(hdir, f)))?.repository_id);
  }
  const out = /* @__PURE__ */ new Map();
  for (const [name, set] of ids) {
    if (set.size > 1) throw new OwnershipError(`${FILE} is missing, and the records of ${name} name the repositories ${[...set].join(", ")}: a maintainer writes the line of ${name}`);
    if (labels.has(name) && isPackageName(name)) out.set(name, { id: String([...set][0]), label: labels.get(name) });
  }
  return out;
}
async function describe2(opts, deps = {}) {
  const { log, warn, count } = logger(deps);
  const dir = opts.dir;
  if (!dir || !existsSync3(dir)) throw new UsageError(`--hub ${dir || "(none)"}: no such directory; describe runs on a working copy of the tap`);
  if (!REPOSITORY.test(opts.catalog || "")) throw new UsageError(`--catalog ${opts.catalog || "(none)"}: name the tap the working copy is of, owner/name`);
  if (!opts.publisher) throw new UsageError("the publisher is not known");
  if (opts.only && !NAME.test(opts.only)) throw new UsageError(`name ${JSON.stringify(opts.only)}: kebab-case, e.g. maintainer`);
  const src = deps.sourceClient;
  const cueBin = deps.cue ? () => deps.cue : () => requireCue();
  const links = linkFiles(opts.links);
  const packages = packagesIn(dir).filter((p) => !opts.only || p.name === opts.only);
  const byName = /* @__PURE__ */ new Map();
  for (const p of packages) byName.set(p.name, [...byName.get(p.name) ?? [], p]);
  const changes = /* @__PURE__ */ new Map();
  const results = [];
  const opath = join5(dir, FILE);
  const ownedBefore = existsSync3(opath) ? readFileSync4(opath, "utf8") : null;
  let owners = /* @__PURE__ */ new Map();
  try {
    owners = ownedBefore !== null ? readOwnership(ownedBefore, { isName: isPackageName }) : seedOwnership(dir);
  } catch (err) {
    if (err instanceof OwnershipError) throw new RefusedError(`${err.message}; nothing is written`);
    throw err;
  }
  for (const [name, list] of byName) {
    const r = { name, kind: list[0].kind, action: "untouched", reason: null, warnings: [], files: 0 };
    results.push(r);
    try {
      if (!NAME.test(name)) entity2(`${name} is not a name the schema takes`, "bad-name");
      if (list.length > 1) entity2(`the tap holds both Formula/${name}.rb and Casks/${name}.rb`, "both-kinds");
      const text = readFileSync4(join5(dir, list[0].path), "utf8");
      const rp = join5(dir, recordPath(name));
      const previousBytes = existsSync3(rp) ? readFileSync4(rp) : null;
      const previous = parseRecord(previousBytes);
      if (previousBytes && !previous) r.warnings.push(`${recordPath(name)} is not JSON; it is replaced`);
      const d = await describeOne({ name, kind: r.kind, text, previous }, { src, publisher: opts.publisher, catalog: opts.catalog, links });
      r.action = d.action;
      r.reason = d.reason ?? null;
      r.warnings.push(...d.warnings);
      if (d.action === "skipped") continue;
      const mine = /* @__PURE__ */ new Map();
      if (d.media) {
        if (!sameRecord(previous, d.record)) {
          const invalid = (deps.vet || vet)(await cueBin(), canonical(d.record), "#BrewRecord");
          if (invalid.length) entity2(`the record does not pass the contract (#BrewRecord): ${invalid.join(" ")}`, "schema");
          mine.set(recordPath(name), Buffer.from(canonical(d.record)));
        }
        const rdir = recordDir(name);
        for (const f of MEDIA) {
          const p = `${rdir}/${f}`;
          const b = d.media[f];
          const have = existsSync3(join5(dir, p)) ? readFileSync4(join5(dir, p)) : null;
          if (b && !(have && have.equals(b))) mine.set(p, b);
          if (!b && have) mine.set(p, null);
        }
        for (const f of existsSync3(join5(dir, rdir)) ? readdirSync3(join5(dir, rdir)) : []) {
          if (f !== "index.json" && !MEDIA.includes(f)) mine.set(`${rdir}/${f}`, null);
        }
      }
      const id = d.record.repository_id;
      const repo = await src.rest("GET", `/repositories/${id}`);
      if (!repo) entity2(`repository ${id} is not visible to the token`, "repository-not-visible");
      const owned = claim(owners, name, repo.id, repo.full_name);
      if (owned.status === "held") entity2(heldBy(name, owned.entry), "held");
      const hist = isFormer(d.record) ? /* @__PURE__ */ new Map() : await historyOf(dir, { name, kind: r.kind, repo, publisher: opts.publisher, src, skip: d.record.profile === "published" ? d.record.tag : null, record: d.record, warnings: r.warnings });
      for (const [p, b] of hist) {
        const invalid = (deps.vet || vet)(await cueBin(), b.toString("utf8"), "#BrewVersion");
        if (invalid.length) entity2(`${p} does not pass the contract (#BrewVersion): ${invalid.join(" ")}`, "schema");
        mine.set(p, b);
      }
      for (const [p, b] of mine) changes.set(p, b);
      r.files = mine.size;
      owners = owned.entries;
      r.claim = owned.notice ?? null;
    } catch (err) {
      if (!(err instanceof EntityError || err instanceof APIError || err instanceof RefusedError)) throw err;
      r.action = "untouched";
      r.reason = err.message;
    }
  }
  if (!opts.only) {
    const root = join5(dir, ROOT);
    for (const n of existsSync3(root) ? readdirSync3(root).sort() : []) {
      if (!byName.has(n)) warn(`${recordDir(n)}/ has no package file Formula/${n}.rb or Casks/${n}.rb`);
    }
  }
  for (const r of results) {
    log(`${r.name}: ${r.action}${r.reason ? ` (${r.reason})` : ""}${r.files ? `, ${r.files} file(s)` : ""}`);
    if (r.claim) log(r.claim);
    for (const w of r.warnings) warn(`${r.name}: ${w}`);
  }
  const ownedAfter = formatOwnership(owners);
  if (ownedAfter !== ownedBefore) changes.set(FILE, Buffer.from(ownedAfter));
  const scratch = mkdtempSync3(join5(tmpdir3(), "brew-describe-"));
  try {
    for (const d of [ROOT, HISTORY, ...Object.values(KINDS2).map((k) => k.dir)]) {
      if (existsSync3(join5(dir, d))) cpSync(join5(dir, d), join5(scratch, d), { recursive: true });
    }
    if (ownedBefore !== null) writeFileSync3(join5(scratch, FILE), ownedBefore);
    for (const [p, b] of changes) {
      if (b === null) rmSync3(join5(scratch, p), { force: true });
      else {
        mkdirSync2(dirname2(join5(scratch, p)), { recursive: true });
        writeFileSync3(join5(scratch, p), b);
      }
    }
    const checked = await checkCatalog(scratch, { cue: cueBin, lenient: true });
    if (checked.problems.length) throw new RefusedError(`the working copy describe would leave does not pass the check of the tap; nothing is written:
${checked.problems.join("\n")}`);
    for (const w of checked.outOfStep) warn(`${w}; the check of the tap refuses it`);
    log(`the records pass the check of the tap: ${checked.count} record(s)`);
  } finally {
    rmSync3(scratch, { recursive: true, force: true });
  }
  const written = [...changes].filter(([, b]) => b !== null).map(([p]) => p).sort();
  const deleted = [...changes].filter(([, b]) => b === null).map(([p]) => p).sort();
  if (opts.dryRun) log(`would write ${written.length} and delete ${deleted.length} file(s)`);
  else {
    for (const [p, b] of changes) {
      if (b === null) rmSync3(join5(dir, p), { force: true });
      else {
        mkdirSync2(dirname2(join5(dir, p)), { recursive: true });
        writeFileSync3(join5(dir, p), b);
      }
    }
    log(`wrote ${written.length} and deleted ${deleted.length} file(s); commit them as a change of the tap, with the trailer Publisher: ${opts.publisher}`);
  }
  return { results, written, deleted, warnings: count() };
}

// scripts/offline.mjs
import { createHash as createHash2 } from "node:crypto";
import { appendFileSync, existsSync as existsSync4, mkdirSync as mkdirSync3, readdirSync as readdirSync4, readFileSync as readFileSync5, rmSync as rmSync4, statSync as statSync3, writeFileSync as writeFileSync4 } from "node:fs";
import { dirname as dirname3, join as join6, relative, resolve as resolve3, sep } from "node:path";
var sha1 = (s) => createHash2("sha1").update(s).digest("hex");
var json = (p) => JSON.parse(readFileSync5(p, "utf8"));
var maybe = (p) => existsSync4(p) ? readFileSync5(p) : null;
var fileAnswer = (path3, bytes) => ({ type: "file", name: path3.split("/").at(-1), path: path3, sha: sha1(bytes), size: bytes.length, encoding: "base64", content: bytes.toString("base64") });
var refuseMethod = (method, path3) => {
  throw new APIError(`${method} ${path3}: the snapshots answer GET requests only`, 405);
};
var SNAPSHOT_FILES = { "README.md": "README.md", "docs/public/thumb.png": "thumb.png", "docs/public/icon.svg": "icon.svg" };
function loadSnapshots(dir, { overlay = null } = {}) {
  const over = overlay && existsSync4(join6(overlay, "overlay-target.json")) ? json(join6(overlay, "overlay-target.json")).projects ?? {} : {};
  const repos = /* @__PURE__ */ new Map();
  for (const entry of readdirSync4(dir).sort()) {
    const base2 = join6(dir, entry);
    if (!statSync3(base2).isDirectory() || !existsSync4(join6(base2, "repo.json"))) continue;
    const variants = [];
    const add = (path3, kind, block) => {
      if (!existsSync4(join6(path3, "repo.json"))) return;
      const repo = json(join6(path3, "repo.json"));
      const o = over[repo.full_name];
      if (o?.add_topics) repo.topics = [...repo.topics ?? [], ...o.add_topics];
      const media = o?.thumb && overlay ? join6(overlay, "media", block, "thumb.png") : null;
      variants.push({
        kind,
        block,
        dir: path3,
        repo,
        release: existsSync4(join6(path3, "release.json")) ? json(join6(path3, "release.json")) : null,
        files: existsSync4(join6(path3, "files.json")) ? json(join6(path3, "files.json")) : {},
        thumb: media && existsSync4(media) ? media : null
      });
    };
    add(base2, "main", entry);
    add(join6(base2, "head"), "head", `${entry}--head`);
    const tags = join6(base2, "tags");
    if (existsSync4(tags)) for (const t of readdirSync4(tags).sort()) add(join6(tags, t), "tag", `${entry}--${t}`);
    const main = variants[0];
    repos.set(main.repo.full_name.toLowerCase(), { entry, repo: main.repo, variants });
  }
  return repos;
}
function readVariantFile(v, path3) {
  if (path3 === "docs/public/thumb.png" && v.thumb) return readFileSync5(v.thumb);
  const name = SNAPSHOT_FILES[path3];
  return name ? maybe(join6(v.dir, name)) : null;
}
function replayClient(dir, { assets = null, overlay = null, variant = null } = {}) {
  const repos = loadSnapshots(dir, { overlay });
  const byId = new Map([...repos.values()].map((r) => [r.repo.id, r]));
  const requests = [];
  const assetFiles = /* @__PURE__ */ new Map();
  const releaseAssets = (r, tag) => {
    const sums = assets ? join6(assets, r.entry, tag, "checksums.txt") : null;
    if (!sums || !existsSync4(sums)) return [];
    const names2 = [...readFileSync5(sums, "utf8").matchAll(/^[0-9a-fA-F]{64} [ *](\S.*?)\s*$/gm)].map((m) => m[1]);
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
      const f = join6(dir, r.entry, "tags.json");
      if ((url.searchParams.get("page") ?? "1") !== "1" || !existsSync4(f)) return [];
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
    return file2 ? readFileSync5(file2) : Buffer.alloc(0);
  };
  return { rest, graphql, asset, requests, repos };
}
var ROOT_COMMIT = sha1("brew-action local tap root");
function localTapClient(dir, { catalog, gate, journal = join6(dir, ".brew-action") } = {}) {
  const root = resolve3(dir);
  const jdir = resolve3(journal);
  const commitsFile = join6(jdir, "commits.jsonl");
  const tagsFile = join6(jdir, "tags.json");
  const commits = () => existsSync4(commitsFile) ? readFileSync5(commitsFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  const head = () => commits().at(-1)?.oid ?? ROOT_COMMIT;
  const tags = () => existsSync4(tagsFile) ? json(tagsFile) : {};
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
      if (!existsSync4(abs)) return null;
      if (statSync3(abs).isDirectory()) {
        return readdirSync4(abs).sort().filter((n) => resolve3(abs, n) !== jdir).map((n) => ({
          type: statSync3(join6(abs, n)).isDirectory() ? "dir" : "file",
          name: n,
          path: `${m[1]}/${n}`
        }));
      }
      return fileAnswer(m[1], readFileSync5(abs));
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
      mkdirSync3(jdir, { recursive: true });
      writeFileSync4(tagsFile, `${JSON.stringify(all, null, 2)}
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
    const input = variables?.input;
    if (!/createCommitOnBranch/.test(query) || !input) throw new APIError("graphql: the local tap answers createCommitOnBranch only", 405);
    const now = head();
    if (input.expectedHeadOid !== now) {
      const err = new APIError(`graphql: Expected branch to point to "${input.expectedHeadOid}" but it did not`, 200);
      err.graphql = [{ type: "STALE_DATA", message: err.message }];
      throw err;
    }
    const additions2 = input.fileChanges?.additions ?? [];
    const deletions = input.fileChanges?.deletions ?? [];
    for (const d of deletions) {
      if (!existsSync4(inside(d.path))) {
        const err = new APIError(`graphql: A path was requested for deletion which does not exist as of commit oid \`${now}\``, 200);
        err.graphql = [{ type: "UNPROCESSABLE", message: err.message }];
        throw err;
      }
    }
    for (const a of additions2) {
      const abs = inside(a.path);
      mkdirSync3(dirname3(abs), { recursive: true });
      writeFileSync4(abs, Buffer.from(a.contents, "base64"));
    }
    for (const d of deletions) {
      const abs = inside(d.path);
      rmSync4(abs);
      for (let up = dirname3(abs); up !== root && readdirSync4(up).length === 0; up = dirname3(up)) rmSync4(up, { recursive: true });
    }
    const message = input.message.body ? `${input.message.headline}

${input.message.body}` : input.message.headline;
    const oid2 = sha1(`${now}
${message}
${JSON.stringify(additions2.map((a) => [a.path, sha1(a.contents)]))}
${JSON.stringify(deletions)}`);
    mkdirSync3(jdir, { recursive: true });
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
var FORM_ERROR = `error("${VARIABLE} is not in the form {\\"<repository id>\\": \\"owner/repo\\"}")`;

// scripts/publish.mjs
var refuse4 = (message) => {
  throw new RefusedError(message);
};
async function sourceRelease(src, repository, tag, sha = "") {
  const release = await releaseOf(src.rest, repository, tag);
  if (!release) refuse4(`${repository}: no published release ${tag}; run the brew job after the release is published`);
  if (release.prerelease) refuse4(`${repository} ${tag}: GitHub marks the release as a prerelease; the tap takes stable releases only`);
  const commit = await tagCommit(src.rest, repository, tag);
  if (!commit) refuse4(`${repository}: no tag ${tag}, or it names no commit`);
  if (sha && sha !== commit) refuse4(`${repository} ${tag} points at ${commit}, but the workflow runs on ${sha}`);
  const checksums = await checksumsOf(src, repository, release);
  return { release, assets: new Set((release.assets || []).map((a) => a.name)), sha: commit, checksums };
}

// scripts/cli.mjs
var USAGE = `usage: brew-action check (--event-file FILE|- | --repository-file FILE|-)
                         [--name NAME] [--formula FILE | --cask FILE]
                         [--repository OWNER/NAME]
                         [--service-url URL] [--service-open CMD] [--dir DIR]
       brew-action verify-release (--formula FILE | --cask FILE) [--name NAME]
                         [--tag TAG] [--repository OWNER/NAME] [--dir DIR]
       brew-action link --catalog OWNER/NAME (--formula FILE | --cask FILE)
                         [--name NAME] [--tag TAG] [--repository OWNER/NAME] [--dir DIR]
       brew-action link --hub DIR --catalog OWNER/NAME
       brew-action describe --hub DIR --catalog OWNER/NAME [--name NAME]
                         [--links FILE]... [--dry-run]

check makes zero network calls and prints the card the tap would get before
the release: repository_id, repository, project.*, thumb, icon, package,
service and the facts of the package file, from an explicit local JSON input
(--event-file for a GitHub Actions event payload with .repository, or
--repository-file for a bare GitHub repository object; pass - for stdin) and
README.md, docs/public/ and .github/hugs.json of the working copy (--dir,
the current directory by default); then the notes, warnings and refusals.
Package facts come only from --formula or --cask; without either they are
null. --name defaults to the file name. --repository (or GITHUB_REPOSITORY)
and GITHUB_REPOSITORY_ID are optional identity cross-checks against the JSON
input. Exit 1 on a refusal.

verify-release checks the package file as publish does: the class or the
cask token against the name, the version against the tag (--tag,
GITHUB_REF_NAME, then the version of the file) and every download against
the published release of the repository, its assets and checksums.

link prints the link the other showcases keep about the package, the
contract's #BrewRef: the tap (--catalog), the name, the tag, the kind and
whether it runs a service, read from .goreleaser.yml of DIR (the working
copy at the tag; without --tag, the latest stable release). The file of
--formula or --cask is not read: its path gives the kind and the name. No
link (a prerelease tag, a release marked a draft or a prerelease, a private
repository): nothing on stdout, the reason on stderr, exit 0.

link --hub prints the links of every package of a working copy of the tap
--catalog, from its records: { "<repository_id>": { repository, type, \u2026 } }.

describe fills a working copy of the tap --catalog once (CONTRACT.md 4): a
derived record for every package without a published one, with the
neighbours of the link files of --links (the link --hub of the other
showcases' actions), and a derived file history/<name>/<tag>.json for every
version the tap's git history holds. It reads GitHub (GET only,
GITHUB_TOKEN) and writes into DIR, nothing else: commit the result as a
change of the tap.`;
function originRepository(cwd) {
  try {
    const url = execFileSync3("git", ["remote", "get-url", "origin"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    return url.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/)?.[1] || null;
  } catch {
    return null;
  }
}
async function releaseCommand(opts, deps = {}) {
  const env = deps.env || process.env;
  const cwd = opts.dir || process.cwd();
  const given = ["formula", "cask"].filter((k) => opts[k]);
  if (given.length !== 1) throw new UsageError(given.length ? "--formula and --cask exclude each other" : "one of --formula or --cask is required");
  const kind = given[0];
  const file2 = opts[kind];
  let text;
  try {
    text = readFileSync6(resolve4(cwd, file2), "utf8");
  } catch (err) {
    throw new UsageError(`--${kind} ${file2}: ${err.code === "ENOENT" ? "no such file" : err.message}`);
  }
  const name = checkName(opts.name || basename2(file2, ".rb"));
  const repository = opts.repository || env.GITHUB_REPOSITORY || originRepository(cwd);
  if (!repository || !REPOSITORY.test(repository)) throw new UsageError(`--repository: ${repository || "unknown"} is not owner/name`);
  const ownVersion = packageVersion(text);
  const tag = opts.tag || env.GITHUB_REF_NAME || (ownVersion ? `v${ownVersion}` : "");
  if (!parseVersion(tag)) throw new UsageError(`--tag ${tag || "(none)"}: release tags look like vX.Y.Z`);
  const src = deps.sourceClient || clientsFromEnv(env, { githubToken: env.GITHUB_TOKEN }).source;
  const release = await sourceRelease(src, repository, tag);
  const errors = checkPackage(text, { kind, name, tag, repository, assets: release.assets, checksums: release.checksums });
  if (errors.length) throw new RefusedError(`${file2}: ${errors.join("; ")}`);
  const downloads = readPackage(text).urls.length;
  const against = release.checksums ? ", every one an asset of the release with its checksum" : ", every one an asset of the release";
  return `${packagePath(kind, name)}: ${KINDS2[kind].label} ${name} ${tag}, ${downloads} download(s) from ${repository}${against}`;
}
async function cli(argv, io = {}) {
  const out = io.stdout || process.stdout;
  const err = io.stderr || process.stderr;
  const env = io.env || process.env;
  const [command, ...rest] = argv;
  if (!command || command === "-h" || command === "--help" || command === "help") {
    out.write(`${USAGE}
`);
    return command ? 0 : 2;
  }
  if (!["check", "verify-release", "link", "describe"].includes(command)) {
    err.write(`unknown command ${command}
${USAGE}
`);
    return 2;
  }
  let values;
  try {
    ;
    ({ values } = parseArgs({
      args: rest,
      options: {
        formula: { type: "string" },
        cask: { type: "string" },
        name: { type: "string" },
        tag: { type: "string" },
        repository: { type: "string" },
        catalog: { type: "string" },
        "event-file": { type: "string" },
        "repository-file": { type: "string" },
        release: { type: "boolean" },
        hub: { type: "string" },
        links: { type: "string", multiple: true },
        "dry-run": { type: "boolean" },
        "service-url": { type: "string" },
        "service-open": { type: "string" },
        dir: { type: "string" },
        help: { type: "boolean", short: "h" }
      },
      strict: true
    }));
  } catch (e) {
    err.write(`${e.message}
${USAGE}
`);
    return 2;
  }
  if (values.help) {
    out.write(`${USAGE}
`);
    return 0;
  }
  try {
    if (command === "link") return await linkCommand(values, { out, err, env, deps: io.deps });
    if (command === "describe") return await describeCommand(values, { out, err, env, deps: io.deps });
    if (command === "verify-release") return await verifyReleaseCommand(values, { err, env, deps: io.deps });
    if (values.release) throw new UsageError("--release is gone from check; use brew-action verify-release instead");
    if (values.catalog !== void 0) throw new UsageError("--catalog: not with check; check makes no network calls and reads no tap");
    for (const k of ["links", "dry-run"]) if (values[k] !== void 0) throw new UsageError(`--${k}: only with describe`);
    if (values.hub !== void 0) throw new UsageError("--hub: only with link and describe");
    if (values.tag !== void 0) throw new UsageError("--tag: only with verify-release and link; check runs before the tag");
    const cwd = resolve4(values.dir || process.cwd());
    const result = check({
      cwd,
      eventFile: values["event-file"],
      repositoryFile: values["repository-file"],
      allowStdin: true,
      stdin: io.stdin,
      repository: values.repository || env.GITHUB_REPOSITORY || void 0,
      repositoryId: env.GITHUB_REPOSITORY_ID || void 0,
      name: values.name,
      formula: values.formula,
      cask: values.cask,
      serviceUrl: values["service-url"],
      serviceOpen: values["service-open"]
    });
    out.write(asciiJSON(result.preview));
    for (const n of result.notes ?? []) err.write(`note: ${n}
`);
    for (const w of result.warnings) err.write(`warning: ${w}
`);
    for (const r of result.refusals) err.write(`refused: ${r}
`);
    err.write(`${result.refusals.length ? "refused" : "passed"}: ${result.refusals.length} refusal(s), ${result.warnings.length} warning(s)
`);
    return result.refusals.length ? 1 : 0;
  } catch (e) {
    err.write(`${e.message}
`);
    return e instanceof UsageError ? 2 : 1;
  }
}
async function verifyReleaseCommand(values, { err, env, deps }) {
  const loose = ["catalog", "service-url", "service-open", "event-file", "repository-file", "release", "hub", "links", "dry-run"].filter((k) => values[k] !== void 0);
  if (loose.length) throw new UsageError(`${loose.map((k) => `--${k}`).join(", ")}: not with verify-release`);
  err.write(`${await releaseCommand(values, { ...deps, env })}
`);
  return 0;
}
async function linkCommand(values, { out, err, env, deps }) {
  const catalog = values.catalog;
  if (values.release) throw new UsageError("--release: not with link");
  for (const k of ["event-file", "repository-file"]) if (values[k] !== void 0) throw new UsageError(`--${k}: not with link`);
  if (!catalog) throw new UsageError("link needs --catalog OWNER/NAME, the tap the channel publishes into");
  if (values.hub !== void 0) {
    const loose = ["formula", "cask", "name", "tag", "repository", "service-url", "service-open", "dir", "links", "dry-run"].filter((k) => values[k] !== void 0);
    if (loose.length) throw new UsageError(`${loose.map((k) => `--${k}`).join(", ")}: not with --hub`);
    const { links, notes } = hubLinks(resolve4(values.hub), { catalog });
    for (const n of notes) err.write(`${n}
`);
    out.write(asciiJSON(links));
    err.write(`${Object.keys(links).length} link(s)
`);
    return 0;
  }
  for (const k of ["service-url", "service-open", "links", "dry-run"]) if (values[k] !== void 0) throw new UsageError(`--${k}: not with link`);
  const given = ["formula", "cask"].filter((k) => values[k]);
  if (given.length !== 1) throw new UsageError(given.length ? "--formula and --cask exclude each other" : "one of --formula or --cask is required");
  const cwd = resolve4(values.dir || process.cwd());
  const clients = deps?.clients || clientsFromEnv(env, { githubToken: env.GITHUB_TOKEN, catalog });
  const answer = await link(
    {
      catalog,
      repository: values.repository || env.GITHUB_REPOSITORY || originRepository(cwd),
      kind: given[0],
      name: values.name || basename2(values[given[0]], ".rb"),
      tag: values.tag,
      cwd
    },
    { sourceClient: clients.source }
  );
  if (answer.note) err.write(`${answer.note}
`);
  if (answer.link) out.write(`${JSON.stringify(answer.link)}
`);
  else err.write(`no link: ${answer.reason}
`);
  return 0;
}
async function describeCommand(values, { out, err, env, deps }) {
  if (values.hub === void 0) throw new UsageError("describe needs --hub DIR, a working copy of the tap");
  const loose = ["formula", "cask", "tag", "repository", "service-url", "service-open", "dir", "release", "event-file", "repository-file"].filter((k) => values[k] !== void 0);
  if (loose.length) throw new UsageError(`${loose.map((k) => `--${k}`).join(", ")}: not with describe`);
  const catalog = values.catalog;
  if (!catalog) throw new UsageError("describe needs --catalog OWNER/NAME, the tap the working copy is of");
  const clients = deps?.clients || clientsFromEnv(env, { githubToken: env.GITHUB_TOKEN, catalog });
  const version = JSON.parse(readFileSync6(new URL("../package.json", import.meta.url), "utf8")).version;
  const result = await describe2(
    { dir: resolve4(values.hub), catalog, only: values.name, links: values.links ?? [], dryRun: values["dry-run"] === true, publisher: publisherOf(version) },
    { sourceClient: clients.source, log: (m) => err.write(`${m}
`), warning: (m) => err.write(`warning: ${m}
`) }
  );
  for (const p of result.written) out.write(`${p}
`);
  for (const p of result.deleted) out.write(`deleted ${p}
`);
  return result.results.some((r) => r.action === "untouched") ? 1 : 0;
}

// scripts/command.mjs
process.exitCode = await cli(process.argv.slice(2));
