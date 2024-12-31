import { cardFields } from './project.mjs'
// The rules of the shared record core, the part every OctoLab hub writes
// the same way (CONTRACT.md 2). Pure functions: no network,
// no file system. Every length counts code points, every "trim" and
// "collapse" uses the Unicode White_Space set, and every case-insensitive
// comparison folds ASCII letters only.

// ---------------------------------------------------------------- definitions

const WS_CLASS = '\\t\\n\\v\\f\\r \\u0085\\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000';
const WS = new RegExp(`[${WS_CLASS}]`, 'u');
const WS_RUN = new RegExp(`[${WS_CLASS}]+`, 'gu');
const WS_EDGES = new RegExp(`^[${WS_CLASS}]+|[${WS_CLASS}]+$`, 'gu');
const ONLY_WS = new RegExp(`^[${WS_CLASS}]*$`, 'u');
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const NOT_EMOJI = /[\x00-\x7F\p{L}\p{N}\p{Z}\p{Cc}]/u;
const CC = /\p{Cc}/u;
// \s of the spec is exactly [\t\n\f\r ]; \S is its complement.
const S = '[\\t\\n\\f\\r ]';
const NS = '[^\\t\\n\\f\\r ]';

const isWS = (ch) => WS.test(ch);
const trim = (s) => s.replace(WS_EDGES, '');
const collapse = (s) => trim(s.replace(WS_RUN, ' '));
const cpLength = (s) => {
  let n = 0;
  for (const _ of s) n++;
  return n;
};
const asciiLower = (s) => s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
// An ASCII-only case-insensitive pattern for a literal name: sup -> [sS][uU][pP].
const ci = (name) => name.replace(/[a-z]/g, (c) => `[${c}${c.toUpperCase()}]`);

/** A line string: non-empty, no white space but U+0020, no space at the edges, no double space, no Cc. */
export function isLine(s) {
  if (typeof s !== 'string' || s === '') return false;
  if (CC.test(s)) return false;
  for (const ch of s) if (ch !== ' ' && isWS(ch)) return false;
  return !s.startsWith(' ') && !s.endsWith(' ') && !s.includes('  ');
}

const LABEL = '[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?';
const URL_RE = new RegExp(
  `^https://${LABEL}(?:\\.${LABEL})*(?::[0-9]{1,5})?(?:[/?#][A-Za-z0-9\\-._~!$&()*+,;=:@%/?#]*)?$`,
);

/** The https-URL type: scheme, host, optional port, a path of plain characters. */
export function isHttpsUrl(s) {
  return typeof s === 'string' && URL_RE.test(s);
}

export function isOwnerName(s) {
  return typeof s === 'string' && /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(s);
}

const warning = (field, code, detail) => diag(field, 'warning', code, detail);
const formError = (field, code, detail) => diag(field, 'form-error', code, detail);
function diag(field, cls, code, detail) {
  const d = { field, class: cls, code };
  if (detail !== undefined) d.detail = detail;
  return d;
}

// The first token (up to the first white space) is an emoji: 1–8 code points,
// none of them ASCII or of the categories L, N, Z, Cc.
function isEmojiToken(token) {
  const n = cpLength(token);
  return n >= 1 && n <= 8 && !NOT_EMOJI.test(token);
}

// Splits s at its first white space: [token, rest-with-the-white-space].
function firstToken(s) {
  let i = 0;
  for (const ch of s) {
    if (isWS(ch)) break;
    i += ch.length;
  }
  return [s.slice(0, i), s.slice(i)];
}

// ---------------------------------------------------------------- description

/** Repository description -> project.emoji, project.about. */
export function describe(description) {
  const diagnostics = [];
  const value = typeof description === 'string' ? trim(description) : '';
  if (value === '') {
    diagnostics.push(warning('project.emoji', 'no-emoji'), warning('project.about', 'no-description'));
    return { emoji: null, about: null, diagnostics };
  }
  let emoji = null;
  let rest = value;
  const [token, after] = firstToken(value);
  if (isEmojiToken(token) && trim(after) !== '') {
    emoji = token;
    rest = after;
  }
  let about = collapse(rest);
  if (!isLine(about)) {
    about = null;
    diagnostics.push(warning('project.about', 'not-a-line'));
  }
  if (emoji === null) diagnostics.push(warning('project.emoji', 'no-emoji'));
  return { emoji, about, diagnostics };
}

// ---------------------------------------------------------------- homepage, license, flags

/** Homepage -> project.url. */
export function homepage(value) {
  const v = typeof value === 'string' ? trim(value) : '';
  if (v === '') return { url: null, diagnostics: [] };
  if (isHttpsUrl(v)) return { url: v, diagnostics: [] };
  return { url: null, diagnostics: [warning('project.url', 'invalid-homepage', v)] };
}

/** License -> project.license. */
export function licenseId(license) {
  const id = license?.spdx_id;
  return typeof id === 'string' && id !== '' && id !== 'NOASSERTION' ? id : null;
}

/** Archived, fork, upstream. */
export function flags(repo) {
  const fork = repo?.fork === true;
  const upstream = fork ? repo?.parent?.full_name ?? null : null;
  return { archived: repo?.archived === true, fork, upstream };
}

// ---------------------------------------------------------------- release

/** Tag and release name -> slogan; the release exists. */
export function slogan(tag, name) {
  const none = { slogan: null, diagnostics: [warning('slogan', 'no-slogan')] };
  if (typeof tag !== 'string' || typeof name !== 'string') return none;
  const head = `${tag} \u2014 `;
  const n = trim(name);
  if (!n.startsWith(head)) return none;
  let text = n.slice(head.length);
  if (text.endsWith('.') && !text.endsWith('..')) text = text.slice(0, -1);
  const len = cpLength(text);
  if (!isLine(text) || len < 1 || len > 48) return none;
  return { slogan: text, diagnostics: [] };
}

/** links.release, the tag percent-encoded byte by byte. */
export function releaseUrl(repository, tag) {
  let out = '';
  for (const b of new TextEncoder().encode(tag)) {
    const c = String.fromCharCode(b);
    out += /[A-Za-z0-9._~\-/]/.test(c) ? c : `%${b.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  return `https://github.com/${repository}/releases/tag/${out}`;
}

const RFC3339 = /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?([Zz]|[+-]\d{2}:\d{2})$/;

/** RFC 3339 -> UTC, whole seconds (the fraction is dropped), suffix Z. */
export function utcSeconds(value) {
  const m = RFC3339.exec(value ?? '');
  if (!m) throw new Error(`published_at is not RFC 3339: ${value}`);
  const [, y, mo, d, h, mi, s, zone] = m;
  let ms = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
  if (zone !== 'Z' && zone !== 'z') {
    const sign = zone[0] === '-' ? -1 : 1;
    ms -= sign * (+zone.slice(1, 3) * 60 + +zone.slice(4, 6)) * 60000;
  }
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** The three states of the release fields. */
export function releaseFields(repository, release) {
  if (release === null || release === undefined) {
    return { tag: null, sha: null, published_at: null, slogan: null, links: { release: null }, diagnostics: [] };
  }
  const tag = release.tag_name;
  const sha = release.sha ?? null;
  if (release.published_at === null || release.published_at === undefined) {
    return {
      tag, sha, published_at: null, slogan: null, links: { release: null },
      diagnostics: [warning('published_at', 'no-release')],
    };
  }
  const s = slogan(tag, release.name ?? null);
  return {
    tag, sha,
    published_at: utcSeconds(release.published_at),
    slogan: s.slogan,
    links: { release: releaseUrl(repository, tag) },
    diagnostics: s.diagnostics,
  };
}

// ---------------------------------------------------------------- axes

export const DICTIONARY = Object.freeze({
  kind: ['cli', 'app', 'action', 'service', 'library', 'research', 'catalog', 'template', 'site'],
  theme: ['agents', 'dev-workflow', 'knowledge', 'productivity', 'go-toolkit', 'platform'],
  family: ['octolab', 'tact', 'sparkle', 'hugs', 'lifeos'],
  status: ['active', 'experimental', 'legacy'],
});

// The form of an axis value: lowercase letters and digits, a
// single hyphen inside.
export const AXIS_VALUE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Topics <axis>--<value> and is_template -> kind, theme, family, status. Values are open. */
export function axes(topics, isTemplate) {
  const diagnostics = [];
  const values = {};
  for (const axis of Object.keys(DICTIONARY)) {
    values[axis] = (topics ?? []).filter((t) => t.startsWith(`${axis}--`)).map((t) => t.slice(axis.length + 2));
  }
  // one reads a declared axis: the value, or null with a form error.
  const one = (axis) => {
    const field = `project.${axis}`;
    const vs = values[axis];
    if (vs.length > 1) return diagnostics.push(formError(field, 'multiple-values', vs.join(', '))), null;
    const v = vs[0];
    if (v === '') return diagnostics.push(formError(field, 'empty-value')), null;
    if (!AXIS_VALUE.test(v)) return diagnostics.push(formError(field, 'invalid-value', v)), null;
    if (axis === 'kind' && v === 'template' && isTemplate !== true) return diagnostics.push(formError(field, 'template-without-flag')), null;
    if (axis === 'kind' && v !== 'template' && isTemplate === true) return diagnostics.push(formError(field, 'kind-against-template-flag', v)), null;
    if (axis === 'status' && v === 'archived') return diagnostics.push(formError(field, 'archived-is-a-flag')), null;
    return v;
  };

  let kind = null;
  if (values.kind.length === 0) {
    if (isTemplate) kind = 'template';
    else diagnostics.push(warning('project.kind', 'no-declaration'));
  } else kind = one('kind');

  let theme = null;
  if (values.theme.length === 0) diagnostics.push(warning('project.theme', 'no-declaration'));
  else theme = one('theme');

  const family = values.family.length ? one('family') : null;
  const status = values.status.length ? one('status') : 'active';
  return { kind, theme, family, status, diagnostics };
}

/** The axis values outside the dictionaries in use: check notes them, nothing else does. */
export function unknownAxes(project) {
  return Object.keys(DICTIONARY)
    .filter((a) => typeof project?.[a] === 'string' && !DICTIONARY[a].includes(project[a]))
    .map((a) => ({ axis: a, value: project[a] }));
}

// ---------------------------------------------------------------- README

/** README bytes -> text (WHATWG replacement, BOM off, CRLF and CR -> LF). */
export function decodeReadme(bytes) {
  let text = new TextDecoder('utf-8', { fatal: false, ignoreBOM: true }).decode(bytes);
  if (text.startsWith('\uFEFF')) text = text.slice(1);
  return text.replace(/\r\n?/g, '\n');
}

const BLOCK_NAMES = [
  'address', 'article', 'aside', 'blockquote', 'center', 'details', 'dialog', 'div', 'dl', 'fieldset',
  'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'main', 'nav', 'ol',
  'p', 'pre', 'section', 'summary', 'table', 'ul',
];
const INLINE_NAMES = [
  'a', 'abbr', 'b', 'bdi', 'bdo', 'br', 'cite', 'code', 'del', 'dfn', 'em', 'font', 'i', 'img', 'ins',
  'kbd', 'mark', 'q', 's', 'samp', 'small', 'span', 'strike', 'strong', 'tt', 'u', 'var', 'wbr',
];
const REMOVED_NAMES = ['sup', 'sub', 'picture', 'svg', 'style', 'script'];
// Longer names first, so that the alternation never settles on a prefix.
const alt = (names, fold) =>
  [...new Set(names)].sort((a, b) => b.length - a.length).map((n) => (fold(n) ? ci(n) : n)).join('|');
// In clean, one-letter names match only in lower case; in skipped, every block name folds ASCII case.
const TAG_NAMES = alt([...BLOCK_NAMES, ...INLINE_NAMES], (n) => n.length > 1);

const RE = {
  heading: /^#[ \t]+([^\n]*)$/u,
  scopeEnd: /^#{1,6}(?:[ \t]|$)/u,
  fenceBacktick: /^(`{3,})[^`]*$/u,
  fenceTilde: /^(~{3,})[^\n]*$/u,
  closing: /(?:^|[ \t])#+$/u,
  underline: /^(?:=+|-+)[ \t]*$/u,
  htmlBlock: new RegExp(`^</?(?:${alt(BLOCK_NAMES, () => true)})(?:[\\t\\n\\f\\r />]|$)`, 'u'),
  list: /^(?:[-*+]|[0-9]{1,9}[.)])(?:[ \t]|$)/u,
  tableRule: /^[-|: \t]+$/u,
  definition: new RegExp(`^\\[[^\\]]+\\]:[ \\t]*${NS}`, 'u'),
  image: /!\[[^\]]*\](?:\([^()]*(?:\([^()]*\)[^()]*)*\)|\[[^\]]*\])?/gu,
  footnote: /\[\^[^\]]*\]/gu,
  link: /\[([^[\]]*)\](?:\([^()]*(?:\([^()]*\)[^()]*)*\)|\[[^\]]*\])/gu,
  autolink: new RegExp(`<(https?://[^\\t\\n\\f\\r <>]*)>`, 'gu'),
  comment: /<!--[^]*?-->/gu,
  removed: new RegExp(
    `<(?:${alt(REMOVED_NAMES, () => true)})(?:${S}[^>]*)?>[^]*?</(?:${alt(REMOVED_NAMES, () => true)})${S}*>`,
    'gu',
  ),
  tag: new RegExp(`</?(?:${TAG_NAMES})(?:${S}[^<>]*)?/?>`, 'gu'),
  entity: /&(amp|lt|gt|quot|apos|nbsp|mdash|ndash|hellip|copy|reg|trade);|&#([0-9]+);|&#[xX]([0-9A-Fa-f]+);/gu,
};

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00A0', mdash: '\u2014', ndash: '\u2013',
  hellip: '\u2026', copy: '\u00A9', reg: '\u00AE', trade: '\u2122',
};

// A numeric reference is expanded only when it names a Unicode scalar value.
function scalar(digits, radix) {
  const significant = digits.replace(/^0+(?=.)/, '');
  if (significant.length > 8) return null;
  const n = parseInt(significant, radix);
  if (n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return null;
  return String.fromCodePoint(n);
}

/** README: the clean function, its steps in order. */
export function clean(text) {
  let s = text;
  s = s.replace(RE.image, ''); // 6
  s = s.replace(RE.footnote, ''); // 7
  for (let prev = null; prev !== s; ) { // 8
    prev = s;
    s = s.replace(RE.link, '$1');
  }
  s = s.replace(RE.autolink, '$1'); // 9
  s = s.replace(RE.comment, ''); // 10
  s = s.replace(RE.removed, '');
  s = s.replace(RE.tag, '');
  s = s.replace(RE.entity, (m, name, dec, hex) => { // 11
    if (name) return ENTITIES[name];
    return scalar(dec ?? hex, dec ? 10 : 16) ?? m;
  });
  s = s.replaceAll('`', '').replaceAll('~~', ''); // 12
  const cps = [...s];
  const ws = (i) => i < 0 || i >= cps.length || isWS(cps[i]);
  const ld = (i) => i >= 0 && i < cps.length && LETTER_OR_DIGIT.test(cps[i]);
  s = cps
    .filter((ch, i) => {
      if (ch === '*') return ws(i - 1) && ws(i + 1);
      if (ch === '_') return ld(i - 1) && ld(i + 1);
      return true;
    })
    .join('');
  return collapse(s); // 13
}

const s3 = (x) => x.replace(/^ {1,3}/, '');

function expand(line) {
  let t = s3(line);
  if (!t.startsWith('>')) return t;
  while (t.startsWith('>')) {
    t = t.slice(1);
    if (t.startsWith(' ')) t = t.slice(1);
  }
  return s3(t);
}

// Classifies every line: quote, indented, blank, code, comment, expanded form.
function classify(lines) {
  const out = [];
  let fence = null; // { ch, len }
  let comment = false;
  for (const line of lines) {
    const first = s3(line);
    const quote = first.startsWith('>');
    const expanded = expand(line);
    const info = {
      line,
      expanded,
      quote,
      indented: !quote && (line.startsWith('    ') || line.startsWith('\t')),
      blank: ONLY_WS.test(line),
      code: false,
      comment: false,
    };
    if (fence) {
      info.code = true;
      const rest = expanded.startsWith(fence.ch.repeat(fence.len)) ? expanded.replace(new RegExp(`^\\${fence.ch}+`), '') : null;
      if (rest !== null && ONLY_WS.test(rest)) fence = null;
    } else if (comment) {
      info.comment = true;
      if (line.includes('-->')) comment = false;
    } else if (first.startsWith('<!--')) {
      info.comment = true;
      if (!line.includes('-->')) comment = true;
    } else {
      const m = RE.fenceBacktick.exec(expanded) ?? RE.fenceTilde.exec(expanded);
      if (m) {
        info.code = true;
        fence = { ch: m[1][0], len: m[1].length };
      }
    }
    out.push(info);
  }
  return out;
}

// The first token, if it is an emoji, goes with the spaces after it.
function dropEmoji(s) {
  const [token, rest] = firstToken(s);
  return isEmojiToken(token) ? trim(rest) : s;
}

const GENERIC = ['tool', 'service', 'module', 'library', 'template', 'project'];

function wholeEmphasis(join) {
  for (const m of ['**', '__', '*', '_']) {
    if (join.startsWith(m) && join.endsWith(m)) {
      return join.length > 2 * m.length && !join.slice(m.length, join.length - m.length).includes(m);
    }
  }
  return false;
}

function skipped(block) {
  const first = s3(block[0].line);
  if (block[0].indented) return true;
  if (RE.htmlBlock.test(first)) return true;
  if (RE.list.test(first)) return true;
  if (first.startsWith('|') || (block.length > 1 && RE.tableRule.test(s3(block[1].line)))) return true;
  if (block.every((b) => RE.definition.test(s3(b.line)))) return true;
  const join = trim(block.map((b) => b.line).join(' '));
  if (wholeEmphasis(join)) return true;
  return !LETTER_OR_DIGIT.test(clean(join));
}

/** README text (or null when there is no file) -> project.title, project.description. */
export function readme(text) {
  if (text === null || text === undefined) {
    return {
      title: null,
      description: null,
      diagnostics: [warning('project.title', 'no-readme'), warning('project.description', 'no-readme')],
    };
  }
  const lines = classify(text.split('\n'));
  const at = lines.findIndex((l) => !l.code && !l.comment && RE.heading.test(l.expanded));
  if (at < 0) {
    return {
      title: null,
      description: null,
      diagnostics: [warning('project.title', 'no-heading'), warning('project.description', 'no-heading')],
    };
  }
  const diagnostics = [];

  // 5, 14, 15: the title.
  let heading = trim(RE.heading.exec(lines[at].expanded)[1]);
  heading = trim(heading.replace(RE.closing, ''));
  let title = dropEmoji(clean(heading));
  if (title === '') {
    title = null;
    diagnostics.push(warning('project.title', 'empty-title'));
  } else if (GENERIC.includes(asciiLower(title))) {
    title = null;
    diagnostics.push(warning('project.title', 'generic-title'));
  } else if (!isLine(title)) {
    title = null;
    diagnostics.push(warning('project.title', 'not-a-line'));
  }

  // 16–19: the description.
  const blocks = [];
  let current = null;
  for (let i = at + 1; i < lines.length; i++) {
    const l = lines[i];
    if (!l.code && !l.comment && RE.scopeEnd.test(l.expanded)) break;
    if (l.blank || l.quote || l.code || l.comment) {
      current = null;
      continue;
    }
    if (!current) blocks.push((current = []));
    current.push(l);
  }
  let description = null;
  let reason = 'no-paragraph';
  for (const block of blocks) {
    if (block.slice(1).some((b) => RE.underline.test(s3(b.line)))) break;
    if (skipped(block)) continue;
    const value = clean(trim(block.map((b) => b.line).join(' ')));
    if (cpLength(value) > 400) reason = 'too-long';
    else if (!isLine(value)) reason = 'not-a-line';
    else description = value;
    break;
  }
  if (description === null) diagnostics.push(warning('project.description', reason));
  return { title, description, diagnostics };
}

// ---------------------------------------------------------------- thumb and icon

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const THUMB_SIZES = ['2400x1260', '1200x630'];
export const THUMB_MAX = 2097152;
export const ICON_MAX = 65536;

/** docs/public/thumb.png bytes (or null) -> thumb. */
export function thumb(bytes) {
  if (bytes === null || bytes === undefined) return { thumb: null, diagnostics: [warning('thumb', 'no-file')] };
  const b = bytes;
  const bad = (code, detail) => ({ thumb: null, diagnostics: [formError('thumb', code, detail)] });
  if (b.length > THUMB_MAX) return bad('too-large', `${b.length} bytes`);
  if (b.length < 24 || PNG_SIGNATURE.some((v, i) => b[i] !== v)) return bad('not-png');
  if (String.fromCharCode(b[12], b[13], b[14], b[15]) !== 'IHDR') return bad('not-png');
  const u32 = (o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  const size = `${u32(16)}x${u32(20)}`;
  if (!THUMB_SIZES.includes(size)) return bad('wrong-size', size);
  return { thumb: 'thumb.png', diagnostics: [] };
}

class Refused extends Error {
  constructor(code, detail) {
    super(detail === undefined ? code : `${code}: ${detail}`);
    this.code = code;
    this.detail = detail;
  }
}
const refuse = (code, detail) => {
  throw new Refused(code, detail);
};

// XML 1.0 names, simplified to the ranges of NameStartChar and NameChar.
const NAME_START = 'A-Z_a-z:\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD\\u{10000}-\\u{EFFFF}';
const NAME_CHAR = `${NAME_START}\\-.0-9\\u00B7\\u0300-\\u036F\\u203F-\\u2040`;
const NAME = new RegExp(`[${NAME_START}][${NAME_CHAR}]*`, 'uy');
const XML_S = /[ \t\r\n]*/y;
const BAD_CHAR = /[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/u;
const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function isXmlChar(cp) {
  return cp === 0x9 || cp === 0xa || cp === 0xd || (cp >= 0x20 && cp <= 0xd7ff) ||
    (cp >= 0xe000 && cp <= 0xfffd) || (cp >= 0x10000 && cp <= 0x10ffff);
}

// A small XML 1.0 + namespaces parser: it reports a well-formedness error as
// not-xml and hands every element, attribute and text node to the visitor.
function parseXml(src, visit) {
  let i = 0;
  const notXml = (why) => refuse('not-xml', why);
  const startsWith = (s) => src.startsWith(s, i);
  const skipS = () => {
    XML_S.lastIndex = i;
    XML_S.exec(src);
    const moved = XML_S.lastIndex > i;
    i = XML_S.lastIndex;
    return moved;
  };
  const name = () => {
    NAME.lastIndex = i;
    const m = NAME.exec(src);
    if (!m) notXml(`a name expected at ${i}`);
    i = NAME.lastIndex;
    return m[0];
  };
  const reference = () => {
    // at '&'
    const end = src.indexOf(';', i);
    if (end < 0) notXml('an unterminated reference');
    const body = src.slice(i + 1, end);
    i = end + 1;
    let m;
    if ((m = /^#([0-9]+)$/.exec(body)) || (m = /^#x([0-9A-Fa-f]+)$/.exec(body))) {
      const digits = m[1].replace(/^0+(?=.)/, '');
      const cp = digits.length > 8 ? -1 : parseInt(digits, body[1] === 'x' ? 16 : 10);
      if (!isXmlChar(cp)) notXml(`a reference to a character that is not allowed: &${body};`);
      return String.fromCodePoint(cp);
    }
    if (Object.hasOwn(XML_ENTITIES, body)) return XML_ENTITIES[body];
    return notXml(`an undeclared entity: &${body};`);
  };
  const comment = () => {
    const end = src.indexOf('-->', i + 4);
    if (end < 0) notXml('an unterminated comment');
    const body = src.slice(i + 4, end);
    if (body.includes('--') || body.endsWith('-')) notXml('-- inside a comment');
    i = end + 3;
  };
  const pi = () => {
    i += 2;
    const target = name();
    if (asciiLower(target) === 'xml') notXml('an XML declaration out of place');
    if (!skipS() && !startsWith('?>')) notXml('a malformed processing instruction');
    const end = src.indexOf('?>', i);
    if (end < 0) notXml('an unterminated processing instruction');
    i = end + 2;
    refuse('processing-instruction', target);
  };
  const misc = () => {
    for (;;) {
      skipS();
      if (startsWith('<!--')) comment();
      else if (startsWith('<?')) pi();
      else return;
    }
  };

  // The XML declaration: only at the very start.
  if (/^<\?xml[ \t\r\n]/.test(src)) {
    const end = src.indexOf('?>');
    if (end < 0) notXml('an unterminated XML declaration');
    const decl = src.slice(5, end);
    const m = /^[ \t\r\n]+version[ \t\r\n]*=[ \t\r\n]*(?:"([^"]*)"|'([^']*)')(?:[ \t\r\n]+encoding[ \t\r\n]*=[ \t\r\n]*(?:"([A-Za-z][A-Za-z0-9._-]*)"|'([A-Za-z][A-Za-z0-9._-]*)'))?(?:[ \t\r\n]+standalone[ \t\r\n]*=[ \t\r\n]*(?:"(?:yes|no)"|'(?:yes|no)'))?[ \t\r\n]*$/.exec(decl);
    if (!m) notXml('a malformed XML declaration');
    const version = m[1] ?? m[2];
    if (version !== '1.0') refuse('xml-version', version);
    const encoding = m[3] ?? m[4];
    if (encoding !== undefined && asciiLower(encoding) !== 'utf-8') refuse('not-utf-8', `encoding ${encoding}`);
    i = end + 2;
  }
  misc();
  if (startsWith('<!DOCTYPE')) refuse('doctype');
  if (!startsWith('<') || startsWith('<!') || startsWith('</')) notXml('no root element');

  const stack = []; // { qname, ns: Map }
  const resolve = (qname, scopes, isAttr) => {
    const parts = qname.split(':');
    if (parts.length > 2 || parts.some((p) => p === '')) notXml(`not a qualified name: ${qname}`);
    if (parts.length === 1) return { prefix: null, local: qname };
    const [prefix, local] = parts;
    if (prefix === 'xml' || (isAttr && prefix === 'xmlns')) return { prefix, local };
    if (prefix === 'xmlns') notXml(`the element prefix xmlns: ${qname}`);
    if (!scopes.some((s) => s.has(prefix))) refuse('undeclared-prefix', prefix);
    return { prefix, local };
  };

  let text = '';
  const flushText = () => {
    if (text !== '') visit.text(text, stack.length);
    text = '';
  };
  let done = false;
  while (!done) {
    if (i >= src.length) notXml('an unclosed element');
    if (startsWith('</')) {
      flushText();
      i += 2;
      const qname = name();
      skipS();
      if (!startsWith('>')) notXml('a malformed end tag');
      i++;
      const open = stack.pop();
      if (!open || open.qname !== qname) notXml(`mismatched end tag </${qname}>`);
      visit.end(open);
      if (stack.length === 0) done = true;
    } else if (startsWith('<!--')) {
      if (stack.length === 0) notXml('content before the root');
      flushText();
      comment();
    } else if (startsWith('<![CDATA[')) {
      if (stack.length === 0) notXml('content before the root');
      const end = src.indexOf(']]>', i + 9);
      if (end < 0) notXml('an unterminated CDATA section');
      text += src.slice(i + 9, end);
      i = end + 3;
    } else if (startsWith('<?')) {
      flushText();
      pi();
    } else if (startsWith('<!')) {
      notXml('a declaration inside the document');
    } else if (startsWith('<')) {
      flushText();
      i++;
      const qname = name();
      const attrs = [];
      for (;;) {
        const spaced = skipS();
        if (startsWith('/>') || startsWith('>')) break;
        if (!spaced) notXml('attributes must be separated by white space');
        const an = name();
        skipS();
        if (!startsWith('=')) notXml(`no value for the attribute ${an}`);
        i++;
        skipS();
        const q = src[i];
        if (q !== '"' && q !== "'") notXml(`an unquoted value of ${an}`);
        i++;
        let value = '';
        for (;;) {
          if (i >= src.length) notXml('an unterminated attribute value');
          const ch = src[i];
          if (ch === q) {
            i++;
            break;
          }
          if (ch === '<') notXml(`< in the value of ${an}`);
          if (ch === '&') value += reference();
          else {
            value += ch === '\t' || ch === '\n' || ch === '\r' ? ' ' : ch;
            i++;
          }
        }
        if (attrs.some((a) => a.qname === an)) notXml(`a duplicate attribute ${an}`);
        attrs.push({ qname: an, value });
      }
      const selfClosing = startsWith('/>');
      i += selfClosing ? 2 : 1;
      const ns = new Map();
      for (const a of attrs) {
        if (a.qname === 'xmlns') ns.set('', a.value);
        else if (a.qname.startsWith('xmlns:')) {
          if (a.value === '') notXml(`an empty namespace for ${a.qname}`);
          ns.set(a.qname.slice(6), a.value);
        }
      }
      const scopes = [...stack.map((e) => e.ns), ns];
      const el = { qname, ns, ...resolve(qname, scopes, false), depth: stack.length };
      for (const a of attrs) Object.assign(a, resolve(a.qname, scopes, true));
      visit.start(el, attrs);
      if (selfClosing) {
        visit.end(el);
        if (stack.length === 0) done = true;
      } else stack.push(el);
    } else if (src[i] === '&') {
      if (stack.length === 0) notXml('content before the root');
      text += reference();
    } else {
      if (stack.length === 0) notXml('text outside the root');
      const next = src.slice(i).search(/[<&]/);
      const chunk = next < 0 ? src.slice(i) : src.slice(i, i + next);
      if (chunk.includes(']]>')) notXml(']]> in text');
      text += chunk;
      i += chunk.length;
    }
  }
  misc();
  if (i < src.length) notXml('content after the root element');
}

function checkCss(value, where) {
  const lower = asciiLower(value);
  for (let at = lower.indexOf('url('); at >= 0; at = lower.indexOf('url(', at + 1)) {
    if (!/^ *['"]? *#/.test(lower.slice(at + 4))) refuse('external-reference', where);
  }
  if (lower.includes('@import')) refuse('css-import', where);
  if (lower.includes('image-set(')) refuse('image-set', where);
}

function checkIcon(bytes) {
  if (bytes.length > ICON_MAX) refuse('too-large', `${bytes.length} bytes`);
  let src;
  try {
    src = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    refuse('not-utf-8', 'bytes');
  }
  if (src.startsWith('\uFEFF')) src = src.slice(1);
  if (BAD_CHAR.test(src)) refuse('not-xml', 'a character outside XML 1.0');
  let root = null;
  const styles = [];
  parseXml(src, {
    start(el, attrs) {
      const local = asciiLower(el.local);
      if (root === null) {
        root = local;
        if (local !== 'svg') refuse('root-not-svg', local);
      }
      for (const a of attrs) {
        const name = asciiLower(a.local);
        if (name.startsWith('on')) refuse('event-attribute', name);
      }
      if (local === 'script' || local === 'foreignobject') refuse('forbidden-element', local);
      for (const a of attrs) {
        const name = asciiLower(a.local);
        if ((name === 'href' || name === 'src') && !a.value.startsWith('#')) refuse('external-reference', a.qname);
        if (name === 'attributename' && (a.value === 'href' || a.value.endsWith(':href'))) refuse('animated-href', a.value);
        checkCss(a.value, `attribute ${a.local}`);
        if (a.prefix === null && a.value.includes('\\')) refuse('backslash', `attribute ${a.local}`);
      }
      styles.push(local === 'style' ? { text: '' } : null);
    },
    end() {
      const style = styles.pop();
      if (style) {
        checkCss(style.text, 'style element');
        if (style.text.includes('\\')) refuse('backslash', 'style element');
      }
    },
    text(t) {
      for (const s of styles) if (s) s.text += t;
    },
  });
}

/** docs/public/icon.svg bytes (or null) -> icon. */
export function icon(bytes) {
  if (bytes === null || bytes === undefined) return { icon: null, diagnostics: [warning('icon', 'no-file')] };
  try {
    checkIcon(bytes);
  } catch (err) {
    if (!(err instanceof Refused)) throw err;
    return { icon: null, diagnostics: [formError('icon', err.code, err.detail)] };
  }
  return { icon: 'icon.svg', diagnostics: [] };
}

// ---------------------------------------------------------------- channels

export const CARRIES = Object.freeze({
  vanity: ['thumb'],
  skills: ['thumb'],
  'homebrew-tap': ['thumb', 'icon'],
  install: ['icon'],
});

/** The core block as a channel carries it, thumb and icon only where the channel has them. */
export function forChannel({ core, diagnostics }, channel) {
  const carried = CARRIES[channel];
  if (!carried) throw new Error(`unknown channel: ${channel}`);
  const dropped = ['thumb', 'icon'].filter((f) => !carried.includes(f));
  const out = {};
  for (const [k, v] of Object.entries(core)) if (!dropped.includes(k)) out[k] = v;
  return { core: out, diagnostics: diagnostics.filter((d) => !dropped.includes(d.field)) };
}

// ---------------------------------------------------------------- the block

/**
 * The core block of one snapshot, without schema, profile, publisher and
 * project.name. repo — the GET /repos answer; release — null (no version) or
 * { tag_name, sha, published_at, name }; readme — bytes, text or null;
 * thumb, icon — bytes or null.
 */
export function coreOf({ repo, guideFile, previewGuide, release = null, readme: readmeFile = null, thumb: thumbFile = null, icon: iconFile = null }) {
  const rel = releaseFields(repo.full_name, release);
  const d = describe(repo.description ?? null);
  const h = homepage(repo.homepage ?? null);
  const ax = axes(repo.topics ?? [], repo.is_template === true);
  const text = readmeFile === null || readmeFile === undefined
    ? null
    : typeof readmeFile === 'string' ? readmeFile : decodeReadme(readmeFile);
  const r = readme(text);
  const f = flags(repo);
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
      title: r.title,
      about: d.about,
      description: r.description,
      emoji: d.emoji,
      url: h.url,
      kind: ax.kind,
      theme: ax.theme,
      family: ax.family,
      status: ax.status,
      archived: f.archived,
      fork: f.fork,
      upstream: f.upstream,
      license: licenseId(repo.license ?? null),
    },
    thumb: t.thumb,
    icon: ic.icon,
  };
  const diagnostics = [
    ...ax.diagnostics, ...d.diagnostics, ...h.diagnostics, ...r.diagnostics,
    ...t.diagnostics, ...ic.diagnostics, ...rel.diagnostics,
  ];
  Object.assign(core.project, cardFields(core.project, repo.topics, guideFile, previewGuide, diagnostics))
  return { core, diagnostics };
}
