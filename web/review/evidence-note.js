'use strict';

// Public evidence note for the reviewer result screen. Generated in-browser
// from the public example only; it never includes the reviewer's response.
(() => {
  const SERIF = 'Georgia, "Times New Roman", serif';
  const SANS = '"Avenir Next", "Helvetica Neue", Arial, sans-serif';
  const MONO = 'Menlo, "SF Mono", Consolas, monospace';

  function wrap(ctx, text, maxWidth) {
    const words = String(text).split(/\s+/);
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

  function render(example) {
    const width = 1200;
    const height = 630;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#0f3d3b';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#0a2c2b';
    ctx.fillRect(0, height * 0.86, width, height * 0.14);
    const pad = 72;
    ctx.fillStyle = '#e8b04b';
    ctx.fillRect(pad, 40, 6, 38);
    ctx.fillStyle = '#f6f1e3';
    ctx.font = `700 34px ${SANS}`;
    ctx.fillText('Persidian  /  Inkwell', pad + 20, 70);
    ctx.fillStyle = '#7fd1c8';
    ctx.font = `20px ${MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText('PUBLIC EVIDENCE NOTE', width - pad, 68);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f6f1e3';
    ctx.font = `700 58px ${SERIF}`;
    ctx.fillText('Well-log evidence note', pad, 148);
    ctx.fillStyle = '#a8c5c0';
    ctx.font = `22px ${MONO}`;
    ctx.fillText(
      `${example.wellLabel}  ·  example tolerance ±${Number(example.tolerance).toFixed(1)} GAPI`,
      pad,
      190
    );

    let y = 250;
    for (const entry of example.entries) {
      ctx.fillStyle = '#e8b04b';
      ctx.font = `700 26px ${SERIF}`;
      ctx.fillText(entry.method, pad, y);
      ctx.fillStyle = '#f6f1e3';
      ctx.font = `20px ${MONO}`;
      ctx.fillText(
        `${Number(entry.returned).toLocaleString('en-US')} returned  ·  ` +
          `${Number(entry.delivered).toLocaleString('en-US')} within tolerance  ·  ` +
          `${Number(entry.missing).toLocaleString('en-US')} missing`,
        pad,
        y + 30
      );
      y += 86;
    }

    ctx.fillStyle = 'rgba(246,241,227,0.08)';
    ctx.fillRect(pad, y - 8, width - pad * 2, 118);
    ctx.fillStyle = '#7fd1c8';
    ctx.font = `700 18px ${MONO}`;
    ctx.fillText('DISPUTED READING', pad + 18, y + 22);
    ctx.fillStyle = '#f6f1e3';
    ctx.font = `700 32px ${SERIF}`;
    ctx.fillText(
      `${Number(example.disputed.depth).toFixed(2)} ft  ·  ${example.disputed.method}`,
      pad + 18,
      y + 62
    );
    ctx.fillStyle = '#f6f1e3';
    ctx.font = `20px ${MONO}`;
    ctx.fillText(
      `Reference ${Number(example.disputed.reference).toFixed(2)} GAPI  ·  ` +
        `Candidate ${Number(example.disputed.candidate).toFixed(2)} GAPI  ·  ` +
        `Δ ${Number(example.disputed.delta).toFixed(2)} GAPI (${example.disputed.status})`,
      pad + 18,
      y + 94
    );

    ctx.fillStyle = '#a8c5c0';
    ctx.font = `15px ${SANS}`;
    ctx.fillText(
      'WVGES public example · demo methods built by Inkwell, not a vendor ranking',
      pad,
      height - 62
    );
    ctx.fillStyle = '#7fd1c8';
    ctx.font = `18px ${MONO}`;
    ctx.fillText(example.auditUrl.replace(/^https?:\/\//, ''), pad, height - 32);
    return canvas;
  }

  function text(example) {
    const lines = [
      'Public well-log evidence note',
      example.wellLabel,
      `Example tolerance ±${Number(example.tolerance).toFixed(1)} GAPI · requested depths ${Number(example.requested).toLocaleString('en-US')}`,
      '',
    ];
    for (const entry of example.entries) {
      lines.push(
        `${entry.method}: ${Number(entry.returned).toLocaleString('en-US')} returned, ` +
          `${Number(entry.delivered).toLocaleString('en-US')} within tolerance, ` +
          `${Number(entry.missing).toLocaleString('en-US')} missing`
      );
    }
    lines.push(
      '',
      `Disputed reading at ${Number(example.disputed.depth).toFixed(2)} ft (${example.disputed.method}): ` +
        `reference ${Number(example.disputed.reference).toFixed(2)} GAPI, ` +
        `candidate ${Number(example.disputed.candidate).toFixed(2)} GAPI, ` +
        `Δ ${Number(example.disputed.delta).toFixed(2)} GAPI (${example.disputed.status})`,
      '',
      `Inspect: ${example.auditUrl}`,
      'WVGES public example. Demo methods built by Inkwell, not a vendor ranking.'
    );
    return lines.join('\n');
  }

  async function download(example) {
    const canvas = render(example);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `inkwell-public-evidence-${example.api}.png`;
    link.click();
    URL.revokeObjectURL(url);
  }

  window.InkwellReviewNote = { render, text, download };
})();
