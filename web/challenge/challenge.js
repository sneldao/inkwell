'use strict';

const $ = sel => document.querySelector(sel);
const fmtInt = value => Number(value).toLocaleString('en-US');
const fmt2 = value => Number(value).toFixed(2);
const clampNum = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

const state = {
  data: null,
  gapScan: null,
  traceChoice: null,
  mirrorChoice: null,
  coverageChoice: null,
  gapChoice: null,
  gapFound: false,
};

function choiceLabel(choice) {
  if (choice === 'A' || choice === 'B') return `Trace ${choice}`;
  return "Can't tell";
}

/* ---------- shared share controls ---------- */

function wireShare(prefix, type, getData, getText) {
  const select = $(`#${prefix}-format`);
  for (const [key, format] of Object.entries(window.InkwellCards.FORMATS)) {
    const option = document.createElement('option');
    option.value = key;
    option.textContent = format.label;
    select.appendChild(option);
  }
  select.value = 'landscape';
  const status = $(`#${prefix}-status`);
  const run = async (action, label) => {
    try {
      status.textContent = 'Rendering card…';
      const data = getData();
      if (action === 'download') {
        await window.InkwellCards.download(type, select.value, data);
        status.textContent = 'Evidence card downloaded.';
      } else if (action === 'share') {
        const shared = await window.InkwellCards.share(type, select.value, data, getText());
        if (shared) {
          status.textContent = 'Shared.';
        } else {
          await window.InkwellCards.download(type, select.value, data);
          status.textContent = 'Native sharing is unavailable here — the card was downloaded instead.';
        }
      } else if (action === 'copy') {
        const url = `${window.location.origin}/challenge/${type}/`;
        await navigator.clipboard.writeText(url);
        status.textContent = `Link copied: ${url}`;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') {
        status.textContent = '';
        return;
      }
      status.textContent = `${label} failed: ${err.message || err}`;
    }
  };
  $(`#${prefix}-download`).addEventListener('click', () => run('download', 'Download'));
  $(`#${prefix}-share-btn`).addEventListener('click', () => run('share', 'Share'));
  $(`#${prefix}-copy`).addEventListener('click', () => run('copy', 'Copy'));
}

/* ---------- challenge 01: trace ---------- */

function traceMessage(choice) {
  const trace = state.data.trace;
  const nexus = trace.original.selection;
  if (choice === 'uncertain') {
    return 'Uncertainty is a reasonable answer here: the reference sits just beyond the printed scale, and the crop is genuinely ambiguous.';
  }
  if (choice === nexus) {
    return 'You and the AI followed the same trace. The published reference disagrees.';
  }
  return 'You picked the trace the published reference favors. The model chose the other trace.';
}

function setupTrace() {
  const trace = state.data.trace;
  $('#trace-depth').textContent = trace.depth_ft.toFixed(1);
  $('#trace-image').src = trace.original.image;
  $('#mirror-image').src = trace.mirror.image;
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
    `The reference reading (${trace.reference_gapi.toFixed(2)} GAPI) sits just beyond the printed ${trace.scale_max} GAPI scale. The candidate follows the visible wiggle; the reference favors the other trace. Neither the model nor the crop resolves which trace is gamma ray on its own.`;
  evidence.appendChild(why);
  const obs = (label, text) => {
    const p = document.createElement('p');
    p.className = 'reason';
    p.textContent = `${label}: “${text}”`;
    evidence.appendChild(p);
  };
  obs('Model reasoning (original)', trace.original.observation);
  obs('Model reasoning (synthetic mirror)', trace.mirror.observation);
  const receipt = trace.original.receipt;
  const table = document.createElement('table');
  const rows = [
    ['Served model', receipt.served_model || 'not reported'],
    ['Tokens', receipt.total_tokens ?? 'not reported'],
    ['Reported cost', receipt.reported_cost_usd == null ? 'not reported' : `$${Number(receipt.reported_cost_usd).toFixed(6)}`],
    ['Finish reason', receipt.finish_reason || 'not reported'],
  ];
  for (const [label, value] of rows) {
    const tr = document.createElement('tr');
    const td1 = document.createElement('td');
    td1.textContent = label;
    const td2 = document.createElement('td');
    td2.textContent = String(value);
    tr.append(td1, td2);
    table.appendChild(tr);
  }
  evidence.appendChild(table);
  const link = document.createElement('p');
  const a = document.createElement('a');
  a.href = trace.audit_link;
  a.textContent = 'Inspect the exact depth in the Audit Lab →';
  link.appendChild(a);
  evidence.appendChild(link);

  $('#trace-choices').addEventListener('click', ev => {
    const button = ev.target.closest('button[data-choice]');
    if (!button || state.traceChoice) return;
    state.traceChoice = button.dataset.choice;
    button.setAttribute('aria-pressed', 'true');
    const reveal = $('#trace-reveal');
    reveal.replaceChildren();
    const row = document.createElement('div');
    row.className = 'verdict-row';
    for (const [label, value] of [
      ['You chose', choiceLabel(state.traceChoice)],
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
    msg.textContent = traceMessage(state.traceChoice);
    reveal.append(row, msg);
    reveal.hidden = false;
    $('#trace-mirror').hidden = false;
    $('#trace-evidence').hidden = false;
    $('#trace-share').hidden = false;
    $('#trace-mirror').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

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
      ['You chose', choiceLabel(state.mirrorChoice)],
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
  });

  wireShare(
    'trace',
    'trace',
    () => {
      const choice = state.traceChoice || 'uncertain';
      const message =
        choice === 'uncertain'
          ? 'I could not tell. The model was certain.'
          : choice === trace.original.selection
            ? 'We agreed. The reference disagreed.'
            : 'I picked the reference. The model disagreed.';
      return {
        depth: trace.depth_ft.toFixed(1),
        choice: choice === 'uncertain' ? '?' : choice,
        nexus: trace.original.selection,
        reference: trace.original.reference_marker,
        message,
        image: trace.original.image,
      };
    },
    () => 'Can you spot the wrong trace? A real public well-log scan, no signup.'
  );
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
      if (value === null) {
        missing += 1;
      } else if (Math.abs(value - ref) <= tolerance) {
        within += 1;
      } else {
        outside += 1;
      }
    }
    out[key] = { within, outside, missing, requested };
  }
  return out;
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
    cells.forEach((text, i) => {
      const td = document.createElement('td');
      td.textContent = text;
      if (i === 0) td.className = '';
      tr.appendChild(td);
    });
    body.appendChild(tr);
  }
}

function setupCoverage() {
  const coverage = state.data.coverage;
  const A = coverage.candidates.A;
  const B = coverage.candidates.B;
  const initial = $('#coverage-initial tbody');
  const initialRows = [
    ['Requested readings', fmtInt(A.requested), fmtInt(B.requested)],
    ['Returned readings', fmtInt(A.returned), fmtInt(B.returned)],
    ['Coverage', `${A.coverage_pct.toFixed(2)}%`, `${B.coverage_pct.toFixed(2)}%`],
  ];
  for (const cells of initialRows) {
    const tr = document.createElement('tr');
    cells.forEach((text, i) => {
      const td = document.createElement('td');
      td.textContent = text;
      if (i === 0) td.className = '';
      tr.appendChild(td);
    });
    initial.appendChild(tr);
  }

  const accuracy = $('#coverage-accuracy tbody');
  const accuracyRows = [
    ['Within ±12.5 GAPI', fmtInt(A.delivered), fmtInt(B.delivered), true],
    ['Outside tolerance', fmtInt(A.outside), fmtInt(B.outside), false],
    ['Missing', fmtInt(A.missing), fmtInt(B.missing), false],
  ];
  for (const [label, va, vb, strong] of accuracyRows) {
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

  const evidence = $('#coverage-evidence');
  evidence.replaceChildren();
  const p = document.createElement('p');
  p.textContent =
    `Candidate A is the ${A.method}. Candidate B is the ${B.method}. ` +
    `The tolerance ±12.5 GAPI is 5% of the printed 0–250 scale. ` +
    `Delivered counts divide by all ${fmtInt(A.requested)} requested depths; missing readings count against it.`;
  evidence.appendChild(p);
  const link = document.createElement('p');
  const a = document.createElement('a');
  a.href = coverage.audit_link;
  a.textContent = 'Inspect the scan at 351 ft in the Audit Lab →';
  link.appendChild(a);
  evidence.appendChild(link);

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
    $('#coverage-share').hidden = false;
    renderTolerance();
    $('#coverage-reveal').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('#tolerance').addEventListener('input', renderTolerance);

  wireShare(
    'coverage',
    'coverage',
    () => ({}),
    () => 'Would you buy the more complete file? Coverage was 98.40%; only 0.70% was within tolerance.'
  );
}

/* ---------- challenge 03: gap ---------- */

function setupGap() {
  const gap = state.data.gap;
  $('#gap-mae').textContent = `${fmt2(gap.mae)} GAPI`;
  $('#gap-r').textContent = fmt2(gap.pearson_r);
  const evidence = $('#gap-evidence');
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
    const inView =
      topZ < gap.gap_stop_ft && botZ > gap.gap_start_ft;
    if (inView) {
      const yGapTop = depthToY(Math.max(topZ, gap.gap_start_ft), track.depth_anchors) - scan.y;
      const yGapBot = depthToY(Math.min(botZ, gap.gap_stop_ft), track.depth_anchors) - scan.y;
      svg.appendChild(svgEl('rect', {
        x: 0, y: yGapTop, width: scan.width, height: Math.max(2, yGapBot - yGapTop),
        fill: 'rgba(232,176,75,0.22)', stroke: '#b97f1f', 'stroke-width': 1,
      }));
    }
    const yCenter = depthToY(center, track.depth_anchors) - scan.y;
    svg.appendChild(svgEl('line', {
      x1: 0, y1: yCenter, x2: scan.width, y2: yCenter,
      stroke: 'rgba(30,27,20,0.4)', 'stroke-width': 0.8, 'stroke-dasharray': '2 3',
    }));
    plot.replaceChildren(svg);
    const sampleCount = Math.round((botZ - topZ) / gap.depth_step);
    readout.textContent =
      `Window ${topZ.toFixed(0)}–${botZ.toFixed(0)} ft · ${sampleCount} requested positions in view · ` +
      `candidate readings present: ${inView ? 'missing interval visible' : 'present'}`;
    if (inView && !state.gapFound) {
      state.gapFound = true;
      found.hidden = false;
      found.textContent =
        `You found it: ${gap.gap_start_ft}–${gap.gap_stop_ft} ft — ${gap.missing_positions} requested readings are missing. ` +
        'Zero error on surviving pairs hid a 25 ft gap.';
    }
  };
  lens.addEventListener('input', renderGapPlot);

  $('#gap-choices').addEventListener('click', async ev => {
    const button = ev.target.closest('button[data-choice]');
    if (!button || state.gapChoice) return;
    state.gapChoice = button.dataset.choice;
    button.setAttribute('aria-pressed', 'true');
    const messages = {
      accept: 'The score looks perfect — but it only describes the readings that survived. 100 requested depths (25 ft) are missing.',
      investigate: 'Good instinct: zero error on surviving pairs still hides a 25 ft gap. Drag the window to find it.',
      reject: 'Rejecting on the numbers alone would be harsh — but the file is incomplete: 100 readings (25 ft) are missing.',
    };
    $('#gap-message').textContent = messages[state.gapChoice];
    $('#gap-reveal').hidden = false;
    $('#gap-share').hidden = false;
    if (!state.gapScan) {
      const res = await fetch(gap.scan_url);
      state.gapScan = await res.json();
    }
    renderGapPlot();
    $('#gap-reveal').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  wireShare(
    'gap',
    'gap',
    () => ({}),
    () => 'The perfect score that isn\'t: 0.00 GAPI average error and 25 feet missing. A clearly labeled synthetic control.'
  );
}

/* ---------- boot ---------- */

document.addEventListener('DOMContentLoaded', async () => {
  const mode = document.body.dataset.challenge || 'trace';
  const titles = {
    trace: 'Inkwell — Can you spot the wrong trace?',
    coverage: 'Inkwell — Would you buy the more complete file?',
    gap: 'Inkwell — The perfect score that isn\'t',
  };
  document.title = titles[mode] || titles.trace;
  for (const name of ['trace', 'coverage', 'gap']) {
    const section = document.getElementById(name);
    if (section) section.hidden = name !== mode;
  }
  document.querySelectorAll('.steps a').forEach(link => {
    const active = link.dataset.step === mode;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'step');
  });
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
  if (mode === 'trace') setupTrace();
  else if (mode === 'coverage') setupCoverage();
  else if (mode === 'gap') setupGap();
  document.querySelectorAll('.choice-row button').forEach(button => {
    button.disabled = false;
  });
});
