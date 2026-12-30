/* JHOOM Producer Mode: on top of the mix, JHOOM plays its own drums (dhol, claps, hats, shakers, congas), builds
   tension (snare roll, riser, bass pull, filter, beat-roll, vocal chop, 1-beat silence) and releases into a drop with an
   impact. Every sound is synthesised here (original, no samples from anyone). Everything is scheduled on the audio clock,
   locked to the live song's beat grid; decisions run in a 50 ms timer that never touches the audio thread.
   If anything here fails, Producer Mode switches itself off and the normal mix keeps playing.
   The PACK part also runs in Node (test/export_pack.js) to write the sound pack as WAV files. */
const JHOOM_PACK = (function () {
  'use strict';
  function biquad(x, sr, type, f0, Q) {   // RBJ biquad over a Float32Array (offline, for the pack only)
    const w = 2 * Math.PI * f0 / sr, c = Math.cos(w), al = Math.sin(w) / (2 * Q); let b0, b1, b2;
    if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; } else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; } else { b0 = al; b1 = 0; b2 = -al; }
    const a0 = 1 + al, a1 = -2 * c, a2 = 1 - al, y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) { const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; } return y;
  }
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; };
  const noise = n => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = rnd(); return a; };
  const env = (n, sr, att, dec) => { const a = new Float32Array(n); for (let i = 0; i < n; i++) { const t = i / sr; a[i] = t < att ? t / att : Math.exp(-(t - att) / dec); } return a; };
  const tone = (n, sr, f0, f1, glide, shape) => { const a = new Float32Array(n); let ph = 0; for (let i = 0; i < n; i++) { const t = i / sr, f = f1 + (f0 - f1) * Math.exp(-t / glide); ph += 2 * Math.PI * f / sr; a[i] = shape === 'tri' ? Math.asin(Math.sin(ph)) * 0.64 : Math.sin(ph); } return a; };
  const mul = (a, b, k) => { const y = new Float32Array(a.length); for (let i = 0; i < a.length; i++) y[i] = a[i] * b[i] * (k ?? 1); return y; };
  const add = (...xs) => { const n = Math.max(...xs.map(x => x.length)), y = new Float32Array(n); for (const x of xs) for (let i = 0; i < x.length; i++) y[i] += x[i]; return y; };
  const norm = (x, pk) => { let m = 0; for (const v of x) m = Math.max(m, Math.abs(v)); const k = m ? pk / m : 0; for (let i = 0; i < x.length; i++) x[i] *= k; return x; };
  const delayed = (x, sr, s) => { const o = Math.round(s * sr), y = new Float32Array(x.length + o); y.set(x, o); return y; };
  function make(sr) {
    seed = 7; const N = s => Math.round(s * sr), P = {};
    P.kick = norm(add(mul(tone(N(.45), sr, 160, 45, .035), env(N(.45), sr, .002, .16)), mul(biquad(noise(N(.01)), sr, 'hp', 2500, .7), env(N(.01), sr, 0, .003), .5)), .9);
    const cl = () => mul(biquad(noise(N(.2)), sr, 'bp', 1300, 1.2), env(N(.2), sr, .001, .045));
    P.clap = norm(add(cl(), delayed(cl(), sr, .011), delayed(cl(), sr, .022), delayed(mul(biquad(noise(N(.25)), sr, 'bp', 1100, .9), env(N(.25), sr, .001, .09)), sr, .03)), .8);
    P.hatC = norm(mul(biquad(biquad(noise(N(.06)), sr, 'hp', 7000, .7), sr, 'hp', 7000, .7), env(N(.06), sr, .0005, .012)), .55);
    P.hatO = norm(mul(biquad(noise(N(.3)), sr, 'hp', 6500, .7), env(N(.3), sr, .001, .08)), .45);
    P.shaker = norm(mul(biquad(noise(N(.07)), sr, 'bp', 6000, 1.5), env(N(.07), sr, .012, .018)), .4);
    P.snare = norm(add(mul(biquad(noise(N(.2)), sr, 'bp', 2200, .8), env(N(.2), sr, .001, .05)), mul(tone(N(.12), sr, 230, 185, .02), env(N(.12), sr, .001, .03), .7)), .7);
    P.dholLow = norm(add(mul(tone(N(.45), sr, 120, 82, .05), env(N(.45), sr, .003, .15)), mul(biquad(noise(N(.04)), sr, 'lp', 700, .7), env(N(.04), sr, .001, .01), .4)), .85);
    P.tilli = norm(add(mul(biquad(noise(N(.08)), sr, 'bp', 3200, 2), env(N(.08), sr, .0005, .015)), mul(tone(N(.08), sr, 520, 440, .01, 'tri'), env(N(.08), sr, .0005, .02), .6)), .6);
    P.conga = norm(mul(tone(N(.25), sr, 300, 235, .02), env(N(.25), sr, .001, .06)), .6);
    P.impact = norm(add(mul(tone(N(2.2), sr, 70, 28, .5), env(N(2.2), sr, .003, .7)), mul(biquad(noise(N(1)), sr, 'lp', 2000, .7), env(N(1), sr, .001, .18), .7), mul(biquad(noise(N(2)), sr, 'hp', 4000, .7), env(N(2), sr, .01, .5), .15)), .95);
    P.subdrop = norm(mul(tone(N(1.6), sr, 90, 30, .45), env(N(1.6), sr, .005, .6)), .9);
    P.crash = norm(mul(biquad(noise(N(2.5)), sr, 'hp', 4500, .6), env(N(2.5), sr, .002, .6)), .5);
    return P;
  }
  return { make };
})();
if (typeof module !== 'undefined') module.exports = JHOOM_PACK;

(function () {
  'use strict';
  if (typeof window === 'undefined') return;
  const J = window.JHOOM; if (!J) return;
  const $ = id => document.getElementById(id);
  // 16 steps per bar. lvl = minimum intensity (1 light, 2 medium, 3 full) at which the part plays.
  const STYLES = {
    festival: [{ i: 'hatC', s: [2, 6, 10, 14], lvl: 1, g: .32 }, { i: 'clap', s: [4, 12], lvl: 2, g: .42 }, { i: 'shaker', s: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], lvl: 3, g: .10 }, { i: 'hatO', s: [2, 10], lvl: 3, g: .16 }],
    desi: [{ i: 'tilli', s: [2, 6, 7, 10, 14, 15], lvl: 1, g: .30 }, { i: 'dholLow', s: [0, 3, 8, 11], lvl: 2, g: .40 }, { i: 'clap', s: [4, 12], lvl: 2, g: .28 }, { i: 'tilli', s: [11], lvl: 3, g: .22 }, { i: 'shaker', s: [2, 6, 10, 14], lvl: 3, g: .10 }],
    afro: [{ i: 'shaker', s: [2, 6, 10, 14], lvl: 1, g: .18 }, { i: 'shaker', s: [0, 1, 3, 4, 5, 7, 8, 9, 11, 12, 13, 15], lvl: 1, g: .08 }, { i: 'conga', s: [3, 6, 10, 13], lvl: 2, g: .36 }, { i: 'conga', s: [14], lvl: 3, g: .26 }, { i: 'dholLow', s: [0, 7], lvl: 3, g: .22 }]
  };
  const PH_STYLE = { welcome: 'afro', social: 'afro', dance: 'desi', peak: 'festival', prep: 'festival', countdown: 'festival', celebration: 'festival', after: 'desi', closing: 'afro' };
  const PR = { mode: localStorage.getItem('jhoom.producer') || 'auto', buf: null, bus: null, lastT: 0, level: 0, style: 'desi', why: 'starting', lastPhraseK: null,
    building: null, lastBuild: 0, err: 0, vol: 1 };
  const log = m => { PR.why = m; try { window.JHOOM_PARTY && JHOOM_PARTY.log && JHOOM_PARTY.log('producer: ' + m); } catch (e) {} };
  const ac = () => J.ac(), T = () => J.ac().currentTime;
  function init() {
    if (PR.buf || !ac()) return !!PR.buf; const a = ac(), P = JHOOM_PACK.make(a.sampleRate); PR.buf = {};
    for (const k in P) { const b = a.createBuffer(1, P[k].length, a.sampleRate); b.copyToChannel(P[k], 0); PR.buf[k] = b; }
    PR.bus = a.createGain(); PR.bus.gain.value = 0.5; PR.bus.connect(J.M.hp);       // drum layers: under the master filter and the duck
    PR.fx = a.createGain(); PR.fx.gain.value = 0.6; PR.fx.connect(J.M.fx);           // risers and impacts: not filtered
    return true;
  }
  function play(name, t, gain, out, rate) { const a = ac(), s = a.createBufferSource(), g = a.createGain(); s.buffer = PR.buf[name]; if (rate) s.playbackRate.value = rate; g.gain.value = gain; s.connect(g); g.connect(out || PR.bus); s.start(t); }
  const beatT = (d, k) => J.L.timeAtPos(d.segs, J.L.beatPos(d.track, k));
  const phase = () => { try { return JHOOM_PARTY.phaseNow(); } catch (e) { return { id: 'dance', e: 0.75 }; } };
  const nearMidnight = () => { try { const l = (JHOOM_PARTY.target() - Date.now()) / 1000; return l < 90 && l > -20; } catch (e) { return false; } };

  /* ---------- the AI's decisions, once per 16-beat phrase */
  function decide(d, k) {
    const ph = phase(), tr = d.track, db = tr.db0 || 0, S = J.S;
    PR.style = PR.mode === 'auto' ? (PH_STYLE[ph.id] || 'desi') : PR.mode;
    let lv = ph.e < 0.4 ? 0 : ph.e < 0.6 ? 1 : ph.e < 0.85 ? 2 : 3, why = `${ph.name || ph.id} phase (energy ${Math.round(ph.e * 100)}%)`;
    if (k < tr.mixInBeat + 16) { lv++; why += ', song intro is thin: adding groove'; }
    else if (k >= tr.mixOutBeat) { lv++; why += ', song outro: keeping the floor moving'; }
    else if (tr.dropBeat > k && tr.dropBeat - k <= 16) { lv = 0; why += ', song drop coming: giving it space'; }
    else if (Math.floor((k - db) / 16) % 4 === 3) { lv--; why += ', letting the groove breathe for one phrase'; }
    if (S.committed) { lv--; why += ', mixing songs: lighter'; }
    if (nearMidnight()) { lv = 0; why = 'midnight countdown: drums off'; }
    lv = Math.max(0, Math.min(3, lv));
    if (lv !== PR.level || PR.lastStyle !== PR.style) log(`${lv ? PR.style + ' drums level ' + lv : 'drums off'} — ${why}`);
    PR.level = lv; PR.lastStyle = PR.style;
    // build & drop: dance-floor phases only, never while mixing or near midnight, at most every 4 minutes
    if (!PR.building && !S.committed && !nearMidnight() && ['dance', 'peak', 'prep', 'after'].includes(ph.id) && Date.now() - PR.lastBuild > 240000) {
      const room = tr.mixOutBeat - k, played = k - (tr.mixInBeat || 0);
      if (room > 48 && played >= 32) {
        const toDrop = tr.dropBeat - k;
        if (toDrop >= 16 && toDrop <= 32 && (toDrop % 16) === 0) build(d, tr.dropBeat - 16, 'the song\'s own drop is 16 beats away: building into it');
        else if (Math.random() < (ph.id === 'peak' || ph.id === 'prep' ? 0.3 : 0.15)) build(d, k + 16, 'peak-energy phase: making a fresh drop');
      }
    }
  }

  /* ---------- build-up and drop: 16 beats from beat k0, drop on beat k0+16 */
  function build(d, k0, why) {
    try {
      init(); const a = ac(), S = J.S, t0 = beatT(d, k0), td = beatT(d, k0 + 16), b = (td - t0) / 16;
      if (PR.building || t0 < T() + 0.1 || b <= 0.2 || b > 1) return false;
      PR.building = { k0, td }; PR.lastBuild = Date.now(); const holdWas = S.hold; S.hold = true;
      log(`BUILD-UP in ${Math.max(0, t0 - T()).toFixed(1)} s, drop at ${new Date(Date.now() + (td - T()) * 1000).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })} — ${why}`);
      // snare roll: quarters, eighths, sixteenths, rising
      const hits = []; for (let i = 0; i < 8; i++) hits.push(i); for (let i = 8; i < 12; i += 0.5) hits.push(i); for (let i = 12; i < 15; i += 0.25) hits.push(i);
      hits.forEach(x => play('snare', t0 + x * b, 0.12 + 0.38 * (x / 15), PR.bus, 1 + 0.25 * (x / 15)));
      // riser: band-passed noise sweeping up
      const s = a.createBufferSource(); s.buffer = J.M.noise; s.loop = true; const f = a.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2.5; const g = a.createGain();
      f.frequency.setValueAtTime(350, t0); f.frequency.exponentialRampToValueAtTime(9000, td - b); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.28, td - b - 0.01); g.gain.linearRampToValueAtTime(0, td - b + 0.03);
      s.connect(f); f.connect(g); g.connect(PR.fx); s.start(t0); s.stop(td);
      // master filter up, bass pulled out of the song
      const hp = J.M.hp.frequency; hp.cancelScheduledValues(t0); hp.setValueAtTime(10, t0 + 4 * b); hp.exponentialRampToValueAtTime(700, td - b);
      const lo = d.n.gLow.gain, lv = J.base(d, 'low'); lo.cancelScheduledValues(t0); lo.setValueAtTime(lv, t0 + 8 * b); lo.linearRampToValueAtTime(lv * 0.15, td - b);
      // beat-roll: the song's last beat loops (slip mode: the song keeps running underneath)
      if (d.main && d.buf) { const r = J.playRoll(d, { t: t0 + 12 * b, pos: J.L.posAt(d.segs, t0 + 12 * b), len: d.track.spb, rate: J.rateNow(d), until: td - b });
        const sl = d.n.slip.gain; sl.setValueAtTime(1, t0 + 12 * b - 0.004); sl.linearRampToValueAtTime(0, t0 + 12 * b); }
      // voice: "Teen... do... ek... DROP!" ending on the drop, else a vocal chop stutter
      const vk = ['m_drop1', 'f_drop1', 'm_drop2', 'f_drop2'].find(n => J.DROPS[n] && J.DROPS[n].duration < 8 * b), vb = vk && J.DROPS[vk];
      if (vb) { const end = lastSound(vb); const vs = a.createBufferSource(); vs.buffer = vb; vs.connect(J.M.drops); vs.start(Math.max(T() + 0.05, td - end + 0.05)); }
      else chop(t0 + 12 * b, b, 12);
      // one beat of silence, then the drop
      const du = J.M.duck.gain; du.cancelScheduledValues(td - b); du.setValueAtTime(1, td - b - 0.01); du.linearRampToValueAtTime(0.0, td - b + 0.01); du.setValueAtTime(0, td - 0.004); du.linearRampToValueAtTime(1, td);
      hp.setValueAtTime(10, td); lo.setValueAtTime(lv, td); d.n.slip.gain.setValueAtTime(0, td - 0.004); d.n.slip.gain.linearRampToValueAtTime(1, td);
      play('impact', td, 0.7, PR.fx); play('crash', td, 0.5, PR.fx); play('kick', td, 0.6, PR.fx);
      setTimeout(() => { PR.building = null; if (!holdWas) S.hold = false; log('DROP! back to full energy'); }, Math.max(0, (td - T()) * 1000 + 200));
      return true;
    } catch (e) { fail(e); return false; }
  }
  function lastSound(buf) { const x = buf.getChannelData(0); for (let i = x.length - 1; i > 0; i -= 64) if (Math.abs(x[i]) > 0.03) return i / buf.sampleRate; return buf.duration; }
  function chop(t, b, n) {   // first syllable of a JHOOM voice line, re-triggered on 16ths
    const vb = ['m_hype1', 'f_hype1', 'm_g_hands', 'peak_make_some_noise'].map(k => J.DROPS[k]).find(Boolean); if (!vb) return;
    const x = vb.getChannelData(0); let st = 0; for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > 0.05) { st = i / vb.sampleRate; break; }
    for (let i = 0; i < n; i++) { const a = ac(), s = a.createBufferSource(), g = a.createGain(), tt = t + i * b / 4, len = Math.min(b / 4, 0.14); s.buffer = vb; g.gain.setValueAtTime(0.7, tt); g.gain.setValueAtTime(0.7, tt + len - 0.01); g.gain.linearRampToValueAtTime(0, tt + len); s.connect(g); g.connect(J.M.drops); s.start(tt, st, len + 0.01); }
  }

  /* ---------- the drum scheduler: 50 ms timer, 300 ms look-ahead on the audio clock */
  function tick() {
    if (PR.mode === 'off' || !ac() || !J.S.auto) return;
    const d = J.fxDeck(); if (!d || !d.segs || !d.track || !d.main) return;
    if (!init()) return;
    const now = T(), b = J.beatSec(d); if (!(b > 0.25 && b < 1)) return;
    let g = J.L.nextGrid(d.segs, d.track, now - b + 0.001, 1);
    for (let guard = 0; guard < 4 && g.t < now + 0.3; guard++) {
      const db = d.track.db0 || 0, inBar = (((g.k - db) % 4) + 4) % 4;
      if ((((g.k - db) % 16) + 16) % 16 === 0 && g.k !== PR.lastPhraseK && g.t > now) { PR.lastPhraseK = g.k; decide(d, g.k); }
      const parts = STYLES[PR.style] || [];
      for (let q = 0; q < 4; q++) {
        const ts = g.t + q * b / 4; if (ts <= PR.lastT + 0.005 || ts < now + 0.015 || ts > now + 0.3) continue; PR.lastT = ts;
        if (PR.building || !PR.level) continue; const step = inBar * 4 + q;
        for (const p of parts) if (p.lvl <= PR.level && p.s.includes(step)) play(p.i, ts, p.g * PR.vol);
      }
      g = J.L.nextGrid(d.segs, d.track, g.t + 0.01, 1);
    }
  }
  function fail(e) { PR.err++; log('producer error, switched off (mix keeps playing): ' + (e && e.message)); PR.mode = 'off'; const s = $('pd-mode'); if (s) s.value = 'off'; }
  setInterval(() => { try { tick(); } catch (e) { fail(e); } }, 50);

  /* ---------- controls in the party panel */
  function ui() {
    const body = document.querySelector('#pty .body'); if (!body) return setTimeout(ui, 500);
    const row = document.createElement('div'); row.innerHTML = `<div class="row"><b>🥁 Producer:</b> <select id="pd-mode" style="flex:1">
      <option value="auto">Auto (by phase)</option><option value="desi">Desi dhol</option><option value="festival">Festival</option><option value="afro">Afro house</option><option value="off">Off (plain mix)</option></select>
      <button id="pd-build">Build + Drop</button></div><div class="row"><button id="pd-fuse">🔀 Next mix: Fusion (16 bars together)</button></div><div class="row"><small id="pd-why"></small></div>`;
    body.insertBefore(row, body.querySelector('.lg'));
    $('pd-mode').value = PR.mode; $('pd-mode').onchange = () => { PR.mode = $('pd-mode').value; localStorage.setItem('jhoom.producer', PR.mode); PR.lastStyle = null; log('mode: ' + PR.mode); };
    $('pd-build').onclick = () => { J.ensureAudio(); const d = J.fxDeck(); if (!d || !d.segs || !d.main) return log('play a song first');
      if (PR.building) return log('already building'); if (J.S.committed) return log('mixing right now: build after this transition');
      const g = J.L.nextGrid(d.segs, d.track, T() + 0.3, 4); build(d, g.k, 'operator asked'); };
    $('pd-fuse').onclick = () => { const S = J.S; if (S.committed) return log('mixing right now: fusion on the next mix'); S.forceTech = 'fusion'; S.next = null;
      log('next mix = FUSION: both songs play together for 16 bars (best when keys match; JHOOM falls back to a bass swap if the song is too short)'); };
    setInterval(() => { const w = $('pd-why'); if (w) w.textContent = (PR.mode === 'off' ? 'Off: plain mix. ' : '') + (PR.building ? '⚡ building… ' : '') + PR.why; }, 500);
  }
  ui();
  window.JHOOM_PRODUCER = { PR, build: (k) => { const d = J.fxDeck(); return d && build(d, k ?? J.L.nextGrid(d.segs, d.track, T() + 0.3, 4).k, 'test'); }, decide };
})();
