// Image engine. An image is {w, h, c, d}: width, height, channels (1 grey or 3 RGB) and bytes.
// Each block mirrors an OpenCV call, and explain() shows the arithmetic behind one output pixel.
const Engine = (() => {
  const make = (w, h, c) => ({ w, h, c, d: new Uint8ClampedArray(w * h * c) });
  const rint = x => { const r = Math.round(x); return Math.abs(x % 1) === 0.5 && r % 2 ? r - 1 : r; };
  const u8 = x => Math.max(0, Math.min(255, rint(x)));
  const reflect = (i, n) => { if (n === 1) return 0; while (i < 0 || i >= n) i = i < 0 ? -i : 2 * n - 2 - i; return i; };
  const clampI = (i, n) => i < 0 ? 0 : i >= n ? n - 1 : i;
  const fmt = x => String(Math.round(x * 100) / 100).replace('-', '\u2212');

  function gray(im) {
    if (im.c === 1) return im;
    const o = make(im.w, im.h, 1);
    for (let i = 0, j = 0; i < o.d.length; i++, j += 3) o.d[i] = (im.d[j] * 9798 + im.d[j + 1] * 19235 + im.d[j + 2] * 3735 + 16384) >> 15;
    return o;
  }
  const lutRun = f => (im, p) => {
    const l = Uint8Array.from({ length: 256 }, (_, x) => u8(f(x, p))), o = make(im.w, im.h, im.c);
    for (let i = 0; i < o.d.length; i++) o.d[i] = l[im.d[i]];
    return o;
  };
  function kernel1(k) {
    const tab = { 3: [.25, .5, .25], 5: [.0625, .25, .375, .25, .0625], 7: [.03125, .109375, .21875, .28125, .21875, .109375, .03125] };
    if (tab[k]) return tab[k];
    const s = 0.3 * ((k - 1) * 0.5 - 1) + 0.8, a = [];
    for (let i = 0; i < k; i++) a.push(Math.exp(-((i - (k - 1) / 2) ** 2) / (2 * s * s)));
    const t = a.reduce((x, y) => x + y);
    return a.map(x => x / t);
  }
  const box1 = k => Array(k).fill(1 / k);
  function separable(im, a, edge = reflect) {
    const { w, h, c, d } = im, r = a.length >> 1, t = new Float32Array(d.length), o = make(w, h, c);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let q = 0; q < c; q++) {
      let s = 0;
      if (x >= r && x < w - r) for (let i = -r, j = (y * w + x - r) * c + q; i <= r; i++, j += c) s += a[i + r] * d[j];
      else for (let i = -r; i <= r; i++) s += a[i + r] * d[(y * w + edge(x + i, w)) * c + q];
      t[(y * w + x) * c + q] = s;
    }
    const wc = w * c, acc = new Float32Array(wc);
    for (let y = 0; y < h; y++) {
      acc.fill(0);
      for (let i = -r; i <= r; i++) { const b = edge(y + i, h) * wc, m = a[i + r]; for (let x = 0; x < wc; x++) acc[x] += m * t[b + x]; }
      for (let x = 0; x < wc; x++) o.d[y * wc + x] = Math.floor(acc[x] + 0.5001);
    }
    return o;
  }
  function median(im, k) {
    const { w, h, c, d } = im, r = k >> 1, o = make(w, h, c), half = (k * k) >> 1, H = new Uint16Array(256);
    for (let q = 0; q < c; q++) for (let y = 0; y < h; y++) {
      H.fill(0); let m = 0, below = 0;
      const rows = []; for (let i = -r; i <= r; i++) rows.push(clampI(y + i, h) * w);
      for (const b of rows) for (let i = -r; i <= r; i++) H[d[(b + clampI(i, w)) * c + q]]++;
      for (let x = 0; x < w; x++) {
        if (x) {
          const a = clampI(x - r - 1, w), z = clampI(x + r, w);
          for (const b of rows) { const u = d[(b + a) * c + q], v = d[(b + z) * c + q]; H[u]--; if (u < m) below--; H[v]++; if (v < m) below++; }
        }
        while (below > half) below -= H[--m];
        while (below + H[m] <= half) below += H[m++];
        o.d[(y * w + x) * c + q] = m;
      }
    }
    return o;
  }
  // Square min or max filter, done as a row pass and a column pass; pixels outside the photo are ignored.
  function extreme(im, k, max) {
    const { w, h, c } = im, r = k >> 1;
    const pass = (s, horizontal) => {
      const o = make(w, h, c), n = horizontal ? w : h, step = horizontal ? c : w * c;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const pos = horizontal ? x : y, a = Math.max(-r, -pos), z = Math.min(r, n - 1 - pos);
        for (let q = 0; q < c; q++) {
          const at = (y * w + x) * c + q; let m = max ? 0 : 255;
          for (let i = a, j = at + a * step; i <= z; i++, j += step) { const v = s.d[j]; if (max ? v > m : v < m) m = v; }
          o.d[at] = m;
        }
      }
      return o;
    };
    return pass(pass(im, true), false);
  }
  const zip = (a, b, f) => { const o = make(a.w, a.h, a.c); for (let i = 0; i < o.d.length; i++) o.d[i] = f(a.d[i], b.d[i]); return o; };
  const COMBO = {
    open: (im, k) => extreme(extreme(im, k, false), k, true),
    close: (im, k) => extreme(extreme(im, k, true), k, false),
    gradient: (im, k) => zip(extreme(im, k, true), extreme(im, k, false), (a, b) => a - b),
    tophat: (im, k) => zip(im, COMBO.open(im, k), (a, b) => a - b),
    blackhat: (im, k) => zip(COMBO.close(im, k), im, (a, b) => a - b),
  };
  const SX = [-1, 0, 1, -2, 0, 2, -1, 0, 1], SY = [-1, -2, -1, 0, 0, 0, 1, 2, 1], LAP = [0, 1, 0, 1, -4, 1, 0, 1, 0];
  function conv3(im, m, edge = reflect) {
    const { w, h, d } = im, o = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const R = [edge(y - 1, h) * w, y * w, edge(y + 1, h) * w];
      for (let x = 0; x < w; x++) {
        const a = edge(x - 1, w), z = edge(x + 1, w);
        o[y * w + x] = m[0] * d[R[0] + a] + m[1] * d[R[0] + x] + m[2] * d[R[0] + z] + m[3] * d[R[1] + a] + m[4] * d[R[1] + x] + m[5] * d[R[1] + z] + m[6] * d[R[2] + a] + m[7] * d[R[2] + x] + m[8] * d[R[2] + z];
      }
    }
    return o;
  }
  const from = (im, f) => { const o = make(im.w, im.h, 1); for (let i = 0; i < o.d.length; i++) o.d[i] = u8(f(i)); return o; };
  function canny(im, lo, hi) {
    const { w, h } = im, gx = conv3(im, SX, clampI), gy = conv3(im, SY, clampI), o = make(w, h, 1);
    const m = new Float32Array((w + 2) * (h + 2)), W = w + 2, stack = [], weak = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[(y + 1) * W + x + 1] = Math.abs(gx[y * w + x]) + Math.abs(gy[y * w + x]);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, j = (y + 1) * W + x + 1, v = m[j];
      if (v <= lo) continue;
      const ax = Math.abs(gx[i]), ay = Math.abs(gy[i]) * 32768, t = ax * 13573, s = (gx[i] < 0) !== (gy[i] < 0) ? -1 : 1;
      const keep = ay < t ? v > m[j - 1] && v >= m[j + 1] : ay > t + ax * 65536 ? v > m[j - W] && v >= m[j + W] : v > m[j - W - s] && v > m[j + W + s];
      if (!keep) continue;
      if (v > hi) { o.d[i] = 255; stack.push(i); } else weak[i] = 1;
    }
    while (stack.length) {
      const i = stack.pop(), x = i % w, y = (i / w) | 0;
      for (let b = Math.max(0, y - 1); b <= Math.min(h - 1, y + 1); b++) for (let a = Math.max(0, x - 1); a <= Math.min(w - 1, x + 1); a++) {
        const n = b * w + a; if (weak[n]) { weak[n] = 0; o.d[n] = 255; stack.push(n); }
      }
    }
    return o;
  }
  const hist = im => { const H = new Uint32Array(256); for (const v of im.d) H[v]++; return H; };
  function otsu(H) {
    const n = H.reduce((a, b) => a + b); let mu = 0, q1 = 0, m1 = 0, best = 0, T = 0;
    for (let i = 0; i < 256; i++) mu += i * H[i] / n;
    for (let i = 0; i < 256; i++) {
      const p = H[i] / n; m1 *= q1; q1 += p; const q2 = 1 - q1;
      if (Math.min(q1, q2) < 1.2e-7 || Math.max(q1, q2) > 1 - 1.2e-7) continue;
      m1 = (m1 + i * p) / q1; const m2 = (mu - q1 * m1) / q2, s = q1 * q2 * (m1 - m2) ** 2;
      if (s > best) { best = s; T = i; }
    }
    return T;
  }
  function eqLut(H, n) {
    const l = new Uint8Array(256); let i = 0; while (!H[i]) i++;
    if (H[i] === n) { l.fill(i); return l; }
    const s = 255 / (n - H[i]); let t = 0;
    for (i++; i < 256; i++) { t += H[i]; l[i] = u8(t * s); }
    return l;
  }
  const THR = {
    binary: (v, T) => v > T ? 255 : 0, inverse: (v, T) => v > T ? 0 : 255, trunc: (v, T) => v > T ? T : v,
    tozero: (v, T) => v > T ? v : 0, tozeroinv: (v, T) => v > T ? 0 : v,
  };
  const THRPY = { binary: 'THRESH_BINARY', inverse: 'THRESH_BINARY_INV', trunc: 'THRESH_TRUNC', tozero: 'THRESH_TOZERO', tozeroinv: 'THRESH_TOZERO_INV' };
  const localMean = (g, p) => separable(g, p.how === 'gaussian' ? kernel1(p.k) : box1(p.k), clampI);
  function count(im, min) {
    const { w, h } = im, lab = new Int32Array(w * h), o = make(w, h, 3), size = [0], keep = [];
    for (let s = 0; s < lab.length; s++) {
      if (lab[s] || im.d[s] <= 127) continue;
      const id = size.length, st = [s]; lab[s] = id; let n = 0;
      while (st.length) {
        const i = st.pop(), x = i % w, y = (i / w) | 0; n++;
        for (let b = Math.max(0, y - 1); b <= Math.min(h - 1, y + 1); b++) for (let a = Math.max(0, x - 1); a <= Math.min(w - 1, x + 1); a++) {
          const j = b * w + a; if (!lab[j] && im.d[j] > 127) { lab[j] = id; st.push(j); }
        }
      }
      size.push(n);
    }
    let kept = 0;
    size.forEach((n, i) => { if (i && n >= min) keep[i] = colour(kept++); });
    for (let i = 0; i < lab.length; i++) { const k = keep[lab[i]]; if (k) o.d.set(k, i * 3); }
    return { img: o, lab, size, kept };
  }
  function colour(i) {
    const h = (i * 0.618034 % 1) * 6, f = n => { const k = (n + h) % 6; return 255 * (1 - 0.72 * Math.max(0, Math.min(k, 4 - k, 1))); };
    return [f(5), f(3), f(1)];
  }
  const noiseAt = i => { let t = Math.imul(i + 1, 0x6D2B79F5); t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const MIX = {
    mask: (s, v) => v > 127 ? s : 0, multiply: (s, v) => s * v / 255,
    difference: (s, v) => Math.abs(s - v), divide: (s, v) => Math.min(255, s * 255 / Math.max(v, 1)),
  };

  // ---- explaining one pixel ----
  const win = (im, x, y, q, k, edge) => {
    const r = k >> 1, a = [];
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) a.push(im.d[(edge(y + j, im.h) * im.w + edge(x + i, im.w)) * im.c + q]);
    return a;
  };
  const at = (im, x, y, q) => im.d[(y * im.w + x) * im.c + (im.c === 1 ? 0 : q)];
  const kernelNote = (c, x, y, q, a, name) => {
    const k = a.length, cells = win(c.used, x, y, q, k, reflect), weights = []; for (const u of a) for (const v of a) weights.push(u * v);
    return { k, cells, weights, text: `${name} of the ${k * k} pixels around it = ${at(c.img, x, y, q)}.` };
  };

  const K = (max = 15) => ({ key: 'k', label: 'Window size', min: 3, max, step: 2, def: 5, unit: ' px' });
  const G = (key, label, min, max, step, def, unit = '') => ({ key, label, min, max, step, def, unit });
  const S = (key, label, def, opts) => ({ key, label, def, opts });
  const B = {
    gray: { name: 'Grayscale', cat: 'tone', about: 'Drops the colour and keeps only brightness. Green counts most because our eyes are most sensitive to it.', p: [],
      run: im => gray(im),
      explain: (c, x, y) => c.input.c === 1 ? { text: `The picture is already grey here, so ${at(c.img, x, y, 0)} passes straight through.` }
        : { text: `0.299 × ${at(c.input, x, y, 0)} red + 0.587 × ${at(c.input, x, y, 1)} green + 0.114 × ${at(c.input, x, y, 2)} blue = ${at(c.img, x, y, 0)}.` },
      py: () => [], pyGray: true },
    invert: { name: 'Invert', cat: 'tone', about: 'Flips light and dark, like a film negative.', p: [], run: lutRun(x => 255 - x),
      explain: (c, x, y, q) => ({ text: `255 − ${at(c.used, x, y, q)} = ${at(c.img, x, y, q)}.` }), py: () => ['img = 255 - img'] },
    light: { name: 'Brightness', cat: 'tone', about: 'Contrast stretches values away from middle grey, then brightness shifts them all.',
      p: [G('b', 'Brightness', -120, 120, 5, 20), G('c', 'Contrast', 0.2, 3, 0.1, 1.3, '×')], run: lutRun((x, p) => p.c * (x - 128) + 128 + p.b),
      explain: (c, x, y, q, p) => { const v = at(c.used, x, y, q), r = p.c * (v - 128) + 128 + p.b; return { text: `${fmt(p.c)} × (${v} − 128) + 128 ${p.b < 0 ? '−' : '+'} ${Math.abs(p.b)} = ${fmt(r)}${r < 0 || r > 255 ? `, clipped to ${at(c.img, x, y, q)}` : `, stored as ${at(c.img, x, y, q)}`}.` }; },
      py: p => [`lut = np.clip(${p.c} * (np.arange(256.0) - 128) + 128 + ${p.b}, 0, 255).round().astype(np.uint8)`, 'img = cv2.LUT(img, lut)'] },
    gamma: { name: 'Gamma', cat: 'tone', about: 'Bends the brightness curve. Below 1 opens up shadows, above 1 deepens them, and pure black and white stay put.',
      p: [G('g', 'Gamma', 0.2, 3, 0.1, 0.6)], run: lutRun((x, p) => 255 * (x / 255) ** p.g),
      explain: (c, x, y, q, p) => ({ text: `255 × (${at(c.used, x, y, q)} ÷ 255) to the power ${fmt(p.g)} = ${at(c.img, x, y, q)}.` }),
      py: p => [`lut = (255 * (np.arange(256) / 255) ** ${p.g}).round().astype(np.uint8)`, 'img = cv2.LUT(img, lut)'] },
    equal: { name: 'Equalise', cat: 'tone', g: 1, about: 'Spreads crowded brightness values across the full range, so hidden detail shows.', p: [],
      run: im => { const l = eqLut(hist(im), im.d.length); return lutRun(x => l[x])(im); },
      explain: (c, x, y) => { const H = hist(c.used), v = at(c.used, x, y, 0); let n = 0; for (let i = 0; i <= v; i++) n += H[i];
        return { hist: H, mark: v, text: `${Math.round(100 * n / c.used.d.length)}% of the picture is as dark as ${v} or darker, so this pixel moves to about that far up the range: ${at(c.img, x, y, 0)}.` }; },
      py: () => ['img = cv2.equalizeHist(img)'] },
    poster: { name: 'Posterise', cat: 'tone', about: 'Rounds every value to a few flat levels, like a screen print.', p: [G('n', 'Levels', 2, 8, 1, 4)],
      run: lutRun((x, p) => Math.floor(x * p.n / 256) * 255 / (p.n - 1)),
      explain: (c, x, y, q, p) => { const v = at(c.used, x, y, q); return { text: `${v} falls in band ${Math.floor(v * p.n / 256) + 1} of ${p.n}, and everything in that band becomes ${at(c.img, x, y, q)}.` }; },
      py: p => [`lut = (np.arange(256) * ${p.n} // 256 * 255 / ${p.n - 1}).round().astype(np.uint8)`, 'img = cv2.LUT(img, lut)'] },

    box: { name: 'Box blur', cat: 'smooth', about: 'Replaces each pixel with the plain average of its neighbours.', p: [K(31)], run: (im, p) => separable(im, box1(p.k)),
      explain: (c, x, y, q, p) => kernelNote(c, x, y, q, box1(p.k), 'Plain average'), py: p => [`img = cv2.blur(img, (${p.k}, ${p.k}))`] },
    gauss: { name: 'Gaussian blur', cat: 'smooth', about: 'An average where near neighbours count more than far ones, so the blur looks natural.', p: [K(31)], run: (im, p) => separable(im, kernel1(p.k)),
      explain: (c, x, y, q, p) => kernelNote(c, x, y, q, kernel1(p.k), 'Weighted average'), py: p => [`img = cv2.GaussianBlur(img, (${p.k}, ${p.k}), 0)`] },
    median: { name: 'Median', cat: 'smooth', about: 'Sorts the neighbours and takes the middle one. Specks vanish while edges stay sharp.', p: [K(15)], run: (im, p) => median(im, p.k),
      explain: (c, x, y, q, p) => { const o = at(c.img, x, y, q), cells = win(c.used, x, y, q, p.k, clampI), s = [...cells].sort((a, b) => a - b);
        return { k: p.k, cells, pick: o, text: `Sorted from ${s[0]} to ${s[s.length - 1]}, the middle one of ${s.length} values is ${o}.` }; }, py: p => [`img = cv2.medianBlur(img, ${p.k})`] },
    sharp: { name: 'Sharpen', cat: 'smooth', about: 'Pushes each pixel away from its neighbours, which makes edges crisper and noise louder.', p: [G('a', 'Strength', 0.2, 3, 0.2, 1)],
      run: (im, p) => { const { w, h, c, d } = im, o = make(w, h, c), a = p.a, m = 1 + 4 * a;
        for (let y = 0; y < h; y++) { const u = reflect(y - 1, h) * w, v = reflect(y + 1, h) * w; for (let x = 0; x < w; x++) { const l = reflect(x - 1, w), r = reflect(x + 1, w); for (let q = 0; q < c; q++)
          o.d[(y * w + x) * c + q] = u8(m * d[(y * w + x) * c + q] - a * (d[(u + x) * c + q] + d[(v + x) * c + q] + d[(y * w + l) * c + q] + d[(y * w + r) * c + q])); } }
        return o; },
      explain: (c, x, y, q, p) => { const a = p.a, W = [0, -a, 0, -a, 1 + 4 * a, -a, 0, -a, 0], cells = win(c.used, x, y, q, 3, reflect), s = cells.reduce((t, v, i) => t + v * W[i], 0);
        return { k: 3, cells, weights: W, text: `${fmt(1 + 4 * a)} × the centre, minus ${fmt(a)} × each side neighbour = ${fmt(s)}${s < 0 || s > 255 ? ', clipped' : ''}. Stored as ${at(c.img, x, y, q)}.` }; },
      py: p => [`kernel = np.array([[0, -${p.a}, 0], [-${p.a}, ${fmt(1 + 4 * p.a)}, -${p.a}], [0, -${p.a}, 0]], np.float32)`, 'img = cv2.filter2D(img, -1, kernel)'] },

    sobel: { name: 'Sobel', cat: 'edge', g: 1, about: 'Measures how fast brightness changes from side to side and top to bottom. Steep change means an edge.',
      p: [S('dir', 'Direction', 'both', { both: 'Both', x: 'Left to right', y: 'Top to bottom' })],
      run: (im, p) => { const a = p.dir !== 'y' && conv3(im, SX), b = p.dir !== 'x' && conv3(im, SY); return from(im, a && b ? i => Math.hypot(a[i], b[i]) : i => Math.abs((a || b)[i])); },
      explain: (c, x, y, q, p) => { const cells = win(c.used, x, y, 0, 3, reflect), f = W => cells.reduce((t, v, i) => t + v * W[i], 0), a = f(SX), b = f(SY), o = at(c.img, x, y, 0);
        return { k: 3, cells, weights: p.dir === 'y' ? SY : SX, text: p.dir === 'both' ? `Left to right the change is ${fmt(a)}, top to bottom it is ${fmt(b)}. Combined: √(${fmt(Math.abs(a))}² + ${fmt(Math.abs(b))}²) = ${fmt(Math.hypot(a, b))}, stored as ${o}.` : `The weighted sum is ${fmt(p.dir === 'x' ? a : b)}. Its size, capped at 255, is ${o}.` }; },
      py: p => p.dir === 'both' ? ['gx = cv2.Sobel(img, cv2.CV_32F, 1, 0)', 'gy = cv2.Sobel(img, cv2.CV_32F, 0, 1)', 'img = cv2.convertScaleAbs(cv2.magnitude(gx, gy))'] : [`img = cv2.convertScaleAbs(cv2.Sobel(img, cv2.CV_32F, ${p.dir === 'x' ? '1, 0' : '0, 1'}))`] },
    lap: { name: 'Laplacian', cat: 'edge', g: 1, about: 'Compares a pixel with its four side neighbours. Flat areas give zero, fine detail lights up.', p: [],
      run: im => { const a = conv3(im, LAP); return from(im, i => Math.abs(a[i])); },
      explain: (c, x, y) => { const cells = win(c.used, x, y, 0, 3, reflect), s = cells.reduce((t, v, i) => t + v * LAP[i], 0); return { k: 3, cells, weights: LAP, text: `Four neighbours minus 4 × the centre = ${fmt(s)}. Its size, capped at 255, is ${at(c.img, x, y, 0)}.` }; },
      py: () => ['img = cv2.convertScaleAbs(cv2.Laplacian(img, cv2.CV_32F))'] },
    canny: { name: 'Canny', cat: 'edge', g: 1, about: 'Thins edges to one pixel and keeps weak ones only when they touch a strong one.', p: [G('lo', 'Weak edge from', 10, 400, 10, 60), G('hi', 'Strong edge from', 10, 600, 10, 150)],
      run: (im, p) => canny(im, Math.min(p.lo, p.hi), Math.max(p.lo, p.hi)),
      explain: (c, x, y, q, p) => { const cells = win(c.used, x, y, 0, 3, clampI), f = W => Math.abs(cells.reduce((t, v, i) => t + v * W[i], 0)), s = f(SX) + f(SY), lo = Math.min(p.lo, p.hi), hi = Math.max(p.lo, p.hi), on = at(c.img, x, y, 0);
        return { k: 3, cells, text: `Edge strength here is ${s}. ` + (s <= lo ? `That is not above ${lo}, so it is not an edge.` : on ? (s > hi ? `That is above ${hi} and the peak of its edge, so it is kept.` : `That is only a weak edge, but it connects to a strong one, so it is kept.`) : s > hi ? 'It is strong, but a neighbour across the edge is stronger, so it is thinned away.' : 'It is weak, and either a neighbour is stronger or no strong edge touches it, so it is dropped.') }; },
      py: p => [`img = cv2.Canny(img, ${Math.min(p.lo, p.hi)}, ${Math.max(p.lo, p.hi)})`] },

    thresh: { name: 'Threshold', cat: 'cut', g: 1, about: 'One cut-off for the whole picture decides what each pixel becomes.',
      p: [G('t', 'Cut-off', 0, 255, 1, 127), S('type', 'Rule', 'binary', { binary: 'White above', inverse: 'Black above', trunc: 'Cap above', tozero: 'Keep above', tozeroinv: 'Keep below' })],
      run: (im, p) => lutRun(x => THR[p.type](x, p.t))(im),
      explain: (c, x, y, q, p) => { const v = at(c.used, x, y, 0); return { hist: hist(c.used), mark: v, cut: p.t, text: `${v} is ${v > p.t ? '' : 'not '}above the cut-off of ${p.t}, so it becomes ${at(c.img, x, y, 0)}.` }; },
      py: p => [`_, img = cv2.threshold(img, ${p.t}, 255, cv2.${THRPY[p.type]})`] },
    otsu: { name: 'Otsu', cat: 'cut', g: 1, about: 'Tries every cut-off and picks the one that best splits the picture into two groups.', p: [],
      run: (im, p, src, info) => { const T = info.T = otsu(hist(im)); info.badge = 'cut-off ' + T; return lutRun(x => x > T ? 255 : 0)(im); },
      explain: (c, x, y) => { const v = at(c.used, x, y, 0), T = c.info.T; return { hist: hist(c.used), mark: v, cut: T, text: `Otsu chose ${T}. This pixel is ${v}, which is ${v > T ? '' : 'not '}above it, so it becomes ${at(c.img, x, y, 0)}.` }; },
      py: () => ['t, img = cv2.threshold(img, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)'] },
    adapt: { name: 'Adaptive', cat: 'cut', g: 1, about: 'Every pixel gets its own cut-off from its neighbourhood, so shadows stop mattering.',
      p: [K(31), G('c', 'Bias', -10, 30, 1, 5), S('how', 'Neighbour average', 'mean', { mean: 'Plain', gaussian: 'Weighted' })],
      run: (im, p) => { const m = localMean(im, p), o = make(im.w, im.h, 1); for (let i = 0; i < o.d.length; i++) o.d[i] = im.d[i] > m.d[i] - p.c ? 255 : 0; return o; },
      explain: (c, x, y, q, p) => { const m = at(localMean(c.used, p), x, y, 0), v = at(c.used, x, y, 0); return { k: p.k, cells: win(c.used, x, y, 0, p.k, clampI), text: `The local average is ${m}, so the cut-off here is ${m} − ${fmt(p.c)} = ${m - p.c}. This pixel is ${v}, so it becomes ${at(c.img, x, y, 0)}.` }; },
      py: p => [`img = cv2.adaptiveThreshold(img, 255, cv2.ADAPTIVE_THRESH_${p.how === 'mean' ? 'MEAN' : 'GAUSSIAN'}_C, cv2.THRESH_BINARY, ${p.k}, ${p.c})`] },

    erode: { name: 'Erode', cat: 'shape', about: 'Takes the darkest neighbour. White shapes shrink and thin bridges break.', p: [{ ...K(21), def: 3 }], run: (im, p) => extreme(im, p.k, false),
      explain: (c, x, y, q, p) => { const o = at(c.img, x, y, q); return { k: p.k, cells: win(c.used, x, y, q, p.k, clampI), pick: o, text: `The darkest value in the window is ${o}, so that is the result.` }; }, py: p => [`img = cv2.erode(img, np.ones((${p.k}, ${p.k}), np.uint8))`] },
    dilate: { name: 'Dilate', cat: 'shape', about: 'Takes the brightest neighbour. White shapes grow and small gaps close.', p: [{ ...K(21), def: 3 }], run: (im, p) => extreme(im, p.k, true),
      explain: (c, x, y, q, p) => { const o = at(c.img, x, y, q); return { k: p.k, cells: win(c.used, x, y, q, p.k, clampI), pick: o, text: `The brightest value in the window is ${o}, so that is the result.` }; }, py: p => [`img = cv2.dilate(img, np.ones((${p.k}, ${p.k}), np.uint8))`] },
    combo: { name: 'Morph combo', cat: 'shape', about: 'Erode and dilate working together. Opening removes white specks, closing fills black holes, gradient outlines shapes, top-hat keeps small bright details and black-hat keeps small dark ones.',
      p: [S('op', 'Recipe', 'open', { open: 'Opening', close: 'Closing', gradient: 'Gradient', tophat: 'Top-hat', blackhat: 'Black-hat' }), K(31)], run: (im, p) => COMBO[p.op](im, p.k),
      explain: (c, x, y, q, p) => { const v = at(c.used, x, y, q), o = at(c.img, x, y, q), cells = win(c.used, x, y, q, p.k, clampI), lo = Math.min(...cells), hi = Math.max(...cells);
        return { k: p.k, cells, text: { open: `Eroding gives ${lo} here, then dilating that result brings it to ${o}.`, close: `Dilating gives ${hi} here, then eroding that result brings it to ${o}.`, gradient: `Brightest minus darkest in the window: ${hi} − ${lo} = ${o}.`, tophat: `The pixel minus its opening: ${v} − ${v - o} = ${o}.`, blackhat: `The closing minus the pixel: ${v + o} − ${v} = ${o}.` }[p.op] }; },
      py: p => [`img = cv2.morphologyEx(img, cv2.MORPH_${p.op.toUpperCase()}, np.ones((${p.k}, ${p.k}), np.uint8))`] },
    count: { name: 'Count shapes', cat: 'shape', g: 1, about: 'Gives every separate white shape its own colour and counts them. Works best after a threshold.', p: [G('min', 'Ignore smaller than', 1, 1000, 1, 100, ' px')],
      run: (im, p, src, info) => { const r = count(im, p.min); info.r = r; info.badge = r.kept + (r.kept === 1 ? ' shape' : ' shapes'); return r.img; },
      explain: (c, x, y, q, p) => { const r = c.info.r, id = r.lab[y * c.img.w + x], n = r.size[id]; return { text: !id ? `This pixel is black background, so it belongs to no shape. ${r.kept} counted in total.` : `This pixel belongs to a white shape of ${n} pixels, ${n >= p.min ? 'big enough to count' : `smaller than ${p.min}, so it is ignored`}. ${r.kept} counted in total.` }; },
      py: p => ['n, labels, stats, _ = cv2.connectedComponentsWithStats((img > 127).astype(np.uint8))', `keep = [i for i in range(1, n) if stats[i, cv2.CC_STAT_AREA] >= ${p.min}]`, "print('shapes:', len(keep))", 'colours = np.zeros((n, 3), np.uint8)', 'colours[keep] = np.random.default_rng(1).integers(70, 256, (len(keep), 3))  # its own colours', 'img = colours[labels]'], out: 3 },

    noise: { name: 'Add specks', cat: 'mix', about: 'Scatters black and white specks, so you have something to repair.', p: [G('n', 'Amount', 1, 30, 1, 6, '%')],
      run: (im, p) => { const o = make(im.w, im.h, im.c), a = p.n / 100; o.d.set(im.d); for (let i = 0; i < im.w * im.h; i++) { const r = noiseAt(i); if (r < a) o.d.fill(r < a / 2 ? 0 : 255, i * im.c, (i + 1) * im.c); } return o; },
      explain: (c, x, y, q, p) => { const r = noiseAt(y * c.img.w + x), a = p.n / 100; return { text: r < a ? `This pixel was hit by a ${r < a / 2 ? 'black' : 'white'} speck, so its old value ${at(c.used, x, y, q)} is lost.` : `This pixel was missed by the specks and stays ${at(c.img, x, y, q)}.` }; },
      py: p => ['r = np.random.default_rng(0).random(img.shape[:2])  # specks land in different places', `img = img.copy(); img[r < ${p.n / 200}] = 0; img[(r >= ${p.n / 200}) & (r < ${p.n / 100})] = 255`] },
    blend: { name: 'Mix with photo', cat: 'mix', about: 'Brings the original photo back and combines it with the result so far.',
      p: [S('how', 'How', 'mask', { mask: 'Show photo where white', multiply: 'Multiply', difference: 'Difference', divide: 'Divide by this' })],
      run: (im, p, src) => { const c = Math.max(im.c, src.c), o = make(im.w, im.h, c), f = MIX[p.how]; for (let i = 0; i < im.w * im.h; i++) for (let q = 0; q < c; q++) o.d[i * c + q] = u8(f(src.d[i * src.c + (src.c === 1 ? 0 : q)], im.d[i * im.c + (im.c === 1 ? 0 : q)])); return o; },
      explain: (c, x, y, q, p) => { const s = at(c.src, x, y, q), v = at(c.used, x, y, q), o = at(c.img, x, y, q); return { text: { mask: `The result so far is ${v}, which is ${v > 127 ? 'white, so the photo shows through' : 'dark, so the photo is hidden'}: ${o}.`, multiply: `Photo ${s} × ${v} ÷ 255 = ${o}.`, difference: `The gap between photo ${s} and ${v} is ${o}.`, divide: `Photo ${s} × 255 ÷ ${Math.max(v, 1)}, capped at 255, = ${o}.` }[p.how] }; },
      py: p => ['a, b = photo.astype(np.float64), img.astype(np.float64)', 'if a.ndim > b.ndim: b = b[..., None]', 'if b.ndim > a.ndim: a = a[..., None]', `img = np.clip(${{ mask: 'np.where(b > 127, a, 0)', multiply: 'a * b / 255', difference: 'np.abs(a - b)', divide: 'a * 255 / np.maximum(b, 1)' }[p.how]}, 0, 255).round().astype(np.uint8)`], out: 'max' },
  };
  const defaults = id => Object.fromEntries(B[id].p.map(p => [p.key, p.def]));
  function step(block, input, src) {
    if (block.off) return { img: input, input, used: input, src, info: {} };
    const b = B[block.id], used = b.g ? gray(input) : input, info = {};
    return { img: b.run(used, block.p, src, info), input, used, src, info };
  }
  function python(chain, src, scaled) {
    let c = src.c; const L = ['import cv2', 'import numpy as np', '', `photo = cv2.imread('photo.jpg'${c === 1 ? ', cv2.IMREAD_GRAYSCALE' : ''})`];
    if (scaled) L.push(`photo = cv2.resize(photo, (${src.w}, ${src.h}), interpolation=cv2.INTER_AREA)  # same size as the playground`);
    L.push('img = photo.copy()');
    for (const s of chain) {
      if (s.off) continue;
      const b = B[s.id]; L.push('', `# ${b.name}`);
      if ((b.g || b.pyGray) && c === 3) { L.push('img = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)'); c = 1; }
      else if (b.pyGray) L.push('# already grey, nothing to do');
      L.push(...b.py(s.p)); if (b.out) c = b.out === 'max' ? Math.max(c, src.c) : b.out;
    }
    return L.concat('', "cv2.imwrite('result.png', img)").join('\n');
  }
  // Share of pixels within 12 levels of the target.
  function closeness(a, b) {
    let n = 0; const N = a.w * a.h;
    for (let i = 0; i < N; i++) { let ok = 1; for (let q = 0; q < 3; q++) if (Math.abs(a.d[i * a.c + (a.c === 1 ? 0 : q)] - b.d[i * b.c + (b.c === 1 ? 0 : q)]) > 12) { ok = 0; break; } n += ok; }
    return n / N;
  }
  const lib = { make, rint, u8, reflect, clampI, fmt, gray, lutRun, kernel1, separable, median, extreme, zip, conv3, from, hist, win, at, noiseAt, kernelNote, K, G, S, SX, SY };
  return { B, step, defaults, python, closeness, at, lib };
})();
if (typeof module !== 'undefined') module.exports = Engine;
