'use strict';

const $ = sel => document.querySelector(sel);
const fmtInt = value => Number(value).toLocaleString('en-US');
const fmt2 = value => Number(value).toFixed(2);
const clampNum = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const PROGRESS_KEY = 'inkwell-progress-v1';
const ORDER = ['trace', 'coverage', 'gap'];

const state = {
  data: null,
  gapScan: null,
  coverageScan: null,
  traceChoice: null,
  mirrorChoice: null,
  coverageChoice: null,
  gapChoice: null,
  gapFound: false,
  gapGuided: false,
  mode: 'trace',
};

/* ---------- local progression (no accounts, no database) ---------- */

function loadProgress() {
  try {
    return JSON.parse(localStorage.getItem(PROGRESS_KEY)) || {};
  } catch {
    return {};
  }
}

function isComplete(key, progress) {
  if (key === 'trace') return Boolean(progress.trace?.choice);
  if (key === 'coverage') return Boolean(progress.coverage?.choice);
  if (key === 'gap') return Boolean(progress.gap?.located || progress.gap?.guided);
  return false;
}

function allComplete(progress) {
  return ORDER.every(key => isComplete(key, progress));
}

function saveProgress(patch) {
  const next = { ...loadProgress(), ...patch };
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(next));
  } catch {
    /* private browsing: progression is best effort */
  }
  renderSteps();
  renderFieldReport();
  return next;
}

function renderSteps() {
  const progress = loadProgress();
  const next = ORDER.find(key => !isComplete(key, progress));
  document.querySelectorAll('.steps a').forEach(link => {
    const key = link.dataset.step;
    const status = link.querySelector('.step-status');
    const done = isComplete(key, progress);
    link.classList.toggle('done', done);
    if (!status) return;
    if (done) status.textContent = '✓ Completed';
    else if (key === state.mode && progress[key]) status.textContent = '→ In progress';
    else if (key === next) status.textContent = '→ Up next';
    else status.textContent = '○';
  });
}

/* ---------- shared share controls with live preview ---------- */

function setupShare(prefix, type, getData, getText, urlOverride) {
  const select = $(`#${prefix}-format`);
  for (const [key, format] of Object.entries(window.InkwellCards.FORMATS)) {
    const option = document.createElement('option');
    option.value = key;
    option.textContent = format.label;
    select.appendChild(option);
  }
  select.value = 'landscape';
  const status = $(`#${prefix}-status`);
  const preview = $(`#${prefix}-preview`);
  const block = select.closest('.share-block');
  const modeButtons = [...block.querySelectorAll('.mode-btn')];
  let mode = modeButtons.some(btn => btn.dataset.mode === 'challenge')
    ? 'challenge'
    : 'result';
  const url = urlOverride || `${window.location.origin}/challenge/${type}/`;
  const currentData = () => ({ ...getData(), variant: mode });
  let token = 0;

  const updatePreview = async () => {
    const current = ++token;
    try {
      const canvas = await window.InkwellCards.render(
        type,
        select.value,
        currentData()
      );
      if (current !== token) return;
      preview.replaceChildren(canvas);
    } catch (err) {
      preview.textContent = `Preview unavailable: ${err.message || err}`;
    }
  };

  modeButtons.forEach(button => {
    button.addEventListener('click', () => {
      mode = button.dataset.mode;
      modeButtons.forEach(item =>
        item.setAttribute('aria-pressed', String(item === button))
      );
      updatePreview();
    });
  });
  select.addEventListener('change', updatePreview);

  const copyLink = async () => {
    await navigator.clipboard.writeText(url);
    status.textContent = `Link copied: ${url}`;
  };

  const run = async action => {
    try {
      const caption = getText(mode);
      if (action === 'download') {
        status.textContent = 'Rendering card…';
        await window.InkwellCards.download(type, select.value, currentData());
        status.textContent = 'Evidence card downloaded.';
      } else if (action === 'share') {
        status.textContent = 'Rendering card…';
        const shared = await window.InkwellCards.share(
          type,
          select.value,
          currentData(),
          caption,
          url
        );
        if (shared) {
          status.textContent = `Shared with link: ${url}`;
        } else {
          await window.InkwellCards.download(type, select.value, currentData());
          status.textContent =
            'Native image sharing is unavailable here — card downloaded. Link: ' + url;
        }
      } else if (action === 'link') {
        const payload = { title: 'Inkwell', text: caption, url };
        if (navigator.share) {
          await navigator.share(payload);
          status.textContent = `Shared link: ${url}`;
        } else {
          await copyLink();
        }
      } else if (action === 'copy') {
        await copyLink();
      }
    } catch (err) {
      if (err && err.name === 'AbortError') {
        status.textContent = '';
        return;
      }
      status.textContent = `Action failed: ${err.message || err}`;
    }
  };
  const bind = (id, fn) => {
    const element = $(`#${id}`);
    if (element) element.addEventListener('click', fn);
  };
  bind(`${prefix}-download`, () => run('download'));
  bind(`${prefix}-share-btn`, () => run('share'));
  bind(`${prefix}-share-link`, () => run('link'));
  bind(`${prefix}-copy`, () => run('copy'));
  return { update: updatePreview };
}

function renderNext(containerId, message, href, label) {
  const box = $(`#${containerId}`);
  box.hidden = false;
  box.replaceChildren();
  const p = document.createElement('p');
  p.className = 'message';
  p.textContent = message;
  const link = document.createElement('a');
  link.className = 'primary';
  link.href = href;
  link.textContent = label;
  box.append(p, link);
}

/* ---------- challenge 01: trace ---------- */

function traceMessage(choice) {
  const trace = state.data.trace;
  const chosen = choice === 'uncertain' ? 'could not tell' : `chose ${choice}`;
  return `You ${chosen}. Nexus chose Trace ${trace.original.selection}. The digital reference points to Trace ${trace.original.reference_marker}.`;
}

function renderCompare() {
  const box = $('#trace-compare');
  const trace = state.data.trace;
  box.hidden = false;
  box.replaceChildren();
  const heading = document.createElement('h2');
  heading.textContent = 'Human · Model · Reference';
  const table = document.createElement('table');
  table.className = 'data-table';
  const rows = [
    ['Evidence', 'Original', 'Mirrored'],
    ['Your selection', state.traceChoice === 'uncertain' ? "Can't tell" : `Trace ${state.traceChoice}`, state.mirrorChoice === 'uncertain' ? "Can't tell" : `Trace ${state.mirrorChoice}`],
    ['Nexus selection', `Trace ${trace.original.selection}`, `Trace ${trace.mirror.selection}`],
    ['Digital reference', `Trace ${trace.original.reference_marker}`, `Trace ${trace.mirror.reference_marker}`],
    ['Same physical feature selected by Nexus', 'Yes', 'Yes'],
  ];
  for (const cells of rows) {
    const tr = document.createElement('tr');
    cells.forEach((text, i) => {
      const cell = document.createElement(i === 0 ? 'th' : 'td');
      cell.textContent = text;
      tr.appendChild(cell);
    });
    table.appendChild(tr);
  }
  const note = document.createElement('p');
  note.className = 'note';
  note.textContent =
    'Nexus was asked which marker sits on a plausible continuous curve, not which value matches the reference. It was not asked for a confidence estimate. Consistency across the flip does not make either answer the measurement, and the advisory review never changes the deterministic score.';
  box.append(heading, table, note);

  const receiptBlock = document.createElement('details');
  receiptBlock.className = 'evidence';
  const summary = document.createElement('summary');
  summary.textContent = 'Inference receipts and exact visual question';
  receiptBlock.appendChild(summary);
  const body = document.createElement('div');
  body.className = 'evidence-body';
  const question = document.createElement('p');
  question.className = 'reason';
  question.textContent = `Question sent to Nexus: “${trace.prompt || 'Which center sits on a plausible continuous variable log trace rather than a straight grid rule, speck or blank paper?'}”`;
  body.appendChild(question);
  const receiptTable = document.createElement('table');
  const receiptRows = [
    ['Served model', 'original', trace.original.receipt.served_model || 'not reported'],
    ['Served model', 'mirror', trace.mirror.receipt.served_model || 'not reported'],
    ['Latency', 'original', trace.original.receipt.latency_ms != null ? `${Math.round(trace.original.receipt.latency_ms)} ms` : 'not reported'],
    ['Latency', 'mirror', trace.mirror.receipt.latency_ms != null ? `${Math.round(trace.mirror.receipt.latency_ms)} ms` : 'not reported'],
    ['Tokens (prompt / completion / total)', 'original', `${trace.original.receipt.prompt_tokens ?? '—'} / ${trace.original.receipt.completion_tokens ?? '—'} / ${trace.original.receipt.total_tokens ?? '—'}`],
    ['Tokens (prompt / completion / total)', 'mirror', `${trace.mirror.receipt.prompt_tokens ?? '—'} / ${trace.mirror.receipt.completion_tokens ?? '—'} / ${trace.mirror.receipt.total_tokens ?? '—'}`],
    ['Reported cost', 'original', trace.original.receipt.reported_cost_usd == null ? 'not reported' : `$${Number(trace.original.receipt.reported_cost_usd).toFixed(6)}`],
    ['Reported cost', 'mirror', trace.mirror.receipt.reported_cost_usd == null ? 'not reported' : `$${Number(trace.mirror.receipt.reported_cost_usd).toFixed(6)}`],
  ];
  for (const [label, view, value] of receiptRows) {
    const tr = document.createElement('tr');
    const td1 = document.createElement('td');
    td1.textContent = `${label} (${view})`;
    const td2 = document.createElement('td');
    td2.textContent = String(value);
    tr.append(td1, td2);
    receiptTable.appendChild(tr);
  }
  body.appendChild(receiptTable);
  receiptBlock.appendChild(body);
  box.appendChild(receiptBlock);

  const pairs = trace.pairs || [];
  if (pairs.length > 1) {
    const other = document.createElement('details');
    other.className = 'evidence';
    const otherSummary = document.createElement('summary');
    otherSummary.textContent = `Other recorded disagreements (${pairs.length - 1})`;
    other.appendChild(otherSummary);
    const otherBody = document.createElement('div');
    otherBody.className = 'evidence-body';
    const p = document.createElement('p');
    p.textContent =
      'Four method/well pairs were selected after scoring as the largest absolute disagreement; each was run again with a synthetic horizontal flip. These are selected discrepancies, not a representative model-accuracy estimate.';
    otherBody.appendChild(p);
    for (const pair of pairs) {
      if (pair.label === trace.pairLabel) continue;
      const item = document.createElement('details');
      const s = document.createElement('summary');
      s.textContent = `${pair.label} · ${pair.depth_ft} ft`;
      item.appendChild(s);
      const grid = document.createElement('div');
      grid.className = 'pair-grid';
      for (const [viewKey, viewLabel] of [['original', 'Original'], ['mirror', 'Synthetic mirror']]) {
        const view = pair[viewKey];
        const fig = document.createElement('figure');
        const img = document.createElement('img');
        img.src = view.image;
        img.alt = `${pair.label} ${viewLabel} crop`;
        const cap = document.createElement('figcaption');
        cap.textContent = `${viewLabel} · Nexus chose ${view.selection} · reference ${view.reference_marker}`;
        const obs = document.createElement('p');
        obs.className = 'reason';
        obs.textContent = view.observation;
        fig.append(img, cap, obs);
        grid.appendChild(fig);
      }
      item.appendChild(grid);
      otherBody.appendChild(item);
    }
    other.appendChild(otherBody);
    box.appendChild(other);
  }
}

function setupTrace() {
  const trace = state.data.trace;
  $('#trace-depth').textContent = trace.depth_ft.toFixed(1);
  $('#trace-image').src = trace.original.image;
  $('#mirror-image').src = trace.mirror.image;
  if (trace.markers) {
    document.querySelectorAll('#trace-figure .hotspot').forEach(button => {
      const marker = trace.markers[button.dataset.choice];
      if (!marker) return;
      button.style.left = `${marker.x * 100}%`;
      button.style.top = `${marker.y * 100}%`;
    });
  }

  const evidence = $('#trace-evidence-body');
  evidence.replaceChildren();
  const addRow = (label, value) => {
    const p = document.createElement('p');
    const strong = document.createElement('strong');
    strong.textContent = `${label}: `;
    p.append(strong, document.createTextNode(value));
    evidence.appendChild(p);
  };
  addRow('Disputed depth', `${trace.depth_ft.toFixed(1)} ft · GR · API ${trace.api}`);
  addRow(
    'Candidate reading',
    `${trace.candidate_gapi.toFixed(2)} GAPI (reference ${trace.reference_gapi.toFixed(2)} GAPI; printed scale ${trace.scale_min}–${trace.scale_max})`
  );
  const why = document.createElement('p');
  why.textContent =
    `The reference reading (${trace.reference_gapi.toFixed(2)} GAPI) sits just beyond the printed ${trace.scale_max} GAPI scale. The model was asked which marker sits on a plausible continuous curve, not which value matches the reference. A convincing-looking curve is not necessarily the right measurement, and a reference is not infallible.`;
  evidence.appendChild(why);
  const link = document.createElement('p');
  const a = document.createElement('a');
  a.href = trace.audit_link;
  a.textContent = 'Inspect the exact depth in the Audit Lab →';
  link.appendChild(a);
  evidence.appendChild(link);

  const share = setupShare(
    'trace',
    'trace',
    () => {
      const choice = state.traceChoice || 'uncertain';
      let message;
      if (choice === 'uncertain') {
        message = `I could not tell. Nexus chose ${trace.original.selection}.`;
      } else if (choice === trace.original.selection) {
        message = 'We agreed. The reference disagreed.';
      } else {
        message = 'I picked the reference. Nexus chose the other trace.';
      }
      return {
        depth: trace.depth_ft.toFixed(1),
        choice: choice === 'uncertain' ? '?' : choice,
        nexus: trace.original.selection,
        reference: trace.original.reference_marker,
        message,
        image: trace.original.image,
        markers: trace.markers,
      };
    },
    mode =>
      mode === 'challenge'
        ? 'Which trace would you trust? At 1,884.5 ft two readings disagree — follow the ink and choose.'
        : 'I compared my trace pick with Nexus and the published reference at 1,884.5 ft. What would you choose?'
  );

  const chooseTrace = choice => {
    if (state.traceChoice) return;
    state.traceChoice = choice;
    const button = document.querySelector(
      `#trace-choices button[data-choice="${choice}"]`
    );
    if (button) button.setAttribute('aria-pressed', 'true');
    const reveal = $('#trace-reveal');
    reveal.replaceChildren();
    const row = document.createElement('div');
    row.className = 'verdict-row';
    for (const [label, value] of [
      ['You chose', choice === 'uncertain' ? "Can't tell" : `Trace ${choice}`],
      ['Nexus chose', `Trace ${trace.original.selection}`],
      ['Reference', `Trace ${trace.original.reference_marker}`],
    ]) {
      const div = document.createElement('div');
      const span = document.createElement('span');
      span.textContent = label;
      const strong = document.createElement('strong');
      strong.textContent = value;
      div.append(span, strong);
      row.appendChild(div);
    }
    const msg = document.createElement('p');
    msg.className = 'message';
    msg.textContent = traceMessage(choice);
    const detail = document.createElement('p');
    detail.textContent =
      `The candidate reads ${trace.candidate_gapi.toFixed(2)} GAPI. The reference reads ` +
      `${trace.reference_gapi.toFixed(2)} GAPI, just beyond the printed ${trace.scale_max} scale. ` +
      "A convincing-looking curve isn't necessarily the right measurement. And a reference isn't infallible.";
    const audit = document.createElement('p');
    audit.className = 'audit-link';
    const auditLink = document.createElement('a');
    auditLink.href = trace.audit_link;
    auditLink.textContent = 'Inspect 1,884.5 ft in the Audit Lab →';
    audit.appendChild(auditLink);
    const mirrorButton = document.createElement('button');
    mirrorButton.type = 'button';
    mirrorButton.className = 'secondary';
    mirrorButton.textContent = 'Would you make the same decision if we flipped the image? →';
    mirrorButton.addEventListener('click', () => {
      const mirror = $('#trace-mirror');
      mirror.hidden = false;
      mirror.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    reveal.append(row, msg, detail, audit, mirrorButton);
    reveal.hidden = false;
    $('#trace-evidence').hidden = false;
    $('#trace .teaching').hidden = false;
    $('#trace-share').hidden = false;
    share.update();
    saveProgress({ trace: { choice, mirrorChoice: state.mirrorChoice } });
    renderNext(
      'trace-next',
      'You and Nexus have compared the ink. Next: would you buy the more complete file?',
      '/challenge/coverage/',
      'Take challenge 02 →'
    );
  };

  const choiceButtons = [
    ...document.querySelectorAll('#trace-choices button[data-choice]'),
    ...document.querySelectorAll('#trace-figure .hotspot[data-choice]'),
  ];
  choiceButtons.forEach(button => {
    button.addEventListener('click', () => chooseTrace(button.dataset.choice));
  });

  // Magnifier lens over the scan
  const figure = $('#trace-figure');
  const lens = $('#trace-lens');
  const moveLens = ev => {
    const rect = figure.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;
    if (x < 0 || y < 0 || x > rect.width || y > rect.height) {
      lens.classList.remove('active');
      return;
    }
    const zoom = 2.4;
    lens.style.backgroundImage = `url(${trace.original.image})`;
    lens.style.backgroundSize = `${rect.width * zoom}px ${rect.height * zoom}px`;
    lens.style.backgroundPosition = `${-x * zoom + lens.offsetWidth / 2}px ${-y * zoom + lens.offsetHeight / 2}px`;
    lens.style.left = `${x}px`;
    lens.style.top = `${y}px`;
    lens.classList.add('active');
  };
  figure.addEventListener('pointermove', moveLens);
  figure.addEventListener('pointerdown', moveLens);
  figure.addEventListener('pointerleave', () => lens.classList.remove('active'));

  $('#mirror-choices').addEventListener('click', ev => {
    const button = ev.target.closest('button[data-choice]');
    if (!button || state.mirrorChoice) return;
    state.mirrorChoice = button.dataset.choice;
    button.setAttribute('aria-pressed', 'true');
    const mirror = trace.mirror;
    const reveal = $('#mirror-reveal');
    reveal.replaceChildren();
    const row = document.createElement('div');
    row.className = 'verdict-row';
    for (const [label, value] of [
      ['You chose', state.mirrorChoice === 'uncertain' ? "Can't tell" : `Trace ${state.mirrorChoice}`],
      ['Nexus chose', `Trace ${mirror.selection}`],
      ['Reference', `Trace ${mirror.reference_marker}`],
    ]) {
      const div = document.createElement('div');
      const span = document.createElement('span');
      span.textContent = label;
      const strong = document.createElement('strong');
      strong.textContent = value;
      div.append(span, strong);
      row.appendChild(div);
    }
    const msg = document.createElement('p');
    msg.className = 'message';
    if (state.mirrorChoice === mirror.selection) {
      msg.textContent =
        'The model picked the same physical feature again — the one the reference does not favor. Consistency alone cannot tell us which trace is gamma ray.';
    } else if (state.mirrorChoice === 'uncertain') {
      msg.textContent =
        'Still uncertain — that is honest. The model was consistent across the flip, but consistency is not accuracy.';
    } else {
      msg.textContent =
        'You picked the trace the mirrored reference favors. The model stayed on the same physical feature as before.';
    }
    reveal.append(row, msg);
    reveal.hidden = false;
    saveProgress({ trace: { choice: state.traceChoice, mirrorChoice: state.mirrorChoice } });
    renderCompare();
  });
}

/* ---------- challenge 02: coverage ---------- */

function coverageStats(tolerance) {
  const { samples, requested } = state.data.coverage;
  const out = {};
  for (const key of ['A', 'B']) {
    let within = 0;
    let outside = 0;
    let missing = 0;
    const values = samples[key];
    for (let i = 0; i < samples.depths.length; i++) {
      const ref = samples.reference[i];
      if (ref === null) continue;
      const value = values[i];
      if (value === null) missing += 1;
      else if (Math.abs(value - ref) <= tolerance) within += 1;
      else outside += 1;
    }
    out[key] = { within, outside, missing, requested };
  }
  return out;
}

function coverageCardData() {
  const coverage = state.data.coverage;
  const tolerance = Number($('#tolerance').value);
  const stats = coverageStats(tolerance);
  const requested = coverage.candidates.A.requested;
  const compareA = (100 * stats.A.within) / requested;
  const compareB = (100 * stats.B.within) / requested;
  const base = {
    coverageA: coverage.candidates.A.coverage_pct,
    coverageB: coverage.candidates.B.coverage_pct,
    compareA,
    compareB,
    requested,
    tolerance,
    exploratory: tolerance !== 12.5,
  };
  const selected =
    state.coverageChoice === 'A' || state.coverageChoice === 'B'
      ? state.coverageChoice
      : null;
  if (!selected) {
    const a = coverage.candidates.A;
    return {
      ...base,
      candidateLabel: 'Illustrative · Candidate A',
      coveragePct: a.coverage_pct,
      withinPct: compareA,
      returned: a.returned,
      within: stats.A.within,
      takeaway: 'Neither file accepted on coverage alone; Candidate A shown as an example.',
    };
  }
  const entry = coverage.candidates[selected];
  const stat = stats[selected];
  return {
    ...base,
    candidateLabel: `Candidate ${selected}`,
    coveragePct: entry.coverage_pct,
    withinPct: (100 * stat.within) / entry.requested,
    returned: entry.returned,
    within: stat.within,
    takeaway:
      selected === 'A'
        ? `Only ${fmtInt(stat.within)} of ${fmtInt(entry.returned)} returned readings within tolerance (of ${fmtInt(requested)} requested).`
        : `Missing ${fmtInt(entry.missing)} requested depths despite ${entry.coverage_pct.toFixed(2)}% coverage (${fmtInt(stat.within)} of ${fmtInt(requested)} requested within tolerance).`,
  };
}

function renderTolerance() {
  const tolerance = Number($('#tolerance').value);
  $('#tol-value').textContent = tolerance.toFixed(1);
  const stats = coverageStats(tolerance);
  const body = $('#tolerance-table tbody');
  body.replaceChildren();
  const rows = [
    [`Within ±${tolerance.toFixed(1)} GAPI`, fmtInt(stats.A.within), fmtInt(stats.B.within)],
    ['Outside tolerance', fmtInt(stats.A.outside), fmtInt(stats.B.outside)],
    ['Missing', fmtInt(stats.A.missing), fmtInt(stats.B.missing)],
    ['Within / requested', `${((100 * stats.A.within) / stats.A.requested).toFixed(2)}%`, `${((100 * stats.B.within) / stats.B.requested).toFixed(2)}%`],
  ];
  for (const cells of rows) {
    const tr = document.createElement('tr');
    for (const text of cells) {
      const td = document.createElement('td');
      td.textContent = text;
      tr.appendChild(td);
    }
    body.appendChild(tr);
  }
}

function setupCoverage() {
  const coverage = state.data.coverage;
  const A = coverage.candidates.A;
  const B = coverage.candidates.B;
  $('#coverage-audit').href = coverage.audit_link;
  const initial = $('#coverage-initial tbody');
  for (const cells of [
    ['Requested readings', fmtInt(A.requested), fmtInt(B.requested)],
    ['Returned readings', fmtInt(A.returned), fmtInt(B.returned)],
    ['Coverage', `${A.coverage_pct.toFixed(2)}%`, `${B.coverage_pct.toFixed(2)}%`],
  ]) {
    const tr = document.createElement('tr');
    for (const text of cells) {
      const td = document.createElement('td');
      td.textContent = text;
      tr.appendChild(td);
    }
    initial.appendChild(tr);
  }
  const accuracy = $('#coverage-accuracy tbody');
  for (const [label, va, vb, strong] of [
    ['Within ±12.5 GAPI', fmtInt(A.delivered), fmtInt(B.delivered), true],
    ['Outside tolerance', fmtInt(A.outside), fmtInt(B.outside), false],
    ['Missing', fmtInt(A.missing), fmtInt(B.missing), false],
  ]) {
    const tr = document.createElement('tr');
    for (const text of [label, va, vb]) {
      const td = document.createElement('td');
      td.textContent = text;
      if (strong) td.className = 'strong';
      tr.appendChild(td);
    }
    accuracy.appendChild(tr);
  }
  const bars = $('#coverage-bars');
  for (const [label, entry] of [['Candidate A', A], ['Candidate B', B]]) {
    const row = document.createElement('div');
    row.className = 'bar-row';
    const head = document.createElement('div');
    head.className = 'bar-label';
    const name = document.createElement('span');
    name.textContent = label;
    const numbers = document.createElement('span');
    numbers.className = 'mono';
    numbers.textContent = `${fmtInt(entry.delivered)} usable · ${fmtInt(entry.outside)} outside · ${fmtInt(entry.missing)} missing`;
    head.append(name, numbers);
    const track = document.createElement('div');
    track.className = 'bar-track';
    for (const [cls, count] of [
      ['bar-within', entry.delivered],
      ['bar-outside', entry.outside],
      ['bar-missing', entry.missing],
    ]) {
      const fill = document.createElement('div');
      fill.className = `bar-fill ${cls}`;
      fill.style.width = `${(100 * count) / entry.requested}%`;
      track.appendChild(fill);
    }
    row.append(head, track);
    bars.appendChild(row);
  }
  const evidence = $('#coverage-evidence-body');
  evidence.replaceChildren();
  const p = document.createElement('p');
  p.textContent =
    `Candidate A is the ${A.method}. Candidate B is the ${B.method}. Both were produced by ` +
    'Inkwell demo methods for this simulated supplier decision, not commercial vendor outputs. ' +
    `The tolerance ±12.5 GAPI is 5% of the printed 0–250 scale. Delivered counts divide by all ` +
    `${fmtInt(A.requested)} requested depths; missing readings count against it.`;
  evidence.appendChild(p);
  const link = document.createElement('p');
  const a = document.createElement('a');
  a.href = coverage.audit_link;
  a.textContent = 'Compare the two methods in the Audit Lab →';
  link.appendChild(a);
  evidence.appendChild(link);

  const renderCoverageCompare = async () => {
    const box = $('#coverage-compare');
    if (!box || !window.InkwellCompare) return;
    if (!state.coverageScan) {
      try {
        const res = await fetch(coverage.scan_url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        state.coverageScan = await res.json();
      } catch {
        box.hidden = false;
        box.textContent = 'Before/after comparison scan is unavailable.';
        return;
      }
    }
    const samples = coverage.samples;
    box.hidden = false;
    const span = 50;
    window.InkwellCompare.render(box, {
      depths: samples.depths,
      reference: samples.reference,
      left: {
        label: 'Scan baseline',
        values: samples.A,
        countText: `${fmtInt(A.delivered)} / ${fmtInt(A.requested)} within tolerance`,
      },
      right: {
        label: 'Grid filtered',
        values: samples.B,
        countText: `${fmtInt(B.delivered)} / ${fmtInt(B.requested)} within tolerance`,
      },
      track: coverage.track,
      scan: state.coverageScan,
      focusDepth: 351,
      span,
      tolerance: coverage.tolerance_gapi,
      benchmarkLabel: 'fixed ±12.5 GAPI benchmark',
    });
  };

  const share = setupShare(
    'coverage',
    'coverage',
    coverageCardData,
    mode =>
      mode === 'challenge'
        ? 'Would you buy the more complete file? Two simulated digitizations of the same public well log.'
        : 'I investigated a simulated digitization in the Inkwell Challenge. Would you have accepted the more complete file?'
  );

  $('#coverage-choices').addEventListener('click', ev => {
    const button = ev.target.closest('button[data-choice]');
    if (!button || state.coverageChoice) return;
    state.coverageChoice = button.dataset.choice;
    button.setAttribute('aria-pressed', 'true');
    const messages = {
      A: 'Candidate A returned more numbers, but only 14 were within tolerance. A complete-looking file can be almost entirely wrong.',
      B: 'Candidate B delivered 1,767 readings within tolerance — but it is missing 188 requested depths. Ask for those gaps before accepting.',
      uncertain:
        'Reasonable. Neither file is safe to accept on coverage alone: A looks complete but is mostly outside tolerance; B is far more usable but leaves 188 depths missing.',
    };
    $('#coverage-message').textContent = messages[state.coverageChoice];
    $('#coverage-reveal').hidden = false;
    $('#coverage-evidence').hidden = false;
    $('#coverage .teaching').hidden = false;
    $('#coverage-share').hidden = false;
    renderTolerance();
    renderCoverageCompare();
    share.update();
    saveProgress({
      coverage: {
        choice: state.coverageChoice,
        tolerance: Number($('#tolerance').value),
      },
    });
    renderNext(
      'coverage-next',
      'What if the average error was exactly zero? Would that be enough?',
      '/challenge/gap/',
      'Take challenge 03 →'
    );
  });
  $('#tolerance').addEventListener('input', () => {
    renderTolerance();
    if (state.coverageChoice) share.update();
  });
}

/* ---------- challenge 03: gap ---------- */

function setupGap() {
  const gap = state.data.gap;
  $('#gap-mae').textContent = `${fmt2(gap.mae)} GAPI`;
  $('#gap-r').textContent = fmt2(gap.pearson_r);
  $('#gap-audit').href = gap.audit_link;
  const evidence = $('#gap-evidence-body');
  evidence.replaceChildren();
  for (const text of [
    `Synthetic control: ${gap.method}. Based on API ${gap.api}, ${gap.depth_start_ft}–${gap.depth_stop_ft} ft.`,
    `Mean absolute error ${fmt2(gap.mae)} GAPI and correlation ${fmt2(gap.pearson_r)} are computed only over paired readings that survived.`,
    `${gap.missing_positions} requested positions (${gap.missing_feet} ft) are missing in [${gap.gap_start_ft}, ${gap.gap_stop_ft}) ft.`,
  ]) {
    const p = document.createElement('p');
    p.textContent = text;
    evidence.appendChild(p);
  }
  const link = document.createElement('p');
  const a = document.createElement('a');
  a.href = gap.audit_link;
  a.textContent = 'Open the synthetic gap control in the Audit Lab →';
  link.appendChild(a);
  evidence.appendChild(link);

  const plot = $('#gap-plot');
  const lens = $('#gap-lens');
  const readout = $('#gap-lens-readout');
  const found = $('#gap-found');
  const errorEl = $('#gap-error');
  const overview = $('#gap-overview');
  const flagButton = $('#gap-flag');
  const showMeButton = $('#gap-showme');

  // Narrow overview of the full 500 ft interval with a moving window marker.
  const renderOverview = () => {
    const center = Number(lens.value);
    const span = 50;
    const topZ = clampNum(center - span / 2, gap.depth_start_ft, gap.depth_stop_ft - span);
    overview.replaceChildren();
    const track = document.createElement('div');
    track.className = 'overview-track';
    const marker = document.createElement('div');
    marker.className = 'overview-window';
    marker.style.left = `${(100 * (topZ - gap.depth_start_ft)) / (gap.depth_stop_ft - gap.depth_start_ft)}%`;
    marker.style.width = `${(100 * span) / (gap.depth_stop_ft - gap.depth_start_ft)}%`;
    track.appendChild(marker);
    const labels = document.createElement('div');
    labels.className = 'overview-labels mono';
    labels.innerHTML = `<span>${gap.depth_start_ft} ft</span><span>${gap.depth_stop_ft} ft</span>`;
    overview.append(track, labels);
  };

  const point = (z, v, track, scan) => {
    const anchors = track.depth_anchors;
    let i = anchors.findIndex(([d], k) => k > 0 && d >= z);
    if (i < 0) i = anchors.length - 1;
    const [lo, y0] = anchors[i - 1];
    const [hi, y1] = anchors[i];
    const y = y0 + ((y1 - y0) * (z - lo)) / (hi - lo);
    const drift = (track.x_drift_px * (y - anchors[0][1])) / (anchors.at(-1)[1] - anchors[0][1]);
    const x =
      track.x_left_px + drift +
      ((track.x_right_px - track.x_left_px) * (v - track.scale_min)) /
        (track.scale_max - track.scale_min);
    return [x - scan.x, y - scan.y];
  };
  const depthToY = (z, anchors) => {
    let i = anchors.findIndex(([d], k) => k > 0 && d >= z);
    if (i < 0) i = anchors.length - 1;
    const [lo, y0] = anchors[i - 1];
    const [hi, y1] = anchors[i];
    return y0 + ((y1 - y0) * (z - lo)) / (hi - lo);
  };
  const svgNS = 'http://www.w3.org/2000/svg';
  const svgEl = (name, attrs) => {
    const node = document.createElementNS(svgNS, name);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  };
  const pathFor = (values, track, scan) => {
    let d = '';
    let pen = false;
    for (let i = 0; i < values.length; i++) {
      const v = values[i];
      if (v === null) { pen = false; continue; }
      const [x, y] = point(gap.samples.depths[i], v, track, scan);
      d += (pen ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
      pen = true;
    }
    return d;
  };
  const renderGapPlot = () => {
    renderOverview();
    if (!state.gapScan) return;
    const scan = state.gapScan;
    const { track } = gap;
    const center = Number(lens.value);
    const span = 50;
    const topZ = clampNum(center - span / 2, gap.depth_start_ft, gap.depth_stop_ft - span);
    const botZ = topZ + span;
    const yTop = depthToY(topZ, track.depth_anchors) - scan.y;
    const yBot = depthToY(botZ, track.depth_anchors) - scan.y;
    const svg = svgEl('svg', {
      viewBox: `0 ${yTop.toFixed(1)} ${scan.width} ${(yBot - yTop).toFixed(1)}`,
      preserveAspectRatio: 'xMidYMid meet',
      role: 'presentation',
    });
    svg.appendChild(svgEl('image', {
      href: scan.image, x: 0, y: 0, width: scan.width, height: scan.height,
      preserveAspectRatio: 'none',
    }));
    svg.appendChild(svgEl('path', {
      d: pathFor(gap.samples.reference, track, scan),
      fill: 'none', stroke: '#12756e', 'stroke-width': 2.4, 'stroke-dasharray': '7 4',
    }));
    svg.appendChild(svgEl('path', {
      d: pathFor(gap.samples.candidate, track, scan),
      fill: 'none', stroke: '#c1440e', 'stroke-width': 2.2,
    }));
    if (state.gapFound) {
      const inView = topZ < gap.gap_stop_ft && botZ > gap.gap_start_ft;
      if (inView) {
        const yGapTop = depthToY(Math.max(topZ, gap.gap_start_ft), track.depth_anchors) - scan.y;
        const yGapBot = depthToY(Math.min(botZ, gap.gap_stop_ft), track.depth_anchors) - scan.y;
        svg.appendChild(svgEl('rect', {
          x: 0, y: yGapTop, width: scan.width, height: Math.max(2, yGapBot - yGapTop),
          fill: 'rgba(232,176,75,0.22)', stroke: '#b97f1f', 'stroke-width': 1,
        }));
      }
    }
    const yCenter = depthToY(center, track.depth_anchors) - scan.y;
    svg.appendChild(svgEl('line', {
      x1: 0, y1: yCenter, x2: scan.width, y2: yCenter,
      stroke: 'rgba(30,27,20,0.4)', 'stroke-width': 0.8, 'stroke-dasharray': '2 3',
    }));
    plot.replaceChildren(svg);
    const sampleCount = Math.round((botZ - topZ) / gap.depth_step);
    readout.textContent =
      `Window ${topZ.toFixed(0)}–${botZ.toFixed(0)} ft · ${sampleCount} requested positions in view`;
  };

  const ensureGapScan = async () => {
    if (state.gapScan) return true;
    errorEl.hidden = true;
    try {
      const res = await fetch(gap.scan_url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      state.gapScan = await res.json();
      return true;
    } catch (err) {
      errorEl.hidden = false;
      errorEl.replaceChildren();
      errorEl.append(
        document.createTextNode(
          `Could not load the inspection scan (${err.message || err}). `
        )
      );
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'secondary';
      retry.textContent = 'Retry';
      retry.addEventListener('click', async () => {
        if (await ensureGapScan()) renderGapPlot();
      });
      errorEl.appendChild(retry);
      return false;
    }
  };

  const renderGapNext = () => {
    const progress = loadProgress();
    const gapDone = isComplete('gap', progress);
    renderNext(
      'gap-next',
      allComplete(progress)
        ? "You've investigated three different ways a digitization can mislead a reviewer."
        : gapDone
          ? 'Challenge 03 complete. Try the remaining challenges to unlock your field report.'
          : 'Complete this investigation by flagging the interval you think is missing, or use Show me.',
      '/audit/',
      'Explore the Audit Lab →'
    );
  };

  const revealFound = (guided, flaggedLabel) => {
    const wasFound = state.gapFound;
    state.gapFound = true;
    state.gapGuided = guided;
    found.className = 'found';
    found.hidden = false;
    found.textContent = guided
      ? `Guided reveal: the missing interval is ${gap.gap_start_ft}–${gap.gap_stop_ft} ft — ${gap.missing_positions} requested readings (${gap.missing_feet} ft) are missing.`
      : `You found it: ${gap.gap_start_ft}–${gap.gap_stop_ft} ft — ${gap.missing_positions} requested readings (${gap.missing_feet} ft) are missing.`;
    if (flaggedLabel) {
      const note = document.createElement('span');
      note.className = 'note';
      note.textContent = ` Your flagged window: ${flaggedLabel}.`;
      found.appendChild(note);
    }
    $('#gap-evidence').hidden = false;
    $('#gap .teaching').hidden = false;
    const auditLine = $('#gap-audit-line');
    if (auditLine) auditLine.hidden = false;
    const resultMode = document.querySelector('#gap-share .mode-btn[data-mode="result"]');
    if (resultMode) resultMode.hidden = false;
    saveProgress({
      gap: { choice: state.gapChoice, located: !guided, guided },
    });
    renderGapPlot();
    renderFieldReport();
    renderGapNext();
  };

  lens.addEventListener('input', renderGapPlot);
  flagButton.addEventListener('click', () => {
    if (state.gapFound) return;
    const center = Number(lens.value);
    const span = 50;
    const topZ = clampNum(center - span / 2, gap.depth_start_ft, gap.depth_stop_ft - span);
    const botZ = topZ + span;
    const overlap = Math.max(0, Math.min(botZ, gap.gap_stop_ft) - Math.max(topZ, gap.gap_start_ft));
    if (overlap >= (gap.gap_stop_ft - gap.gap_start_ft) / 2) {
      revealFound(false, `${topZ.toFixed(0)}–${botZ.toFixed(0)} ft`);
    } else {
      found.hidden = false;
      found.className = 'error';
      found.textContent = `No substantial omission in ${topZ.toFixed(0)}–${botZ.toFixed(0)} ft yet — keep inspecting.`;
    }
  });
  showMeButton.addEventListener('click', async () => {
    if (state.gapFound) return;
    lens.value = String((gap.gap_start_ft + gap.gap_stop_ft) / 2);
    if (await ensureGapScan()) {
      revealFound(true, null);
    }
  });

  const share = setupShare(
    'gap',
    'gap',
    () => ({
      mae: gap.mae,
      pearsonR: gap.pearson_r,
      missingFeet: gap.missing_feet,
      missingPositions: gap.missing_positions,
      gapStart: gap.gap_start_ft,
      gapStop: gap.gap_stop_ft,
      depthStart: gap.depth_start_ft,
      depthStop: gap.depth_stop_ft,
    }),
    mode =>
      mode === 'result' && state.gapFound
        ? 'I inspected a synthetic control: zero paired error still hid a 25 ft omission. Clearly labeled synthetic.'
        : 'Zero average error. Perfect correlation. Would you accept this digitization? A synthetic control.'
  );

  $('#gap-choices').addEventListener('click', async ev => {
    const button = ev.target.closest('button[data-choice]');
    if (!button || state.gapChoice) return;
    state.gapChoice = button.dataset.choice;
    button.setAttribute('aria-pressed', 'true');
    const messages = {
      accept: 'The score looks perfect — but it only describes the readings that survived. Inspect the log to see whether any requested interval is missing.',
      investigate: 'Good instinct: zero error on surviving pairs can still hide missing readings. Drag the window and flag the interval you think is missing.',
      reject: 'Rejecting on the numbers alone would be harsh — inspect the log to see whether it is complete before deciding.',
    };
    $('#gap-message').textContent = messages[state.gapChoice];
    $('#gap-reveal').hidden = false;
    $('#gap-share').hidden = false;
    share.update();
    const previousGap = loadProgress().gap || {};
    saveProgress({
      gap: {
        choice: state.gapChoice,
        located: state.gapFound ? !state.gapGuided : Boolean(previousGap.located),
        guided: state.gapGuided || Boolean(previousGap.guided),
      },
    });
    renderGapNext();
    renderGapPlot();
    if (await ensureGapScan()) renderGapPlot();
  });
}

/* ---------- field report ---------- */

function reportData() {
  const progress = loadProgress();
  const traceChoice = progress.trace?.choice || 'uncertain';
  const mirrorChoice = progress.trace?.mirrorChoice;
  const trace = state.data.trace;
  let traceLine;
  if (traceChoice === 'uncertain') {
    traceLine = `I could not tell; Nexus chose ${trace.original.selection} and the reference points to ${trace.original.reference_marker}.`;
  } else if (traceChoice === trace.original.selection) {
    traceLine = `I followed the same trace as Nexus. The reference disagreed (${trace.original.reference_marker}).`;
  } else {
    traceLine = 'I picked the trace the reference favored. Nexus chose the other.';
  }
  if (mirrorChoice) {
    traceLine += ` Mirrored view: I chose ${mirrorChoice === 'uncertain' ? "can't tell" : mirrorChoice}; Nexus chose ${trace.mirror.selection}.`;
  }
  const coverageChoice = progress.coverage?.choice || 'uncertain';
  const coverage = state.data.coverage;
  const a = coverage.candidates.A;
  const b = coverage.candidates.B;
  const coverageLine =
    coverageChoice === 'A'
      ? `I investigated the more complete file. Only ${fmtInt(a.delivered)} of ${fmtInt(a.requested)} readings met tolerance.`
      : coverageChoice === 'B'
        ? `I investigated the more accurate file. ${fmtInt(b.missing)} requested depths were still missing.`
        : 'I did not accept either file on coverage alone.';
  const gapProgress = progress.gap || {};
  let gapLine;
  if (gapProgress.guided) {
    gapLine = 'A guided reveal showed a 25 ft omission hidden behind zero paired error.';
  } else if (gapProgress.located) {
    gapLine = 'I located a 25 ft omission hidden behind zero paired error.';
  } else {
    gapLine = 'A 25 ft omission was hidden behind zero paired error.';
  }
  const selectedCoverage =
    coverageChoice === 'A'
      ? { abstain: false, coveragePct: a.coverage_pct, withinPct: a.within_pct }
      : coverageChoice === 'B'
        ? { abstain: false, coveragePct: b.coverage_pct, withinPct: b.within_pct }
        : {
            abstain: true,
            aCoverage: a.coverage_pct,
            aWithin: a.within_pct,
            bCoverage: b.coverage_pct,
            bWithin: b.within_pct,
          };
  return {
    traceLine,
    coverageLine,
    gapLine,
    traceImage: trace.original.image,
    markers: trace.markers,
    coverage: selectedCoverage,
    gapStart: state.data.gap.gap_start_ft,
    gapStop: state.data.gap.gap_stop_ft,
    depthStart: state.data.gap.depth_start_ft,
    depthStop: state.data.gap.depth_stop_ft,
    missingFeet: state.data.gap.missing_feet,
  };
}

function renderFieldReport() {
  const box = $('#field-report');
  const link = $('#report-link');
  if (!box) return;
  const progress = loadProgress();
  const complete = allComplete(progress);
  box.hidden = !complete;
  if (link) link.hidden = !complete;
  if (!complete) return;
  box.replaceChildren();
  const heading = document.createElement('h2');
  heading.textContent = 'My field report';
  const sub = document.createElement('p');
  sub.className = 'kicker';
  sub.textContent =
    'Three ways a measurement can mislead · exploration record, not a professional qualification · stored only in this browser';
  const list = document.createElement('ul');
  list.className = 'report-list';
  const data = reportData();
  for (const [num, title, text] of [
    ['01', 'Visual ambiguity', data.traceLine],
    ['02', 'Completeness', data.coverageLine],
    ['03', 'Missing data', data.gapLine],
  ]) {
    const li = document.createElement('li');
    const strong = document.createElement('strong');
    strong.textContent = `${num}  ${title}`;
    const p = document.createElement('p');
    p.textContent = text;
    li.append(strong, p);
    list.appendChild(li);
  }
  const note = document.createElement('p');
  note.className = 'note';
  note.textContent =
    'Would you have noticed? This report records what you explored; it is not an engineering competence score.';
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'link-btn';
  reset.id = 'reset-progress';
  reset.textContent = 'Reset my progress';
  reset.addEventListener('click', () => {
    try {
      localStorage.removeItem(PROGRESS_KEY);
    } catch {
      /* ignore */
    }
    window.location.reload();
  });
  box.append(heading, sub, list, note);

  const shareBlock = document.createElement('div');
  shareBlock.className = 'share-block';
  shareBlock.innerHTML = `
    <div class="share-controls">
      <select id="report-format" aria-label="Field report format"></select>
      <button type="button" class="primary" id="report-download">Download field report</button>
      <button type="button" class="secondary" id="report-share-btn">Share field report</button>
      <button type="button" class="secondary" id="report-share-link">Share link</button>
      <button type="button" class="link-btn" id="report-copy">Copy link</button>
      <a class="link-btn" href="/audit/">Explore the Audit Lab</a>
    </div>
    <div class="card-preview" id="report-preview" aria-live="polite"></div>
    <p class="share-status" id="report-status" aria-live="polite"></p>
  `;
  box.appendChild(shareBlock);
  box.appendChild(reset);
  const share = setupShare(
    'report',
    'report',
    () => reportData(),
    () =>
      'I explored three ways a well-log digitization can mislead a reviewer. Try the Inkwell Challenge.',
    `${window.location.origin}/`
  );
  share.update();
}

/* ---------- boot ---------- */

document.addEventListener('DOMContentLoaded', async () => {
  state.mode = document.body.dataset.challenge || 'trace';
  for (const name of ORDER) {
    const section = document.getElementById(name);
    if (section) section.hidden = name !== state.mode;
  }
  document.querySelectorAll('.steps a').forEach(link => {
    const active = link.dataset.step === state.mode;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'step');
  });
  renderSteps();
  try {
    const res = await fetch('/data/challenge.json');
    if (!res.ok) throw new Error('Challenge data is unavailable.');
    state.data = await res.json();
  } catch (err) {
    const main = document.querySelector('main');
    const p = document.createElement('p');
    p.className = 'message';
    p.textContent = String(err.message || err);
    main.prepend(p);
    return;
  }
  if (state.mode === 'trace') setupTrace();
  else if (state.mode === 'coverage') setupCoverage();
  else if (state.mode === 'gap') setupGap();
  renderFieldReport();
  document
    .querySelectorAll('.choice-row button, .hotspot')
    .forEach(button => {
      button.disabled = false;
    });
});
