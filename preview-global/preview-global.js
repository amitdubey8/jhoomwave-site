/* JHOOMWAVE · global premium preview. No libraries.
   1. mobile menu  2. live preview card (name + occasion → plays a real JHOOMWAVE style sample)
   3. calm play-button labels for the shared player  4. scroll reveal (off with reduced motion)
   Honest by design: the preview plays an existing sample for the occasion; the real song is made later with the name. */
(function () {
  'use strict';
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $ = function (id) { return document.getElementById(id); };

  /* 1. mobile menu */
  var bg = document.querySelector('.gn-burger'), sheet = $('gnSheet');
  if (bg && sheet) {
    var set = function (open) { bg.setAttribute('aria-expanded', open ? 'true' : 'false'); sheet.hidden = !open; document.body.style.overflow = open ? 'hidden' : ''; };
    bg.addEventListener('click', function () { set(sheet.hidden); });
    sheet.addEventListener('click', function (e) { if (e.target.closest('a')) set(false); });
    addEventListener('keydown', function (e) { if (e.key === 'Escape' && !sheet.hidden) { set(false); bg.focus(); } });
  }

  /* 3. the shared player writes "⏸ Pause" into buttons; keep our quiet labels (icon comes from CSS) */
  [].slice.call(document.querySelectorAll('.pb[data-src]')).forEach(function (b) {
    var base = b.textContent.trim();
    new MutationObserver(function () {
      var want = b.getAttribute('aria-pressed') === 'true' ? 'Pause' : base;
      if (b.textContent !== want) b.textContent = want;
    }).observe(b, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['aria-pressed'] });
  });

  /* 4. reveal */
  if (!still && 'IntersectionObserver' in window) {
    var els = [].slice.call(document.querySelectorAll('[data-rv]'));
    els.forEach(function (el) { var sib = el.parentElement ? [].indexOf.call(el.parentElement.children, el) : 0; el.style.setProperty('--d', sib % 4); });
    document.documentElement.classList.add('rv-on');
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }); }, { rootMargin: '0px 0px -6% 0px', threshold: 0.1 });
    els.forEach(function (el) { io.observe(el); });
  }

  /* 2. live preview card */
  var C = window.JW_OCC, gift = $('gift'), input = $('nm');
  if (!C || !gift || !input) return;
  var input2 = $('nm2'), nameEl = $('kname'), stage = $('stage'), go = $('go'), goTxt = $('goTxt'), cta = $('cta'), prog = $('prog'), live = $('live'), note = $('honest');
  var NOTE = note.textContent, occ = 'bday', shown = '';
  var clean = function (s) { return (s || '').replace(/[<>{}\[\]\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24); };
  var currentName = function () { return C.display(occ, clean(input.value), clean(input2 && input2.value)); };

  function fit() {
    var w = stage.clientWidth - 48, n = nameEl.textContent, len = Math.max(3, Array.from(n).length);
    var fs = Math.max(28, Math.min(innerWidth >= 980 ? 92 : 68, w / (len * 0.48)));
    nameEl.style.setProperty('--fs', fs.toFixed(1) + 'px');
    for (var k = 0; k < 12 && nameEl.scrollWidth > nameEl.clientWidth + 1 && fs > 28; k++) { fs *= 0.92; nameEl.style.setProperty('--fs', fs.toFixed(1) + 'px'); }
  }
  function paint() {
    var n = currentName(), T = C.list[occ];
    if (n !== shown) {
      shown = n; nameEl.textContent = n;
      if (!still) { nameEl.classList.remove('swap'); void nameEl.offsetWidth; nameEl.classList.add('swap'); }
      fit();
    }
    $('greet').textContent = T.greet;
    $('kline').textContent = T.line(clean(input.value) || T.def1, clean(input2 && input2.value) || (T.joint ? T.def2 : ''));
    var usd = window.jwCurrency && window.jwCurrency.cur === 'usd';
    if (!usd) cta.href = '/preview-v2/order/?naam=' + encodeURIComponent(clean(input.value)) + (input2 && clean(input2.value) ? '&naam2=' + encodeURIComponent(clean(input2.value)) : '') + '&occ=' + occ;
  }

  /* chips from the shared occasion list (season-aware order, same as preview-v2) */
  var box = $('chips');
  box.innerHTML = '';
  C.order().forEach(function (k) {
    var b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.dataset.occ = k;
    b.textContent = C.list[k].label; b.setAttribute('aria-pressed', 'false'); box.appendChild(b);
  });
  var chips = [].slice.call(box.querySelectorAll('.chip'));
  function pick(k) {
    if (!C.list[k]) return; occ = k;
    chips.forEach(function (c) { c.setAttribute('aria-pressed', c.dataset.occ === k ? 'true' : 'false'); });
    var T = C.list[k];
    $('l1').textContent = T.names === 2 ? T.n1 : 'Who is the song for?';
    input.placeholder = 'Type a name, ' + T.ph1.charAt(0).toLowerCase() + T.ph1.slice(1);
    if (input2) { $('n2wrap').hidden = T.names !== 2; $('l2').textContent = (T.n2 || '') + (T.opt2 ? ' (optional)' : ''); input2.placeholder = T.ph2 || ''; }
    shown = ''; paint();
    if (!a.paused) start();
  }
  chips.forEach(function (c) { c.addEventListener('click', function () { pick(c.dataset.occ); }); });
  var t0 = 0;
  [input, input2].forEach(function (el) {
    if (!el) return;
    el.addEventListener('input', function () { input.classList.remove('need'); clearTimeout(t0); t0 = setTimeout(paint, 120); });
    el.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); toggle(); } });
  });
  /* "Make one →" in occasion cards and the closing button bring the visitor back to the card */
  function toCard(k) {
    if (k) pick(k);
    $('make').scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
    setTimeout(function () { input.focus({ preventScroll: true }); }, still ? 0 : 500);
  }
  [].slice.call(document.querySelectorAll('a.more[data-occ]')).forEach(function (l) { l.addEventListener('click', function (e) { e.preventDefault(); toCard(l.dataset.occ); }); });
  var endGo = $('endGo'); if (endGo) endGo.addEventListener('click', function (e) { e.preventDefault(); toCard(); });

  /* audio + analyser (drives the equaliser and the card's glow) */
  var a = new Audio(); a.preload = 'none';
  var ac = null, an = null, bins = null;
  function hook() {
    if (ac) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      ac = new AC(); var s = ac.createMediaElementSource(a);
      an = ac.createAnalyser(); an.fftSize = 128; an.smoothingTimeConstant = 0.75;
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
    paint(); hook();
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

  var eq = $('eq'), bars = [];
  for (var i = 0; i < 24; i++) { var b = document.createElement('i'); eq.appendChild(b); bars.push(b); }
  var lvl = 0, raf = 0;
  function loop() {
    if (raf) return;
    var tick = function (t) {
      raf = 0;
      var playing = !a.paused && !a.ended, e = 0;
      if (playing && an) {
        an.getByteFrequencyData(bins);
        for (var k = 1; k < 12; k++) e += bins[k]; e /= 11 * 255;
        for (var j = 0; j < bars.length; j++) bars[j].style.transform = 'scaleY(' + Math.max(0.08, bins[1 + j] / 255).toFixed(3) + ')';
      } else if (playing) {
        e = 0.4 + 0.2 * Math.sin(t / 200);
        for (var q = 0; q < bars.length; q++) bars[q].style.transform = 'scaleY(' + (0.3 + 0.3 * Math.sin(t / 160 + q)).toFixed(3) + ')';
      }
      lvl += (e - lvl) * 0.2;
      gift.style.setProperty('--beat', still ? '0' : Math.max(0, Math.min(1, lvl)).toFixed(3));
      if (playing) raf = requestAnimationFrame(tick);
      else { bars.forEach(function (x) { x.style.transform = ''; }); gift.style.setProperty('--beat', '0'); }
    };
    raf = requestAnimationFrame(tick);
  }

  addEventListener('resize', fit);
  try { document.fonts && document.fonts.ready.then(fit); } catch (e) {}
  pick('bday');
})();
