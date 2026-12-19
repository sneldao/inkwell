'use strict';

// Browser-native evidence cards rendered from the frozen public evidence.
// No server-side image generation and no network calls beyond same-origin assets.
(() => {
  const FORMATS = {
    landscape: { width: 1200, height: 630, label: 'Landscape · 1200 × 630' },
    portrait: { width: 1080, height: 1350, label: 'Portrait · 1080 × 1350' },
    story: { width: 1080, height: 1920, label: 'Story · 1080 × 1920' },
  };
  const C = {
    teal: '#0f3d3b',
    deep: '#0a2c2b',
    paper: '#f6f1e3',
    amber: '#e8b04b',
    mint: '#7fd1c8',
    soft: '#a8c5c0',
  };
  const SERIF = 'Georgia, "Times New Roman", serif';
  const SANS = '"Avenir Next", "Helvetica Neue", Arial, sans-serif';
  const MONO = 'Menlo, "SF Mono", Consolas, monospace';

  const loadImage = src =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Could not load card image: ${src}`));
      img.src = src;
    });

  function wrap(ctx, text, maxWidth) {
    const words = text.split(/\s+/);
    const lines = [];
    let line = '';
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > maxWidth && line) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  function drawLines(ctx, lines, x, y, lineHeight) {
    lines.forEach((line, i) => ctx.fillText(line, x, y + i * lineHeight));
    return y + lines.length * lineHeight;
  }

  function rounded(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function modeOf(width, height) {
    const ratio = height / width;
    return ratio > 1.6 ? 'story' : ratio > 1.2 ? 'portrait' : 'landscape';
  }

  // Width-based header metrics; returns the conservative bottom of the header
  // region so titles never collide with the wordmark or metadata line.
  function header(ctx, width, height, meta) {
    const pad = width * 0.06;
    const top = width * 0.05;
    const brandSize = Math.round(width * 0.03);
    const metaSize = Math.round(width * 0.018);
    ctx.fillStyle = C.amber;
    ctx.fillRect(pad, top, 6, brandSize * 1.15);
    ctx.fillStyle = C.paper;
    ctx.font = `700 ${brandSize}px ${SANS}`;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('Persidian  /  Inkwell', pad + 20, top + brandSize);
    let stacked = false;
    if (meta) {
      ctx.font = `${metaSize}px ${MONO}`;
      const brandWidth = ctx.measureText('Persidian  /  Inkwell').width;
      const metaWidth = ctx.measureText(meta).width;
      const right = width - pad;
      ctx.fillStyle = C.mint;
      if (brandWidth + metaWidth + width * 0.08 < right - pad) {
        ctx.textAlign = 'right';
        ctx.fillText(meta, right, top + brandSize * 0.8);
        ctx.textAlign = 'left';
      } else {
        ctx.textAlign = 'left';
        ctx.fillText(meta, pad + 20, top + brandSize + metaSize * 1.35);
        stacked = true;
      }
    }
    return top + brandSize * 1.15 + (stacked ? metaSize * 1.6 : 0);
  }

  function footer(ctx, width, height, left, right) {
    const pad = width * 0.06;
    const y = height - width * 0.04;
    ctx.fillStyle = C.mint;
    ctx.font = `${Math.round(width * 0.019)}px ${MONO}`;
    ctx.fillText(left, pad, y);
    ctx.fillStyle = C.soft;
    ctx.font = `${Math.round(width * 0.014)}px ${SANS}`;
    ctx.textAlign = 'right';
    ctx.fillText(right, width - pad, y);
    ctx.textAlign = 'left';
  }

  function badge(ctx, x, y, r, letter) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = C.amber;
    ctx.fill();
    ctx.fillStyle = C.deep;
    ctx.font = `700 ${Math.round(r * 1.25)}px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(letter, x, y + 1);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  function imagePanel(ctx, image, x, y, w, h) {
    ctx.fillStyle = '#ffffff';
    rounded(ctx, x - 8, y - 8, w + 16, h + 16, 6);
    ctx.fill();
    if (image) ctx.drawImage(image, x, y, w, h);
  }

  function proportionalBar(ctx, x, y, w, h, fraction, color) {
    ctx.fillStyle = C.deep;
    rounded(ctx, x, y, w, h, h / 2);
    ctx.fill();
    const clamped = Math.min(1, Math.max(0, fraction));
    const filled = w * clamped;
    if (filled <= 0) return;
    ctx.fillStyle = color;
    if (filled > h) {
      rounded(ctx, x, y, filled, h, h / 2);
      ctx.fill();
    } else {
      // Preserve proportional width for tiny values instead of forcing a blob.
      ctx.fillRect(x, y, Math.max(0.5, filled), h);
    }
  }

  function gapStrip(ctx, x, y, w, h, data) {
    const start = Number(data.depthStart ?? 1400);
    const stop = Number(data.depthStop ?? 1900);
    const gStart = Number(data.gapStart ?? 1575);
    const gStop = Number(data.gapStop ?? 1600);
    const span = stop - start;
    ctx.fillStyle = C.deep;
    rounded(ctx, x, y, w, h, h / 2);
    ctx.fill();
    ctx.fillStyle = C.mint;
    rounded(ctx, x, y, w, h, h / 2);
    ctx.fill();
    const gx = x + (w * (gStart - start)) / span;
    const gw = Math.max(2, (w * (gStop - gStart)) / span);
    ctx.fillStyle = C.amber;
    ctx.fillRect(gx, y - 2, gw, h + 4);
    ctx.fillStyle = C.soft;
    ctx.font = `${Math.round(w * 0.032)}px ${MONO}`;
    ctx.fillText(`${start} ft`, x, y + h + w * 0.035);
    ctx.textAlign = 'right';
    ctx.fillText(`${stop} ft`, x + w, y + h + w * 0.035);
    ctx.textAlign = 'center';
    ctx.fillStyle = C.amber;
    ctx.fillText(
      `missing ${Number(data.missingFeet ?? 25).toFixed(0)} ft`,
      gx + gw / 2,
      y - w * 0.015
    );
    ctx.textAlign = 'left';
  }

  async function renderTrace(ctx, width, height, data, image) {
    const pad = width * 0.06;
    const mode = modeOf(width, height);
    const challenge = data.variant === 'challenge';
    const headerBottom = header(ctx, width, height, `WELL LOG QC  /  ${data.depth} FT`);
    const titleSize = Math.round(width * (mode === 'landscape' ? 0.05 : 0.066));
    const titleLines =
      mode === 'landscape'
        ? ['Which trace would you trust?']
        : ['Which trace', 'would you trust?'];
    const lineH = width * (mode === 'landscape' ? 0.062 : 0.076);
    const titleY = Math.max(
      height * (mode === 'landscape' ? 0.17 : 0.14),
      headerBottom + titleSize * 1.05
    );
    ctx.fillStyle = C.paper;
    ctx.font = `700 ${titleSize}px ${SERIF}`;
    const titleBottom = drawLines(ctx, titleLines, pad, titleY, lineH);

    const bottomLimit = height * (challenge ? 0.78 : mode === 'landscape' ? 0.58 : 0.52);
    const imgTop = titleBottom + height * (mode === 'landscape' ? 0.02 : 0.03);
    const maxH = Math.max(80, bottomLimit - imgTop);
    const targetH = height * (challenge ? (mode === 'landscape' ? 0.42 : 0.34) : mode === 'landscape' ? 0.31 : 0.28);
    let imgH = Math.min(targetH, maxH);
    let imgW = Math.min(width - pad * 2, imgH * 2);
    imgH = imgW / 2;
    if (mode === 'landscape' && !challenge) imgW = Math.min(imgW, width * 0.42);
    imgH = imgW / 2;
    const imgX = (width - imgW) / 2;
    imagePanel(ctx, image, imgX, imgTop, imgW, imgH);
    const imgMid = imgTop + imgH / 2;
    const r = Math.round(width * (mode === 'landscape' ? 0.032 : 0.028));
    const bx = pad + r;
    const rx = width - pad - r;
    ctx.strokeStyle = C.amber;
    ctx.lineWidth = Math.max(2, width * 0.003);
    ctx.beginPath();
    ctx.moveTo(bx + r, imgMid);
    ctx.lineTo(imgX - 8, imgMid);
    ctx.moveTo(rx - r, imgMid);
    ctx.lineTo(imgX + imgW + 8, imgMid);
    ctx.stroke();
    badge(ctx, bx, imgMid, r, 'A');
    badge(ctx, rx, imgMid, r, 'B');

    if (challenge) {
      const ctaY = height * (mode === 'landscape' ? 0.84 : 0.85);
      ctx.fillStyle = C.paper;
      ctx.font = `700 ${Math.round(width * (mode === 'landscape' ? 0.028 : 0.036))}px ${SERIF}`;
      ctx.fillText('What would you choose?', pad, ctaY);
      ctx.fillStyle = C.soft;
      ctx.font = `${Math.round(width * 0.017)}px ${MONO}`;
      ctx.fillText(
        'Real scan  ·  No signup  ·  30 seconds',
        pad,
        ctaY + width * 0.025
      );
      footer(
        ctx,
        width,
        height,
        'inkwell.persidian.com/challenge/trace',
        `WVGES  ·  ${data.depth} ft  ·  Gamma ray`
      );
      return;
    }

    const rowY = Math.max(
      imgTop + imgH + height * 0.045,
      height * (mode === 'landscape' ? 0.63 : 0.63)
    );
    const valueY = rowY + width * 0.042;
    const colW = (width - pad * 2) / 3;
    [
      ['MY PICK', data.choice],
      ['NEXUS', data.nexus],
      ['REFERENCE', data.reference],
    ].forEach(([label, value], i) => {
      const x = pad + colW * i + colW / 2;
      ctx.textAlign = 'center';
      ctx.fillStyle = C.soft;
      ctx.font = `${Math.round(width * 0.016)}px ${MONO}`;
      ctx.fillText(label, x, rowY);
      ctx.fillStyle = C.paper;
      ctx.font = `700 ${Math.round(width * 0.04)}px ${SERIF}`;
      ctx.fillText(value, x, valueY);
      ctx.textAlign = 'left';
    });
    ctx.fillStyle = C.amber;
    ctx.font = `700 ${Math.round(width * (mode === 'landscape' ? 0.021 : 0.028))}px ${SERIF}`;
    const msgY = valueY + height * 0.075;
    drawLines(ctx, wrap(ctx, data.message, width - pad * 2), pad, msgY, width * 0.032);
    const ctaY = height * (mode === 'landscape' ? 0.875 : 0.85);
    ctx.fillStyle = C.paper;
    ctx.font = `700 ${Math.round(width * (mode === 'landscape' ? 0.026 : 0.036))}px ${SERIF}`;
    ctx.fillText('What would you choose?', pad, ctaY);
    footer(
      ctx,
      width,
      height,
      'inkwell.persidian.com/challenge/trace',
      `WVGES  ·  ${data.depth} ft  ·  Gamma ray`
    );
  }

  function renderCoverage(ctx, width, height, data) {
    const pad = width * 0.06;
    const mode = modeOf(width, height);
    const challenge = data.variant === 'challenge';
    const headerBottom = header(ctx, width, height, 'THE COMPLETENESS TRAP  /  02');
    const titleSize = Math.round(width * (mode === 'landscape' ? 0.052 : 0.06));
    const titleLines = challenge
      ? mode === 'landscape'
        ? ['Would you buy the more complete file?']
        : ['Would you buy the', 'more complete file?']
      : mode === 'landscape'
        ? ['The completeness trap']
        : ['The completeness', 'trap'];
    const lineH = width * 0.068;
    const titleY = Math.max(
      height * (mode === 'landscape' ? 0.18 : 0.13),
      headerBottom + titleSize * 1.05
    );
    ctx.fillStyle = C.paper;
    ctx.font = `700 ${titleSize}px ${SERIF}`;
    const titleBottom = drawLines(ctx, titleLines, pad, titleY, lineH);

    const statSize = Math.round(width * (mode === 'landscape' ? 0.08 : 0.085));
    const statY = Math.max(
      titleBottom + statSize * 0.85,
      height * (mode === 'landscape' ? 0.3 : 0.27)
    );
    const leftX = pad;
    const rightX = width / 2 + width * 0.02;
    const leftValue = challenge
      ? `${data.coverageA.toFixed(2)}%`
      : `${data.coveragePct.toFixed(2)}%`;
    const rightValue = challenge
      ? `${data.coverageB.toFixed(2)}%`
      : `${data.withinPct.toFixed(2)}%`;
    const labelPrefix = challenge ? '' : `${data.candidateLabel || 'CANDIDATE'} · `;
    ctx.fillStyle = C.amber;
    ctx.font = `700 ${statSize}px ${SERIF}`;
    ctx.fillText(leftValue, leftX, statY);
    ctx.fillText(rightValue, rightX, statY);
    ctx.fillStyle = C.soft;
    ctx.font = `${Math.round(width * 0.017)}px ${MONO}`;
    ctx.fillText(
      challenge ? 'COVERAGE · CANDIDATE A' : `${labelPrefix}COMPLETE`,
      leftX,
      statY + width * 0.03
    );
    ctx.fillText(
      challenge ? 'COVERAGE · CANDIDATE B' : `${labelPrefix}WITHIN TOLERANCE`,
      rightX,
      statY + width * 0.03
    );

    const barX = pad;
    const barW = width - pad * 2;
    const barH = Math.max(14, Math.round(height * 0.017));
    const barY = statY + width * 0.055;
    const labelSize = Math.round(width * 0.017);
    if (challenge) {
      proportionalBar(ctx, barX, barY, barW, barH, data.coverageA / 100, C.mint);
      ctx.fillStyle = C.soft;
      ctx.font = `${labelSize}px ${MONO}`;
      const l1y = barY + barH + width * 0.026;
      ctx.fillText('Candidate A · more returned readings', barX, l1y);
      const bar2Y = l1y + width * 0.03;
      proportionalBar(ctx, barX, bar2Y, barW, barH, data.coverageB / 100, C.amber);
      const l2y = bar2Y + barH + width * 0.026;
      ctx.fillText('Candidate B · lower coverage', barX, l2y);
      ctx.fillStyle = C.paper;
      ctx.font = `700 ${Math.round(width * (mode === 'landscape' ? 0.026 : 0.034))}px ${SERIF}`;
      ctx.fillText('Which would you investigate?', pad, l2y + height * 0.065);
      ctx.fillStyle = C.amber;
      ctx.font = `700 ${Math.round(width * (mode === 'landscape' ? 0.024 : 0.03))}px ${SERIF}`;
      ctx.fillText('Is coverage enough to accept either?', pad, l2y + height * 0.125);
      footer(
        ctx,
        width,
        height,
        'inkwell.persidian.com/challenge/coverage',
        'Simulated supplier decision  ·  WVGES'
      );
      return;
    }
    proportionalBar(ctx, barX, barY, barW, barH, data.coveragePct / 100, C.mint);
    ctx.fillStyle = C.soft;
    ctx.font = `${labelSize}px ${MONO}`;
    const l1y = barY + barH + width * 0.026;
    ctx.fillText(
      `${Number(data.returned).toLocaleString('en-US')} readings returned`,
      barX,
      l1y
    );
    const bar2Y = l1y + width * 0.03;
    proportionalBar(ctx, barX, bar2Y, barW, barH, data.withinPct / 100, C.amber);
    const l2y = bar2Y + barH + width * 0.026;
    ctx.fillStyle = C.amber;
    ctx.fillText(
      data.takeaway || `Only ${Number(data.within).toLocaleString('en-US')} within tolerance`,
      barX,
      l2y
    );
    ctx.fillStyle = C.paper;
    ctx.font = `700 ${Math.round(width * (mode === 'landscape' ? 0.026 : 0.034))}px ${SERIF}`;
    ctx.fillText(
      'Would you have accepted this file?',
      pad,
      Math.min(l2y + height * 0.065, height * 0.82)
    );
    const label = data.exploratory
      ? `Exploratory ±${Number(data.tolerance).toFixed(1)} GAPI  ·  benchmark ±12.5`
      : 'Public WVGES example  ·  ±12.5 GAPI benchmark';
    footer(ctx, width, height, 'inkwell.persidian.com/challenge/coverage', label);
  }

  function renderGap(ctx, width, height, data) {
    const pad = width * 0.06;
    const mode = modeOf(width, height);
    const challenge = data.variant === 'challenge';
    const headerBottom = header(ctx, width, height, 'THE MISSING-DATA PARADOX  /  03');
    const titleSize = Math.round(width * (mode === 'landscape' ? 0.052 : 0.06));
    const titleLines = challenge
      ? mode === 'landscape'
        ? ['Would you accept this file?']
        : ['Would you accept', 'this file?']
      : mode === 'landscape'
        ? ['The missing-data paradox']
        : ['The missing-data', 'paradox'];
    const lineH = width * 0.068;
    const titleY = Math.max(
      height * (mode === 'landscape' ? 0.18 : 0.13),
      headerBottom + titleSize * 1.05
    );
    ctx.fillStyle = C.paper;
    ctx.font = `700 ${titleSize}px ${SERIF}`;
    const titleBottom = drawLines(ctx, titleLines, pad, titleY, lineH);

    const statSize = Math.round(width * (mode === 'landscape' ? 0.078 : 0.082));
    const statY = Math.max(
      titleBottom + statSize * 0.85,
      height * (mode === 'landscape' ? 0.3 : 0.27)
    );
    const leftX = pad;
    const rightX = width / 2 + width * 0.02;
    ctx.fillStyle = C.mint;
    ctx.font = `700 ${statSize}px ${SERIF}`;
    ctx.fillText(`${Number(data.mae).toFixed(2)} GAPI`, leftX, statY);
    ctx.fillText(
      challenge
        ? Number(data.pearsonR).toFixed(3)
        : `${Number(data.missingFeet).toFixed(0)} FEET`,
      rightX,
      statY
    );
    ctx.fillStyle = C.soft;
    ctx.font = `${Math.round(width * 0.018)}px ${MONO}`;
    ctx.fillText('AVERAGE ERROR', leftX, statY + width * 0.032);
    ctx.fillText(
      challenge ? 'CORRELATION' : 'MISSING DATA',
      rightX,
      statY + width * 0.032
    );

    const labelY = statY + width * 0.032;
    const nextY = labelY + height * (mode === 'landscape' ? 0.075 : 0.065);
    ctx.fillStyle = C.paper;
    ctx.font = `${Math.round(width * (mode === 'landscape' ? 0.024 : 0.03))}px ${SERIF}`;
    const lines = wrap(
      ctx,
      challenge
        ? 'Zero average error. Perfect correlation. Is that enough to accept a digitization?'
        : 'Accuracy only tells you about the readings that survived.',
      width - pad * 2
    );
    const textBottom = drawLines(ctx, lines, pad, nextY, width * 0.04);
    if (!challenge) {
      const stripY = textBottom + height * (mode === 'landscape' ? 0.035 : 0.045);
      gapStrip(ctx, pad, stripY, width - pad * 2, Math.max(10, height * 0.014), data);
    }

    ctx.fillStyle = C.amber;
    ctx.font = `700 ${Math.round(width * (mode === 'landscape' ? 0.026 : 0.034))}px ${SERIF}`;
    ctx.fillText(
      challenge ? 'Find the hidden gap' : 'Synthetic control  ·  Try the audit',
      pad,
      height * (mode === 'landscape' ? 0.86 : 0.82)
    );
    footer(
      ctx,
      width,
      height,
      'inkwell.persidian.com/challenge/gap',
      'Synthetic control  ·  WVGES'
    );
  }

  function renderReport(ctx, width, height, data, traceImage) {
    const pad = width * 0.06;
    const mode = modeOf(width, height);
    const headerBottom = header(ctx, width, height, 'YOUR FIELD REPORT  /  3 INVESTIGATIONS');
    const titleSize = Math.round(width * (mode === 'landscape' ? 0.056 : 0.064));
    const titleY = Math.max(
      height * (mode === 'landscape' ? 0.18 : 0.13),
      headerBottom + titleSize * 1.05
    );
    ctx.fillStyle = C.paper;
    ctx.font = `700 ${titleSize}px ${SERIF}`;
    ctx.fillText('Your field report', pad, titleY);
    ctx.fillStyle = C.amber;
    ctx.font = `${Math.round(width * 0.018)}px ${MONO}`;
    ctx.fillText('Three ways a measurement can mislead', pad, titleY + width * 0.035);

    const items = [
      ['01', 'Visual ambiguity', data.traceLine, 'trace'],
      ['02', 'Completeness', data.coverageLine, 'coverage'],
      ['03', 'Missing data', data.gapLine, 'gap'],
    ];
    const startY = titleY + height * (mode === 'landscape' ? 0.13 : 0.105);
    const step = height * (mode === 'landscape' ? 0.17 : 0.175);
    const thumbW = width * (mode === 'landscape' ? 0.11 : 0.19);
    const thumbH = thumbW * 0.56;
    items.forEach(([num, heading, text, kind], i) => {
      const y = startY + step * i;
      // Miniature evidence visual
      const tx = pad;
      const ty = y - thumbH * 0.55;
      ctx.fillStyle = '#ffffff';
      rounded(ctx, tx - 3, ty - 3, thumbW + 6, thumbH + 6, 4);
      ctx.fill();
      ctx.save();
      ctx.beginPath();
      ctx.rect(tx, ty, thumbW, thumbH);
      ctx.clip();
      if (kind === 'trace' && traceImage) {
        ctx.drawImage(traceImage, tx, ty, thumbW, thumbH);
        ctx.fillStyle = C.amber;
        ctx.beginPath();
        ctx.arc(tx + thumbW * 0.38, ty + thumbH * 0.52, 4, 0, Math.PI * 2);
        ctx.arc(tx + thumbW * 0.83, ty + thumbH * 0.52, 4, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === 'coverage') {
        ctx.fillStyle = C.teal;
        ctx.fillRect(tx, ty, thumbW, thumbH);
        proportionalBar(ctx, tx + 8, ty + thumbH * 0.3, thumbW - 16, 6, 0.984, C.mint);
        proportionalBar(ctx, tx + 8, ty + thumbH * 0.62, thumbW - 16, 6, 0.007, C.amber);
      } else {
        ctx.fillStyle = C.teal;
        ctx.fillRect(tx, ty, thumbW, thumbH);
        ctx.fillStyle = C.mint;
        ctx.fillRect(tx + 8, ty + thumbH * 0.5, thumbW - 16, 5);
        ctx.fillStyle = C.amber;
        ctx.fillRect(tx + thumbW * 0.55, ty + thumbH * 0.36, thumbW * 0.12, thumbH * 0.28);
      }
      ctx.restore();
      const textX = tx + thumbW + width * 0.03;
      ctx.fillStyle = C.amber;
      ctx.font = `700 ${Math.round(width * 0.022)}px ${MONO}`;
      ctx.fillText(num, textX, y);
      ctx.fillStyle = C.paper;
      ctx.font = `700 ${Math.round(width * (mode === 'landscape' ? 0.026 : 0.032))}px ${SERIF}`;
      ctx.fillText(heading, textX + width * 0.045, y);
      ctx.fillStyle = C.soft;
      ctx.font = `${Math.round(width * (mode === 'landscape' ? 0.018 : 0.023))}px ${SANS}`;
      const lines = wrap(ctx, text, width - pad - textX - width * 0.045);
      drawLines(ctx, lines, textX, y + width * 0.028, width * 0.028);
    });
    ctx.fillStyle = C.paper;
    ctx.font = `700 ${Math.round(width * (mode === 'landscape' ? 0.026 : 0.032))}px ${SERIF}`;
    ctx.fillText('Would you have noticed?', pad, height * (mode === 'landscape' ? 0.85 : 0.84));
    footer(
      ctx,
      width,
      height,
      'inkwell.persidian.com/audit/',
      'Exploration record  ·  Persidian / Inkwell  ·  WVGES'
    );
  }

  async function render(type, formatKey, data) {
    const format = FORMATS[formatKey] || FORMATS.landscape;
    const canvas = document.createElement('canvas');
    canvas.width = format.width;
    canvas.height = format.height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = C.teal;
    ctx.fillRect(0, 0, format.width, format.height);
    ctx.fillStyle = C.deep;
    ctx.fillRect(0, format.height * 0.86, format.width, format.height * 0.14);
    if (type === 'trace') {
      const image = data.image ? await loadImage(data.image) : null;
      await renderTrace(ctx, format.width, format.height, data, image);
    } else if (type === 'coverage') {
      renderCoverage(ctx, format.width, format.height, data);
    } else if (type === 'gap') {
      renderGap(ctx, format.width, format.height, data);
    } else if (type === 'report') {
      const traceImage = data.traceImage ? await loadImage(data.traceImage) : null;
      renderReport(ctx, format.width, format.height, data, traceImage);
    } else {
      throw new Error(`Unknown card type: ${type}`);
    }
    return canvas;
  }

  const toBlob = canvas =>
    new Promise(resolve => canvas.toBlob(blob => resolve(blob), 'image/png'));

  async function download(type, formatKey, data) {
    const canvas = await render(type, formatKey, data);
    const blob = await toBlob(canvas);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const format = FORMATS[formatKey] || FORMATS.landscape;
    link.href = url;
    link.download = `inkwell-${type}-${format.width}x${format.height}.png`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function share(type, formatKey, data, text, url) {
    const canvas = await render(type, formatKey, data);
    const blob = await toBlob(canvas);
    const format = FORMATS[formatKey] || FORMATS.landscape;
    const file = new File([blob], `inkwell-${type}-${format.width}x${format.height}.png`, {
      type: 'image/png',
    });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        files: [file],
        title: 'Inkwell',
        text: url ? `${text} ${url}` : text,
        url,
      });
      return true;
    }
    return false;
  }

  window.InkwellCards = { FORMATS, render, download, share, toBlob };
})();
