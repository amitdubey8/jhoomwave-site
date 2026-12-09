/* JHOOMWAVE · global premium preview. No libraries.
   1. mobile menu  2. one-sound-at-a-time  3. calm play-button labels + now-playing states  4. scroll reveal
   5. sticky phone CTA  6. live preview card: typed name + sound-reactive ring (Web Audio analyser on a real sample)
   Honest by design: the preview plays an existing JHOOMWAVE style sample for the occasion; the real song is made later
   with the name. The demo names that type themselves are examples, and stop the moment the visitor starts typing.
   Motion is off with prefers-reduced-motion. Nothing heavy runs until the visitor presses play. */
(function () {
  'use strict';
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $ = function (id) { return document.getElementById(id); };
  var all = function (s, r) { return [].slice.call((r || document).querySelectorAll(s)); };

  /* 1. mobile menu */
  var bg = document.querySelector('.gn-burger'), sheet = $('gnSheet');
  if (bg && sheet) {
    var set = function (open) { bg.setAttribute('aria-expanded', open ? 'true' : 'false'); sheet.hidden = !open; document.body.style.overflow = open ? 'hidden' : ''; };
    bg.addEventListener('click', function () { set(sheet.hidden); });
    sheet.addEventListener('click', function (e) { if (e.target.closest('a')) set(false); });
    addEventListener('keydown', function (e) { if (e.key === 'Escape' && !sheet.hidden) { set(false); bg.focus(); } });
  }

  /* 2. only one sound at a time (the full site gets this from jhoomi.js, which this preview does not load) */
  if (!window.jwSolo) {
    var solo = null;
    window.jwSolo = function (m) { if (solo && solo !== m) { try { solo.pause(); } catch (e) {} } solo = m; };
  }

  /* 3. the shared player writes "⏸ Pause" into buttons; keep our quiet labels (icon comes from CSS)
        and mark the card / track row that is playing */
  var NP = '<span class="np" aria-hidden="true"><i></i><i></i><i></i><i></i></span>';
  all('.pb[data-src]').forEach(function (b) {
    var base = b.textContent.trim();
    var holder = b.closest('.occ-c, .trk');
    if (holder && holder.classList.contains('occ-c')) {
      var media = holder.querySelector('.media');
      if (media) {
        media.insertAdjacentHTML('beforeend', '<span class="mp" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>' + NP + '</span><span class="np-tag" aria-hidden="true">Now playing</span>');
        media.addEventListener('click', function () { b.click(); });
      }
    }
    if (holder && holder.classList.contains('trk')) {
      var n = holder.querySelector('.trk-n'); if (n) n.insertAdjacentHTML('beforeend', NP);
      holder.addEventListener('click', function (e) { if (!e.target.closest('button, a')) b.click(); });
    }
    new MutationObserver(function () {
      var on = b.getAttribute('aria-pressed') === 'true';
      var want = on ? 'Pause' : base;
      if (b.textContent !== want) b.textContent = want;
      if (holder) holder.classList.toggle('playing', on);
    }).observe(b, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['aria-pressed'] });
  });

  /* 4. reveal: section headers and cards rise in once; the attribute is dropped afterwards so hover lifts work */
  if (!still && 'IntersectionObserver' in window) {
    all('main .sh, .feature-art, .feature-copy, .statement .wrap > *, .faq .qs, .end .wrap, .trust').forEach(function (el) { if (!el.hasAttribute('data-rv')) el.setAttribute('data-rv', ''); });
    var els = all('[data-rv]');
    els.forEach(function (el) { var sib = el.parentElement ? [].indexOf.call(el.parentElement.children, el) : 0; el.style.setProperty('--d', sib % 4); });
    document.documentElement.classList.add('rv-on');
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        var el = e.target; el.classList.add('in'); io.unobserve(el);
        setTimeout(function () { el.removeAttribute('data-rv'); el.classList.remove('in'); el.style.removeProperty('--d'); }, 1400);
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.08 });
    els.forEach(function (el) { io.observe(el); });
  }

  /* 5. sticky phone CTA: appears once the first screen is passed, hides at the closing section */
  var mc = document.querySelector('.mcta');
  if (mc) {
    var after = document.querySelector(mc.dataset.after), hideAt = document.querySelector(mc.dataset.hide), tk = 0;
    var upd = function () {
      tk = 0;
      var a = after ? after.getBoundingClientRect().bottom < 80 : scrollY > innerHeight;
      var h = hideAt ? hideAt.getBoundingClientRect().top < innerHeight - 40 : false;
      var typing = document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
      mc.classList.toggle('on', a && !h && !typing);
    };
    addEventListener('scroll', function () { if (!tk) tk = requestAnimationFrame(upd); }, { passive: true });
    addEventListener('focusin', upd); addEventListener('focusout', function () { setTimeout(upd, 50); });
    upd();
  }

  /* 7. team chat: livechat.js loads after the page is idle (or on first tap of a "Chat" button).
        Phones get a full-screen sheet sized to the visible viewport, so the input stays above the keyboard. */
  var chatState = 0, wantChat = false;
  function loadChat() {
    if (chatState) return; chatState = 1;
    var s = document.createElement('script'); s.src = '/js/livechat.js'; s.async = true;
    s.onload = function () { chatState = 2; wireChat(); if (wantChat && window.jwChat) window.jwChat.open(); };
    document.body.appendChild(s);
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('[data-chat]');
    if (!t || window.jwChat) return;                 /* once loaded, livechat.js handles these itself */
    e.preventDefault(); wantChat = true; loadChat();
  });
  function wireChat() {
    var pan = document.querySelector('.lc'); if (!pan) return;
    var vv = window.visualViewport, phone = matchMedia('(max-width: 899px)');
    var fitVV = function () {
      if (!vv || !phone.matches) { pan.style.removeProperty('--vvh'); pan.style.removeProperty('--vvt'); return; }
      pan.style.setProperty('--vvh', vv.height + 'px'); pan.style.setProperty('--vvt', vv.offsetTop + 'px');
    };
    var sync = function () {
      var open = !pan.hidden;
      document.documentElement.classList.toggle('lc-lock', open && phone.matches);
      if (open) fitVV();
    };
    if (vv) { vv.addEventListener('resize', function () { if (!pan.hidden) fitVV(); }); vv.addEventListener('scroll', function () { if (!pan.hidden) fitVV(); }); }
    new MutationObserver(sync).observe(pan, { attributes: true, attributeFilter: ['hidden'] });
    addEventListener('keydown', function (e) { if (e.key === 'Escape' && !pan.hidden) { var x = pan.querySelector('.lc-x'); x && x.click(); } });
    sync();
  }
  var idleLoad = function () { (window.requestIdleCallback ? function (f) { requestIdleCallback(f, { timeout: 4000 }); } : function (f) { setTimeout(f, 1500); })(loadChat); };
  document.readyState === 'complete' ? idleLoad() : addEventListener('load', idleLoad);

  /* 6. live preview card */
  var C = window.JW_OCC, gift = $('gift'), input = $('nm');
  if (!C || !gift || !input) return;
  var input2 = $('nm2'), nameEl = $('kname'), stage = $('stage'), go = $('go'), goTxt = $('goTxt'), cta = $('cta'), prog = $('prog'), live = $('live'), note = $('honest');
  var NOTE = note.textContent, occ = 'bday', shown = '', touched = false;
  var clean = function (s) { return (s || '').replace(/[<>{}\[\]\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24); };
  var currentName = function () { return C.display(occ, clean(input.value), clean(input2 && input2.value)); };

  /* size the name so it always fits on one line */
  function fitFor(text) {
    var w = stage.clientWidth - 48, len = Math.max(3, Array.from(text).length);
    var fs = Math.max(30, Math.min(innerWidth >= 980 ? 112 : 76, w / (len * 0.46)));
    var keep = nameEl.textContent, swap = keep !== text; if (swap) nameEl.textContent = text; /* untouched text node = no extra paint (LCP) */
    nameEl.style.setProperty('--fs', fs.toFixed(1) + 'px');
    for (var k = 0; k < 14 && nameEl.scrollWidth > nameEl.clientWidth + 1 && fs > 30; k++) { fs *= 0.92; nameEl.style.setProperty('--fs', fs.toFixed(1) + 'px'); }
    if (swap) nameEl.textContent = keep;
  }

  /* typewriter: deletes back to the shared start, then types the rest */
  var tw = 0;
  function typeTo(target, done) {
    clearTimeout(tw);
    fitFor(target);
    nameEl.classList.add('caret');
    var step = function () {
      var cur = Array.from(nameEl.textContent), tgt = Array.from(target), i = 0;
      while (i < cur.length && i < tgt.length && cur[i] === tgt[i]) i++;
      if (cur.length > i) { nameEl.textContent = cur.slice(0, -1).join(''); tw = setTimeout(step, 45); }
      else if (cur.length < tgt.length) { nameEl.textContent = tgt.slice(0, cur.length + 1).join(''); tw = setTimeout(step, 85 + Math.random() * 50); }
      else { if (!touched || document.activeElement !== input) nameEl.classList.remove('caret'); done && done(); }
    };
    step();
  }

  function paint() {
    var n = currentName(), T = C.list[occ];
    if (n !== shown) {
      var grow = (shown && n.indexOf(shown) === 0 && touched) || !booted;
      shown = n;
      clearTimeout(tw); clearTimeout(cyc);
      fitFor(n); if (nameEl.textContent !== n) nameEl.textContent = n;
      if (!still && !grow) { nameEl.classList.remove('swap'); void nameEl.offsetWidth; nameEl.classList.add('swap'); }
    }
    var gl = $('greet'), kl = $('kline'), ln = T.line(clean(input.value) || T.def1, clean(input2 && input2.value) || (T.joint ? T.def2 : ''));
    if (gl.textContent !== T.greet) gl.textContent = T.greet;
    if (kl.textContent !== ln) kl.textContent = ln;
    var usd = window.jwCurrency && window.jwCurrency.cur === 'usd';
    if (!usd) cta.href = '/preview-v2/order/?naam=' + encodeURIComponent(clean(input.value)) + (input2 && clean(input2.value) ? '&naam2=' + encodeURIComponent(clean(input2.value)) : '') + '&occ=' + occ;
  }

  /* example names type themselves until the visitor starts typing (one-name occasions only) */
  var EX = { bday: ['Riya', 'Papa', 'Dadi', 'Kabir', 'Ananya'], kids: ['Myra', 'Vihaan', 'Gudiya'], bhajan: ['Sharma Parivar', 'Maa'] };
  var cyc = 0, ci = 0, heroSeen = true;
  if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { heroSeen = es[0].isIntersecting; if (heroSeen) cycle(); }).observe(stage);
  function cycle() {
    clearTimeout(cyc);
    if (still || touched || !heroSeen || document.hidden || !a.paused) return;
    var list = EX[occ], T = C.list[occ];
    if (!list || T.names !== 1) return;
    cyc = setTimeout(function () {
      if (touched || !a.paused) return;
      ci = (ci + 1) % list.length;
      var nm = list[ci];
      typeTo(nm, function () { shown = nm; $('kline').textContent = T.line(nm, ''); cycle(); });
    }, 2400);
  }
  document.addEventListener('visibilitychange', cycle);

  /* chips from the shared occasion list (season-aware order, same as preview-v2) */
  var box = $('chips');
  box.innerHTML = '';
  C.order().forEach(function (k) {
    var b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.dataset.occ = k;
    b.textContent = C.list[k].label; b.setAttribute('aria-pressed', 'false'); box.appendChild(b);
  });
  var chips = all('.chip', box);
  function pick(k) {
    if (!C.list[k]) return; occ = k; ci = 0;
    chips.forEach(function (c) { c.setAttribute('aria-pressed', c.dataset.occ === k ? 'true' : 'false'); });
    var T = C.list[k];
    $('l1').textContent = T.names === 2 ? T.n1 : 'Who is the song for?';
    input.placeholder = 'Type a name, ' + T.ph1.charAt(0).toLowerCase() + T.ph1.slice(1);
    if (input2) { $('n2wrap').hidden = T.names !== 2; $('l2').textContent = (T.n2 || '') + (T.opt2 ? ' (optional)' : ''); input2.placeholder = T.ph2 || ''; }
    shown = ''; paint();
    if (!a.paused) start(); else cycle();
  }
  chips.forEach(function (c) { c.addEventListener('click', function () { pick(c.dataset.occ); }); });
  var t0 = 0;
  [input, input2].forEach(function (el) {
    if (!el) return;
    el.addEventListener('input', function () { touched = true; clearTimeout(cyc); clearTimeout(tw); input.classList.remove('need'); clearTimeout(t0); t0 = setTimeout(paint, 60); });
    el.addEventListener('focus', function () { clearTimeout(cyc); if (touched) nameEl.classList.add('caret'); });
    el.addEventListener('blur', function () { nameEl.classList.remove('caret'); });
    el.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); toggle(); } });
  });
  /* "Make one →", the closing button and the phone CTA bring the visitor back to the card */
  function toCard(k) {
    if (k) pick(k);
    $('make').scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
    setTimeout(function () { input.focus({ preventScroll: true }); }, still ? 0 : 550);
  }
  all('a.more[data-occ]').forEach(function (l) { l.addEventListener('click', function (e) { e.preventDefault(); toCard(l.dataset.occ); }); });
  all('#endGo, [data-tocard]').forEach(function (l) { l.addEventListener('click', function (e) { e.preventDefault(); toCard(); }); });

  /* audio + analyser (drives the ring, the name pulse and the card's glow) */
  var a = new Audio(); a.preload = 'none';
  var ac = null, an = null, bins = null;
  function hook() {
    if (ac) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      ac = new AC(); var s = ac.createMediaElementSource(a);
      an = ac.createAnalyser(); an.fftSize = 256; an.smoothingTimeConstant = 0.78;
      s.connect(an); an.connect(ac.destination); bins = new Uint8Array(an.frequencyBinCount);
    } catch (e) { an = null; }
  }
  function state(s) {
    gift.dataset.state = s;
    goTxt.textContent = s === 'playing' ? 'Pause' : (s === 'loading' ? 'Loading…' : 'Play free preview');
    var ip = go.querySelector('path'); if (ip) ip.setAttribute('d', s === 'playing' ? 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z' : 'M8 5.5v13l11-6.5z');
    live.textContent = s === 'playing' ? 'Playing' : (s === 'loading' ? 'Loading' : 'Ready');
  }
  function start() {
    clearTimeout(cyc); clearTimeout(tw); nameEl.classList.remove('caret');
    shown = ''; paint(); hook();
    try { if (ac && ac.state === 'suspended') ac.resume(); } catch (e) {}
    var src = C.list[occ].src;
    if (a.dataset.src !== src) { a.src = src; a.dataset.src = src; } else { try { a.currentTime = 0; } catch (e) {} }
    window.jwSolo && window.jwSolo(a);
    state('loading'); gift.classList.remove('done');
    var p = a.play(); if (p && p.catch) p.catch(function () { state('idle'); note.textContent = 'It did not play. Tap once more.'; });
    try { window.track && window.track('global_preview_play', { occasion: occ }); } catch (e) {}
  }
  function toggle() {
    if (!a.paused) { a.pause(); return; }
    if (!clean(input.value)) { input.classList.remove('need'); void input.offsetWidth; input.classList.add('need'); input.focus(); note.textContent = 'Type a name first, then hear the preview.'; return; }
    note.textContent = NOTE; start();
  }
  go.addEventListener('click', toggle);
  a.addEventListener('playing', function () { state('playing'); loop(); });
  a.addEventListener('pause', function () { state('idle'); });
  a.addEventListener('ended', function () { state('idle'); gift.classList.add('done'); note.textContent = 'Love it? Now we make the real one, with ' + currentName() + "'s name."; });
  a.addEventListener('timeupdate', function () { if (a.duration) prog.style.width = (a.currentTime / a.duration * 100).toFixed(2) + '%'; });

  /* the ring: 120 thin bars around the name, mirrored so it stays balanced.
     Idle: drawn once, still. Playing: driven by the analyser at screen rate. */
  var cv = $('viz'), g = cv && cv.getContext && cv.getContext('2d'), W = 0, H = 0, DPR = 1;
  var N = 120, rot = 0, lvl = 0, raf = 0, idleShape = [];
  for (var q = 0; q < N; q++) idleShape.push(0.5 + 0.5 * Math.sin(q * 0.9) * Math.cos(q * 0.23));
  function size() {
    if (!g) return;
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = stage.clientWidth; H = stage.clientHeight;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    draw(null, 0);
  }
  function draw(data, energy) {
    if (!g || !W) return;
    g.clearRect(0, 0, W, H);
    var cx = W / 2, cy = H * 0.47, R = Math.min(W * 0.36, H * 0.36) * (1 + energy * 0.06);
    var maxLen = Math.min(W, H) * 0.16;
    g.lineCap = 'round';
    for (var i = 0; i < N; i++) {
      var m = i < N / 2 ? i : N - 1 - i;                     /* mirror */
      var v = data ? data[2 + Math.floor(m * 0.9)] / 255 : idleShape[i] * 0.16;
      v = Math.pow(v, 1.4);
      var ang = (i / N) * Math.PI * 2 + rot - Math.PI / 2;
      var cs = Math.cos(ang), sn = Math.sin(ang), len = 3 + v * maxLen;
      g.strokeStyle = data ? 'rgba(' + (200 + v * 55 | 0) + ',' + (190 + v * 40 | 0) + ',255,' + (0.16 + v * 0.7).toFixed(3) + ')' : 'rgba(255,255,255,.10)';
      g.lineWidth = data ? 2 : 1.5;
      g.beginPath(); g.moveTo(cx + cs * R, cy + sn * R); g.lineTo(cx + cs * (R + len), cy + sn * (R + len)); g.stroke();
    }
    /* thin base circle + song progress arc in the accent */
    g.lineWidth = 1; g.strokeStyle = 'rgba(255,255,255,.07)';
    g.beginPath(); g.arc(cx, cy, R - 8, 0, Math.PI * 2); g.stroke();
    if (data && a.duration) {
      g.lineWidth = 2; g.strokeStyle = 'rgba(169,139,255,.9)';
      g.beginPath(); g.arc(cx, cy, R - 8, -Math.PI / 2, -Math.PI / 2 + (a.currentTime / a.duration) * Math.PI * 2); g.stroke();
    }
  }
  /* the wave: 24 bars under the name, driven by the same analyser (kept exactly as the founder asked) */
  var eq = $('eq'), bars = [];
  if (eq) for (var bi = 0; bi < 24; bi++) { var bb = document.createElement('i'); eq.appendChild(bb); bars.push(bb); }
  function wave(t, data, playing) {
    if (!bars.length) return;
    if (playing && data) for (var j = 0; j < bars.length; j++) bars[j].style.transform = 'scaleY(' + Math.max(0.08, (data[2 + 2 * j] + data[3 + 2 * j]) / 510).toFixed(3) + ')';
    else if (playing) for (var q2 = 0; q2 < bars.length; q2++) bars[q2].style.transform = 'scaleY(' + (0.3 + 0.3 * Math.sin(t / 160 + q2)).toFixed(3) + ')';
    else bars.forEach(function (x) { x.style.transform = ''; });
  }
  function loop() {
    if (raf) return;
    var tick = function (t) {
      raf = 0;
      var playing = !a.paused && !a.ended, e = 0, data = null;
      if (playing && an) {
        an.getByteFrequencyData(bins); data = bins;
        for (var k = 2; k < 14; k++) e += bins[k]; e /= 12 * 255;
      } else if (playing) { /* no analyser (very old browser): gentle synthetic pulse, ring stays still */
        e = 0.35 + 0.15 * Math.sin(t / 220);
      }
      lvl += (e - lvl) * 0.22;
      if (!still) rot += 0.0016 + lvl * 0.004;
      draw(still ? null : data, still ? 0 : lvl);
      wave(t, data, playing);
      gift.style.setProperty('--beat', still ? '0' : Math.max(0, Math.min(1, lvl)).toFixed(3));
      if (playing) raf = requestAnimationFrame(tick);
      else { gift.style.setProperty('--beat', '0'); lvl = 0; draw(null, 0); wave(0, null, false); cycle(); }
    };
    raf = requestAnimationFrame(tick);
  }

  var rz = 0;
  addEventListener('resize', function () { clearTimeout(rz); rz = setTimeout(function () { fitFor(nameEl.textContent || shown); size(); }, 120); });
  try { document.fonts && document.fonts.ready.then(function () { fitFor(nameEl.textContent); }); } catch (e) {}
  var booted = false;
  pick('bday'); booted = true;
  /* the ring is decoration: draw it after first paint so it never competes with the headline */
  (window.requestIdleCallback || function (f) { setTimeout(f, 200); })(size);
})();
