/* JHOOMWAVE order (preview-v2): occasion-aware 2-step order → sends to the Office as a 'song_order' enquiry
   (Supabase RPC submit_enquiry via /js/enquiry.js). Templates come from /preview-v2/occasions.js
   (names needed, labels, relations, hints, default voice). No payment here: free preview first, payment link later. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var C = window.JW_OCC; if (!C) return;
  var TIER = { naam: ['Name song', 99], kahani: ['Story song', 249], premium: ['Premium', 499] };
  var clean = function (s, n) { return (s || '').replace(/[<>{}\[\]\\]/g, '').replace(/[ \t]+/g, ' ').trim().slice(0, n || 60); };
  var q = new URLSearchParams(location.search);
  var st = { occ: C.list[q.get('occ')] ? q.get('occ') : 'bday', tier: TIER[q.get('tier')] ? q.get('tier') : 'naam' };
  var nm = $('nm'), nm2 = $('nm2'), story = $('story');
  nm.value = clean(q.get('naam'), 40); nm2.value = clean(q.get('naam2'), 40);
  var T = function () { return C.list[st.occ]; };
  var selfIsName2 = function () { return /^Your name/.test(T().n2 || ''); }; /* Valentine's / siblings: second name is the sender */

  function inr(n) { return '<span data-inr="' + n + '">₹' + n + '</span>'; }
  function from() { return selfIsName2() ? clean(nm2.value, 40) : clean($('from').value, 40); }
  function paint() {
    var t = T(), a = clean(nm.value, 40), b = clean(nm2.value, 40);
    $('pOcc').textContent = t.greet;
    var shown = (a || (t.joint && b)) ? C.display(st.occ, a || t.def1, b) : '';
    $('pName').textContent = shown || (t.joint ? 'Both names' : 'Their name');
    $('pName').classList.toggle('empty', !shown);
    var rel = $('rel').value, f = from();
    $('pFrom').textContent = f ? 'With love, from ' + f + (rel ? ' (' + rel.toLowerCase() + ')' : '') : (rel ? 'With love, from their ' + rel.toLowerCase() : 'With love, from you');
    var sum = [$('lang').value + ' · ' + $('voice').value];
    var s = clean(story.value, 600); if (s) sum.push('“' + (s.length > 70 ? s.slice(0, 70) + '…' : s) + '”');
    $('pSum').innerHTML = ''; sum.forEach(function (x) { var li = document.createElement('li'); li.textContent = x; $('pSum').appendChild(li); });
    $('pTier').textContent = TIER[st.tier][0]; $('pPrice').innerHTML = inr(TIER[st.tier][1]);
    if (window.jwCurrency && window.jwCurrency.apply) try { window.jwCurrency.apply(); } catch (e) {}
  }

  /* apply an occasion template to the form */
  function useOcc(k, first) {
    st.occ = k; var t = T();
    [].slice.call($('occ').children).forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.occ === k ? 'true' : 'false'); });
    $('l1').textContent = t.n1; nm.placeholder = t.ph1;
    $('n2wrap').hidden = t.names !== 2;
    $('l2').textContent = (t.n2 || '') + (t.opt2 ? ' (optional)' : ''); nm2.placeholder = t.ph2 || '';
    $('from').closest('label').hidden = selfIsName2();
    var rel = $('rel'), keep = rel.value; rel.innerHTML = '<option value="">Choose</option>';
    t.rel.concat(['Other']).forEach(function (r) { var o = document.createElement('option'); o.textContent = r; rel.appendChild(o); });
    if (t.rel.indexOf(keep) >= 0) rel.value = keep;
    var h = $('hints'); h.innerHTML = '';
    t.hints.forEach(function (x) { var b = document.createElement('button'); b.type = 'button'; b.dataset.h = x; b.textContent = '+ ' + x.replace(/[:(].*$/, '').trim(); h.appendChild(b); });
    story.placeholder = t.story;
    if (!first || !q.get('voice')) $('voice').value = t.voice;
    paint();
  }
  var up = C.upcoming();
  C.order().forEach(function (k) {
    var b = document.createElement('button'); b.type = 'button'; b.className = 'v2-chip'; b.dataset.occ = k; b.textContent = C.list[k].label;
    if (up && up.key === k) { b.classList.add('soon'); b.title = up.badge; }
    b.addEventListener('click', function () { useOcc(k); }); $('occ').appendChild(b);
  });
  $('occ').classList.add('many');
  if (up) { $('up').textContent = up.badge; $('up').hidden = false; }

  [].slice.call($('tiers').querySelectorAll('[data-tier]')).forEach(function (b) {
    b.setAttribute('aria-checked', b.dataset.tier === st.tier ? 'true' : 'false');
    b.addEventListener('click', function () {
      st.tier = b.dataset.tier;
      [].slice.call($('tiers').querySelectorAll('[data-tier]')).forEach(function (x) { x.setAttribute('aria-checked', x === b ? 'true' : 'false'); });
      paint();
    });
  });
  ['nm', 'nm2', 'rel', 'from', 'story', 'lang', 'voice'].forEach(function (id) { $(id).addEventListener('input', paint); $(id).addEventListener('change', paint); });
  $('hints').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var v = story.value.trim(); story.value = (v ? v + ' · ' : '') + b.dataset.h; story.focus();
    story.setSelectionRange(story.value.length, story.value.length); paint();
  });
  try { $('when').min = new Date().toISOString().slice(0, 10); } catch (e) {}

  function show(id) {
    ['f1', 'f2', 'f3', 'fx'].forEach(function (k) { $(k).hidden = k !== id; });
    $('s1').classList.toggle('on', id === 'f1'); $('s2').classList.toggle('on', id === 'f2'); $('s3').classList.toggle('on', id === 'f3');
    var h = $(id).querySelector('h1'); window.scrollTo({ top: 0, behavior: 'smooth' });
    if (h) { h.setAttribute('tabindex', '-1'); setTimeout(function () { h.focus({ preventScroll: true }); }, 50); }
  }
  $('f1').addEventListener('submit', function (e) {
    e.preventDefault(); var t = T();
    if (clean(nm.value, 40).length < 2) { $('e1').textContent = 'Please type ' + t.n1.toLowerCase().replace(/ \(.*$/, '') + '.'; nm.focus(); return; }
    if (t.names === 2 && !t.opt2 && clean(nm2.value, 40).length < 2) { $('e1').textContent = 'Please type ' + t.n2.toLowerCase().replace(/ \(.*$/, '') + ' too.'; nm2.focus(); return; }
    $('e1').textContent = ''; show('f2');
    try { track('order_step2', { occasion: st.occ, tier: st.tier }); } catch (x) {}
  });
  $('back').addEventListener('click', function () { show('f1'); });

  var code = 'JW-' + Date.now().toString(36).slice(-5).toUpperCase();
  function names() { var t = T(), a = clean(nm.value, 40), b = clean(nm2.value, 40); return t.names === 2 && !selfIsName2() && b ? a + ' / ' + t.n2 + ': ' + b : a; }
  function message() {
    var t = T(), w = $('when').value;
    return ['Song order ' + code + ' (website preview-v2)',
      'Occasion: ' + t.label + ' (' + t.greet + ')',
      'For: ' + names(),
      'From: ' + (from() || '-') + ($('rel').value ? ' (' + $('rel').value + ')' : ''),
      'Type: ' + TIER[st.tier][0] + ' (₹' + TIER[st.tier][1] + ')',
      'Language: ' + $('lang').value + ' · Voice: ' + $('voice').value,
      'Needed by: ' + (w || '-'),
      'Story: ' + (clean(story.value, 600) || '-')].join('\n');
  }
  $('f2').addEventListener('submit', async function (e) {
    e.preventDefault();
    var raw = $('wa').value.replace(/[^\d+]/g, ''), num = raw.replace(/^\+?91/, '');
    if (!/^[6-9]\d{9}$/.test(num) && !/^\+\d{8,15}$/.test(raw)) { $('e2').textContent = 'Please enter a valid WhatsApp number (10 digits, or with + country code).'; $('wa').focus(); return; }
    if (!$('ok').checked) { $('e2').textContent = 'Please tick the box so we can send you the preview.'; return; }
    $('e2').textContent = ''; var btn = $('send'); btn.disabled = true; btn.textContent = 'Sending…';
    var contact = raw.charAt(0) === '+' ? raw : '+91 ' + num, r = { ok: false };
    try {
      r = await window.jwSendEnquiry({ kind: 'song_order', name: from() || ('For ' + clean(nm.value, 40)), contact: contact,
        message: message(), consent: true, trap: $('web').value });
    } catch (x) { r = { ok: false }; }
    btn.disabled = false; btn.textContent = 'Send my order ✓';
    if (r.ok) {
      $('dName').textContent = C.display(st.occ, clean(nm.value, 40), clean(nm2.value, 40)) + "'s";
      $('dCode').textContent = code; show('f3');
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
  useOcc(st.occ, true);
  if (!nm.value) nm.focus({ preventScroll: true });
})();
