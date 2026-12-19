'use strict';

// Local discrepancy receipt generated in the browser from the current audit
// report. No server-side image generation; uploaded candidates are marked local.
(() => {
  const SERIF = 'Georgia, "Times New Roman", serif';
  const SANS = '"Avenir Next", "Helvetica Neue", Arial, sans-serif';
  const MONO = 'Menlo, "SF Mono", Consolas, monospace';
  const PAPER = '#f6f1e3';
  const PAPER2 = '#efe8d5';
  const RULE = '#d8cfb6';
  const INK = '#1e1b14';
  const SOFT = '#55503f';
  const TEAL = '#0f3d3b';
  const ACCENT = '#12756e';
  const AMBER = '#b97f1f';
  const CAND = '#c1440e';

  const loadImage = src =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Could not load scan image'));
      img.src = src;
    });

  function wrap(ctx, text, maxWidth) {
    const words = String(text).split(/\s+/);
    const lines = [];
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (ctx.measureText(candidate).width > maxWidth && line) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  function depthToY(z, anchors) {
    let i = anchors.findIndex(([d], k) => k > 0 && d >= z);
    if (i < 0) i = anchors.length - 1;
    const [lo, y0] = anchors[i - 1];
    const [hi, y1] = anchors[i];
    return y0 + ((y1 - y0) * (z - lo)) / (hi - lo);
  }

  function point(z, v, track, scan) {
    const a = track.depth_anchors;
    let i = a.findIndex(([d], k) => k > 0 && d >= z);
    if (i < 0) i = a.length - 1;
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

  function findingAt(report, depth) {
    const rows = report.samples || [];
    let row = rows.find(item => Math.abs(item[0] - depth) < 1e-9);
    if (!row) {
      row = rows.reduce((best, item) =>
        Math.abs(item[0] - depth) < Math.abs(best[0] - depth) ? item : best
      );
    }
    const tolerance = report.tolerance_gapi;
    const [z, reference, candidate] = row;
    let status;
    if (reference === null) status = 'No reference value';
    else if (candidate === null) status = 'Missing candidate reading';
    else if (Math.abs(candidate - reference) <= tolerance) status = 'Within example tolerance';
    else status = 'Outside tolerance';
    return { depth: z, reference, candidate, tolerance, status };
  }

  function followUp(status) {
    if (status === 'Missing candidate reading') {
      return 'Request the missing reading at this depth and confirm whether the interval was left blank or lost during extraction.';
    }
    if (status === 'Outside tolerance') {
      return 'Check whether the extraction followed a printed grid line rather than the gamma-ray curve at this depth.';
    }
    if (status === 'Within example tolerance') {
      return 'Reading is within the example tolerance; no discrepancy to return at this depth.';
    }
    return 'Check the reference value at this depth.';
  }

  function linkFor(report, depth) {
    const wellMap = {
      'wvges-4700100668-gr': '668',
      'wvges-4700101200-gr': '1200',
      'wvges-4700101200-gr-deep': 'deep',
    };
    const params = new URLSearchParams();
    params.set('well', wellMap[report.task.task_id] || report.task.task_id);
    params.set('depth', String(depth));
    if (report.candidate.case) params.set('case', report.candidate.case);
    else if (report.candidate.method === 'grid-filtered-v1') params.set('method', 'filtered');
    else if (report.candidate.method === 'rightmost-ink-v1') params.set('method', 'baseline');
    const base = window.INKWELL_DEMO ? '/audit/' : '/';
    return `${window.location.origin}${base}?${params.toString()}`;
  }

  function requestText(report, depth) {
    const finding = findingAt(report, depth);
    const lines = [
      'Supplier return request',
      `Well API ${report.task.task_id.match(/(\d{10})/)?.[1] || report.task.task_id}`,
      `Depth: ${finding.depth.toFixed(2)} ft`,
      `Reference: ${finding.reference === null ? '—' : finding.reference.toFixed(2)} GAPI`,
      `Candidate: ${finding.candidate === null ? 'missing' : `${finding.candidate.toFixed(2)} GAPI`}`,
      finding.reference !== null && finding.candidate !== null
        ? `Difference: ${Math.abs(finding.candidate - finding.reference).toFixed(2)} GAPI`
        : '',
      `Example tolerance: ±${finding.tolerance.toFixed(2)} GAPI`,
      `Status: ${finding.status}`,
      `Suggested follow-up: ${followUp(finding.status)}`,
      `Candidate SHA-256: ${report.candidate.sha256}`,
      'Source: West Virginia Geological and Economic Survey (approximate scan registration).',
    ].filter(Boolean);
    if (!(report.candidate.method || report.candidate.case)) {
      lines.push('Local uploaded candidate: not a public finding. Do not share proprietary measurements.');
    }
    return lines.join('\n');
  }

  async function render(report, depth) {
    const width = 1200;
    const height = 920;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = PAPER2;
    ctx.fillRect(0, 0, width, 76);
    ctx.fillStyle = AMBER;
    ctx.fillRect(60, 24, 6, 34);
    ctx.fillStyle = TEAL;
    ctx.font = `700 28px ${SANS}`;
    ctx.fillText('Persidian  /  Inkwell', 78, 50);
    ctx.font = `18px ${MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText('DISCREPANCY RECEIPT', width - 60, 48);
    ctx.textAlign = 'left';
    ctx.strokeStyle = RULE;
    ctx.beginPath();
    ctx.moveTo(60, 76);
    ctx.lineTo(width - 60, 76);
    ctx.stroke();

    const finding = findingAt(report, depth);
    const api = report.task.task_id.match(/(\d{10})/)?.[1] || report.task.task_id;
    const replayable = Boolean(report.candidate.method || report.candidate.case);
    ctx.fillStyle = INK;
    ctx.font = `700 30px ${SERIF}`;
    ctx.fillText(`API ${api}`, 60, 126);
    ctx.textAlign = 'right';
    ctx.font = `700 30px ${MONO}`;
    ctx.fillText(`${finding.depth.toFixed(2)} FT`, width - 60, 126);
    ctx.textAlign = 'left';
    if (!replayable) {
      ctx.fillStyle = '#a3362a';
      ctx.font = `700 16px ${SANS}`;
      ctx.fillText(
        'Uploaded candidate · local evidence only · not a public finding',
        60,
        154
      );
    }

    // Scan excerpt with marked readings
    const scan = report.scan;
    const track = report.task.track;
    const imgX = 60;
    const imgY = 172;
    const imgW = width - 120;
    const cropH = 170;
    const scale = imgW / scan.width;
    const imgH = cropH * scale;
    const yCenter = depthToY(finding.depth, track.depth_anchors) - scan.y;
    const cropTop = Math.max(0, Math.min(scan.height - cropH, yCenter - cropH / 2));
    try {
      const image = await loadImage(scan.image);
      ctx.save();
      ctx.beginPath();
      ctx.rect(imgX, imgY, imgW, imgH);
      ctx.clip();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(imgX, imgY, imgW, imgH);
      ctx.drawImage(
        image,
        0,
        cropTop,
        scan.width,
        cropH,
        imgX,
        imgY,
        imgW,
        imgH
      );
      const mark = (value, color, label) => {
        if (value === null) return;
        const [px, py] = point(finding.depth, value, track, scan);
        const x = imgX + px * scale;
        const y = imgY + (py - cropTop) * scale;
        if (y < imgY || y > imgY + imgH) return;
        ctx.beginPath();
        ctx.arc(x, y, 11, 0, Math.PI * 2);
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.font = `700 15px ${SANS}`;
        ctx.fillText(label, x - 4, y - 16);
      };
      mark(finding.reference, ACCENT, 'REF');
      mark(finding.candidate, CAND, 'CAND');
      ctx.restore();
    } catch {
      ctx.fillStyle = PAPER2;
      ctx.fillRect(imgX, imgY, imgW, imgH);
      ctx.fillStyle = SOFT;
      ctx.font = `18px ${SANS}`;
      ctx.fillText('Scan excerpt unavailable', imgX + 20, imgY + 40);
    }
    ctx.strokeStyle = RULE;
    ctx.strokeRect(imgX, imgY, imgW, imgH);

    // Numeric columns
    const colY = imgY + imgH + 58;
    const cols = [
      ['REFERENCE', finding.reference === null ? '—' : finding.reference.toFixed(2), ACCENT],
      ['CANDIDATE', finding.candidate === null ? 'missing' : finding.candidate.toFixed(2), CAND],
      [
        'DIFFERENCE',
        finding.reference !== null && finding.candidate !== null
          ? Math.abs(finding.candidate - finding.reference).toFixed(2)
          : '—',
        AMBER,
      ],
    ];
    cols.forEach(([label, value, color], i) => {
      const x = 60 + i * ((width - 120) / 3);
      ctx.fillStyle = SOFT;
      ctx.font = `15px ${MONO}`;
      ctx.fillText(label, x, colY);
      ctx.fillStyle = color;
      ctx.font = `700 46px ${SERIF}`;
      ctx.fillText(value, x, colY + 50);
      ctx.fillStyle = SOFT;
      ctx.font = `15px ${MONO}`;
      ctx.fillText('GAPI', x, colY + 72);
    });

    const metaY = colY + 118;
    ctx.fillStyle = INK;
    ctx.font = `18px ${SANS}`;
    ctx.fillText(`Example tolerance: ±${finding.tolerance.toFixed(2)} GAPI`, 60, metaY);
    ctx.fillText(`Status: ${finding.status}`, 60, metaY + 30);
    ctx.fillText('Evidence: original depths', 60, metaY + 60);

    ctx.fillStyle = SOFT;
    ctx.font = `15px ${MONO}`;
    ctx.fillText('SUGGESTED FOLLOW-UP', 60, metaY + 104);
    ctx.fillStyle = INK;
    ctx.font = `19px ${SERIF}`;
    const lines = wrap(ctx, followUp(finding.status), width - 120);
    lines.slice(0, 2).forEach((line, i) => ctx.fillText(line, 60, metaY + 132 + i * 26));

    ctx.fillStyle = SOFT;
    ctx.font = `14px ${MONO}`;
    ctx.fillText(`Candidate SHA-256: ${report.candidate.sha256}`, 60, height - 108);
    ctx.fillText(
      'WVGES · Approximate scan registration · reference is a published log, not guaranteed ground truth',
      60,
      height - 84
    );
    ctx.fillStyle = replayable ? ACCENT : '#a3362a';
    ctx.font = `700 16px ${MONO}`;
    ctx.fillText(
      replayable
        ? `Inspect this exact finding: ${linkFor(report, finding.depth)}`
        : 'Local uploaded candidate · use Export JSON for local evidence',
      60,
      height - 52
    );
    return canvas;
  }

  async function download(report, depth) {
    const canvas = await render(report, depth);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `inkwell-receipt-${report.task.task_id}-${depth.toFixed(2)}ft.png`;
    link.click();
    URL.revokeObjectURL(url);
  }

  window.InkwellReceipt = { render, download, requestText, findingAt };
})();
