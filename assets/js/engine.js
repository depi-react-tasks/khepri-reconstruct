/* Khepri — on-device analysis and reconstruction.
   Everything here runs in the browser on the user's own photograph.
   No network calls, no model, no upload. */

const Engine = (() => {

  const WORK_MAX = 2000;   // working resolution, longest side

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }

  function loadImageFromFile(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
      img.src = url;
    });
  }

  function loadImageFromURL(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  /* Draw an image into a working canvas at a bounded size. */
  function toWorkingCanvas(img) {
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
    const scale = Math.min(1, WORK_MAX / Math.max(w, h));
    w = Math.max(1, Math.round(w * scale));
    h = Math.max(1, Math.round(h * scale));
    const c = makeCanvas(w, h);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    return c;
  }

  /* ───────── background + foreground ───────── */
  function medianBorder(data, w, h) {
    const rs = [], gs = [], bs = [];
    const band = Math.max(2, Math.round(Math.min(w, h) * 0.02));
    const stepX = Math.max(1, Math.round(w / 220));
    const stepY = Math.max(1, Math.round(h / 220));
    const push = (x, y) => {
      const i = (y * w + x) * 4;
      rs.push(data[i]); gs.push(data[i + 1]); bs.push(data[i + 2]);
    };
    for (let y = 0; y < h; y += stepY) {
      for (let b = 0; b < band; b += 1) { push(b, y); push(w - 1 - b, y); }
    }
    for (let x = 0; x < w; x += stepX) {
      for (let b = 0; b < band; b += 1) { push(x, b); push(x, h - 1 - b); }
    }
    const med = (a) => { a.sort((p, q) => p - q); return a[a.length >> 1]; };
    return { r: med(rs), g: med(gs), b: med(bs) };
  }

  function otsu(gray, n) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < n; i++) hist[gray[i]]++;
    let sum = 0;
    for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sumB = 0, wB = 0, best = 0, bestVar = -1;
    for (let t = 0; t < 256; t++) {
      wB += hist[t];
      if (!wB) continue;
      const wF = n - wB;
      if (!wF) break;
      sumB += t * hist[t];
      const mB = sumB / wB, mF = (sum - sumB) / wF;
      const between = wB * wF * (mB - mF) * (mB - mF);
      if (between > bestVar) { bestVar = between; best = t; }
    }
    return best;
  }

  function components(fg, w, h) {
    const n = w * h;
    const label = new Int32Array(n).fill(-1);
    const raw = [];
    const stack = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      if (!fg[i] || label[i] !== -1) continue;
      let sp = 0;
      stack[sp++] = i;
      label[i] = raw.length;
      let area = 0, x0 = w, y0 = h, x1 = 0, y1 = 0, sx = 0, sy = 0;
      while (sp) {
        const p = stack[--sp];
        const x = p % w, y = (p - x) / w;
        area++; sx += x; sy += y;
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && fg[p - 1] && label[p - 1] === -1) { label[p - 1] = label[p]; stack[sp++] = p - 1; }
        if (x < w - 1 && fg[p + 1] && label[p + 1] === -1) { label[p + 1] = label[p]; stack[sp++] = p + 1; }
        if (y > 0 && fg[p - w] && label[p - w] === -1) { label[p - w] = label[p]; stack[sp++] = p - w; }
        if (y < h - 1 && fg[p + w] && label[p + w] === -1) { label[p + w] = label[p]; stack[sp++] = p + w; }
      }
      raw.push({ area, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, cx: sx / area, cy: sy / area });
    }

    const merged = raw;

    const maxA = raw.reduce((m, c) => (c.area > m ? c.area : m), 0);
    const minArea = Math.max(180, Math.round(n * 0.0012), Math.round(maxA * 0.05));
    const kept = merged.filter(c => c.area >= minArea)
      .sort((a, b) => b.area - a.area)
      .slice(0, 40);
    kept.forEach((c, i) => { c.index = i; c.no = i + 1; });
    return { label, comps: kept };
  }

  /* The axis of the object itself: scored only on pixels that belong to the main
     region and have a partner across the line, so a shelf edge, a frame or a
     wall behind the object cannot pull the axis off it. */
  function symmetryAxisOf(data, fg, w, h, comp) {
    if (!comp || comp.w < 24) return null;
    const stepX = Math.max(1, Math.round(w / 500));
    const stepY = Math.max(2, Math.round(h / 170));
    const lo = Math.max(2, Math.round(comp.cx - comp.w * 0.3));
    const hi = Math.min(w - 3, Math.round(comp.cx + comp.w * 0.3));
    const cand = Math.max(1, Math.round(w / 400));
    let best = null;
    for (let x0 = lo; x0 <= hi; x0 += cand) {
      let sum = 0, n = 0;
      for (let y = comp.y; y < comp.y + comp.h; y += stepY) {
        for (let x = comp.x; x < comp.x + comp.w; x += stepX) {
          const mx = Math.round(2 * x0 - x);
          if (mx < comp.x || mx >= comp.x + comp.w) continue;
          const a = y * w + x, b = y * w + mx;
          if (!fg[a] || !fg[b]) continue;
          const pa = a * 4, pb = b * 4;
          sum += Math.abs(data[pa] - data[pb]) + Math.abs(data[pa + 1] - data[pb + 1]) + Math.abs(data[pa + 2] - data[pb + 2]);
          n++;
        }
      }
      if (n < comp.area * 0.05) continue;
      const score = sum / n;
      if (!best || score < best.score) best = { x: x0, score, support: n };
    }
    return best;
  }

  function symmetryAxis(data, fg, w, h) {
    const stepX = Math.max(1, Math.round(w / 500));
    const stepY = Math.max(2, Math.round(h / 170));
    const lo = Math.round(w * 0.28), hi = Math.round(w * 0.72);
    const cand = Math.max(2, Math.round(w / 260));
    let best = { x: w / 2, score: Infinity };
    for (let x0 = lo; x0 <= hi; x0 += cand) {
      let sum = 0, n = 0;
      const left = Math.max(0, Math.floor(2 * x0) - (w - 1));
      const right = Math.min(w - 1, Math.floor(2 * x0));
      for (let y = 0; y < h; y += stepY) {
        for (let x = left; x <= right; x += stepX) {
          const mx = Math.round(2 * x0 - x);
          if (mx < 0 || mx >= w) continue;
          const a = (y * w + x), b = (y * w + mx);
          if (!fg[a] && !fg[b]) continue;
          const pa = a * 4, pb = b * 4;
          sum += Math.abs(data[pa] - data[pb]) + Math.abs(data[pa + 1] - data[pb + 1]) + Math.abs(data[pa + 2] - data[pb + 2]);
          n++;
        }
      }
      if (n < (w * h) / 60) continue;
      const score = sum / n;
      if (score < best.score) best = { x: x0, score, support: n };
    }
    return best;
  }

  function edges(data, w, h) {
    const n = w * h;
    const gray = new Float32Array(n);
    for (let i = 0, p = 0; i < n; i++, p += 4) gray[i] = (data[p] * 299 + data[p + 1] * 587 + data[p + 2] * 114) / 1000;
    const mag = new Uint8Array(n);
    let count = 0;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const gx = -gray[i - w - 1] - 2 * gray[i - 1] - gray[i + w - 1] + gray[i - w + 1] + 2 * gray[i + 1] + gray[i + w + 1];
        const gy = -gray[i - w - 1] - 2 * gray[i - w] - gray[i - w + 1] + gray[i + w - 1] + 2 * gray[i + w] + gray[i + w + 1];
        const m = Math.sqrt(gx * gx + gy * gy) * 0.25;
        mag[i] = m > 255 ? 255 : m;
        if (mag[i] > 110) count++;
      }
    }
    return { mag, count };
  }

  /* The background is rarely one colour: a wall, a shelf, a printed backdrop.
     Cluster the border pixels and test against the nearest cluster, so a shadow
     band or a watermark on the wall cannot be read as part of the object. */
  function borderClusters(data, w, h, k) {
    const band = Math.max(2, Math.round(Math.min(w, h) * 0.02));
    const stepX = Math.max(1, Math.round(w / 160));
    const stepY = Math.max(1, Math.round(h / 160));
    const pts = [];
    const push = (x, y) => { const i = (y * w + x) * 4; pts.push([data[i], data[i + 1], data[i + 2]]); };
    for (let y = 0; y < h; y += stepY) for (let b = 0; b < band; b++) { push(b, y); push(w - 1 - b, y); }
    for (let x = 0; x < w; x += stepX) for (let b = 0; b < band; b++) { push(x, b); push(x, h - 1 - b); }
    if (pts.length < k * 8) return [[128, 128, 128]];
    const centres = [];
    for (let i = 0; i < k; i++) centres.push(pts[Math.floor((i + 0.5) * pts.length / k)].slice());
    for (let it = 0; it < 6; it++) {
      const sums = centres.map(() => [0, 0, 0, 0]);
      for (const p of pts) {
        let bi = 0, bd = Infinity;
        for (let c = 0; c < centres.length; c++) {
          const q = centres[c];
          const d = Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]);
          if (d < bd) { bd = d; bi = c; }
        }
        const sm = sums[bi]; sm[0] += p[0]; sm[1] += p[1]; sm[2] += p[2]; sm[3]++;
      }
      for (let c = 0; c < centres.length; c++) {
        const sm = sums[c];
        if (sm[3] > 0) centres[c] = [sm[0] / sm[3], sm[1] / sm[3], sm[2] / sm[3]];
      }
    }
    return centres;
  }

  /* Colour clusters over the whole photograph. A cluster that lives mostly on
     the border is background; the rest is object. This copes with a wall, a
     printed backdrop and a shelf in one frame, where a single median colour
     does not. */
  function colourClusters(data, w, h, k) {
    const step = Math.max(1, Math.round(Math.sqrt((w * h) / 9000)));
    const pts = [];
    for (let y = 0; y < h; y += step) {
      for (let x = 0; x < w; x += step) {
        const i = (y * w + x) * 4;
        pts.push([data[i], data[i + 1], data[i + 2], x, y]);
      }
    }
    if (pts.length < k * 20) return { centres: [[128, 128, 128]], isBg: [false] };
    const centres = [];
    for (let c = 0; c < k; c++) centres.push(pts[Math.floor((c + 0.5) * pts.length / k)].slice(0, 3));
    const assign = new Int32Array(pts.length);
    for (let it = 0; it < 8; it++) {
      for (let pi = 0; pi < pts.length; pi++) {
        let bi = 0, bd = Infinity;
        for (let c = 0; c < k; c++) {
          const q = centres[c];
          const dr = pts[pi][0] - q[0], dg = pts[pi][1] - q[1], db = pts[pi][2] - q[2];
          const d = dr * dr + dg * dg + db * db;
          if (d < bd) { bd = d; bi = c; }
        }
        assign[pi] = bi;
      }
      const sums = [];
      for (let c = 0; c < k; c++) sums.push([0, 0, 0, 0]);
      for (let pi = 0; pi < pts.length; pi++) {
        const s = sums[assign[pi]];
        s[0] += pts[pi][0]; s[1] += pts[pi][1]; s[2] += pts[pi][2]; s[3]++;
      }
      for (let c = 0; c < k; c++) {
        const s = sums[c];
        if (s[3]) centres[c] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]];
      }
    }
    const band = Math.max(2, Math.round(Math.min(w, h) * 0.03));
    const tot = new Array(k).fill(0), onEdge = new Array(k).fill(0);
    for (let pi = 0; pi < pts.length; pi++) {
      const c = assign[pi];
      tot[c]++;
      const x = pts[pi][3], y = pts[pi][4];
      if (x < band || y < band || x >= w - band || y >= h - band) onEdge[c]++;
    }
    let borderTotal = 0, maxShare = 0;
    for (let c = 0; c < k; c++) borderTotal += onEdge[c];
    for (let c = 0; c < k; c++) {
      const sh = borderTotal ? onEdge[c] / borderTotal : 0;
      if (sh > maxShare) maxShare = sh;
    }
    const isBg = centres.map((_, c) => {
      const sh = borderTotal ? onEdge[c] / borderTotal : 0;
      return sh >= maxShare * 0.35 && sh > 0.05;
    });
    return { centres, isBg };
  }

  function foreground(data, w, h) {
    const n = w * h;
    const bg = medianBorder(data, w, h);
    const fg = new Uint8Array(n);
    const gray = new Uint8Array(n);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      gray[i] = (data[p] * 299 + data[p + 1] * 587 + data[p + 2] * 114) / 1000;
    }
    let count = 0;
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const d = Math.abs(data[p] - bg.r) + Math.abs(data[p + 1] - bg.g) + Math.abs(data[p + 2] - bg.b);
      if (d > 78) { fg[i] = 1; count++; }
    }
    let frac = count / n;
    if (frac < 0.035 || frac > 0.965) {
      // fall back to a luminance threshold when the border is not a clean background
      const t = otsu(gray, n);
      const bgLum = (bg.r * 299 + bg.g * 587 + bg.b * 114) / 1000;
      const light = bgLum < 128;
      count = 0;
      for (let i = 0; i < n; i++) {
        const on = light ? gray[i] > t : gray[i] < t;
        fg[i] = on ? 1 : 0;
        if (on) count++;
      }
      frac = count / n;
    }
    return { fg, bg, frac };
  }

  /* ───────── suggested damage region ───────── */
  /* The object's run on each row, as its longest unbroken stretch. Taking the
     first and last object pixel instead would let a watermark, a shelf edge or
     a strip of wall drag the silhouette out to the frame. */
  function rowExtents(fg, w, h, c) {
    const L = new Int32Array(h).fill(-1), R = new Int32Array(h).fill(-1);
    const W = new Int32Array(h);
    for (let y = c.y; y < c.y + c.h; y++) {
      let bestS = -1, bestE = -1, curS = -1;
      for (let x = c.x; x < c.x + c.w; x++) {
        if (fg[y * w + x]) {
          if (curS < 0) curS = x;
          const len = x - curS;
          if (len > bestE - bestS) { bestS = curS; bestE = x; }
        } else {
          curS = -1;
        }
      }
      if (bestS >= 0) { L[y] = bestS; R[y] = bestE; W[y] = bestE - bestS + 1; }
    }
    // Rows far wider than the object's usual width are not this object's row.
    const widths = [];
    for (let y = c.y; y < c.y + c.h; y++) if (W[y] > 0) widths.push(W[y]);
    widths.sort((a, b) => a - b);
    const medW = widths.length ? widths[widths.length >> 1] : 0;
    if (medW > 0) {
      for (let y = 0; y < h; y++) if (W[y] > medW * 2.2) { L[y] = -1; R[y] = -1; }
    }
    return { L, R };
  }

  /* Where the silhouette is short on one side of the axis, the missing part is
     the mirror of the longer side. This is what lets a half-broken object
     produce a damage region without anyone painting it. */
  function fillHoles(fg, w, h, c) {
    const out = fg.slice();
    const seen = new Uint8Array(w * h);
    const stack = new Int32Array(w * h);
    let sp = 0;
    const push = (x, y) => {
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      const i = y * w + x;
      if (out[i] || seen[i]) return;
      seen[i] = 1; stack[sp++] = i;
    };
    for (let x = c.x; x < c.x + c.w; x++) { push(x, c.y); push(x, c.y + c.h - 1); }
    for (let y = c.y; y < c.y + c.h; y++) { push(c.x, y); push(c.x + c.w - 1, y); }
    while (sp) {
      const p = stack[--sp];
      const x = p % w, y = (p - x) / w;
      push(x - 1, y); push(x + 1, y); push(x, y - 1); push(x, y + 1);
    }
    for (let y = c.y; y < c.y + c.h; y++) {
      for (let x = c.x; x < c.x + c.w; x++) {
        const i = y * w + x;
        if (!out[i] && !seen[i]) out[i] = 1;
      }
    }
    return out;
  }

  function medianSmooth(arr, h, win) {
    const out = new Int32Array(h);
    const half = win >> 1;
    for (let y = 0; y < h; y++) {
      const vals = [];
      for (let k = -half; k <= half; k++) {
        const yy = y + k;
        if (yy < 0 || yy >= h) continue;
        if (arr[yy] < 0) continue;
        vals.push(arr[yy]);
      }
      if (!vals.length) { out[y] = -1; continue; }
      vals.sort((a, b) => a - b);
      out[y] = vals[vals.length >> 1];
    }
    return out;
  }

  function silhouetteDeficit(fg, w, h, c, ax, mask) {
    const ex = rowExtents(fg, w, h, c);
    const L = medianSmooth(ex.L, h, 15), R = medianSmooth(ex.R, h, 15);
    const maxRun = Math.max(8, Math.round(c.w * 0.55));
    let filled = 0;
    for (let y = c.y; y < c.y + c.h; y++) {
      if (L[y] < 0) continue;
      const left = ax - L[y], right = R[y] - ax;
      if (left < -2 || right < -2) continue;
      if (right - left > 3) {
        const from = Math.max(c.x, Math.round(2 * ax - R[y]));
        const to = L[y] - 1;
        const run = to - from + 1;
        if (run > 2 && run <= maxRun) {
          for (let x = from; x <= to; x++) { const i = y * w + x; if (!fg[i]) { mask[i] = 1; filled++; } }
        }
      } else if (left - right > 3) {
        const from = R[y] + 1;
        const to = Math.min(c.x + c.w - 1, Math.round(2 * ax - L[y]));
        const run = to - from + 1;
        if (run > 2 && run <= maxRun) {
          for (let x = from; x <= to; x++) { const i = y * w + x; if (!fg[i]) { mask[i] = 1; filled++; } }
        }
      }
    }
    return filled;
  }

  /* Background fully enclosed by the object is a cavity: a chunk knocked out of
     the middle, not a change to the outline. */
  function interiorHoles(fg, w, h, c, mask) {
    const seen = new Uint8Array(w * h);
    const stack = new Int32Array(w * h);
    let sp = 0;
    const push = (x, y) => {
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      const i = y * w + x;
      if (fg[i] || seen[i]) return;
      seen[i] = 1; stack[sp++] = i;
    };
    for (let x = c.x; x < c.x + c.w; x++) { push(x, c.y); push(x, c.y + c.h - 1); }
    for (let y = c.y; y < c.y + c.h; y++) { push(c.x, y); push(c.x + c.w - 1, y); }
    while (sp) {
      const p = stack[--sp];
      const x = p % w, y = (p - x) / w;
      push(x - 1, y); push(x + 1, y); push(x, y - 1); push(x, y + 1);
    }
    // Only real cavities: a region that is small against the object. A big
    // enclosed area is the wall behind it, not a chunk knocked out of it.
    const holes = new Uint8Array(w * h);
    for (let y = c.y; y < c.y + c.h; y++) {
      for (let x = c.x; x < c.x + c.w; x++) {
        const i = y * w + x;
        if (!fg[i] && !seen[i]) holes[i] = 1;
      }
    }
    const maxHole = Math.max(24, Math.round(c.area * 0.06));
    const stack2 = new Int32Array(w * h);
    const done = new Uint8Array(w * h);
    let filled = 0;
    for (let i = 0; i < holes.length; i++) {
      if (!holes[i] || done[i]) continue;
      let sp2 = 0;
      const cells = [];
      stack2[sp2++] = i; done[i] = 1;
      while (sp2) {
        const p = stack2[--sp2];
        cells.push(p);
        const x = p % w, y = (p - x) / w;
        const nb = [];
        if (x > 0) nb.push(p - 1);
        if (x < w - 1) nb.push(p + 1);
        if (y > 0) nb.push(p - w);
        if (y < h - 1) nb.push(p + w);
        for (const q of nb) if (holes[q] && !done[q]) { done[q] = 1; stack2[sp2++] = q; }
      }
      if (cells.length <= maxHole) for (const p of cells) { mask[p] = 1; filled++; }
    }
    return filled;
  }

  /* Morphological opening: removes thin bands and speckle so the silhouette
     being measured is the object, not noise on the wall behind it. */
  function erode(mask, w, h, r) {
    let src = mask;
    for (let pass = 0; pass < r; pass++) {
      const out = new Uint8Array(src.length);
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          if (src[i] && src[i - 1] && src[i + 1] && src[i - w] && src[i + w]) out[i] = 1;
        }
      }
      src = out;
    }
    return src;
  }

  function openMask(src, w, h, r) {
    const e = erode(src, w, h, r);
    const out = e.slice();
    dilate(out, w, h, r);
    return out;
  }

  function largestComponent(fg, w, h) {
    const label = new Int32Array(w * h).fill(-1);
    const stack = new Int32Array(w * h);
    let best = null, idx = 0;
    for (let i = 0; i < w * h; i++) {
      if (!fg[i] || label[i] !== -1) continue;
      let sp = 0, area = 0;
      stack[sp++] = i; label[i] = idx;
      while (sp) {
        const p = stack[--sp];
        const x = p % w, y = (p - x) / w;
        area++;
        if (x > 0 && fg[p - 1] && label[p - 1] === -1) { label[p - 1] = idx; stack[sp++] = p - 1; }
        if (x < w - 1 && fg[p + 1] && label[p + 1] === -1) { label[p + 1] = idx; stack[sp++] = p + 1; }
        if (y > 0 && fg[p - w] && label[p - w] === -1) { label[p - w] = idx; stack[sp++] = p - w; }
        if (y < h - 1 && fg[p + w] && label[p + w] === -1) { label[p + w] = idx; stack[sp++] = p + w; }
      }
      if (!best || area > best.area) best = { area, idx };
      idx++;
    }
    if (!best) return fg;
    const out = new Uint8Array(w * h);
    for (let i = 0; i < out.length; i++) if (label[i] === best.idx) out[i] = 1;
    return out;
  }

  /* A suggested region is only believable where it meets the object. Anything
     floating in the background is noise from the photograph, not damage. */
  function keepConnectedTo(mask, obj, w, h, pad) {
    const halo = obj.slice();
    dilate(halo, w, h, pad);
    const seen = new Uint8Array(w * h);
    const stack = new Int32Array(w * h);
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i] || seen[i]) continue;
      let sp = 0, touches = false;
      const cells = [];
      stack[sp++] = i; seen[i] = 1;
      while (sp) {
        const p = stack[--sp];
        cells.push(p);
        if (halo[p]) touches = true;
        const x = p % w, y = (p - x) / w;
        const nb = [];
        if (x > 0) nb.push(p - 1);
        if (x < w - 1) nb.push(p + 1);
        if (y > 0) nb.push(p - w);
        if (y < h - 1) nb.push(p + w);
        for (const q of nb) if (mask[q] && !seen[q]) { seen[q] = 1; stack[sp++] = q; }
      }
      if (!touches) for (const p of cells) mask[p] = 0;
    }
  }

  /* Of the candidate regions, keep the one whose edge against the object is the
     roughest: a fracture surface is broken and grainy, an intact outline is
     smooth. This is what stops a shadow or a watermark from being completed. */
  function pickRoughest(mask, edgeMag, fg, w, h) {
    const seen = new Uint8Array(w * h);
    const stack = new Int32Array(w * h);
    const blobs = [];
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i] || seen[i]) continue;
      let sp = 0;
      const cells = [];
      stack[sp++] = i; seen[i] = 1;
      while (sp) {
        const p = stack[--sp];
        cells.push(p);
        const x = p % w, y = (p - x) / w;
        const nb = [];
        if (x > 0) nb.push(p - 1);
        if (x < w - 1) nb.push(p + 1);
        if (y > 0) nb.push(p - w);
        if (y < h - 1) nb.push(p + w);
        for (const q of nb) if (mask[q] && !seen[q]) { seen[q] = 1; stack[sp++] = q; }
      }
      let edgeSum = 0, edgeN = 0;
      for (const p of cells) {
        const x = p % w, y = (p - x) / w;
        const nb = [];
        if (x > 0) nb.push(p - 1);
        if (x < w - 1) nb.push(p + 1);
        if (y > 0) nb.push(p - w);
        if (y < h - 1) nb.push(p + w);
        for (const q of nb) if (fg[q]) { edgeSum += edgeMag[q]; edgeN++; }
      }
      blobs.push({ cells, area: cells.length, rough: edgeN ? edgeSum / edgeN : 0 });
    }
    if (!blobs.length) return;
    blobs.sort((a, b) => (b.rough * Math.sqrt(b.area)) - (a.rough * Math.sqrt(a.area)));
    const keep = new Uint8Array(w * h);
    const best = blobs[0].rough * Math.sqrt(blobs[0].area);
    for (const b of blobs) {
      if (b.rough * Math.sqrt(b.area) >= best * 0.55) for (const p of b.cells) keep[p] = 1;
    }
    mask.set(keep);
  }

  function suggestMask(fg, w, h, comps, axis, edgeMag) {
    const mask = new Uint8Array(w * h);
    if (!comps.length) return mask;

    let total = 0, main = comps[0];
    for (const c of comps) { total += c.area; if (c.area > main.area) main = c; }

    // Loose pieces on a table have no single missing area: the join map is the
    // useful output. One dominant object with debris or lettering around it is
    // not that, and must still get a damage region.
    // Loose pieces on a table have no single missing area: the join map is the
    // useful output. But one dominant object with debris or lettering around it
    // is not that, and must still get a region.
    if (comps.length >= 3 && main.area / total < 0.45) return mask;

    /* Whatever the object has on one side of the axis and lacks on the other is
       the missing part, pixel by pixel, so the whole broken area is covered. */
    const mirror = (ax) => {
      let n = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          if (!fg[i]) continue;
          if (x > ax) continue;
          const mx = Math.round(2 * ax - x);
          if (mx < 0 || mx >= w) continue;
          const j = y * w + mx;
          if (!fg[j]) { mask[j] = 1; n++; }
        }
      }
      return n;
    };

    let n = mirror(axis.x);
    if (n === 0) { n = mirror(main.cx); if (n > 0) axis.x = main.cx; }

    if (n > 0) {
      dilate(mask, w, h, 3);
      dilate(mask, w, h, 1);
    }
    return mask;
  }

  /* A cut edge stays tall right up to the boundary; a natural silhouette tapers
     to nothing. If one side of the object is cut, that side is the midline. */
  function cutEdgeAxis(fg, w, h, comps) {
    const c = comps[0];
    if (!c || c.w < 20) return 0;
    const prof = new Int32Array(w);
    for (let y = c.y; y < c.y + c.h; y++) {
      for (let x = c.x; x < c.x + c.w; x++) if (fg[y * w + x]) prof[x]++;
    }
    let max = 0;
    for (let x = c.x; x < c.x + c.w; x++) if (prof[x] > max) max = prof[x];
    if (!max) return 0;
    const left = prof[c.x] / max, right = prof[c.x + c.w - 1] / max;
    if (right > 0.5 && right >= left) return c.x + c.w - 2;
    if (left > 0.5) return c.x + 1;
    return 0;
  }

  function dilate(mask, w, h, r) {
    let src = mask;
    for (let pass = 0; pass < r; pass++) {
      const out = new Uint8Array(src.length);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          if (src[i]) { out[i] = 1; continue; }
          if ((x > 0 && src[i - 1]) || (x < w - 1 && src[i + 1]) ||
              (y > 0 && src[i - w]) || (y < h - 1 && src[i + w])) out[i] = 1;
        }
      }
      src = out;
    }
    if (src !== mask) mask.set(src);
  }

  /* ───────── boundary signature per fragment (for the join log) ───────── */
  function boundarySignatures(data, fg, w, h, comps) {
    const sigs = [];
    for (const c of comps) {
      const hist = new Float32Array(64);
      let total = 0;
      for (let y = c.y; y < c.y + c.h; y++) {
        for (let x = c.x; x < c.x + c.w; x++) {
          const i = y * w + x;
          if (!fg[i]) continue;
          const isEdge = (x === 0 || !fg[i - 1]) || (x === w - 1 || !fg[i + 1]) ||
                         (y === 0 || !fg[i - w]) || (y === h - 1 || !fg[i + w]);
          if (!isEdge) continue;
          const p = i * 4;
          const bin = ((data[p] >> 6) << 4) | ((data[p + 1] >> 6) << 2) | (data[p + 2] >> 6);
          hist[bin] += 1; total++;
        }
      }
      if (total) for (let k = 0; k < 64; k++) hist[k] /= total;
      sigs.push({ no: c.no, hist, total });
    }
    return sigs;
  }

  function bestPartner(sigs, no) {
    const a = sigs.find(s => s.no === no);
    if (!a) return null;
    let best = null;
    for (const b of sigs) {
      if (b.no === no) continue;
      let d = 0;
      for (let k = 0; k < 64; k++) d += Math.abs(a.hist[k] - b.hist[k]);
      const sim = Math.max(0, 1 - d / 2);
      if (!best || sim > best.sim) best = { no: b.no, sim };
    }
    return best;
  }

  /* ───────── full analysis ───────── */
  function analyse(canvas) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const w = canvas.width, h = canvas.height;
    const img = ctx.getImageData(0, 0, w, h);
    const data = img.data;

    const { fg, bg, frac } = foreground(data, w, h);
    const { label, comps } = components(fg, w, h);
    const edge = edges(data, w, h);
    let axis = symmetryAxis(data, fg, w, h);

    let mask = suggestMask(fg, w, h, comps, axis, edge.mag);
    let maskCount0 = 0;
    for (let i = 0; i < mask.length; i++) if (mask[i]) maskCount0++;
    // A half-broken object has almost nothing to mirror across its own best-fit
    // axis, because the other half is gone. In that case the axis is the break.
    const objectPx = Math.max(1, frac * w * h);
    if (comps.length <= 2 && maskCount0 / objectPx < 0.34) {
      const breakX = cutEdgeAxis(fg, w, h, comps);
      if (breakX) {
        const alt = { x: breakX, score: axis.score, support: 0 };
        const altMask = suggestMask(fg, w, h, comps, alt, edge.mag);
        let n = 0;
        for (let i = 0; i < altMask.length; i++) if (altMask[i]) n++;
        if (n > maskCount0 * 1.5) { axis = alt; mask = altMask; }
      }
    }
    const sigs = comps.length ? boundarySignatures(data, fg, w, h, comps) : [];

    let maskCount = 0;
    for (let i = 0; i < mask.length; i++) if (mask[i]) maskCount++;

    return {
      w, h, data, fg, label, bg, fgFrac: frac,
      comps, edgeMag: edge.mag, edgeCount: edge.count,
      axis, mask, maskPct: maskCount / (w * h), sigs
    };
  }

  /* ───────── reconstruction ───────── */
  function reconstruct(srcCanvas, analysis, mask, mode) {
    const { w, h, data, fg, axis } = analysis;
    const out = makeCanvas(w, h);
    const octx = out.getContext('2d');
    octx.drawImage(srcCanvas, 0, 0);
    const outImg = octx.getImageData(0, 0, w, h);
    const od = outImg.data;
    const filled = new Uint8Array(w * h);

    const copyFrom = (i, j) => {
      od[i * 4] = data[j * 4];
      od[i * 4 + 1] = data[j * 4 + 1];
      od[i * 4 + 2] = data[j * 4 + 2];
      filled[i] = 1;
    };

    /* Complete the silhouette first: mirroring only the marked patch leaves a
       patch-shaped island on a broken object, so extend the region across the
       whole damaged side of the axis, as far as the intact side reaches. */
    const work = completeSilhouette(fg, mask, w, h, axis);
    let added = 0;
    for (let i = 0; i < work.length; i++) if (work[i] && !mask[i]) added++;

    let used = mode;
    if (mode === 'patch') {
      const ok = patchFill(data, fg, work, w, h, copyFrom);
      if (!ok) used = 'mirror';
    }
    if (used === 'mirror') {
      mirrorFill(data, fg, work, w, h, axis, copyFrom);
    }

    // the filled surface stays the intact side's own pixels; only the seam is feathered
    blendSeam(od, data, filled, w, h);

    octx.putImageData(outImg, 0, 0);
    let n = 0;
    for (let i = 0; i < filled.length; i++) if (filled[i]) n++;
    return { canvas: out, filled, count: n, pct: n / (w * h), used, added };
  }

  function mirrorFill(data, fg, mask, w, h, axis, copyFrom) {
    const ax = axis.x;
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          if (!mask[i]) continue;
          const mx = Math.round(2 * ax - x);
          if (mx < 0 || mx >= w) continue;
          const j = y * w + mx;
          if (mask[j] && !fg[j]) continue;      // nothing to borrow there
          copyFrom(i, j);
        }
      }
      // second pass borrows from already-filled neighbours, closing small holes
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          if (!mask[i]) continue;
          if (x > 0 && !mask[i - 1] && fg[i - 1]) { copyFrom(i, i - 1); continue; }
          if (x < w - 1 && !mask[i + 1] && fg[i + 1]) { copyFrom(i, i + 1); continue; }
        }
      }
    }
  }

  function patchFill(data, fg, mask, w, h, copyFrom) {
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (x1 <= x0 || y1 <= y0) return false;
    const pad = Math.max(10, Math.round(Math.min(w, h) * 0.02));
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;

    // ring samples around the hole
    const ring = [];
    const r0 = Math.max(0, x0 - pad), r1 = Math.min(w - 1, x1 + pad);
    const s0 = Math.max(0, y0 - pad), s1 = Math.min(h - 1, y1 + pad);
    const stepR = Math.max(1, Math.round(pad / 3));
    for (let y = s0; y <= s1; y += stepR) {
      for (let x = r0; x <= r1; x += stepR) {
        const inside = x >= x0 && x <= x1 && y >= y0 && y <= y1;
        if (inside) continue;
        const i = y * w + x;
        if (!fg[i]) continue;
        ring.push([x, y, data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]);
      }
    }
    if (ring.length < 20) return false;

    const step = Math.max(14, Math.round(Math.min(w, h) / 44));
    let best = null;
    for (let dy = -y0; dy + y0 + bh < h; dy += step) {
      for (let dx = -x0; dx + x0 + bw < w; dx += step) {
        if (Math.abs(dx) < bw * 0.4 && Math.abs(dy) < bh * 0.4) continue;
        let ssd = 0, used = 0;
        for (let k = 0; k < ring.length; k += 2) {
          const [rx, ry, r, g, b] = ring[k];
          const nx = rx + dx, ny = ry + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) { ssd = Infinity; break; }
          const ni = (ny * w + nx);
          if (mask[ni]) { ssd = Infinity; break; }
          ssd += Math.abs(data[ni * 4] - r) + Math.abs(data[ni * 4 + 1] - g) + Math.abs(data[ni * 4 + 2] - b);
          used++;
        }
        if (!used) continue;
        const score = ssd / used;
        if (!best || score < best.score) best = { dx, dy, score };
      }
    }
    if (!best) return false;

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * w + x;
        if (!mask[i]) continue;
        const sx = x + best.dx, sy = y + best.dy;
        if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
        copyFrom(i, sy * w + sx);
      }
    }
    return true;
  }

  /* Extend the marked area over the actual break, but only as a band around
     it: mirroring the entire damaged side of a photographed object produces a
     ghost duplicate of the object instead of completing it. The band stops at
     a fraction of the frame, so the completed surface covers the break and the
     object keeps its own outline. */
  function completeSilhouette(fg, mask, w, h, axis) {
    const n = w * h;
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) out[i] = mask[i] ? 1 : 0;
    const ax = axis.x;
    if (axis.manual) {
      /* A person placed this midline, so complete the whole damaged side
         against it: the mirrored half becomes the imagined complete form. */
      let l = 0, r = 0;
      for (let y = 0; y < h; y++) {
        const row = y * w;
        for (let x = 0; x < w; x++) {
          if (!fg[row + x]) continue;
          if (x < ax) l++; else r++;
        }
      }
      const left = l < r;
      for (let y = 0; y < h; y++) {
        const row = y * w;
        for (let x = 0; x < w; x++) {
          if (left ? x > ax : x < ax) continue;
          const mx = Math.round(2 * ax - x);
          if (mx < 0 || mx >= w) continue;
          /* the whole half-plane, so the join is one straight line on the axis
             instead of a ragged edge that follows the stone's outline */
          out[row + x] = 1;
        }
      }
      return out;
    }
    const R = Math.max(8, Math.round(Math.min(w, h) * 0.055));
    const dist = new Uint8Array(n).fill(255);
    const stack = new Int32Array(n);
    let sp = 0;
    for (let i = 0; i < n; i++) if (mask[i]) { dist[i] = 0; stack[sp++] = i; }
    while (sp) {
      const i = stack[--sp];
      const d = dist[i];
      if (d >= R) continue;
      const x = i % w, y = (i - x) / w;
      const nb = [];
      if (x > 0) nb.push(i - 1);
      if (x < w - 1) nb.push(i + 1);
      if (y > 0) nb.push(i - w);
      if (y < h - 1) nb.push(i + w);
      for (const j of nb) {
        if (dist[j] <= d + 1) continue;
        if (fg[j] && !axis.manual) continue;       // intact surface stays as photographed
        const jx = j % w;
        const mx = Math.round(2 * ax - jx);
        if (mx < 0 || mx >= w) continue;
        const row = j - jx;
        if (!fg[row + mx]) continue;               // nothing to mirror there
        dist[j] = d + 1;
        out[j] = 1;
        stack[sp++] = j;
      }
    }
    if (typeof window !== 'undefined') window.__sil = { R };
    return out;
  }

  /* A few averaging passes inside the filled area, so the borrowed surface
     reads as one continuous skin rather than a stamped copy. */
  function diffuseFill(od, filled, w, h, passes) {
    const n = w * h;
    const tmp = new Uint8ClampedArray(n * 3);
    for (let p = 0; p < passes; p++) {
      for (let i = 0; i < n; i++) {
        tmp[i * 3] = od[i * 4]; tmp[i * 3 + 1] = od[i * 4 + 1]; tmp[i * 3 + 2] = od[i * 4 + 2];
      }
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          if (!filled[i]) continue;
          for (let k = 0; k < 3; k++) {
            let sum = 0, cnt = 0;
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                const j = i + dy * w + dx;
                sum += tmp[j * 3 + k]; cnt++;
              }
            }
            od[i * 4 + k] = sum / cnt;
          }
        }
      }
    }
  }

  /* Blend the completed surface into the photograph over a short ramp measured
     from the edge of the filled area, so the result reads as one continuous
     object instead of a patch floating on the picture. */
  function blendSeam(od, data, filled, w, h) {
    const n = w * h;
    const dist = new Float32Array(n);
    for (let i = 0; i < n; i++) dist[i] = filled[i] ? 1e9 : 0;
    const D1 = 1, D2 = 1.4142;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!filled[i]) continue;
        let d = dist[i];
        if (x > 0) d = Math.min(d, dist[i - 1] + D1);
        if (y > 0) d = Math.min(d, dist[i - w] + D1);
        if (x > 0 && y > 0) d = Math.min(d, dist[i - w - 1] + D2);
        if (x < w - 1 && y > 0) d = Math.min(d, dist[i - w + 1] + D2);
        dist[i] = d;
      }
    }
    for (let y = h - 1; y >= 0; y--) {
      for (let x = w - 1; x >= 0; x--) {
        const i = y * w + x;
        if (!filled[i]) continue;
        let d = dist[i];
        if (x < w - 1) d = Math.min(d, dist[i + 1] + D1);
        if (y < h - 1) d = Math.min(d, dist[i + w] + D1);
        if (x < w - 1 && y < h - 1) d = Math.min(d, dist[i + w + 1] + D2);
        if (x > 0 && y < h - 1) d = Math.min(d, dist[i + w - 1] + D2);
        dist[i] = d;
      }
    }
    const R = 3;                    // seam only: three pixels, never the filled surface
    for (let i = 0; i < n; i++) {
      if (!filled[i]) continue;
      const t = Math.min(1, dist[i] / R);
      const a = t * t * (3 - 2 * t);          // smoothstep: no visible edge
      for (let k = 0; k < 3; k++) {
        od[i * 4 + k] = data[i * 4 + k] * (1 - a) + od[i * 4 + k] * a;
      }
    }
  }

  /* ───────── mask canvas helpers ───────── */
  function maskFromCanvas(maskCanvas) {
    const ctx = maskCanvas.getContext('2d', { willReadFrequently: true });
    const { width: w, height: h } = maskCanvas;
    const d = ctx.getImageData(0, 0, w, h).data;
    const m = new Uint8Array(w * h);
    for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] > 40 ? 1 : 0;
    return m;
  }

  function paintMaskCanvas(maskCanvas, mask, w, h) {
    const ctx = maskCanvas.getContext('2d');
    const img = ctx.createImageData(w, h);
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i]) continue;
      img.data[i * 4] = 111;
      img.data[i * 4 + 1] = 179;
      img.data[i * 4 + 2] = 168;
      img.data[i * 4 + 3] = 90;
    }
    ctx.putImageData(img, 0, 0);
  }

  return {
    WORK_MAX, makeCanvas, loadImageFromFile, loadImageFromURL, toWorkingCanvas,
    analyse, reconstruct, maskFromCanvas, paintMaskCanvas, bestPartner, dilate, suggestMask
  };
})();
