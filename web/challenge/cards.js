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
    if (meta) {
      ctx.font = `${metaSize}px ${MONO}`;
      const brandWidth = ctx.measureText('Persidian  /  Inkwell').width;
      const metaWidth = ctx.measureText(meta).width;
      const right = width - pad;
      ctx.fillStyle = C.mint;
      ctx.textAlign = 'right';
      if (brandWidth + metaWidth + width * 0.08 < right - pad) {
        ctx.fillText(meta, right, top + brandSize * 0.8);
      } else {
        ctx.textAlign = 'left';
        ctx.fillText(meta, pad + 20, top + brandSize + metaSize * 1.35);
      }
      ctx.textAlign = 'left';
    }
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

  async function renderTrace(ctx, width, height, data, image) {
    const pad = width * 0.06;
    const ratio = height / width;
    const mode = ratio > 1.6 ? 'story' : ratio > 1.2 ? 'portrait' : 'landscape';
    const challenge = data.variant === 'challenge';
    const layout = {
      landscape: {
        titleSize: 0.052, titleY: 0.17, lineH: 0.075,
        imgTop: challenge ? 0.27 : 0.255, imgH: challenge ? 0.43 : 0.33,
        rowY: 0.635, valueY: 0.705, msgY: 0.81, ctaY: 0.89, msgSize: 0.02,
      },
      portrait: {
        titleSize: 0.07, titleY: 0.145, lineH: 0.082,
        imgTop: 0.27, imgH: challenge ? 0.36 : 0.31,
        rowY: 0.63, valueY: 0.672, msgY: 0.77, ctaY: 0.855, msgSize: 0.03,
      },
      story: {
        titleSize: 0.07, titleY: 0.14, lineH: 0.082,
        imgTop: 0.27, imgH: challenge ? 0.36 : 0.32,
        rowY: 0.65, valueY: 0.69, msgY: 0.78, ctaY: 0.86, msgSize: 0.03,
      },
    }[mode];
    header(ctx, width, height, `WELL LOG QC  /  ${data.depth} FT`);
    ctx.fillStyle = C.paper;
    ctx.font = `700 ${Math.round(width * layout.titleSize)}px ${SERIF}`;
    const title =
      mode === 'landscape'
        ? ['Which trace would you trust?']
        : ['Which trace', 'would you trust?'];
    drawLines(ctx, title, pad, height * layout.titleY, width * layout.lineH);

    const imgTop = height * layout.imgTop;
    let imgW = Math.min(width - pad * 2, height * layout.imgH * 2);
    let imgH = imgW / 2;
    if (mode === 'landscape' && !challenge) imgW = imgH * 2;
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
      ctx.fillStyle = C.paper;
      ctx.font = `700 ${Math.round(width * (mode === 'landscape' ? 0.03 : 0.038))}px ${SERIF}`;
      ctx.fillText('What would you choose?', pad, height * layout.ctaY);
      ctx.fillStyle = C.soft;
      ctx.font = `${Math.round(width * 0.018)}px ${MONO}`;
      ctx.fillText('Real scan  ·  No signup  ·  30 seconds', pad, height * layout.ctaY + width * 0.032);
      footer(
        ctx,
        width,
        height,
        'inkwell.persidian.com/challenge/trace',
        `WVGES  ·  ${data.depth} ft  ·  Gamma ray`
      );
      return;
    }

    const rowY = height * layout.rowY;
    const cols = [
      ['MY PICK', data.choice],
      ['NEXUS', data.nexus],
      ['REFERENCE', data.reference],
    ];
    const colW = (width - pad * 2) / 3;
    cols.forEach(([label, value], i) => {
      const x = pad + colW * i + colW / 2;
      ctx.textAlign = 'center';
      ctx.fillStyle = C.soft;
      ctx.font = `${Math.round(width * 0.018)}px ${MONO}`;
      ctx.fillText(label, x, rowY);
      ctx.fillStyle = C.paper;
      ctx.font = `700 ${Math.round(width * 0.045)}px ${SERIF}`;
      ctx.fillText(value, x, height * layout.valueY);
      ctx.textAlign = 'left';
    });
    ctx.fillStyle = C.amber;
    ctx.font = `700 ${Math.round(width * layout.msgSize)}px ${SERIF}`;
    const msgLines = wrap(ctx, data.message, width - pad * 2);
    drawLines(ctx, msgLines, pad, height * layout.msgY, width * 0.036);
    ctx.fillStyle = C.paper;
    ctx.font = `700 ${Math.round(width * (mode === 'landscape' ? 0.03 : 0.038))}px ${SERIF}`;
    ctx.fillText('What would you choose?', pad, height * layout.ctaY);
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
    const ratio = height / width;
    const mode = ratio > 1.6 ? 'story' : ratio > 1.2 ? 'portrait' : 'landscape';
    const challenge = data.variant === 'challenge';
    header(ctx, width, height, 'THE COMPLETENESS TRAP  /  02');
    const titleSize = Math.round(width * (mode === 'landscape' ? 0.055 : 0.062));
    const titleY = height * (mode === 'landscape' ? 0.185 : 0.135);
    const lineH = width * 0.07;
    ctx.fillStyle = C.paper;
    ctx.font = `700 ${titleSize}px ${SERIF}`;
    const title = challenge
      ? mode === 'landscape'
        ? ['Would you buy the more complete file?']
        : ['Would you buy the', 'more complete file?']
      : mode === 'landscape'
        ? ['The completeness trap']
        : ['The completeness', 'trap'];
    const titleBottom = drawLines(ctx, title, pad, titleY, lineH);
    const statY = Math.max(titleBottom + height * 0.045, height * (mode === 'landscape' ? 0.33 : 0.29));
    const leftX = pad;
    const rightX = width / 2 + width * 0.02;
    const leftValue = challenge
      ? `${data.coverageA.toFixed(2)}%`
      : `${data.coveragePct.toFixed(2)}%`;
    const rightValue = challenge
      ? `${data.coverageB.toFixed(2)}%`
      : `${data.withinPct.toFixed(2)}%`;
    const statSize = Math.round(width * (mode === 'landscape' ? 0.085 : 0.09));
    ctx.fillStyle = C.amber;
    ctx.font = `700 ${statSize}px ${SERIF}`;
    ctx.fillText(leftValue, leftX, statY);
    ctx.fillText(rightValue, rightX, statY);
    ctx.fillStyle = C.soft;
    ctx.font = `${Math.round(width * 0.018)}px ${MONO}`;
    ctx.fillText(
      challenge ? 'COVERAGE · CANDIDATE A' : 'COMPLETE',
      leftX,
      statY + width * 0.032
    );
    ctx.fillText(
      challenge ? 'COVERAGE · CANDIDATE B' : 'WITHIN TOLERANCE',
      rightX,
      statY + width * 0.032
    );

    const barX = pad;
    const barW = width - pad * 2;
    const barH = Math.max(14, Math.round(height * 0.018));
    const barY = statY + height * (mode === 'landscape' ? 0.075 : 0.07);
    const drawBar = (y, fraction, color) => {
      ctx.fillStyle = C.deep;
      rounded(ctx, barX, y, barW, barH, barH / 2);
      ctx.fill();
      ctx.fillStyle = color;
      rounded(
        ctx,
        barX,
        y,
        Math.max(barH, barW * Math.min(1, Math.max(0, fraction))),
        barH,
        barH / 2
      );
      ctx.fill();
    };
    const labelSize = Math.round(width * 0.018);
    if (challenge) {
      drawBar(barY, data.coverageA / 100, C.mint);
      ctx.fillStyle = C.soft;
      ctx.font = `${labelSize}px ${MONO}`;
      const l1y = barY + barH + width * 0.027;
      ctx.fillText('Candidate A · more returned readings', barX, l1y);
      const bar2Y = l1y + width * 0.032;
      drawBar(bar2Y, data.coverageB / 100, C.amber);
      const l2y = bar2Y + barH + width * 0.027;
      ctx.fillText('Candidate B · lower coverage', barX, l2y);
      ctx.fillStyle = C.paper;
      ctx.font = `700 ${Math.round(width * (mode === 'landscape' ? 0.03 : 0.036))}px ${SERIF}`;
      ctx.fillText('Which would you investigate?', pad, l2y + height * 0.075);
      ctx.fillStyle = C.amber;
      ctx.font = `700 ${Math.round(width * (mode === 'landscape' ? 0.028 : 0.032))}px ${SERIF}`;
      ctx.fillText('Is coverage enough to accept either?', pad, l2y + height * 0.14);
      footer(
        ctx,
        width,
        height,
        'inkwell.persidian.com/challenge/coverage',
        'Simulated supplier decision  ·  WVGES'
      );
      return;
    }
    drawBar(barY, data.coveragePct / 100, C.mint);
    ctx.fillStyle = C.soft;
    ctx.font = `${labelSize}px ${MONO}`;
    const l1y = barY + barH + width * 0.027;
    ctx.fillText(
      `${Number(data.returned).toLocaleString('en-US')} readings returned`,
      barX,
      l1y
    );
    const bar2Y = l1y + width * 0.032;
    drawBar(bar2Y, data.withinPct / 100, C.amber);
    const l2y = bar2Y + barH + width * 0.027;
    ctx.fillStyle = C.amber;
    ctx.fillText(
      `Only ${Number(data.within).toLocaleString('en-US')} within tolerance`,
      barX,
      l2y
    );
    ctx.fillStyle = C.paper;
    ctx.font = `700 ${Math.round(width * (mode === 'landscape' ? 0.03 : 0.036))}px ${SERIF}`;
    ctx.fillText(
      'Would you have accepted this file?',
      pad,
      Math.min(l2y + height * 0.075, height * 0.82)
    );
    const label = data.exploratory
      ? `Exploratory ±${Number(data.tolerance).toFixed(1)} GAPI  ·  benchmark ±12.5`
      : 'Public WVGES example  ·  ±12.5 GAPI benchmark';
    footer(ctx, width, height, 'inkwell.persidian.com/challenge/coverage', label);
  }

  function renderGap(ctx, width, height, data) {
    const pad = width * 0.06;
    const ratio = height / width;
    const mode = ratio > 1.6 ? 'story' : ratio > 1.2 ? 'portrait' : 'landscape';
    const challenge = data.variant === 'challenge';
    header(ctx, width, height, 'THE MISSING-DATA PARADOX  /  03');
    ctx.fillStyle = C.paper;
    ctx.font = `700 ${Math.round(width * (mode === 'landscape' ? 0.06 : 0.068))}px ${SERIF}`;
    const title = challenge
      ? mode === 'landscape'
        ? ['Would you accept this file?']
        : ['Would you accept', 'this file?']
      : mode === 'landscape'
        ? ['The missing-data paradox']
        : ['The missing-data', 'paradox'];
    const titleY = height * (mode === 'landscape' ? 0.19 : 0.145);
    drawLines(ctx, title, pad, titleY, width * 0.078);

    const statY = height * (mode === 'landscape' ? 0.36 : 0.3);
    const leftX = pad;
    const rightX = width / 2 + width * 0.02;
    ctx.fillStyle = C.mint;
    ctx.font = `700 ${Math.round(width * 0.09)}px ${SERIF}`;
    ctx.fillText(`${Number(data.mae).toFixed(2)} GAPI`, leftX, statY);
    if (challenge) {
      ctx.fillText(Number(data.pearsonR).toFixed(3), rightX, statY);
    } else {
      ctx.fillText(`${Number(data.missingFeet).toFixed(0)} FEET`, rightX, statY);
    }
    ctx.fillStyle = C.soft;
    ctx.font = `${Math.round(width * 0.02)}px ${MONO}`;
    ctx.fillText('AVERAGE ERROR', leftX, statY + width * 0.035);
    ctx.fillText(challenge ? 'CORRELATION' : 'MISSING DATA', rightX, statY + width * 0.035);

    ctx.fillStyle = C.paper;
    ctx.font = `${Math.round(width * (mode === 'landscape' ? 0.028 : 0.032))}px ${SERIF}`;
    const lines = wrap(
      ctx,
      challenge
        ? 'Zero average error. Perfect correlation. Is that enough to accept a digitization?'
        : 'Accuracy only tells you about the readings that survived.',
      width - pad * 2
    );
    drawLines(ctx, lines, pad, statY + height * (mode === 'landscape' ? 0.16 : 0.14), width * 0.045);

    ctx.fillStyle = C.amber;
    ctx.font = `700 ${Math.round(width * (mode === 'landscape' ? 0.032 : 0.04))}px ${SERIF}`;
    ctx.fillText(
      challenge ? 'Find the hidden gap' : 'Synthetic control  ·  Try the audit',
      pad,
      Math.min(statY + height * (mode === 'landscape' ? 0.3 : 0.27), height * 0.83)
    );
    footer(
      ctx,
      width,
      height,
      'inkwell.persidian.com/challenge/gap',
      'Synthetic control  ·  WVGES'
    );
  }

  function renderReport(ctx, width, height, data) {
    const pad = width * 0.06;
    const ratio = height / width;
    const mode = ratio > 1.6 ? 'story' : ratio > 1.2 ? 'portrait' : 'landscape';
    header(ctx, width, height, 'YOUR FIELD REPORT  /  3 INVESTIGATIONS');
    ctx.fillStyle = C.paper;
    ctx.font = `700 ${Math.round(width * (mode === 'landscape' ? 0.062 : 0.07))}px ${SERIF}`;
    ctx.fillText('Your field report', pad, height * (mode === 'landscape' ? 0.19 : 0.14));
    ctx.fillStyle = C.amber;
    ctx.font = `${Math.round(width * 0.02)}px ${MONO}`;
    ctx.fillText('3 investigations completed', pad, height * (mode === 'landscape' ? 0.25 : 0.185));

    const items = [
      ['01', 'Visual ambiguity', data.traceLine],
      ['02', 'Coverage versus accuracy', data.coverageLine],
      ['03', 'Missing data', data.gapLine],
    ];
    const startY = height * (mode === 'landscape' ? 0.36 : 0.27);
    const step = height * (mode === 'landscape' ? 0.18 : 0.16);
    items.forEach(([num, heading, text], i) => {
      const y = startY + step * i;
      ctx.fillStyle = C.amber;
      ctx.font = `700 ${Math.round(width * 0.026)}px ${MONO}`;
      ctx.fillText(num, pad, y);
      ctx.fillStyle = C.paper;
      ctx.font = `700 ${Math.round(width * (mode === 'landscape' ? 0.03 : 0.036))}px ${SERIF}`;
      ctx.fillText(heading, pad + width * 0.075, y);
      ctx.fillStyle = C.soft;
      ctx.font = `${Math.round(width * (mode === 'landscape' ? 0.02 : 0.025))}px ${SANS}`;
      const lines = wrap(ctx, text, width - pad * 2 - width * 0.075);
      drawLines(ctx, lines, pad + width * 0.075, y + width * 0.032, width * 0.03);
    });
    ctx.fillStyle = C.paper;
    ctx.font = `700 ${Math.round(width * (mode === 'landscape' ? 0.028 : 0.034))}px ${SERIF}`;
    ctx.fillText('Explore the Audit Lab', pad, height * (mode === 'landscape' ? 0.88 : 0.85));
    footer(
      ctx,
      width,
      height,
      'inkwell.persidian.com/audit/',
      'Persidian / Inkwell  ·  WVGES public examples'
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
      renderReport(ctx, format.width, format.height, data);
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
