/* JHOOMWAVE order (preview-v2): 2 steps → sends the order to the Office as a 'song_order' enquiry
   (Supabase RPC submit_enquiry via /js/enquiry.js). No payment here: free preview first, payment link later. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var OCC = { bday: '🎂 Happy Birthday', anniv: '💕 Happy Anniversary', shaadi: '💍 Shaadi Mubarak', bhajan: '🙏 A family bhajan', kids: '🧸 For a little one', other: '✨ A special day' };
  var OCC_TXT = { bday: 'Birthday', anniv: 'Anniversary', shaadi: 'Shaadi', bhajan: 'Bhajan', kids: 'Kids song', other: 'Other' };
  var TIER = { naam: ['Name song', 99], kahani: ['Story song', 249], premium: ['Premium', 499] };
  var clean = function (s, n) { return (s || '').replace(/[<>{}\[\]\\]/g, '').replace(/[ \t]+/g, ' ').trim().slice(0, n || 60); };
  var q = new URLSearchParams(location.search);
  var st = { occ: OCC[q.get('occ')] ? q.get('occ') : 'bday', tier: TIER[q.get('tier')] ? q.get('tier') : 'naam' };
  var nm = $('nm'), story = $('story');
  nm.value = clean(q.get('naam'), 40);

  function inr(n) { return '<span data-inr="' + n + '">₹' + n + '</span>'; }
  function paint() {
    var n = clean(nm.value, 40);
    $('pOcc').textContent = OCC[st.occ];
    $('pName').textContent = n || 'Their name';
    $('pName').classList.toggle('empty', !n);
    var rel = $('rel').value, from = clean($('from').value, 40);
    $('pFrom').textContent = from ? 'With love, from ' + from + (rel ? ' (' + rel.toLowerCase() + ')' : '') : (rel ? 'With love, from their ' + rel.toLowerCase() : 'With love, from you');
    var sum = [$('lang').value + ' · ' + $('voice').value];
    var s = clean(story.value, 600); if (s) sum.push('“' + (s.length > 70 ? s.slice(0, 70) + '…' : s) + '”');
    $('pSum').innerHTML = ''; sum.forEach(function (x) { var li = document.createElement('li'); li.textContent = x; $('pSum').appendChild(li); });
    $('pTier').textContent = TIER[st.tier][0]; $('pPrice').innerHTML = inr(TIER[st.tier][1]);
    if (window.jwCurrency && window.jwCurrency.apply) try { window.jwCurrency.apply(); } catch (e) {}
  }
  function group(id, attr, key, aria) {
    [].slice.call($(id).querySelectorAll('[' + attr + ']')).forEach(function (b) {
      b.setAttribute(aria, b.getAttribute(attr) === st[key] ? 'true' : 'false');
      b.addEventListener('click', function () {
        st[key] = b.getAttribute(attr);
        [].slice.call($(id).querySelectorAll('[' + attr + ']')).forEach(function (x) { x.setAttribute(aria, x === b ? 'true' : 'false'); });
        paint();
      });
    });
  }
  group('occ', 'data-occ', 'occ', 'aria-pressed');
  group('tiers', 'data-tier', 'tier', 'aria-checked');
  ['nm', 'rel', 'from', 'story', 'lang', 'voice'].forEach(function (id) { $(id).addEventListener('input', paint); $(id).addEventListener('change', paint); });
  [].slice.call(document.querySelectorAll('.od-hints button')).forEach(function (b) {
    b.addEventListener('click', function () {
      var v = story.value.trim(); story.value = (v ? v + ' · ' : '') + b.dataset.h; story.focus();
      story.setSelectionRange(story.value.length, story.value.length); paint();
    });
  });
  try { var d = new Date(); $('when').min = d.toISOString().slice(0, 10); } catch (e) {}

  function show(id) {
    ['f1', 'f2', 'f3', 'fx'].forEach(function (k) { $(k).hidden = k !== id; });
    $('s1').classList.toggle('on', id === 'f1'); $('s2').classList.toggle('on', id === 'f2'); $('s3').classList.toggle('on', id === 'f3');
    var f = $(id); var h = f.querySelector('h1'); window.scrollTo({ top: 0, behavior: 'smooth' });
    if (h) { h.setAttribute('tabindex', '-1'); setTimeout(function () { h.focus({ preventScroll: true }); }, 50); }
  }
  $('f1').addEventListener('submit', function (e) {
    e.preventDefault();
    if (clean(nm.value, 40).length < 2) { $('e1').textContent = 'Type their name first 🙂'; nm.focus(); return; }
    $('e1').textContent = ''; show('f2');
    try { track('order_step2', { occasion: st.occ, tier: st.tier }); } catch (x) {}
  });
  $('back').addEventListener('click', function () { show('f1'); });

  var code = 'JW-' + Date.now().toString(36).slice(-5).toUpperCase();
  function message() {
    var w = $('when').value;
    return ['🎵 Song order ' + code + ' (website preview-v2)',
      'For: ' + clean(nm.value, 40),
      'Occasion: ' + OCC_TXT[st.occ],
      'From: ' + (clean($('from').value, 40) || '-') + ($('rel').value ? ' (' + $('rel').value + ')' : ''),
      'Type: ' + TIER[st.tier][0] + ' (₹' + TIER[st.tier][1] + ')',
      'Language: ' + $('lang').value + ' · Voice: ' + $('voice').value,
      'Needed by: ' + (w || '-'),
      'Story: ' + (clean(story.value, 600) || '-')].join('\n');
  }
  $('f2').addEventListener('submit', async function (e) {
    e.preventDefault();
    var raw = $('wa').value.replace(/[^\d+]/g, ''), num = raw.replace(/^\+?91/, '');
    if (!/^[6-9]\d{9}$/.test(num) && !/^\+\d{8,15}$/.test(raw)) { $('e2').textContent = 'Please enter a valid WhatsApp number (10 digits).'; $('wa').focus(); return; }
    if (!$('ok').checked) { $('e2').textContent = 'Please tick the box so we can send you the preview.'; return; }
    $('e2').textContent = ''; var btn = $('send'); btn.disabled = true; btn.textContent = 'Sending…';
    var contact = raw.charAt(0) === '+' ? raw : '+91 ' + num;
    var r = { ok: false };
    try {
      r = await window.jwSendEnquiry({ kind: 'song_order', name: clean($('from').value, 40) || ('For ' + clean(nm.value, 40)), contact: contact,
        message: message(), consent: true, trap: $('web').value });
    } catch (x) { r = { ok: false }; }
    btn.disabled = false; btn.textContent = 'Send my order ✓';
    if (r.ok) {
      $('dName').textContent = clean(nm.value, 40); $('dCode').textContent = code; show('f3');
      try { track('order_sent', { occasion: st.occ, tier: st.tier, value: TIER[st.tier][1], currency: 'INR' }); } catch (x) {}
    } else {
      $('xMsg').textContent = message() + '\nWhatsApp: ' + contact; show('fx');
      try { track('order_failed', { why: r.why || '' }); } catch (x) {}
    }
  });
  $('copy').addEventListener('click', function () {
    var t = $('xMsg').textContent;
    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { $('copy').textContent = 'Copied ✓'; }, function () {
      var r = document.createRange(); r.selectNodeContents($('xMsg')); var s = getSelection(); s.removeAllRanges(); s.addRange(r); $('copy').textContent = 'Selected, now copy it';
    });
  });
  paint();
  if (!nm.value) nm.focus({ preventScroll: true });
})();
