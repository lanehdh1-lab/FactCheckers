// All page text from the server is set with textContent. Nothing from a source is ever parsed as HTML.

const $ = (s) => document.querySelector(s);

function h(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    node.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    node.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return node;
}

const safeUrl = (u) => (typeof u === 'string' && u.startsWith('https://') ? u : '');
function link(url, text) {
  const href = safeUrl(url);
  return href ? h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text) : h('span', {}, text);
}
const chip = (text, tone = '', title = '') => h('span', { class: `chip ${tone}`.trim(), title: title || false }, text);

// ---- pages ---------------------------------------------------------------------------

function showView() {
  const name = ['method', 'sources'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'search';
  document.querySelectorAll('[data-view]').forEach((s) => (s.hidden = s.dataset.view !== name));
  document.querySelectorAll('[data-nav]').forEach((a) => {
    if (a.dataset.nav === name) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', showView);
showView();

// ---- result rendering ----------------------------------------------------------------

const PEER = {
  supported: ['Journal peer review supported', 'good'],
  unconfirmed: ['Peer review unconfirmed', 'warn'],
};
const INTEGRITY = {
  clear: ['No retraction found', 'good'],
  concern: ['Expression of concern', 'bad'],
  retracted: ['Retracted', 'bad'],
  unchecked: ['Retraction check incomplete', 'warn'],
};
const FORCE = {
  'check-ecfr': ['Published rule. Check eCFR for current text', 'warn'],
  no: ['Proposal. Not law in force', 'bad'],
  'current-compilation': ['Current text (unofficial compilation)', 'good'],
  'not-current': ['Not the current text', 'bad'],
};

function ids(r) {
  const out = [];
  if (r.pmid) out.push(h('div', {}, 'PMID ', link(`https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/`, r.pmid)));
  if (r.doi) out.push(h('div', {}, 'DOI ', link(`https://doi.org/${encodeURI(r.doi)}`, r.doi)));
  return out.length ? out : '–';
}

function scienceTable(records) {
  const rows = records.map((r, i) => {
    const [pt, pTone] = PEER[r.peerReview.status] || PEER.unconfirmed;
    const [it, iTone] = INTEGRITY[r.integrity?.state || 'unchecked'];
    return h(
      'tr',
      {},
      h('td', {}, String(i + 1)),
      h('td', { class: 'title-cell' }, link(r.url, r.title || '(untitled)'), h('span', { class: 'sub' }, [r.journal, r.year].filter(Boolean).join(' · ')), h('span', { class: 'sub' }, `Found in ${r.sourceNames.join(' and ')}`)),
      h('td', { class: 'mono' }, ids(r)),
      h('td', {}, r.evidenceLabel),
      h('td', {}, chip(pt, pTone)),
      h('td', {}, chip(it, iTone)),
      h('td', {}, r.access),
    );
  });
  return h(
    'div',
    { class: 'scroll' },
    h(
      'table',
      { class: 'grid' },
      h('caption', { class: 'sr' }, 'Journal records used as evidence'),
      h('thead', {}, h('tr', {}, ...['#', 'Record', 'Identifier', 'Study design', 'Journal peer review', 'Retraction check', 'Read'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, rows),
    ),
  );
}

function lawTable(records) {
  const rows = records.map((r) => {
    const [ft, fTone] = FORCE[r.inForce] || ['', ''];
    return h(
      'tr',
      {},
      h('td', { class: 'title-cell' }, link(r.url, r.title), h('span', { class: 'sub' }, `${r.sourceNames[0]}${r.citation ? ' · ' + r.citation : ''}`)),
      h('td', {}, r.docType),
      h('td', {}, ft ? chip(ft, fTone) : '–'),
      h('td', {}, r.agencies?.length ? r.agencies.join(', ') : '–'),
      h('td', {}, r.publicationDate || r.effectiveOn || '–'),
    );
  });
  return h(
    'div',
    { class: 'scroll' },
    h(
      'table',
      { class: 'grid' },
      h('thead', {}, h('tr', {}, ...['Document', 'Type', 'Status', 'Agency', 'Date'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, rows),
    ),
  );
}

function scienceCards(records, findings) {
  const byId = new Map(findings.map((f) => [f.recordId, f]));
  return h(
    'ul',
    { class: 'cards' },
    records.map((r) => {
      const f = byId.get(r.id);
      const body = [];
      if (f) {
        body.push(h('p', { class: 'take' }, f.text), h('blockquote', {}, `“${f.quote}”`), h('p', { class: 'own' }, 'Statement written by the model and checked against this quote.'));
      } else if (r.excerpt?.text) {
        if (r.excerpt.takeaway) body.push(h('p', {}, h('span', { class: 'take' }, 'Conclusion in the abstract: '), r.excerpt.takeaway));
        body.push(h('p', { class: 'own' }, 'Abstract, in the source’s own words:'), h('blockquote', {}, r.excerpt.text));
      } else {
        body.push(h('p', { class: 'own' }, 'No abstract is available for this record.'));
      }
      if (r.excerpt?.sample) body.push(h('p', { class: 'own' }, `Sample size mentioned in the abstract: ${r.excerpt.sample}`));
      body.push(h('p', { class: 'own' }, r.peerReview.basis));
      if (r.integrity?.notes?.length) body.push(h('p', { class: 'own' }, `Notes: ${r.integrity.notes.join('; ')}.`));
      return h('li', { class: 'card' }, h('h3', {}, link(r.url, r.title || '(untitled)')), h('span', { class: 'sub' }, `${r.evidenceLabel} · ${[r.journal, r.year].filter(Boolean).join(' · ')}`), body);
    }),
  );
}

function lawCards(records) {
  return h(
    'ul',
    { class: 'cards' },
    records.map((r) =>
      h(
        'li',
        { class: 'card' },
        h('h3', {}, link(r.url, r.title)),
        h('span', { class: 'sub' }, [r.docType, r.citation, r.effectiveOn ? `effective ${r.effectiveOn}` : ''].filter(Boolean).join(' · ')),
        r.abstract ? h('blockquote', {}, r.abstract) : h('p', { class: 'own' }, 'No summary text in the record. Open the link for the full text.'),
        r.cfrRefs?.length && r.sourceNames[0] !== 'eCFR' ? h('p', { class: 'own' }, `Affects: ${r.cfrRefs.join(', ')}`) : null,
      ),
    ),
  );
}

function section(title, ...kids) {
  return h('section', { class: 'part' }, h('h2', {}, title), ...kids);
}

function renderResult(rep) {
  const root = $('#result');
  root.replaceChildren();
  if (rep.demo) root.append(h('div', { class: 'banner' }, 'Demonstration data. These are invented test records, not real search results.'));

  const rating = rep.answer.rating;
  root.append(
    section(
      'Direct answer',
      h(
        'div',
        { class: 'answer' },
        h('p', {}, rep.answer.text),
        rating ? h('div', { class: 'rating' }, h('span', {}, `${rating.label}:`), h('strong', {}, rating.value), h('span', {}, rating.why)) : null,
        h('div', { class: 'basis' }, rep.answer.basis === 'model' ? 'Summary written by a model. Every statement was checked against a quote from a retrieved record.' : 'Written by the program from the records found, not by a model.'),
      ),
    ),
  );

  const sci = rep.science;
  const law = rep.law;
  if (sci || law) {
    const kids = [];
    if (sci) {
      kids.push(h('h3', {}, 'Scientific literature'));
      kids.push(sci.records.length ? scienceTable(sci.records) : h('p', {}, 'No journal record passed the filters.'));
      if (sci.notShown) kids.push(h('p', { class: 'own' }, `${sci.notShown} more usable record${sci.notShown === 1 ? ' was' : 's were'} found but not shown. Open the PubMed search below for the rest.`));
    }
    if (law) {
      kids.push(h('h3', { style: false }, 'Federal rules'));
      kids.push(law.records.length ? lawTable(law.records) : h('p', {}, 'No federal rule or regulation was found.'));
    }
    root.append(section('Verified sources', ...kids));

    const cards = [];
    if (sci?.records.length) cards.push(scienceCards(sci.records, rep.findings));
    if (law?.records.length) cards.push(lawCards(law.records));
    if (cards.length) root.append(section('What each source says', ...cards));
  }

  root.append(section('Assessment', h('ul', { class: 'notes' }, rep.assessment.map((a) => h('li', {}, a)))));

  const removed = sci?.excluded || [];
  if (removed.length) {
    root.append(
      h(
        'details',
        {},
        h('summary', {}, `Removed from the results (${removed.length})`),
        h('ul', {}, removed.map((e) => h('li', {}, link(e.url, e.title || '(untitled)'), ` · ${e.source}: ${e.reason}`))),
      ),
    );
  }
  if (rep.rejectedFindings?.length) {
    root.append(
      h(
        'details',
        {},
        h('summary', {}, `Model statements that failed checking (${rep.rejectedFindings.length})`),
        h('ul', {}, rep.rejectedFindings.map((x) => h('li', {}, `${x.why}${x.text ? ` — “${x.text}”` : ''}`))),
      ),
    );
  }

  const t = rep.trail;
  const trailRows = t.searches.map((s) => h('tr', {}, h('td', {}, s.source), h('td', {}, s.label, h('span', { class: 'sub mono' }, s.query)), h('td', {}, s.ok ? String(s.count) : '–'), h('td', {}, s.ok ? chip('Answered', 'good') : chip(`Failed: ${s.error}`, 'bad'))));
  const trailKids = [
    h('div', { class: 'scroll' }, h('table', { class: 'grid', style: false }, h('thead', {}, h('tr', {}, ...['Source', 'Search', 'Records', 'Status'].map((x) => h('th', { scope: 'col' }, x)))), h('tbody', {}, trailRows))),
    h('ul', { class: 'notes' }, ...t.notices.map((n) => h('li', {}, n)), sci ? h('li', {}, `Retraction checks completed: ${t.integrity.completed} of ${t.integrity.attempted}.`) : null, h('li', {}, t.model.used ? (t.model.error ? `Model summary failed: ${t.model.error}` : `Model summary: ${t.model.accepted || 0} statement(s) passed checking, ${t.model.rejected || 0} rejected.`) : t.model.reason), h('li', {}, `Finished in ${(t.tookMs / 1000).toFixed(1)} seconds on ${new Date(rep.generatedAt).toLocaleString()}.`)),
  ];
  root.append(section('How this was searched', ...trailKids));
  root.append(section('Search elsewhere', h('ul', { class: 'links' }, rep.links.map((l) => h('li', {}, link(l.url, l.name), h('span', { class: 'sub' }, l.note))))));

  root.hidden = false;
  root.setAttribute('tabindex', '-1');
  root.focus({ preventScroll: true });
  root.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

// ---- form ---------------------------------------------------------------------------

let controller = null;
let timer = null;

function setBusy(on, mode) {
  $('#go').disabled = on;
  $('#cancel').hidden = !on;
  const status = $('#status');
  clearInterval(timer);
  if (!on) {
    status.hidden = true;
    return;
  }
  const where = mode === 'law' ? 'the Federal Register and eCFR' : mode === 'science' ? 'PubMed, Europe PMC and Crossref' : 'the journal and federal sources';
  let sec = 0;
  const draw = () => status.replaceChildren(h('span', { class: 'spin', 'aria-hidden': 'true' }), h('span', {}, `Searching ${where}… ${sec}s. This usually takes 10 to 40 seconds.`));
  draw();
  status.hidden = false;
  timer = setInterval(() => {
    sec++;
    draw();
  }, 1000);
}

function showError(msg) {
  const box = $('#error');
  box.textContent = msg;
  box.hidden = !msg;
}

async function submit(e) {
  e.preventDefault();
  const question = $('#q').value.trim();
  const mode = $('#mode').value;
  showError('');
  if (question.length < 8) return showError('Write a full question or claim (at least a few words).');
  $('#result').hidden = true;
  controller = new AbortController();
  setBusy(true, mode);
  try {
    const code = $('#code').value;
    const res = await fetch('/api/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(code ? { 'x-access-code': code } : {}) },
      body: JSON.stringify({ question, mode }),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      needCode(true);
      store('code', '');
      $('#code').focus();
      throw new Error(code ? 'That access code was not accepted. Check it and try again.' : 'Enter the access code to search.');
    }
    if (!res.ok) throw new Error(data.error || 'The search failed. Try again.');
    store('code', code && $('#remember').checked ? code : '');
    renderResult(data);
  } catch (err) {
    if (err.name === 'AbortError') return;
    // fetch itself throws a TypeError when the phone has no connection or the host is still waking up.
    showError(err instanceof TypeError ? (navigator.onLine === false ? 'You are offline. Connect to the internet and try again.' : 'Could not reach the server. If it was idle it may take about a minute to wake up. Wait a moment and try again.') : err.message || 'The search failed. Try again.');
  } finally {
    setBusy(false);
    controller = null;
  }
}

// ---- access code and phone install -------------------------------------------------------
// Browser storage can be blocked (private windows, work policies), so every use is wrapped.

function store(key, value) {
  try {
    if (value) localStorage.setItem(`provenance.${key}`, value);
    else localStorage.removeItem(`provenance.${key}`);
  } catch {
    /* the page works without it */
  }
}
function recall(key) {
  try {
    return localStorage.getItem(`provenance.${key}`) || '';
  } catch {
    return '';
  }
}
function needCode(on) {
  $('#codebox').hidden = !on;
}

(async () => {
  try {
    const res = await fetch('/api/health');
    const info = await res.json();
    if (info.needsCode) {
      needCode(true);
      const saved = recall('code');
      if (saved) {
        $('#code').value = saved;
        $('#remember').checked = true;
      }
    }
  } catch {
    /* offline or waking up: the search will explain if it fails */
  }
})();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

$('#form').addEventListener('submit', submit);
$('#cancel').addEventListener('click', () => controller?.abort());
$('#q').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) $('#form').requestSubmit();
});
document.querySelectorAll('[data-example]').forEach((b) =>
  b.addEventListener('click', () => {
    $('#q').value = b.dataset.example;
    $('#q').focus();
  }),
);
