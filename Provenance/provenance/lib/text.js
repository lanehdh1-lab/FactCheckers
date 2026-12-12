const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeEntities(s = '') {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, g) => {
    if (g[0] === '#') {
      const code = g[1].toLowerCase() === 'x' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      try {
        return String.fromCodePoint(code);
      } catch {
        return match;
      }
    }
    return ENTITIES[g.toLowerCase()] ?? match;
  });
}

export function stripTags(s = '') {
  return decodeEntities(String(s).replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
}

/** Lowercase, straighten quotes, collapse whitespace: used to compare quotes with source text. */
export function normalize(s = '') {
  return String(s)
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐-―]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Numbers as plain strings, with thousands separators removed: "1,000" -> "1000". */
export function numbersIn(s = '') {
  return (String(s).match(/\d+(?:[.,]\d+)*/g) || []).map((n) => n.replace(/,/g, ''));
}

export function truncate(s = '', max = 400) {
  const t = String(s);
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '));
  return (end > max * 0.5 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, '')) + ' …';
}

const STOP = new Set(
  (
    'a an the of in on for to and or with without from by at as be been is are was were do does did can could will would should ' +
    'what which who whom how why when where it its this that these those there their about into than then so such not no yes ' +
    'i me my we our you your they them he she his her any some more most much many very also just over under between ' +
    'tell show give find please explain say says said true false really actually ever'
  ).split(' '),
);

/** Plain search keywords from a question, in order, without duplicates. */
export function keywords(question, max = 6) {
  const out = [];
  for (const t of String(question).toLowerCase().match(/[a-z0-9][a-z0-9-]*/g) || []) {
    if (t.length < 3 || STOP.has(t) || out.includes(t)) continue;
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}
