'use strict';

const $ = sel => document.querySelector(sel);
const COLORS = { a: '#c1440e', b: '#1d4ed8', ref: '#12756e' };
const CSV_COLUMNS = [
  'submission_id', 'attempt_id', 'reviewer_id', 'role', 'order', 'well', 'condition', 'elapsed_seconds',
  'completed', 'choice', 'missing_count', 'missing_count_derived', 'depth_ft',
  'reference_gapi', 'candidate_gapi', 'assistance', 'reason', 'record_type',
  'prior_exposure', 'evidence_sufficiency', 'evidence_missing', 'coverage_judgment',
];

const state = {
  data: null,
  answer: null,
  well: null,
  mapping: { A: 'candidate_1', B: 'candidate_2' },
  reviewerId: null,
  startedAt: null,
  timerId: null,
  cursor: 0,
  flag: null,
  record: null,
  csv: '',
  submitting: false,
  sending: false,
  attemptId: null,
  sendIds: new Map(),
  publicExample: null,
  show: { scan: true, a: true, b: true, ref: true },
};

const fmt = x => (x === null || x === undefined ? '—' : Number(x).toFixed(2));
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

function nearestIndex(z) {
  const w = state.well;
  const d = w.samples.depths;
  let i = clamp(Math.round((z - w.depth_start_ft) / w.depth_step), 0, d.length - 1);
  if (i > 0 && Math.abs(d[i - 1] - z) < Math.abs(d[i] - z)) i -= 1;
  if (i < d.length - 1 && Math.abs(d[i + 1] - z) < Math.abs(d[i] - z)) i += 1;
  return i;
}

function depthToY(z, anchors) {
  let i = anchors.findIndex(([d], k) => k > 0 && d >= z);
  if (i < 0) i = anchors.length - 1;
  const [lo, y0] = anchors[i - 1];
  const [hi, y1] = anchors[i];
  return y0 + ((y1 - y0) * (z - lo)) / (hi - lo);
}

function yToDepth(y, anchors) {
  let i = anchors.findIndex(([, yy], k) => k > 0 && yy >= y);
  if (i < 0) i = anchors.length - 1;
  const [d0, y0] = anchors[i - 1];
  const [d1, y1] = anchors[i];
  return d0 + ((d1 - d0) * (y - y0)) / (y1 - y0);
}

function point(z, v, track, scan) {
  const a = track.depth_anchors;
  const i = a.findIndex(([d], k) => k > 0 && d >= z);
  const [lo, y0] = a[i - 1];
  const [hi, y1] = a[i];
  const y = y0 + ((y1 - y0) * (z - lo)) / (hi - lo);
  const drift = (track.x_drift_px * (y - a[0][1])) / (a.at(-1)[1] - a[0][1]);
  const x =
    track.x_left_px + drift +
    ((track.x_right_px - track.x_left_px) * (v - track.scale_min)) /
      (track.scale_max - track.scale_min);
  return [x - scan.x, y - scan.y];
}

function visibleRange() {
  const w = state.well;
  const anchors = w.track.depth_anchors;
  const span = Math.max(
    50,
    Math.min(
      100,
      Math.round(
        (420 * (w.depth_stop_ft - w.depth_start_ft)) /
          (anchors.at(-1)[1] - anchors[0][1])
      )
    )
  );
  const z = w.samples.depths[state.cursor];
  const start = clamp(z - span / 2, w.depth_start_ft, w.depth_stop_ft - span);
  return [start, start + span];
}

function status(value, ref, tolerance) {
  if (value === null) return { label: 'missing', within: false, delta: null };
  const delta = Math.abs(value - ref);
  return {
    label: delta <= tolerance ? 'within tolerance' : 'outside tolerance',
    within: delta <= tolerance,
    delta,
  };
}

function curvePath(values) {
  const w = state.well;
  const { track, scan } = w;
  let d = '';
  let pen = false;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v === null) { pen = false; continue; }
    const [x, y] = point(w.samples.depths[i], v, track, scan);
    d += (pen ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
    pen = true;
  }
  return d;
}

const svgNS = 'http://www.w3.org/2000/svg';
const svgEl = (name, attrs) => {
  const n = document.createElementNS(svgNS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};

function renderPlot() {
  const w = state.well;
  const { track, scan } = w;
  const [topZ, botZ] = visibleRange();
  const yTop = depthToY(topZ, track.depth_anchors) - scan.y;
  const yBot = depthToY(botZ, track.depth_anchors) - scan.y;
  const svg = svgEl('svg', {
    viewBox: `0 ${yTop.toFixed(1)} ${scan.width} ${(yBot - yTop).toFixed(1)}`,
    preserveAspectRatio: 'xMidYMid meet',
    role: 'presentation',
  });
  const corners = [
    point(w.depth_start_ft, track.scale_min, track, scan),
    point(w.depth_start_ft, track.scale_max, track, scan),
    point(w.depth_stop_ft, track.scale_max, track, scan),
    point(w.depth_stop_ft, track.scale_min, track, scan),
  ];
  const pad = 4;
  const clip = svgEl('clipPath', { id: 'track-clip' });
  clip.appendChild(svgEl('polygon', {
    points: [
      [corners[0][0] - pad, corners[0][1] - pad],
      [corners[1][0] + pad, corners[1][1] - pad],
      [corners[2][0] + pad, corners[2][1] + pad],
      [corners[3][0] - pad, corners[3][1] + pad],
    ].map(p => p.join(',')).join(' '),
  }));
  svg.appendChild(svgEl('defs', {})).appendChild(clip);
  if (state.show.scan) {
    svg.appendChild(svgEl('image', {
      href: scan.image, x: 0, y: 0, width: scan.width, height: scan.height,
      preserveAspectRatio: 'none',
    }));
  }
  const choice = selectedChoice();
  const selectedKey = choice === 'A' ? state.mapping.A : choice === 'B' ? state.mapping.B : null;
  const group = svgEl('g', { 'clip-path': 'url(#track-clip)' });
  const layers = [];
  if (state.show.ref) layers.push([w.samples.reference, COLORS.ref, '7 4', 2, 0.9]);
  for (const [label, key, color] of [
    ['A', state.mapping.A, COLORS.a],
    ['B', state.mapping.B, COLORS.b],
  ]) {
    if (!state.show[label.toLowerCase()]) continue;
    const active = selectedKey === key;
    layers.push([
      w.samples[key],
      color,
      null,
      selectedKey ? (active ? 2.9 : 1.5) : 2.2,
      selectedKey ? (active ? 1 : 0.3) : 0.95,
    ]);
  }
  for (const [values, stroke, dash, width, opacity] of layers) {
    const attrs = {
      d: curvePath(values), fill: 'none', stroke, 'stroke-width': width,
      opacity,
    };
    if (dash) attrs['stroke-dasharray'] = dash;
    group.appendChild(svgEl('path', attrs));
  }
  svg.appendChild(group);

  if (state.flag) {
    const fy = depthToY(state.flag.depth_ft, track.depth_anchors) - scan.y;
    if (fy >= yTop && fy <= yBot) {
      svg.appendChild(svgEl('line', {
        x1: 0, y1: fy, x2: scan.width, y2: fy,
        stroke: '#b97f1f', 'stroke-width': 2, 'stroke-dasharray': '5 3',
      }));
      const label = svgEl('text', {
        x: 6, y: fy - 5, fill: '#b97f1f',
        'font-size': 11, 'font-family': 'Menlo, Consolas, monospace', 'font-weight': '700',
      });
      label.textContent = 'FLAGGED';
      svg.appendChild(label);
    }
  }
  const z = w.samples.depths[state.cursor];
  const y = depthToY(z, track.depth_anchors) - scan.y;
  svg.appendChild(svgEl('line', {
    x1: 0, y1: y, x2: scan.width, y2: y,
    stroke: 'rgba(30,27,20,0.45)', 'stroke-width': 0.8, 'stroke-dasharray': '2 3',
  }));
  const marks = [];
  const ref = w.samples.reference[state.cursor];
  if (state.show.ref) marks.push([ref, COLORS.ref, 3.2, 0.9]);
  for (const [label, key, color] of [
    ['A', state.mapping.A, COLORS.a],
    ['B', state.mapping.B, COLORS.b],
  ]) {
    if (!state.show[label.toLowerCase()]) continue;
    const active = selectedKey === key;
    marks.push([
      w.samples[key][state.cursor],
      color,
      selectedKey ? (active ? 4.4 : 2.3) : 3.2,
      selectedKey ? (active ? 1 : 0.35) : 1,
    ]);
  }
  for (const [val, color, radius, opacity] of marks) {
    if (val === null) continue;
    const [x] = point(z, val, track, scan);
    svg.appendChild(svgEl('circle', {
      cx: x, cy: y, r: radius, fill: 'none', stroke: color,
      'stroke-width': 1.8, opacity,
    }));
  }
  $('#plot').replaceChildren(svg);
  renderReadout();
}

function renderReadout() {
  const w = state.well;
  const i = state.cursor;
  const z = w.samples.depths[i];
  const ref = w.samples.reference[i];
  const a = w.samples[state.mapping.A][i];
  const b = w.samples[state.mapping.B][i];
  const tol = state.data.tolerance_gapi;
  const sa = status(a, ref, tol);
  const sb = status(b, ref, tol);
  const choice = selectedChoice();
  const box = $('#readout');
  box.replaceChildren();
  const depth = document.createElement('span');
  depth.className = 'readout-depth';
  depth.textContent = `${z.toFixed(2)} ft`;
  const refSpan = document.createElement('span');
  refSpan.className = 'readout-ref';
  refSpan.textContent = `ref ${fmt(ref)} GAPI`;
  const chip = (label, value, s, selected) => {
    const span = document.createElement('span');
    span.className =
      `readout-chip ${s.label.replaceAll(' ', '-')}${selected ? ' selected' : ''}`;
    span.textContent =
      value === null
        ? `${label} · missing`
        : `${label} · ${Number(value).toFixed(2)} GAPI · ${s.label} (Δ ${s.delta.toFixed(2)})`;
    return span;
  };
  box.append(depth, refSpan, chip('A', a, sa, choice === 'A'), chip('B', b, sb, choice === 'B'));
  $('#depth-slider').value = String(i);
}

function setCursor(index) {
  state.cursor = clamp(index, 0, state.well.samples.depths.length - 1);
  renderPlot();
}

function cursorFromEvent(ev) {
  const svg = $('#plot svg');
  if (!svg) return;
  const ctm = svg.getScreenCTM();
  if (!ctm) return;
  const pt = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(ctm.inverse());
  const z = yToDepth(pt.y + state.well.scan.y, state.well.track.depth_anchors);
  setCursor(nearestIndex(clamp(z, state.well.depth_start_ft, state.well.depth_stop_ft)));
}

function startTimer() {
  clearInterval(state.timerId);
  const tick = () => {
    const seconds = Math.floor((Date.now() - state.startedAt) / 1000);
    const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
    const ss = String(seconds % 60).padStart(2, '0');
    $('#timer').textContent = `${mm}:${ss}`;
  };
  tick();
  state.timerId = setInterval(tick, 1000);
}

function pickAssignment() {
  const wells = state.data.wells;
  const well = wells[Math.floor(Math.random() * wells.length)];
  const swap = Math.random() < 0.5;
  return {
    well,
    mapping: swap
      ? { A: 'candidate_2', B: 'candidate_1' }
      : { A: 'candidate_1', B: 'candidate_2' },
  };
}

function selectedChoice() {
  return $('#response-form').querySelector('input[name="choice"]:checked')?.value || null;
}

function flagMatchesChoice() {
  const choice = selectedChoice();
  if (choice === 'uncertain') return true;
  if (choice !== 'A' && choice !== 'B') return false;
  return Boolean(state.flag && state.flag.key === state.mapping[choice]);
}

function updateWorkspaceSteps() {
  const choice = selectedChoice();
  const chooseDone = Boolean(choice);
  const flagDone = choice === 'uncertain' || (chooseDone && flagMatchesChoice());
  const prior = $('#prior-exposure').value;
  const suff = $('#evidence-sufficiency').value;
  const finishDone = chooseDone && flagDone && Boolean(prior) && Boolean(suff);
  const done = { choose: chooseDone, flag: flagDone, finish: finishDone };
  document.querySelectorAll('.workspace-steps li').forEach(item => {
    const isDone = Boolean(done[item.dataset.step]);
    item.classList.toggle('done', isDone);
    item.classList.toggle('active', !isDone && (
      (item.dataset.step === 'choose' && !chooseDone) ||
      (item.dataset.step === 'flag' && chooseDone && !flagDone) ||
      (item.dataset.step === 'finish' && chooseDone && flagDone)
    ));
  });
}

function updateFormState() {
  const choice = selectedChoice();
  const prior = $('#prior-exposure').value;
  const suff = $('#evidence-sufficiency').value;
  const missing = [];
  if (!choice) missing.push('choose a file');
  if (choice && choice !== 'uncertain' && !flagMatchesChoice()) {
    missing.push('flag a reading in the chosen file');
  }
  if (!prior) missing.push('answer prior exposure');
  if (!suff) missing.push('answer evidence sufficiency');
  const ready = missing.length === 0;
  for (const id of ['#finish-review', '#mobile-finish']) {
    const button = $(id);
    if (button) button.disabled = !ready;
  }
  const hint = $('#finish-hint');
  if (hint) {
    hint.textContent = ready ? 'Ready to finish.' : `To finish: ${missing.join('; ')}.`;
  }
  const canFlag = choice === 'A' || choice === 'B';
  const flagButton = $('#flag-reading');
  if (flagButton) flagButton.disabled = !canFlag;
  const mobileFlag = $('#mobile-flag');
  if (mobileFlag) {
    mobileFlag.disabled = !canFlag;
    mobileFlag.textContent = state.flag && canFlag ? 'Update flag' : 'Flag reading';
  }
  const flagHint = $('#flag-hint');
  if (flagHint) {
    if (!choice) {
      flagHint.textContent = 'Choose File A or File B first, then flag a reading in that file.';
    } else if (choice === 'uncertain') {
      flagHint.textContent = 'Uncertain selected — you can finish without flagging a reading.';
    } else if (state.flag && state.flag.key === state.mapping[choice]) {
      flagHint.textContent = `Flagged in File ${choice}. Move to another depth and flag again to update, or clear the flag.`;
    } else {
      flagHint.textContent = `Move to a depth on the scan, then flag this reading in File ${choice}.`;
    }
  }
  updateWorkspaceSteps();
}

function resetFlag() {
  state.flag = null;
  const summary = $('#flag-summary');
  if (summary) {
    summary.textContent = 'No reading flagged yet.';
    summary.classList.remove('flagged');
  }
  const card = $('#flag-card');
  if (card) card.hidden = true;
  const flagError = $('#flag-error');
  if (flagError) flagError.hidden = true;
  if (state.well) updateFormState();
}

function beginReview() {
  if (!state.data) return;
  const { well, mapping } = pickAssignment();
  state.well = well;
  state.mapping = mapping;
  state.answer = null;
  state.record = null;
  state.csv = '';
  state.sendIds = new Map();
  state.sending = false;
  state.startedAt = Date.now();
  if (!state.reviewerId) {
    state.reviewerId = sessionStorage.getItem('inkwell-reviewer-id');
    if (!state.reviewerId) {
      const suffix = crypto.randomUUID
        ? crypto.randomUUID().slice(0, 8)
        : Math.random().toString(16).slice(2, 10);
      state.reviewerId = `web-${suffix}`;
      sessionStorage.setItem('inkwell-reviewer-id', state.reviewerId);
    }
  }
  state.attemptId = `${state.reviewerId}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const nav = $('#review-nav');
  if (nav) nav.hidden = true;
  $('#well-title').textContent = `Reviewing a public well log · ${well.label}`;
  $('#dl-a').href = well.files[mapping.A].url;
  $('#dl-b').href = well.files[mapping.B].url;
  $('#dl-ref').href = well.files.reference.url;
  $('#dl-scan').href = well.files.scan.url;
  $('#file-note').textContent =
    'Candidate files are neutral copies of the two public digitizations; labels A and B are assigned randomly for this session. ' +
    `Requested depths: ${well.samples.depths.length.toLocaleString('en-US')} (${well.depth_start_ft}–${well.depth_stop_ft} ft at ${well.depth_step} ft spacing).`;
  $('#response-form').reset();
  $('#result-feedback').value = '';
  $('#coverage-judgment').value = '';
  state.publicExample = null;
  $('#depth-min').textContent = `${well.depth_start_ft} ft`;
  $('#depth-max').textContent = `${well.depth_stop_ft} ft`;
  $('#form-error').hidden = true;
  $('#analysis').hidden = true;
  $('#analysis').replaceChildren();
  $('#analysis-card').hidden = false;
  $('#intro').hidden = true;
  $('#result').hidden = true;
  $('#workspace').hidden = false;
  resetFlag();
  state.cursor = Math.floor(well.samples.depths.length / 2);
  $('#depth-slider').max = String(well.samples.depths.length - 1);
  updateFormState();
  startTimer();
  renderPlot();
  window.scrollTo(0, 0);
}

async function loadAnswer() {
  if (state.answer) return state.answer;
  const res = await fetch('/review/answer.json');
  if (!res.ok) throw new Error('Comparison data is unavailable.');
  state.answer = await res.json();
  return state.answer;
}

async function renderAnalysis() {
  let answer;
  try {
    answer = await loadAnswer();
  } catch (err) {
    $('#analysis').hidden = false;
    $('#analysis').textContent = String(err.message || err);
    return;
  }
  const well = state.well;
  const a = answer.wells[well.key][state.mapping.A];
  const b = answer.wells[well.key][state.mapping.B];
  const box = $('#analysis');
  box.replaceChildren();
  const table = document.createElement('table');
  table.className = 'summary-table';
  const rows = [
    ['Requested depths', a.samples, b.samples],
    ['Within ±12.5 GAPI', a.delivered, b.delivered],
    ['Missing readings', a.missing, b.missing],
    ['Outside tolerance', a.outside, b.outside],
  ];
  const head = document.createElement('tr');
  for (const text of ['Requested depths', 'File A', 'File B']) {
    const th = document.createElement('th');
    th.textContent = text;
    head.appendChild(th);
  }
  table.appendChild(head);
  for (const [label, va, vb] of rows) {
    const tr = document.createElement('tr');
    for (const text of [label, va.toLocaleString('en-US'), vb.toLocaleString('en-US')]) {
      const td = document.createElement('td');
      td.textContent = text;
      tr.appendChild(td);
    }
    table.appendChild(tr);
  }
  box.appendChild(table);
  for (const [label, entry] of [['File A', a], ['File B', b]]) {
    const bands = entry.bands.filter(band => band.missing > 0);
    const h = document.createElement('p');
    h.className = 'muted';
    h.textContent = `${label} missing by 50 ft band:`;
    box.appendChild(h);
    const list = document.createElement('ul');
    list.className = 'bands';
    if (!bands.length) {
      const li = document.createElement('li');
      li.textContent = 'No missing readings.';
      list.appendChild(li);
    }
    for (const band of bands) {
      const li = document.createElement('li');
      li.textContent = `${band.start}–${band.stop} ft: ${band.missing} missing`;
      list.appendChild(li);
    }
    box.appendChild(list);
  }
  box.hidden = false;
}

function csvCell(value) {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function buildCsv(record) {
  const lines = [CSV_COLUMNS.join(',')];
  lines.push(CSV_COLUMNS.map(col => csvCell(record[col])).join(','));
  return lines.join('\r\n') + '\r\n';
}

function flagReading() {
  const flagError = $('#flag-error');
  const choice = selectedChoice();
  if (!choice || choice === 'uncertain') {
    flagError.textContent =
      'Select File A or File B to flag a reading, or leave Uncertain to abstain.';
    flagError.hidden = false;
    return;
  }
  flagError.hidden = true;
  const well = state.well;
  const key = state.mapping[choice];
  const i = state.cursor;
  const depth = well.samples.depths[i];
  const ref = well.samples.reference[i];
  const cand = well.samples[key][i];
  const s = status(cand, ref, state.data.tolerance_gapi);
  state.flag = {
    key,
    depth_ft: depth,
    reference_gapi: ref,
    candidate_gapi: cand,
    status: s.label,
  };
  const summary = $('#flag-summary');
  if (cand === null) {
    summary.textContent =
      `${depth.toFixed(2)} ft · reference ${fmt(ref)} GAPI · candidate missing · missing reading`;
  } else {
    const delta = s.delta === null ? '' : ` · Δ ${s.delta.toFixed(2)} GAPI`;
    summary.textContent =
      `${depth.toFixed(2)} ft · reference ${fmt(ref)} GAPI · candidate ${fmt(cand)} GAPI${delta} · ${s.label}`;
  }
  summary.classList.add('flagged');
  $('#flag-card').hidden = false;
  updateFormState();
  renderPlot();
}

function clearFlag() {
  resetFlag();
  renderPlot();
}


function buildPublicExample() {
  const well = state.well;
  const key = state.answer.wells[well.key];
  const entries = ['candidate_1', 'candidate_2'].map(candidateKey => {
    const entry = key[candidateKey];
    return {
      method: entry.method,
      delivered: entry.delivered,
      missing: entry.missing,
      outside: entry.outside,
      returned: entry.delivered + entry.outside,
    };
  });
  const focusKey = well.key === '4700100668' ? 'candidate_1' : 'candidate_2';
  const values = well.samples[focusKey];
  const reference = well.samples.reference;
  const depths = well.samples.depths;
  let bestIndex = -1;
  let bestError = -1;
  for (let i = 0; i < depths.length; i++) {
    if (values[i] === null || reference[i] === null) continue;
    const error = Math.abs(values[i] - reference[i]);
    if (error > bestError) {
      bestError = error;
      bestIndex = i;
    }
  }
  const tolerance = state.data.tolerance_gapi;
  const shortWell = well.key === '4700100668' ? '668' : '1200';
  const methodParam = focusKey === 'candidate_1' ? 'baseline' : 'filtered';
  const depth = depths[bestIndex];
  const example = {
    api: well.key,
    wellLabel: well.label,
    tolerance,
    requested: entries[0].delivered + entries[0].outside + entries[0].missing,
    entries,
    disputed: {
      depth,
      reference: reference[bestIndex],
      candidate: values[bestIndex],
      method: key[focusKey].method,
      delta: bestError,
      status: bestError <= tolerance ? 'within tolerance' : 'outside tolerance',
    },
    auditUrl:
      `https://inkwell.persidian.com/audit/?well=${shortWell}` +
      `&depth=${depth}&method=${methodParam}`,
  };
  return example;
}

function supplierRequestText(example) {
  const grid = example.entries.find(entry => entry.method.startsWith('Grid filtered')) || example.entries[1];
  const baseline = example.entries.find(entry => entry.method.startsWith('Scan baseline')) || example.entries[0];
  const d = example.disputed;
  return [
    'Supplier return request (public example)',
    `Well API ${example.api} · ${example.wellLabel.replace(/^API \d+ · /, '')}`,
    `Please supply the ${grid.missing} missing requested readings and investigate ` +
      `${Number(d.depth).toFixed(2)} ft: reference ${Number(d.reference).toFixed(2)} GAPI, ` +
      `${d.method} candidate ${Number(d.candidate).toFixed(2)} GAPI ` +
      `(${d.status}; Δ ${Number(d.delta).toFixed(2)} GAPI).`,
    `The Grid filtered candidate delivered ${grid.delivered.toLocaleString('en-US')} readings within tolerance but still left ${grid.missing} depths missing; ` +
      `the Scan baseline delivered ${baseline.delivered.toLocaleString('en-US')} within tolerance.`,
    'Demo methods built by Inkwell; public WVGES example, not a commercial vendor ranking.',
    `Inspect: ${example.auditUrl}`,
  ].join('\n');
}

function takeawayText(record, entries, requested, choiceCorrect, betterLabel, frozenFlag) {
  const chosen = record.choice === 'A' || record.choice === 'B' ? entries[record.choice] : null;
  const better = entries[betterLabel];
  const otherLabel = betterLabel === 'A' ? 'B' : 'A';
  const other = entries[otherLabel];
  let choiceText;
  if (!chosen) {
    choiceText =
      `You chose uncertain. Neither file is safe to accept on coverage alone: ` +
      `File ${betterLabel} (${better.method}) delivered ${better.delivered.toLocaleString('en-US')} within tolerance but left ${better.missing} missing; ` +
      `File ${otherLabel} (${other.method}) delivered ${other.delivered.toLocaleString('en-US')}.`;
  } else if (choiceCorrect) {
    choiceText =
      `You chose File ${record.choice} (${chosen.method}), which returned the most readings within tolerance: ` +
      `${chosen.delivered.toLocaleString('en-US')} of ${requested.toLocaleString('en-US')}. ` +
      `It still left ${chosen.missing} requested depths missing.`;
  } else {
    choiceText =
      `You chose File ${record.choice} (${chosen.method}). It returned more readings overall, but only ` +
      `${chosen.delivered.toLocaleString('en-US')} of ${requested.toLocaleString('en-US')} were within tolerance. ` +
      `File ${betterLabel} (${better.method}) delivered ${better.delivered.toLocaleString('en-US')} within tolerance, though it left ${better.missing} missing.`;
  }
  let flagText;
  if (!frozenFlag) {
    flagText =
      'You abstained without flagging a reading. In a real review, flagging one missing or outside-tolerance depth gives the supplier something concrete to check.';
  } else if (frozenFlag.status === 'missing') {
    flagText =
      `You flagged ${frozenFlag.depth_ft.toFixed(2)} ft, where the candidate has no reading — ` +
      `one of the ${chosen ? chosen.missing : 'missing'} missing depths in that file.`;
  } else {
    const delta = Math.abs(frozenFlag.candidate_gapi - frozenFlag.reference_gapi);
    if (frozenFlag.status === 'outside tolerance') {
      flagText =
        `You flagged ${frozenFlag.depth_ft.toFixed(2)} ft, where the candidate differs from the reference by ` +
        `${delta.toFixed(2)} GAPI (outside the ±${Number(state.data.tolerance_gapi).toFixed(1)} GAPI example tolerance).`;
    } else {
      flagText =
        `You flagged ${frozenFlag.depth_ft.toFixed(2)} ft, but that reading is within the example tolerance ` +
        `(Δ ${delta.toFixed(2)} GAPI). It would not need returning; a missing reading or one outside tolerance is a stronger example.`;
    }
  }
  return { choiceText, flagText };
}

async function submitReview(ev) {
  ev.preventDefault();
  if (state.submitting) return;
  const submittedAt = Date.now();
  const errorBox = $('#form-error');
  const form = $('#response-form');
  const submitButton = form.querySelector('button[type=submit]');
  const choice = form.querySelector('input[name="choice"]:checked')?.value;
  const fail = message => {
    state.submitting = false;
    if (submitButton) submitButton.disabled = false;
    errorBox.textContent = message;
    errorBox.hidden = false;
    errorBox.focus({ preventScroll: true });
    errorBox.scrollIntoView({ block: 'center', behavior: 'smooth' });
    updateFormState();
  };
  if (!choice) return fail('Choose File A, File B or uncertain.');
  const well = state.well;
  const chosenKey = choice === 'A' ? state.mapping.A : choice === 'B' ? state.mapping.B : null;
  if (chosenKey && !state.flag) return fail('Flag one reading on the scan before finishing.');
  if (chosenKey && state.flag && state.flag.key !== chosenKey) {
    return fail('The flagged reading belongs to the other file; flag it again for your selected file.');
  }
  const priorExposure = $('#prior-exposure').value;
  const sufficiency = $('#evidence-sufficiency').value;
  if (!priorExposure) return fail('Answer the prior-exposure question before finishing.');
  if (!sufficiency) return fail('Answer the evidence-sufficiency question before finishing.');
  errorBox.hidden = true;
  const assistanceNote = $('#assistance-note').value.trim();
  const assistanceChoice = $('#assistance').value;
  const reason = $('#reason').value.trim();
  const evidenceMissing = $('#evidence-missing').value.trim();
  const elapsed = Math.round((submittedAt - state.startedAt) / 1000);
  const flagSnapshot = chosenKey && state.flag ? { ...state.flag } : null;
  const frozen = {
    choice,
    chosenKey,
    elapsed,
    flag: flagSnapshot,
    priorExposure,
    sufficiency,
    assistanceChoice,
    assistanceNote,
    reason,
    evidenceMissing,
    submissionId: `${state.reviewerId}-${submittedAt.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  };
  state.submitting = true;
  if (submitButton) submitButton.disabled = true;
  let answer;
  try {
    answer = await loadAnswer();
  } catch (err) {
    return fail(String(err.message || err));
  }
  state.submitting = false;
  if (submitButton) submitButton.disabled = false;
  const key = answer.wells[well.key];
  const chosenAnswer = frozen.chosenKey ? key[frozen.chosenKey] : null;
  const record = {
    submission_id: frozen.submissionId,
    attempt_id: state.attemptId,
    reviewer_id: state.reviewerId,
    role: $('#role').value,
    order: `A=${state.mapping.A},B=${state.mapping.B}`,
    well: well.key,
    condition: 'hosted-inkwell',
    elapsed_seconds: frozen.elapsed,
    completed: frozen.elapsed <= 300,
    choice: frozen.choice,
    missing_count: chosenAnswer ? chosenAnswer.missing : null,
    missing_count_derived: true,
    depth_ft: frozen.flag ? frozen.flag.depth_ft : null,
    reference_gapi: frozen.flag ? frozen.flag.reference_gapi : null,
    candidate_gapi: frozen.flag ? frozen.flag.candidate_gapi : null,
    assistance:
      frozen.assistanceChoice === 'yes'
        ? `yes${frozen.assistanceNote ? `: ${frozen.assistanceNote}` : ''}`
        : 'none',
    reason: frozen.reason,
    record_type: 'hosted-walkthrough',
    prior_exposure: frozen.priorExposure,
    evidence_sufficiency: frozen.sufficiency,
    evidence_missing: frozen.evidenceMissing,
    coverage_judgment: '',
  };
  state.flagStatus = frozen.flag ? frozen.flag.status : 'abstained';
  record.baseReason = frozen.reason;
  state.record = record;
  state.csv = buildCsv(record);
  clearInterval(state.timerId);
  const betterKey = key.better;
  const betterLabel = state.mapping.A === betterKey ? 'A' : 'B';
  const entries = { A: key[state.mapping.A], B: key[state.mapping.B] };
  const choiceCorrect = choice === 'uncertain' ? null : chosenKey === betterKey;
  const flagOk = frozen.flag
    ? frozen.flag.status === 'missing' || frozen.flag.status === 'outside tolerance'
    : null;
  const flagAssessment = (() => {
    if (!frozen.flag) return 'Abstained — no reading flagged.';
    const base =
      `${frozen.flag.depth_ft.toFixed(2)} ft · reference ${fmt(frozen.flag.reference_gapi)} GAPI · ` +
      `candidate ${frozen.flag.candidate_gapi === null ? 'missing' : `${fmt(frozen.flag.candidate_gapi)} GAPI`}`;
    if (frozen.flag.status === 'missing') {
      return `${base} · example is a missing reading in the chosen file`;
    }
    const delta = Math.abs(frozen.flag.candidate_gapi - frozen.flag.reference_gapi);
    if (frozen.flag.status === 'outside tolerance') {
      return `${base} · outside tolerance (Δ ${delta.toFixed(2)} GAPI)`;
    }
    return `${base} · within tolerance (Δ ${delta.toFixed(2)} GAPI); not a discrepancy to return`;
  })();
  const referenceOutcome =
    `File A: ${entries.A.delivered.toLocaleString('en-US')} within tolerance, ${entries.A.missing} missing · ` +
    `File B: ${entries.B.delivered.toLocaleString('en-US')} within tolerance, ${entries.B.missing} missing`;
  const choiceComparison =
    choice === 'uncertain'
      ? 'Uncertain — no file chosen'
      : choiceCorrect
        ? `Matches the reference counts (File ${betterLabel})`
        : `Differs from the reference counts (File ${betterLabel})`;

  $('#workspace').hidden = true;
  $('#result').hidden = false;
  const reviewNav = $('#review-nav');
  if (reviewNav) reviewNav.hidden = false;
  const summary = $('#result-summary');
  summary.replaceChildren();
  const table = document.createElement('table');
  table.className = 'result-table';
  const add = (label, value) => {
    const tr = document.createElement('tr');
    const a = document.createElement('td');
    a.textContent = label;
    const b = document.createElement('td');
    b.textContent = value;
    tr.append(a, b);
    table.appendChild(tr);
  };
  add('Anonymous reviewer ID', record.reviewer_id);
  add('Well', well.label);
  add('Assignment', record.order);
  add('Elapsed time', `${record.elapsed_seconds} s`);
  add('Your choice', choice === 'uncertain' ? 'Uncertain' : `File ${choice}`);
  add('File identities', `File A: ${entries.A.method} · File B: ${entries.B.method}`);
  add('Reference outcome', referenceOutcome);
  add('Your choice compared with the reference', choiceComparison);
  add(
    'Missing readings in chosen file (derived, not asked)',
    chosenAnswer ? `${chosenAnswer.missing}` : 'Not applicable'
  );
  add('Flagged reading', flagAssessment);
  add('Evidence sufficiency', record.evidence_sufficiency);
  add('Prior exposure', record.prior_exposure);
  add('Assistance', record.assistance);
  summary.appendChild(table);
  const requested = entries.A.samples;
  const takeaway = takeawayText(record, entries, requested, choiceCorrect, betterLabel, frozen.flag);
  $('#takeaway-choice').textContent = takeaway.choiceText;
  $('#takeaway-flag').textContent = takeaway.flagText;
  state.publicExample = buildPublicExample();
  $('#takeaway-audit').href = state.publicExample.auditUrl;
  $('#note-status').textContent = '';
  $('#result-note').textContent =
    'Your response has not been sent yet. It stays in this browser until you confirm send; ' +
    'you can also download or copy the CSV. File identities are revealed above only after you finish.';
  const sendButton = $('#open-send');
  sendButton.disabled = false;
  sendButton.textContent = 'Send anonymous feedback';

  $('#download-csv').onclick = () => {
    const blob = new Blob([state.csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `inkwell-review-${record.reviewer_id}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };
  $('#copy-csv').onclick = async () => {
    try {
      await navigator.clipboard.writeText(state.csv);
      $('#result-note').textContent = 'Response CSV copied to the clipboard.';
    } catch {
      $('#result-note').textContent = 'Clipboard unavailable; download the CSV instead.';
    }
  };
  window.scrollTo(0, 0);
}

function buildPayload(quotePermission) {
  const record = state.record;
  const base = {
    attempt_id: record.attempt_id,
    reviewer_id: record.reviewer_id,
    role: record.role,
    well: record.well,
    assignment: record.order,
    condition: record.condition,
    record_type: record.record_type,
    prior_exposure: record.prior_exposure,
    choice: record.choice,
    completed: record.completed,
    missing_count: record.missing_count,
    missing_count_derived: true,
    flagged_depth_ft: record.depth_ft,
    flagged_reference_gapi: record.reference_gapi,
    flagged_candidate_gapi: record.candidate_gapi,
    flagged_status: state.flagStatus,
    evidence_sufficiency: record.evidence_sufficiency,
    evidence_missing: record.evidence_missing,
    assistance: record.assistance,
    explanation: record.reason,
    coverage_judgment: record.coverage_judgment || null,
    quote_permission: Boolean(quotePermission),
    elapsed_seconds: record.elapsed_seconds,
  };
  const signature = JSON.stringify(base);
  if (!state.sendIds.has(signature)) {
    state.sendIds.set(
      signature,
      `${record.reviewer_id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    );
  }
  return { submission_id: state.sendIds.get(signature), ...base };
}

function renderSendPreview() {
  const payload = buildPayload($('#quote-permission').checked);
  const preview = $('#send-preview');
  preview.replaceChildren();
  const table = document.createElement('table');
  table.className = 'result-table';
  const rows = [
    ['Submission ID', payload.submission_id],
    ['Review attempt ID', payload.attempt_id],
    ['Anonymous reviewer ID', payload.reviewer_id],
    ['Role', payload.role],
    ['Example', `API ${payload.well}`],
    ['Assignment', payload.assignment],
    ['Condition', payload.condition],
    ['Record type', payload.record_type],
    ['Decision', payload.choice === 'uncertain' ? 'Uncertain' : `File ${payload.choice}`],
    ['Flagged reading', payload.flagged_depth_ft === null ? 'Abstained (no reading flagged)' : `${payload.flagged_depth_ft} ft · ref ${fmt(payload.flagged_reference_gapi)} · cand ${fmt(payload.flagged_candidate_gapi)} (${payload.flagged_status})`],
    ['Missing count (derived, not asked)', payload.missing_count === null ? 'n/a' : payload.missing_count],
    ['Evidence sufficiency', payload.evidence_sufficiency],
    ['Evidence or context missing', payload.evidence_missing || '(none)'],
    ['Prior exposure', payload.prior_exposure],
    ['Coverage judgment after review', payload.coverage_judgment || '(not answered)'],
    ['Explanation', payload.explanation || '(none)'],
    ['Elapsed / completed', `${payload.elapsed_seconds} s · ${payload.completed ? 'within 5 min' : 'over 5 min'}`],
    ['Assistance', payload.assistance],
    ['Quote permission', payload.quote_permission ? 'yes' : 'no'],
  ];
  for (const [label, value] of rows) {
    const tr = document.createElement('tr');
    const a = document.createElement('td');
    a.textContent = label;
    const b = document.createElement('td');
    b.textContent = String(value);
    tr.append(a, b);
    table.appendChild(tr);
  }
  preview.appendChild(table);
}

function openSendDialog() {
  if (!state.record || state.sending) return;
  $('#quote-permission').checked = false;
  renderSendPreview();
  $('#send-status').textContent = '';
  $('#confirm-send').disabled = false;
  $('#cancel-send').disabled = false;
  $('#quote-permission').disabled = false;
  $('#send-dialog').showModal();
}

async function confirmSend() {
  if (!state.record || state.sending) return;
  const status = $('#send-status');
  const payload = buildPayload($('#quote-permission').checked);
  state.record.submission_id = payload.submission_id;
  state.csv = buildCsv(state.record);
  state.sending = true;
  status.textContent = 'Sending…';
  $('#confirm-send').disabled = true;
  $('#cancel-send').disabled = true;
  $('#quote-permission').disabled = true;
  try {
    const res = await fetch('/api/review-feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
    state.sending = false;
    status.textContent =
      `Sent anonymously · response #${data.id} · ${data.created_at}. Thank you.`;
    $('#open-send').disabled = true;
    $('#open-send').textContent = 'Feedback sent';
    $('#result-note').textContent =
      'Anonymous feedback sent. You can still download or copy your response CSV.';
    $('#cancel-send').disabled = false;
  } catch (err) {
    state.sending = false;
    status.textContent =
      `Could not send (${err.message || err}). Your response is still available to download as CSV.`;
    $('#confirm-send').disabled = false;
    $('#cancel-send').disabled = false;
    $('#quote-permission').disabled = false;
  }
}

function resetToIntro() {
  clearInterval(state.timerId);
  state.sending = false;
  const nav = $('#review-nav');
  if (nav) nav.hidden = true;
  $('#workspace').hidden = true;
  $('#result').hidden = true;
  $('#intro').hidden = false;
  window.scrollTo(0, 0);
}

function wire() {
  $('#begin').addEventListener('click', beginReview);
  $('#analyze').addEventListener('click', renderAnalysis);
  $('#response-form').addEventListener('submit', submitReview);
  $('#flag-reading').addEventListener('click', flagReading);
  $('#restart').addEventListener('click', resetToIntro);
  $('#open-send').addEventListener('click', openSendDialog);
  $('#cancel-send').addEventListener('click', () => $('#send-dialog').close());
  $('#confirm-send').addEventListener('click', confirmSend);
  $('#quote-permission').addEventListener('change', renderSendPreview);
  $('#send-dialog').addEventListener('cancel', ev => {
    if (state.sending) ev.preventDefault();
  });
  $('#response-form').addEventListener('change', ev => {
    if (ev.target.name === 'choice') {
      resetFlag();
      $('#form-error').hidden = true;
      renderPlot();
      updateFormState();
      return;
    }
    updateFormState();
  });
  $('#response-form').addEventListener('input', () => {
    $('#form-error').hidden = true;
    updateFormState();
  });
  $('#mobile-flag').addEventListener('click', flagReading);
  $('#clear-flag').addEventListener('click', clearFlag);
  $('#result-feedback').addEventListener('input', () => {
    if (!state.record) return;
    const feedback = $('#result-feedback').value.trim();
    state.record.reason = [state.record.baseReason || '', feedback].filter(Boolean).join('\n\n');
    state.csv = buildCsv(state.record);
  });
  $('#coverage-judgment').addEventListener('change', ev => {
    if (!state.record) return;
    state.record.coverage_judgment = ev.target.value;
    state.csv = buildCsv(state.record);
  });
  $('#copy-supplier-request').addEventListener('click', async () => {
    if (!state.publicExample) return;
    const status = $('#note-status');
    try {
      await navigator.clipboard.writeText(supplierRequestText(state.publicExample));
      status.textContent = 'Public-example supplier request copied.';
    } catch {
      status.textContent = 'Clipboard unavailable; you can select the text from the public note.';
    }
  });
  $('#download-note').addEventListener('click', async () => {
    if (!state.publicExample || !window.InkwellReviewNote) return;
    const status = $('#note-status');
    try {
      await window.InkwellReviewNote.download(state.publicExample);
      status.textContent = 'Public evidence note downloaded (no personal response included).';
    } catch (err) {
      status.textContent = `Could not download note: ${err.message || err}`;
    }
  });
  $('#copy-note').addEventListener('click', async () => {
    if (!state.publicExample || !window.InkwellReviewNote) return;
    const status = $('#note-status');
    try {
      await navigator.clipboard.writeText(window.InkwellReviewNote.text(state.publicExample));
      status.textContent = 'Public evidence note copied (no personal response included).';
    } catch {
      status.textContent = 'Clipboard unavailable; use Download public evidence note instead.';
    }
  });
  $('#depth-slider').addEventListener('input', ev => setCursor(Number(ev.target.value)));
  $('#prev-depth').addEventListener('click', () => setCursor(state.cursor - 1));
  $('#next-depth').addEventListener('click', () => setCursor(state.cursor + 1));
  for (const [key, id] of [
    ['scan', '#show-scan'], ['a', '#show-a'], ['b', '#show-b'], ['ref', '#show-ref'],
  ]) {
    $(id).addEventListener('change', ev => {
      state.show[key] = ev.target.checked;
      if (state.well) renderPlot();
    });
  }
  const plot = $('#plot');
  plot.addEventListener('pointerdown', cursorFromEvent);
  plot.addEventListener('pointermove', ev => {
    if (ev.buttons === 1 && state.well) cursorFromEvent(ev);
  });
  plot.addEventListener('keydown', ev => {
    if (!state.well) return;
    if (ev.key === 'ArrowRight') { ev.preventDefault(); setCursor(state.cursor + 1); }
    else if (ev.key === 'ArrowLeft') { ev.preventDefault(); setCursor(state.cursor - 1); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); setCursor(state.cursor + 40); }
    else if (ev.key === 'ArrowDown') { ev.preventDefault(); setCursor(state.cursor - 40); }
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  wire();
  try {
    const res = await fetch('/review/data.json');
    if (!res.ok) throw new Error('Review data is unavailable.');
    state.data = await res.json();
    $('#begin').disabled = false;
  } catch (err) {
    $('#begin').disabled = true;
    const p = document.createElement('p');
    p.className = 'error';
    p.textContent = String(err.message || err);
    $('#intro .card').appendChild(p);
  }
});
