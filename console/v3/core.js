/* JHOOMWAVE Live DJ v3 · core logic (no DOM, no Web Audio): song analysis, set selection, technique choice and
   the transition planner. Runs in the page, in the analysis Worker (importScripts) and in node tests (require).
   Everything here is pure math on arrays; the page turns plans into Web Audio automation. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LDJ = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  /* ------------------------------------------------------------------ FFT (radix-2, in place) */
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang), h = len >> 1;
      for (let i = 0; i < n; i += len) { let cr = 1, ci = 0;
        for (let k = 0; k < h; k++) { const a = i + k, b = a + h, xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } }
    }
  }

  /* ------------------------------------------------------------------ keys / Camelot */
  const NOTES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  function camelot(pc, minor) { const p = minor ? (pc + 3) % 12 : pc; return (((7 * p) % 12 + 7) % 12 + 1) + (minor ? 'A' : 'B'); }
  function keyScore(a, b) {
    const re = /^(\d+)([AB])$/; const x = re.exec(a || ''), y = re.exec(b || ''); if (!x || !y) return 0.5;
    const n1 = +x[1], n2 = +y[1], dn = Math.min((n1 - n2 + 12) % 12, (n2 - n1 + 12) % 12);
    if (dn === 0) return x[2] === y[2] ? 1 : 0.85;         // same key or relative major/minor
    if (dn === 1) return x[2] === y[2] ? 0.85 : 0.45;       // one step round the wheel
    if (dn === 2 && x[2] === y[2]) return 0.5;              // energy boost (+2) is a known DJ move
    return 0.2;
  }
  // Krumhansl-Kessler key profiles
  const KMAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  const KMIN = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  function corr(a, b) { const n = a.length; let ma = 0, mb = 0; for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; } ma /= n; mb /= n;
    let s = 0, sa = 0, sb = 0; for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; s += x * y; sa += x * x; sb += y * y; } return s / Math.sqrt(sa * sb || 1); }
  function keyFromChroma(ch) {
    let best = -2, second = -2, bk = 0, bm = false;
    for (let r = 0; r < 12; r++) for (const m of [false, true]) {
      const prof = m ? KMIN : KMAJ, rot = []; for (let i = 0; i < 12; i++) rot.push(prof[(i - r + 12) % 12]);
      const c = corr(ch, rot); if (c > best) { second = best; best = c; bk = r; bm = m; } else if (c > second) second = c; }
    return { pc: bk, minor: bm, camelot: camelot(bk, bm), name: NOTES[bk] + (bm ? 'm' : ''), conf: +(best - second).toFixed(3) };
  }

  /* ------------------------------------------------------------------ analysis
     x: mono Float32Array, sr: its sample rate (the page decodes at 22050 Hz). Returns the beat grid and the
     DJ points. All times are seconds in the song's own timeline (rate 1). */
  function analyse(x, sr) {
    const n = x.length, dur = n / sr;
    const hop = Math.max(1, Math.round(sr / 100)), fr = sr / hop, F = Math.floor(n / hop);
    if (F < 200) throw new Error('song too short');
    const lo = new Float32Array(F), full = new Float32Array(F), mid = new Float32Array(F), on = new Float32Array(F), lowOn = new Float32Array(F);
    const aL = 1 - Math.exp(-2 * Math.PI * 150 / sr), aH = 1 - Math.exp(-2 * Math.PI * 300 / sr), aM = 1 - Math.exp(-2 * Math.PI * 3000 / sr);
    let lp = 0, hpLp = 0, mlp = 0;
    for (let f = 0; f < F; f++) { let sl = 0, sf = 0, sm = 0;
      for (let j = 0; j < hop; j++) { const s = x[f * hop + j]; lp += aL * (s - lp); hpLp += aH * (s - hpLp); const h = s - hpLp; mlp += aM * (h - mlp);
        sl += lp * lp; sf += s * s; sm += mlp * mlp; }
      lo[f] = sl / hop; full[f] = sf / hop; mid[f] = sm / hop; }
    for (let f = 1; f < F; f++) { const dl = Math.max(0, Math.log(1e-9 + lo[f]) - Math.log(1e-9 + lo[f - 1]));
      lowOn[f] = dl; on[f] = dl + 0.5 * Math.max(0, Math.log(1e-9 + full[f]) - Math.log(1e-9 + full[f - 1])); }
    let mean = 0; for (let f = 0; f < F; f++) mean += on[f]; mean /= F; for (let f = 0; f < F; f++) on[f] = Math.max(0, on[f] - mean);
    const val = t => { const i = t * fr, k = Math.floor(i); return k >= 0 && k + 1 < F ? on[k] + (on[k + 1] - on[k]) * (i - k) : 0; };

    // tempo: coarse autocorrelation, then a comb scan over tempo and phase (prefers 88-135 BPM, the party range)
    let bestL = 0, bestV = -1;
    for (let L = Math.floor(60 * fr / 185); L <= Math.ceil(60 * fr / 68); L++) { let v = 0; for (let i = 0; i + L < F; i++) v += on[i] * on[i + L]; v /= (F - L); if (v > bestV) { bestV = v; bestL = L; } }
    const coarse = 60 * fr / bestL;
    function scan(a, b, step, phases) { let b0 = a, v0 = -1;
      for (let bpm = a; bpm <= b + 1e-9; bpm += step) { const sp = 60 / bpm; let best = 0;
        for (let k = 0; k < phases; k++) { const ph = sp * k / phases; let v = 0, c = 0; for (let t = ph; t < dur; t += sp) { v += val(t); c++; } v /= c || 1; if (v > best) best = v; }
        const w = best * (bpm >= 88 && bpm <= 135 ? 1 : 0.9); if (w > v0) { v0 = w; b0 = bpm; } }
      return [b0, v0]; }
    const [wide] = scan(78, 165, 0.25, 24);
    let bpm = wide, sc = -1;
    for (const c of [wide, coarse, coarse * 2, coarse / 2, coarse * 1.5, coarse / 1.5].filter(b => b >= 76 && b <= 168)) {
      const [b, v] = scan(c * 0.985, c * 1.015, 0.05, 40); if (v > sc) { sc = v; bpm = b; } }
    { // precise period from the autocorrelation at a 32-beat lag
      const L = 32 * 60 * fr / bpm, l0 = Math.floor(L) - 4, ac = [];
      if (l0 + 10 < F) { for (let l = l0; l <= l0 + 9; l++) { let v = 0; for (let i = 0; i + l < F; i++) v += on[i] * on[i + l]; ac.push(v / (F - l)); }
        let k = 1; for (let i = 1; i < ac.length - 1; i++) if (ac[i] > ac[k]) k = i;
        const y0 = ac[k - 1], y1 = ac[k], y2 = ac[k + 1], d = (y0 - 2 * y1 + y2) ? 0.5 * (y0 - y2) / (y0 - 2 * y1 + y2) : 0;
        const bp = 32 * 60 * fr / (l0 + k + clamp(d, -0.5, 0.5)); if (Math.abs(bp / bpm - 1) < 0.005) bpm = bp; }
    }
    // sharp-attack envelope at 1 ms resolution: 5 ms RMS, rising edges, cumulative for fast window sums
    const blk = Math.max(1, Math.round(sr / 1000)), B = Math.floor(n / blk), bs = new Float64Array(B);
    for (let j = 0; j < B; j++) { let s = 0; for (let i = j * blk; i < (j + 1) * blk; i++) s += x[i] * x[i]; bs[j] = s; }
    const cs = new Float64Array(B + 1); { let prev = 0, acc = 0; for (let j = 0; j < B; j++) { acc += bs[j] - (j >= 5 ? bs[j - 5] : 0);
      const e = Math.sqrt(Math.max(0, acc) / (5 * blk)); cs[j + 1] = cs[j] + Math.max(0, e - prev); prev = e; } }
    const ms = blk / sr; // seconds per envelope step (~1 ms)
    const rise = (j, R) => cs[clamp(j + R, 0, B)] - cs[clamp(j - R, 0, B)];
    let spb = 60 / bpm, phase = 0;
    { let pv = -1; for (let ph = 0; ph < spb; ph += 0.002) { let v = 0; for (let t = ph; t < dur - 0.05; t += spb) v += rise(Math.round(t / ms), 5); if (v > pv) { pv = v; phase = ph; } } }
    // refine: per-beat attack times (±25 ms), weighted least squares fit t_k = a + k*p
    let conf = 0;
    for (let it = 0; it < 2; it++) {
      const pts = [];
      for (let k = 0, t = phase; t < dur - 0.03; k++, t = phase + k * spb) {
        const j0 = Math.round(t / ms); let bj = j0, bv = -1;
        for (let j = j0 - 25; j <= j0 + 25; j++) { const v = rise(j, 4); if (v > bv) { bv = v; bj = j; } }
        if (bv > 0) { const y0 = rise(bj - 1, 4), y2 = rise(bj + 1, 4), d = (y0 - 2 * bv + y2) ? 0.5 * (y0 - y2) / (y0 - 2 * bv + y2) : 0;
          pts.push([k, (bj + clamp(d, -0.5, 0.5)) * ms - 0.0025, bv]); } // -2.5 ms: centre of a 5 ms rise is after the attack
      }
      if (pts.length < 8) break;
      const sorted = pts.map(p => p[2]).sort((a, b) => a - b), med = sorted[Math.floor(sorted.length / 2)];
      const use = pts.filter(p => p[2] >= 0.5 * med);
      let sw = 0, sk = 0, st = 0, skk = 0, skt = 0; for (const [k, t, w] of use) { sw += w; sk += w * k; st += w * t; skk += w * k * k; skt += w * k * t; }
      const den = sw * skk - sk * sk; if (!den) break;
      const p = (sw * skt - sk * st) / den, a = (st - p * sk) / sw;
      if (Math.abs(p / spb - 1) > 0.004) break;
      spb = p; phase = a; while (phase - spb >= -0.002) phase -= spb; while (phase < -0.002) phase += spb;
      let err = 0; for (const [k, t, w] of use) err += w * Math.abs(t - (a + p * k)); conf = use.length / pts.length * Math.exp(-(err / sw) / 0.01);
    }
    { // the grid starts at the first beat with a real attack (not a virtual beat in the silence before the song)
      const st = []; for (let t = phase; t < dur - 0.03; t += spb) st.push(rise(Math.round(t / ms), 5));
      const med = st.slice().sort((a, b) => a - b)[Math.floor(st.length / 2)] || 0; const k0 = st.findIndex(v => v >= 0.25 * med);
      if (k0 > 0) phase += k0 * spb; }
    bpm = 60 / spb; const firstBeat = Math.max(0, phase);
    const nBeats = Math.floor((dur - firstBeat) / spb);
    const frameAt = t => clamp(Math.round(t * fr), 0, F - 1);
    // downbeat: which of the 4 beat positions carries the strongest low-band hits (kick on "1"); a heuristic
    const dbs = [0, 0, 0, 0]; for (let k = 0; k < nBeats; k++) { const f = frameAt(firstBeat + k * spb); let m = 0; for (let g = f - 2; g <= f + 3; g++) m = Math.max(m, lowOn[clamp(g, 0, F - 1)]); dbs[k % 4] += m + 0.3 * on[f]; }
    const db0 = dbs.indexOf(Math.max(...dbs));
    // bars: energy, mid-band (vocal-ish) share
    const bars = []; for (let b = 0; db0 + 4 * b + 4 <= nBeats; b++) {
      const f0 = frameAt(firstBeat + (db0 + 4 * b) * spb), f1 = frameAt(firstBeat + (db0 + 4 * b + 4) * spb); let s = 0, m = 0, l = 0;
      for (let f = f0; f < f1; f++) { s += full[f]; m += mid[f]; l += lo[f]; } const c = Math.max(1, f1 - f0); bars.push({ e: s / c, mid: m / (s || 1e-12), low: l / (s || 1e-12) }); }
    const NB = bars.length, eSorted = bars.map(b => b.e).sort((a, b) => a - b), p75 = eSorted[Math.floor(NB * 0.75)] || 1e-9;
    const barBeat = b => db0 + 4 * b, beatTime = k => firstBeat + k * spb;
    // mix-in: first bar with real music (≥10 % of the busy power, i.e. within -10 dB), capped at 45 s; a downbeat
    let inBar = bars.findIndex(b => b.e >= 0.1 * p75); // skips silence / near-silent ambience, keeps a real intro if (inBar < 0) inBar = 0; inBar = Math.min(inBar, Math.floor(45 / (4 * spb)));
    // drop: phrase start (every 4 bars from the mix-in) with the biggest energy rise, first 70 % of the song
    const avg = (a, b) => { let s = 0, c = 0; for (let i = Math.max(0, a); i < Math.min(NB, b); i++) { s += bars[i].e; c++; } return c ? s / c : 0; };
    let dropBar = inBar, bestRise = 1.5;
    for (let b = inBar + 8; b < NB * 0.7; b += 4) { const r = avg(b, b + 8) / (avg(b - 4, b) || 1e-12); if (r > bestRise) { bestRise = r; dropBar = b; } }
    // mix-out: phrase start (8 bars from the mix-in, else 4) where the outro starts, leaving ≥ 32 beats; prefer
    // low mid-band share (less likely to cut a vocal line; a guess, not vocal detection)
    const lastBar = NB; const minLeftBars = 8;
    const midMed = bars.map(b => b.mid).sort((a, b) => a - b)[Math.floor(NB / 2)] || 1;
    let outBar = -1, outWhy = '';
    const cands = []; for (let b = inBar; b + minLeftBars <= lastBar; b += 4) if (b >= NB * 0.5) cands.push(b);
    for (const b of cands) { if (avg(b, b + 4) < 0.7 * p75 && avg(b - 4, b) >= 0.7 * p75) { outBar = b; outWhy = 'outro starts'; break; } }
    if (outBar < 0 && cands.length) {
      let bv = -1e9; for (const b of cands) { const phrase8 = (b - inBar) % 8 === 0 ? 0.3 : 0, late = (b - cands[0]) / Math.max(1, cands[cands.length - 1] - cands[0]);
        const voc = avg(b, b + 2) ? bars.slice(b, b + 2).reduce((s, x) => s + x.mid, 0) / 2 / midMed : 1;
        const v = late * 1.2 + phrase8 - 0.4 * voc; if (v > bv) { bv = v; outBar = b; } }
      outWhy = 'late phrase, low mid-band';
    }
    if (outBar < 0) outBar = Math.max(inBar, lastBar - minLeftBars);
    // loudness (RMS of the busy part, not LUFS) and an energy score (loudness + punch + tempo)
    const busy = bars.filter(b => b.e >= 0.6 * p75), pow = busy.reduce((s, b) => s + b.e, 0) / (busy.length || 1), rmsDb = 10 * Math.log10(pow + 1e-12);
    let flux = 0; for (let f = 0; f < F; f++) flux += on[f]; flux /= dur;
    const energyRaw = rmsDb + 4 * Math.log2(1 + flux) + (bpm - 110) * 0.05 + 4 * (busy.reduce((s, b) => s + b.low, 0) / (busy.length || 1));
    // chroma → key (Krumhansl), ~0.37 s frames from the busy part
    const N = sr >= 32000 ? 16384 : 8192, re = new Float64Array(N), im = new Float64Array(N), win = new Float64Array(N);
    for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
    const chroma = new Float64Array(12); const t0 = beatTime(barBeat(inBar)), t1 = Math.max(t0 + 1, dur - 1);
    const frames = Math.min(160, Math.max(4, Math.floor((t1 - t0) * sr / N)));
    for (let q = 0; q < frames; q++) { const s0 = Math.floor((t0 + (t1 - t0) * q / frames) * sr); if (s0 + N > n) break;
      for (let i = 0; i < N; i++) { re[i] = x[s0 + i] * win[i]; im[i] = 0; } fft(re, im);
      const c = new Float64Array(12); let tot = 0;
      for (let k = Math.ceil(60 * N / sr); k < Math.min(N / 2, 2100 * N / sr); k++) { const f = k * sr / N, p = 12 * Math.log2(f / 440) + 69, r = Math.round(p), w = 1 - 2 * Math.abs(p - r);
        if (w <= 0) continue; const m = Math.sqrt(re[k] * re[k] + im[k] * im[k]) * w; c[((r % 12) + 12) % 12] += m; tot += m; }
      if (tot > 0) for (let i = 0; i < 12; i++) chroma[i] += c[i] / tot; }
    const key = keyFromChroma(Array.from(chroma));
    // waveform: overview (800 columns) and zoom (100 per second): peak and low-band share for colour
    const ov = new Float32Array(800), ovLow = new Float32Array(800);
    for (let c = 0; c < 800; c++) { const f0 = Math.floor(c * F / 800), f1 = Math.max(f0 + 1, Math.floor((c + 1) * F / 800)); let m = 0, l = 0, s = 0;
      for (let f = f0; f < f1; f++) { m = Math.max(m, full[f]); l += lo[f]; s += full[f]; } ov[c] = Math.sqrt(m); ovLow[c] = l / (s || 1e-12); }
    const zoom = new Float32Array(F); for (let f = 0; f < F; f++) zoom[f] = Math.sqrt(full[f]);
    const pm = Math.max(1e-9, ...ov); for (let c = 0; c < 800; c++) ov[c] /= pm; for (let f = 0; f < F; f++) zoom[f] = Math.min(1, zoom[f] / pm);
    // half/double-time check: comb score of the chosen tempo vs its half and double (best phase each).
    // octaveConf near 0 = the other octave fits almost as well (e.g. 168 vs 84): the UI asks the user to confirm
    const combAt = b => { const sp = 60 / b; let best = 0; for (let q = 0; q < 48; q++) { const ph = sp * q / 48; let v = 0, c = 0; for (let t = ph; t < dur; t += sp) { v += val(t); c++; } v /= c || 1; if (v > best) best = v; } return best; };
    const s1 = combAt(bpm), alts = [bpm / 2, bpm * 2].filter(b => b >= 50 && b <= 210).map(b => ({ bpm: +b.toFixed(2), score: combAt(b) }));
    // a half-tempo grid always "hits" (it is a subset of the beats), so it is judged by how much it loses
    const half = alts.find(a => a.bpm < bpm), dbl = alts.find(a => a.bpm > bpm);
    const halfGain = half ? half.score / (s1 || 1e-9) : 0, dblRatio = dbl ? dbl.score / (s1 || 1e-9) : 0;
    const octaveConf = +clamp(Math.min(1 - Math.max(0, halfGain - 1), 1 - dblRatio), 0, 1).toFixed(2);
    const octaveSuspect = bpm > 150 || bpm < 80 || octaveConf < 0.25;
    return {
      bpm: +bpm.toFixed(3), spb, octaveConf, octaveSuspect, altBpm: half && (bpm > 140 || halfGain > 0.9) ? half.bpm : dbl ? dbl.bpm : null, firstBeat: +firstBeat.toFixed(4), db0, nBeats, dur, conf: +conf.toFixed(2),
      key: key.camelot, keyName: key.name, keyConf: key.conf,
      rmsDb: +rmsDb.toFixed(2), energyRaw: +energyRaw.toFixed(3),
      mixInBeat: barBeat(inBar), dropBeat: barBeat(dropBar), mixOutBeat: barBeat(outBar), outWhy, lastBeat: nBeats,
      bars: bars.map(b => +(10 * Math.log10(b.e + 1e-12)).toFixed(1)),
      overview: ov, overviewLow: ovLow, zoom, zoomRate: fr
    };
  }

  /* ------------------------------------------------------------------ deck timeline math
     A deck's playback is a list of constant-rate segments {t0 (context time), p0 (song seconds), rate}. */
  function posAt(segs, t) { let s = segs[0]; for (const g of segs) if (g.t0 <= t + 1e-12) s = g; return s.p0 + (t - s.t0) * s.rate; }
  function rateAt(segs, t) { let s = segs[0]; for (const g of segs) if (g.t0 <= t + 1e-12) s = g; return s.rate; }
  function timeAtPos(segs, pos) { let s = segs[0];
    for (let i = 0; i < segs.length; i++) { const g = segs[i], nx = segs[i + 1]; if (g.p0 <= pos + 1e-12) s = g; if (nx && nx.p0 > pos) break; }
    return s.t0 + (pos - s.p0) / s.rate; }
  const beatPos = (tr, k) => tr.firstBeat + k * tr.spb;
  /* time of the first beat k ≥ t where (k - db0) % every === 0 (every = 1 beat, 4 bar, 16/32 phrase) */
  function nextGrid(segs, tr, t, every) { const p = posAt(segs, t); let k = Math.ceil((p - tr.firstBeat) / tr.spb - 1e-9);
    const off = ((k - tr.db0) % every + every) % every; if (off) k += every - off; return { k, t: timeAtPos(segs, beatPos(tr, k)) }; }
  /* how far (seconds) the beats of B are from the nearest beat of A, worst case over [t1, t2] */
  function alignment(segsA, trA, segsB, trB, t1, t2) {
    let worst = 0, n = 0; const k1 = Math.ceil((posAt(segsB, t1) - trB.firstBeat) / trB.spb), k2 = Math.floor((posAt(segsB, t2) - trB.firstBeat) / trB.spb);
    for (let k = k1; k <= k2; k++) { const t = timeAtPos(segsB, beatPos(trB, k)), ph = (posAt(segsA, t) - trA.firstBeat) / trA.spb, d = Math.abs(ph - Math.round(ph));
      worst = Math.max(worst, d * trA.spb / rateAt(segsA, t)); n++; }
    return { worstMs: worst * 1000, beats: n };
  }

  /* ------------------------------------------------------------------ selection */
  function tempoFit(curBpm, nextBpm, maxPct) { const m = (maxPct || 6) / 100; let best = null;
    for (const mult of [1, 2, 0.5]) { const r = curBpm / (nextBpm * mult); if (!best || Math.abs(r - 1) < Math.abs(best.rate - 1)) best = { rate: r, mult }; }
    return { rate: best.rate, mult: best.mult, ok: Math.abs(best.rate - 1) <= m + 1e-9 }; }
  /* energy curve over the set: warm-up → peak → cool-down. p in 0..1, bias from the "energy -/+" buttons */
  function targetEnergy(p, bias) { p = clamp(p, 0, 1); let e;
    if (p < 0.2) e = 0.3 + 0.35 * (p / 0.2); else if (p < 0.75) e = 0.65 + 0.3 * Math.min(1, (p - 0.2) / 0.3); else e = 0.95 - 0.5 * (p - 0.75) / 0.25;
    return clamp(e + (bias || 0), 0, 1); }
  function normaliseEnergy(crate) { const s = crate.map(t => t.energyRaw).sort((a, b) => a - b);
    crate.forEach(t => { t.energy = crate.length < 2 ? 0.5 : s.indexOf(t.energyRaw) / (s.length - 1); }); }
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  /* pick the next song. st: {cur, curBpm (effective), played:Set(ids), requests:[ids], setPos 0..1, bias, drop, rand} */
  function chooseNext(crate, st) {
    const rand = st.rand || Math.random;
    if (st.requests && st.requests.length) { const r = crate.find(t => t.id === st.requests[0]); if (r) return { track: r, why: 'requested' }; }
    let pool = crate.filter(t => (!st.cur || t.id !== st.cur.id) && !st.played.has(t.id));
    if (!pool.length) pool = crate.filter(t => !st.cur || t.id !== st.cur.id);
    if (!pool.length) return null;
    const target = st.drop ? 1 : targetEnergy(st.setPos, st.bias);
    let best = null;
    for (const t of pool) {
      const fit = st.cur ? tempoFit(st.curBpm || st.cur.bpm, t.bpm) : { ok: true, rate: 1 };
      const tempo = fit.ok ? 1 - 0.7 * Math.abs(fit.rate - 1) / 0.06 : -0.3, key = st.cur ? keyScore(st.cur.key, t.key) : 0.7;
      const energy = 1 - 2.5 * Math.abs((t.energy ?? 0.5) - target);
      const s = 0.45 * energy + 0.3 * tempo + 0.25 * key + 0.05 * rand();
      if (!best || s > best.s) best = { track: t, s, why: `energy ${(t.energy ?? .5).toFixed(2)}→target ${target.toFixed(2)}, ${fit.ok ? 'tempo ' + ((fit.rate - 1) * 100).toFixed(1) + '%' : 'tempo far (no beatmatch)'}, key ${st.cur ? st.cur.key + '→' + t.key : t.key}` };
    }
    return best;
  }
  const TECH = {
    bassSwap: { label: 'Bass swap blend', overlap: true, beats: 32 },
    fusion: { label: 'Fusion mashup (both songs together)', overlap: true, beats: 64 },
    filterSweep: { label: 'Filter sweep', overlap: true, beats: 16 },
    echoOut: { label: 'Echo out', overlap: false, beats: 1 },
    quickCut: { label: 'Quick cut on the phrase', overlap: false, beats: 0 },
    loopRollDrop: { label: 'Loop roll into the drop', overlap: false, beats: 8 },
    backspin: { label: 'Backspin', overlap: false, beats: 1 },
    brake: { label: 'Brake stop', overlap: false, beats: 2 }
  };
  /* ctx: {fitOk, key (0..1), dE (energy B - A), last:[tech names], hurry, drop, rand, force} */
  function chooseTechnique(ctx) {
    if (ctx.force && TECH[ctx.force] && (ctx.fitOk || !TECH[ctx.force].overlap)) return ctx.force;
    if (ctx.drop) return ctx.fitOk ? 'loopRollDrop' : 'backspin';
    const dE = ctx.dE || 0, k = ctx.key ?? 0.5;
    const w = ctx.fitOk ? {
      bassSwap: (k >= 0.85 ? 4 : k >= 0.5 ? 2 : 0.3) * (ctx.hurry ? 0.15 : 1) * (dE > 0.3 ? 0.5 : 1),
      fusion: (k >= 0.85 && !ctx.hurry && dE > -0.25 && dE < 0.3 ? 1.6 : 0) * (ctx.fusion ?? 1),
      filterSweep: 1.4 + (dE < -0.1 ? 1.2 : 0) + (k < 0.5 ? 0.6 : 0),
      echoOut: 0.7 + (dE < -0.1 ? 0.8 : 0),
      quickCut: 0.5 + (dE > 0.2 ? 0.8 : 0),
      loopRollDrop: 0.4 + (dE > 0.1 ? 1.8 : 0),
      backspin: 0.15 + (dE > 0.25 ? 0.5 : 0),
      brake: 0.15 + (dE < -0.2 ? 0.4 : 0)
    } : { echoOut: 3, quickCut: 1, backspin: dE > 0.15 ? 1.5 : 0.4, brake: 0.5 };
    const last = ctx.last || [];
    for (const name in w) { if (last[last.length - 1] === name) w[name] = 0; /* never the same move twice in a row */ else if (last.slice(-3).includes(name)) w[name] *= 0.6; }
    let tot = Object.values(w).reduce((a, b) => a + b, 0); if (!tot) { for (const nm in w) w[nm] = 1; tot = Object.keys(w).length; } let r = (ctx.rand || Math.random)() * tot;
    for (const name in w) { r -= w[name]; if (r <= 0) return name; } return Object.keys(w)[0];
  }

  /* ------------------------------------------------------------------ transition planner
     A: {track, segs} (playing), B: {track}. opts: {tech, now, lead, hurry, minK}.
     Returns everything as context times; the page only converts this into Web Audio calls. */
  function planTransition(A, B, opts) {
    const ta = A.track, tb = B.track, now = opts.now, lead = opts.lead ?? 1.5;
    const rateA = rateAt(A.segs, now), effA = ta.bpm * rateA, fit = tempoFit(effA, tb.bpm);
    let tech = opts.tech; const T = () => TECH[tech];
    if (T().overlap && !fit.ok) tech = 'echoOut';
    let L = tech === 'fusion' ? 64 : tech === 'bassSwap' ? (opts.hurry ? 16 : 32) : tech === 'filterSweep' ? (opts.hurry ? 8 : 16) : 0;
    const pre = tech === 'loopRollDrop' ? 8 : tech === 'brake' ? 2 : (tech === 'echoOut' || tech === 'backspin') ? 1 : 0;
    const beatA = k => timeAtPos(A.segs, beatPos(ta, k));
    // anchor K: the A beat where B's first downbeat lands
    const curK = Math.floor((posAt(A.segs, now) - ta.firstBeat) / ta.spb);
    const lastK = ta.lastBeat; // time of beat lastBeat is still inside the song
    let K;
    const earliest = k => beatA(k - pre) >= now + lead;
    if (opts.hurry) { const every = opts.hurry === 'phrase' ? 16 : 4; K = curK + 1; while (((K - ta.db0) % every + every) % every || !earliest(K)) K++; }
    else { K = ta.mixOutBeat + (T().overlap ? 0 : 16); if (K + L > lastK) K = ta.mixOutBeat; if (opts.minK != null) K = Math.max(K, opts.minK);
      while (!earliest(K)) K += 4;
      if (tech === 'fusion' && K + L > lastK) { let k2 = lastK - L; k2 -= ((k2 - ta.db0) % 16 + 16) % 16; if (k2 > curK && earliest(k2)) K = k2; } }
    if (tech === 'fusion' && K + L > lastK) { tech = 'bassSwap'; L = 32; }
    if (K + L > lastK) { // not enough song left: shorter overlap, then non-overlapping
      if (tech === 'bassSwap' && K + 16 <= lastK) L = 16; else if (T().overlap && K + 8 <= lastK) { tech = 'filterSweep'; L = 8; } else if (T().overlap) { tech = 'quickCut'; L = 0; } }
    if (K > lastK) K = Math.max(curK + 1, lastK);
    const tK = beatA(K), beat = ta.spb / rateA;
    // beatmatched whenever the tempo fits (±6 %); half/double-time songs land on every other beat of A
    const rB = fit.ok ? fit.rate : 1;
    const startBeatB = (tech === 'loopRollDrop' || tech === 'backspin' || (opts.dE > 0.15 && !TECH[tech].overlap)) ? tb.dropBeat : tb.mixInBeat;
    const posB0 = beatPos(tb, startBeatB);
    const segsB = [{ t0: tK, p0: posB0, rate: rB }];
    const ev = [], rolls = [], spins = [], noise = [];
    const E = (who, p, t, v, ramp) => ev.push({ who, p, t, v, ramp: ramp || 'set' });
    let tEnd = tK, stopA = tK + 0.02;
    // defaults for B at its start
    E('B', 'fader', tK - 0.02, 0); E('B', 'low', tK - 0.02, 1); E('B', 'mid', tK - 0.02, 1); E('B', 'high', tK - 0.02, 1); E('B', 'lp', tK - 0.02, 20000); E('B', 'hp', tK - 0.02, 10);
    if (tech === 'fusion') {   // 16 bars of both songs: A's groove + B's melody/vocal, then swap the bass and let A's top ride over B
      const k1 = K + 16, kh = K + 32, k3 = K + 48, kE = K + 64;
      E('B', 'low', tK - 0.02, 0); E('B', 'high', tK - 0.02, 0.7); E('B', 'fader', tK + 4 * beat, 0.9, 'lin');
      E('A', 'mid', tK, 1); E('A', 'mid', beatA(K + 4), 0.55, 'lin'); E('A', 'high', tK, 1); E('A', 'high', beatA(k1), 0.75, 'lin');
      E('A', 'low', beatA(kh) - 0.015, 1); E('A', 'low', beatA(kh) + 0.015, 0, 'lin'); E('B', 'low', beatA(kh) - 0.015, 0); E('B', 'low', beatA(kh) + 0.015, 1, 'lin');
      E('B', 'high', beatA(kh), 1); E('B', 'fader', beatA(kh), 1);
      E('A', 'fader', beatA(k3), 1); E('A', 'fader', beatA(kE), 0, 'lin');
      tEnd = beatA(kE); stopA = tEnd + 0.02;
    } else if (tech === 'bassSwap') {
      const kq = K + L / 4, kh = K + L / 2, k3 = K + 3 * L / 4, kE = K + L;
      E('B', 'low', tK - 0.02, 0); E('B', 'high', tK - 0.02, 0.6);
      E('B', 'fader', beatA(kq), 1, 'lin'); E('B', 'high', beatA(kh), 1, 'lin');
      E('A', 'low', beatA(kh) - 0.015, 1); E('A', 'low', beatA(kh) + 0.015, 0, 'lin'); E('B', 'low', beatA(kh) - 0.015, 0); E('B', 'low', beatA(kh) + 0.015, 1, 'lin');
      E('A', 'mid', beatA(kh), 1); E('A', 'mid', beatA(k3), 0.6, 'lin');
      E('A', 'fader', beatA(k3), 1); E('A', 'fader', beatA(kE), 0, 'lin');
      tEnd = beatA(kE); stopA = tEnd + 0.02;
    } else if (tech === 'filterSweep') {
      const kh = K + L / 2, kE = K + L;
      E('B', 'lp', tK - 0.02, 380); E('B', 'low', tK - 0.02, 0); E('B', 'fader', tK + 4 * beat, 1, 'lin');
      E('B', 'lp', beatA(kh), 380); E('B', 'lp', beatA(kE), 20000, 'exp'); E('B', 'low', beatA(kh) - 0.015, 0); E('B', 'low', beatA(kh) + 0.015, 1, 'lin');
      E('A', 'hp', tK, 10); E('A', 'hp', beatA(kE), 1400, 'exp'); E('A', 'low', beatA(kh) - 0.015, 1); E('A', 'low', beatA(kh) + 0.015, 0, 'lin');
      E('A', 'fader', beatA(kE - Math.min(4, L / 2)), 1); E('A', 'fader', beatA(kE), 0, 'lin');
      tEnd = beatA(kE); stopA = tEnd + 0.02;
    } else if (tech === 'echoOut') {
      const t1 = beatA(K - 1);
      E('A', 'send', t1, 0); E('A', 'send', t1 + 0.01, 1, 'lin'); E('A', 'low', t1, 1); E('A', 'low', tK, 0.2, 'lin');
      E('A', 'fader', tK - 0.008, 1); E('A', 'fader', tK, 0, 'lin'); E('A', 'send', tK - 0.008, 1); E('A', 'send', tK, 0, 'lin');
      E('B', 'fader', tK - 0.005, 0); E('B', 'fader', tK + 0.005, 1, 'lin');
      E('M', 'echoTime', t1, 0.75 * beat); E('M', 'echoFb', t1, 0.55);
      tEnd = tK + 6 * beat; stopA = tK + 0.03;
    } else if (tech === 'quickCut') {
      E('A', 'fader', tK - 0.01, 1); E('A', 'fader', tK, 0, 'lin'); E('B', 'fader', tK - 0.002, 0); E('B', 'fader', tK + 0.008, 1, 'lin');
      tEnd = tK + beat; stopA = tK + 0.03;
    } else if (tech === 'loopRollDrop') {
      const steps = [[K - 8, 4, 1], [K - 4, 2, 0.5], [K - 2, 1, 0.25], [K - 1, 1, 0.125]]; // [start beat, beats long, roll length in beats]
      for (const [k, n, len] of steps) rolls.push({ deck: 'A', t: beatA(k), until: beatA(k + n), pos: beatPos(ta, k), len: len * ta.spb, rate: rateA });
      E('A', 'slip', beatA(K - 8) - 0.004, 1); E('A', 'slip', beatA(K - 8), 0, 'lin');
      E('A', 'hp', beatA(K - 8), 10); E('A', 'hp', tK, 900, 'exp');
      noise.push({ t: beatA(K - 8), until: tK, peak: 0.22 });
      E('A', 'fader', tK - 0.006, 1); E('A', 'fader', tK, 0, 'lin'); E('B', 'fader', tK - 0.002, 0); E('B', 'fader', tK + 0.006, 1, 'lin');
      tEnd = tK + beat; stopA = tK + 0.03;
    } else if (tech === 'backspin') {
      const t1 = beatA(K - 1);
      spins.push({ deck: 'A', t: t1, dur: beat * 0.95, pos: posAt(A.segs, t1) });
      E('A', 'slip', t1 - 0.004, 1); E('A', 'slip', t1, 0, 'lin');
      E('B', 'fader', tK - 0.002, 0); E('B', 'fader', tK + 0.006, 1, 'lin');
      tEnd = tK + beat; stopA = tK + 0.02;
    } else if (tech === 'brake') {
      const t1 = beatA(K - 2);
      E('A', 'rate', t1, rateA); E('A', 'rate', t1 + 1.9 * beat, 0.02, 'lin'); E('A', 'fader', t1 + 1.2 * beat, 1); E('A', 'fader', tK - 0.01, 0, 'lin');
      E('B', 'fader', tK - 0.002, 0); E('B', 'fader', tK + 0.006, 1, 'lin');
      tEnd = tK + beat; stopA = tK + 0.02;
    }
    // after the mix: glide B back to its own tempo in 16 small steps (one per 2 beats) so the next song fits
    const glide = []; const r0 = segsB[0].rate;
    if (Math.abs(r0 - 1) > 0.004) { const kB0 = startBeatB + Math.ceil((posAt(segsB, tEnd) - posB0) / tb.spb) + 8;
      for (let i = 1; i <= 16; i++) { const k = kB0 + 2 * i, t = timeAtPos(segsB, beatPos(tb, k)), r = r0 + (1 - r0) * i / 16;
        segsB.push({ t0: t, p0: beatPos(tb, k), rate: r }); glide.push({ t, rate: r }); } }
    const tStart = Math.min(tK, ...ev.filter(e => e.who === 'A').map(e => e.t), ...rolls.map(r => r.t), ...spins.map(s => s.t), ...noise.map(n => n.t));
    const al = TECH[tech].overlap ? alignment(A.segs, ta, segsB, tb, tK, tEnd) : alignment(A.segs, ta, segsB, tb, tK, tK + 0.001);
    return { tech, label: TECH[tech].label, K, tK, tStart, tEnd, stopA, beat, rateB: segsB[0].rate, fit, posB0, startBeatB, segsB, glide, events: ev, rolls, spins, noise,
      predictedWorstMs: al.worstMs };
  }

  /* manual tempo correction: factor 2 (double-time) or 0.5 (half-time). Beat indices are remapped so the
     DJ points stay at the same song positions; the grid phase (first beat) is kept. */
  function rescaleGrid(t, factor) {
    const r = Object.assign({}, t), f = factor >= 1 ? 2 : 0.5, mapK = k => f === 2 ? 2 * k : Math.floor(k / 2);
    r.bpm = t.bpm * f; r.spb = 60 / r.bpm; r.db0 = f === 2 ? (2 * t.db0) % 4 : Math.floor(t.db0 / 2) % 4;
    for (const key of ['mixInBeat', 'dropBeat', 'mixOutBeat']) { let k = mapK(t[key]); k = r.db0 + 4 * Math.round((k - r.db0) / 4); r[key] = Math.max(r.db0, k); }
    r.lastBeat = Math.floor((t.dur - r.firstBeat) / r.spb); r.nBeats = r.lastBeat;
    if (r.mixOutBeat > r.lastBeat - 8) r.mixOutBeat = r.db0 + 4 * Math.floor((r.lastBeat - 16 - r.db0) / 4);
    r.octaveConf = 1; r.octaveSuspect = false; r.corrected = (t.corrected || 1) * f; return r;
  }
  /* tap tempo: taps (seconds) → bpm, then pick the octave of the analysed tempo closest to it */
  function tapTempo(taps, analysedBpm) {
    if (taps.length < 4) return null; const iv = []; for (let i = 1; i < taps.length; i++) iv.push(taps[i] - taps[i - 1]);
    iv.sort((a, b) => a - b); const med = iv[Math.floor(iv.length / 2)], bpm = 60 / med;
    let best = null; for (const f of [1, 2, 0.5]) { const b = analysedBpm * f, e = Math.abs(b / bpm - 1); if (!best || e < best.err) best = { factor: f, err: e }; }
    return { tapped: +bpm.toFixed(1), factor: best.err < 0.06 ? best.factor : null };
  }
  const PREVIEW_MAX_S = 90;
  return { fft, analyse, rescaleGrid, tapTempo, PREVIEW_MAX_S, camelot, keyScore, keyFromChroma, posAt, rateAt, timeAtPos, beatPos, nextGrid, alignment,
    tempoFit, targetEnergy, normaliseEnergy, chooseNext, chooseTechnique, planTransition, TECH, rng, clamp };
});
