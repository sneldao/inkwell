'use strict';

const CASES = ['control', 'shift', 'inverted', 'noise', 'gap', 'offscale'];
const CASE_LABEL = {
  control: 'exact copy',
  shift: '+5 ft shift',
  inverted: 'inverted',
  noise: 'noise',
  gap: 'gap',
  offscale: 'off-scale',
};
const BAR_DEF =
  'Bars count missing samples or errors over 12.5 GAPI (5% of scale).';
const DELIVERED_DEF =
  'Delivered = within 12.5 GAPI of the reference, out of all 2,001 depths. ' +
  'Missing readings count against it.';

const state = {
  report: null,
  case: null,
  interval: 4,
  cursor: null,
  aligned: false,
  show: { cand: true, ref: true, scan: true },
  compare: null,
};
let pair = [];
let busy = false;

async function runLoad(work) {
  if (busy) return;
  busy = true;
  const controls = document.querySelectorAll(
    '#baseline,#filtered,#well,.case-btn,#upload,#export,#acceptance,#copy-finding,#save-receipt,#copy-request'
  );
  controls.forEach(el => { el.disabled = true; });
  $('#download-las').hidden = true;
  $('#error').hidden = true;
  try {
    await work();
  } catch (err) {
    if (state.report) {
      $('#well').value = state.report.task.task_id;
      renderAll();
    }
    showError(err);
  } finally {
    busy = false;
    controls.forEach(el => {
      el.disabled = !state.report && el.id !== 'well';
    });
    updateEvidenceActions();
  }
}

const $ = sel => document.querySelector(sel);
const taskQuery = id => `?task_id=${encodeURIComponent(id)}`;
const taskSuffix = id =>
  id.endsWith('-deep') ? '-deep' : id === 'wvges-4700100668-gr' ? '-668' : '';

/* ---------- projection (manifest calibration) ---------- */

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

// Exact projection provided by the calibration contract.
function point(z, v, track, scan) {
  const a = track.depth_anchors;
  const i = a.findIndex(([d], i) => i > 0 && d >= z);
  const [lo, y0] = a[i - 1], [hi, y1] = a[i];
  const y = y0 + ((y1 - y0) * (z - lo)) / (hi - lo);
  const drift = (track.x_drift_px * (y - a[0][1])) / (a.at(-1)[1] - a[0][1]);
  const x =
    track.x_left_px +
    drift +
    ((track.x_right_px - track.x_left_px) * (v - track.scale_min)) /
      (track.scale_max - track.scale_min);
  return [x - scan.x, y - scan.y];
}

function visibleRange() {
  const { task, windows } = state.report;
  const w = windows[state.interval];
  const anchors = task.track.depth_anchors;
  const span = Math.max(
    50,
    Math.min(
      100,
      Math.round(
        (420 * (task.depth_stop_ft - task.depth_start_ft)) /
          (anchors.at(-1)[1] - anchors[0][1])
      )
    )
  );
  const start = Math.max(
    task.depth_start_ft,
    Math.min(task.depth_stop_ft - span, (w.start + w.stop - span) / 2)
  );
  return [start, start + span];
}

// Candidate rows as drawn; alignment preview only shifts displayed points.
function plottedRows() {
  const { report } = state;
  if (!state.aligned) return report.samples;
  const offset = Math.round(
    report.metrics.best_lag_depth / report.metrics.depth_step
  );
  return report.samples.map(([z, r], i, rows) => [
    z,
    r,
    rows[i - offset]?.[2] ?? null,
  ]);
}

/* ---------- rendering ---------- */

const svgNS = 'http://www.w3.org/2000/svg';
const el = (name, attrs) => {
  const n = document.createElementNS(svgNS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};

function curvePath(rows, column, track, scan) {
  let d = '';
  let pen = false;
  for (const row of rows) {
    const v = row[column];
    if (v === null) {
      pen = false;
      continue;
    }
    const [x, y] = point(row[0], v, track, scan);
    d += (pen ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
    pen = true;
  }
  return d;
}

function drawCursor() {
  const g = $('#plot svg g#cursor');
  if (!g) return;
  g.replaceChildren();
  if (state.cursor === null || !state.report) return;
  const { report } = state;
  const { track } = report.task;
  const scan = report.scan;
  const [z, r] = report.samples[state.cursor];
  const v = plottedRows()[state.cursor][2];
  const y = depthToY(z, track.depth_anchors) - scan.y;
  g.appendChild(el('line', {
    x1: 0, y1: y, x2: scan.width, y2: y,
    stroke: 'rgba(30,27,20,0.35)', 'stroke-width': 0.8, 'stroke-dasharray': '2 3',
  }));
  const marks = [];
  if (state.show.ref) marks.push([r, '#12756e']);
  if (state.show.cand) marks.push([v, '#c1440e']);
  for (const [val, color] of marks) {
    if (val === null) continue;
    const [x] = point(z, val, track, scan);
    g.appendChild(el('circle', {
      cx: x, cy: y, r: 3.4, fill: 'none', stroke: color, 'stroke-width': 1.6,
    }));
  }
}

function renderPlot() {
  const { report } = state;
  const { track } = report.task;
  const scan = report.scan;
  const SCAN_W = scan.width;
  const SCAN_H = scan.height;
  const win = report.windows[state.interval];
  const anchors = track.depth_anchors;
  const [topZ, botZ] = visibleRange();
  const yTop = depthToY(topZ, anchors) - scan.y;
  const yBot = depthToY(botZ, anchors) - scan.y;
  const rows = plottedRows();

  const svg = el('svg', {
    viewBox: `0 ${yTop.toFixed(1)} ${SCAN_W} ${(yBot - yTop).toFixed(1)}`,
    preserveAspectRatio: 'xMidYMid meet',
    role: 'presentation',
  });

  // Clip drawn curves to the calibrated (possibly drifting) track polygon.
  const corners = [
    point(report.task.depth_start_ft, track.scale_min, track, scan),
    point(report.task.depth_start_ft, track.scale_max, track, scan),
    point(report.task.depth_stop_ft, track.scale_max, track, scan),
    point(report.task.depth_stop_ft, track.scale_min, track, scan),
  ];
  const pad = 4;
  const clip = el('clipPath', { id: 'track-clip' });
  clip.appendChild(el('polygon', {
    points: [
      [corners[0][0] - pad, corners[0][1] - pad],
      [corners[1][0] + pad, corners[1][1] - pad],
      [corners[2][0] + pad, corners[2][1] + pad],
      [corners[3][0] - pad, corners[3][1] + pad],
    ].map(p => p.join(',')).join(' '),
  }));
  svg.appendChild(el('defs', {})).appendChild(clip);

  if (state.show.scan) {
    svg.appendChild(el('image', {
      href: scan.image, x: 0, y: 0, width: SCAN_W, height: SCAN_H,
      preserveAspectRatio: 'none',
    }));
  }

  const bandTop = depthToY(win.start, anchors) - scan.y;
  const bandBot = depthToY(win.stop, anchors) - scan.y;
  const anchorSpan = anchors.at(-1)[1] - anchors[0][1];
  const driftTop = ((bandTop + scan.y - anchors[0][1]) / anchorSpan) * track.x_drift_px;
  const driftBot = ((bandBot + scan.y - anchors[0][1]) / anchorSpan) * track.x_drift_px;
  svg.appendChild(el('polygon', {
    points: `${track.x_left_px + driftTop - scan.x},${bandTop} ${track.x_right_px + driftTop - scan.x},${bandTop} ${track.x_right_px + driftBot - scan.x},${bandBot} ${track.x_left_px + driftBot - scan.x},${bandBot}`,
    fill: 'rgba(18,117,110,0.10)',
    stroke: 'rgba(15,61,59,0.5)',
    'stroke-width': 1,
    'stroke-dasharray': '4 3',
  }));

  const group = el('g', { 'clip-path': 'url(#track-clip)' });
  if (state.show.ref) {
    group.appendChild(el('path', {
      d: curvePath(rows, 1, track, scan),
      fill: 'none', stroke: '#12756e', 'stroke-width': 2.4,
      'stroke-dasharray': '7 4', opacity: 0.95,
    }));
  }
  if (state.show.cand) {
    group.appendChild(el('path', {
      d: curvePath(rows, 2, track, scan),
      fill: 'none', stroke: '#c1440e', 'stroke-width': 2.2, opacity: 0.92,
    }));
  }
  svg.appendChild(group);

  if (state.show.cand) {
    const markerGroup = el('g', {});
    for (const [z, , v] of rows) {
      if (v === null || (v >= track.scale_min && v <= track.scale_max)) continue;
      const y = depthToY(z, anchors) - scan.y;
      const drift = ((y + scan.y - anchors[0][1]) / anchorSpan) * track.x_drift_px;
      const over = v > track.scale_max;
      const x = (over ? track.x_right_px : track.x_left_px) + drift - scan.x;
      markerGroup.appendChild(el('path', {
        d: over
          ? `M${x - 6} ${y - 4} L${x} ${y} L${x - 6} ${y + 4} Z`
          : `M${x + 6} ${y - 4} L${x} ${y} L${x + 6} ${y + 4} Z`,
        fill: '#a3362a', opacity: 0.85,
      }));
    }
    svg.appendChild(markerGroup);
  }

  svg.appendChild(el('g', { id: 'cursor' }));
  $('#plot').replaceChildren(svg);
  drawCursor();
  const pxPerFt =
    (yBot - yTop) / (botZ - topZ);
  const alignedNote = state.aligned
    ? ' Preview only · scores and export use original depths.'
    : '';
  $('#plot-note').textContent =
    `Showing ${topZ.toFixed(0)}–${botZ.toFixed(0)} ft of the calibrated scan crop ` +
    `(full size ≈${pxPerFt.toFixed(1)} px/ft). ${BAR_DEF} Printed depth rules on ` +
    `the scan remain the depth reference.${alignedNote}`;
}

function describeRow(z, r, v) {
  const fmt = x => (x === null ? '—' : x.toFixed(2));
  const diff = r !== null && v !== null ? Math.abs(v - r).toFixed(2) : '—';
  return `${z.toFixed(2)} ft · ref ${fmt(r)} · cand ${fmt(v)} · |Δ| ${diff} GAPI`;
}

function clearReadout() {
  $('#readout').textContent = 'Move across the plot, or focus it and use ← →.';
}

function setCursor(index) {
  const { report } = state;
  const [topZ, botZ] = visibleRange();
  state.cursor = Math.max(
    nearestSample(topZ),
    Math.min(nearestSample(botZ), index)
  );
  const [z, r] = report.samples[state.cursor];
  const v = plottedRows()[state.cursor][2];
  const span = document.createElement('span');
  span.className = 'num';
  span.textContent = describeRow(z, r, v);
  $('#readout').replaceChildren(span);
  drawCursor();
  const finding = currentFinding();
  if (finding && state.compare && !state.compare.setFocus(finding.depth)) {
    renderBeforeAfter();
  }
}

function nearestSample(z) {
  const { samples } = state.report;
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const d = Math.abs(samples[i][0] - z);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function cursorFromEvent(ev) {
  const svg = $('#plot svg');
  if (!svg) return;
  const ctm = svg.getScreenCTM();
  if (!ctm) return;
  const pt = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(ctm.inverse());
  const z = yToDepth(pt.y + state.report.scan.y, state.report.task.track.depth_anchors);
  const [topZ, botZ] = visibleRange();
  setCursor(nearestSample(Math.max(topZ, Math.min(botZ, z))));
}

/* ---------- intervals ---------- */

function renderIntervals() {
  const nav = $('#intervals');
  nav.replaceChildren();
  state.report.windows.forEach((w, i) => {
    const cnt = w.flagged;
    const flagged = cnt > 0;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'interval-btn' + (flagged ? ' flagged' : '');
    btn.setAttribute('aria-current', String(i === state.interval));
    const title =
      `${w.start.toFixed(0)}–${w.stop.toFixed(0)} ft · ` +
      `${w.missing} missing, ${w.outside_5pct} beyond 5% of scale` +
      (w.mae === null ? '' : `, MAE ${w.mae.toFixed(1)} GAPI`);
    btn.title = title;
    btn.setAttribute('aria-label', title);
    const lbl = document.createElement('span');
    lbl.className = 'lbl';
    const range = document.createElement('span');
    range.textContent = `${w.start.toFixed(0)}–${w.stop.toFixed(0)}`;
    const c = document.createElement('span');
    c.className = 'cnt';
    c.textContent = cnt ? `${cnt}` : '·';
    lbl.append(range, c);
    const bar = document.createElement('span');
    bar.className = 'bar';
    const fill = document.createElement('i');
    fill.style.width = `${Math.min(100, (100 * cnt) / w.samples)}%`;
    bar.appendChild(fill);
    btn.append(lbl, bar);
    btn.addEventListener('click', () => selectInterval(i));
    nav.appendChild(btn);
  });
  requestAnimationFrame(() => {
    const current = nav.querySelector('[aria-current="true"]');
    if (current && nav.scrollWidth > nav.clientWidth)
      nav.scrollLeft +=
        current.getBoundingClientRect().left -
        nav.getBoundingClientRect().left -
        (nav.clientWidth - current.offsetWidth) / 2;
  });
}

function selectInterval(i) {
  const w = state.report.windows[i];
  state.interval = i;
  state.cursor = null;
  state.aligned = false;
  updateEvidenceActions();
  clearReadout();
  renderIntervals();
  renderInspector();
  renderPlot();
  renderBandDetail();
  renderBeforeAfter();
  if (w.focus) setCursor(nearestSample(w.focus.depth_ft));
}

function renderQueue() {
  const box = $('#queue');
  box.replaceChildren();
  const order = state.report.review_order || [];
  if (!order.length) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  const label = document.createElement('span');
  label.className = 'queue-label';
  label.textContent = 'Review first · most flagged';
  box.appendChild(label);
  for (const i of order.slice(0, 2)) {
    const w = state.report.windows[i];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'queue-btn';
    b.textContent =
      `${w.start.toFixed(0)}–${w.stop.toFixed(0)} ft · ` +
      `${w.flagged} flagged`;
    b.addEventListener('click', () => selectInterval(i));
    box.appendChild(b);
  }
}

function renderBandDetail() {
  const w = state.report.windows[state.interval];
  const el_ = $('#band-detail');
  const base =
    `${w.start.toFixed(0)}–${w.stop.toFixed(0)} ft · ` +
    `${w.missing} missing · ${w.outside_5pct} beyond tolerance`;
  if (!w.flagged) {
    el_.textContent = `${base} · within tolerance`;
    return;
  }
  if (!w.focus) {
    el_.textContent = base;
    return;
  }
  const f = w.focus;
  const what =
    f.reason === 'missing'
      ? `missing reading at ${f.depth_ft.toFixed(2)} ft`
      : `${f.depth_ft.toFixed(2)} ft: ref ${f.reference_gapi.toFixed(1)} vs ` +
        `cand ${f.candidate_gapi.toFixed(1)} GAPI`;
  el_.textContent = `${base} · Inspect ${what}`;
}

/* ---------- inspector ---------- */

function caseCopy(report) {
  const t = report.task;
  const m = report.metrics;
  const copy = {
    control: [
      'Reference matched exactly',
      'The candidate has the same values as the reference over the window, so MAE is zero and correlation is one.',
      'This is the floor of the audit, not a digitization claim.',
    ],
    shift: [
      'Right shape, wrong depth',
      'The curve is intact but its depths sit 5 ft too shallow; the lag search recovers +5 ft with correlation ≈ 1 after re-alignment.',
      'A registration error, not a tracing error — try the depth-correction preview.',
    ],
    inverted: [
      'Inverted value scale',
      'The candidate mirrors the reference about the scale axis; correlation is ≈ −1, typical of a reversed pixel-to-value calibration.',
      '',
    ],
    noise: [
      'Additive random noise',
      'Shape and depth registration hold, but each reading carries independent noise: MAE and RMSE rise while correlation stays high.',
      '',
    ],
    gap: [
      '25 ft missing, zero paired error',
      `The candidate omits 100 of ${m.samples.toLocaleString()} readings ` +
        `(${t.depth_start_ft + 175}–${t.depth_start_ft + 200} ft) yet MAE is 0 ` +
        'over surviving pairs — coverage and gap length are the operative metrics.',
      '',
    ],
    offscale: [
      '40 added off-scale readings',
      `Candidate values of 325 at ${t.depth_start_ft + 190}–` +
        `${t.depth_start_ft + 200} ft exceed the printed ` +
        `${t.track.scale_max} GAPI track edge; the reference itself exceeds it ` +
        `only ${m.reference_offscale_samples} times.`,
      '',
    ],
  };
  return copy[report.candidate.case] ?? null;
}

function methodInfo(report) {
  const method = report.candidate.method;
  if (method === 'rightmost-ink-v1' || method === 'grid-filtered-v1') {
    const other = pair.find(
      r => r.candidate.method !== report.candidate.method
    );
    const lowerMae = other && report.metrics.mae < other.metrics.mae;
    const lowerCov = other && report.metrics.coverage < other.metrics.coverage;
    return {
      headline:
        method === 'grid-filtered-v1' && lowerMae && lowerCov
          ? 'Fewer errors, more gaps'
          : 'Nearly complete. Still wrong.',
      verdict:
        (method === 'grid-filtered-v1'
          ? 'Grid-filtered baseline'
          : 'Rightmost-ink baseline') +
        ` · ${(report.task.depth_stop_ft - report.task.depth_start_ft).toFixed(0)} ft audited`,
      source:
        method === 'grid-filtered-v1'
          ? 'Scan-only candidate · long rules and specks removed before following the ink.'
          : 'Scan-only baseline — a simple algorithm followed the rightmost ink ' +
            'on each row. It never saw the reference LAS.',
    };
  }
  return null;
}

function metricRow(dl, label, value, dim = false) {
  const dt = document.createElement('dt');
  dt.textContent = label;
  const dd = document.createElement('dd');
  dd.textContent = value;
  if (dim) dd.className = 'dim';
  dl.append(dt, dd);
}

function renderInspector() {
  const { report } = state;
  const m = report.metrics;
  const copy = caseCopy(report);
  const info = methodInfo(report);

  $('#headline').textContent = info
    ? info.headline
    : copy ? copy[0] : 'Uploaded candidate';
  $('#verdict').textContent = info
    ? info.verdict
    : copy
      ? `Synthetic control “${CASE_LABEL[report.candidate.case]}”.`
      : 'Uploaded LAS scored against the hidden reference for this window.';

  const dl = $('#metrics');
  dl.replaceChildren();
  metricRow(
    dl,
    'Delivered within ±12.5 GAPI',
    `${(100 * m.delivered_within_5pct).toFixed(2)} %`
  );
  metricRow(dl, 'MAE', `${Number(m.mae.toFixed(2))} GAPI`);
  metricRow(dl, 'Coverage', `${(100 * m.coverage).toFixed(2)} %`);
  metricRow(dl, 'Largest gap', `${Number(m.largest_missing_gap_depth.toFixed(2))} ft`);
  const lagWeak = m.pearson_r_after_lag === null || m.pearson_r_after_lag <= 0;
  metricRow(
    dl,
    report.candidate.case === 'shift' ? 'Best lag' : 'Best lag (diagnostic)',
    m.best_lag_depth === null
      ? '—'
      : `${m.best_lag_depth > 0 ? '+' : ''}${Number(m.best_lag_depth.toFixed(2))} ft`,
    lagWeak
  );
  metricRow(dl, 'Pearson r', m.pearson_r === null ? '—' : m.pearson_r.toFixed(3));
  metricRow(
    dl,
    'r after lag',
    m.pearson_r_after_lag === null ? '—' : m.pearson_r_after_lag.toFixed(3)
  );
  metricRow(
    dl,
    'Off-scale',
    `${m.offscale_samples} cand / ${m.reference_offscale_samples} ref`
  );

  $('#interpretation').textContent = info
    ? `At ${m.max_error_depth_ft} ft, the two curves differ by ` +
      `${m.max_abs_error.toFixed(2)} GAPI. Inspect the ink, grid lines and ` +
      'nearby tracks.'
    : copy
      ? [copy[1], copy[2]].filter(Boolean).join(' ')
      : 'Check the marked intervals against the scan. Coverage measures ' +
        'presence, not accuracy.';

  const worst = $('#worst');
  worst.hidden = !m.max_error_depth_ft;
  if (m.max_error_depth_ft) {
    worst.textContent =
      `Inspect ${Number(m.max_error_depth_ft.toFixed(2))} ft · ` +
      `max error ${m.max_abs_error.toFixed(1)} GAPI`;
  }

  const align = $('#align');
  const canAlign =
    !lagWeak && m.best_lag_depth !== null && m.best_lag_depth !== 0;
  align.hidden = !canAlign;
  align.setAttribute('aria-pressed', String(state.aligned));
  align.textContent = state.aligned
    ? 'Show original depths'
    : report.candidate.case === 'shift'
      ? 'Preview depth correction'
      : 'Preview best lag';

  renderNexus();
}

function renderNexus() {
  const nexus = $('#nexus');
  nexus.replaceChildren();
  const review = state.report.nexus;
  const note = document.createElement('p');
  if (review === null) {
    note.className = 'none';
    note.textContent =
      'Advisory review not run — an optional offline step (see the README recipe).';
    nexus.appendChild(note);
    return;
  }
  if (review.status === 'invalid') {
    note.className = 'bad';
    note.textContent =
      'Attached review artifact failed validation (image digest, route or receipt).';
    nexus.appendChild(note);
    return;
  }
  note.className = 'none';
  note.textContent =
    'Unverified suggestions — deterministic metrics are the score.';
  nexus.appendChild(note);
  if (review.parsed?.image_quality) {
    const p = document.createElement('p');
    p.textContent = review.parsed.image_quality;
    nexus.appendChild(p);
  }
  if (review.preview) {
    const a = document.createElement('a');
    a.href = review.preview;
    a.target = '_blank';
    a.rel = 'noopener';
    a.className = 'link-btn small';
    a.textContent = 'View source header';
    nexus.appendChild(a);
  }
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = 'Raw suggestions and receipt';
  details.appendChild(summary);
  const pre = document.createElement('pre');
  pre.className = 'mono nexus-raw';
  pre.textContent = JSON.stringify(review.parsed, null, 2);
  details.appendChild(pre);
  receiptDetails(details, review.receipt);
  nexus.appendChild(details);
}

/* ---------- Nexus visual second opinion ---------- */

function receiptDetails(parent, receipt) {
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = 'Receipt';
  details.appendChild(summary);
  const table = document.createElement('table');
  const add = (k, v) => {
    const tr = document.createElement('tr');
    const kd = document.createElement('td');
    kd.textContent = k;
    const vd = document.createElement('td');
    vd.textContent = v;
    tr.append(kd, vd);
    table.appendChild(tr);
  };
  add('served model', receipt.served_model ?? 'not reported');
  add('latency', `${Math.round(receipt.latency_ms)} ms`);
  add('tokens', receipt.total_tokens === null ? 'not reported' : receipt.total_tokens);
  add(
    'cost',
    receipt.reported_cost_usd === null || receipt.reported_cost_usd === undefined
      ? 'not reported'
      : `$${receipt.reported_cost_usd.toFixed(6)}`
  );
  details.appendChild(table);
  parent.appendChild(details);
}

function renderTriage() {
  const section = $('#triage');
  section.replaceChildren();
  const triage = state.report.triage;
  if (!triage || triage.status !== 'attached') {
    section.hidden = !state.report.candidate.method;
    if (state.report.candidate.method) {
      const p = document.createElement('p');
      p.className = triage?.status === 'invalid' ? 'bad' : 'triage-cap';
      p.textContent =
        triage?.status === 'invalid'
          ? 'Receipt mismatch · advisory withheld'
          : 'No recorded visual comparison for this file.';
      section.appendChild(p);
    }
    return;
  }
  section.hidden = false;
  const h = document.createElement('h3');
  h.textContent = 'Nexus · visual second opinion';
  const supports = triage.review.supports;
  const verdict = document.createElement('p');
  verdict.className =
    'triage-verdict ' + (supports === 'candidate' ? 'bad' : supports === 'reference' ? 'good' : '');
  verdict.textContent =
    supports === 'candidate'
      ? 'Disagrees with reference'
      : supports === 'reference'
        ? 'Agrees with reference'
        : 'Abstained';
  const cap = document.createElement('p');
  cap.className = 'triage-cap';
  cap.textContent =
    `At ${triage.review.depth_ft} ft · Nexus saw two unlabeled alternatives, ` +
    'not which was the reference. Advisory only.';
  const grid = document.createElement('div');
  grid.className = 'triage-grid';
  for (const [key, label] of [
    ['review', 'Original'],
    ['mirror', 'Synthetic mirror'],
  ]) {
    const item = triage[key];
    const fig = document.createElement('figure');
    const img = document.createElement('img');
    img.src = item.image;
    img.alt = `${label} scan region near ${item.depth_ft} ft`;
    const fc = document.createElement('figcaption');
    fc.textContent =
      `${label} · selected ${item.parsed.selection} · ` +
      `reference ${item.reference_marker}`;
    const obs = document.createElement('p');
    obs.className = 'triage-obs';
    obs.textContent = item.parsed.observation;
    fig.append(img, fc, obs);
    receiptDetails(fig, item.receipt);
    grid.appendChild(fig);
  }
  section.append(h, verdict, cap, grid);
  if (triage.review.supports === 'candidate' && triage.mirror.supports === 'candidate') {
    const p = document.createElement('p');
    p.className = 'triage-note';
    p.textContent =
      'Both views favor the candidate. Inspect the track identity before ' +
      'accepting it. Scores are unchanged.';
    section.appendChild(p);
  }
}

/* ---------- method comparison strip ---------- */

function renderComparison() {
  for (const [i, btnId] of [
    [0, '#baseline'],
    [1, '#filtered'],
  ]) {
    const btn = $(btnId);
    const report = pair[i];
    if (!report) continue;
    const m = report.metrics;
    btn.setAttribute(
      'aria-pressed',
      String(state.report && state.report.candidate.method === report.candidate.method)
    );
    btn.replaceChildren();
    const name = document.createElement('strong');
    name.textContent =
      report.candidate.method === 'grid-filtered-v1'
        ? 'Grid filtered'
        : 'Scan baseline';
    const del = document.createElement('span');
    del.className = 'method-delivered';
    del.textContent =
      `${m.delivered_samples.toLocaleString('en-US')} / ` +
      `${m.samples.toLocaleString('en-US')} within tolerance`;
    const stats = document.createElement('span');
    stats.className = 'method-stats';
    stats.textContent =
      `Delivered ${(100 * m.delivered_within_5pct).toFixed(2)} % · ` +
      `coverage ${(100 * m.coverage).toFixed(2)} % · ` +
      `MAE ${Number(m.mae.toFixed(2))} GAPI`;
    btn.append(name, del, stats);
  }
}

/* ---------- data ---------- */

async function fetchReport(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) {
    let detail = `${response.status}`;
    try {
      detail = (await response.json()).detail || detail;
    } catch { /* non-JSON body */ }
    throw new Error(`Audit request failed (${response.status}): ${detail}`);
  }
  return response.json();
}

function displayReport(report) {
  state.report = report;
  state.case = report.candidate.case;
  const real = !!report.candidate.method;
  if (report.candidate.case === 'gap' || report.candidate.case === 'offscale') {
    state.interval = 3;
  } else if (real && report.metrics.max_error_depth_ft !== null) {
    state.interval = Math.max(
      0,
      report.windows.findLastIndex(
        w => w.start <= report.metrics.max_error_depth_ft
      )
    );
  } else {
    state.interval = 4;
  }
  state.cursor = null;
  state.aligned = false;
  renderAll();
  if (real && report.metrics.max_error_depth_ft !== null) {
    setCursor(nearestSample(report.metrics.max_error_depth_ft));
  }
}

async function loadWell() {
  const id = $('#well').value;
  const suffix = taskSuffix(id);
  const method = state.report?.candidate.method === 'grid-filtered-v1' ? 1 : 0;
  const next = await Promise.all(
    ['scan-only', 'grid-filtered'].map(async stem => {
      const file = await fetch(`/static/${stem}${suffix}.las`);
      if (!file.ok) throw new Error('Missing scan candidate');
      return fetchReport('/api/audit' + taskQuery(id), {
        method: 'POST',
        body: await file.blob(),
      });
    })
  );
  pair = next;
  displayReport(pair[method]);
}

function renderAll() {
  const { report } = state;
  const src = $('#source-line');
  src.replaceChildren();
  const info = methodInfo(report);
  if (report.candidate.synthetic) {
    const strong = document.createElement('strong');
    strong.textContent = 'Synthetic candidate';
    src.append(
      strong,
      document.createTextNode(
        ' — generated from the reference to test the audit, not a tracer result.'
      )
    );
  } else if (info) {
    src.textContent = info.source;
  } else {
    src.textContent = 'Uploaded LAS candidate scored against the hidden reference.';
  }
  document.querySelectorAll('.case-btn').forEach(b =>
    b.setAttribute('aria-pressed', String(b.dataset.case === state.case))
  );
  const download = report.candidate.download;
  $('#download-las').hidden = !(report.candidate.case || download);
  const demoCandidate = window.INKWELL_DEMO && report.candidate.case
    ? `/static/synthetic/${report.candidate.case}${taskSuffix(report.task.task_id)}.las`
    : null;
  $('#download-las').href = download
    ? download
    : demoCandidate
      ? demoCandidate
      : `/api/candidate/${report.candidate.case}` +
        taskQuery(report.task.task_id);
  $('#error').hidden = true;
  clearReadout();
  renderComparison();
  renderIntervals();
  renderInspector();
  renderPlot();
  renderBandDetail();
  renderQueue();
  renderTriage();
  renderBeforeAfter();
  $('#provenance').textContent =
    `${report.task.provenance.attribution}. ${report.task.notes}`;
  $('#export').disabled = false;
  $('#acceptance').disabled = false;
  updateEvidenceActions();
}

function showError(err) {
  const e = $('#error');
  e.textContent = String(err.message || err);
  e.hidden = false;
  $('#export').disabled = !state.report;
}

function currentTaskId() {
  return state.report?.task.task_id ?? $('#well').value;
}

function updateEvidenceActions() {
  const button = $('#copy-finding');
  if (!button) return;
  const receipt = $('#save-receipt');
  const request = $('#copy-request');
  if (!state.report) {
    button.disabled = true;
    if (receipt) receipt.disabled = true;
    if (request) request.disabled = true;
    return;
  }
  const replayable = Boolean(
    state.report.candidate.method || state.report.candidate.case
  );
  if (state.aligned) {
    button.disabled = true;
    button.title =
      'Alignment preview is display-only; return to original depths for evidence actions.';
    if (receipt) {
      receipt.disabled = true;
      receipt.title = 'Alignment preview is display-only; return to original depths.';
    }
    if (request) {
      request.disabled = true;
      request.title = 'Alignment preview is display-only; return to original depths.';
    }
    return;
  }
  if (receipt) {
    receipt.disabled = false;
    receipt.title = replayable
      ? 'Download a local discrepancy receipt image for the selected depth.'
      : 'Download a local evidence receipt (uploaded candidate; not a public finding).';
  }
  if (request) {
    request.disabled = false;
    request.title = 'Copy a supplier return request for the selected depth.';
  }
  if (!replayable) {
    button.disabled = true;
    button.textContent = 'Copy finding link';
    button.title =
      'Uploaded candidates are not part of the public replay; use Export JSON or the local receipt instead.';
    return;
  }
  button.disabled = false;
  button.title =
    'Copy a permalink to this well, method/case and original depth.';
}

function renderBeforeAfter() {
  const panel = $('#beforeafter-panel');
  const mount = $('#compare-mount');
  if (!panel || !mount || !window.InkwellCompare) return;
  if (
    !state.report?.candidate?.method ||
    !Array.isArray(pair) ||
    pair.length < 2
  ) {
    panel.hidden = true;
    state.compare = null;
    return;
  }
  const [base, filtered] = pair;
  if (
    !base?.candidate?.method ||
    !filtered?.candidate?.method ||
    base.task.task_id !== filtered.task.task_id
  ) {
    panel.hidden = true;
    state.compare = null;
    return;
  }
  const depths = base.samples.map(row => row[0]);
  const reference = base.samples.map(row => row[1]);
  const leftValues = base.samples.map(row => row[2]);
  const rightValues = filtered.samples.map(row => row[2]);
  const track = base.task.track;
  const scan = base.scan;
  const span = Math.max(
    50,
    Math.min(
      100,
      Math.round(
        (420 * (base.task.depth_stop_ft - base.task.depth_start_ft)) /
          (track.depth_anchors.at(-1)[1] - track.depth_anchors[0][1])
      )
    )
  );
  const focus = currentFinding()?.depth ?? base.task.depth_start_ft;
  panel.hidden = false;
  state.compare = window.InkwellCompare.render(mount, {
    depths,
    reference,
    track,
    scan,
    focusDepth: focus,
    span,
    tolerance: state.report.tolerance_gapi,
    benchmarkLabel: 'fixed ±12.5 GAPI benchmark',
    left: {
      label: 'Scan baseline',
      values: leftValues,
      countText: `${base.metrics.delivered_samples.toLocaleString('en-US')} / ${base.metrics.samples.toLocaleString('en-US')} within ±12.5 GAPI`,
    },
    right: {
      label: 'Grid filtered',
      values: rightValues,
      countText: `${filtered.metrics.delivered_samples.toLocaleString('en-US')} / ${filtered.metrics.samples.toLocaleString('en-US')} within ±12.5 GAPI`,
    },
  });
}

function currentFinding() {
  const report = state.report;
  if (!report) return null;
  if (state.cursor !== null && report.samples[state.cursor]) {
    return {
      depth: report.samples[state.cursor][0],
      index: state.cursor,
      band: report.windows[state.interval],
    };
  }
  const band = report.windows[state.interval];
  let depth = band?.focus?.depth_ft;
  if (depth == null && band) depth = band.start;
  if (depth == null) depth = report.task.depth_start_ft;
  return { depth, index: nearestSample(depth), band };
}

function findingDepth() {
  return currentFinding()?.depth ?? null;
}

async function saveReceipt() {
  if (!state.report || !window.InkwellReceipt) return;
  const button = $('#save-receipt');
  const original = button.textContent;
  try {
    await window.InkwellReceipt.download(state.report, findingDepth());
    button.textContent = 'Receipt saved';
  } catch {
    button.textContent = 'Receipt failed';
  }
  setTimeout(() => { button.textContent = original; }, 1800);
}

async function copyRequest() {
  if (!state.report || !window.InkwellReceipt) return;
  const button = $('#copy-request');
  const original = button.textContent;
  try {
    await navigator.clipboard.writeText(
      window.InkwellReceipt.requestText(state.report, findingDepth())
    );
    button.textContent = 'Request copied';
  } catch {
    button.textContent = 'Copy failed';
  }
  setTimeout(() => { button.textContent = original; }, 1800);
}

function findingLink() {
  const { report } = state;
  const wellMap = {
    'wvges-4700100668-gr': '668',
    'wvges-4700101200-gr': '1200',
    'wvges-4700101200-gr-deep': 'deep',
  };
  const params = new URLSearchParams();
  params.set('well', wellMap[report.task.task_id] || report.task.task_id);
  const finding = currentFinding();
  if (finding) params.set('depth', String(finding.depth));
  if (report.candidate.case) params.set('case', report.candidate.case);
  else if (report.candidate.method === 'grid-filtered-v1') params.set('method', 'filtered');
  else if (report.candidate.method === 'rightmost-ink-v1') params.set('method', 'baseline');
  const base = window.INKWELL_DEMO ? '/audit/' : '/';
  return `${window.location.origin}${base}?${params.toString()}`;
}

async function copyFinding() {
  const button = $('#copy-finding');
  const original = button.textContent;
  try {
    await navigator.clipboard.writeText(findingLink());
    button.textContent = 'Link copied';
  } catch {
    button.textContent = 'Copy failed';
  }
  setTimeout(() => { button.textContent = original; }, 1800);
}

function selectCase(caseName) {
  const q = taskQuery(currentTaskId());
  runLoad(async () => {
    displayReport(await fetchReport(`/api/audit/${caseName}` + q));
  });
}

function inspectWorst() {
  const { metrics, windows } = state.report;
  const z = metrics.max_error_depth_ft;
  if (z == null) return;
  state.aligned = false;
  updateEvidenceActions();
  state.interval = Math.max(0, windows.findLastIndex(w => w.start <= z));
  state.cursor = null;
  renderIntervals();
  renderInspector();
  renderPlot();
  renderBandDetail();
  setCursor(nearestSample(z));
  $('#plot').focus({ preventScroll: true });
}

/* ---------- deep links ---------- */

const DEEP_WELLS = {
  '668': 'wvges-4700100668-gr',
  '4700100668': 'wvges-4700100668-gr',
  '1200': 'wvges-4700101200-gr',
  '4700101200': 'wvges-4700101200-gr',
  deep: 'wvges-4700101200-gr-deep',
  '2000': 'wvges-4700101200-gr-deep',
};

function readDeepLink() {
  const params = new URLSearchParams(window.location.search);
  const wellParam = params.get('well');
  let well = DEEP_WELLS[wellParam] || null;
  if (!well && wellParam) {
    const option = [...document.querySelectorAll('#well option')].find(
      item => item.value === wellParam
    );
    if (option) well = option.value;
  }
  if (well) $('#well').value = well;
  const depth = params.has('depth') ? Number(params.get('depth')) : null;
  return {
    well,
    depth: Number.isFinite(depth) ? depth : null,
    method: params.get('method'),
    case: params.get('case'),
  };
}

function focusDepth(depth) {
  if (!Number.isFinite(depth) || !state.report) return;
  const { report } = state;
  const z = Math.max(
    report.task.depth_start_ft,
    Math.min(report.task.depth_stop_ft, depth)
  );
  state.aligned = false;
  updateEvidenceActions();
  state.interval = Math.max(
    0,
    report.windows.findLastIndex(w => w.start <= z)
  );
  state.cursor = null;
  renderIntervals();
  renderPlot();
  renderBandDetail();
  setCursor(nearestSample(z));
  $('#plot').focus({ preventScroll: true });
}

/* ---------- acceptance brief ---------- */

function openBrief() {
  if (busy || !state.report) return;
  const { report } = state;
  const {
    task,
    candidate,
    metrics: m,
    windows,
    review_order: order,
  } = report;
  const brief = $('#brief');
  brief.replaceChildren();
  const add = (parent, tag, text) => {
    const el = document.createElement(tag);
    el.textContent = text;
    parent.appendChild(el);
    return el;
  };
  const count = n => n.toLocaleString('en-US');
  const name = c =>
    c.method === 'grid-filtered-v1'
      ? 'Grid filtered'
      : c.method === 'rightmost-ink-v1'
        ? 'Scan baseline'
        : c.synthetic
          ? `Synthetic · ${c.case || 'uploaded control'}`
          : 'Uploaded LAS';
  const band = w => `${w.start}–${w.stop} ft`;
  const missing = windows
    .filter(w => w.missing)
    .sort((a, b) => b.missing - a.missing)[0];

  add(
    brief,
    'p',
    `INKWELL / GR    ·    ${task.task_id}    ·    ` +
      `${task.depth_start_ft}–${task.depth_stop_ft} ft`
  ).className = 'mono';
  add(brief, 'h2', 'Digitization acceptance report').id = 'report-title';
  add(
    brief,
    'h3',
    `${name(candidate)} · ` +
      (order.length ? 'Review requested' : 'No discrepancies at this tolerance')
  );
  add(
    brief,
    'p',
    `${count(m.delivered_samples)} of ${count(m.samples)} within ` +
      `±${report.tolerance_gapi} GAPI. ` +
      `${count(m.outside_5pct_samples)} outside tolerance; ` +
      `${count(m.missing_samples)} missing. Original depths only. ` +
      'Not an automatic approval.'
  );

  const rows = [...pair];
  if (!candidate.method) rows.push(report);
  const table = document.createElement('table');
  table.className = 'handoff-table';
  const head = document.createElement('tr');
  for (const h of ['Method', 'Delivered', 'Missing', 'Outside', 'MAE (GAPI)'])
    add(head, 'th', h);
  table.appendChild(head);
  for (const r of rows) {
    const tr = document.createElement('tr');
    const active = r.candidate.sha256 === candidate.sha256;
    if (active) tr.className = 'active';
    add(tr, 'td', (active ? '* ' : '') + name(r.candidate));
    add(
      tr,
      'td',
      `${count(r.metrics.delivered_samples)} / ${count(r.metrics.samples)}`
    );
    add(tr, 'td', count(r.metrics.missing_samples));
    add(tr, 'td', count(r.metrics.outside_5pct_samples));
    add(tr, 'td', r.metrics.mae === null ? '—' : r.metrics.mae.toFixed(2));
    table.appendChild(tr);
  }
  brief.appendChild(table);

  if (order.length) {
    add(brief, 'h3', 'Review first · most flagged bands');
    for (const i of order.slice(0, 2)) {
      const w = windows[i];
      const f = w.focus;
      add(
        brief,
        'p',
        `${band(w)} · ${w.flagged} flagged ` +
          `(${w.missing} missing, ${w.outside_5pct} outside tolerance). ` +
          (f
            ? `Inspect ${f.depth_ft} ft — ` +
              (f.candidate_gapi === null
                ? `reference ${f.reference_gapi} GAPI, candidate missing`
                : `reference ${f.reference_gapi} GAPI vs candidate ` +
                  `${f.candidate_gapi} GAPI`)
            : 'No single depth to inspect.')
      );
    }

    add(brief, 'h3', 'Return to digitizer');
    if (missing)
      add(
        brief,
        'p',
        `Supply or explain all ${count(m.missing_samples)} missing readings. ` +
          `Start with ${band(missing)} (${count(missing.missing)} missing).`
      );
    if (m.max_error_depth_ft !== null && m.outside_5pct_samples > 0) {
      const s = report.samples.find(
        row => row[0] === m.max_error_depth_ft
      );
      add(
        brief,
        'p',
        `Inspect ${m.max_error_depth_ft} ft — reference ${s[1]} GAPI vs ` +
          `candidate ${s[2]} GAPI.`
      );
    }
    add(
      brief,
      'p',
      `Selected band ${band(windows[state.interval])}.` +
        (m.reference_offscale_samples
          ? ` ${m.reference_offscale_samples} reference readings sit beyond ` +
            'the printed scale; they remain in the comparison.'
          : '')
    );
  } else {
    add(brief, 'p', 'No return requested at this tolerance.');
  }

  const tri = report.triage;
  let advisory =
    'Visual second opinion was not run for this file. Deterministic metrics ' +
    'alone decide this report.';
  if (tri && tri.status === 'invalid') {
    advisory = 'Visual second opinion withheld · receipt mismatch.';
  } else if (tri && tri.status === 'attached') {
    const pick = r =>
      r.supports === 'uncertain' ? 'abstained' : `favored the ${r.supports}`;
    advisory =
      `Nexus at ${tri.review.depth_ft} ft: original ${pick(tri.review)}; ` +
      `synthetic mirror ${pick(tri.mirror)}. Advisory only; scores are unchanged.`;
  }
  add(brief, 'p', advisory).className = 'handoff-advisory';

  add(
    brief,
    'p',
    `Candidate SHA-256 ${candidate.sha256}. ` +
      'Scan and reference courtesy of the West Virginia Geological and ' +
      'Economic Survey. ±12.5 GAPI is an example tolerance; the ' +
      'scan/LAS registration is approximate. The reference is a published ' +
      'log, not guaranteed ground truth.'
  ).className = 'handoff-foot mono';

  $('#handoff').showModal();
}

/* ---------- export ---------- */

function exportReport() {
  const { report } = state;
  const win = report.windows[state.interval];
  const out = {
    schema_version: 1,
    generated_by: 'inkwell web audit',
    sample_columns: ['depth_ft', 'reference_gapi', 'candidate_gapi'],
    active_interval_ft: [win.start, win.stop],
    interval_bar_definition: BAR_DEF,
    delivered_definition: DELIVERED_DEF,
    comparison: pair.map(({ candidate, metrics, task }) => ({
      candidate,
      metrics,
      task_id: task.task_id,
    })),
    response: report,
  };
  const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  const suffix =
    report.candidate.case ||
    (report.candidate.method === 'grid-filtered-v1'
      ? 'grid-filtered'
      : report.candidate.method === 'rightmost-ink-v1'
        ? 'baseline'
        : 'upload');
  a.href = URL.createObjectURL(blob);
  a.download = `inkwell-audit-${report.task.task_id}-${suffix}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/* ---------- boot ---------- */

function boot() {
  if (window.INKWELL_DEMO) {
    const upload = document.querySelector('.upload');
    if (upload) upload.hidden = true;
  }
  const buttons = $('#case-buttons');
  for (const c of CASES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'case-btn';
    b.dataset.case = c;
    b.textContent = CASE_LABEL[c];
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => selectCase(c));
    buttons.appendChild(b);
  }

  const legend = $('#legend');
  for (const [key, label, swatch] of [
    ['cand', 'candidate', 'cand'],
    ['ref', 'reference', 'ref'],
    ['scan', 'scan', 'scan'],
  ]) {
    const lab = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = true;
    box.addEventListener('change', () => {
      state.show[key] = box.checked;
      if (state.report) renderPlot();
    });
    const sw = document.createElement('span');
    sw.className = `swatch ${swatch}`;
    lab.append(box, sw, document.createTextNode(label));
    legend.appendChild(lab);
  }

  const plot = $('#plot');
  for (const evName of ['pointermove', 'pointerdown']) {
    plot.addEventListener(evName, ev => {
      if (state.report) cursorFromEvent(ev);
    });
  }
  plot.addEventListener('keydown', ev => {
    if (!state.report) return;
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 10, ArrowUp: -10 }[ev.key];
    if (step === undefined) return;
    ev.preventDefault();
    const [topZ, botZ] = visibleRange();
    const mid = nearestSample((topZ + botZ) / 2);
    setCursor((state.cursor ?? mid) + step);
  });

  $('#align').addEventListener('click', () => {
    state.aligned = !state.aligned;
    renderInspector();
    renderPlot();
    updateEvidenceActions();
    if (state.cursor !== null) setCursor(state.cursor);
  });

  $('#upload').addEventListener('change', ev => {
    const file = ev.target.files[0];
    if (!file) return;
    const q = taskQuery(currentTaskId());
    runLoad(async () => {
      displayReport(
        await fetchReport('/api/audit' + q, { method: 'POST', body: file })
      );
    });
    ev.target.value = '';
  });

  $('#export').addEventListener('click', exportReport);
  $('#copy-finding').addEventListener('click', copyFinding);
  $('#save-receipt').addEventListener('click', saveReceipt);
  $('#copy-request').addEventListener('click', copyRequest);
  $('#acceptance').addEventListener('click', openBrief);
  $('#close-report').addEventListener('click', () => $('#handoff').close());
  $('#print-report').addEventListener('click', () => window.print());
  $('#baseline').addEventListener('click', () => {
    if (!busy && pair[0]) displayReport(pair[0]);
  });
  $('#filtered').addEventListener('click', () => {
    if (!busy && pair[1]) displayReport(pair[1]);
  });
  $('#worst').addEventListener('click', inspectWorst);
  $('#well').addEventListener('change', () => runLoad(loadWell));

  const deep = readDeepLink();
  runLoad(async () => {
    await loadWell();
    if (deep.method === 'filtered' && pair[1]) displayReport(pair[1]);
    else if (deep.method === 'baseline' && pair[0]) displayReport(pair[0]);
    if (deep.case && CASES.includes(deep.case)) {
      const q = taskQuery(currentTaskId());
      displayReport(await fetchReport(`/api/audit/${deep.case}` + q));
    }
    if (deep.depth !== null) focusDepth(deep.depth);
  });
}

document.addEventListener('DOMContentLoaded', boot);
