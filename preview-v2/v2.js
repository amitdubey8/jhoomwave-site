/* JHOOMWAVE homepage preview v2: name box + occasion chips + sample playback with kinetic name,
   floating name-confetti (canvas) and beat-reactive glow (Web Audio AnalyserNode). No libraries.
   Honest by design: it plays an existing JHOOMWAVE sample for the occasion; the real song is made later with the name. */
(function () {
  'use strict';
  var OCC = {
    bday:   { src: '/console/audio/songs/jw_song_adult.mp3', greet: 'Happy Birthday', hi: 'जन्मदिन मुबारक', line: function (n) { return 'Aaj ka din sirf ' + n + ' ka 🎂'; } },
    anniv:  { src: '/audio/wedding/anniversary25_sunil_anita.mp3', greet: 'Happy Anniversary', hi: 'सालगिरह मुबारक', line: function (n) { return n + ', saath tumhara sabse pyaara 💕'; } },
    shaadi: { src: '/audio/wedding/entry_v2_aryan_meera.mp3', greet: 'Shaadi Mubarak', hi: 'शुभ विवाह', line: function (n) { return '3… 2… 1… welcome ' + n + '! 💍'; } },
    bhajan: { src: '/audio/devotional/bhajan_sharma_parivar.mp3?v=3', greet: 'Mangal Bhajan', hi: 'प्रभु की कृपा', line: function (n) { return n + ' parivaar pe kripa bani rahe 🙏'; } }
  };
  var DEFAULT_NAME = 'Riya';
  var SAMPLE_NAMES = ['Riya', 'Papa', 'Maa', 'Aarav', 'Simran', 'Dadi', 'Kabir', 'Meera', 'Nani', 'Rohan', 'Ishita', 'Bhaiya'];
  var $ = function (id) { return document.getElementById(id); };
  var hero = document.querySelector('.v2-hero'), gift = $('gift'), stage = $('stage');
  var nameEl = $('kname'), lineEl = $('kline'), input = $('nm'), go = $('go'), goTxt = $('goTxt'), cta = $('cta'), prog = $('prog');
  if (!hero || !input) return;
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var occ = 'bday', shownName = '';

  var clean = function (s) { return (s || '').replace(/[<>{}\[\]\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24); };
  var currentName = function () { return clean(input.value) || DEFAULT_NAME; };

  /* kinetic name: one span per character (Array.from keeps Devanagari/emoji clusters mostly intact) */
  function fitName(n) {
    var w = stage.clientWidth - 28, len = Math.max(3, Array.from(n).length);
    var max = innerWidth >= 980 ? 84 : 56;
    nameEl.style.setProperty('--fs', Math.max(26, Math.min(max, w / (len * 0.64))).toFixed(1) + 'px');
  }
  function renderName(n, force) {
    if (n === shownName && !force) return;
    shownName = n; nameEl.textContent = ''; nameEl.setAttribute('aria-label', n);
    Array.from(n).forEach(function (ch, i) {
      var s = document.createElement('span'); s.setAttribute('aria-hidden', 'true');
      s.textContent = ch === ' ' ? ' ' : ch; s.style.setProperty('--i', i); nameEl.appendChild(s);
    });
    fitName(n);
  }
  function paint(force) {
    var n = currentName(), o = OCC[occ];
    renderName(n, force);
    $('greet').textContent = o.greet; $('greetHi').textContent = o.hi; lineEl.textContent = o.line(n);
    var usd = window.jwCurrency && window.jwCurrency.cur === 'usd';
    if (!usd) cta.href = '/preview-v2/order/?naam=' + encodeURIComponent(clean(input.value)) + '&occ=' + occ;
  }

  /* chips */
  var chips = [].slice.call(document.querySelectorAll('.v2-chip'));
  function pick(k) {
    if (!OCC[k]) return; occ = k;
    chips.forEach(function (c) { c.setAttribute('aria-pressed', c.dataset.occ === k ? 'true' : 'false'); });
    paint(true);
    if (!a.paused) startPreview();
  }
  chips.forEach(function (c) { c.addEventListener('click', function () { pick(c.dataset.occ); }); });
  var typing = 0;
  input.addEventListener('input', function () { input.classList.remove('need'); clearTimeout(typing); typing = setTimeout(function () { paint(); }, 120); });
  input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); toggle(); } });

  /* "Banao →" links in the occasion cards pre-select the chip and bring the visitor to the name box */
  [].slice.call(document.querySelectorAll('.oc-go[data-occ]')).forEach(function (l) {
    l.addEventListener('click', function (e) {
      e.preventDefault(); pick(l.dataset.occ);
      hero.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
      setTimeout(function () { input.focus({ preventScroll: true }); }, still ? 0 : 450);
    });
  });
  var endGo = $('endGo');
  if (endGo) endGo.addEventListener('click', function (e) { e.preventDefault(); hero.scrollIntoView({ behavior: still ? 'auto' : 'smooth' }); setTimeout(function () { input.focus({ preventScroll: true }); }, still ? 0 : 450); });

  /* audio + analyser */
  var a = new Audio(); a.preload = 'none';
  var ac = null, an = null, bins = null;
  function hook() {
    if (ac) return;
    try {
      var C = window.AudioContext || window.webkitAudioContext; if (!C) return;
      ac = new C(); var s = ac.createMediaElementSource(a);
      an = ac.createAnalyser(); an.fftSize = 256; an.smoothingTimeConstant = 0.72;
      s.connect(an); an.connect(ac.destination); bins = new Uint8Array(an.frequencyBinCount);
    } catch (e) { an = null; }
  }
  function setState(s) { hero.dataset.state = s; goTxt.textContent = s === 'playing' ? '❚❚ Rok do' : (s === 'loading' ? '… Load ho raha hai' : '▶ Free preview sun'); }
  function startPreview() {
    var n = currentName(); paint(true);
    hook(); try { if (ac && ac.state === 'suspended') ac.resume(); } catch (e) {}
    var src = OCC[occ].src;
    if (a.dataset.src !== src) { a.src = src; a.dataset.src = src; } else { try { a.currentTime = 0; } catch (e) {} }
    window.jwSolo && window.jwSolo(a);
    setState('loading'); gift.classList.remove('done');
    var p = a.play(); if (p && p.catch) p.catch(function () { setState('idle'); $('honest').textContent = 'Play nahi hua — ek baar phir dabao.'; });
    burst(n, 14);
    try { window.track && track('v2_preview_play', { occasion: occ, has_name: !!clean(input.value) }); } catch (e) {}
  }
  function toggle() {
    if (!a.paused) { a.pause(); return; }
    if (!clean(input.value)) { input.classList.remove('need'); void input.offsetWidth; input.classList.add('need'); input.focus(); $('honest').textContent = 'Pehle naam likho 🙂 phir preview suno.'; return; }
    $('honest').textContent = 'Sample preview — aapka gaana aapke naam ke saath banega.';
    startPreview();
  }
  go.addEventListener('click', toggle);
  a.addEventListener('playing', function () { setState('playing'); loop(); });
  a.addEventListener('pause', function () { setState('idle'); });
  a.addEventListener('ended', function () { setState('idle'); gift.classList.add('done'); $('honest').textContent = 'Pasand aaya? Ab asli gaana banega, ' + currentName() + ' ke naam ke saath.'; });
  a.addEventListener('timeupdate', function () { if (a.duration) prog.style.width = (a.currentTime / a.duration * 100).toFixed(2) + '%'; });
  /* the shared site player (jw-player.js) also calls window.jwSolo, so starting a card sample pauses this preview */

  /* equalizer bars */
  var eq = $('eq'), bars = [];
  for (var i = 0; i < 28; i++) { var b = document.createElement('i'); eq.appendChild(b); bars.push(b); }

  /* beat-reactive loop: drives --beat on the hero, bars, and spawns name-confetti on kicks */
  var lvl = 0, avg = 0, lastKick = 0, raf = 0;
  function loop() {
    if (raf) return;
    var tick = function (t) {
      raf = 0;
      var playing = !a.paused && !a.ended, e = 0;
      if (playing && an) {
        an.getByteFrequencyData(bins);
        for (var k = 1; k < 20; k++) e += bins[k]; e /= 19 * 255;
        for (var j = 0; j < bars.length; j++) { var v = bins[2 + Math.floor(j * 1.6)] / 255; bars[j].style.transform = 'scaleY(' + Math.max(0.08, v).toFixed(3) + ')'; }
        avg += (e - avg) * 0.03;
        if (e > avg * 1.18 && e > 0.3 && t - lastKick > 260) { lastKick = t; if (!still) burst(currentName(), 2); }
      } else if (playing) { e = 0.35 + 0.25 * Math.sin(t / 180); }
      lvl += (e - lvl) * (e > lvl ? 0.5 : 0.12);
      var beat = playing ? Math.max(0, Math.min(1, 0.22 + (lvl - avg) * 4.5 + (lvl - 0.25) * 0.5)) : 0; /* relative to the song's own loudness, so kicks pop */
      hero.style.setProperty('--beat', still ? (beat * 0.4).toFixed(3) : beat.toFixed(3));
      if (playing || lvl > 0.01) raf = requestAnimationFrame(tick);
      else bars.forEach(function (x) { x.style.transform = ''; });
    };
    raf = requestAnimationFrame(tick);
  }

  /* floating name-confetti */
  var cv = $('confetti'), cx = cv && cv.getContext && cv.getContext('2d');
  var parts = [], W = 0, H = 0, vis = true, craf = 0;
  var COLS = ['255,196,77', '255,46,136', '183,140,255', '255,154,31', '255,236,200'];
  function size() { if (!cx) return; var d = Math.min(devicePixelRatio || 1, 2); W = cv.clientWidth; H = cv.clientHeight; cv.width = W * d; cv.height = H * d; cx.setTransform(d, 0, 0, d, 0, 0); }
  function spawn(text, burstMode) {
    var small = W < 700;
    parts.push({
      t: text, x: burstMode ? W * (small ? 0.5 : 0.72) + (Math.random() - 0.5) * W * (small ? 0.4 : 0.22) : (small ? Math.random() * W : W * (0.5 + Math.random() * 0.5)),
      y: burstMode ? H * (small ? 0.62 : 0.5) : H + 20 + Math.random() * H * 0.3,
      vx: (Math.random() - 0.5) * (burstMode ? 1.6 : 0.25), vy: -(burstMode ? 1.2 + Math.random() * 1.6 : 0.25 + Math.random() * 0.45),
      r: (Math.random() - 0.5) * 0.5, vr: (Math.random() - 0.5) * 0.006,
      s: (small ? 13 : 16) + Math.random() * (small ? 14 : 26), c: COLS[(Math.random() * COLS.length) | 0],
      a: 0, life: 0, max: burstMode ? 140 + Math.random() * 80 : 900, burst: !!burstMode
    });
  }
  function burst(n, k) { if (!cx || still) return; for (var i = 0; i < k; i++) spawn(n, true); kick(); }
  function ambientName() { var typed = clean(input.value); return typed && Math.random() < 0.6 ? typed : SAMPLE_NAMES[(Math.random() * SAMPLE_NAMES.length) | 0]; }
  function drawC() {
    craf = 0; cx.clearRect(0, 0, W, H);
    var target = W < 700 ? 9 : 16, amb = 0;
    for (var i = 0; i < parts.length; i++) if (!parts[i].burst) amb++;
    if (amb < target && Math.random() < 0.05) spawn(ambientName(), false);
    for (var j = parts.length - 1; j >= 0; j--) {
      var p = parts[j]; p.life++; p.x += p.vx; p.y += p.vy; p.r += p.vr; if (p.burst) p.vy += 0.012;
      var fadeIn = Math.min(1, p.life / 40), fadeOut = p.burst ? Math.max(0, 1 - p.life / p.max) : Math.min(1, (p.y + 40) / (H * 0.35));
      p.a = Math.min(fadeIn, fadeOut) * (p.burst ? 0.9 : 0.22);
      if (p.life > p.max || p.y < -60 || p.a <= 0.001 && p.life > 60) { parts.splice(j, 1); continue; }
      cx.save(); cx.translate(p.x, p.y); cx.rotate(p.r);
      cx.font = '800 ' + p.s.toFixed(0) + 'px Poppins, system-ui, sans-serif';
      cx.fillStyle = 'rgba(' + p.c + ',' + p.a.toFixed(3) + ')'; cx.fillText(p.t, 0, 0); cx.restore();
    }
    if (vis && !document.hidden) craf = requestAnimationFrame(drawC);
  }
  function kick() { if (cx && !craf && vis && !still) craf = requestAnimationFrame(drawC); }
  if (cx) {
    size(); addEventListener('resize', function () { size(); fitName(shownName || DEFAULT_NAME); });
    if (still) {
      /* reduced motion: a calm static scatter of names, drawn once */
      for (var s = 0; s < 10; s++) { cx.font = '800 ' + (14 + s * 2) + 'px Poppins, system-ui, sans-serif'; cx.fillStyle = 'rgba(' + COLS[s % COLS.length] + ',.16)'; cx.fillText(SAMPLE_NAMES[s], (s * 0.37 % 1) * W, (s * 0.61 % 1) * H); }
    } else {
      for (var q = 0; q < 8; q++) { spawn(SAMPLE_NAMES[q], false); parts[parts.length - 1].y = Math.random() * H; }
      if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { vis = es[0].isIntersecting; kick(); }).observe(hero);
      document.addEventListener('visibilitychange', kick);
      kick();
    }
  }

  paint(true);
  window.__jwV2 = { audio: a, pick: pick };
})();

/* phones: keep the Jhoomi bubble out of the first screen; show it once the visitor has scrolled past the name box */
(function () {
  var g = document.getElementById('gift'); if (!g) return;
  var on = function () { var r = g.getBoundingClientRect(); document.body.classList.toggle('v2-past', r.bottom < 0); };
  addEventListener('scroll', on, { passive: true }); on();
})();
