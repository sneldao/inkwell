'use strict';

// Shared before/after extraction comparison over the same registered scan.
// Both candidate focus markers stay visible independently of the clip regions;
// the divider only clips the surrounding extraction paths.
(() => {
  let counter = 0;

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

  function render(container, options) {
    if (!container) return null;
    const {
      depths, reference, left, right, track, scan,
      focusDepth = 351, span = 50,
      showReference = true,
      tolerance = 12.5,
      benchmarkLabel = 'fixed ±12.5 GAPI benchmark',
    } = options;
    const id = `compare-${++counter}`;
    const start = depths[0];
    const stop = depths[depths.length - 1];
    const topZ = Math.max(start, Math.min(stop - span, focusDepth - span / 2));
    const botZ = topZ + span;
    const yTop = depthToY(topZ, track.depth_anchors) - scan.y;
    const yBot = depthToY(botZ, track.depth_anchors) - scan.y;
    const ns = 'http://www.w3.org/2000/svg';
    const el = (name, attrs) => {
      const node = document.createElementNS(ns, name);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
      return node;
    };
    const pathFor = values => {
      let d = '';
      let pen = false;
      for (let i = 0; i < values.length; i++) {
        const v = values[i];
        if (v === null) { pen = false; continue; }
        const [x, y] = point(depths[i], v, track, scan);
        d += (pen ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
        pen = true;
      }
      return d;
    };
    const nearestIndex = z => {
      let best = 0;
      let bestD = Infinity;
      depths.forEach((d, i) => {
        const delta = Math.abs(d - z);
        if (delta < bestD) { bestD = delta; best = i; }
      });
      return best;
    };
    const fmt = v => (v === null ? 'missing' : `${Number(v).toFixed(2)} GAPI`);

    container.replaceChildren();
    const header = document.createElement('div');
    header.className = 'ba-head';
    header.innerHTML = `
      <span class="ba-label ba-left"><strong>${left.label}</strong><span>${left.countText}</span></span>
      <span class="ba-label ba-right"><strong>${right.label}</strong><span>${right.countText}</span></span>`;
    const stage = document.createElement('div');
    stage.className = 'ba-stage';
    const svg = el('svg', {
      viewBox: `0 ${yTop.toFixed(1)} ${scan.width} ${(yBot - yTop).toFixed(1)}`,
      preserveAspectRatio: 'xMidYMid meet',
      role: 'img',
      'aria-label': `${left.label} on the left of the divider and ${right.label} on the right over the same scan`,
    });
    const defs = el('defs', {});
    const leftClip = el('clipPath', { id: `${id}-left` });
    const leftRect = el('rect', {
      x: 0, y: 0, width: scan.width * 0.5, height: scan.height,
    });
    leftClip.appendChild(leftRect);
    const rightClip = el('clipPath', { id: `${id}-right` });
    const rightRect = el('rect', {
      x: scan.width * 0.5, y: 0, width: scan.width * 0.5, height: scan.height,
    });
    rightClip.appendChild(rightRect);
    defs.append(leftClip, rightClip);
    svg.appendChild(defs);
    svg.appendChild(el('image', {
      href: scan.image, x: 0, y: 0, width: scan.width, height: scan.height,
      preserveAspectRatio: 'none',
    }));
    const leftGroup = el('g', { 'clip-path': `url(#${id}-left)` });
    leftGroup.appendChild(el('path', {
      d: pathFor(left.values), fill: 'none', stroke: '#c1440e',
      'stroke-width': 2.4, opacity: 0.95,
    }));
    const rightGroup = el('g', { 'clip-path': `url(#${id}-right)` });
    rightGroup.appendChild(el('path', {
      d: pathFor(right.values), fill: 'none', stroke: '#1d4ed8',
      'stroke-width': 2.4, opacity: 0.95,
    }));
    svg.append(leftGroup, rightGroup);
    let referencePath = null;
    if (showReference) {
      referencePath = el('path', {
        d: pathFor(reference), fill: 'none', stroke: '#12756e',
        'stroke-width': 2.2, 'stroke-dasharray': '7 4', opacity: 0.9,
      });
      svg.appendChild(referencePath);
    }
    const divider = el('line', {
      x1: scan.width * 0.5, y1: yTop, x2: scan.width * 0.5, y2: yBot,
      stroke: '#e8b04b', 'stroke-width': 3,
    });
    const knob = el('circle', {
      cx: scan.width * 0.5, cy: (yTop + yBot) / 2, r: 11,
      fill: '#e8b04b', stroke: '#0a2c2b', 'stroke-width': 2,
    });
    const crosshair = el('line', {
      x1: 0, y1: 0, x2: scan.width, y2: 0,
      stroke: 'rgba(30,27,20,0.5)', 'stroke-width': 1.2, 'stroke-dasharray': '5 3',
    });
    const markerGroup = el('g', {});
    svg.append(crosshair, divider, knob, markerGroup);
    stage.appendChild(svg);

    const controls = document.createElement('div');
    controls.className = 'ba-controls';
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = '100';
    slider.value = '50';
    slider.setAttribute('aria-label', 'Drag to compare the two extraction methods');
    const refLabel = document.createElement('label');
    refLabel.className = 'ba-toggle';
    const refBox = document.createElement('input');
    refBox.type = 'checkbox';
    refBox.checked = showReference;
    refLabel.append(refBox, document.createTextNode(' show reference'));
    const readout = document.createElement('p');
    readout.className = 'ba-readout mono';
    const note = document.createElement('p');
    note.className = 'ba-note';
    note.textContent =
      `Counts shown are the ${benchmarkLabel}; example tolerance ±${Number(tolerance).toFixed(1)} GAPI.`;
    controls.append(slider, refLabel);
    container.append(header, stage, controls, readout, note);

    let focusIndex = nearestIndex(focusDepth);
    const setFocus = depth => {
      const index = nearestIndex(depth);
      const z = depths[index];
      if (z < topZ || z > botZ) return false;
      focusIndex = index;
      renderFocus();
      return true;
    };
    const statusFor = (value, ref) => {
      if (value === null) return 'missing';
      return Math.abs(value - ref) <= tolerance ? 'within tolerance' : 'outside tolerance';
    };
    const renderFocus = () => {
      const z = depths[focusIndex];
      const ref = reference[focusIndex];
      const lv = left.values[focusIndex];
      const rv = right.values[focusIndex];
      const y = depthToY(z, track.depth_anchors) - scan.y;
      crosshair.setAttribute('y1', String(y));
      crosshair.setAttribute('y2', String(y));
      markerGroup.replaceChildren();
      const mark = (value, color, label, offsetY) => {
        if (value === null) return;
        const [x] = point(z, value, track, scan);
        const cx = Math.max(8, Math.min(scan.width - 8, x));
        markerGroup.appendChild(el('circle', {
          cx, cy: y, r: 7, fill: '#ffffff', stroke: color, 'stroke-width': 3,
        }));
        const rightSide = cx > scan.width * 0.72;
        const text = el('text', {
          x: rightSide ? Math.max(4, cx - 10) : Math.min(scan.width - 4, cx + 10),
          y: Math.max(yTop + 18, Math.min(yBot - 6, y + offsetY)),
          fill: color,
          'font-size': Math.max(11, scan.width * 0.022),
          'font-family': 'Menlo, Consolas, monospace',
          'font-weight': '700',
        });
        if (rightSide) text.setAttribute('text-anchor', 'end');
        text.textContent = label;
        markerGroup.appendChild(text);
      };
      if (refBox.checked) mark(ref, '#12756e', 'REF', -16);
      mark(lv, '#c1440e', 'BASELINE', -16);
      mark(rv, '#1d4ed8', 'FILTERED', 22);
      const delta = (value) =>
        value === null || ref === null ? '—' : Math.abs(value - ref).toFixed(2);
      readout.textContent =
        `${Number(z).toFixed(2)} ft · reference ${fmt(ref)} · ` +
        `${left.label} ${fmt(lv)} (Δ ${delta(lv)}, ${statusFor(lv, ref)}) · ` +
        `${right.label} ${fmt(rv)} (Δ ${delta(rv)}, ${statusFor(rv, ref)})`;
    };
    renderFocus();

    const setFraction = fraction => {
      const clamped = Math.min(1, Math.max(0, fraction));
      const x = scan.width * clamped;
      leftRect.setAttribute('width', String(x));
      rightRect.setAttribute('x', String(x));
      rightRect.setAttribute('width', String(scan.width - x));
      divider.setAttribute('x1', String(x));
      divider.setAttribute('x2', String(x));
      knob.setAttribute('cx', String(x));
      slider.value = String(Math.round(clamped * 100));
    };
    slider.addEventListener('input', () => {
      setFraction(Number(slider.value) / 100);
    });
    // Direct dragging on the scan (mouse and touch via pointer events).
    let dragging = false;
    const dragTo = ev => {
      const rect = svg.getBoundingClientRect();
      if (!rect.width) return;
      setFraction((ev.clientX - rect.left) / rect.width);
    };
    stage.addEventListener('pointerdown', ev => {
      dragging = true;
      try {
        stage.setPointerCapture?.(ev.pointerId);
      } catch {
        /* synthetic pointer or unsupported capture */
      }
      dragTo(ev);
    });
    stage.addEventListener('pointermove', ev => {
      if (dragging) dragTo(ev);
    });
    stage.addEventListener('pointerup', () => { dragging = false; });
    stage.addEventListener('pointercancel', () => { dragging = false; });

    refBox.addEventListener('change', () => {
      if (!referencePath) {
        referencePath = el('path', {
          d: pathFor(reference), fill: 'none', stroke: '#12756e',
          'stroke-width': 2.2, 'stroke-dasharray': '7 4', opacity: 0.9,
        });
        svg.insertBefore(referencePath, crosshair);
      }
      referencePath.setAttribute('opacity', refBox.checked ? '0.9' : '0');
      renderFocus();
    });

    return { setFocus };
  }

  window.InkwellCompare = { render };
})();
