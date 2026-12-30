/* JHOOMWAVE Live DJ v3 · engine + UI. Songs are the user's own files (file picker), decoded and analysed in this
   browser (Web Worker), never uploaded. Sound path: AudioBufferSourceNodes → per-deck trim → 3-band isolator →
   DJ filter → channel fader → crossfader → master (echo send, riser filter, limiter, soft clip).
   Timing rule: every musical event is scheduled on the AudioContext clock (start(when), AudioParam automation).
   JS timers only *plan* (12 s ahead), so a locked screen or a busy page cannot move a beat. No network, no LLM. */
(function () {
  'use strict';
  const L = window.LDJ, $ = id => document.getElementById(id), Q = new URLSearchParams(location.search), TEST = Q.has('test');
  const TESTSEQ = Q.get('tech') ? Q.get('tech').split(',').filter(t => L.TECH[t]) : null;
  const rand = TEST ? L.rng(+Q.get('seed') || 1) : Math.random;
  const fmt = s => { s = Math.max(0, s || 0); return Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0'); };
  const dbg = x => Math.pow(10, x / 20);
  const eqGain = v => v <= 75 ? Math.pow(v / 75, 2) : dbg((v - 75) / 25 * 6);
  const eqInv = g => g <= 1 ? 75 * Math.sqrt(Math.max(0, g)) : 75 + 25 * (20 * Math.log10(g)) / 6;
  const filtFreqs = f => ({ lp: f < -0.03 ? 20000 * Math.pow(150 / 20000, -f) : 20000, hp: f > 0.03 ? 10 * Math.pow(600, f) : 10 });
  const MC = { hype1: 'Haath upar! Next drop is coming!', hype2: 'Volume full, sharam band. Chalo!', hype3: 'Yeh wala sabko nachayega. Ready?', drop1: 'Teen… do… ek… DROP!',
    drop2: 'Bass wapas aa gaya. Jump!', start2: "Dance floor khul gaya hai. Let's go!", g_hands: 'Haath upar! Shor machao!', g_again: 'Ek baar aur… zor se!' };

  let ac = null; const M = {}; const crate = []; let seq = 0;
  const newDeck = id => ({ id, track: null, buf: null, main: null, segs: null, playing: false, pos: 0, loadingId: null,
    ui: { fader: 1, low: 75, mid: 75, high: 75, kill: { low: false, mid: false, high: false }, filter: 0, trim: 0, tempo: 0, sync: false } });
  const D = { A: newDeck('A'), B: newDeck('B') };
  const other = id => id === 'A' ? 'B' : 'A';
  const S = { auto: false, live: null, next: null, plan: null, committed: null, hold: false, bias: 0, setStart: 0, played: new Set(), requests: [], lastTechs: [], hurry: null, forceTech: null, drop: false, history: [], starting: false };
  const LOG = [];
  function say(txt, head) { $('ailog').innerHTML = ''; const b = document.createElement('b'); b.textContent = head || 'AI DJ'; $('ailog').append(b, document.createTextNode(txt)); }

  /* ================================================================ audio graph */
  const g = v => { const n = ac.createGain(); n.gain.value = v; return n; };
  const bq = (type, f, q) => { const n = ac.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; };
  const chain = (...n) => { for (let i = 0; i < n.length - 1; i++) n[i].connect(n[i + 1]); };
  function ensureAudio() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return ac; }
    const C = window.AudioContext || window.webkitAudioContext; ac = new C({ latencyHint: 'playback' });
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
    M.bus = g(1); M.hp = bq('highpass', 10, 0.9); M.duck = g(1); M.pre = g(+$('mvol').value);
    chain(M.bus, M.hp, M.duck, M.pre);
    M.echoIn = g(1); M.delay = ac.createDelay(4); M.delay.delayTime.value = 0.375; M.echoLp = bq('lowpass', 3800, 0.7); M.echoHp = bq('highpass', 250, 0.7); M.fb = g(0.5); M.wet = g(0.8);
    chain(M.echoIn, M.delay, M.echoLp, M.echoHp, M.fb, M.delay); M.echoHp.connect(M.wet); M.wet.connect(M.duck);
    M.fx = g(1); M.fx.connect(M.pre); M.drops = g(1); M.drops.connect(M.pre);
    // limiter: fast compressor at ratio 20, then a soft clip stage as the last safety net (never hard clips)
    M.lim = ac.createDynamicsCompressor(); M.lim.threshold.value = -3; M.lim.knee.value = 0; M.lim.ratio.value = 20; M.lim.attack.value = 0.001; M.lim.release.value = 0.12;
    M.clip = ac.createWaveShaper(); const cv = new Float32Array(4097);
    for (let i = 0; i < cv.length; i++) { const x = i / 2048 - 1, a = Math.abs(x); cv[i] = Math.sign(x) * (a < 0.85 ? a : 0.85 + 0.14 * Math.tanh((a - 0.85) / 0.14)); }
    M.clip.curve = cv; M.clip.oversample = '2x';
    M.out = g(1); chain(M.pre, M.lim, M.clip, M.out); M.out.connect(ac.destination);
    M.split = ac.createChannelSplitter(2); M.anL = ac.createAnalyser(); M.anR = ac.createAnalyser(); M.anL.fftSize = M.anR.fftSize = 512; M.out.connect(M.split); M.split.connect(M.anL, 0); M.split.connect(M.anR, 1);
    for (const d of Object.values(D)) buildDeck(d);
    applyXf(); M.noise = (() => { const b = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), x = b.getChannelData(0); for (let i = 0; i < x.length; i++) x[i] = Math.random() * 2 - 1; return b; })();
    loadDrops(); if (TEST) setupRecorder();
    return ac;
  }
  function buildDeck(d) {
    const n = {}; n.slip = g(1); n.input = g(1); n.trim = g(1); chain(n.slip, n.input, n.trim);
    const lp = f => bq('lowpass', f, Math.SQRT1_2), hp = f => bq('highpass', f, Math.SQRT1_2);
    n.gLow = g(1); n.gMid = g(1); n.gHigh = g(1); n.sum = g(1);
    chain(n.trim, lp(200), lp(200), n.gLow, n.sum); chain(n.trim, hp(200), hp(200), lp(2500), lp(2500), n.gMid, n.sum); chain(n.trim, hp(2500), hp(2500), n.gHigh, n.sum);
    n.lp = bq('lowpass', 20000, 1); n.hp = bq('highpass', 10, 1); chain(n.sum, n.lp, n.hp);
    n.send = g(0); n.hp.connect(n.send); n.send.connect(M.echoIn);       // post-filter, pre-fader: echo-out leaves a tail
    n.fader = g(1); n.xf = g(Math.SQRT1_2); chain(n.hp, n.fader, n.xf, M.bus);
    d.n = n; applyDeckParams(d);
  }
  function applyDeckParams(d, t) {
    if (!ac) return; t = t ?? ac.currentTime; const n = d.n, u = d.ui, f = filtFreqs(u.filter);
    const set = (p, v) => { p.cancelScheduledValues(t); p.setValueAtTime(v, t); };
    set(n.fader.gain, u.fader); set(n.gLow.gain, u.kill.low ? 0 : eqGain(u.low)); set(n.gMid.gain, u.kill.mid ? 0 : eqGain(u.mid)); set(n.gHigh.gain, u.kill.high ? 0 : eqGain(u.high));
    set(n.lp.frequency, f.lp); set(n.hp.frequency, f.hp); set(n.send.gain, 0); set(n.slip.gain, 1);
    set(n.trim.gain, dbg((d.track ? d.track.trimDb : 0) + u.trim));
  }
  function applyXf() { if (!ac) return; const x = +$('xf').value; D.A.n.xf.gain.value = Math.cos(x * Math.PI / 2); D.B.n.xf.gain.value = Math.sin(x * Math.PI / 2); }

  /* ================================================================ deck transport */
  const now = () => ac.currentTime;
  const posNow = d => d.playing && d.segs ? L.posAt(d.segs, now()) : d.pos;
  const rateNow = d => d.playing && d.segs ? L.rateAt(d.segs, now()) : 1 + d.ui.tempo / 100;
  function startDeck(d, when, pos, rate) {
    if (d.main) killMain(d, when);
    const s = ac.createBufferSource(); s.buffer = d.buf; s.playbackRate.value = rate;
    const gg = ac.createGain(); gg.gain.value = 0; gg.gain.setValueAtTime(0, when); gg.gain.linearRampToValueAtTime(1, when + 0.003);
    s.connect(gg); gg.connect(d.n.slip); s.start(when, Math.max(0, pos));
    const m = { s, g: gg }; s.onended = () => { if (d.main === m) { d.main = null; d.playing = false; d.pos = d.buf ? d.buf.duration : 0; onEnded(d); } };
    d.main = m; d.segs = [{ t0: when, p0: pos, rate }]; d.playing = true; d.ui.tempo = (rate - 1) * 100;
  }
  function killMain(d, when) { const m = d.main; if (!m) return; d.main = null; fadeStop(m, Math.max(when, now())); }
  function fadeStop(m, t) { m.g.gain.cancelScheduledValues(t); m.g.gain.setValueAtTime(1, t); m.g.gain.linearRampToValueAtTime(0, t + 0.004); try { m.s.stop(t + 0.006); } catch (e) {} }
  function pause(d) { if (!d.playing) return; d.pos = posNow(d); killMain(d, now()); d.playing = false; d.segs = null; }
  function setRate(d, rate) { d.ui.tempo = (rate - 1) * 100; if (!d.playing || !d.main) return; const t = now() + 0.02, p = d.main.s.playbackRate;
    p.cancelScheduledValues(t); p.setValueAtTime(rate, t); d.segs = d.segs.filter(s => s.t0 <= t); d.segs.push({ t0: t, p0: L.posAt(d.segs, t), rate }); }
  function onEnded(d) { if (S.auto && S.live === d.id && !S.committed) { say(`"${d.track.title}" ended before a mix was possible.`); } }
  async function decodeFull(file) { const ab = await file.arrayBuffer(); return await new Promise((res, rej) => { const p = ac.decodeAudioData(ab, res, rej); if (p && p.then) p.then(res, rej); }); }
  async function loadDeck(d, t) {
    ensureAudio(); if (d.playing) pause(d); d.loadingId = t.id; d.loadErr = null;
    try { const buf = await decodeFull(t.file); if (d.loadingId !== t.id) return false; d.buf = buf; }
    catch (e) { d.loadErr = String(e); d.loadingId = null; say(`Could not open "${t.title}" on deck ${d.id}.`); return false; }
    d.loadingId = null; d.track = t; d.pos = L.beatPos(t, t.mixInBeat); d.segs = null; d.ui.tempo = 0; d.ui.sync = false; applyDeckParams(d); renderCrate(); syncUI(); return true;
  }

  /* ================================================================ crate: add + analyse (worker) */
  let worker = null, wid = 0; const waiting = {};
  try { worker = new Worker('worker.js'); worker.onmessage = e => { const w = waiting[e.data.id]; if (w) { delete waiting[e.data.id]; e.data.error ? w.rej(new Error(e.data.error)) : w.res(e.data.r); } };
    worker.onerror = () => { worker = null; }; } catch (e) { worker = null; }
  function analyseOff(mono, sr) { if (!worker) return new Promise(r => setTimeout(r, 10)).then(() => L.analyse(mono, sr));
    return new Promise((res, rej) => { const id = ++wid; waiting[id] = { res, rej }; worker.postMessage({ id, mono, sr }, [mono.buffer]); }); }
  async function decodeLow(file) {
    const ab = await file.arrayBuffer(); const C = window.OfflineAudioContext || window.webkitOfflineAudioContext; let ctx;
    try { ctx = new C(1, 1, 22050); } catch (e) { ctx = new C(1, 1, 44100); }
    return await new Promise((res, rej) => { const p = ctx.decodeAudioData(ab, res, rej); if (p && p.then) p.then(res, rej); });
  }
  let busy = Promise.resolve();
  function addFiles(files) {
    const list = [...files].filter(f => /^audio\//.test(f.type) || /\.(mp3|m4a|aac|wav|ogg|flac|opus)$/i.test(f.name));
    if (!list.length) { say('Those files are not songs. Pick MP3, M4A or WAV files.'); notice('Yeh files gaane nahi hain. MP3, M4A ya WAV chuno.'); return; }
    for (const f of list) {
      const t = { id: 's' + (++seq), title: f.jTitle || f.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim().slice(0, 60) || 'Song', file: f, status: 'queued', demo: !!f.jFull };
      crate.push(t); renderCrate();
      busy = busy.then(async () => {
        t.status = 'analysing'; renderCrate();
        try { const b = await decodeLow(f); const n = b.length, mono = new Float32Array(n), c0 = b.getChannelData(0), c1 = b.numberOfChannels > 1 ? b.getChannelData(1) : c0;
          for (let i = 0; i < n; i++) mono[i] = (c0[i] + c1[i]) * 0.5;
          const r = await analyseOff(mono, b.sampleRate); Object.assign(t, r); applyCueSheet(t); t.trimDb = L.clamp(-14 - r.rmsDb, -9, 6); t.preview = !t.demo && r.dur < L.PREVIEW_MAX_S; t.hot = [null, null, null, null]; t.status = 'ready';
          L.normaliseEnergy(crate.filter(x => x.status === 'ready'));
          say(`"${t.title}": ${t.bpm.toFixed(1)} BPM${t.octaveSuspect ? ' (or ' + t.altBpm + '? check ×2/÷2)' : ''}${t.preview ? ', PREVIEW (under 90 s)' : ''}, key ${t.key}, mix-in ${fmt(L.beatPos(t, t.mixInBeat))}, mix-out ${fmt(L.beatPos(t, t.mixOutBeat))}.`, 'ANALYSED');
        } catch (e) { t.status = 'error'; t.err = String(e && e.message || e); say(`Could not read "${t.title}" (${t.err}).`); }
        renderCrate(); if (S.auto && !S.committed) S.next = null;
      });
    }
  }

  /* ================================================================ Auto-DJ */
  const ready = () => crate.filter(t => t.status === 'ready');
  const autoPool = () => ready().filter(t => !t.preview || $('incprev').checked);
  const setLen = () => +$('setlen').value * 60;
  const barAlign = (tr, k) => tr.db0 + 4 * Math.floor((k - tr.db0) / 4);
  function pickNext() {
    const A = D[S.live]; if (!A.track) return;
    const eff = A.track.bpm * rateNow(A), setPos = (now() - S.setStart) / setLen();
    const r = L.chooseNext(autoPool(), { cur: A.track, curBpm: eff, played: S.played, requests: S.requests, setPos, bias: S.bias, drop: S.drop, rand });
    if (!r) { S.next = null; return; }
    const fit = L.tempoFit(eff, r.track.bpm), key = L.keyScore(A.track.key, r.track.key), dE = (r.track.energy ?? .5) - (A.track.energy ?? .5);
    const tech = TESTSEQ ? TESTSEQ[S.history.length % TESTSEQ.length]
      : L.chooseTechnique({ fitOk: fit.ok, key, dE, last: S.lastTechs, hurry: !!S.hurry, drop: S.drop, rand, force: S.forceTech });
    S.next = { track: r.track, tech, why: r.why, fit, key, dE };
  }
  async function startFirst() {
    if (S.starting) return; S.starting = true;
    try {
      if (TEST && M.recReady) await M.recReady;
      const r = L.chooseNext(autoPool(), { cur: null, played: S.played, requests: S.requests, setPos: 0, bias: S.bias, rand }); if (!r) return;
      const d = D.A.playing ? D.B : D.A; if (!(await loadDeck(d, r.track))) return;
      if (S.requests[0] === r.track.id) S.requests.shift();
      d.ui.fader = 1; applyDeckParams(d); const t = now() + 0.15; startDeck(d, t, L.beatPos(r.track, r.track.mixInBeat), 1);
      S.live = d.id; S.setStart = t; S.played.add(r.track.id); S.history.push({ id: r.track.id, title: r.track.title, t });
      say(`Opening with "${r.track.title}" (${r.track.bpm.toFixed(1)} BPM, ${r.track.key}): a warm-up pick.`); media();
    } finally { S.starting = false; }
  }
  function tick() {
    if (!ac) return; const t = now();
    if (S.committed) { const p = S.committed; if (t > p.tEnd + 0.25) finish(); else banner(p, t); return; }
    if (!S.auto) { bannerManual(); return; }
    if (!S.live) { if (autoPool().length) startFirst(); else banner(null, t); return; }
    const A = D[S.live], B = D[other(S.live)];
    if (!A.playing) { if (!S.starting) { S.live = null; startFirst(); } return; }
    if (autoPool().length < 2) { S.plan = null; banner(null, t); return; }
    if (!S.next || S.next.track.status !== 'ready' || S.next.track === A.track || !autoPool().includes(S.next.track)) pickNext();
    const nx = S.next; if (!nx) return;
    if (B.track !== nx.track && B.loadingId !== nx.track.id && !B.playing) loadDeck(B, nx.track);
    const opts = { tech: nx.tech, now: t, lead: 1.5, hurry: S.hurry, dE: nx.dE };
    if (S.hold && !S.hurry) { opts.minK = barAlign(A.track, A.track.lastBeat - 16); if (L.TECH[opts.tech].overlap) opts.tech = 'echoOut'; }
    if (nx.minK) opts.minK = Math.max(opts.minK || 0, nx.minK);
    let p; try { p = L.planTransition({ track: A.track, segs: A.segs }, { track: nx.track }, opts); } catch (e) { say('Planner error: ' + e.message); return; }
    S.plan = p; banner(p, t);
    const isReady = B.track === nx.track && B.buf && !B.playing, lead = p.tStart - t;
    if (isReady && (S.hurry || lead < 10)) commit(p, A, B, nx);
    else if (!isReady && lead < 1.2) { nx.minK = barAlign(A.track, p.K + 16); say(`"${nx.track.title}" is still loading: mixing one phrase later.`); }
  }
  function P(d, name) { const n = d.n; return { fader: n.fader.gain, low: n.gLow.gain, mid: n.gMid.gain, high: n.gHigh.gain, lp: n.lp.frequency, hp: n.hp.frequency, send: n.send.gain, slip: n.slip.gain, rate: d.main && d.main.s.playbackRate }[name]; }
  function base(d, name) { const u = d.ui, f = filtFreqs(u.filter); return { fader: u.fader, low: u.kill.low ? 0 : eqGain(u.low), mid: u.kill.mid ? 0 : eqGain(u.mid), high: u.kill.high ? 0 : eqGain(u.high), lp: f.lp, hp: f.hp, send: 0, slip: 1, rate: rateNow(d) }[name]; }
  function applyEvents(p, A, B, t0) {
    const touched = new Set();
    const evs = p.events.slice().sort((a, b) => a.t - b.t);
    for (const e of evs) {
      let prm; if (e.who === 'M') prm = e.p === 'echoTime' ? M.delay.delayTime : M.fb.gain; else prm = P(e.who === 'A' ? A : B, e.p);
      if (!prm) continue; const key = e.who + e.p;
      if (!touched.has(key)) { touched.add(key); prm.cancelScheduledValues(t0); if (e.who === 'A') prm.setValueAtTime(base(A, e.p), t0); }
      if (e.ramp === 'lin') prm.linearRampToValueAtTime(e.v, e.t); else if (e.ramp === 'exp') prm.exponentialRampToValueAtTime(Math.max(1e-4, e.v), e.t); else prm.setValueAtTime(e.v, e.t);
    }
  }
  function commit(p, A, B, nx) {
    const t0 = now(); applyEvents(p, A, B, t0);
    startDeck(B, p.tK, p.posB0, p.segsB[0].rate);
    for (const gl of p.glide) B.main.s.playbackRate.setValueAtTime(gl.rate, gl.t);
    B.segs = p.segsB.map(s => Object.assign({}, s));
    S.fxNodes = [];
    for (const r of p.rolls) S.fxNodes.push(playRoll(A, r));
    for (const s of p.spins) S.fxNodes.push(playSpin(A, s));
    for (const n of p.noise) S.fxNodes.push(playNoise(n));
    if (A.main) { const m = A.main; m.g.gain.setValueAtTime(1, p.stopA); m.g.gain.linearRampToValueAtTime(0, p.stopA + 0.004); try { m.s.stop(p.stopA + 0.006); } catch (e) {} }
    S.committed = p; S.committedFrom = A.id;
    if (S.requests[0] === nx.track.id) S.requests.shift();
    LOG.push({ tech: p.tech, K: p.K, tK: p.tK, tStart: p.tStart, tEnd: p.tEnd, beat: p.beat, predictedWorstMs: p.predictedWorstMs, rateA: L.rateAt(A.segs, p.tK), rateB: p.rateB,
      A: { id: A.track.id, title: A.track.title, bpm: A.track.bpm }, B: { id: nx.track.id, title: nx.track.title, bpm: nx.track.bpm }, startBeatB: p.startBeatB, hurry: S.hurry, why: nx.why });
    say(`${p.label}: "${A.track.title}" → "${nx.track.title}" on the ${p.tech === 'bassSwap' || p.tech === 'filterSweep' ? 'phrase' : 'downbeat'} at ${fmt(L.posAt(A.segs, p.tK))}. ${nx.fit.ok ? 'Tempo ' + ((p.rateB - 1) * 100).toFixed(1) + '% (pitch moves too).' : 'Tempos too far apart: no beat-blend.'} ${nx.why}.`, 'MIXING');
    S.hurry = null; S.forceTech = null; S.drop = false;
  }
  function finish() {
    const p = S.committed, A = D[S.committedFrom], B = D[other(S.committedFrom)];
    if (A.main) { try { A.main.s.stop(); } catch (e) {} A.main = null; } A.playing = false; A.pos = L.beatPos(A.track, A.track.mixInBeat); A.segs = null;
    A.ui = Object.assign(A.ui, { fader: 1, low: 75, mid: 75, high: 75, filter: 0, kill: { low: false, mid: false, high: false } }); applyDeckParams(A);
    B.ui = Object.assign(B.ui, { fader: 1, low: 75, mid: 75, high: 75, filter: 0, kill: { low: false, mid: false, high: false } });
    S.live = B.id; S.played.add(B.track.id); S.lastTechs.push(p.tech); S.history.push({ id: B.track.id, title: B.track.title, t: p.tK, tech: p.tech });
    S.committed = null; S.next = null; S.plan = null; media(); renderCrate(); syncUI();
    say(`Now on "${B.track.title}". Mixed with ${p.label.toLowerCase()}.`);
  }
  // overrides
  function skip(tech) {
    ensureAudio(); if (!S.auto) { setAuto(true); return; } if (S.committed) { say('Already mixing. Next override after this transition.'); return; }
    if (!S.live) return; S.hurry = 'bar'; S.forceTech = tech || null; if (S.next) S.next.tech = tech || L.chooseTechnique({ fitOk: S.next.fit.ok, key: S.next.key, dE: S.next.dE, last: S.lastTechs, hurry: true, rand });
    say(tech ? `${L.TECH[tech].label} on the next bar.` : 'Skipping: mixing on the next bar.');
  }
  /* EMERGENCY TAKEOVER: stop all automation now, keep the song the crowd hears, hand the decks to the human */
  function takeover() {
    ensureAudio(); const t = now() + 0.02;
    if (S.committed) { const p = S.committed, A = D[S.committedFrom], B = D[other(S.committedFrom)];
      for (const n of S.fxNodes || []) { try { if (n && n.stop) n.stop(t); } catch (e) {} }
      const keep = t < p.tK + 2 * p.beat ? A : B, drop = keep === A ? B : A;
      if (drop.main) killMain(drop, t); drop.playing = false; drop.segs = null;
      if (keep.main && keep.segs) startDeck(keep, t, L.posAt(keep.segs, t), L.rateAt(keep.segs, t)); // fresh source: drops scheduled stops, brakes, glides
      for (const d of [A, B]) { d.ui = Object.assign(d.ui, { fader: 1, low: 75, mid: 75, high: 75, filter: 0, kill: { low: false, mid: false, high: false } }); applyDeckParams(d, t); }
      M.hp.frequency.cancelScheduledValues(t); M.hp.frequency.setValueAtTime(10, t); M.duck.gain.cancelScheduledValues(t); M.duck.gain.setValueAtTime(1, t);
      S.committed = null; S.live = keep.id; }
    S.hurry = null; S.next = null; S.drop = false; S.forceTech = null; S.plan = null; setAuto(false);
    say('TAKEOVER: automation stopped, the current song keeps playing. The decks are yours. Tap AI DJ to hand back.', 'MANUAL');
  }
  function setAuto(on) {
    ensureAudio(); S.auto = on; $('p-ai').setAttribute('aria-pressed', on);
    $('p-ai').innerHTML = on ? '<span class="ic">🎧</span><span class="stack">JHOOM chala raha hai<small>tap: decks aapke haath mein</small></span>' : '<span class="ic">▶</span><span class="stack">Party shuru<small>JHOOM gaane chun ke khud mix karega</small></span>';
    if (on) { const live = ['A', 'B'].filter(k => D[k].playing).sort((a, b) => D[b].ui.fader - D[a].ui.fader)[0];
      if (live) { S.live = live; if (D[other(live)].playing) pause(D[other(live)]); if (!S.setStart) S.setStart = now(); }
      $('xf').value = 0.5; applyXf(); wake(); if (autoPool().length < 2) say(autoPool().length ? 'Add at least one more song so I can mix.' : 'Add your songs first (＋ Add your songs).'); }
    else say('Manual mode: the decks are yours. Tap AI DJ to hand them back.');
  }
  // FX targets: in Auto the live deck, in manual the loudest playing deck
  function fxDeck() { if (S.auto && S.live) return D[S.live]; const p = ['A', 'B'].filter(k => D[k].playing && D[k].track); if (!p.length) return null;
    const lvl = k => D[k].ui.fader * D[k].n.xf.gain.value; return D[p.sort((a, b) => lvl(b) - lvl(a))[0]]; }
  const beatSec = d => d.track.spb / rateNow(d);
  const nextBeat = (d, every, lead) => L.nextGrid(d.segs, d.track, now() + (lead ?? 0.03), every || 1);
  function playRoll(d, r) {
    const s = ac.createBufferSource(), gg = ac.createGain(); s.buffer = d.buf; s.loop = true; s.loopStart = r.pos; s.loopEnd = r.pos + r.len; s.playbackRate.value = r.rate;
    gg.gain.value = 0; gg.gain.setValueAtTime(0, r.t); gg.gain.linearRampToValueAtTime(1, r.t + 0.003); s.connect(gg); gg.connect(d.n.input); s.start(r.t, r.pos);
    const roll = { s, g: gg, stop(t) { t = Math.max(t, now() + 0.004); gg.gain.cancelScheduledValues(t); gg.gain.setValueAtTime(1, t - 0.003); gg.gain.linearRampToValueAtTime(0, t); try { s.stop(t + 0.01); } catch (e) {} } };
    if (r.until) roll.stop(r.until); return roll;
  }
  function playSpin(d, sp) {
    const sr = d.buf.sampleRate, end = Math.floor(sp.pos * sr), len = Math.min(end, Math.floor(3 * sr)); if (len < 64) return;
    const b = ac.createBuffer(d.buf.numberOfChannels, len, sr);
    for (let c = 0; c < d.buf.numberOfChannels; c++) { const src = d.buf.getChannelData(c), dst = b.getChannelData(c); for (let i = 0; i < len; i++) dst[i] = src[end - 1 - i]; }
    const s = ac.createBufferSource(), gg = ac.createGain(); s.buffer = b; s.playbackRate.setValueAtTime(2.6, sp.t); s.playbackRate.exponentialRampToValueAtTime(0.05, sp.t + sp.dur);
    gg.gain.setValueAtTime(1, sp.t); gg.gain.linearRampToValueAtTime(0, sp.t + sp.dur); s.connect(gg); gg.connect(d.n.input); s.start(sp.t); s.stop(sp.t + sp.dur + 0.02); return s;
  }
  function playNoise(n) {
    const s = ac.createBufferSource(), f = bq('bandpass', 500, 1.4), gg = ac.createGain(); s.buffer = M.noise; s.loop = true;
    f.frequency.setValueAtTime(500, n.t); f.frequency.exponentialRampToValueAtTime(9000, n.until);
    gg.gain.setValueAtTime(0.0001, n.t); gg.gain.exponentialRampToValueAtTime(n.peak, n.until - 0.02); gg.gain.linearRampToValueAtTime(0, n.until);
    chain(s, f, gg, M.fx); s.start(n.t); s.stop(n.until + 0.05); return s;
  }
  function hit(el) { if (!el) return; el.classList.add('hit'); setTimeout(() => el.classList.remove('hit'), 250); }
  const FX = {
    echo(d) { if (S.auto) return skip('echoOut'); const { t } = nextBeat(d), b = beatSec(d), n = d.n;
      M.delay.delayTime.setValueAtTime(0.75 * b, t); M.fb.gain.setValueAtTime(0.55, t);
      n.send.gain.cancelScheduledValues(t); n.send.gain.setValueAtTime(0, t); n.send.gain.linearRampToValueAtTime(1, t + 0.01); n.send.gain.setValueAtTime(1, t + b - 0.008); n.send.gain.linearRampToValueAtTime(0, t + b);
      stopLater(d, t + b); },
    brake(d) { if (S.auto) return skip('brake'); const { t } = nextBeat(d), b = beatSec(d), r = d.main.s.playbackRate;
      r.cancelScheduledValues(t); r.setValueAtTime(rateNow(d), t); r.linearRampToValueAtTime(0.02, t + 1.6 * b); stopLater(d, t + 1.6 * b); },
    spin(d) { if (S.auto) return skip('backspin'); const { t } = nextBeat(d), b = beatSec(d); playSpin(d, { t, dur: b * 0.95, pos: L.posAt(d.segs, t) });
      d.n.slip.gain.setValueAtTime(1, t - 0.004); d.n.slip.gain.linearRampToValueAtTime(0, t); stopLater(d, t + b); },
    sweep(d) { const { t } = nextBeat(d, 4), b = beatSec(d), e = t + 8 * b; M.hp.frequency.cancelScheduledValues(now()); M.hp.frequency.setValueAtTime(10, t); M.hp.frequency.exponentialRampToValueAtTime(1800, e - 0.01); M.hp.frequency.setValueAtTime(10, e);
      playNoise({ t, until: e, peak: 0.12 }); },
    noise(d) { const { t } = nextBeat(d, 4), b = beatSec(d); playNoise({ t, until: t + 8 * b, peak: 0.22 }); },
    bassdrop(d) { const { t } = nextBeat(d, 4), b = beatSec(d), p = d.n.gLow.gain, v = base(d, 'low'); p.cancelScheduledValues(t); p.setValueAtTime(v, t); p.linearRampToValueAtTime(0, t + 0.02); p.setValueAtTime(0, t + 4 * b - 0.02); p.linearRampToValueAtTime(v, t + 4 * b); },
    horn() { const t = now() + 0.02;
      [0, 0.18, 0.36].forEach((o, i) => { const len = i === 2 ? 0.7 : 0.14; [415, 622, 830].forEach(f => { const s = ac.createOscillator(), gg = ac.createGain(); s.type = 'sawtooth'; s.frequency.setValueAtTime(f, t + o); s.frequency.linearRampToValueAtTime(f * 0.96, t + o + len);
        gg.gain.setValueAtTime(0, t + o); gg.gain.linearRampToValueAtTime(0.07, t + o + 0.01); gg.gain.setValueAtTime(0.07, t + o + len - 0.03); gg.gain.linearRampToValueAtTime(0, t + o + len); s.connect(gg); gg.connect(M.fx); s.start(t + o); s.stop(t + o + len); }); }); }
  };
  function stopLater(d, t) { const m = d.main; if (!m) return; m.g.gain.setValueAtTime(1, t - 0.006); m.g.gain.linearRampToValueAtTime(0, t); try { m.s.stop(t + 0.01); } catch (e) {}
    setTimeout(() => { if (d.main === m) { d.pos = L.posAt(d.segs, t); d.main = null; d.playing = false; d.segs = null; applyDeckParams(d); } }, Math.max(0, (t - now()) * 1000 + 60)); }
  // drops and MC: our own recordings, quantised to the next beat, music ducked under them
  const DROPS = {}; async function loadDrops() {
    const names = ['sfx_ship_horn_waves', 'tag_on_the_deck', 'peak_make_some_noise', 'goodnight', ...Object.keys(MC).flatMap(k => ['f_' + k, 'm_' + k])];
    for (const n of names) { try { const r = await fetch((/^[fm]_/.test(n) ? '../drops/mc/' : '../drops/') + n + '.mp3'); if (!r.ok) continue; const ab = await r.arrayBuffer();
      DROPS[n] = await new Promise((res, rej) => { const p = ac.decodeAudioData(ab, res, rej); if (p && p.then) p.then(res, rej); }); } catch (e) {} }
  }
  function playDrop(name, text) {
    const buf = DROPS[name]; if (!buf) { say('That drop is still loading.'); return; }
    const d = fxDeck(), t = d ? nextBeat(d, 1, 0.02).t : now() + 0.02, s = ac.createBufferSource(); s.buffer = buf; s.connect(M.drops); s.start(t);
    const k = M.duck.gain; k.cancelScheduledValues(t); k.setValueAtTime(1, t); k.linearRampToValueAtTime(0.5, t + 0.05); k.setValueAtTime(0.5, t + buf.duration - 0.2); k.linearRampToValueAtTime(1, t + buf.duration + 0.2);
    if (text) { const mc = $('mc'); mc.textContent = text; mc.hidden = false; clearTimeout(playDrop.h); playDrop.h = setTimeout(() => { mc.hidden = true; }, (t - now() + buf.duration) * 1000 + 1200); }
  }

  /* ================================================================ background / phone */
  let lock = null; async function wake() { if (!$('wake').checked || !navigator.wakeLock || document.visibilityState !== 'visible') return; try { lock = await navigator.wakeLock.request('screen'); } catch (e) {} }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.auto) wake(); });
  $('wake').addEventListener('change', () => { if ($('wake').checked) wake(); else if (lock) { lock.release(); lock = null; } });
  $('bgmode').addEventListener('change', () => { if (!ac) ensureAudio(); const on = $('bgmode').checked, el = $('bg-audio');
    try { M.out.disconnect(); } catch (e) {} M.out.connect(M.split); if (M.rec) M.out.connect(M.rec, 0, 0);
    if (on) { M.msd = M.msd || ac.createMediaStreamDestination(); M.out.connect(M.msd); el.srcObject = M.msd.stream; el.play().catch(() => {}); say('Background mode on (experimental, untested on real phones).'); }
    else { el.pause(); el.srcObject = null; M.out.connect(ac.destination); } });
  function media() { if (!('mediaSession' in navigator) || !S.live) return; const t = D[S.live].track; try { navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: 'JHOOM DJ (live mix)' }); } catch (e) {} }
  if ('mediaSession' in navigator) { try { navigator.mediaSession.setActionHandler('nexttrack', () => skip()); navigator.mediaSession.setActionHandler('pause', () => ac && ac.suspend()); navigator.mediaSession.setActionHandler('play', () => ac && ac.resume()); } catch (e) {} }

  /* ================================================================ UI */
  function deckHTML(id) { return `<div class="dh"><span class="dl">${id}</span><div class="dt"><b id="t-${id}">Empty deck</b><small id="m-${id}">load a song from your crate</small></div><div class="dbpm"><span id="bpm-${id}">—</span><small>BPM</small></div></div>
    <canvas class="zoom" id="zw-${id}" aria-label="Deck ${id} waveform near the playhead with beat grid"></canvas><canvas class="over" id="ow-${id}" aria-label="Deck ${id} whole-song waveform, tap to jump"></canvas>
    <div class="dtime"><span id="tm-${id}">0:00</span><span id="tl-${id}">-0:00</span></div>
    <div class="dbtn"><button class="play" id="play-${id}" aria-pressed="false">▶ PLAY</button><button id="cue-${id}">CUE</button><button class="sync" id="sync-${id}" aria-pressed="false">SYNC</button></div>
    <div class="tempo"><span>TEMPO</span><input type="range" id="tempo-${id}" min="-6" max="6" step="0.05" value="0" aria-label="Deck ${id} tempo ±6% (pitch changes too)"><b id="tv-${id}">+0.00%</b></div>
    <div class="hot" aria-label="Hot cues deck ${id}">${[1, 2, 3, 4].map(i => `<button id="hc${i}-${id}" aria-label="Hot cue ${i} deck ${id}">${i}</button>`).join('')}<button id="hclr-${id}" class="clr" aria-pressed="false" aria-label="Clear a hot cue (tap, then tap the cue)">CLR</button></div>
    <div class="hot jump">${[-16, -4, 4, 16].map(j => `<button id="bj${j}-${id}" aria-label="Beat jump ${j} beats deck ${id}">${j < 0 ? '«' + -j : j + '»'}</button>`).join('')}<button id="x2-${id}" aria-label="Double the BPM (grid was half-time)">×2</button><button id="h2-${id}" aria-label="Halve the BPM (grid was double-time)">÷2</button><button id="tap-${id}" aria-label="Tap tempo to confirm the BPM">TAP</button></div>
    <select class="loadsel" id="load-${id}" aria-label="Load a song on deck ${id}"><option value="">Load song on deck ${id}…</option></select>`; }
  function chHTML(id) { const k = (b, l) => `<div class="kn"><span>${l}</span><input type="range" min="0" max="100" value="75" id="${b}-${id}" aria-label="Deck ${id} ${l}"><button class="kill" id="k${b}-${id}" aria-pressed="false">KILL</button></div>`;
    return `<div class="kn"><span>TRIM</span><input type="range" min="-12" max="12" step=".5" value="0" id="trim-${id}" aria-label="Deck ${id} trim"><span id="trv-${id}">0dB</span></div>${k('high', 'HI')}${k('mid', 'MID')}${k('low', 'LOW')}
      <div class="kn"><span>FILT</span><input type="range" min="-1" max="1" step=".01" value="0" id="filt-${id}" aria-label="Deck ${id} filter: left low-pass, right high-pass"><span id="fv-${id}">—</span></div>
      <div class="fad"><input type="range" min="0" max="1" step=".01" value="1" id="fader-${id}" aria-label="Deck ${id} channel fader"></div>`; }
  for (const id of ['A', 'B']) { $('deck-' + id).innerHTML = deckHTML(id); $('ch-' + id).innerHTML = chHTML(id); }
  const dragging = new Set(); document.addEventListener('pointerdown', e => { if (e.target.type === 'range') dragging.add(e.target.id); }); document.addEventListener('pointerup', () => dragging.clear());
  for (const id of ['A', 'B']) { const d = D[id];
    $('play-' + id).onclick = () => { ensureAudio(); if (!d.track || !d.buf) return; if (S.auto) setAuto(false);
      if (d.playing) { pause(d); return; }
      const o = D[other(id)]; let t = now() + 0.05, pos = d.pos, rate = 1 + d.ui.tempo / 100;
      if (d.ui.sync && o.playing && o.track) { const nb = nextBeat(o, 1, 0.08); t = nb.t; rate = syncRate(d, o); const k = Math.round((pos - d.track.firstBeat) / d.track.spb); pos = L.beatPos(d.track, k); }
      startDeck(d, t, pos, rate); };
    $('cue-' + id).onclick = () => { if (!d.track) return; if (d.playing) pause(d); d.pos = L.beatPos(d.track, d.track.mixInBeat); };
    $('sync-' + id).onclick = () => { ensureAudio(); d.ui.sync = !d.ui.sync; if (d.ui.sync) doSync(d); syncUI(); };
    $('tempo-' + id).oninput = e => { ensureAudio(); d.ui.sync = false; setRate(d, 1 + e.target.value / 100); syncUI(); };
    $('load-' + id).onchange = e => { const t = crate.find(x => x.id === e.target.value); e.target.value = ''; if (!t) return; if (S.auto && S.live === id) { say('This deck is live in AI DJ mode. Switch to manual first.'); return; } loadDeck(d, t); };
    $('trim-' + id).oninput = e => { d.ui.trim = +e.target.value; if (ac) applyDeckParams(d); };
    for (const b of ['high', 'mid', 'low']) { $(b + '-' + id).oninput = e => { d.ui[b] = +e.target.value; if (ac) touch(d, b); }; $('k' + b + '-' + id).onclick = () => { ensureAudio(); d.ui.kill[b] = !d.ui.kill[b]; touch(d, b); syncUI(); }; }
    $('filt-' + id).oninput = e => { d.ui.filter = +e.target.value; if (ac) { touch(d, 'lp'); touch(d, 'hp'); } };
    $('fader-' + id).oninput = e => { d.ui.fader = +e.target.value; if (ac) touch(d, 'fader'); };
    for (let i = 0; i < 4; i++) $(`hc${i + 1}-${id}`).onclick = () => { ensureAudio(); const t = d.track; if (!t || !d.buf) return; const clr = $('hclr-' + id);
      if (clr.getAttribute('aria-pressed') === 'true') { t.hot[i] = null; clr.setAttribute('aria-pressed', 'false'); syncUI(); return; }
      if (t.hot[i] == null) { const k = Math.round((posNow(d) - t.firstBeat) / t.spb); t.hot[i] = L.beatPos(t, Math.max(0, k)); syncUI(); return; }
      jumpTo(d, t.hot[i]); };
    $('hclr-' + id).onclick = () => { const b = $('hclr-' + id); b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); };
    for (const j of [-16, -4, 4, 16]) $(`bj${j}-${id}`).onclick = () => { ensureAudio(); const t = d.track; if (!t || !d.buf) return;
      const p0 = d.playing ? L.posAt(d.segs, nextBeat(d, 1, 0.05).t) : d.pos, k = Math.round((p0 - t.firstBeat) / t.spb) + j; jumpTo(d, L.beatPos(t, Math.max(0, k))); };
    const fix = f => { const t = d.track; if (!t) return; if (S.committed) { say('Wait for the current mix to finish before changing a grid.'); return; }
      Object.assign(t, L.rescaleGrid(t, f)); if (S.next && S.next.track === t) S.next = null; say(`"${t.title}" corrected to ${t.bpm.toFixed(1)} BPM.`, 'GRID'); renderCrate(); syncUI(); };
    $('x2-' + id).onclick = () => fix(2); $('h2-' + id).onclick = () => fix(0.5);
    let taps = []; $('tap-' + id).onclick = () => { const t = d.track; if (!t) return; const n0 = performance.now() / 1000; if (taps.length && n0 - taps[taps.length - 1] > 2) taps = []; taps.push(n0); if (taps.length > 12) taps.shift();
      const r = L.tapTempo(taps, t.bpm); if (!r) { $('tap-' + id).textContent = 'TAP ' + taps.length; return; } $('tap-' + id).textContent = r.tapped.toFixed(0);
      if (taps.length < 6) return;
      if (r.factor && r.factor !== 1) { fix(r.factor); taps = []; }
      else if (r.factor === 1) { say(`Tapped ${r.tapped} BPM: matches ${t.bpm.toFixed(1)}, grid kept.`, 'GRID'); t.octaveSuspect = false; syncUI(); taps = []; }
      else if (taps.length >= 8) { say(`Tapped ${r.tapped} BPM does not match ${t.bpm.toFixed(1)} or its half/double: the analysis may be wrong for this song. Mix it by hand.`, 'GRID'); taps = []; } };
    const ow = $('ow-' + id); ow.addEventListener('pointerdown', e => { if (!d.track || !d.buf) return; const r = ow.getBoundingClientRect(); let pos = (e.clientX - r.left) / r.width * d.buf.duration;
      const k = Math.round((pos - d.track.firstBeat) / d.track.spb); pos = L.beatPos(d.track, Math.max(0, k)); // jumps snap to the beat grid
      if (d.playing) { if (S.auto && S.live === id && S.committed) return; const nb = nextBeat(d, 1, 0.05); startDeck(d, nb.t, pos, rateNow(d)); } else d.pos = pos; });
  }
  function jumpTo(d, pos) { if (S.committed && (S.committedFrom === d.id || other(S.committedFrom) === d.id)) { say('Mixing right now: jump after the transition.'); return; }
    if (d.playing) { const nb = nextBeat(d, 1, 0.05); startDeck(d, nb.t, pos, rateNow(d)); } else d.pos = pos; }
  function touch(d, name) { const p = P(d, name), t = now(); if (!p) return; p.cancelScheduledValues(t); p.setValueAtTime(base(d, name), t); }
  function syncRate(d, o) { const eff = o.track.bpm * rateNow(o), fit = L.tempoFit(eff, d.track.bpm); return fit.ok ? fit.rate : 1; }
  function doSync(d) { const o = D[other(d.id)]; if (!d.track || !o.track || !o.playing) { say('Sync needs the other deck playing.'); d.ui.sync = false; return; }
    const r = syncRate(d, o); if (Math.abs(r - 1) > 0.06 + 1e-9 || r === 1 && Math.abs(o.track.bpm * rateNow(o) / d.track.bpm - 1) > 0.06) { say('Tempos are more than 6% apart: sync would change the pitch too much.'); }
    if (!d.playing) { d.ui.tempo = (r - 1) * 100; return; }
    // re-lock the phase: restart on the other deck's next beat, at the nearest beat of this song
    const nb = nextBeat(o, 1, 0.08), k = Math.round((L.posAt(d.segs, nb.t) - d.track.firstBeat) / d.track.spb); startDeck(d, nb.t, L.beatPos(d.track, k), r); }
  $('xf').oninput = () => { ensureAudio(); applyXf(); if (S.auto) $('mx-note').textContent = 'AI uses channel faders'; };
  $('mvol').oninput = () => { if (ac) M.pre.gain.setTargetAtTime(+$('mvol').value, now(), 0.02); };
  document.querySelectorAll('[data-add]').forEach(b => b.onclick = () => $('files').click());
  $('files').onchange = () => { if ($('files').files.length) addFiles($('files').files); $('files').value = ''; };
  $('p-ai').onclick = () => setAuto(!S.auto);
  $('p-take').onclick = takeover;
  $('p-skip').onclick = () => skip();
  $('p-hold').onclick = () => { S.hold = !S.hold; $('p-hold').setAttribute('aria-pressed', S.hold); say(S.hold ? 'Holding this song: I will mix only near its end.' : 'Hold released: back to normal mixing.'); };
  const energy = d => { S.bias = L.clamp(S.bias + d, -0.45, 0.45); if (!S.committed) S.next = null; say(`Energy ${d > 0 ? 'up' : 'down'}: next pick aims ${S.bias >= 0 ? '+' : ''}${Math.round(S.bias * 100)}% vs the set curve.`); };
  $('p-eup').onclick = () => energy(0.15); $('p-edn').onclick = () => energy(-0.15);
  $('p-drop').onclick = () => { ensureAudio(); if (!S.auto) setAuto(true); if (S.committed) { say('Already mixing. Drop after this transition.'); return; } S.drop = true; S.hurry = 'bar'; S.next = null; say('Drop now: rolling into the biggest compatible song on the next bars.'); };
  document.querySelectorAll('[data-fx]').forEach(b => b.onclick = () => { ensureAudio(); hit(b); const k = b.dataset.fx;
    if (k === 'horn') return FX.horn(); if (k === 'mc') { const keys = Object.keys(MC), c = keys[Math.floor(Math.random() * keys.length)]; return playDrop($('mcv').value + '_' + c, MC[c]); }
    const d = fxDeck(); if (!d) { say('Play a song first.'); return; } FX[k](d); });
  document.querySelectorAll('[data-drop]').forEach(b => b.onclick = () => { ensureAudio(); hit(b); playDrop(b.dataset.drop); });
  document.querySelectorAll('[data-roll]').forEach(b => { let roll = null, t0 = 0, len = 0, d = null;
    const down = e => { e.preventDefault(); ensureAudio(); d = fxDeck(); if (!d || !d.main) return; b.classList.add('hit');
      const nb = nextBeat(d, 1), beats = +b.dataset.roll; t0 = nb.t; len = beats * beatSec(d);
      roll = playRoll(d, { t: t0, pos: L.posAt(d.segs, t0), len: beats * d.track.spb, rate: rateNow(d) });
      d.n.slip.gain.cancelScheduledValues(t0); d.n.slip.gain.setValueAtTime(1, t0 - 0.003); d.n.slip.gain.linearRampToValueAtTime(0, t0); };
    const up = () => { b.classList.remove('hit'); if (!roll || !d) return; let t2 = nextBeat(d, 1, 0.01).t; if (t2 < t0 + len) t2 = t0 + len; // a tap plays one full loop
      roll.stop(t2); d.n.slip.gain.setValueAtTime(0, t2 - 0.003); d.n.slip.gain.linearRampToValueAtTime(1, t2); roll = null; };
    b.addEventListener('pointerdown', down); b.addEventListener('pointerup', up); b.addEventListener('pointerleave', up); b.addEventListener('pointercancel', up); });

  /* crate as cards: mini waveform (from the analysis overview), BPM / key badges, PREVIEW label, "84 ya 168?" check chip */
  const el = (tag, cls, txt) => { const x = document.createElement(tag); if (cls) x.className = cls; if (txt != null) x.textContent = txt; return x; };
  function miniWave(cv, t) {
    const w = cv.clientWidth, h = cv.clientHeight; if (!w || !h || !t.overview) return; const dpr = Math.min(devicePixelRatio || 1, 2);
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); const x = cv.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = t.overview.length, step = 3, bars = Math.floor(w / step), gr = x.createLinearGradient(0, 0, w, 0);
    gr.addColorStop(0, '#7B2FF7'); gr.addColorStop(0.55, '#FF2E88'); gr.addColorStop(1, '#FF8A00'); x.fillStyle = gr;
    for (let i = 0; i < bars; i++) { let m = 0; for (let j = Math.floor(i / bars * n), e = Math.floor((i + 1) / bars * n); j < e; j++) m = Math.max(m, t.overview[j]);
      const hh = Math.max(1.5, m * h * 0.9); x.fillRect(i * step, (h - hh) / 2, 2, hh); }
    for (const [k, c] of [[t.mixInBeat, '#3DFFA2'], [t.mixOutBeat, '#FFFFFF']]) { x.fillStyle = c; x.fillRect(Math.min(w - 2, L.beatPos(t, k) / t.dur * w), 0, 2, h); }
  }
  function renderCrate() {
    const ul = $('crate'); ul.textContent = ''; $('crate-empty').hidden = crate.length > 0; document.body.classList.toggle('is-empty', crate.length === 0);
    $('crate-n').textContent = `${ready().length}/${crate.length} songs ready`;
    const live = S.live && D[S.live].track, nx = S.next && S.next.track, waves = [];
    for (const t of crate) { const li = el('li', 'card ' + (t === live ? 'now' : t === nx ? 'next' : S.played.has(t.id) ? 'played' : ''));
      const a = el('div', 't'), b = el('b'); if (t === live || t === nx) b.append(el('span', 'who', t === live ? 'ABHI' : 'AGLA')); b.append(t.title); a.append(b);
      if (t.status !== 'ready') a.append(el('small', '', t.status === 'error' ? 'yeh file nahi khul rahi' : t.status === 'analysing' ? 'sun raha hoon… tempo, beat grid, key, energy' : 'line mein hai…'));
      li.append(a);
      if (t.status === 'ready') { const act = el('div', 'act');
        const mk = (txt, cls, fn, lab) => { const x = el('button', cls, txt); x.type = 'button'; x.setAttribute('aria-label', lab); x.onclick = fn; act.append(x); };
        mk('▶ Next', 'rq', () => { S.requests = [t.id, ...S.requests.filter(i => i !== t.id)]; if (!S.committed) S.next = null; say(`Request: "${t.title}" plays next.`); renderCrate(); }, `Play ${t.title} next`);
        mk('A', '', () => { if (S.auto && S.live === 'A') return say('Deck A is live in AI DJ mode.'); loadDeck(D.A, t); }, `Load ${t.title} on deck A`);
        mk('B', '', () => { if (S.auto && S.live === 'B') return say('Deck B is live in AI DJ mode.'); loadDeck(D.B, t); }, `Load ${t.title} on deck B`);
        li.append(act);
        const cv = el('canvas', 'mini'); cv.setAttribute('aria-hidden', 'true'); li.append(cv); waves.push([cv, t]);
        const bd = el('div', 'badges'); bd.append(el('span', 'bdg bpm', `${t.bpm.toFixed(1)} BPM`), el('span', 'bdg key', t.key), el('span', 'bdg dur', fmt(t.dur)));
        if (t.preview) bd.append(el('span', 'bdg prev', 'PREVIEW'));
        if (t.octaveSuspect && t.altBpm) { const lo = Math.round(Math.min(t.bpm, t.altBpm)), hi = Math.round(Math.max(t.bpm, t.altBpm)), c = el('button', 'chip', `${lo} ya ${hi}?`); c.type = 'button';
          c.setAttribute('aria-label', `BPM check for ${t.title}: ${lo} or ${hi}?`);
          c.onclick = () => say(`"${t.title}": BPM ${t.bpm.toFixed(1)} mila, par ${t.altBpm} bhi ho sakta hai. Pro kholo, gaana deck pe load karo, phir ×2 / ÷2 ya TAP se pakka karo.`, 'BPM CHECK');
          bd.append(c); }
        const en = el('span', 'en', 'energy'); en.title = 'energy (relative to your crate)'; const bar = el('span'), i = el('i'); i.style.width = Math.round((t.energy ?? .5) * 100) + '%'; bar.append(i); en.append(bar); bd.append(en);
        if (S.requests.includes(t.id)) bd.append(el('span', 'bdg req', 'requested'));
        li.append(bd); }
      else if (t.status !== 'error') li.append(el('div', 'scan'));
      ul.append(li); }
    for (const [cv, t] of waves) miniWave(cv, t);
    for (const id of ['A', 'B']) { const s = $('load-' + id), v = s.value; s.length = 1; for (const t of ready()) { const o = document.createElement('option'); o.value = t.id; o.textContent = `${t.title} · ${t.bpm.toFixed(0)} · ${t.key}`; s.append(o); } s.value = v; }
  }
  function renderDeckHead(d) { const t = d.track; $('t-' + d.id).textContent = t ? t.title : 'Empty deck'; $('m-' + d.id).textContent = t ? `${t.preview ? 'PREVIEW · ' : ''}${t.octaveSuspect ? 'BPM check: ' + t.bpm.toFixed(0) + ' or ' + t.altBpm + '? · ' : ''}key ${t.key} (${t.keyName}) · grid ${t.conf >= 0.6 ? 'solid' : 'check it'} · energy ${Math.round((t.energy ?? .5) * 100)}` : 'load a song from your crate'; }
  function syncUI() { for (const id of ['A', 'B']) { const d = D[id], u = d.ui; renderDeckHead(d);
    $('sync-' + id).setAttribute('aria-pressed', u.sync); for (const b of ['high', 'mid', 'low']) $('k' + b + '-' + id).setAttribute('aria-pressed', u.kill[b]);
    for (let i = 0; i < 4; i++) $(`hc${i + 1}-${id}`).classList.toggle('set', !!(d.track && d.track.hot && d.track.hot[i] != null)); } }
  function banner(p, t) {
    const A = S.live && D[S.live];
    $('now-t').textContent = A && A.track ? A.track.title : '—';
    $('now-s').textContent = A && A.track ? `${(A.track.bpm * rateNow(A)).toFixed(1)} BPM · ${A.track.key} · ${S.auto ? 'AI DJ live' : 'manual'}` : (crate.length ? 'Tap Start AI DJ' : 'Add your own songs, then tap Start AI DJ');
    if (S.committed) { const B = D[other(S.committedFrom)]; $('next-t').textContent = B.track.title; $('next-s').textContent = `${(B.track.bpm).toFixed(1)} BPM · ${B.track.key} · tempo ${((p.rateB - 1) * 100).toFixed(1)}%`;
      $('mix-l').textContent = t < p.tStart ? 'MIX IN' : 'MIXING'; $('mix-in').textContent = t < p.tStart ? fmt(p.tStart - t) : fmt(Math.max(0, p.tEnd - t)); $('mix-tech').textContent = p.label; return; }
    if (S.next && p) { $('next-t').textContent = S.next.track.title; $('next-s').textContent = `${S.next.track.bpm.toFixed(1)} BPM · ${S.next.track.key} · ${S.next.fit.ok ? 'tempo ' + ((S.next.fit.rate - 1) * 100).toFixed(1) + '%' : 'tempo far'}`;
      $('mix-l').textContent = S.hold ? 'HOLDING · MIX IN' : 'MIX IN'; $('mix-in').textContent = fmt(p.tStart - t); $('mix-tech').textContent = 'Technique: ' + p.label; }
    else { $('next-t').textContent = '—'; $('next-s').textContent = S.auto ? (autoPool().length < 2 ? (ready().length > autoPool().length ? 'Previews (<90 s) are skipped: add full songs or allow previews' : 'Add at least 2 songs') : 'choosing…') : ''; $('mix-in').textContent = '--:--'; $('mix-tech').textContent = ''; }
    const sp = S.setStart ? (t - S.setStart) / setLen() : 0, tg = L.targetEnergy(sp, S.bias);
    $('e-tgt').style.left = (tg * 100) + '%'; $('e-cur').style.width = ((A && A.track ? A.track.energy ?? .5 : 0) * 100) + '%';
    $('e-txt').textContent = sp < 0.2 ? 'warm-up' : sp < 0.75 ? 'peak time' : 'cool-down';
  }
  function bannerManual() { const d = fxDeck(); $('now-t').textContent = d ? d.track.title : '—'; $('now-s').textContent = d ? `${(d.track.bpm * rateNow(d)).toFixed(1)} BPM · ${d.track.key} · manual` : (crate.length ? 'Tap Start AI DJ, or load a deck' : 'Add your own songs, then tap Start AI DJ');
    $('next-t').textContent = '—'; $('next-s').textContent = 'AI DJ is off'; $('mix-in').textContent = '--:--'; $('mix-tech').textContent = ''; }

  function drawDeck(d) {
    const z = $('zw-' + d.id), o = $('ow-' + d.id), dpr = Math.min(devicePixelRatio || 1, 2);
    for (const c of [z, o]) { const w = c.clientWidth, h = c.clientHeight; if (w && c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); } }
    const t = d.track, col = d.id === 'A' ? '#A98BFF' : '#FF2E88';
    const zx = z.getContext('2d'), ox = o.getContext('2d'); zx.setTransform(dpr, 0, 0, dpr, 0, 0); ox.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = z.clientWidth, H = z.clientHeight, OW = o.clientWidth, OH = o.clientHeight; zx.clearRect(0, 0, W, H); ox.clearRect(0, 0, OW, OH);
    if (!t || !t.zoom) return; const pos = ac ? posNow(d) : d.pos, rate = ac ? rateNow(d) : 1, span = 8; // seconds of song across the zoom view
    const x0 = pos - span / 2, pps = W / span, zr = t.zoomRate;
    for (let x = 0; x < W; x += 2) { const s = x0 + x / pps, i = Math.floor(s * zr); if (i < 0 || i >= t.zoom.length) continue; const v = t.zoom[i], h = Math.max(1, v * H * 0.92);
      zx.fillStyle = s < pos ? col : 'rgba(246,241,255,.55)'; zx.fillRect(x, (H - h) / 2, 2, h); }
    const k0 = Math.ceil((x0 - t.firstBeat) / t.spb), k1 = Math.floor((x0 + span - t.firstBeat) / t.spb);
    for (let k = Math.max(0, k0); k <= k1; k++) { const x = (L.beatPos(t, k) - x0) * pps, rel = k - t.db0, ph = rel % 32 === 0, bar = rel % 4 === 0;
      zx.fillStyle = ph ? '#FF8A00' : bar ? 'rgba(255,255,255,.75)' : 'rgba(255,255,255,.22)'; zx.fillRect(x - (ph ? 1 : 0.5), 0, ph ? 2 : 1, bar ? H : H * 0.25); }
    const mark = (k, c, lab) => { const x = (L.beatPos(t, k) - x0) * pps; if (x < -40 || x > W) return; zx.fillStyle = c; zx.fillRect(x, 0, 3, H); zx.font = '700 10px ui-monospace,monospace'; zx.fillText(lab, x + 5, 11); };
    mark(t.mixInBeat, '#3DFFA2', 'IN'); mark(t.mixOutBeat, '#FF2E88', 'OUT'); if (t.dropBeat !== t.mixInBeat) mark(t.dropBeat, '#FFD60A', 'DROP');
    zx.fillStyle = '#fff'; zx.fillRect(W / 2 - 1, 0, 2, H);
    const n = t.overview.length, dur = t.dur;
    for (let c = 0; c < n; c++) { const x = c / n * OW, v = t.overview[c], h = Math.max(1, v * OH * 0.9), low = t.overviewLow[c];
      ox.fillStyle = c / n * dur < pos ? col : `rgba(${Math.round(160 + 90 * (1 - low))},${Math.round(150 + 60 * low)},255,.5)`; ox.fillRect(x, (OH - h) / 2, Math.max(1, OW / n), h); }
    for (const [k, c] of [[t.mixInBeat, '#3DFFA2'], [t.mixOutBeat, '#FF2E88'], [t.dropBeat, '#FFD60A']]) { ox.fillStyle = c; ox.fillRect(L.beatPos(t, k) / dur * OW, 0, 2, OH); }
    (t.hot || []).forEach(h => { if (h == null) return; ox.fillStyle = '#B98CFF'; ox.fillRect(h / dur * OW, 0, 3, OH * 0.5); });
    ox.fillStyle = '#fff'; ox.fillRect(pos / dur * OW - 1, 0, 2, OH);
    $('tm-' + d.id).textContent = fmt(pos); $('tl-' + d.id).textContent = '-' + fmt((dur - pos) / rate);
    $('bpm-' + d.id).textContent = (t.bpm * rate).toFixed(1);
  }
  const vbuf = new Float32Array(512);
  function frame() {
    for (const id of ['A', 'B']) { const d = D[id]; drawDeck(d); $('play-' + id).setAttribute('aria-pressed', d.playing); $('play-' + id).textContent = d.playing ? (ac && d.segs && d.segs[0].t0 > now() + 0.05 ? '⏱ CUED ' + fmt(d.segs[0].t0 - now()) : '❚❚ PAUSE') : '▶ PLAY';
      $('deck-' + id).classList.toggle('live', !!(S.live === id && d.playing));
      const rate = ac ? rateNow(d) : 1; if (!dragging.has('tempo-' + id)) $('tempo-' + id).value = ((rate - 1) * 100).toFixed(2); $('tv-' + id).textContent = ((rate - 1) * 100 >= 0 ? '+' : '') + ((rate - 1) * 100).toFixed(2) + '%';
      if (ac) { const n = d.n; // knobs follow the automation during AI transitions
        if (!dragging.has('fader-' + id)) $('fader-' + id).value = n.fader.gain.value;
        for (const [b, gn] of [['low', n.gLow], ['mid', n.gMid], ['high', n.gHigh]]) if (!dragging.has(b + '-' + id) && !d.ui.kill[b]) $(b + '-' + id).value = Math.min(100, eqInv(gn.gain.value));
        const lp = n.lp.frequency.value, hp = n.hp.frequency.value; $('fv-' + id).textContent = lp < 19000 ? 'LP' : hp > 12 ? 'HP' : '—';
        $('trv-' + id).textContent = (d.track ? (d.track.trimDb + d.ui.trim).toFixed(0) : '0') + 'dB'; } }
    if (ac) { for (const [an, id] of [[M.anL, 'vu-l'], [M.anR, 'vu-r']]) { an.getFloatTimeDomainData(vbuf); let m = 0; for (const v of vbuf) m = Math.max(m, Math.abs(v)); $(id).style.height = Math.max(2, Math.min(100, (1 + Math.log10(m + 1e-6) / 3) * 100)) + '%'; }
      const gr = M.lim.reduction; $('gr').textContent = gr < -0.5 ? `LIMIT ${gr.toFixed(1)}dB` : ''; }
    requestAnimationFrame(frame);
  }
  /* ================================================================ JHOOM: the orb, the thought feed, text commands, Pro drawer.
     View layer only: everything here READS engine state (S, D, plan, analysers) or presses the existing party buttons.
     Nothing here schedules audio, and nothing runs on the audio thread. */
  const RM = matchMedia('(prefers-reduced-motion: reduce)'), SMALL = matchMedia('(max-width: 760px), (pointer: coarse)');
  const orbC = $('orb'), og = orbC.getContext('2d'), fbuf = new Uint8Array(256), tbuf = new Float32Array(512);
  const MOOD = [[123, 47, 247], [255, 46, 136], [255, 138, 0]];  // calm violet → hot pink → orange at peak
  const moodRGB = e => { e = L.clamp(e, 0, 1) * 2; const i = Math.min(1, Math.floor(e)), f = e - i; return MOOD[i].map((c, k) => Math.round(c + (MOOD[i + 1][k] - c) * f)); };
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  const O = { last: 0, lvl: 0, glow: 0, mood: 0.1, ring: new Float32Array(48) };
  function stageDeck() { if (!ac) return null; const d = S.auto && S.live ? D[S.live] : fxDeck(); return d && d.playing && d.track && d.segs && d.segs[0].t0 <= now() ? d : null; }
  function drawOrb(ts) {
    const w = orbC.clientWidth, h = orbC.clientHeight; if (!w || !h) return; const dpr = Math.min(devicePixelRatio || 1, 1.5);
    if (orbC.width !== Math.round(w * dpr)) { orbC.width = Math.round(w * dpr); orbC.height = Math.round(h * dpr); }
    og.setTransform(dpr, 0, 0, dpr, 0, 0); og.clearRect(0, 0, w, h);
    const still = RM.matches, T = still ? 0 : ts, d = stageDeck(), cx = w / 2, cy = h / 2, R = w * 0.27;
    // loudness and spectrum of the master output (the existing analysers, read only)
    let rms = 0; if (ac && M.anL) { M.anL.getFloatTimeDomainData(tbuf); for (const v of tbuf) rms += v * v; rms = Math.sqrt(rms / tbuf.length); M.anL.getByteFrequencyData(fbuf); }
    O.lvl += ((still ? 0 : Math.min(1, rms * 3.2)) - O.lvl) * 0.25;
    for (let i = 0; i < O.ring.length; i++) { const bin = Math.floor(1 + Math.pow(i / O.ring.length, 1.6) * 150), v = ac ? fbuf[bin] / 255 : 0; O.ring[i] += ((still ? v * 0.6 : v) - O.ring[i]) * 0.35; }
    // beat-synced glow from the live deck's own beat grid (stronger on the downbeat)
    let pulse = 0; if (d && !still) { const k = (posNow(d) - d.track.firstBeat) / d.track.spb, ph = k - Math.floor(k), down = ((Math.floor(k) - d.track.db0) % 4 + 4) % 4 === 0; pulse = Math.exp(-ph * 6) * (down ? 1 : 0.6); }
    O.glow += (pulse - O.glow) * 0.5;
    const E = d ? (S.committed && D[other(S.committedFrom)].track ? (D[S.committedFrom].track.energy ?? .5) * 0.5 + (D[other(S.committedFrom)].track.energy ?? .5) * 0.5 : d.track.energy ?? .5) : (crate.length ? 0.12 : 0);
    O.mood += (E - O.mood) * 0.03; const c = moodRGB(O.mood), c2 = moodRGB(Math.min(1, O.mood + 0.35));
    const breath = d ? 1 + O.glow * 0.045 + O.lvl * 0.05 : 1 + (still ? 0 : 0.035 * Math.sin(T * 1.6));
    // halo
    const halo = og.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 1.85); halo.addColorStop(0, rgba(c, 0.38 + 0.5 * O.glow)); halo.addColorStop(1, rgba(c, 0));
    og.fillStyle = halo; og.fillRect(0, 0, w, h);
    // frequency ring (mirrored so it reads as one body)
    const N = O.ring.length; og.lineCap = 'round'; og.lineWidth = Math.max(2, R * 0.045);
    for (let i = 0; i < N * 2; i++) { const v = O.ring[i < N ? i : 2 * N - 1 - i], a = -Math.PI / 2 + (i + 0.5) / (N * 2) * Math.PI * 2, r0 = R * 1.18 * breath, len = R * (0.04 + 0.5 * v);
      og.strokeStyle = rgba(i % 2 ? c2 : c, 0.35 + 0.6 * v); og.beginPath(); og.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); og.lineTo(cx + Math.cos(a) * (r0 + len), cy + Math.sin(a) * (r0 + len)); og.stroke(); }
    // the body: a soft blob that wobbles with the music
    let bass = 0; for (let i = 0; i < 8; i++) bass += O.ring[i] / 8;
    og.beginPath();
    for (let i = 0; i <= 96; i++) { const a = i / 96 * Math.PI * 2, wob = 0.03 * Math.sin(3 * a + T * 1.3) + 0.022 * Math.sin(5 * a - T * 0.9) + O.lvl * 0.07 * Math.sin(4 * a + T * 2.4) + bass * 0.045 * Math.sin(6 * a - T * 3);
      const r = R * breath * (1 + wob), x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r; i ? og.lineTo(x, y) : og.moveTo(x, y); }
    const body = og.createRadialGradient(cx - R * 0.3, cy - R * 0.35, R * 0.1, cx, cy, R * 1.1);
    body.addColorStop(0, rgba([255, 240, 250], 0.95)); body.addColorStop(0.28, rgba(c2, 1)); body.addColorStop(0.72, rgba(c, 1)); body.addColorStop(1, '#2A0C5C');
    og.fillStyle = body; og.fill();  // no shadowBlur: it is costly on CPU-rendered canvases; the halo gives the glow
    // face: two eyes that blink; happy arcs at peak energy
    const blink = still ? 1 : (T % 4.3 < 0.14 ? 0.15 : 1), ey = cy - R * 0.06, ex = R * 0.27, happy = d && O.mood > 0.72;
    og.fillStyle = og.strokeStyle = 'rgba(20,6,40,.82)'; og.lineWidth = R * 0.07;
    for (const s of [-1, 1]) { const x = cx + s * ex + (ac && !d && crate.some(t => t.status === 'analysing') ? R * 0.06 : 0);
      if (happy) { og.beginPath(); og.arc(x, ey + R * 0.05, R * 0.09, Math.PI * 1.1, Math.PI * 1.9); og.stroke(); }
      else { const eh = R * 0.2 * blink, ew = R * 0.1; og.beginPath(); og.roundRect ? og.roundRect(x - ew / 2, ey - eh / 2, ew, eh, ew / 2) : og.rect(x - ew / 2, ey - eh / 2, ew, eh); og.fill(); } }
    if (d) { og.beginPath(); og.arc(cx, cy + R * 0.18, R * (0.12 + 0.05 * O.lvl), Math.PI * 0.15, Math.PI * 0.85); og.stroke(); }
  }
  function orbLoop(ts) { requestAnimationFrame(orbLoop); const cap = RM.matches ? 1000 : SMALL.matches ? 1000 / 30 : 1000 / 60;  // 30 fps cap on phones, ~1 fps when motion is reduced
    if (ts - O.last < cap - 1) return; O.last = ts; drawOrb(ts / 1000); }
  requestAnimationFrame(orbLoop);

  // "JHOOM soch raha hai…": short lines built by fixed rules from what the planner actually decided. No LLM, no invented data.
  const feedSeen = {}; const FEED_MAX = 7;
  function addThought(text, cls) { const ol = $('thoughts'), li = el('li', cls || '', text); ol.prepend(li); while (ol.children.length > FEED_MAX) ol.lastChild.remove(); }
  function think(slot, key, text, cls) { if (feedSeen[slot] === key) return; const was = feedSeen[slot]; feedSeen[slot] = key; const s = typeof text === 'function' ? text(was) : text; if (s) addThought(s, cls); }
  const pct = r => (r >= 1 ? '+' : '') + ((r - 1) * 100).toFixed(1) + '%';
  function keyLine(a, b) { if (a === b) return `same key ${b}`; const k = L.keyScore(a, b); return `key ${a} → ${b}${k >= 0.85 ? ' (match)' : k < 0.5 ? ' (alag key)' : ''}`; }
  function stateText() {
    const an = crate.filter(t => t.status === 'analysing' || t.status === 'queued').length;
    if (!crate.length) return 'Gaanon ka intezaar…';
    if (S.committed) return SIMPLE() ? 'Agla gaana mila raha hoon…' : `Mix kar raha hoon · ${S.committed.label}`;
    const d = stageDeck();
    if (S.auto && d) return S.hold ? 'Baja raha hoon · hold pe' : `Baja raha hoon · ${$('e-txt').textContent}`;
    if (d) return 'Aap chala rahe ho · main dekh raha hoon';
    if (an) return `Sun raha hoon… ${ready().length}/${crate.length} gaane samjhe`;
    if (S.auto) return autoPool().length < 2 ? 'Kam se kam 2 poore gaane chahiye' : 'Shuru kar raha hoon…';
    return ready().length ? 'Ready hoon · shuru karein?' : 'Yeh files nahi khul rahi';
  }
  function thoughts() {
    const t = ac ? now() : 0, A = S.live && D[S.live], tr = A && A.track;
    $('orb-state').textContent = stateText(); simpleUI();
    $('pro-live').textContent = `JHOOM: ${stateText()}${tr && A.playing ? ' · Abhi: ' + tr.title : ''}`;
    const an = crate.find(x => x.status === 'analysing'); think('an', an ? an.id : '', an && `"${an.title}" sun raha hoon — tempo, beat, key aur energy nikal raha hoon`);
    const rd = ready().length, pending = crate.some(x => x.status === 'analysing' || x.status === 'queued');
    if (!pending) think('ready', rd, w => rd && !S.auto && w !== undefined ? (rd < 2 ? '1 gaana samajh liya. Mix ke liye ek aur chahiye' : `${rd} gaane samajh liye. Party shuru karein?`) : null);
    const skipped = rd - autoPool().length; think('prev', skipped, skipped > 0 ? `${skipped} preview${skipped > 1 ? 's' : ''} (90 s se chhote) skip kar raha hoon` : null);
    const manual = !S.auto && ['A', 'B'].some(k => D[k].playing); think('mode', S.auto ? 'auto' : manual ? 'manual' : 'idle',
      w => S.auto ? `Party meri zimmedari. Set ${$('setlen').value} min ka: warm-up → peak → cool-down` : manual ? 'Decks aapke haath mein. "start" likho, main wapas sambhaal lunga' : (w === 'auto' ? 'AI band. Gaana wahi chalega jab tak aap kuch na karo' : null));
    if (S.auto && autoPool().length < 2 && rd) think('few', autoPool().length, 'Mix ke liye kam se kam 2 poore gaane chahiye');
    if (!S.auto) return;
    if (tr && A.playing && !S.committed) {
      const sp = S.setStart ? (t - S.setStart) / setLen() : 0, ph = sp < 0.2 ? 'warm' : sp < 0.75 ? 'peak' : 'cool', tg = Math.round(L.targetEnergy(sp, S.bias) * 10), cur = Math.round((tr.energy ?? .5) * 10);
      think('energy', `${cur}|${tg}|${ph}|${S.bias}`, `Energy ${cur}/10, plan ${tg}/10 — ${tg > cur ? (ph === 'peak' ? 'crowd ko peak pe le ja raha hoon' : 'dheere dheere upar le ja raha hoon') : tg < cur ? (ph === 'cool' ? 'ab aaram se neeche la raha hoon' : 'thoda saans lene de raha hoon') : 'isi vibe pe rakh raha hoon'}${S.bias ? ` (aapne ${S.bias > 0 ? '+' : ''}${Math.round(S.bias * 100)}% bola)` : ''}`);
      if (tr.octaveSuspect && tr.altBpm) think('oct', tr.id, `"${tr.title}": BPM ${Math.round(tr.bpm)} ya ${Math.round(tr.altBpm)}? Pro mein ×2 / ÷2 se check kar lena`);
    }
    think('hold', S.hold, w => S.hold ? `Hold: "${tr ? tr.title : 'yeh gaana'}" ke end ke paas hi mix karunga` : w === true ? 'Hold chhoda — normal mixing wapas' : null);
    think('drop', S.drop, S.drop ? 'Drop mode: sabse bada compatible gaana, agle bar pe' : null);
    think('hurry', S.hurry && !S.drop ? 'h' + S.history.length : '', S.hurry && !S.drop ? 'Skip: agle bar pe mix kar raha hoon' : null);
    const nx = S.next, p = S.plan;
    if (nx && p && !S.committed && tr) think('next', nx.track.id + p.tech + S.hold, `${nx.why === 'requested' ? 'Aapki request — agla' : 'Agla'}: "${nx.track.title}" · ${keyLine(tr.key, nx.track.key)} · ${nx.fit.ok ? 'tempo ' + pct(nx.fit.rate) : 'tempo bahut alag, beat-blend nahi'} · ${p.label.toLowerCase()} ~${fmt(p.tStart - t)} mein`);
    if (S.committed) { const c = S.committed, a = D[S.committedFrom].track, b = D[other(S.committedFrom)].track;
      think('mix', c.tK, `Mix shuru: ${c.label.toLowerCase()} — "${a.title}" → "${b.title}"${c.rateB !== 1 ? `, tempo ${pct(c.rateB)}` : ''}`, 'mix'); }
    think('hist', S.history.length, () => { const h = S.history[S.history.length - 1]; if (!h) return null;
      return S.history.length === 1 ? `Shuruaat "${h.title}" se — warm-up pick` : `Ab "${h.title}" pe hoon. ${S.history.length - 1} mix ho gaye`; });
  }
  addThought('Gaane daalo — main sun ke samjhunga: tempo, beat, key, energy. Sab isi device pe.');
  setInterval(thoughts, 500);

  // "Bol ke bolo": typed commands → the SAME party buttons, by plain keyword rules (no voice, no AI parsing)
  const CMDS = [
    [/take ?over|sambh?aal|manual|haath mein|mujhe do/, 'p-take', 'TAKE OVER'],
    [/(energy|josh|vibe|mood).*(kam|down|ghata|neeche|low)|chill|dheere|slow|halka/, 'p-edn', 'Energy −'],
    [/(energy|josh|vibe|mood).*(badha|up|zyada|upar|high|tez)|hype|tez|full on|badhao/, 'p-eup', 'Energy +'],
    [/drop|banger|bass gira/, 'p-drop', 'Drop now'],
    [/chhod|chalne do|release|unhold|aage badho/, 'unhold', 'Hold chhodo'],
    [/ruk|rok|hold|isi pe|yahi/, 'hold', 'Hold'],
    [/skip|agla|next|badlo|change/, 'p-skip', 'Skip'],
    [/start|shuru|chalu|bajao|play|chalo/, 'start', 'Start'],
  ];
  function runCmd(raw) {
    const q = raw.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim(); if (!q) return;
    const m = CMDS.find(([re]) => re.test(q));
    if (!m) { addThought(`"${raw}" — samjha nahi. Try: energy badhao, energy kam karo, drop, skip, ruk ja, take over, start`, 'you'); return; }
    const [, act, label] = m; addThought(`Aapne likha "${raw}" → ${label}`, 'you');
    if (act === 'hold') { if (!S.hold) $('p-hold').click(); else say('Already holding this song.'); }
    else if (act === 'unhold') { if (S.hold) $('p-hold').click(); else say('Not holding: mixing normally.'); }
    else if (act === 'start') { if (!S.auto) $('p-ai').click(); else say('AI DJ is already on.'); }
    else $(act).click();
  }
  $('cmd-f').addEventListener('submit', e => { e.preventDefault(); runCmd($('cmd').value); $('cmd').value = ''; });
  document.querySelectorAll('[data-say]').forEach(b => b.onclick = () => runCmd(b.dataset.say));

  /* ================================================================ SIMPLE MODE (default UI). Same engine, same buttons;
     only the screen is simpler: one status line in plain Hinglish, no BPM/key/deck words. "Pro" shows the full console. */
  const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };
  const SIMPLE = () => document.body.classList.contains('simple');
  function setMode(simple) { document.body.classList.toggle('simple', simple); store.set('jhoomdj.mode', simple ? 'simple' : 'pro'); if (!simple) renderCrate(); simpleUI(); }
  if (Q.get('mode') === 'pro' || (!Q.has('mode') && store.get('jhoomdj.mode') === 'pro')) document.body.classList.remove('simple');
  $('to-pro').onclick = () => setMode(false); $('to-simple').onclick = () => setMode(true);
  if (store.get('jhoomdj.helper') === 'off') $('helper').hidden = true;
  $('helper-x').onclick = () => { $('helper').hidden = true; store.set('jhoomdj.helper', 'off'); };
  let note = null; function notice(txt) { note = { txt, until: Date.now() + 7000 }; simpleUI(); }
  const isLive = () => S.auto || ['A', 'B'].some(k => D[k].playing);
  function simpleUI() {
    const live = isLive(), rd = ready().length, pend = crate.filter(t => t.status === 'queued' || t.status === 'analysing').length, pool = autoPool().length;
    document.body.classList.toggle('is-live', live);
    const step = !crate.length ? 1 : live ? 3 : 2;
    for (let i = 1; i <= 3; i++) { $('h' + i).classList.toggle('on', i === step); $('h' + i).classList.toggle('done', i < step); }
    $('p-ruko').setAttribute('aria-pressed', !S.auto && live);
    $('p-ruko').innerHTML = S.auto ? '<span class="ic">⏸️</span>Ruko<small>yahi gaana chalne do</small>' : '<span class="ic">▶</span>Phir chalao<small>JHOOM wapas mix karega</small>';
    $('p-ai').disabled = !rd;
    const st = $('status'); let main = '', sub = '';
    const A = S.live && D[S.live], cur = A && A.playing && A.track ? A.track : (fxDeck() || {}).track;
    if (note && Date.now() < note.until) { main = note.txt; }
    else if (!crate.length) { main = ''; }
    else if (S.auto && S.committed) { const B = D[other(S.committedFrom)].track; main = `Abhi: <b>${esc(D[S.committedFrom].track.title)}</b> → <b>${esc(B.title)}</b>`; sub = 'agla gaana mix ho raha hai…'; }
    else if (S.auto && cur) {
      main = `Abhi: <b>${esc(cur.title)}</b>`;
      if (S.next && S.plan) main += ` · Agla: <b>${esc(S.next.track.title)}</b> ${fmt(Math.max(0, S.plan.tStart - now()))} mein mix hoga`;
      else if (pool < 2) sub = 'Mix ke liye kam se kam 2 gaane chahiye — ＋ aur gaane daalo';
      else main += ' · agla gaana chun raha hoon…';
      if (S.hold) sub = 'Ruka hua: yeh gaana poora bajega';
    }
    else if (S.auto) { main = pend ? `Gaane sun raha hoon… ${rd}/${crate.length} ready` : 'Shuru kar raha hoon…'; }
    else if (cur) { main = `JHOOM ruka hai · <b>${esc(cur.title)}</b> chalta rahega`; sub = '“Phir chalao” dabao, JHOOM wapas mix karega'; }
    else if (pend) { main = `Gaane sun raha hoon… <b>${rd}/${crate.length}</b> ready`; sub = rd ? 'Chaho to abhi “Party shuru” daba do' : 'Har gaane mein kuch second lagte hain'; }
    else if (!rd) { main = 'Yeh files nahi khul rahi. Doosre MP3 / M4A / WAV gaane try karo.'; }
    else { main = `✅ ${rd} gaane ready`; sub = pool < 2 ? 'Mix ke liye ek aur gaana daalo (ya seedha shuru karo)' : 'Ab “Party shuru” dabao'; }
    const skipped = rd - pool; if (crate.length && skipped > 0 && !sub) sub = `${skipped} gaane 90 second se chhote hain, woh skip honge`;
    const html = main + (sub ? `<small>${sub}</small>` : ''); if (st.innerHTML !== html) st.innerHTML = html; st.hidden = !html;
  }
  const esc = x => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  $('p-ruko').onclick = () => { if (S.auto) takeover(); else setAuto(true); simpleUI(); };

  /* Demo: JHOOMWAVE's own FULL-LENGTH public songs (rights: own_original in tools/vault_manifest.json). No 60-s previews,
     no client or private family songs, no retired JW instrumentals. Fetched from this site, then analysed like any file. */
  const DEMO = [
    ['../../audio/jhoomwave_anthem.mp3', 'Jhoom Jhoom JHOOMWAVE'],
    ['../../audio/showcase/corporate_anthem_rise_together_english.mp3', 'Rise Together'],
    ['../audio/songs/jw_song_developer.mp3', 'Birthday Song · Developer'],
    ['../audio/songs/jw_song_kids.mp3', 'Birthday Song · Kids'],
  ];
  $('demo').onclick = async () => {
    const b = $('demo'); if (b.disabled) return; b.disabled = true; b.textContent = 'Demo gaane aa rahe hain…'; ensureAudio();
    try {
      const files = await Promise.all(DEMO.map(async ([src, title]) => { const r = await fetch(src); if (!r.ok) throw new Error(r.status + ' ' + src);
        const f = new File([await r.blob()], src.split('/').pop(), { type: 'audio/mpeg' }); f.jTitle = title; f.jFull = true; return f; }));
      const first = crate.length; addFiles(files);
      if (crate[first] && !S.requests.includes(crate[first].id)) S.requests.unshift(crate[first].id); // open with the anthem
      say(`Demo: ${DEMO.length} JHOOMWAVE songs (full length, our own).`, 'DEMO');
    } catch (e) { notice('Demo gaane load nahi hue. Internet check karo, ya apne gaane daalo.'); }
    finally { b.disabled = false; b.textContent = '▶ Demo sunao'; }
  };

  // Pro drawer (decks, mixer, FX: the full manual console, unchanged)
  function setPro(on) { $('pro').hidden = !on; document.body.classList.toggle('pro-on', on); document.querySelectorAll('[data-pro]').forEach(b => b.setAttribute('aria-expanded', on));
    if (on) { syncUI(); $('pro-close').focus(); } }
  document.querySelectorAll('[data-pro]').forEach(b => b.onclick = () => setPro($('pro').hidden));
  $('pro-close').onclick = () => { setPro(false); const b = document.querySelector('[data-pro]'); if (b) b.focus(); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('pro').hidden) $('pro-close').click(); });
  let rz = 0; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(renderCrate, 200); });

  setInterval(tick, 250); requestAnimationFrame(frame); renderCrate();

  /* ================================================================ test hooks (?test=1 only): record the master output */
  function setupRecorder() {
    const code = `class R extends AudioWorkletProcessor{constructor(){super();this.L=[];this.R=[];this.n=0;this.t0=null;this.st={peakPost:0,peakPre:0,overPost:0,softClip:0,frames:0};this.on=true;this.port.onmessage=e=>{if(e.data==='flush')this.flush()}}
flush(){if(!this.n)return;const L=new Float32Array(this.n),R=new Float32Array(this.n);let o=0;for(let i=0;i<this.L.length;i++){L.set(this.L[i],o);R.set(this.R[i],o);o+=this.L[i].length}
this.port.postMessage({L,R,t0:this.t0,st:this.st},[L.buffer,R.buffer]);this.L=[];this.R=[];this.n=0}
process(inp){if(this.t0===null)this.t0=currentTime;const a=inp[0],b=inp[1],z=new Float32Array(128);const l=a&&a.length?a[0]:z,r=a&&a.length>1?a[1]:l;
this.L.push(new Float32Array(l));this.R.push(new Float32Array(r));this.n+=l.length;const s=this.st;s.frames+=l.length;
for(let i=0;i<l.length;i++){const m=Math.max(Math.abs(l[i]),Math.abs(r[i]));if(m>s.peakPost)s.peakPost=m;if(m>=0.999)s.overPost++}
if(b&&b.length){const p=b[0],q=b.length>1?b[1]:p;for(let i=0;i<p.length;i++){const m=Math.max(Math.abs(p[i]),Math.abs(q[i]));if(m>s.peakPre)s.peakPre=m;if(m>0.85)s.softClip++}}
if(this.n>=sampleRate)this.flush();return true}}registerProcessor('ldj-rec',R);`;
    const url = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
    M.recReady = ac.audioWorklet.addModule(url).then(() => {
      M.rec = new AudioWorkletNode(ac, 'ldj-rec', { numberOfInputs: 2, numberOfOutputs: 1, channelCount: 2, channelCountMode: 'explicit' });
      M.out.connect(M.rec, 0, 0); M.lim.connect(M.rec, 0, 1); const z = g(0); M.rec.connect(z); z.connect(ac.destination);
      M.recData = { chunks: [], t0: null, st: null }; M.rec.port.onmessage = e => { const r = M.recData; if (r.t0 === null) r.t0 = e.data.t0; r.st = e.data.st; r.chunks.push([e.data.L, e.data.R]); };
    });
  }
  /* JHOOMWAVE cue sheets: measured section times for our own tracks (the analyser's downbeat/outro guess can miss on
     EDM with mid-song breaks). Times in seconds from the measured QA; converted onto the analysed beat grid. */
  const CUE_SHEETS = [{ re: /midnight\s*ignition/i, downbeat: 45.117, mixIn: 15.116, drop: 45.117, mixOut: 180.12 }];
  function applyCueSheet(t) { try { const c = CUE_SHEETS.find(x => x.re.test(t.title || '')); if (!c || !t.spb) return;
    const kb = sec => Math.round((sec - t.firstBeat) / t.spb), kd = kb(c.downbeat);
    t.db0 = ((kd % 4) + 4) % 4; t.mixInBeat = kb(c.mixIn); t.dropBeat = kb(c.drop); t.mixOutBeat = Math.min(kb(c.mixOut), t.lastBeat - 32); t.outWhy = 'JHOOMWAVE cue sheet'; } catch (e) {} }
  /* party/event layer hook (site/console/v3/party.js). Control only: the party layer can never block the audio clock. */
  function playBuffer(buf, text, duck) {
    ensureAudio(); const t = now() + 0.03, s = ac.createBufferSource(); s.buffer = buf; s.connect(M.drops); s.start(t);
    const k = M.duck.gain, lv = duck == null ? 0.35 : duck; k.cancelScheduledValues(t); k.setValueAtTime(k.value, t); k.linearRampToValueAtTime(lv, t + 0.25);
    k.setValueAtTime(lv, t + buf.duration); k.linearRampToValueAtTime(1, t + buf.duration + 0.8);
    if (text) { const mc = $('mc'); mc.textContent = text; mc.hidden = false; clearTimeout(playDrop.h); playDrop.h = setTimeout(() => { mc.hidden = true; }, buf.duration * 1000 + 1500); }
    return { t, dur: buf.duration };
  }
  function duckTo(lv, sec) { ensureAudio(); const t = now(), k = M.duck.gain; k.cancelScheduledValues(t); k.setValueAtTime(k.value, t); k.linearRampToValueAtTime(lv, t + (sec || 0.5)); }
  window.JHOOM = { S, D, crate, M, L, ac: () => ac, now: () => ac.currentTime, fxDeck, beatSec, nextBeat, playRoll, base, rateNow, DROPS, ensureAudio, setAuto, skip, takeover, say, addFiles, ready, playBuffer, duckTo, playDrop,
    drop: () => $('p-drop').click(), setBias: b => { S.bias = b; if (!S.committed) S.next = null; }, setLenSec: () => setLen(),
    nowPlaying: () => { const d = S.live ? D[S.live] : fxDeck(); return d && d.track && d.playing ? { title: d.track.title, bpm: d.track.bpm * rateNow(d), key: d.track.key, deck: d.id, energy: d.track.energy, pos: posNow(d), dur: d.track.dur } : null; },
    upNext: () => S.next ? { title: S.next.track.title, bpm: S.next.track.bpm, tech: S.next.tech } : null,
    mixing: () => !!S.committed };
  if (TEST) window.LDJV3 = {
    S, D, crate, LOG, M, ac: () => ac,
    status: () => ({ ready: ready().length, total: crate.length, history: S.history.length, committed: !!S.committed, live: S.live, t: ac ? ac.currentTime : 0, rec: M.recData ? M.recData.chunks.length : 0 }),
    flush: () => new Promise(r => { M.rec.port.postMessage('flush'); setTimeout(r, 300); }),
    recInfo: () => ({ t0: M.recData.t0, st: M.recData.st, n: M.recData.chunks.length, sr: ac.sampleRate }),
    // chunk i as base64 of int16 mono (L+R)/2 plus the raw float peak of that chunk
    chunk: i => { const [l, r] = M.recData.chunks[i], n = l.length, a = new Int16Array(n); for (let k = 0; k < n; k++) a[k] = Math.max(-32768, Math.min(32767, Math.round((l[k] + r[k]) * 0.5 * 32767)));
      let s = ''; const u = new Uint8Array(a.buffer); for (let k = 0; k < u.length; k += 0x8000) s += String.fromCharCode.apply(null, u.subarray(k, k + 0x8000)); return btoa(s); }
  };
})();
