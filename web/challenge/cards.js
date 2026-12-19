'use strict';

// Browser-native evidence cards rendered from the actual public evidence.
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
    dim: '#6f948f',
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
    ctx.fillStyle = C.amber;
    ctx.fillRect(pad, height * 0.045, 6, height * 0.035);
    ctx.fillStyle = C.paper;
    ctx.font = `700 ${Math.round(height * 0.034)}px ${SANS}`;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('Persidian  /  Inkwell', pad + 20, height * 0.073);
    if (meta) {
      ctx.fillStyle = C.mint;
      ctx.font = `${Math.round(height * 0.021)}px ${MONO}`;
      ctx.textAlign = 'right';
      ctx.fillText(meta, width - pad, height * 0.07);
      ctx.textAlign = 'left';
    }
  }

  function footer(ctx, width, height, left, right) {
    const pad = width * 0.06;
    ctx.fillStyle = C.mint;
    ctx.font = `${Math.round(width * 0.019)}px ${MONO}`;
    ctx.fillText(left, pad, height - height * 0.05);
    ctx.fillStyle = C.soft;
    ctx.font = `${Math.round(width * 0.014)}px ${SANS}`;
    ctx.textAlign = 'right';
    ctx.fillText(right, width - pad, height - height * 0.05);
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

  async function renderTrace(ctx, width, height, data, image) {
    const pad = width * 0.06;
    const ratio = height / width;
    const mode = ratio > 1.6 ? 'story' : ratio > 1.2 ? 'portrait' : 'landscape';
    const layout = {
      landscape: {
        titleSize: 0.052, titleY: 0.17, lineH: 0.075, imgTop: 0.255, imgH: 0.33,
        rowY: 0.635, valueY: 0.705, msgY: 0.81, ctaY: 0.895, msgSize: 0.02,
      },
      portrait: {
        titleSize: 0.07, titleY: 0.145, lineH: 0.082, imgTop: 0.27, imgH: 0.31,
        rowY: 0.63, valueY: 0.672, msgY: 0.77, ctaY: 0.855, msgSize: 0.03,
      },
      story: {
        titleSize: 0.07, titleY: 0.14, lineH: 0.082, imgTop: 0.27, imgH: 0.32,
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
    const titleY = height * layout.titleY;
    drawLines(ctx, title, pad, titleY, width * layout.lineH);

    const imgTop = height * layout.imgTop;
    let imgW = Math.min(width - pad * 2, height * layout.imgH * 2);
    let imgH = imgW / 2;
    if (mode === 'landscape') imgW = imgH * 2;
    const imgX = (width - imgW) / 2;
    ctx.fillStyle = '#ffffff';
    rounded(ctx, imgX - 8, imgTop - 8, imgW + 16, imgH + 16, 6);
    ctx.fill();
    if (image) ctx.drawImage(image, imgX, imgTop, imgW, imgH);
    const imgMid = imgTop + imgH / 2;
    const r = Math.round(width * (mode === 'landscape' ? 0.032 : 0.028));
    badge(ctx, pad + r, imgMid, r, 'A');
    badge(ctx, width - pad - r, imgMid, r, 'B');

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

  function renderCoverage(ctx, width, height) {
    const pad = width * 0.06;
    const portrait = height > width * 1.2;
    header(ctx, width, height, 'THE COMPLETENESS TRAP  /  02');
    ctx.fillStyle = C.paper;
    ctx.font = `700 ${Math.round(width * (portrait ? 0.072 : 0.06))}px ${SERIF}`;
    const title = portrait ? ['The completeness', 'trap'] : ['The completeness trap'];
    drawLines(ctx, title, pad, height * (portrait ? 0.15 : 0.19), width * 0.08);

    const statY = height * (portrait ? 0.29 : 0.34);
    const leftX = pad;
    const rightX = width / 2 + width * 0.02;
    ctx.fillStyle = C.amber;
    ctx.font = `700 ${Math.round(width * 0.105)}px ${SERIF}`;
    ctx.fillText('98.40%', leftX, statY);
    ctx.fillText('0.70%', rightX, statY);
    ctx.fillStyle = C.soft;
    ctx.font = `${Math.round(width * 0.02)}px ${MONO}`;
    ctx.fillText('COMPLETE', leftX, statY + width * 0.035);
    ctx.fillText('WITHIN TOLERANCE', rightX, statY + width * 0.035);

    const barX = pad;
    const barW = width - pad * 2;
    const barY = statY + height * 0.065;
    const barH = Math.max(14, height * 0.022);
    ctx.fillStyle = C.deep;
    rounded(ctx, barX, barY, barW, barH, barH / 2);
    ctx.fill();
    ctx.fillStyle = C.mint;
    rounded(ctx, barX, barY, barW * 0.984, barH, barH / 2);
    ctx.fill();
    ctx.fillStyle = C.amber;
    rounded(ctx, barX, barY, Math.max(barH, barW * 0.007), barH, barH / 2);
    ctx.fill();
    ctx.fillStyle = C.soft;
    ctx.font = `${Math.round(width * 0.019)}px ${MONO}`;
    ctx.fillText('1,969 readings returned', barX, barY + barH + width * 0.032);
    ctx.fillStyle = C.amber;
    ctx.fillText('Only 14 within tolerance', barX, barY + barH + width * 0.06);

    ctx.fillStyle = C.paper;
    ctx.font = `700 ${Math.round(width * (portrait ? 0.042 : 0.036))}px ${SERIF}`;
    ctx.fillText(
      'Would you have accepted this file?',
      pad,
      Math.min(barY + height * (portrait ? 0.25 : 0.27), height * 0.85)
    );
    footer(
      ctx,
      width,
      height,
      'inkwell.persidian.com/challenge/coverage',
      'Public WVGES example  ·  ±12.5 GAPI'
    );
  }

  function renderGap(ctx, width, height) {
    const pad = width * 0.06;
    const portrait = height > width * 1.2;
    header(ctx, width, height, 'THE MISSING-DATA PARADOX  /  03');
    ctx.fillStyle = C.paper;
    ctx.font = `700 ${Math.round(width * (portrait ? 0.072 : 0.06))}px ${SERIF}`;
    const title = portrait ? ['The missing-data', 'paradox'] : ['The missing-data paradox'];
    drawLines(ctx, title, pad, height * (portrait ? 0.15 : 0.19), width * 0.08);

    const statY = height * (portrait ? 0.29 : 0.34);
    const leftX = pad;
    const rightX = width / 2 + width * 0.02;
    ctx.fillStyle = C.mint;
    ctx.font = `700 ${Math.round(width * 0.09)}px ${SERIF}`;
    ctx.fillText('0.00 GAPI', leftX, statY);
    ctx.fillText('25 FEET', rightX, statY);
    ctx.fillStyle = C.soft;
    ctx.font = `${Math.round(width * 0.02)}px ${MONO}`;
    ctx.fillText('AVERAGE ERROR', leftX, statY + width * 0.035);
    ctx.fillText('MISSING DATA', rightX, statY + width * 0.035);

    ctx.fillStyle = C.paper;
    ctx.font = `${Math.round(width * (portrait ? 0.032 : 0.028))}px ${SERIF}`;
    const lines = wrap(
      ctx,
      'Accuracy only tells you about the readings that survived.',
      width - pad * 2
    );
    drawLines(ctx, lines, pad, statY + height * (portrait ? 0.14 : 0.16), width * 0.045);

    ctx.fillStyle = C.amber;
    ctx.font = `700 ${Math.round(width * (portrait ? 0.04 : 0.034))}px ${SERIF}`;
    ctx.fillText(
      'Synthetic control  ·  Try the audit',
      pad,
      Math.min(statY + height * (portrait ? 0.27 : 0.3), height * 0.85)
    );
    footer(
      ctx,
      width,
      height,
      'inkwell.persidian.com/challenge/gap',
      'Synthetic control  ·  WVGES'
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
      renderCoverage(ctx, format.width, format.height);
    } else if (type === 'gap') {
      renderGap(ctx, format.width, format.height);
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

  async function share(type, formatKey, data, text) {
    const canvas = await render(type, formatKey, data);
    const blob = await toBlob(canvas);
    const format = FORMATS[formatKey] || FORMATS.landscape;
    const file = new File([blob], `inkwell-${type}-${format.width}x${format.height}.png`, {
      type: 'image/png',
    });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Inkwell', text });
      return true;
    }
    return false;
  }

  window.InkwellCards = { FORMATS, render, download, share, toBlob };
})();
