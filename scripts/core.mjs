// Hugs supplies the project fields. Brew adds release, thumb and icon diagnostics.
import {
  DICTIONARIES as DICTIONARY, asciiLower, axes, decodeReadme, describe, formError,
  homepage, isLine, length as cpLength, licenseId, readme, trim, warning,
} from '@octolab/hugs'
export {
  AXIS_VALUE, DICTIONARIES as DICTIONARY, axes, clean, decodeReadme, describe,
  homepage, isLine, isUrl as isHttpsUrl, licenseId, readme,
} from '@octolab/hugs'
import { cardFields } from './project.mjs'
export function isOwnerName(s) {
  return typeof s === 'string' && /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(s);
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

/** The axis values outside the dictionaries in use: check notes them, nothing else does. */
export function unknownAxes(project) {
  return Object.keys(DICTIONARY)
    .filter((a) => typeof project?.[a] === 'string' && !DICTIONARY[a].includes(project[a]))
    .map((a) => ({ axis: a, value: project[a] }));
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
