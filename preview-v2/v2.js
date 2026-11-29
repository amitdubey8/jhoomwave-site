/* JHOOMWAVE homepage preview v2: name box + occasion chips + sample playback with kinetic name,
   floating name-confetti (canvas) and beat-reactive glow (Web Audio AnalyserNode). No libraries.
   Honest by design: it plays an existing JHOOMWAVE sample for the occasion; the real song is made later with the name. */
(function () {
  'use strict';
  var C = window.JW_OCC, OCC = {};
  if (C) Object.keys(C.list).forEach(function (k) { var o = C.list[k]; OCC[k] = { src: o.src, greet: o.greet, hi: '', o: o }; });
  var DEFAULT_NAME = 'Riya';
  var SAMPLE_NAMES = ['Riya', 'Papa', 'Maa', 'Aarav', 'Simran', 'Dadi', 'Kabir', 'Meera', 'Nani', 'Rohan', 'Ishita', 'Bhaiya'];
  var $ = function (id) { return document.getElementById(id); };
  var hero = document.querySelector('.v2-hero'), gift = $('gift'), stage = $('stage');
  var nameEl = $('kname'), lineEl = $('kline'), input = $('nm'), input2 = $('nm2'), go = $('go'), goTxt = $('goTxt'), cta = $('cta'), prog = $('prog');
  if (!hero || !input || !C) return;
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var occ = 'bday', shownName = '';

  var clean = function (s) { return (s || '').replace(/[<>{}\[\]\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24); };
  var currentName = function () { return C.display(occ, clean(input.value), clean(input2 && input2.value)); };

  /* kinetic name: one span per character (Array.from keeps Devanagari/emoji clusters mostly intact) */
  function fitName(n) {
    var w = stage.clientWidth - 28, len = Math.max(3, Array.from(n).length);
    var max = innerWidth >= 980 ? 84 : 56;
    var fs = Math.max(22, Math.min(max, w / (len * 0.6)));
    nameEl.style.setProperty('--fs', fs.toFixed(1) + 'px');
    /* measure for real: shrink until the whole name fits the card (couples' names are long) */
    var textW = function () { var r = document.createRange(); r.selectNodeContents(nameEl); return r.getBoundingClientRect().width; };
    for (var k = 0; w > 40 && k < 12 && textW() > w && fs > 22; k++) { fs *= 0.92; nameEl.style.setProperty('--fs', fs.toFixed(1) + 'px'); }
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
    var n = currentName(), o = OCC[occ], T = o.o;
    renderName(n, force);
    $('greet').textContent = o.greet; lineEl.textContent = T.line(clean(input.value) || T.def1, clean(input2 && input2.value) || (T.joint ? T.def2 : ''));
    var usd = window.jwCurrency && window.jwCurrency.cur === 'usd';
    if (!usd) cta.href = '/preview-v2/order/?naam=' + encodeURIComponent(clean(input.value)) + (input2 && clean(input2.value) ? '&naam2=' + encodeURIComponent(clean(input2.value)) : '') + '&occ=' + occ;
  }

  /* chips */
  /* chips come from the shared occasion templates, season first */
  var box = $('chips'), up = C.upcoming();
  box.innerHTML = '';
  C.order().forEach(function (k) {
    var b = document.createElement('button'); b.type = 'button'; b.className = 'v2-chip'; b.dataset.occ = k;
    b.textContent = C.list[k].label; b.setAttribute('aria-pressed', 'false');
    if (up && up.key === k) { b.classList.add('soon'); b.title = up.badge; }
    box.appendChild(b);
  });
  box.classList.add('many');
  if (up && $('up')) { $('up').textContent = up.badge; $('up').hidden = false; $('up').onclick = function () { pick(up.key); }; }
  var chips = [].slice.call(box.querySelectorAll('.v2-chip'));
  function pick(k) {
    if (!OCC[k]) return; occ = k;
    chips.forEach(function (c) { c.setAttribute('aria-pressed', c.dataset.occ === k ? 'true' : 'false'); });
    var T = OCC[k].o;
    $('l1').textContent = T.names === 2 ? T.n1 : 'Who is the song for?';
    input.placeholder = T.ph1;
    if (input2) {
      $('n2wrap').hidden = T.names !== 2;
      $('l2').textContent = T.n2 + (T.opt2 ? ' (optional)' : ''); input2.placeholder = T.ph2 || '';
    }
    paint(true);
    if (!a.paused) startPreview();
  }
  chips.forEach(function (c) { c.addEventListener('click', function () { pick(c.dataset.occ); }); });
  var typing = 0;
  input.addEventListener('input', function () { input.classList.remove('need'); clearTimeout(typing); typing = setTimeout(function () { paint(); }, 120); });
  input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); toggle(); } });
  if (input2) { input2.addEventListener('input', function () { clearTimeout(typing); typing = setTimeout(function () { paint(); }, 120); }); input2.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); toggle(); } }); }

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
  function setState(s) { hero.dataset.state = s; goTxt.textContent = s === 'playing' ? '❚❚ Pause' : (s === 'loading' ? '… Loading' : '▶ Play free preview'); }
  function startPreview() {
    var n = currentName(); paint(true);
    hook(); try { if (ac && ac.state === 'suspended') ac.resume(); } catch (e) {}
    var src = OCC[occ].src;
    if (a.dataset.src !== src) { a.src = src; a.dataset.src = src; } else { try { a.currentTime = 0; } catch (e) {} }
    window.jwSolo && window.jwSolo(a);
    setState('loading'); gift.classList.remove('done');
    var p = a.play(); if (p && p.catch) p.catch(function () { setState('idle'); $('honest').textContent = 'It did not play. Tap once more.'; });
    burst(n, 14);
    try { window.track && track('v2_preview_play', { occasion: occ, has_name: !!clean(input.value) }); } catch (e) {}
  }
  function toggle() {
    if (!a.paused) { a.pause(); return; }
    if (!clean(input.value)) { input.classList.remove('need'); void input.offsetWidth; input.classList.add('need'); input.focus(); $('honest').textContent = 'Type a name first 🙂 then hear the preview.'; return; }
    $('honest').textContent = 'This is a style sample. Your song is made with their name in it.';
    startPreview();
  }
  go.addEventListener('click', toggle);
  a.addEventListener('playing', function () { setState('playing'); loop(); });
  a.addEventListener('pause', function () { setState('idle'); });
  a.addEventListener('ended', function () { setState('idle'); gift.classList.add('done'); $('honest').textContent = 'Love it? Now we make the real one, with ' + currentName() + "'s name."; });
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

  pick('bday');
  /* re-fit once fonts and layout are ready */
  try { document.fonts && document.fonts.ready.then(function () { fitName(shownName); }); } catch (e) {}
  addEventListener('load', function () { fitName(shownName); });
  window.__jwV2 = { audio: a, pick: pick, level: function () { return lvl; }, bins: function () { if (!an || a.paused) return null; an.getByteFrequencyData(bins); return bins; } };
})();

/* phones: keep the Jhoomi bubble out of the first screen; show it once the visitor has scrolled past the name box */
(function () {
  var g = document.getElementById('gift'); if (!g) return;
  var on = function () { var r = g.getBoundingClientRect(); document.body.classList.toggle('v2-past', r.bottom < 0); };
  addEventListener('scroll', on, { passive: true }); on();
})();

/* animation layer: rotating names in the headline, scroll reveal, word-by-word vision headline */
(function () {
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  /* 1. headline: "A song with ___'s name." cycles names; locks to the typed name */
  var rot = document.getElementById('rot'), input = document.getElementById('nm');
  if (rot) {
    var NAMES = ['Riya', 'Papa', 'Simran', 'Maa', 'Aarav', 'Dadi', 'Kabir', 'Meera', 'Nani', 'Zoya', 'Arjun', 'Ishita'];
    var i = 0, cur = rot.firstElementChild;
    var poss = function (n) { return n + (/s$/i.test(n) ? "'" : "'s"); };
    var swap = function (word) {
      if (cur && cur.textContent === word) return;
      var s = document.createElement('span'); s.textContent = word;
      if (!still) { s.className = 'in'; if (cur) { var o = cur; o.className = 'out'; setTimeout(function () { o.remove(); }, 520); } }
      else if (cur) cur.remove();
      rot.appendChild(s); cur = s;
    };
    var typed = function () { return input ? input.value.replace(/[<>{}\[\]\\]/g, '').trim().slice(0, 14) : ''; };
    swap(poss(NAMES[0]));
    setInterval(function () { if (document.hidden || typed()) return; i = (i + 1) % NAMES.length; swap(poss(NAMES[i])); }, 2300);
    if (input) input.addEventListener('input', function () { var n = typed(); if (n) swap(poss(n)); });
  }
  /* 2. scroll reveal */
  if (!('IntersectionObserver' in window) || still) return;
  var groups = ['.v2-sh', '.v2-occ .oc', '.v2-proof .pf', '.v2-steps li', '.v2-tiers .tr', '.dn .dn-c', '.vs-road li', '.v2-qs details', '.v2-end h2', '.v2-end .v2-cta'];
  groups.forEach(function (sel) {
    [].slice.call(document.querySelectorAll(sel)).forEach(function (el, k) { el.setAttribute('data-rv', ''); el.style.setProperty('--d', k % 6); });
  });
  document.documentElement.classList.add('rv-on');
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
  [].slice.call(document.querySelectorAll('[data-rv]')).forEach(function (el) { io.observe(el); });
  /* 3. vision headline: words light up one by one */
  var vh = document.querySelector('.vs-h');
  if (vh) {
    vh.classList.add('js');
    [].slice.call(vh.querySelectorAll('span')).forEach(function (w, k) { w.style.setProperty('--w', k); });
    var vo = new IntersectionObserver(function (es) { if (es[0].isIntersecting) { vh.classList.add('in'); vo.disconnect(); } }, { threshold: 0.4 });
    vo.observe(vh);
  }
})();

/* hero wave: the JHOOMWAVE bars (same as the brand logo), swaying slowly; they dance to the preview while it plays */
(function () {
  var c = document.getElementById('wave'); if (!c || !c.getContext) return;
  var x = c.getContext('2d'), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var w = 0, h = 0, vis = true, raf = 0, lv = 0;
  function size() { var d = Math.min(devicePixelRatio || 1, 2); w = c.clientWidth; h = c.clientHeight; c.width = w * d; c.height = h * d; x.setTransform(d, 0, 0, d, 0, 0); }
  function draw(t) {
    raf = 0; x.clearRect(0, 0, w, h);
    var api = window.__jwV2, dat = api && api.bins ? api.bins() : null, live = !!dat, e = 0, i;
    if (live) { for (i = 2; i < 40; i++) e += dat[i]; e /= 38 * 255; }
    lv += ((live ? e : 0) - lv) * 0.2;
    var g = x.createLinearGradient(0, 0, w, 0); g.addColorStop(0, '#7B2FF7'); g.addColorStop(0.55, '#FF2E88'); g.addColorStop(1, '#FF8A00');
    var bw = Math.max(4, w / 140), gap = bw * 0.95, n = Math.ceil(w / (bw + gap)), mid = h * 0.55;
    x.fillStyle = g; x.shadowColor = '#FF2E88'; x.shadowBlur = 6 + lv * 30;
    for (i = 0; i < n; i++) {
      var p = i / n;
      var a = 0.5 + 0.5 * Math.sin(p * 9 + t * 0.0011) * Math.sin(p * 3.1 - t * 0.0006) + 0.12 * Math.sin(p * 31 + t * 0.0028);
      if (live) { var k = Math.min(dat.length - 1, 2 + Math.floor(Math.abs(p - 0.5) * 2 * 60)); a = a * 0.3 + (dat[k] / 255) * 1.05 + lv * 0.35; }
      a = Math.max(0.05, Math.min(1, a));
      var bh = Math.max(bw, a * h * 0.86), bx = i * (bw + gap), by = mid - bh / 2;
      x.globalAlpha = 0.35 + 0.65 * a; x.beginPath();
      if (x.roundRect) x.roundRect(bx, by, bw, bh, bw / 2); else x.rect(bx, by, bw, bh);
      x.fill();
    }
    x.globalAlpha = 1; x.shadowBlur = 0;
    if (vis && !document.hidden && (!still || live)) raf = requestAnimationFrame(draw);
  }
  function go() { if (!raf && vis) raf = requestAnimationFrame(draw); }
  size(); addEventListener('resize', function () { size(); go(); });
  if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { vis = es[0].isIntersecting; go(); }).observe(c);
  document.addEventListener('visibilitychange', go);
  var api = window.__jwV2; if (api && api.audio) api.audio.addEventListener('playing', go);
  go();
})();

/* "We are new" bar (prelaunch offer, ends 31 Dec) + API waitlist + code tabs */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var bar = $('bar'), END = new Date('2026-12-31T23:59:59+05:30').getTime(), ls = {};
  try { ls = window.localStorage; } catch (e) {}
  var seen = false; try { seen = ls.getItem('jw_bar_x') === '1'; } catch (e) {}
  if (bar && Date.now() < END && !seen) { bar.hidden = false; $('barX').onclick = function () { bar.hidden = true; try { ls.setItem('jw_bar_x', '1'); } catch (e) {} }; }
  var tabs = [].slice.call(document.querySelectorAll('.api-tabs [data-t]'));
  tabs.forEach(function (b) {
    b.addEventListener('click', function () {
      tabs.forEach(function (x) { x.setAttribute('aria-selected', x === b ? 'true' : 'false'); });
      [].slice.call(document.querySelectorAll('.api-pre')).forEach(function (p) { p.hidden = p.dataset.p !== b.dataset.t; });
    });
  });
  var f = $('apiForm'); if (!f) return;
  f.addEventListener('submit', async function (e) {
    e.preventDefault(); var mail = $('apiMail').value.trim(), note = $('apiNote');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { note.textContent = 'Please enter a valid email.'; return; }
    note.textContent = 'Adding you…';
    var r = { ok: false };
    try { r = await window.jwSendEnquiry({ kind: 'business', name: 'API waitlist', contact: mail, business: 'API waitlist', consent: true, trap: $('apiWeb').value,
      message: 'API / connector waitlist. Use case: ' + ($('apiUse').value.trim() || '-') }); } catch (x) {}
    note.textContent = r.ok ? "You're on the list. We will email you when early access opens." : 'Could not add you right now. Please try again.';
    if (r.ok) { f.querySelector('button').disabled = true; try { track('api_waitlist'); } catch (x) {} }
  });
})();
