// More blocks, added to the engine: colour, frequency, features, geometry and further filters.
(() => {
  const E = typeof Engine === 'undefined' ? require('./engine.js') : Engine;
  const { make, rint, u8, reflect, clampI, fmt, lutRun, kernel1, separable, zip, conv3, from, hist, win, at, noiseAt, kernelNote, K, G, S, extreme } = E.lib;
  const v = (c, x, y, q = 0) => at(c.used, x, y, q), o = (c, x, y, q = 0) => at(c.img, x, y, q);
  const sum = (a, w) => a.reduce((t, n, i) => t + n * w[i], 0);
  const once = f => { const m = new WeakMap(); return k => { if (!m.has(k)) m.set(k, f(k)); return m.get(k); }; };

  // ---- colour ----
  const div = (a, i) => i ? rint(a / i) : 0;
  function hsv(r, g, b) {
    const V = Math.max(r, g, b), d = V - Math.min(r, g, b);
    let h = V === r ? g - b : V === g ? b - r + 2 * d : r - g + 4 * d;
    h = (h * div(180 * 4096 / 6, d) + 2048) >> 12;
    return [h < 0 ? h + 180 : h, Math.min(255, (d * div(255 * 4096, V) + 2048) >> 12), V];
  }
  const px3 = (im, i) => im.c === 1 ? [im.d[i], im.d[i], im.d[i]] : [im.d[i * 3], im.d[i * 3 + 1], im.d[i * 3 + 2]];
  const PART = { r: a => a[0], g: a => a[1], b: a => a[2], h: a => hsv(...a)[0], s: a => hsv(...a)[1], v: a => hsv(...a)[2] };
  const colourPy = n => ['if img.ndim == 2: img = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)', ...n];
  const inRange = (a, p) => { const [h, s, V] = hsv(...a), d = Math.abs(h - p.h); return Math.min(d, 180 - d) <= p.w && s >= p.s && V >= p.v; };

  // ---- tone helpers ----
  function ends(im, p) {
    const H = hist(im), n = im.d.length, find = q => { let i = 0, t = H[0]; const k = Math.floor(q * (n - 1)); while (t <= k) t += H[++i]; return i; };
    return [find(p.c / 100), find((100 - p.c) / 100)];
  }
  function clahe(im, clip, T) {
    const pad = im.w % T || im.h % T, W = pad ? im.w + T - im.w % T : im.w, Hh = pad ? im.h + T - im.h % T : im.h, tw = W / T, th = Hh / T, area = tw * th, lim = Math.max(1, Math.floor(clip * area / 256)), luts = [];
    for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) {
      const h = new Int32Array(256), l = new Uint8Array(256); let cut = 0, t = 0;
      for (let y = j * th; y < (j + 1) * th; y++) for (let x = i * tw; x < (i + 1) * tw; x++) h[im.d[reflect(y, im.h) * im.w + reflect(x, im.w)]]++;
      for (let k = 0; k < 256; k++) if (h[k] > lim) { cut += h[k] - lim; h[k] = lim; }
      const batch = cut / 256 | 0; let rest = cut - batch * 256; for (let k = 0; k < 256; k++) h[k] += batch;
      if (rest) for (let k = 0, s = Math.max(256 / rest | 0, 1); k < 256 && rest > 0; k += s, rest--) h[k]++;
      const f = Math.fround(255 / area); for (let k = 0; k < 256; k++) { t += h[k]; l[k] = u8(t * f); }
      luts.push(l);
    }
    const res = make(im.w, im.h, 1);
    for (let y = 0; y < im.h; y++) { const f = y / th - 0.5, a = Math.floor(f), ya = f - a, r1 = Math.max(a, 0) * T, r2 = Math.min(a + 1, T - 1) * T;
      for (let x = 0; x < im.w; x++) { const g = x / tw - 0.5, b = Math.floor(g), xa = g - b, c1 = Math.max(b, 0), c2 = Math.min(b + 1, T - 1), n = im.d[y * im.w + x];
        res.d[y * im.w + x] = u8((luts[r1 + c1][n] * (1 - xa) + luts[r1 + c2][n] * xa) * (1 - ya) + (luts[r2 + c1][n] * (1 - xa) + luts[r2 + c2][n] * xa) * ya); } }
    return res;
  }

  // ---- neighbourhood filters ----
  function bilateral(im, k, sc) {
    const { w, h, c, d } = im, r = k >> 1, ss = k / 2, off = [], res = make(w, h, c), cw = Float32Array.from({ length: 256 * c }, (_, i) => Math.exp(-i * i / (2 * sc * sc)));
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const D = i * i + j * j; if (D <= r * r) off.push([i, j, Math.exp(-D / (2 * ss * ss))]); }
    const W = w + 2 * r, P = new Uint8Array(W * (h + 2 * r) * c); for (let y = 0; y < h + 2 * r; y++) for (let x = 0; x < W; x++) { const s = (reflect(y - r, h) * w + reflect(x - r, w)) * c; for (let q = 0; q < c; q++) P[(y * W + x) * c + q] = d[s + q]; }
    const jump = off.map(a => (a[1] * W + a[0]) * c), sw = off.map(a => a[2]), n = off.length;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const m = ((y + r) * W + x + r) * c, a = P[m], b = c > 1 ? P[m + 1] : 0, e = c > 1 ? P[m + 2] : 0; let t = 0, A = 0, B = 0, C = 0;
      for (let i = 0; i < n; i++) { const s = m + jump[i]; let D = Math.abs(P[s] - a); if (c > 1) D += Math.abs(P[s + 1] - b) + Math.abs(P[s + 2] - e); const u = sw[i] * cw[D]; t += u; A += u * P[s]; if (c > 1) { B += u * P[s + 1]; C += u * P[s + 2]; } }
      const z = (y * w + x) * c; res.d[z] = rint(A / t); if (c > 1) { res.d[z + 1] = rint(B / t); res.d[z + 2] = rint(C / t); }
    }
    return res;
  }
  const DIR = { h: [1, 0], v: [0, 1], d: [1, 1] };
  function motion(im, k, dir) {
    const { w, h, c, d } = im, r = k >> 1, [a, b] = DIR[dir], res = make(w, h, c);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let q = 0; q < c; q++) { let t = 0; for (let i = -r; i <= r; i++) t += d[(reflect(y + i * b, h) * w + reflect(x + i * a, w)) * c + q]; res.d[(y * w + x) * c + q] = rint(t / k); }
    return res;
  }
  const unsharp = (im, p) => zip(im, separable(im, kernel1(p.k)), (a, b) => u8(a + p.a * (a - b)));
  const CX = [-3, 0, 3, -10, 0, 10, -3, 0, 3], CY = [-3, -10, -3, 0, 0, 0, 3, 10, 3], PX = [-1, 0, 1, -1, 0, 1, -1, 0, 1], PY = [-1, -1, -1, 0, 0, 0, 1, 1, 1];
  const slope = (X, Y, f) => im => { const a = conv3(im, X), b = conv3(im, Y); return from(im, i => Math.hypot(a[i], b[i]) * f); };
  const slopeNote = (X, Y, f) => (c, x, y) => { const cells = win(c.used, x, y, 0, 3, reflect), a = sum(cells, X), b = sum(cells, Y); return { k: 3, cells, weights: X, text: `Left to right the change is ${fmt(a)}, top to bottom it is ${fmt(b)}. Combined: √(${Math.abs(a)}² + ${Math.abs(b)}²)${f < 1 ? ' ÷ ' + 1 / f : ''} = ${fmt(Math.hypot(a, b) * f)}, stored as ${o(c, x, y)}.` }; };
  const dog = (im, p) => zip(separable(im, kernel1(p.a)), separable(im, kernel1(p.b)), (a, b) => Math.min(255, Math.abs(a - b) * p.g));

  // ---- segmentation ----
  function kmeans(im, k) {
    const N = im.w * im.h, c = im.c, st = Math.max(1, Math.floor(N / 8000)), P = [];
    for (let i = 0; i < N; i += st) P.push(px3(im, i));
    P.sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]);
    let M = Array.from({ length: k }, (_, i) => P[Math.floor((i + 0.5) / k * P.length)].slice());
    const near = (a, b, d) => { let n = 0, m = 1e9; for (let j = 0; j < k; j++) { const u = a - M[j][0], w = b - M[j][1], z = d - M[j][2], D = u * u + w * w + z * z; if (D < m) { m = D; n = j; } } return n; };
    for (let t = 0; t < 25; t++) { const A = M.map(() => [0, 0, 0, 0]); for (const p of P) { const a = A[near(...p)]; a[0] += p[0]; a[1] += p[1]; a[2] += p[2]; a[3]++; } const next = M.map((m, j) => A[j][3] ? [0, 1, 2].map(q => A[j][q] / A[j][3]) : m); const moved = next.some((m, j) => m.some((z, q) => Math.abs(z - M[j][q]) > .05)); M = next; if (!moved) break; }
    const res = make(im.w, im.h, c), lab = new Uint8Array(N); for (let i = 0; i < N; i++) { const j = lab[i] = near(...px3(im, i)); for (let q = 0; q < c; q++) res.d[i * c + q] = u8(M[j][q]); }
    return { img: res, lab, M };
  }

  // ---- shapes ----
  function fillHoles(im) {
    const { w, h, d } = im, res = make(w, h, 1), st = []; res.d.fill(255);
    const go = i => { if (d[i] <= 127 && res.d[i]) { res.d[i] = 0; st.push(i); } };
    for (let x = 0; x < w; x++) { go(x); go((h - 1) * w + x); } for (let y = 0; y < h; y++) { go(y * w); go(y * w + w - 1); }
    while (st.length) { const i = st.pop(), x = i % w; if (x) go(i - 1); if (x < w - 1) go(i + 1); if (i >= w) go(i - w); if (i < (h - 1) * w) go(i + w); }
    return res;
  }
  function distance(im) {
    const { w, h, d } = im, INF = 1e12, D = Float64Array.from(d, a => a > 127 ? INF : 0);
    const line = (n, get, set) => {
      const f = new Float64Array(n), V = new Int32Array(n), z = new Float64Array(n + 1); let k = 0; for (let i = 0; i < n; i++) f[i] = get(i);
      z[0] = -Infinity; z[1] = Infinity;
      for (let q = 1; q < n; q++) { let s; do { const r = V[k]; s = (f[q] + q * q - f[r] - r * r) / (2 * q - 2 * r); } while (s <= z[k] && --k > -1); k++; V[k] = q; z[k] = s; z[k + 1] = Infinity; }
      k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; set(q, (q - V[k]) ** 2 + f[V[k]]); }
    };
    for (let x = 0; x < w; x++) line(h, i => D[i * w + x], (i, a) => D[i * w + x] = a);
    for (let y = 0; y < h; y++) line(w, i => D[y * w + i], (i, a) => D[y * w + i] = a);
    let max = 0; for (let i = 0; i < D.length; i++) { D[i] = D[i] >= INF / 2 ? 0 : Math.sqrt(D[i]); if (D[i] > max) max = D[i]; }
    return { D, max, img: from(im, i => D[i] * 255 / Math.max(max, 1)) };
  }
  function skeleton(im) { // Zhang-Suen thinning
    const { w, h, d } = im, W = w + 2, P = new Uint8Array(W * (h + 2)); let live = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[y * w + x] > 127) { const i = (y + 1) * W + x + 1; P[i] = 1; live.push(i); }
    const N = [-W, -W + 1, 1, W + 1, W, W - 1, -1, -W - 1];
    for (let changed = true; changed;) { changed = false;
      for (const pass of [0, 1]) { const kill = [];
        for (const i of live) { let B = 0, A = 0; for (let j = 0; j < 8; j++) { const a = P[i + N[j]]; B += a; if (!a && P[i + N[(j + 1) & 7]]) A++; } if (A !== 1 || B < 2 || B > 6) continue; const n = P[i - W], e = P[i + 1], s = P[i + W], t = P[i - 1];
          if (pass ? !(n && e && t) && !(n && s && t) : !(n && e && s) && !(e && s && t)) kill.push(i); }
        if (kill.length) { changed = true; for (const i of kill) P[i] = 0; live = live.filter(i => P[i]); } } }
    const res = make(w, h, 1); for (const i of live) res.d[((i / W | 0) - 1) * w + i % W - 1] = 255; return res;
  }

  // ---- frequency: a real 2D Fourier transform for any size (Bluestein), keeping the half that is not a mirror copy ----
  const plans = {};
  function pow2(re, im, n) {
    for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    const T = plans['t' + n] ??= (() => { const c = new Float64Array(n / 2), s = new Float64Array(n / 2); for (let i = 0; i < n / 2; i++) { c[i] = Math.cos(2 * Math.PI * i / n); s[i] = -Math.sin(2 * Math.PI * i / n); } return [c, s]; })();
    for (let L = 2; L <= n; L <<= 1) { const H = L >> 1, st = n / L; for (let i = 0; i < n; i += L) for (let j = 0, k = 0; j < H; j++, k += st) { const a = i + j, b = a + H, c = T[0][k], s = T[1][k], x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y; } }
  }
  function dft(re, im, n) {
    if ((n & (n - 1)) === 0) return pow2(re, im, n);
    const p = plans[n] ??= (() => { let m = 1; while (m < 2 * n) m <<= 1; const c = new Float64Array(n), s = new Float64Array(n), br = new Float64Array(m), bi = new Float64Array(m); for (let i = 0; i < n; i++) { const a = Math.PI * ((i * i) % (2 * n)) / n; c[i] = Math.cos(a); s[i] = Math.sin(a); br[i] = c[i]; bi[i] = s[i]; if (i) { br[m - i] = c[i]; bi[m - i] = s[i]; } } pow2(br, bi, m); return { m, c, s, br, bi, x: new Float64Array(m), y: new Float64Array(m) }; })();
    const { m, c, s, br, bi, x, y } = p; x.fill(0); y.fill(0);
    for (let i = 0; i < n; i++) { x[i] = re[i] * c[i] + im[i] * s[i]; y[i] = im[i] * c[i] - re[i] * s[i]; }
    pow2(x, y, m); for (let i = 0; i < m; i++) { const a = x[i] * br[i] - y[i] * bi[i]; y[i] = -(x[i] * bi[i] + y[i] * br[i]); x[i] = a; }
    pow2(x, y, m); for (let i = 0; i < n; i++) { const a = x[i] / m, b = -y[i] / m; re[i] = a * c[i] + b * s[i]; im[i] = b * c[i] - a * s[i]; }
  }
  const forward = once(im => {
    const { w, h, d } = im, H = (w >> 1) + 1, R = new Float64Array(H * h), I = new Float64Array(H * h), a = new Float64Array(w), b = new Float64Array(w), c = new Float64Array(h), e = new Float64Array(h);
    for (let y = 0; y < h; y += 2) { const two = y + 1 < h; for (let x = 0; x < w; x++) { a[x] = d[y * w + x]; b[x] = two ? d[(y + 1) * w + x] : 0; } dft(a, b, w);
      for (let x = 0; x < H; x++) { const z = (w - x) % w; R[y * H + x] = (a[x] + a[z]) / 2; I[y * H + x] = (b[x] - b[z]) / 2; if (two) { R[(y + 1) * H + x] = (b[x] + b[z]) / 2; I[(y + 1) * H + x] = (a[z] - a[x]) / 2; } } }
    for (let x = 0; x < H; x++) { for (let y = 0; y < h; y++) { c[y] = R[y * H + x]; e[y] = I[y * H + x]; } dft(c, e, h); for (let y = 0; y < h; y++) { R[y * H + x] = c[y]; I[y * H + x] = e[y]; } }
    return { R, I, H };
  });
  function filtered(im, gain) { // multiply each wave by gain(distance from the centre), then rebuild the picture
    const { w, h } = im, { R, I, H } = forward(im), A = new Float64Array(H * h), B = new Float64Array(H * h), c = new Float64Array(h), e = new Float64Array(h), a = new Float64Array(w), b = new Float64Array(w), res = new Float64Array(w * h);
    for (let x = 0; x < H; x++) { for (let y = 0; y < h; y++) { const g = gain(Math.hypot(x, Math.min(y, h - y))), i = y * H + x; c[y] = R[i] * g; e[y] = -I[i] * g; } dft(c, e, h); for (let y = 0; y < h; y++) { A[y * H + x] = c[y] / h; B[y * H + x] = -e[y] / h; } }
    const val = (y, x) => x < H ? [A[y * H + x], B[y * H + x]] : [A[y * H + w - x], -B[y * H + w - x]];
    for (let y = 0; y < h; y += 2) { const two = y + 1 < h; for (let x = 0; x < w; x++) { const [p, q] = val(y, x), [r, s] = two ? val(y + 1, x) : [0, 0]; a[x] = p - s; b[x] = -(q + r); } dft(a, b, w); for (let x = 0; x < w; x++) { res[y * w + x] = a[x] / w; if (two) res[(y + 1) * w + x] = -b[x] / w; } }
    return res;
  }
  const wave = (im, x, y) => { const { R, I, H } = forward(im); let u = x - (im.w >> 1), z = y - (im.h >> 1); if (u < 0) { u = -u; z = -z; } const i = ((z + im.h) % im.h) * H + u; return Math.hypot(R[i], I[i]); };
  const spectrum = im => { const L = new Float64Array(im.w * im.h); let m = 0; for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) { const a = L[y * im.w + x] = Math.log1p(wave(im, x, y)); if (a > m) m = a; } return from(im, i => L[i] * 255 / Math.max(m, 1)); };
  const low = p => p.type === 'ideal' ? D => D <= p.r ? 1 : 0 : D => Math.exp(-D * D / (2 * p.r * p.r));
  const freqPy = p => ['F = np.fft.fftshift(np.fft.fft2(img))', 'h, w = img.shape', 'yy, xx = np.ogrid[:h, :w]', 'D = np.hypot(yy - h // 2, xx - w // 2)', p.type === 'ideal' ? `keep = (D <= ${p.r}).astype(float)` : `keep = np.exp(-D ** 2 / (2 * ${p.r} ** 2))`];
  const FP = def => [G('r', 'Cut-off', 2, 150, 1, def, ' waves'), S('type', 'Edge of the filter', 'gauss', { gauss: 'Soft (Gaussian)', ideal: 'Hard (ideal)' })];

  // ---- features ----
  const asColour = (im, f = 1) => { const r = make(im.w, im.h, 3); for (let i = 0; i < im.d.length; i++) r.d[i * 3] = r.d[i * 3 + 1] = r.d[i * 3 + 2] = im.d[i] * f; return r; };
  const dot = (im, x, y, r, c) => { for (let b = Math.max(0, y - r); b <= Math.min(im.h - 1, y + r); b++) for (let a = Math.max(0, x - r); a <= Math.min(im.w - 1, x + r); a++) im.d.set(c, (b * im.w + a) * 3); };
  const sumBox = (A, w, h, r) => { const T = new Float64Array(w * h), R = new Float64Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let t = 0; for (let i = -r; i <= r; i++) t += A[y * w + reflect(x + i, w)]; T[y * w + x] = t; } for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let t = 0; for (let i = -r; i <= r; i++) t += T[reflect(y + i, h) * w + x]; R[y * w + x] = t; } return R; };
  function harris(im, p) {
    const { w, h } = im, gx = conv3(im, E.lib.SX), gy = conv3(im, E.lib.SY), n = w * h, A = new Float64Array(n), B = new Float64Array(n), C = new Float64Array(n);
    for (let i = 0; i < n; i++) { A[i] = gx[i] * gx[i]; B[i] = gy[i] * gy[i]; C[i] = gx[i] * gy[i]; }
    const a = sumBox(A, w, h, 1), b = sumBox(B, w, h, 1), c = sumBox(C, w, h, 1), R = a.map((z, i) => z * b[i] - c[i] * c[i] - 0.04 * (z + b[i]) ** 2);
    let max = 0; for (const z of R) if (z > max) max = z;
    const img = asColour(im), pts = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const z = R[y * w + x]; if (z <= p.t / 100 * max || z <= 0) continue; let top = true; for (let j = Math.max(0, y - 3); top && j <= Math.min(h - 1, y + 3); j++) for (let i = Math.max(0, x - 3); i <= Math.min(w - 1, x + 3); i++) if (R[j * w + i] > z) { top = false; break; } if (top) pts.push([x, y]); }
    for (const [x, y] of pts) dot(img, x, y, 2, [255, 40, 60]);
    return { img, R, max, n: pts.length, a, b };
  }
  function hough(im, thr) {
    const { w, h, d } = im, nr = 2 * (w + h) + 1, mid = (nr - 1) / 2, A = new Int32Array(182 * (nr + 2)), C = [], Z = [];
    for (let t = 0; t < 180; t++) { C.push(Math.fround(Math.cos(t * Math.PI / 180))); Z.push(Math.fround(Math.sin(t * Math.PI / 180))); }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[y * w + x] > 127) for (let t = 0; t < 180; t++) A[(t + 1) * (nr + 2) + Math.round(x * C[t] + y * Z[t]) + mid + 1]++;
    const L = []; for (let t = 0; t < 180; t++) for (let r = 0; r < nr; r++) { const b = (t + 1) * (nr + 2) + r + 1, z = A[b]; if (z > thr && z > A[b - 1] && z >= A[b + 1] && z > A[b - nr - 2] && z >= A[b + nr + 2]) L.push([z, r - mid, t]); }
    L.sort((a, b) => b[0] - a[0]); const img = asColour(im, .55);
    for (const [, r, t] of L.slice(0, 20)) if (Math.abs(Z[t]) > .7) for (let x = 0; x < w; x++) { const y = Math.round((r - x * C[t]) / Z[t]); if (y >= 0 && y < h) dot(img, x, y, 1, [255, 40, 60]); } else for (let y = 0; y < h; y++) { const x = Math.round((r - y * Z[t]) / C[t]); if (x >= 0 && x < w) dot(img, x, y, 1, [255, 40, 60]); }
    return { img, L };
  }
  const RING = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
  const lbpAt = (im, x, y) => RING.map(([a, b]) => im.d[clampI(y + b, im.h) * im.w + clampI(x + a, im.w)] >= im.d[y * im.w + x] ? 1 : 0);
  function hog(im, s) {
    const { w, h, d } = im, cw = Math.floor(w / s), ch = Math.floor(h / s), C = Array.from({ length: cw * ch }, () => new Float64Array(9)), img = make(w, h, 1);
    for (let y = 0; y < ch * s; y++) for (let x = 0; x < cw * s; x++) { const a = d[y * w + clampI(x + 1, w)] - d[y * w + clampI(x - 1, w)], b = d[clampI(y + 1, h) * w + x] - d[clampI(y - 1, h) * w + x], m = Math.hypot(a, b); if (m) C[(y / s | 0) * cw + (x / s | 0)][Math.floor(((Math.atan2(b, a) * 180 / Math.PI + 360) % 180) / 20) % 9] += m; }
    const E2 = C.map(c => c.reduce((t, a) => t + a * a, 0));
    C.forEach((c, i) => { const cx = i % cw, cy = i / cw | 0; let t = 0; for (let y = Math.max(0, cy - 1); y <= Math.min(ch - 1, cy + 1); y++) for (let x = Math.max(0, cx - 1); x <= Math.min(cw - 1, cx + 1); x++) t = Math.max(t, E2[y * cw + x]); t = Math.sqrt(t + (s * s) ** 2);
      c.forEach((m, b) => { const a = (b * 20 + 100) * Math.PI / 180, g = Math.min(255, m / t * 330); for (let r = -s / 2 + 1; r <= s / 2 - 1; r += .5) { const x = Math.round((cx + .5) * s + r * Math.cos(a)), y = Math.round((cy + .5) * s + r * Math.sin(a)); if (x >= 0 && x < w && y >= 0 && y < h) img.d[y * w + x] = Math.max(img.d[y * w + x], g); } }); });
    return { img, C, cw, ch };
  }

  // ---- geometry ----
  const back = (im, p, x, y) => { const cx = (im.w - 1) / 2, cy = (im.h - 1) / 2, t = p.a * Math.PI / 180, a = Math.cos(t) / p.s, b = Math.sin(t) / p.s; return [cx + a * (x - cx) - b * (y - cy), cy + b * (x - cx) + a * (y - cy)]; };
  function rotate(im, p) {
    const { w, h, c, d } = im, res = make(w, h, c), g = (x, y, q) => x < 0 || y < 0 || x >= w || y >= h ? 0 : d[(y * w + x) * c + q];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let [u, z] = back(im, p, x, y); const a = Math.floor(u), b = Math.floor(z), e = u - a, f = z - b; if (a < -1 || b < -1 || a >= w || b >= h) continue; for (let q = 0; q < c; q++) res.d[(y * w + x) * c + q] = rint((g(a, b, q) * (1 - e) + g(a + 1, b, q) * e) * (1 - f) + (g(a, b + 1, q) * (1 - e) + g(a + 1, b + 1, q) * e) * f); }
    return res;
  }
  const mirror = (im, d, x, y) => [d === 'v' ? x : im.w - 1 - x, d === 'h' ? y : im.h - 1 - y];
  function pixelate(im, k) {
    const { w, h, c, d } = im, res = make(w, h, c);
    for (let y = 0; y < h; y += k) for (let x = 0; x < w; x += k) for (let q = 0; q < c; q++) { let t = 0, n = 0; const Y = Math.min(h, y + k), X = Math.min(w, x + k); for (let j = y; j < Y; j++) for (let i = x; i < X; i++) { t += d[(j * w + i) * c + q]; n++; } t = rint(t / n); for (let j = y; j < Y; j++) for (let i = x; i < X; i++) res.d[(j * w + i) * c + q] = t; }
    return res;
  }
  const bell = i => Math.sqrt(-2 * Math.log(1 - noiseAt(2 * i + 7919))) * Math.cos(2 * Math.PI * noiseAt(2 * i + 7920));

  Object.assign(E.B, {
    log: { name: 'Log curve', cat: 'tone', about: 'Lifts dark values a lot and bright values only a little, so faint detail becomes visible.', p: [], run: lutRun(x => 255 * Math.log(1 + x) / Math.log(256)),
      explain: (c, x, y, q) => ({ text: `255 × ln(1 + ${v(c, x, y, q)}) ÷ ln(256) = ${o(c, x, y, q)}.` }), py: () => ['lut = (255 * np.log1p(np.arange(256)) / np.log(256)).round().astype(np.uint8)', 'img = cv2.LUT(img, lut)'] },
    stretch: { name: 'Contrast stretch', cat: 'tone', about: 'Slides and scales the values so the darkest becomes black and the brightest becomes white.', p: [G('c', 'Ignore extremes', 0, 10, 1, 2, '%')],
      run: (im, p, s, info) => { const [a, b] = info.e = ends(im, p); info.badge = `${a} to ${b}`; return lutRun(x => (x - a) * 255 / Math.max(b - a, 1))(im); },
      explain: (c, x, y, q) => { const [a, b] = c.info.e; return { hist: hist(c.used), mark: v(c, x, y, q), text: `The picture runs from ${a} to ${b}. (${v(c, x, y, q)} − ${a}) × 255 ÷ ${Math.max(b - a, 1)}, kept between 0 and 255, = ${o(c, x, y, q)}.` }; },
      py: p => [`lo, hi = np.percentile(img, (${p.c}, ${100 - p.c}), method='lower').astype(int)`, 'lut = np.clip((np.arange(256.0) - lo) * 255 / max(hi - lo, 1), 0, 255).round().astype(np.uint8)', 'img = cv2.LUT(img, lut)'] },
    clahe: { name: 'CLAHE', cat: 'tone', g: 1, about: 'Equalises small tiles separately, with a limit so flat areas do not turn to noise.', p: [G('c', 'Clip limit', 1, 10, 0.5, 3), G('t', 'Tiles per side', 2, 16, 1, 8)], run: (im, p) => clahe(im, p.c, p.t),
      explain: (c, x, y, q, p) => ({ text: `This pixel sits in tile column ${Math.min(p.t, Math.floor(x / (c.img.w / p.t)) + 1)}, row ${Math.min(p.t, Math.floor(y / (c.img.h / p.t)) + 1)}. The equalising curves of the nearest tiles are blended, and they turn ${v(c, x, y)} into ${o(c, x, y)}.` }), py: p => [`img = cv2.createCLAHE(clipLimit=${p.c}, tileGridSize=(${p.t}, ${p.t})).apply(img)`] },

    channel: { name: 'Pick a channel', cat: 'colour', about: 'Shows one ingredient of the colour on its own, as a grey picture.', p: [S('ch', 'Channel', 's', { r: 'Red', g: 'Green', b: 'Blue', h: 'Hue', s: 'Saturation', v: 'Value (brightness)' })],
      run: (im, p) => from(im, i => PART[p.ch](px3(im, i))),
      explain: (c, x, y, q, p) => { const a = px3(c.used, y * c.img.w + x), [h, s, V] = hsv(...a); return { text: `Red ${a[0]}, green ${a[1]}, blue ${a[2]} is the same colour as hue ${h * 2}°, saturation ${s}, value ${V}. ` + (p.ch === 'h' ? `OpenCV stores hue as half its angle, so the result is ${h}.` : `The chosen channel is ${o(c, x, y)}.`) }; },
      py: p => colourPy('rgb'.includes(p.ch) ? [`img = img[:, :, ${'bgr'.indexOf(p.ch)}].copy()  # OpenCV order is blue, green, red`] : [`img = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)[:, :, ${'hsv'.indexOf(p.ch)}].copy()`]), out: 1 },
    satur: { name: 'Saturation', cat: 'colour', about: 'Moves each colour towards grey or away from it, without changing its brightness much.', p: [G('s', 'Amount', 0, 3, 0.1, 1.8, '×')],
      run: (im, p) => { if (im.c === 1) return im; const r = make(im.w, im.h, 3); for (let i = 0; i < r.d.length; i += 3) { const g = .299 * im.d[i] + .587 * im.d[i + 1] + .114 * im.d[i + 2]; for (let q = 0; q < 3; q++) r.d[i + q] = u8(g + p.s * (im.d[i + q] - g)); } return r; },
      explain: (c, x, y, q, p) => { if (c.used.c === 1) return { text: 'The picture is already grey here, so there is no colour to strengthen.' }; const g = .299 * v(c, x, y, 0) + .587 * v(c, x, y, 1) + .114 * v(c, x, y, 2); return { text: `The grey version of this pixel is ${fmt(g)}. ${fmt(g)} + ${fmt(p.s)} × (${v(c, x, y, q)} − ${fmt(g)}), kept between 0 and 255, = ${o(c, x, y, q)}.` }; },
      py: p => ['if img.ndim == 3:', '    grey = img @ np.array([0.114, 0.587, 0.299])', `    img = np.clip(grey[..., None] + ${p.s} * (img - grey[..., None]), 0, 255).round().astype(np.uint8)`] },
    range: { name: 'Colour mask', cat: 'colour', about: 'Turns pixels of one colour white and everything else black.', p: [G('h', 'Hue', 0, 179, 1, 8), G('w', 'Hue tolerance', 2, 60, 1, 12), G('s', 'Least saturation', 0, 255, 5, 120), G('v', 'Least brightness', 0, 255, 5, 80)],
      run: (im, p) => from(im, i => inRange(px3(im, i), p) ? 255 : 0),
      explain: (c, x, y, q, p) => { const a = px3(c.used, y * c.img.w + x), [h, s, V] = hsv(...a), d = Math.min(Math.abs(h - p.h), 180 - Math.abs(h - p.h)); return { text: `Hue ${h} is ${d} away from ${p.h} (${d <= p.w ? 'close enough' : 'too far'}). Saturation ${s} is ${s >= p.s ? 'high enough' : 'too low'} and brightness ${V} is ${V >= p.v ? 'high enough' : 'too low'}. Result: ${o(c, x, y)}.` }; },
      py: p => colourPy(['h, s, v = cv2.split(cv2.cvtColor(img, cv2.COLOR_BGR2HSV))', `d = np.abs(h.astype(int) - ${p.h})`, `img = np.where((np.minimum(d, 180 - d) <= ${p.w}) & (s >= ${p.s}) & (v >= ${p.v}), 255, 0).astype(np.uint8)`]), out: 1 },

    bilateral: { name: 'Bilateral', cat: 'smooth', about: 'Averages neighbours that have a similar value and ignores the rest, so it smooths without blurring edges.', p: [{ ...K(15), def: 9 }, G('s', 'Similar means within', 10, 150, 5, 50)], run: (im, p) => bilateral(im, p.k, p.s),
      explain: (c, x, y, q, p) => { const cells = win(c.used, x, y, q, p.k, reflect), m = v(c, x, y, q); return { k: p.k, cells, text: `${cells.filter(a => Math.abs(a - m) <= p.s).length} of the ${cells.length} neighbours are within ${p.s} of ${m} in this channel. Those count most, and the average comes to ${o(c, x, y, q)}.` }; }, py: p => [`img = cv2.bilateralFilter(img, ${p.k}, ${p.s}, ${p.k / 2})`] },
    motion: { name: 'Motion blur', cat: 'smooth', about: 'Averages along a line, like a camera that moved while the shutter was open.', p: [{ ...K(41), def: 15, label: 'Length' }, S('dir', 'Direction', 'h', { h: 'Sideways', v: 'Up and down', d: 'Diagonal' })], run: (im, p) => motion(im, p.k, p.dir),
      explain: (c, x, y, q, p) => ({ text: `The plain average of ${p.k} pixels in a line through this one = ${o(c, x, y, q)}. It started as ${v(c, x, y, q)}.` }),
      py: p => [p.dir === 'd' ? `kernel = np.eye(${p.k}) / ${p.k}` : `kernel = np.ones((${p.dir === 'h' ? `1, ${p.k}` : `${p.k}, 1`})) / ${p.k}`, 'img = cv2.filter2D(img, -1, kernel)'] },
    unsharp: { name: 'Unsharp mask', cat: 'smooth', about: 'Blurs a copy, sees what the blur removed, and adds that detail back on top.', p: [K(31), G('a', 'Strength', 0.2, 4, 0.2, 1.4)], run: unsharp,
      explain: (c, x, y, q, p) => { const a = v(c, x, y, q), b = at(separable(c.used, kernel1(p.k)), x, y, q); return { text: `The blurred copy is ${b}, so the detail here is ${a} − ${b} = ${fmt(a - b)}. Then ${a} + ${fmt(p.a)} × ${a - b < 0 ? `(${fmt(a - b)})` : a - b}, kept between 0 and 255, = ${o(c, x, y, q)}.` }; }, py: p => [`blur = cv2.GaussianBlur(img, (${p.k}, ${p.k}), 0)`, `img = cv2.addWeighted(img, ${fmt(1 + p.a)}, blur, -${p.a}, 0)`] },

    prewitt: { name: 'Prewitt', cat: 'edge', g: 1, about: 'A simpler cousin of Sobel that counts all three neighbours on each side equally.', p: [], run: slope(PX, PY, 1), explain: slopeNote(PX, PY, 1),
      py: () => ['k = np.array([[-1, 0, 1]] * 3, np.float32)', 'gx = cv2.filter2D(img, cv2.CV_32F, k)', 'gy = cv2.filter2D(img, cv2.CV_32F, k.T)', 'img = cv2.convertScaleAbs(cv2.magnitude(gx, gy))'] },
    scharr: { name: 'Scharr', cat: 'edge', g: 1, about: 'Sobel with better chosen weights, so slanted edges are measured as fairly as straight ones.', p: [], run: slope(CX, CY, .25), explain: slopeNote(CX, CY, .25),
      py: () => ['gx = cv2.Scharr(img, cv2.CV_32F, 1, 0)', 'gy = cv2.Scharr(img, cv2.CV_32F, 0, 1)', 'img = cv2.convertScaleAbs(cv2.magnitude(gx, gy), alpha=0.25)'] },
    dog: { name: 'Difference of Gaussians', cat: 'edge', g: 1, about: 'Subtracts a strong blur from a weak one. What survives is detail of one chosen size.', p: [G('a', 'Weak blur', 1, 15, 2, 3, ' px'), G('b', 'Strong blur', 3, 31, 2, 9, ' px'), G('g', 'Brighten by', 1, 10, 1, 5, '×')],
      run: (im, p) => dog(im, p), explain: (c, x, y, q, p) => { const a = at(separable(c.used, kernel1(p.a)), x, y, 0), b = at(separable(c.used, kernel1(p.b)), x, y, 0); return { text: `Weak blur ${a}, strong blur ${b}. The gap is ${Math.abs(a - b)}, times ${p.g}, capped at 255, = ${o(c, x, y)}.` }; },
      py: p => [`a = cv2.GaussianBlur(img, (${p.a}, ${p.a}), 0)`, `b = cv2.GaussianBlur(img, (${p.b}, ${p.b}), 0)`, `img = cv2.convertScaleAbs(cv2.absdiff(a, b), alpha=${p.g})`] },

    kmeans: { name: 'K-means colours', cat: 'cut', about: 'Finds the few colours that best sum up the picture and repaints every pixel with its nearest one.', p: [G('k', 'Colours', 2, 8, 1, 4)],
      run: (im, p, s, info) => { info.r = kmeans(im, p.k); return info.r.img; },
      explain: (c, x, y) => { const { lab, M } = c.info.r, i = y * c.img.w + x, j = lab[i]; let n = 0; for (const a of lab) if (a === j) n++; const a = px3(c.used, i), f = z => c.img.c === 1 ? String(Math.round(z[0])) : `(${z.map(Math.round).join(', ')})`; return { text: `This pixel is ${f(a)}. Of the ${M.length} group centres, ${f(M[j])} is nearest, so it joins that group with ${Math.round(100 * n / lab.length)}% of the picture.` }; },
      py: p => ['data = np.float32(img.reshape(-1, 1 if img.ndim == 2 else 3))', 'stop = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 25, 0.05)', `_, labels, centres = cv2.kmeans(data, ${p.k}, None, stop, 3, cv2.KMEANS_PP_CENTERS)  # random start, so colours vary slightly`, 'img = centres.round().astype(np.uint8)[labels.ravel()].reshape(img.shape)'] },

    fill: { name: 'Fill holes', cat: 'shape', g: 1, about: 'Fills every black area that is completely surrounded by white.', p: [], run: fillHoles,
      explain: (c, x, y) => { const a = v(c, x, y), b = o(c, x, y); return { text: a > 127 ? 'This pixel was already white, so it stays white.' : b ? 'This dark pixel cannot reach the border without crossing white, so it is a hole and gets filled.' : 'This dark pixel connects to the border, so it is background and stays black.' }; },
      py: () => ['img = np.where(img > 127, 255, 0).astype(np.uint8)', 'outside = cv2.copyMakeBorder(img, 1, 1, 1, 1, cv2.BORDER_CONSTANT, value=0)', 'cv2.floodFill(outside, None, (0, 0), 255)', 'img = img | ~outside[1:-1, 1:-1]'] },
    dist: { name: 'Distance map', cat: 'shape', g: 1, about: 'Gives each white pixel its distance to the nearest black one. Centres of shapes glow brightest.', p: [], run: (im, p, s, info) => { const r = info.r = distance(im); info.badge = `up to ${fmt(r.max)} px`; return r.img; },
      explain: (c, x, y) => { const { D, max } = c.info.r, d = D[y * c.img.w + x]; return { text: d ? `The nearest black pixel is ${fmt(d)} pixels away. The furthest in the picture is ${fmt(max)}, so ${fmt(d)} ÷ ${fmt(Math.max(max, 1))} × 255 = ${o(c, x, y)}.` : 'This pixel is black background, so its distance is 0.' }; },
      py: () => ['d = cv2.distanceTransform(np.where(img > 127, 255, 0).astype(np.uint8), cv2.DIST_L2, cv2.DIST_MASK_PRECISE)', 'img = (d * 255 / max(d.max(), 1)).round().astype(np.uint8)'] },
    skel: { name: 'Skeleton', cat: 'shape', g: 1, about: 'Peels shapes from the outside until only a thin centre line is left.', p: [], run: skeleton,
      explain: (c, x, y) => ({ text: v(c, x, y) <= 127 ? 'This pixel was background from the start.' : o(c, x, y) ? 'Removing this pixel would break the shape or shorten a line, so it survived the peeling.' : 'This pixel was on the outside of its shape at some point and could go without breaking anything, so it was peeled away.' }),
      py: () => ['from skimage.morphology import skeletonize  # pip install scikit-image; may peel a few pixels differently', 'img = skeletonize(img > 127).astype(np.uint8) * 255'] },

    spectrum: { name: 'Frequency map', cat: 'freq', g: 1, about: 'Shows which wave patterns the picture is built from. Slow changes sit in the centre, fine detail near the rim.', p: [], run: spectrum,
      explain: (c, x, y) => { const u = x - (c.img.w >> 1), z = y - (c.img.h >> 1), n = Math.hypot(u, z), m = wave(c.used, x, y); return { text: !n ? `This is the exact centre. It holds the sum of all pixels, so it is always the average brightness times the number of pixels.` : `This dot is a wave that repeats ${Math.abs(u)} times across and ${Math.abs(z)} times down the picture. Its strength is ${Math.round(m).toLocaleString('en')}, drawn on a log scale as ${o(c, x, y)}.` }; },
      py: () => ['F = np.log1p(np.abs(np.fft.fftshift(np.fft.fft2(img))))', 'img = (F * 255 / max(F.max(), 1)).round().astype(np.uint8)'] },
    lowpass: { name: 'Low-pass', cat: 'freq', g: 1, about: 'Keeps slow changes and removes fine waves, which blurs the picture.', p: FP(25), run: (im, p) => { const a = filtered(im, low(p)); return from(im, i => a[i]); },
      explain: (c, x, y, q, p) => ({ text: `Rebuilt from waves that repeat up to about ${p.r} times across the picture, this pixel goes from ${v(c, x, y)} to ${o(c, x, y)}.` }), py: p => [...freqPy(p), 'img = np.clip(np.fft.ifft2(np.fft.ifftshift(F * keep)).real, 0, 255).round().astype(np.uint8)'] },
    highpass: { name: 'High-pass', cat: 'freq', g: 1, about: 'Removes slow changes and keeps fine waves. Middle grey means nothing was left there.', p: FP(15), run: (im, p) => { const f = low(p), a = filtered(im, D => 1 - f(D)); return from(im, i => 128 + a[i]); },
      explain: (c, x, y, q, p) => ({ text: `Without the slow waves, what is left at this pixel is ${fmt(o(c, x, y) - 128)}. Adding 128 so negatives can be seen gives ${o(c, x, y)}.` }), py: p => [...freqPy(p), 'img = np.clip(128 + np.fft.ifft2(np.fft.ifftshift(F * (1 - keep))).real, 0, 255).round().astype(np.uint8)'] },

    harris: { name: 'Harris corners', cat: 'feature', g: 1, out: 3, about: 'Marks points where brightness changes in every direction, such as the corner of a window.', p: [G('t', 'Strength needed', 1, 30, 1, 4, '%')],
      run: (im, p, s, info) => { const r = info.r = harris(im, p); info.badge = `${r.n} corners`; return r.img; },
      explain: (c, x, y, q, p) => { const { R, max, a, b } = c.info.r, i = y * c.img.w + x, z = R[i] / Math.max(max, 1) * 100; return { k: 5, cells: win(c.used, x, y, 0, 5, reflect), text: (R[i] < 0 && Math.max(a[i], b[i]) > 500 ? `Brightness changes in one direction only, so this is an edge, not a corner.` : z > p.t ? `The corner score here is ${fmt(z)}% of the strongest, which passes ${p.t}%. It gets a red dot if no neighbour scores higher.` : `The corner score here is ${fmt(Math.max(z, 0))}% of the strongest, below the ${p.t}% needed.`) }; },
      py: p => ['r = cv2.cornerHarris(np.float32(img), 3, 3, 0.04)', `peaks = (r == cv2.dilate(r, np.ones((7, 7)))) & (r > ${p.t / 100} * r.max())`, "print('corners:', peaks.sum())", 'img = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)', 'img[cv2.dilate(peaks.astype(np.uint8), np.ones((5, 5))) > 0] = (60, 40, 255)'] },
    hough: { name: 'Hough lines', cat: 'feature', g: 1, out: 3, about: 'Every edge pixel votes for all the lines it could lie on. Lines with many votes are drawn in red. Needs an edge picture first.', p: [G('t', 'Votes needed', 20, 300, 5, 90)],
      run: (im, p, s, info) => { const r = info.r = hough(im, p.t); info.badge = r.L.length > 20 ? `20 of ${r.L.length} lines` : `${r.L.length} lines`; return r.img; },
      explain: (c, x, y) => { const L = c.info.r.L; return { text: (v(c, x, y) > 127 ? 'This is an edge pixel, so it cast 180 votes, one for each angle. ' : 'This is not an edge pixel, so it cast no votes. ') + (L.length ? `The winning line got ${L[0][0]} votes.` : 'No line got enough votes. Lower the number needed, or add Canny before this block.') }; },
      py: p => ['edges = np.where(img > 127, 255, 0).astype(np.uint8)', `lines = cv2.HoughLines(edges, 1, np.pi / 180, ${p.t})`, 'lines = [] if lines is None else lines.reshape(-1, lines.shape[-1])', "print('lines:', len(lines))", 'img = cv2.cvtColor((img * 0.55).astype(np.uint8), cv2.COLOR_GRAY2BGR)', 'for rho, theta in [l[:2] for l in lines[:20]]:', '    c, s = np.cos(theta), np.sin(theta)', '    a, b = (int(c * rho - 2000 * s), int(s * rho + 2000 * c)), (int(c * rho + 2000 * s), int(s * rho - 2000 * c))', '    cv2.line(img, a, b, (60, 40, 255), 2)'] },
    lbp: { name: 'Local binary pattern', cat: 'feature', g: 1, about: 'Describes the texture around each pixel as an 8-digit yes or no code.', p: [], run: im => { const r = make(im.w, im.h, 1); for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) { let t = 0; const m = im.d[y * im.w + x]; for (let i = 0; i < 8; i++) if (im.d[clampI(y + RING[i][1], im.h) * im.w + clampI(x + RING[i][0], im.w)] >= m) t |= 1 << i; r.d[y * im.w + x] = t; } return r; },
      explain: (c, x, y) => { const b = lbpAt(c.used, x, y); return { k: 3, cells: win(c.used, x, y, 0, 3, clampI), text: `Going clockwise from the top left, is each neighbour at least ${v(c, x, y)}? ${b.map(z => z ? 'yes' : 'no').join(', ')}. Read as the digits of a binary number, that is ${o(c, x, y)}.` }; },
      py: () => ["p = np.pad(img, 1, mode='edge')", 'h, w = img.shape', 'ring = [(0, 0), (0, 1), (0, 2), (1, 2), (2, 2), (2, 1), (2, 0), (1, 0)]  # clockwise from top left', 'code = sum((p[y:y + h, x:x + w] >= img).astype(int) << i for i, (y, x) in enumerate(ring))', 'img = code.astype(np.uint8)'] },
    hog: { name: 'HOG', cat: 'feature', g: 1, about: 'Splits the picture into cells and draws which edge directions dominate in each one.', p: [S('s', 'Cell size', '8', { 8: '8 × 8', 16: '16 × 16' })], run: (im, p, s, info) => { info.r = hog(im, +p.s); return info.r.img; },
      explain: (c, x, y, q, p) => { const { C, cw, ch } = c.info.r, s = +p.s, i = Math.min(ch - 1, y / s | 0) * cw + Math.min(cw - 1, x / s | 0), h = C[i]; if (!h) return { text: 'The picture is smaller than one cell.' }; const t = h.reduce((a, b) => a + b, 0), m = h.indexOf(Math.max(...h)); return { text: t < s * s ? 'This cell is almost flat, so no direction stands out.' : `In this ${s} × ${s} cell, ${Math.round(100 * h[m] / t)}% of the change in brightness points between ${m * 20}° and ${m * 20 + 20}°. The lines drawn run along the edges, at right angles to that.` }; },
      py: p => ['from skimage.feature import hog  # pip install scikit-image', `features, view = hog(img, orientations=9, pixels_per_cell=(${p.s}, ${p.s}), cells_per_block=(2, 2), visualize=True)`, "print('numbers describing the picture:', features.size)", 'img = np.clip(view * 255 / max(view.max(), 1e-9), 0, 255).astype(np.uint8)  # drawn a little differently here'] },

    flip: { name: 'Flip', cat: 'geo', about: 'Mirrors the picture. Values stay the same, only their places change.', p: [S('d', 'Direction', 'h', { h: 'Left and right', v: 'Top and bottom', b: 'Both' })],
      run: (im, p) => { const r = make(im.w, im.h, im.c); for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) { const [a, b] = mirror(im, p.d, x, y); for (let q = 0; q < im.c; q++) r.d[(y * im.w + x) * im.c + q] = im.d[(b * im.w + a) * im.c + q]; } return r; },
      explain: (c, x, y, q, p) => { const [a, b] = mirror(c.used, p.d, x, y); return { text: `This spot now shows the pixel that was at column ${a}, row ${b}: ${o(c, x, y, q)}.` }; }, py: p => [`img = cv2.flip(img, ${{ h: 1, v: 0, b: -1 }[p.d]})`] },
    rotate: { name: 'Rotate and zoom', cat: 'geo', about: 'Turns and scales the picture around its centre, mixing neighbours where a pixel lands between them.', p: [G('a', 'Angle', -180, 180, 1, 20, '°'), G('s', 'Zoom', 0.3, 3, 0.1, 1, '×')], run: rotate,
      explain: (c, x, y, q, p) => { const [a, b] = back(c.used, p, x, y), inn = a > -1 && b > -1 && a < c.img.w && b < c.img.h; return { text: inn ? `Working backwards, this spot comes from column ${fmt(a)}, row ${fmt(b)}. That falls between pixels, so the four around it are blended: ${o(c, x, y, q)}.` : `Working backwards, this spot comes from outside the picture (column ${fmt(a)}, row ${fmt(b)}), so it is filled with black.` }; },
      py: p => ['h, w = img.shape[:2]', `M = cv2.getRotationMatrix2D(((w - 1) / 2, (h - 1) / 2), ${p.a}, ${p.s})`, 'img = cv2.warpAffine(img, M, (w, h))'] },
    pixelate: { name: 'Pixelate', cat: 'geo', about: 'Shows what the same picture looks like with far fewer pixels.', p: [G('k', 'Tile size', 2, 40, 1, 10, ' px')], run: (im, p) => pixelate(im, p.k),
      explain: (c, x, y, q, p) => ({ text: `This pixel belongs to the ${p.k} × ${p.k} tile that starts at column ${x - x % p.k}, row ${y - y % p.k}. The whole tile becomes its average: ${o(c, x, y, q)}.` }),
      py: p => ['h, w = img.shape[:2]', `for y in range(0, h, ${p.k}):`, `    for x in range(0, w, ${p.k}):`, `        tile = img[y:y + ${p.k}, x:x + ${p.k}]`, '        tile[:] = tile.mean(axis=(0, 1)).round()'] },

    gnoise: { name: 'Add grain', cat: 'mix', about: 'Nudges every pixel up or down by a random amount, like a photo taken in poor light.', p: [G('s', 'Strength', 5, 80, 5, 25)], run: (im, p) => { const r = make(im.w, im.h, im.c); for (let i = 0; i < r.d.length; i++) r.d[i] = u8(im.d[i] + p.s * bell(i)); return r; },
      explain: (c, x, y, q) => { const a = v(c, x, y, q), b = o(c, x, y, q); return { text: `The random nudge here moved ${a} to ${b}, a change of ${fmt(b - a)}.` }; }, py: p => [`noise = np.random.default_rng(0).normal(0, ${p.s}, img.shape)  # different grain each seed`, 'img = np.clip(img + noise, 0, 255).round().astype(np.uint8)'] },
  });
  if (typeof module !== 'undefined') module.exports = E;
})();
