/* Lightweight dependency-free SVG charts */
const NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs, text) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}

function baseSvg(w, h) {
  const svg = svgEl('svg', { viewBox: `0 0 ${w} ${h}`, preserveAspectRatio: 'xMidYMid meet' });
  svg.style.width = '100%';
  svg.style.height = 'auto';
  return svg;
}

function hGrid(svg, x0, x1, y0, y1, maxV, minV, steps, suffix) {
  for (let i = 0; i <= steps; i++) {
    const v = minV + (maxV - minV) * (i / steps);
    const y = y1 - (y1 - y0) * (i / steps);
    svg.appendChild(svgEl('line', { x1: x0, x2: x1, y1: y, y2: y, stroke: i === 0 ? '#c9d3e2' : '#e8edf5', 'stroke-width': i === 0 ? 1.2 : 1 }));
    svg.appendChild(svgEl('text', {
      x: x0 - 8, y: y + 4, 'text-anchor': 'end',
      'font-size': 11, fill: '#8a97ab', 'font-family': 'inherit'
    }, Math.round(v) + suffix));
  }
}

/* Vertical bar chart */
function barChart(id, labels, values, opts) {
  opts = opts || {};
  const mount = document.getElementById(id);
  if (!mount || !values.length) return;
  const suffix = opts.suffix || '';
  const W = 580, H = 300;
  const pad = { l: 44, r: 14, t: 26, b: 48 };
  const maxV = opts.max || Math.max.apply(null, values.concat([1])) * 1.2;
  const x0 = pad.l, x1 = W - pad.r, y0 = pad.t, y1 = H - pad.b;

  const svg = baseSvg(W, H);
  hGrid(svg, x0, x1, y0, y1, maxV, 0, 4, suffix);

  const n = labels.length;
  const slot = (x1 - x0) / n;
  const bw = Math.min(slot * 0.55, 50);

  values.forEach(function (v, i) {
    const cx = x0 + slot * i + slot / 2;
    const bh = Math.max((y1 - y0) * (v / maxV), v > 0 ? 2 : 0);
    const fill = (opts.colors && opts.colors[i]) || opts.color || '#2563eb';
    svg.appendChild(svgEl('rect', {
      x: cx - bw / 2, y: y1 - bh, width: bw, height: bh, rx: 4, fill: fill
    }));
    svg.appendChild(svgEl('text', {
      x: cx, y: y1 - bh - 7, 'text-anchor': 'middle',
      'font-size': 12, 'font-weight': 700, fill: '#33415a', 'font-family': 'inherit'
    }, String(v) + suffix));
    svg.appendChild(svgEl('text', {
      x: cx, y: y1 + 21, 'text-anchor': 'middle',
      'font-size': 12, fill: '#66758a', 'font-family': 'inherit'
    }, labels[i]));
  });

  mount.innerHTML = '';
  mount.appendChild(svg);
}

/* Line chart */
function lineChart(id, labels, values, opts) {
  opts = opts || {};
  const mount = document.getElementById(id);
  if (!mount || !values.length) return;
  const suffix = opts.suffix || '';
  const W = 580, H = 300;
  const pad = { l: 44, r: 20, t: 30, b: 48 };
  const minV = opts.min !== undefined ? opts.min : 0;
  const maxV = opts.max !== undefined ? opts.max : Math.max.apply(null, values.concat([1])) * 1.15;
  const x0 = pad.l, x1 = W - pad.r, y0 = pad.t, y1 = H - pad.b;

  const svg = baseSvg(W, H);
  hGrid(svg, x0, x1, y0, y1, maxV, minV, 4, suffix);

  const n = values.length;
  const pts = values.map(function (v, i) {
    const x = n === 1 ? (x0 + x1) / 2 : x0 + (x1 - x0) * (i / (n - 1));
    const y = y1 - (y1 - y0) * ((v - minV) / (maxV - minV || 1));
    return [x, y];
  });

  // area fill
  if (n > 1) {
    let d = 'M' + pts[0][0] + ',' + y1;
    pts.forEach(function (p) { d += ' L' + p[0] + ',' + p[1]; });
    d += ' L' + pts[n - 1][0] + ',' + y1 + ' Z';
    svg.appendChild(svgEl('path', { d: d, fill: opts.areaFill || 'rgba(37,99,235,.10)' }));
  }

  const line = pts.map(function (p) { return p[0] + ',' + p[1]; }).join(' ');
  svg.appendChild(svgEl('polyline', {
    points: line, fill: 'none', stroke: opts.color || '#2563eb',
    'stroke-width': 2.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round'
  }));

  pts.forEach(function (p, i) {
    svg.appendChild(svgEl('circle', {
      cx: p[0], cy: p[1], r: 4.5, fill: '#fff',
      stroke: opts.color || '#2563eb', 'stroke-width': 2.5
    }));
    svg.appendChild(svgEl('text', {
      x: p[0], y: p[1] - 12, 'text-anchor': 'middle',
      'font-size': 12, 'font-weight': 700, fill: '#33415a', 'font-family': 'inherit'
    }, values[i] + suffix));
    svg.appendChild(svgEl('text', {
      x: p[0], y: y1 + 21, 'text-anchor': 'middle',
      'font-size': 12, fill: '#66758a', 'font-family': 'inherit'
    }, labels[i]));
  });

  mount.innerHTML = '';
  mount.appendChild(svg);
}

/* Horizontal bar chart */
function hBarChart(id, labels, values, opts) {
  opts = opts || {};
  const mount = document.getElementById(id);
  if (!mount || !values.length) return;
  const suffix = opts.suffix || '';
  const n = labels.length;
  const rowH = 36, padT = 12, padB = 30, labelW = opts.labelW || 124;
  const W = 580, H = padT + n * rowH + padB;
  const maxV = opts.max || Math.max.apply(null, values.concat([1])) * 1.15;
  const x0 = labelW, x1 = W - 62;
  const color = opts.color || '#2563eb';

  const svg = baseSvg(W, H);
  const y1 = padT + n * rowH;

  // vertical gridlines
  for (let i = 0; i <= 4; i++) {
    const v = maxV * (i / 4);
    const x = x0 + (x1 - x0) * (i / 4);
    svg.appendChild(svgEl('line', { x1: x, x2: x, y1: padT, y2: y1, stroke: i === 0 ? '#c9d3e2' : '#e8edf5', 'stroke-width': i === 0 ? 1.2 : 1 }));
    svg.appendChild(svgEl('text', {
      x: x, y: y1 + 18, 'text-anchor': 'middle',
      'font-size': 11, fill: '#8a97ab', 'font-family': 'inherit'
    }, Math.round(v) + suffix));
  }

  values.forEach(function (v, i) {
    const cy = padT + rowH * i + rowH / 2;
    const bw = Math.max((x1 - x0) * (v / maxV), v > 0 ? 2 : 0);
    const fill = (opts.colors && opts.colors[i]) || color;
    svg.appendChild(svgEl('text', {
      x: x0 - 10, y: cy + 4, 'text-anchor': 'end',
      'font-size': 12, fill: '#44536a', 'font-family': 'inherit'
    }, labels[i]));
    svg.appendChild(svgEl('rect', {
      x: x0, y: cy - 9, width: bw, height: 18, rx: 4, fill: fill
    }));
    svg.appendChild(svgEl('text', {
      x: x0 + bw + 8, y: cy + 4,
      'font-size': 12, 'font-weight': 700, fill: '#33415a', 'font-family': 'inherit'
    }, v + suffix));
  });

  mount.innerHTML = '';
  mount.appendChild(svg);
}
