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

  function isSynthetic(report) {
    return Boolean(report.candidate.synthetic || report.candidate.case);
  }

  function isUploaded(report) {
    return !report.candidate.method && !report.candidate.case && !isSynthetic(report);
  }

  function syntheticDescription(report) {
    const descriptions = {
      control: 'Exact-reference synthetic control: an unperturbed copy of the reference; no defect was introduced.',
      shift: 'Synthetic depth-shift control: candidate readings were shifted relative to the reference.',
      inverted: 'Synthetic inverted control: candidate values were inverted across the printed scale.',
      noise: 'Synthetic noise control: seeded noise was added to reference readings.',
      gap: 'Synthetic gap control: a 25 ft interval was removed from the reference readings.',
      offscale: 'Synthetic off-scale control: a 10 ft interval was set beyond the printed scale.',
    };
    const key = report.candidate.case;
    if (key && descriptions[key]) return descriptions[key];
    return 'Synthetic control: generated from the reference to test the audit; not a supplier failure.';
  }

  function followUp(report, finding) {
    const track = report.task.track;
    const outside =
      finding.reference !== null &&
      finding.candidate !== null &&
      Math.abs(finding.candidate - finding.reference) > finding.tolerance;
    if (isSynthetic(report)) {
      if (report.candidate.case === 'control') {
        return 'No discrepancy is expected: this is an exact-reference control used to test the audit, not a supplier failure.';
      }
      return `${syntheticDescription(report)} This is a deliberately generated control, not a supplier failure.`;
    }
    if (finding.status === 'Missing candidate reading') {
      return 'Confirm whether the reading was intentionally omitted or lost during extraction.';
    }
    if (finding.status === 'Within example tolerance') {
      return 'Reading is within the example tolerance; no discrepancy to return at this depth.';
    }
    if (
      finding.reference !== null &&
      (finding.reference < track.scale_min || finding.reference > track.scale_max)
    ) {
      return 'The reference is beyond the printed scale; check scale limits, curve identity and the source reference.';
    }
    if (outside && report.candidate.method === 'rightmost-ink-v1') {
      return 'Check extraction against the printed grid and neighboring trace.';
    }
    const lag = report.metrics?.best_lag_depth;
    if (outside && lag !== null && lag !== undefined) {
      const before = report.metrics?.pearson_r;
      const after = report.metrics?.pearson_r_after_lag;
      const rText =
        before !== null && before !== undefined && after !== null && after !== undefined
          ? `Correlation changed from ${Number(before).toFixed(3)} to ${Number(after).toFixed(3)}.`
          : 'Correlation change was not available.';
      return `The best tested constant shift was ${lag >= 0 ? '+' : ''}${Number(lag).toFixed(2)} ft. ${rText} Check depth registration before interpreting this as an amplitude error.`;
    }
    if (finding.status === 'Outside tolerance') {
      return 'Compare the original scan, curve identity, calibration and digitized value before returning this reading.';
    }
    return 'Check the reference value at this depth.';
  }

  function headingFor(report, finding) {
    if (isSynthetic(report)) return 'SYNTHETIC CONTROL EVIDENCE';
    if (finding.status === 'Within example tolerance') return 'READING EVIDENCE';
    if (isUploaded(report)) return 'LOCAL READING EVIDENCE';
    return 'DISCREPANCY RECEIPT';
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
    const synthetic = isSynthetic(report);
    const uploaded = isUploaded(report);
    const within = finding.status === 'Within example tolerance';
    let heading = 'Supplier return request';
    if (synthetic) heading = 'Synthetic control explanation';
    else if (within && uploaded) heading = 'Local reading evidence note (uploaded candidate; within tolerance)';
    else if (within) heading = 'Reading evidence note (within tolerance)';
    else if (uploaded) heading = 'Local supplier return request (uploaded candidate — not a public finding)';
    const lines = [
      heading,
      `Well API ${report.task.task_id.match(/(\d{10})/)?.[1] || report.task.task_id}`,
      `Depth: ${finding.depth.toFixed(2)} ft`,
      `Reference: ${finding.reference === null ? '—' : finding.reference.toFixed(2)} GAPI (published reference log)`,
      `Candidate: ${finding.candidate === null ? 'missing' : `${finding.candidate.toFixed(2)} GAPI`}`,
      finding.reference !== null && finding.candidate !== null
        ? `Difference: ${Math.abs(finding.candidate - finding.reference).toFixed(2)} GAPI`
        : '',
      `Example tolerance: ±${finding.tolerance.toFixed(2)} GAPI`,
      `Status: ${finding.status}`,
      `Suggested follow-up: ${followUp(report, finding)}`,
      `Candidate provenance: ${
        synthetic
          ? syntheticDescription(report)
          : uploaded
            ? 'locally uploaded candidate'
            : 'Inkwell demo method on a public fixture'
      }`,
      'Reference provenance: published digital reference log, West Virginia Geological and Economic Survey.',
    ].filter(Boolean);
    if (synthetic) {
      lines.push('This is a synthetic control, not a supplier failure.');
    } else if (within) {
      lines.push('No correction request is made at this depth: the reading is within the example tolerance.');
    } else {
      lines.push('Note: this is an engineering discrepancy against an approximately registered reference, not a confirmed extraction error.');
    }
    lines.push(`Candidate SHA-256: ${report.candidate.sha256}`);
    if (uploaded) {
      lines.push('Do not share proprietary measurements; this receipt is local evidence only.');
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
    ctx.fillText(headingFor(report, findingAt(report, depth)), width - 60, 48);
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
    const synthetic = isSynthetic(report);
    const uploaded = isUploaded(report);
    if (synthetic) {
      ctx.fillStyle = AMBER;
      ctx.font = `700 15px ${SANS}`;
      const syntheticText = syntheticDescription(report);
      const syntheticLines = wrap(ctx, syntheticText, width - 120).slice(0, 2);
      syntheticLines.forEach((line, i) => ctx.fillText(line, 60, 148 + i * 19));
    } else if (uploaded) {
      ctx.fillStyle = '#a3362a';
      ctx.font = `700 16px ${SANS}`;
      ctx.fillText(
        'Uploaded candidate · local evidence only · not a public finding',
        60,
        154
      );
    } else {
      ctx.fillStyle = SOFT;
      ctx.font = `16px ${SANS}`;
      ctx.fillText(
        'Inkwell demo candidate (public fixture) · published reference log (WVGES)',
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
        const track2 = report.task.track;
        const offScale = value < track2.scale_min || value > track2.scale_max;
        const plotted = offScale
          ? value > track2.scale_max
            ? track2.scale_max
            : track2.scale_min
          : value;
        const [px, py] = point(finding.depth, plotted, track, scan);
        let x = imgX + px * scale;
        const y = imgY + (py - cropTop) * scale;
        if (y < imgY || y > imgY + imgH) return;
        if (offScale) {
          x = Math.max(imgX + 16, Math.min(imgX + imgW - 16, x));
          const direction = value > track2.scale_max ? 1 : -1;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x - 9 * direction, y - 10);
          ctx.lineTo(x - 9 * direction, y + 10);
          ctx.closePath();
          ctx.fillStyle = color;
          ctx.fill();
          ctx.font = `700 14px ${SANS}`;
          ctx.textAlign = direction > 0 ? 'right' : 'left';
          ctx.fillText(
            `${label}: ${value.toFixed(2)} · beyond printed scale`,
            direction > 0 ? x - 14 : x + 14,
            y - 16
          );
          ctx.textAlign = 'left';
          return;
        }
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
    const lines = wrap(ctx, followUp(report, finding), width - 120);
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
    ctx.font = `700 14px ${MONO}`;
    const linkText = replayable
      ? `Inspect this exact finding: ${linkFor(report, finding.depth)}`
      : 'Local uploaded candidate · use Export JSON for local evidence';
    wrap(ctx, linkText, width - 120)
      .slice(0, 2)
      .forEach((line, i) => ctx.fillText(line, 60, height - 62 + i * 18));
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
