/* JHOOMWAVE Office app. Static page; all security is in the database (row-level security per role, 2FA required).
   This file only decides what to show. Every value from the database is shown with textContent (never as HTML). */
(function () {
  'use strict';
  // never run inside someone else's frame (clickjacking): GitHub Pages can't send the header, so check here
  if (window.top !== window.self) { document.documentElement.hidden = true; return; }
  const C = window.JW_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const VIEWS = ['v-login', 'v-mfa', 'v-denied', 'v-app'];
  const show = (v) => VIEWS.forEach((x) => { $(x).hidden = x !== v; });

  // tiny element builder: h('td', {class: 'x'}, 'text', child...)
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'style') e.style.cssText = v; // CSSOM: allowed by our CSP (a style attribute would be blocked)
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat()) if (k != null && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
    return e;
  }
  const fmtDate = (s) => (s ? new Date(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
  const inr = (n) => (n == null ? '—' : '₹' + Number(n).toLocaleString('en-IN'));
  let toastT = 0;
  function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3200); }
  function fail(err) { console.error(err); toast(err && err.message ? 'Not saved: ' + err.message : 'Something went wrong. Try again.'); }

  if (!C.supabaseUrl || !C.supabaseKey || !window.supabase) {
    show('v-login');
    $('login-msg').textContent = 'The Office is not connected to its database yet.';
    document.querySelectorAll('#f-email input, #f-email button').forEach((x) => { x.disabled = true; });
    return;
  }
  // session lives in this tab only: closing the tab signs you out
  const sb = window.supabase.createClient(C.supabaseUrl, C.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit', storage: window.sessionStorage },
  });
  window.__jwSb = sb; // for tests
  let ME = null;
  let factorId = null;

  // ---------------------------------------------------------------- sign in (email code)
  let email = '';
  $('f-email').addEventListener('submit', async (e) => {
    e.preventDefault();
    email = $('in-email').value.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { $('login-msg').textContent = 'Type a full email address.'; return; }
    $('b-send').disabled = true;
    await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname } }); // same answer either way: don't reveal who is on the team
    $('b-send').disabled = false;
    $('f-email').hidden = true; $('f-code').hidden = false; $('in-code').focus();
    $('login-msg').textContent = 'If this email is on the team, a sign-in email is on its way. Tap the link in it, or enter the 6-digit code below. Not in your inbox? Check spam.';
  });
  $('b-back').addEventListener('click', () => { $('f-code').hidden = true; $('f-email').hidden = false; $('login-msg').textContent = ''; });
  $('f-code').addEventListener('submit', async (e) => {
    e.preventDefault();
    const token = $('in-code').value.trim();
    const { error } = await sb.auth.verifyOtp({ email, token, type: 'email' });
    if (error) { $('login-msg').textContent = 'That code did not work or has expired. Send a new one.'; return; }
    $('in-code').value = '';
    afterLogin();
  });

  // ---------------------------------------------------------------- 2FA (authenticator app)
  async function afterLogin() {
    const { data: aal, error } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error) { show('v-login'); return; }
    if (aal.currentLevel === 'aal2') return loadMember();
    const { data: f } = await sb.auth.mfa.listFactors();
    const verified = ((f && f.totp) || []).find((x) => x.status === 'verified');
    show('v-mfa'); $('mfa-msg').textContent = '';
    if (verified) {
      factorId = verified.id; $('mfa-enroll').hidden = true; $('mfa-title').textContent = 'Two-step check';
    } else {
      for (const x of ((f && f.all) || []).filter((x) => x.status !== 'verified')) await sb.auth.mfa.unenroll({ factorId: x.id });
      const { data, error: e2 } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'JHOOMWAVE Office' });
      if (e2) { $('mfa-msg').textContent = 'Could not start 2-step setup. Reload and try again.'; return; }
      factorId = data.id; $('mfa-qr').src = data.totp.qr_code; $('mfa-secret').textContent = data.totp.secret;
      $('mfa-enroll').hidden = false; $('mfa-title').textContent = 'Set up 2-step login';
    }
    $('in-mfa').focus();
  }
  $('f-mfa').addEventListener('submit', async (e) => {
    e.preventDefault();
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId, code: $('in-mfa').value.trim() });
    $('in-mfa').value = '';
    if (error) { $('mfa-msg').textContent = 'Wrong code. Use the newest code in the app.'; return; }
    loadMember();
  });

  // ---------------------------------------------------------------- who am I
  async function loadMember() {
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return show('v-login');
    const { data, error } = await sb.from('members').select('*').eq('user_id', user.id).maybeSingle();
    if (error || !data || !data.active) return show('v-denied');
    ME = data;
    const meBox = document.querySelector('.top .me'); if (meBox && !meBox.querySelector('.radioplayer')) meBox.prepend(studioBtn());
    $('me-email').textContent = data.name || data.email; $('me-role').textContent = data.role;
    buildNav(); show('v-app'); route(); webchatBoot();
  }
  document.querySelectorAll('[data-signout]').forEach((b) => b.addEventListener('click', signOut));
  async function signOut(msg) {
    try { if (ME && availOn()) await sb.from('chat_presence').upsert({ user_id: ME.user_id, name: firstName(), available: false, seen_at: new Date().toISOString() }); } catch (e) {}
    await sb.auth.signOut(); ME = null; show('v-login');
    $('f-code').hidden = true; $('f-email').hidden = false;
    $('login-msg').textContent = typeof msg === 'string' ? msg : 'Signed out.';
  }

  // sign out after inactivity
  let lastAct = Date.now();
  ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((ev) => addEventListener(ev, () => { lastAct = Date.now(); }, { passive: true }));
  setInterval(() => { if (ME && !(availOn() && WC_ROLES.includes(ME.role)) && Date.now() - lastAct > (C.idleMinutes || 30) * 60000) signOut('Signed out after ' + (C.idleMinutes || 30) + ' minutes without activity.'); }, 30000);

  // ---------------------------------------------------------------- sections by role
  const ALL = ['owner', 'marketing', 'sales', 'support', 'viewer'];
  const ROUTES = {
    office: { label: '🏢 Office', roles: ALL, render: pageOffice },
    live: { label: '📹 Live cam', roles: ALL, render: pageLive },
    chat: { label: '💬 Team chat', roles: ALL, render: pageChat },
    meetings: { label: '📅 Meetings', roles: ALL, render: pageMeetings },
    tech: { label: '🛠️ Tech board', roles: ['owner', 'viewer'], render: pageTech },
    leads: { label: '💼 Leads', roles: ['owner', 'sales'], render: pageLeads },
    webchat: { label: '🟢 Website chat', roles: ['owner', 'support', 'sales'], render: pageWebChat },
    customers: { label: '👤 Customers', roles: ['owner', 'support', 'sales'], render: pageCustomers },
    enquiries: { label: '💬 Enquiries', roles: ['owner', 'support', 'sales'], render: pageEnquiries },
    orders: { label: '🎵 Orders', roles: ['owner', 'support'], render: pageOrders },
    social: { label: '📣 Social', roles: ['owner', 'marketing'], render: pageSocial },
    team: { label: '👥 Team', roles: ['owner'], render: pageTeam },
    audit: { label: '🧾 Audit', roles: ['owner'], render: pageAudit },
    vault: { label: '🗄️ Vault', roles: ['owner'], render: pageVault },
    council: { label: '🎼 Song Council', roles: ['owner'], render: pageCouncil },
  };
  // extra sections from separate files (office-week1.js sets window.JW_EXT.routes = {key: {label, roles, render(page, api)}})
  const EXT_API = { sb, h, toast, fail, fmtDate, inr, table, rerender: () => route() };
  for (const [k, r] of Object.entries((window.JW_EXT && window.JW_EXT.routes) || {})) if (!ROUTES[k]) ROUTES[k] = { label: r.label, roles: r.roles, render: (page) => r.render(page, EXT_API) };
  const allowed = (r) => ME && ROUTES[r] && ROUTES[r].roles.includes(ME.role);
  function buildNav() {
    const nav = $('nav'); nav.replaceChildren();
    for (const [k, r] of Object.entries(ROUTES)) if (allowed(k)) { const [ic, ...rest] = r.label.split(' '); nav.append(h('a', { href: '#' + k, 'data-r': k }, h('span', { class: 'ni', 'aria-hidden': 'true' }, ic), h('span', { class: 'nl' }, rest.join(' ')))); }
  }
  addEventListener('hashchange', route);
  async function route() {
    if (!ME) return;
    stopLive(); liveTimers.forEach((t) => (t && t.clear ? t.clear() : clearInterval(t))); liveTimers = [];
    let r = location.hash.slice(1);
    if (!allowed(r)) r = 'office';
    document.querySelectorAll('#nav a').forEach((a) => a.setAttribute('aria-current', a.getAttribute('data-r') === r ? 'page' : 'false'));
    const page = $('page'); page.replaceChildren(h('p', { class: 'mut' }, 'Loading…'));
    try { await ROUTES[r].render(page); } catch (e) { page.replaceChildren(h('p', { class: 'msg' }, 'Could not load this section.')); console.error(e); }
  }
  const rerender = () => route();

  // shared bits
  function statusSelect(value, options, onChange) {
    const s = h('select', { 'aria-label': 'Status' }, options.map((o) => h('option', { value: o, selected: o === value }, o.replace('_', ' '))));
    s.addEventListener('change', () => onChange(s.value));
    return s;
  }
  async function save(table, id, patch, key = 'id') {
    const { error } = await sb.from(table).update(patch).eq(key, id);
    if (error) fail(error); else toast('Saved');
    return !error;
  }
  function table(cols, rows, empty) {
    if (!rows.length) return h('div', { class: 'tw' }, h('p', { class: 'empty' }, empty));
    return h('div', { class: 'tw' }, h('table', {}, h('thead', {}, h('tr', {}, cols.map((c) => h('th', {}, c.t)))),
      h('tbody', {}, rows.map((r) => h('tr', {}, cols.map((c) => h('td', {}, c.v(r))))))));
  }
  function addForm(title, fields, onSubmit) {
    const f = h('form', { class: 'fgrid', novalidate: true });
    for (const fd of fields) {
      const id = 'add-' + fd.k;
      const input = fd.options ? h('select', { id }, fd.options.map((o) => h('option', { value: o }, o)))
        : fd.area ? h('textarea', { id, maxlength: fd.max || 2000 }) : h('input', { id, type: fd.type || 'text', maxlength: fd.max || 160, required: fd.req });
      f.append(h('div', { class: fd.area ? 'full' : '' }, h('label', { for: id }, fd.label), input));
    }
    f.append(h('div', { class: 'full' }, h('button', { class: 'btn', type: 'submit' }, 'Save')));
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = {}; for (const fd of fields) { const x = f.querySelector('#add-' + fd.k).value.trim(); if (x !== '') v[fd.k] = fd.type === 'number' ? Number(x) : x; }
      if (fields.some((fd) => fd.req && !v[fd.k])) return toast('Fill the required fields.');
      if (await onSubmit(v)) rerender();
    });
    return h('details', { class: 'add' }, h('summary', {}, title), f);
  }

  // ---------------------------------------------------------------- Office floor (studio vibe)
  const DESK = {
    ceo: ['🧭', '#7B2FF7', '#FF2E88'], cto: ['🛠️', '#00C2FF', '#7B2FF7'], music: ['🎵', '#FF2E88', '#FF8A00'],
    growth: ['📣', '#FF8A00', '#FFD23F'], sales: ['🤝', '#2EE59D', '#00C2FF'], finance: ['💰', '#FFD23F', '#2EE59D'],
    'global-us': ['🇺🇸', '#3D7BFF', '#FF2E88'], 'global-gcc': ['🇦🇪', '#00B894', '#FFD23F'], 'global-uk': ['🇬🇧', '#7B2FF7', '#00C2FF'],
    qa: ['🧪', '#2EE59D', '#7B2FF7'], design: ['🎨', '#FF2E88', '#7B2FF7'], engineer: ['💻', '#00C2FF', '#2EE59D'], data: ['📊', '#FFD23F', '#00C2FF'],
    'creator-jhoomi': ['💃', '#FF2E88', '#FFD23F'], 'creator-veer': ['🎧', '#7B2FF7', '#2EE59D'], 'creator-noor': ['🌙', '#3D7BFF', '#FF2E88'],
    'support-anaya': ['💬', '#2EE59D', '#FF8A00'], 'support-sam': ['🧰', '#00C2FF', '#FF8A00'],
    hr: ['🌸', '#FF2E88', '#2EE59D'], perf: ['🎯', '#FF8A00', '#7B2FF7'], seo: ['🔎', '#00C2FF', '#FFD23F'], community: ['🤳', '#FF2E88', '#00C2FF'], video: ['🎬', '#7B2FF7', '#FF8A00'],
    ops: ['📦', '#FF8A00', '#2EE59D'], trust: ['🛡️', '#3D7BFF', '#2EE59D'], product: ['🧭', '#00C2FF', '#FF2E88'], ideation: ['💡', '#FFD23F', '#7B2FF7'],
  };
  const TEAMS = ['Leadership', 'Product & ideas', 'Tech squad', 'Music studio', 'Marketing & creators', 'Sales & global', 'Support desk', 'Operations & trust', 'Finance', 'People & culture'];
  const monday = (d) => { const x = new Date(d); const k = (x.getDay() + 6) % 7; x.setDate(x.getDate() - k); return x.toISOString().slice(0, 10); };
  const MOOD = { working: '🎧 In the zone', waiting: '☕ Waiting on someone', blocked: '🚧 Blocked', planned: '🪑 Joining soon' };
  function ago(s) {
    if (!s) return ''; const m = Math.round((Date.now() - new Date(s).getTime()) / 60000);
    if (m < 1) return 'just now'; if (m < 60) return m + ' min ago'; const h = Math.round(m / 60); if (h < 24) return h + 'h ago';
    return new Date(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  }
  function nextHuddle() { // autopilot runs every hour at minute 19
    const n = new Date(), t = new Date(n); t.setUTCMinutes(19, 0, 0);
    while (t <= n) t.setUTCHours(t.getUTCHours() + 1);
    const m = Math.round((t - n) / 60000); return m >= 60 ? Math.floor(m / 60) + 'h ' + (m % 60) + 'm' : m + ' min';
  }
  function greet() { const h = Number(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' }));
    return h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; }
  function confetti(x, y) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const c = document.createElement('canvas'); c.id = 'confetti'; c.width = innerWidth; c.height = innerHeight; document.body.append(c);
    const g = c.getContext('2d'), cols = ['#7B2FF7', '#FF2E88', '#FF8A00', '#FFD23F', '#2EE59D', '#00C2FF'];
    const ps = Array.from({ length: 90 }, () => ({ x, y, vx: (Math.random() - .5) * 12, vy: -Math.random() * 12 - 4, r: Math.random() * 6 + 3, c: cols[Math.floor(Math.random() * cols.length)], a: Math.random() * 6 }));
    const t0 = performance.now();
    (function f(t) { g.clearRect(0, 0, c.width, c.height); for (const p of ps) { p.vy += .45; p.x += p.vx; p.y += p.vy; p.a += .2; g.save(); g.translate(p.x, p.y); g.rotate(p.a); g.fillStyle = p.c; g.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); g.restore(); }
      if (t - t0 < 1600) requestAnimationFrame(f); else c.remove(); })(t0);
  }
  // Virtual HQ: sea-facing rooftop studio, Bandra, Mumbai. Sunrise/sunset from the NOAA approximation (no network).
  const HQ = { lat: 19.0544, lon: 72.8213, tz: 'Asia/Kolkata' };
  function sunTimes(now) {
    const y = now.getUTCFullYear(), mo = now.getUTCMonth(), d = now.getUTCDate(), rad = Math.PI / 180;
    const day = Math.round((Date.UTC(y, mo, d) - Date.UTC(y, 0, 0)) / 864e5), g = 2 * Math.PI / 365 * (day - 1);
    const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
    const ha = Math.acos(Math.cos(90.833 * rad) / (Math.cos(HQ.lat * rad) * Math.cos(decl)) - Math.tan(HQ.lat * rad) * Math.tan(decl)) / rad;
    const base = Date.UTC(y, mo, d);
    return { rise: new Date(base + (720 - 4 * (HQ.lon + ha) - eqt) * 60000), set: new Date(base + (720 - 4 * (HQ.lon - ha) - eqt) * 60000) };
  }
  const tfmt = (dt, tz) => dt.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: tz || HQ.tz });
  function skyPhase(now) {
    // use the Mumbai calendar day, and compare plain milliseconds (Date + number would turn into text)
    const istDay = new Date(now.getTime() + 5.5 * 3600e3), { rise, set } = sunTimes(new Date(Date.UTC(istDay.getUTCFullYear(), istDay.getUTCMonth(), istDay.getUTCDate(), 12)));
    const t = now.getTime(), r = rise.getTime(), st = set.getTime(), m = 60000;
    if (t < r - 30 * m) return ['night', '🌙', 'Night shift under the stars', `sunrise ${tfmt(rise)}`];
    if (t > st + 40 * m) return ['night', '🌙', 'Night shift under the stars', `sunrise ${tfmt(new Date(r + 864e5))}`];
    if (t < r + 45 * m) return ['dawn', '🌅', 'Sunrise over the Arabian Sea', `sunset ${tfmt(set)}`];
    if (t > st - 60 * m) return ['golden', '🌇', 'Golden hour on the rooftop', `sunset ${tfmt(set)}`];
    return ['day', '☀️', 'Sunny day at the studio', `sunset ${tfmt(set)}`];
  }
  const DESKS = [['Mumbai · HQ', 'Asia/Kolkata', 'All'], ['New York', 'America/New_York', 'Neil'], ['Dubai', 'Asia/Dubai', 'Sara'], ['London', 'Europe/London', 'Jas']];
  // studio radio: only JHOOMWAVE's own original songs; the playlist follows the office theme
  const T = (f, n) => ({ src: f, name: n });
  const BASE = [T('../audio/music/chaand_se_zyada_preview.mp3', 'Chaand Se Zyada'), T('media/studio.mp3', 'Jhoom Jhoom JHOOMWAVE'), T('../audio/music/grateful_for_you_preview.mp3', 'Grateful For You'),
    T('../audio/music/merry_christmas_yaara_preview.mp3', 'Merry Merry Christmas Yaara'), T('../audio/music/mann_mein_shyam_preview.mp3', 'Mann Mein Shyam')];
  // JHOOMWAVE instrumental beats (console/audio/jhoom_*, jw_ai_*, jw_pb_*) were retired on 8 Dec 2026 (founder decision) — vocal songs only
  const THEME_SONGS = {
    thanksgiving: [T('../audio/music/grateful_for_you_preview.mp3', 'Grateful For You')], christmas: [T('../audio/music/merry_christmas_yaara_preview.mp3', 'Merry Merry Christmas Yaara')],
    newyear: [T('media/studio.mp3', 'Jhoom Jhoom JHOOMWAVE')], diwali: [T('../audio/music/mann_mein_shyam_preview.mp3', 'Mann Mein Shyam')],
    traditional: [T('../audio/music/mann_mein_shyam_preview.mp3', 'Mann Mein Shyam'), T('../audio/music/chaand_se_zyada_preview.mp3', 'Chaand Se Zyada')], holi: [T('media/studio.mp3', 'Jhoom Jhoom JHOOMWAVE')],
  };
  const radio = { el: null, list: [], i: 0, theme: 'studio' };
  function radioList() { const extra = THEME_SONGS[document.body.dataset.theme] || []; return [...extra, ...BASE.filter((b) => !extra.some((e) => e.src === b.src))]; }
  let actx = null, analyser = null, abuf = null;
  function radioLevel() { if (!analyser || !radio.el || radio.el.paused) return 0; analyser.getByteFrequencyData(abuf); let s = 0; for (let i = 0; i < 24; i++) s += abuf[i]; return s / (24 * 255); }
  function radioBands(n) { if (!analyser || !radio.el || radio.el.paused) return null; analyser.getByteFrequencyData(abuf); const out = []; for (let i = 0; i < n; i++) out.push(abuf[Math.floor(Math.pow(i / n, 1.6) * abuf.length * 0.6)] / 255); return out; }
  function hookAnalyser() {
    if (analyser || !radio.el) return;
    try { const AC = window.AudioContext || window.webkitAudioContext; actx = new AC(); const src = actx.createMediaElementSource(radio.el); analyser = actx.createAnalyser(); analyser.fftSize = 256; abuf = new Uint8Array(analyser.frequencyBinCount); src.connect(analyser); analyser.connect(actx.destination); } catch (e) { analyser = null; }
  }
  const radioPref = () => { try { return localStorage.getItem('jw_radio') !== 'off'; } catch (e) { return true; } };
  const setRadioPref = (on) => { try { localStorage.setItem('jw_radio', on ? 'on' : 'off'); } catch (e) {} };
  // browsers allow sound only after a tap: the first tap anywhere in the Office starts the radio (unless you turned it off)
  // iPhone: play through the silent switch like a music app (Safari 16.4+), so the radio is not muted by the ringer switch
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
  const firstTap = () => { if (!ME) return; removeEventListener('pointerdown', firstTap, true); if (radioPref() && (!radio.el || !radio.el.src)) radioPlay(0); };
  addEventListener('pointerdown', firstTap, true); // waits until you are signed in; a tap on the login screen does not use it up
  function radioPlay(i) {
    radio.list = radioList(); radio.i = ((i % radio.list.length) + radio.list.length) % radio.list.length;
    if (!radio.el) { radio.el = new Audio(); radio.el.volume = 0.35; radio.el.addEventListener('ended', () => radioPlay(radio.i + 1)); radio.el.addEventListener('error', () => { radio.fails = (radio.fails || 0) + 1; if (radio.fails < radio.list.length) radioPlay(radio.i + 1); else { radio.el.removeAttribute('src'); radioUI(); } }); radio.el.addEventListener('playing', () => { radio.fails = 0; }); }
    hookAnalyser(); if (actx && actx.state === 'suspended') actx.resume();
    radio.el.src = radio.list[radio.i].src; radio.el.play().then(() => { if (actx && actx.state !== 'running') actx.resume(); }).catch(() => toast('Tap ▶ Studio radio (top bar) to start the music')); radioUI();
  }
  function radioUI() { document.querySelectorAll('.radioplayer').forEach((w) => { const on = radio.el && !radio.el.paused;
    w.querySelector('.rp-play').textContent = on ? '⏸' : '▶'; w.querySelector('.rp-name').textContent = radio.el && radio.list[radio.i] ? '🎵 ' + radio.list[radio.i].name : '🎵 Studio radio'; w.classList.toggle('on', !!on); }); }
  function studioBtn() {
    const w = h('span', { class: 'radioplayer' },
      h('button', { type: 'button', class: 'rp-play', 'aria-label': 'Play or pause studio radio', onclick: (e) => { e.stopPropagation(); if (!radio.el || !radio.el.src) { setRadioPref(true); radioPlay(0); } else if (radio.el.paused) { setRadioPref(true); if (actx) actx.resume(); radio.el.play().catch(() => {}); } else { setRadioPref(false); radio.el.pause(); } setTimeout(radioUI, 50); } }, '▶'),
      h('span', { class: 'rp-eq', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')),
      h('span', { class: 'rp-name' }, '🎵 Studio radio'),
      h('button', { type: 'button', class: 'rp-next', 'aria-label': 'Next song', onclick: (e) => { e.stopPropagation(); setRadioPref(true); radioPlay(radio.i + 1); } }, '⏭'));
    setTimeout(radioUI, 0); return w;
  }
  const THEMES = {
    studio: ['🎛️ Studio', ''], thanksgiving: ['🦃 Thanksgiving', '🍂'], christmas: ['🎄 Christmas', '❄️'], diwali: ['🪔 Diwali', '✨'],
    halloween: ['🎃 Halloween', '🦇'], newyear: ['🎆 New Year', '🎉'], holi: ['🎨 Holi', '🌸'], traditional: ['🪷 Traditional', '🪷'], neon80s: ['🌴 Neon City (loading-screen art)', '🌴'],
  };
  function applyTheme(t) { document.body.dataset.theme = THEMES[t] ? t : 'studio'; }
  function themeRain(t) {
    const e = (THEMES[t] || [])[1]; if (!e) return null;
    return h('div', { class: 'rain', 'aria-hidden': 'true' }, Array.from({ length: 14 }, (_, i) => { const s = h('i', {}, e); s.style.left = (i * 7 + Math.random() * 5) + '%'; s.style.animationDelay = (Math.random() * 6).toFixed(1) + 's'; s.style.animationDuration = (6 + Math.random() * 5).toFixed(1) + 's'; return s; }));
  }
  function themePicker(cur) {
    const sel = h('select', { class: 'themesel', 'aria-label': 'Office theme' }, Object.entries(THEMES).map(([k, v]) => h('option', { value: k, selected: k === cur }, v[0])));
    sel.addEventListener('change', async () => { const { error } = await sb.from('office_vibe').upsert({ id: 1, theme: sel.value }); if (error) return fail(error); toast('Office theme: ' + THEMES[sel.value][0]); rerender(); });
    return sel;
  }
  const AV = {}; // agent id -> portrait path (AI-generated faces of people who do not exist)
  function avatar(id, size) {
    const d = DESK[id] || ['✨', '#7B2FF7', '#FF2E88'];
    const a = h('div', { class: 'ava' }, AV[id] ? h('img', { src: AV[id], alt: '', loading: 'lazy' }) : d[0]); a.style.background = `linear-gradient(135deg,${d[1]},${d[2]})`;
    if (AV[id]) { const b = h('span', { class: 'badge' }, d[0]); a.append(b); }
    if (size) { a.style.width = a.style.height = size + 'px'; a.style.fontSize = Math.round(size / 2) + 'px'; a.style.borderRadius = Math.round(size / 3) + 'px'; }
    return a;
  }
  async function pageOffice(page) {
    const [k, a, act, fa] = await Promise.all([
      sb.from('kpis').select('*').order('sort'),
      sb.from('agents').select('*').order('sort'),
      sb.from('activity').select('*').order('at', { ascending: false }).limit(40),
      ME.role === 'owner' ? sb.from('founder_actions').select('*').order('status', { ascending: false }).order('urgency').order('sort') : Promise.resolve({ data: [] }),
    ]);
    const today = new Date().toISOString().slice(0, 10), soon = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
    const [vb, cel, wg] = await Promise.all([sb.from('office_vibe').select('*').maybeSingle(), sb.from('celebrations').select('*').gte('day', today).lte('day', soon).order('day'), sb.from('weekly_goals').select('*').eq('week_start', monday(new Date())).order('id')]);
    const vibe = vb.data; applyTheme(vibe && vibe.theme);
    (a.data || []).forEach((x) => { if (x.avatar) AV[x.id] = x.avatar; });
    const agents = a.data || [], kp = Object.fromEntries((k.data || []).map((x) => [x.id, x]));
    const byName = Object.fromEntries(agents.map((x) => [x.name, x.id]));
    const busy = agents.filter((x) => x.status === 'working').length;
    const cust = parseInt(String((kp.customers || {}).value || '0').replace(/[^0-9]/g, ''), 10) || 0, goal = 10;
    const first = (ME.name || '').split(' ')[0] || 'boss';
    const word = busy >= Math.ceil(agents.length / 2) ? 'buzzing' : busy ? 'warming up' : 'getting ready';
    const kids = [];

    const eq = h('div', { class: 'eqbg', 'aria-hidden': 'true' }, Array.from({ length: 16 }, () => h('i')));
    const bar = h('i'); bar.style.width = Math.min(100, (cust / goal) * 100) + '%';
    const now = new Date(), ph = skyPhase(now);
    const fresh = vibe && vibe.temp_c != null && Date.now() - new Date(vibe.updated_at) < 8 * 3600e3;
    const stars = h('div', { class: 'stars', 'aria-hidden': 'true' }, Array.from({ length: 28 }, () => { const s = h('i'); s.style.left = Math.random() * 100 + '%'; s.style.top = Math.random() * 60 + '%'; s.style.animationDelay = (Math.random() * 3).toFixed(2) + 's'; return s; }));
    const interior = h('img', { class: 'interior', src: 'media/studio.jpg', alt: '', 'aria-hidden': 'true' });
    kids.push(h('section', { class: 'hero sky-' + ph[0] }, interior, h('div', { class: 'shade', 'aria-hidden': 'true' }), stars, themeRain(vibe && vibe.theme), eq,
      h('p', { class: 'hq' }, h('span', {}, '📍 Virtual HQ · Sea-facing rooftop studio, Bandra, Mumbai'),
        h('span', { class: 'hqtime' }, `${ph[1]} ${tfmt(now)} · ${ph[2]} · ${ph[3]}`),
        h('span', { class: 'hqtime' }, fresh ? `🌡️ ${Number(vibe.temp_c).toFixed(0)}°C · ${vibe.condition || ''}` : '🌤️ Weather arrives with the next team huddle'),
        ME.role === 'owner' ? themePicker((vibe && vibe.theme) || 'studio') : h('span', { class: 'hqtime' }, 'Theme: ' + ((THEMES[(vibe && vibe.theme) || 'studio'] || THEMES.studio)[0]))),
      h('p', { class: 'hello' }, `${greet()}, ${first} 👋`),
      h('h1', {}, 'The JHOOMWAVE studio is ', h('span', { class: 'g' }, word)),
      h('p', { class: 'sub' }, h('b', {}, `${busy} of ${agents.length}`), ' teammates in the zone · next team huddle in ', h('b', {}, nextHuddle())),
      h('div', { class: 'goal' },
        h('div', { class: 'gh' }, h('b', {}, '🎯 Road to 10 paying customers'), h('span', {}, `${cust} / ${goal}`)),
        h('div', { class: 'track', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': goal, 'aria-valuenow': cust }, bar),
        h('div', { class: 'miles' }, h('span', {}, 'Start'), h('span', {}, '1st sale 🎉'), h('span', {}, '5 🚀'), h('span', {}, '10 🏆')))));

    for (const c of cel.data || []) {
      const days = Math.round((new Date(c.day + 'T00:00:00') - new Date(today + 'T00:00:00')) / 864e5);
      kids.push(h('div', { class: 'party' }, h('span', { class: 'pe' }, c.emoji || '🎉'), h('div', {}, h('b', {}, days === 0 ? `Today: ${c.name}! ` : `${c.name} in ${days} day${days > 1 ? 's' : ''}`), h('div', { class: 'small' }, c.note || ''))));
    }
    kids.push(h('section', { class: 'goals' }, h('div', { class: 'sech' }, h('h2', {}, "🏁 This week's goals"), h('small', {}, 'Set at the Monday all-hands, tracked every huddle')),
      (wg.data || []).length ? h('div', { class: 'glist' }, wg.data.map((g) => { const pct = g.target ? Math.min(100, (Number(g.progress) / Number(g.target)) * 100) : (g.status === 'done' ? 100 : 0); const bi = h('i'); bi.style.width = pct + '%';
        return h('div', { class: 'gitem ' + g.status }, h('div', { class: 'gt' }, h('b', {}, g.title), h('span', {}, g.target ? `${Number(g.progress)}/${Number(g.target)}` : g.status.replace('_', ' '))), h('div', { class: 'track' }, bi), h('div', { class: 'small mut' }, g.owner ? 'Owner: ' + g.owner : '')); }))
        : h('p', { class: 'mut' }, 'No goals for this week yet. Kabir sets them at the next huddle.')));
    kids.push(h('div', { class: 'clocks' }, DESKS.map(([city, tz, who]) => {
      const hr = Number(now.toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: tz }));
      return h('div', { class: 'clock' }, h('span', { class: 'ct' }, (hr >= 6 && hr < 18 ? '☀️ ' : '🌙 ') + tfmt(now, tz)), h('span', { class: 'cc' }, city), h('span', { class: 'cw' }, who === 'All' ? 'whole team' : who + "'s desk"));
    })));
    const EMO = { revenue: '💸', customers: '🙌', orders: '🧾', spend: '🪙', credits: '🎙️', live: '🟢' };
    kids.push(h('div', { class: 'chips2' }, (k.data || []).map((x) => h('div', { class: 'kchip', title: x.note || '' }, h('span', { class: 'e' }, EMO[x.id] || '📊'), h('div', {}, h('div', { class: 'v' }, x.value), h('div', { class: 'l' }, x.label))))));

    const istToday = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
    const [cb, aw, td] = await Promise.all([sb.from('coin_board').select('*').order('coins', { ascending: false }).limit(5), sb.from('awards').select('*').order('at', { ascending: false }).limit(4), sb.from('todos').select('*').eq('day', istToday).order('id')]);
    const todos = td.data || [], todoOf = (id) => todos.filter((x) => x.agent_id === id);
    const TICK = { done: '✅', doing: '🔨', todo: '⬜' };
    const nameOf = Object.fromEntries(agents.map((x) => [x.id, x.name]));
    const medal = ['🥇', '🥈', '🥉', '4', '5'];
    kids.push(h('div', { class: 'fame' },
      h('section', { class: 'board' }, h('div', { class: 'sech' }, h('h2', {}, '🪙 JhoomCoins'), h('small', {}, 'points for real results, not money')),
        (cb.data || []).length ? h('ol', { class: 'lb' }, cb.data.map((r, i) => { const av = avatar(r.id, 30); return h('li', {}, h('span', { class: 'md' }, medal[i]), av, h('b', {}, r.name), h('span', { class: 'cn' }, `🪙 ${r.coins}`)); })) : h('p', { class: 'mut' }, 'No coins yet.')),
      h('section', { class: 'board' }, h('div', { class: 'sech' }, h('h2', {}, '🏆 Awards wall'), h('small', {}, 'Employee of the Week every Monday')),
        (aw.data || []).length ? h('div', { class: 'aw' }, aw.data.map((r) => h('div', { class: 'cert' }, h('span', { class: 'ce' }, r.emoji || '🏆'), h('div', {}, h('b', {}, `${r.title} · ${nameOf[r.agent_id] || ''}`), h('div', { class: 'small mut' }, r.citation || ''), h('div', { class: 'small mut' }, ago(r.at)))))) : h('p', { class: 'mut' }, 'First awards land at the Monday all-hands.'))));
    const PANTRY = [['☕', 'Masala chai'], ['🍵', 'Filter coffee'], ['🧋', 'Cold brew'], ['🫖', 'Kahwa'], ['🥤', 'Nimbu soda'], ['🥟', 'Samosa'], ['🍘', 'Indori poha'], ['🍪', 'Choco-chip cookies'], ['🌮', 'Vada pav'], ['🍿', 'Masala popcorn'], ['🍰', 'Red velvet'], ['🍉', 'Fruit bowl'], ['🥨', 'Khakhra'], ['🍫', 'Dark chocolate']];
    const dayN = Math.floor(Date.now() / 864e5), pick = [0, 1, 2, 3, 4].map((i) => PANTRY[(dayN * 3 + i * 5) % PANTRY.length]);
    kids.push(h('section', { class: 'pantry' }, h('div', { class: 'sech' }, h('h2', {}, '🍽️ Pantry today'), h('small', {}, 'fresh every day at the rooftop café')),
      h('div', { class: 'menu' }, pick.map(([e, n]) => h('span', { class: 'dish' }, h('b', {}, e), n))), h('p', { class: 'small mut' }, '🪴 34 plants · 🎶 lo-fi on the speakers · 🌊 sea view from every desk')));
    const online = agents.filter((x) => x.status !== 'planned').length;
    const floorKids = [h('div', { class: 'sech' }, h('h2', {}, '🎛️ On the floor'), h('small', {}, `${online} online · ${agents.length} on the team · tap More on a card for details`))];
    const deskCard = (x) => {
      const av = avatar(x.id); av.append(h('span', { class: 'lt' }));
      return h('article', { class: 'desk2 ' + x.status, id: 'desk-' + x.id },
        h('div', { class: 'who' }, av, h('div', {}, h('div', { class: 'nm' }, x.name, h('span', { class: 'aitag', title: x.id === 'dog' ? 'Studio dog' : (x.id || '').startsWith('creator-') ? 'Virtual creator' : 'AI teammate' }, x.id === 'dog' ? '🐾 Dog' : (x.id || '').startsWith('creator-') ? '✦ Virtual' : '✦ AI')), h('div', { class: 'rl' }, x.role))),
        h('div', { class: 'mood' }, x.status === 'working' ? h('span', { class: 'mini', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')) : null, MOOD[x.status] || x.status),
        x.now_doing ? h('div', { class: 'bubble' }, x.now_doing) : null,
        todoOf(x.id).length ? h('div', { class: 'tdmini' }, `📋 ${todoOf(x.id).filter((t) => t.status === 'done').length}/${todoOf(x.id).length} to-dos done today`) : null,
        h('details', { class: 'more' }, h('summary', {}, 'More'),
        h('div', { class: 'dl' }, x.last_done ? h('div', {}, h('span', {}, '✅ Just finished: '), x.last_done) : null, x.next_up ? h('div', {}, h('span', {}, '⏭️ Up next: '), x.next_up) : null, x.goal ? h('div', {}, h('span', {}, '🎯 Goal: '), x.goal) : null),
        h('div', { class: 'when' }, (x.base_city ? '📍 ' + x.base_city + ' · ' : '') + 'updated ' + ago(x.updated_at)),
        x.vibe ? h('div', { class: 'offduty' }, '🎈 Off duty: ' + x.vibe) : null,
        todoOf(x.id).length ? h('ul', { class: 'tdc' }, todoOf(x.id).map((t) => h('li', { class: t.status }, TICK[t.status] + ' ' + t.title))) : null,
        x.desk ? h('div', { class: 'desktop', title: 'On the desk' }, h('span', { class: 'chair', 'aria-hidden': 'true' }, '🪑'), h('span', {}, x.desk)) : null,
        x.bio ? h('p', { class: 'persona' }, x.bio) : null));
    };
    for (const t of [...TEAMS, null]) {
      const group = agents.filter((x) => (t ? x.team === t : !TEAMS.includes(x.team)));
      if (!group.length) continue;
      floorKids.push(h('h3', { class: 'teamh' }, t || 'Team'), h('div', { class: 'floor' }, group.map(deskCard)));
    }
    kids.push(h('section', { class: 'floorsec' }, floorKids));

    if (todos.length) {
      const doneN = todos.filter((t) => t.status === 'done').length, doingN = todos.filter((t) => t.status === 'doing').length;
      kids.push(h('details', { class: 'todosec' }, h('summary', { class: 'sech' }, h('h2', {}, "📋 Today's to-dos"), h('small', {}, `${doneN} done · ${doingN} in progress · ${todos.length - doneN - doingN} up next · tap to open`)), h('div', { class: 'todoboard' }, agents.filter((x) => todoOf(x.id).length).map((x) => h('div', { class: 'tdcard' },
        h('div', { class: 'tdh' }, avatar(x.id, 28), h('b', {}, x.name), h('small', { class: 'mut' }, `${todoOf(x.id).filter((t) => t.status === 'done').length}/${todoOf(x.id).length}`)),
        h('ul', {}, todoOf(x.id).map((t) => h('li', { class: t.status }, h('span', {}, TICK[t.status]), t.title, t.status === 'done' && t.proof ? h('small', { class: 'proof' }, '📎 ' + t.proof) : null))))))));
    }
    const radio = h('ul', { class: 'radio' }, (act.data || []).length ? act.data.map((x) => {
      const id = byName[x.who]; const d = DESK[id] || ['📣', '#7B2FF7', '#FF2E88'];
      const dot = h('span', { class: 'dot2' }, d[0]); dot.style.background = `linear-gradient(135deg,${d[1]}55,${d[2]}55)`;
      return h('li', {}, dot, h('div', { class: 'ln' }, h('b', {}, x.who), ' ', x.what, h('small', {}, ago(x.at))));
    }) : h('li', {}, h('span'), h('div', { class: 'ln mut' }, 'Quiet for now. The next huddle fills this up.')));
    const left = h('section', {}, h('div', { class: 'sech' }, h('h2', {}, '📻 Office radio'), h('span', { class: 'onair' }, 'LIVE')), radio);
    const right = h('section', {});
    if (ME.role === 'owner') {
      const open = (fa.data || []).filter((x) => x.status !== 'done').length;
      right.append(h('div', { class: 'sech' }, h('h2', {}, `🎯 For you, ${first}`), h('small', {}, open ? `${open} waiting` : 'all clear ✨')));
      const taskEl = (x) => h('div', { class: 'task' + (x.status === 'done' ? ' done' : '') },
        h('span', { class: 'u u' + x.urgency, title: ['', 'Urgent', 'This week', 'Later'][x.urgency] }),
        h('div', {}, h('b', {}, x.title), h('div', { class: 'mut small' }, x.how || ''),
          h('div', { class: 'mut small' }, [x.cost && 'Cost: ' + x.cost, x.unblocks && 'Unblocks: ' + x.unblocks, x.owner && 'With: ' + x.owner].filter(Boolean).join(' · '))),
        h('button', { class: 'btn2', type: 'button', onclick: async (ev) => {
          const done = x.status !== 'done'; const r = ev.currentTarget.getBoundingClientRect();
          if (await save('founder_actions', x.id, done ? { status: 'done', done_at: new Date().toISOString().slice(0, 10) } : { status: 'todo', done_at: null })) {
            if (done) { confetti(r.left + r.width / 2, r.top); toast('Done! The team can move 🎉'); } rerender(); } } }, x.status === 'done' ? 'Undo' : 'Mark done'));
      const fd = fa.data || [], doneL = fd.filter((x) => x.status === 'done');
      right.append(h('div', { class: 'desk' }, fd.filter((x) => x.status !== 'done').map(taskEl)),
        ...(doneL.length ? [h('details', { class: 'donelist' }, h('summary', {}, `✅ ${doneL.length} done`), h('div', { class: 'desk' }, doneL.map(taskEl)))] : []));
    } else {
      right.append(h('div', { class: 'sech' }, h('h2', {}, '👋 Welcome to the studio')), h('p', { class: 'mut' }, 'Pick your section from the menu above. Everything you change is saved for the whole team.'));
    }
    // order: what needs you first, then the team, then office life
    let needs = null;
    if (WC_ROLES.includes(ME.role)) {
      const [lc, en] = await Promise.all([sb.from('live_chats').select('id,status,last_visitor_at,last_staff_at').eq('status', 'open'), sb.from('enquiries').select('id').eq('status', 'open')]);
      const waitingChats = (lc.data || []).filter((c) => !c.last_staff_at || new Date(c.last_visitor_at) > new Date(c.last_staff_at)).length, openEnq = (en.data || []).length;
      const ab = h('button', { type: 'button', class: 'availbtn', onclick: () => { setAvail(!availOn()); } }); paintAvail(ab);
      needs = h('div', { class: 'needs' }, h('a', { class: 'need' + (waitingChats ? ' hot' : ''), href: '#webchat' }, h('b', {}, String(waitingChats)), ' website chats waiting'),
        h('a', { class: 'need' + (openEnq ? ' hot' : ''), href: '#enquiries' }, h('b', {}, String(openEnq)), ' open enquiries'), ab);
    }
    const pick2 = (cls) => kids.filter((n) => n.classList && n.classList.contains(cls));
    const order = [...pick2('hero'), needs, ME.role === 'owner' ? h('section', { class: 'foryou' }, right) : null, ...pick2('chips2'), ...pick2('party'),
      ...pick2('todosec'), ...pick2('floorsec'), h('div', { class: 'split' }, left, ME.role === 'owner' ? h('section', {}, pick2('goals')) : right),
      ME.role === 'owner' ? null : pick2('goals')[0], ...pick2('fame'), ...pick2('clocks'), ...pick2('pantry')].filter(Boolean);
    page.replaceChildren(...order);
  }

  // ---------------------------------------------------------------- Team chat (Slack-style: channels, DMs, reactions, replies, live)
  let liveSub = null;
  function stopLive() { if (liveSub) { try { sb.removeChannel(liveSub); } catch (e) {} liveSub = null; } }
  function richText(t) { // @mentions highlighted; everything else plain text
    return String(t).split(/(@[A-Za-z][\w]*)/g).map((part) => (/^@[A-Za-z]/.test(part) ? h('span', { class: 'mention' }, part) : part));
  }
  const QUICK = ['👍', '🔥', '😂', '❤️', '🎉'];
  let replyTo = null;
  async function pageChat(page) {
    const room = sessionStorage.getItem('jw_ch') || 'team';
    const [ch, ag, m] = await Promise.all([sb.from('channels').select('*').order('sort'), sb.from('agents').select('id,name,avatar,status,role').order('sort'),
      sb.from('messages').select('*').eq('room', room).order('at', { ascending: false }).limit(120)]);
    if (m.error) throw m.error;
    (ag.data || []).forEach((x) => { if (x.avatar) AV[x.id] = x.avatar; });
    const byName = Object.fromEntries((ag.data || []).map((x) => [x.name, x])), msgs = (m.data || []).slice().reverse();
    const rx = msgs.length ? (await sb.from('reactions').select('*').in('message_id', msgs.map((x) => x.id))).data || [] : [];
    const byId = Object.fromEntries(msgs.map((x) => [x.id, x]));
    const go = (r) => { sessionStorage.setItem('jw_ch', r); replyTo = null; rerender(); };
    // sidebar
    const side = h('aside', { class: 'sside' },
      h('div', { class: 'sgroup' }, 'Channels'), (ch.data || []).map((c) => h('button', { type: 'button', class: 'sitem' + (room === c.id ? ' on' : ''), onclick: () => go(c.id) }, h('span', { class: 'hash' }, '#'), c.name)),
      h('div', { class: 'sgroup' }, 'Direct messages'), (ag.data || []).filter((x) => x.id !== 'dog').map((x) => h('button', { type: 'button', class: 'sitem dm' + (room === 'dm-' + x.id ? ' on' : ''), onclick: () => go('dm-' + x.id) },
        h('span', { class: 'pres ' + (x.status === 'planned' ? 'off' : x.status === 'working' ? 'on' : 'away') }), avatar(x.id, 22), x.name)));
    const chan = (ch.data || []).find((c) => c.id === room), dm = room.startsWith('dm-') ? (ag.data || []).find((x) => 'dm-' + x.id === room) : null;
    const head = h('header', { class: 'shead' }, h('b', {}, dm ? dm.name : '# ' + (chan ? chan.name : room)), h('small', { class: 'mut' }, dm ? dm.role + ' · AI teammate, replies at the next huddle' : (chan && chan.topic) || ''));
    // messages, grouped by day and by author
    const list = h('div', { class: 'sfeed', role: 'log', 'aria-live': 'polite' });
    let lastDay = '', prev = null;
    for (const x of msgs) {
      const day = new Date(x.at).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
      if (day !== lastDay) { list.append(h('div', { class: 'sday' }, h('span', {}, day))); lastDay = day; prev = null; }
      const compact = prev && prev.author === x.author && new Date(x.at) - new Date(prev.at) < 5 * 60000 && !x.reply_to;
      const who = byName[x.author], isStaff = x.author_kind === 'staff';
      const av = compact ? h('span', { class: 'stime' }, new Date(x.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }))
        : isStaff ? h('div', { class: 'ava me2' }, (x.author || '?').slice(0, 1).toUpperCase()) : avatar(who ? who.id : '', 36);
      const mine = rx.filter((r) => r.message_id === x.id), groups = {};
      mine.forEach((r) => { (groups[r.emoji] = groups[r.emoji] || []).push(r.who); });
      const parent = x.reply_to ? byId[x.reply_to] : null;
      const actions = h('div', { class: 'sacts' }, QUICK.map((e) => h('button', { type: 'button', title: 'React ' + e, onclick: () => react(x.id, e) }, e)), h('button', { type: 'button', title: 'Reply', onclick: () => { replyTo = x; showReply(); ta.focus(); } }, '↩️'));
      list.append(h('div', { class: 'smsg' + (compact ? ' compact' : '') }, av, h('div', { class: 'sbody' },
        compact ? null : h('div', { class: 'smeta' }, h('b', {}, x.author), isStaff ? h('span', { class: 'aitag founder' }, ME && x.user_id === ME.user_id ? 'you' : 'team') : h('span', { class: 'aitag' }, x.author === 'Bruno' ? '🐾 Dog' : '✦ AI'), h('small', {}, ago(x.at))),
        parent ? h('div', { class: 'squote' }, h('b', {}, parent.author + ': '), String(parent.text).slice(0, 120)) : null,
        h('div', { class: 'stext' }, richText(x.text)),
        Object.keys(groups).length ? h('div', { class: 'srx' }, Object.entries(groups).map(([e, w]) => h('button', { type: 'button', class: 'rx', title: w.join(', '), onclick: () => react(x.id, e) }, e + ' ' + w.length))) : null), actions));
      prev = x;
    }
    if (!msgs.length) list.append(h('p', { class: 'mut', style: 'padding:16px' }, dm ? `Say hi to ${dm.name} 👋` : 'No messages yet.'));
    // composer
    const ta = h('textarea', { id: 'chat-in', maxlength: 2000, rows: 1, placeholder: dm ? `Message ${dm.name}` : `Message #${chan ? chan.name : room} — tag with @name` });
    const rbar = h('div', { class: 'sreply', hidden: true });
    function showReply() { rbar.replaceChildren(); if (!replyTo) { rbar.hidden = true; return; } rbar.hidden = false;
      rbar.append(h('span', {}, '↩️ Replying to ', h('b', {}, replyTo.author), ': ' + String(replyTo.text).slice(0, 80)), h('button', { type: 'button', class: 'lnk', onclick: () => { replyTo = null; showReply(); } }, 'Cancel')); }
    const send = async () => { const t = ta.value.trim(); if (!t) return;
      const { error } = await sb.from('messages').insert({ room, author: ME.name || ME.email, author_kind: 'staff', user_id: ME.user_id, text: t, reply_to: replyTo ? replyTo.id : null });
      if (error) return fail(error); ta.value = ''; replyTo = null; rerender(); };
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
    const f = h('form', { class: 'scompose' }, rbar, h('div', { class: 'srow' }, ta, h('button', { class: 'btn', type: 'submit' }, 'Send')));
    f.addEventListener('submit', (e) => { e.preventDefault(); send(); });
    async function react(id, emoji) {
      const who = ME.name || ME.email; const ex = rx.find((r) => r.message_id === id && r.emoji === emoji && r.user_id === ME.user_id);
      const { error } = ex ? await sb.from('reactions').delete().eq('id', ex.id) : await sb.from('reactions').insert({ message_id: id, emoji, who, user_id: ME.user_id });
      if (error) return fail(error); rerender();
    }
    page.replaceChildren(h('div', { class: 'slack' }, side, h('section', { class: 'smain' }, head, list, f)));
    showReply(); list.scrollTop = list.scrollHeight;
    // live: new messages or reactions appear without refresh
    stopLive();
    try {
      let t = 0; const bump = () => { clearTimeout(t); t = setTimeout(() => { if (location.hash.slice(1) === 'chat' || !location.hash) rerender(); }, 400); };
      liveSub = sb.channel('office-chat').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: 'room=eq.' + room }, bump)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'reactions' }, bump).subscribe();
    } catch (e) { console.warn('live chat off', e); }
  }

  // ---------------------------------------------------------------- Website chat (visitors on jhoomwave.com ↔ a real person here)
  const WC_ROLES = ['owner', 'support', 'sales'];
  const firstName = () => String((ME && (ME.name || ME.email)) || 'Team').split(/[ @]/)[0].slice(0, 30) || 'Team';
  const availOn = () => { let v = null; try { v = localStorage.getItem('jw_avail'); } catch (e) {} return v === 'on' || (v === null && !!ME && ME.role === 'owner'); }; // the founder is available whenever the Office is open, unless he taps Away
  let wcBeat = 0, wcAlert = null, wcUnread = 0;
  async function heartbeat(on) {
    if (!ME || !WC_ROLES.includes(ME.role)) return;
    const { error } = await sb.from('chat_presence').upsert({ user_id: ME.user_id, name: firstName(), available: !!on, seen_at: new Date().toISOString() });
    if (error) console.warn('presence', error.message);
  }
  function setAvail(on) {
    try { localStorage.setItem('jw_avail', on ? 'on' : 'off'); } catch (e) {}
    clearInterval(wcBeat); heartbeat(on); if (on) wcBeat = setInterval(() => heartbeat(true), 45000);
    if (on && window.Notification && Notification.permission === 'default') { try { Notification.requestPermission(); } catch (e) {} }
    document.querySelectorAll('.availbtn').forEach(paintAvail);
  }
  function paintAvail(b) { const on = availOn(); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.textContent = on ? '🟢 Available for website chat' : '⚪ Away (tap to go available)'; }
  function wcBadge() { const a = document.querySelector('#nav a[data-r="webchat"] .nl'); if (!a) return; let b = a.querySelector('.nbadge'); if (!b) { b = h('span', { class: 'nbadge' }); a.append(b); } b.textContent = wcUnread || ''; b.hidden = !wcUnread; }
  function ping() { try { const AC = window.AudioContext || window.webkitAudioContext; const c = new AC(); const o = c.createOscillator(), g = c.createGain(); o.frequency.value = 880; g.gain.setValueAtTime(0.0001, c.currentTime); g.gain.exponentialRampToValueAtTime(0.2, c.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.35); o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + 0.4); } catch (e) {} }
  function chatPopup(m) { // big popup in the Office for every new visitor message
    document.querySelectorAll('.chatpop').forEach((x) => x.remove());
    const go = () => { sessionStorage.setItem('jw_wc', m.chat_id); pop.remove(); if (location.hash.slice(1) === 'webchat') rerender(); else location.hash = 'webchat'; };
    const pop = h('div', { class: 'chatpop', role: 'alertdialog', 'aria-label': 'New website chat message' },
      h('div', { class: 'cph' }, h('span', { class: 'cpdot' }), h('b', {}, '💬 New message on jhoomwave.com'), h('small', {}, 'just now')),
      h('p', {}, String(m.text || '').slice(0, 240)),
      h('div', { class: 'cpb' }, h('button', { type: 'button', class: 'btn', onclick: go }, 'Reply now'), h('button', { type: 'button', class: 'lnk', onclick: () => pop.remove() }, 'Later')));
    document.body.append(pop);
  }
  function webchatBoot() {
    if (!ME || !WC_ROLES.includes(ME.role)) return;
    if (availOn()) setAvail(true);
    if (wcAlert) return;
    try {
      wcAlert = sb.channel('office-webchat-alert').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'live_chat_messages' }, (pl) => {
        const m = pl.new; if (!m || m.sender !== 'visitor') return;
        if (location.hash.slice(1) === 'webchat') { const open = sessionStorage.getItem('jw_wc'); if (open === m.chat_id) return; }
        wcUnread++; wcBadge(); ping(); chatPopup(m);
        if (document.hidden && window.Notification && Notification.permission === 'granted') { try { const n = new Notification('JHOOMWAVE · website chat', { body: String(m.text).slice(0, 120), icon: 'logo.svg', tag: 'jw-chat' }); n.onclick = () => { focus(); location.hash = 'webchat'; n.close(); }; } catch (e) {} }
      }).subscribe();
    } catch (e) { console.warn('chat alerts off', e); }
  }
  async function pageWebChat(page) {
    wcUnread = 0; wcBadge();
    const { data: chats, error } = await sb.from('live_chats').select('*').order('last_visitor_at', { ascending: false }).limit(60); if (error) throw error;
    const pres = (await sb.from('chat_presence').select('*')).data || [];
    const fresh = (x) => x.available && Date.now() - new Date(x.seen_at) < 120000;
    const onNow = pres.filter(fresh).map((x) => x.name);
    let cur = sessionStorage.getItem('jw_wc'); const list = (chats || []).slice().sort((a, b) => (a.status === b.status ? 0 : a.status === 'open' ? -1 : 1));
    if (!list.some((c) => c.id === cur)) cur = list[0] ? list[0].id : null;
    const waiting = (c) => c.status === 'open' && (!c.last_staff_at || new Date(c.last_visitor_at) > new Date(c.last_staff_at));
    const pick = (id) => { sessionStorage.setItem('jw_wc', id); rerender(); };
    const ab = h('button', { type: 'button', class: 'availbtn', onclick: () => { setAvail(!availOn()); rerender(); } }); paintAvail(ab);
    const side = h('aside', { class: 'sside' }, h('div', { class: 'sgroup' }, `Chats (${list.filter(waiting).length} waiting)`),
      list.length ? list.map((c) => h('button', { type: 'button', class: 'sitem wc' + (c.id === cur ? ' on' : '') + (c.status === 'closed' ? ' closed' : ''), onclick: () => pick(c.id) },
        h('span', { class: 'pres ' + (waiting(c) ? 'on' : 'off') }), h('span', { class: 'wcn' }, c.name || 'Visitor'), h('small', {}, ago(c.last_visitor_at)))) : h('p', { class: 'mut small', style: 'padding:8px' }, 'No chats yet.'));
    const top = h('div', { class: 'bar' }, h('h1', { class: 'grow' }, 'Website chat'), ab);
    const info = h('p', { class: 'mut' }, onNow.length ? `Visitors see "Online now" (available: ${onNow.join(', ')}). Keep this Office open to stay online.` : 'Nobody is available, so visitors see "Away" and are asked for WhatsApp/email. Tap Available to start answering live.');
    if (!cur) { page.replaceChildren(top, info, h('div', { class: 'slack' }, side, h('section', { class: 'smain' }, h('p', { class: 'mut', style: 'padding:16px' }, 'When someone writes in the chat on jhoomwave.com (inside Jhoomi), it shows up here.')))); return; }
    const c = list.find((x) => x.id === cur);
    const { data: msgs, error: me } = await sb.from('live_chat_messages').select('*').eq('chat_id', cur).order('id').limit(300); if (me) throw me;
    const head = h('header', { class: 'shead' }, h('b', {}, c.name || 'Visitor'),
      h('small', { class: 'mut' }, [c.contact ? '📞 ' + c.contact + (c.consent ? ' (OK to contact)' : ' (no consent)') : 'No contact given', c.page ? ' · from ' + c.page : '', ' · started ' + fmtDate(c.created_at)].join('')),
      h('button', { type: 'button', class: 'lnk', onclick: async () => { if (await save('live_chats', c.id, { status: c.status === 'open' ? 'closed' : 'open', updated_at: new Date().toISOString() })) rerender(); } }, c.status === 'open' ? 'Close chat' : 'Reopen'));
    const feed = h('div', { class: 'sfeed wcfeed', role: 'log', 'aria-live': 'polite' }, (msgs || []).map((m) => h('div', { class: 'wcm ' + m.sender },
      m.sender === 'staff' ? h('small', {}, (m.author || 'Team') + (m.user_id === ME.user_id ? ' (you)' : '')) : m.sender === 'visitor' ? h('small', {}, c.name || 'Visitor') : null,
      h('p', {}, m.text), h('time', {}, new Date(m.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })))));
    const ta = h('textarea', { id: 'wc-in', maxlength: 1000, rows: 2, placeholder: `Reply to ${c.name || 'the visitor'} as ${firstName()} · JHOOMWAVE` });
    const draft = c.ai_draft ? h('div', { class: 'wcdraft' }, h('span', {}, '✦ AI draft: ' + c.ai_draft), h('button', { type: 'button', class: 'btn2', onclick: () => { ta.value = c.ai_draft; ta.focus(); } }, 'Use draft')) : null;
    const send = async () => { const t = ta.value.trim(); if (!t) return;
      const { error: e2 } = await sb.from('live_chat_messages').insert({ chat_id: c.id, sender: 'staff', author: firstName(), user_id: ME.user_id, text: t });
      if (e2) return fail(e2); ta.value = ''; rerender(); };
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
    const f = h('form', { class: 'scompose' }, draft, h('div', { class: 'srow' }, ta, h('button', { class: 'btn', type: 'submit' }, 'Send')));
    f.addEventListener('submit', (e) => { e.preventDefault(); send(); });
    page.replaceChildren(top, info, h('div', { class: 'slack' }, side, h('section', { class: 'smain' }, head, feed, f)));
    feed.scrollTop = feed.scrollHeight;
    stopLive();
    try { let t = 0; liveSub = sb.channel('office-webchat').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'live_chat_messages' }, () => { clearTimeout(t); t = setTimeout(() => { if (location.hash.slice(1) === 'webchat' && document.activeElement !== ta) rerender(); }, 300); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'live_chats' }, () => { clearTimeout(t); t = setTimeout(() => { if (location.hash.slice(1) === 'webchat' && !ta.value) rerender(); }, 300); }).subscribe(); } catch (e) {}
  }

  // ---------------------------------------------------------------- Live studio cam (a virtual view built from live data; not real CCTV)
  const SPOTS = [[12, 63, 'desk'], [24, 55, 'desk'], [33, 50, 'desk'], [40, 46, 'desk'], [28, 42, 'window'], [47, 57, 'beanbag'], [55, 49, 'sofa'], [62, 49, 'sofa'],
    [53, 62, 'beanbag'], [74, 56, 'dj'], [81, 53, 'dj'], [86, 72, 'pantry'], [93, 66, 'pantry'], [58, 76, 'rug'], [67, 66, 'lounge'], [44, 70, 'rug']];
  const CAMS = [['CAM 01 · STUDIO FLOOR', 1, '50% 50%'], ['CAM 02 · SEA LOUNGE', 1.9, '56% 52%'], ['CAM 03 · DJ CORNER', 2.1, '80% 56%'], ['CAM 04 · PANTRY', 2.2, '88% 68%']];
  let liveTimers = [], soundOn = false, helloAudio = null;
  async function pageLive(page) {
    soundOn = !!(radio.el && !radio.el.paused); // the Sound button shows the real state of the studio music
    liveTimers.forEach((t) => (t && t.clear ? t.clear() : clearInterval(t))); liveTimers = [];
    const [ag, msgs] = await Promise.all([sb.from('agents').select('*').order('sort'), sb.from('messages').select('author,text,at,room').like('room', '%').order('at', { ascending: false }).limit(30)]);
    (ag.data || []).forEach((x) => { if (x.avatar) AV[x.id] = x.avatar; });
    const on = (ag.data || []).filter((x) => x.status !== 'planned' || x.id === 'dog');
    let cam = Number(sessionStorage.getItem('jw_cam') || 0);
    const stage = h('div', { class: 'camstage' }), world = h('div', { class: 'camworld' }, h('img', { class: 'camimg', src: 'media/studio.jpg', alt: 'Virtual JHOOMWAVE studio' }));
    const pins = {};
    on.slice(0, SPOTS.length).forEach((x, i) => {
      const [l, t] = SPOTS[i];
      const pin = h('div', { class: 'pin ' + x.status, style: `left:${l}%;top:${t}%`, tabindex: '0', role: 'button', 'aria-label': 'Say hi to ' + x.name }, h('div', { class: 'bub' }), avatar(x.id, 40), h('span', { class: 'pn' }, x.name));
      pin.querySelector('.bub').textContent = x.now_doing || '';
      const hello = () => {
        Object.values(pins).forEach((q) => q.classList.remove('talk'));
        const first = (ME.name || '').split(' ')[0] || 'boss';
        pin.querySelector('.bub').textContent = x.id === 'dog' ? 'Woof woof! 🐾 *wags tail*' : `Hey ${first}! 👋 ${x.now_doing ? 'Abhi: ' + x.now_doing : 'Sab badhiya!'}`;
        pin.classList.add('talk', 'wave');
        setTimeout(() => pin.classList.remove('wave'), 1200);
        if (soundOn && x.voice && x.voice !== 'dog') { try { if (helloAudio) helloAudio.pause(); helloAudio = new Audio('media/hello_' + x.voice + '.mp3'); helloAudio.volume = 0.8; helloAudio.play().catch(() => {}); } catch (e) {} }
      };
      pin.addEventListener('mouseenter', hello); pin.addEventListener('click', hello); pin.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); hello(); } });
      pins[x.name] = pin; world.append(pin);
    });
    const setCam = () => { const [, z, o] = CAMS[cam]; world.style.transformOrigin = o; world.style.setProperty('--z', z); world.style.transform = `scale(${z})`; label.textContent = CAMS[cam][0]; sessionStorage.setItem('jw_cam', cam); };
    const label = h('span', {}), clock = h('span', { class: 'camclock' });
    const tick = () => { clock.textContent = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) + ' IST'; };
    const ticker = h('div', { class: 'camticker' });
    const feed = (msgs.data || []).slice(0, 12);
    const camBtns = h('div', { class: 'cambtns' }, CAMS.map((c, i) => h('button', { type: 'button', onclick: () => { cam = i; setCam(); } }, 'CAM ' + (i + 1))),
      h('button', { type: 'button', onclick: () => { (stage.requestFullscreen ? stage.requestFullscreen() : Promise.reject()).catch(() => toast('Full screen is not available here')); } }, '⛶ Full screen'),
      h('button', { type: 'button', 'aria-pressed': String(soundOn), onclick: (e) => { soundOn = !soundOn; setRadioPref(soundOn); if (soundOn) { if (!radio.el || !radio.el.src) radioPlay(0); else { if (actx && actx.state !== 'running') actx.resume(); if (radio.el.paused) radio.el.play().catch(() => {}); radioUI(); } } else if (radio.el && !radio.el.paused) { radio.el.pause(); radioUI(); } e.currentTarget.textContent = soundOn ? '🔊 Sound on' : '🔈 Sound off'; e.currentTarget.setAttribute('aria-pressed', String(soundOn)); } }, soundOn ? '🔊 Sound on' : '🔈 Sound off'));
    stage.append(world, h('div', { class: 'scan', 'aria-hidden': 'true' }), h('div', { class: 'vig', 'aria-hidden': 'true' }),
      h('div', { class: 'hud tl' }, h('span', { class: 'rec' }, '● REC'), label), h('div', { class: 'hud tr' }, clock), h('div', { class: 'hud bl' }, camBtns),
      h('div', { class: 'hud br' }, h('span', { class: 'mut small' }, 'Virtual studio cam · built live from the team’s real status and chat')), ticker);
    page.replaceChildren(h('div', { class: 'sech' }, h('h1', {}, '📹 Live studio cam'), h('small', {}, `${on.length} at their spots · hover or tap anyone to say hi`)), stage);
    setCam(); tick();
    // speech bubbles cycle between "now doing" and the latest chat lines
    let k = 0;
    liveTimers.push(setInterval(tick, 1000));
    liveTimers.push(setInterval(() => {
      const names = Object.keys(pins); if (!names.length) return;
      const m = feed[k % Math.max(1, feed.length)]; k++;
      Object.values(pins).forEach((p) => p.classList.remove('talk'));
      const pin = m && pins[m.author] ? pins[m.author] : pins[names[k % names.length]];
      if (m && pins[m.author]) { pin.querySelector('.bub').textContent = (m.room !== 'team' && !m.room.startsWith('dm-') ? '#' + m.room + ' · ' : '') + m.text.slice(0, 90); }
      pin.classList.add('talk');
      if (m) { ticker.textContent = `💬 ${m.author}: ${m.text.slice(0, 110)}`; }
    }, 3500));
    const calm = !matchMedia('(prefers-reduced-motion: no-preference)').matches;
    if (!calm) world.classList.add('pan');
    // ambient life: sea shimmer, string lights, chai steam, neon glow on the beat, a music equalizer
    world.append(h('div', { class: 'sea', 'aria-hidden': 'true' }), h('div', { class: 'neonglow', 'aria-hidden': 'true' }),
      h('div', { class: 'steam', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
      h('div', { class: 'lights', 'aria-hidden': 'true' }, Array.from({ length: 18 }, (_, i) => { const d = h('i'); d.style.cssText = `left:${4 + i * 5.3}%;top:${3 + Math.sin(i * 0.9) * 2.5 + (i % 2) * 1.5}%;animation-delay:${(i * 0.37) % 2}s`; return d; })));
    const eqv = h('div', { class: 'cameq', 'aria-hidden': 'true' }, Array.from({ length: 28 }, () => h('i'))); stage.append(eqv);
    const glow = world.querySelector('.neonglow'), bars = [...eqv.children];
    let raf = 0; const loop = () => { raf = requestAnimationFrame(loop); const lv = radioLevel(), b = radioBands(bars.length);
      glow.style.opacity = String(0.35 + Math.min(0.65, lv * 1.6)); bars.forEach((x, i) => { x.style.height = (b ? 6 + b[i] * 60 : 4) + 'px'; }); };
    if (!calm) { loop(); liveTimers.push({ clear: () => cancelAnimationFrame(raf) }); }
    // people move a little; someone takes a chai break; Bruno wanders; cameras cycle like CCTV
    const free = SPOTS.slice(on.length);
    const pantry = [[86, 72], [90, 69], [93, 66]];
    liveTimers.push(setInterval(() => {
      const names = Object.keys(pins).filter((n) => n !== 'Bruno'); if (!names.length || calm) return;
      const n = names[Math.floor(Math.random() * names.length)], pin = pins[n], home = [pin.style.left, pin.style.top], [pl, pt] = pantry[Math.floor(Math.random() * pantry.length)];
      pin.classList.add('walk'); pin.style.left = pl + '%'; pin.style.top = pt + '%'; pin.querySelector('.bub').textContent = '☕ Chai break!'; pin.classList.add('talk');
      setTimeout(() => { pin.style.left = home[0]; pin.style.top = home[1]; pin.classList.remove('talk'); setTimeout(() => pin.classList.remove('walk'), 2600); }, 7000);
    }, 16000));
    if (pins.Bruno) liveTimers.push(setInterval(() => { if (calm) return; const sp = (free.length ? free : SPOTS)[Math.floor(Math.random() * (free.length || SPOTS.length))]; pins.Bruno.classList.add('walk'); pins.Bruno.style.left = sp[0] + '%'; pins.Bruno.style.top = sp[1] + '%'; }, 9000));
    // live task board overlay (control-room style)
    const board = h('aside', { class: 'taskhud' });
    const pref = sessionStorage.getItem('jw_taskhud'); let showBoard = pref ? pref !== 'off' : innerWidth > 640; board.hidden = !showBoard;
    async function fillBoard() {
      const day = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
      const [td, ac, ag2] = await Promise.all([sb.from('todos').select('*').eq('day', day), sb.from('activity').select('*').order('at', { ascending: false }).limit(8), sb.from('agents').select('id,name,now_doing,status').order('sort')]);
      const todos = td.data || [], rows = [];
      for (const a of ag2.data || []) {
        const mine = todos.filter((t) => t.agent_id === a.id); if (!mine.length && a.status === 'planned') continue;
        const done = mine.filter((t) => t.status === 'done').length, doing = mine.find((t) => t.status === 'doing');
        const bar = h('i'); bar.style.width = (mine.length ? (done / mine.length) * 100 : 0) + '%';
        rows.push(h('li', {}, avatar(a.id, 26), h('div', { class: 'tl' }, h('b', {}, a.name), h('span', {}, doing ? '🔨 ' + doing.title : (a.now_doing || '—')), h('div', { class: 'tbar' }, bar)), h('small', {}, mine.length ? `${done}/${mine.length}` : '')));
      }
      board.replaceChildren(h('div', { class: 'th' }, h('span', { class: 'rec' }, '●'), ' LIVE TASKS ', h('small', {}, `${todos.filter((t) => t.status === 'done').length}/${todos.length} done today`)),
        h('ul', { class: 'tlist' }, rows), h('div', { class: 'th2' }, '⚡ Just now'),
        h('ul', { class: 'tfeed' }, (ac.data || []).slice(0, 5).map((x) => h('li', {}, h('b', {}, x.who + ' '), x.what.slice(0, 90), h('small', {}, ' · ' + ago(x.at))))));
    }
    stage.append(board); fillBoard(); liveTimers.push(setInterval(fillBoard, 60000));
    const boardBtn = h('button', { type: 'button', onclick: (e) => { showBoard = !showBoard; board.hidden = !showBoard; sessionStorage.setItem('jw_taskhud', showBoard ? 'on' : 'off'); e.currentTarget.textContent = showBoard ? '📋 Tasks on' : '📋 Tasks off'; } }, showBoard ? '📋 Tasks on' : '📋 Tasks off');
    let auto = sessionStorage.getItem('jw_autocam') !== 'off';
    const autoBtn = h('button', { type: 'button', onclick: (e) => { auto = !auto; sessionStorage.setItem('jw_autocam', auto ? 'on' : 'off'); e.currentTarget.textContent = auto ? '🔁 Auto' : '⏸ Auto'; } }, auto ? '🔁 Auto' : '⏸ Auto');
    camBtns.prepend(autoBtn, boardBtn);
    liveTimers.push(setInterval(() => { if (auto) { cam = (cam + 1) % CAMS.length; setCam(); } }, 15000));
    stopLive();
    try { liveSub = sb.channel('office-live').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (pl) => { const m = pl.new; if (m && m.text) { feed.unshift(m); k = 0; } }).subscribe(); } catch (e) {}
  }

  // ---------------------------------------------------------------- Meetings + goals
  async function pageMeetings(page) {
    const [mt, cal] = await Promise.all([sb.from('meetings').select('*').order('at', { ascending: false }).limit(30), sb.from('celebrations').select('*').gte('day', new Date().toISOString().slice(0, 10)).order('day').limit(8)]);
    if (mt.error) throw mt.error;
    const KIND = { huddle: '⚡ Huddle', weekly: '📣 Monday all-hands', celebration: '🎉 Celebration', review: '🔍 Review', party: '🪩 Office party', trip: '✈️ Team trip', meal: '🍽️ Team meal' };
    const agendaIn = h('input', { id: 'agenda-in', maxlength: 300, placeholder: 'Add a topic for the next meeting' });
    const af = h('form', { class: 'composer one' }, agendaIn, h('button', { class: 'btn', type: 'submit' }, 'Add to agenda'));
    af.addEventListener('submit', async (e) => { e.preventDefault(); const t = agendaIn.value.trim(); if (!t) return;
      const { error } = await sb.from('messages').insert({ room: 'agenda', author: ME.name || ME.email, author_kind: 'staff', user_id: ME.user_id, text: t });
      if (error) return fail(error); agendaIn.value = ''; toast('Added to the agenda'); });
    page.replaceChildren(h('div', { class: 'sech' }, h('h1', {}, '📅 Meetings'), h('small', {}, 'Huddle every 4 hours · all-hands every Monday · notes saved here')), af,
      (mt.data || []).length ? h('div', { class: 'meets' }, mt.data.map((x) => h('details', { class: 'meet', open: x === mt.data[0] }, h('summary', {}, h('span', { class: 'chip' }, KIND[x.kind] || x.kind), ' ', h('b', {}, x.title), h('small', { class: 'mut' }, ' · ' + fmtDate(x.at))), x.agenda ? h('p', { class: 'mut small' }, 'Agenda: ' + x.agenda) : null, h('div', { class: 'notes' }, x.notes || 'No notes.'))))
        : h('p', { class: 'mut' }, 'The first huddle notes appear here after the next run.'),
      h('h2', {}, '🎉 Coming up'), h('div', { class: 'chips2' }, (cal.data || []).map((c) => h('div', { class: 'kchip' }, h('span', { class: 'e' }, c.emoji || '🎉'), h('div', {}, h('div', { class: 'v' }, c.name), h('div', { class: 'l' }, new Date(c.day + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })))))));
  }

  // ---------------------------------------------------------------- Tech board
  async function pageTech(page) {
    const { data, error } = await sb.from('backlog').select('*').order('status').order('priority').order('created_at', { ascending: false }).limit(200); if (error) throw error;
    const cols = [['todo', '📝 To do'], ['doing', '🔨 Doing'], ['review', '👀 Review'], ['done', '✅ Done']];
    page.replaceChildren(h('div', { class: 'sech' }, h('h1', {}, '🛠️ Tech board'), h('small', {}, 'Riya, Ishaan, Tara, Rohan and Kiara: bugs, designs and builds')),
      h('div', { class: 'kanban' }, cols.map(([k, label]) => h('section', { class: 'kcol' }, h('h3', {}, label + ' ', h('small', { class: 'mut' }, String((data || []).filter((x) => x.status === k).length))),
        (data || []).filter((x) => x.status === k).map((x) => h('article', { class: 'kcard p' + x.priority }, h('div', { class: 'small mut' }, `${x.kind} · ${x.area || 'general'} · P${x.priority}`), h('b', {}, x.title), x.detail ? h('details', {}, h('summary', { class: 'small' }, 'Details'), h('p', { class: 'small' }, x.detail)) : null, h('div', { class: 'small mut' }, (x.owner ? x.owner + ' · ' : '') + ago(x.updated_at))))))));
  }

  // ---------------------------------------------------------------- Leads
  const LEAD_ST = ['new', 'contacted', 'demo', 'proposal', 'won', 'lost'];
  async function pageLeads(page) {
    const filter = sessionStorage.getItem('jw_lead_f') || 'open';
    let q = sb.from('leads').select('*').order('created_at', { ascending: false }).limit(300);
    if (filter === 'open') q = q.not('status', 'in', '(won,lost)'); else if (filter !== 'all') q = q.eq('status', filter);
    const { data, error } = await q; if (error) throw error;
    const f = statusSelect(filter, ['open', 'all', ...LEAD_ST], (v) => { sessionStorage.setItem('jw_lead_f', v); rerender(); });
    page.replaceChildren(
      h('div', { class: 'bar' }, h('h1', { class: 'grow' }, 'Leads'), h('label', { for: 'lf' }, 'Show'), Object.assign(f, { id: 'lf' })),
      h('p', { class: 'mut' }, 'Contact only people who agreed or who wrote to us first. The AI drafts; a person sends.'),
      addForm('➕ Add a lead', [
        { k: 'name', label: 'Name *', req: true, max: 120 }, { k: 'business', label: 'Business' }, { k: 'phone', label: 'Phone', max: 40 },
        { k: 'email', label: 'Email' }, { k: 'city', label: 'City', max: 80 },
        { k: 'segment', label: 'Type', options: ['planner', 'dj', 'bakery', 'venue', 'corporate', 'school', 'couple', 'family', 'creator', 'other'] },
        { k: 'source', label: 'Came from', options: ['manual', 'instagram', 'whatsapp', 'referral', 'event', 'website'] },
        { k: 'need', label: 'What they need', area: true },
      ], async (v) => { const { error: e } = await sb.from('leads').insert(v); if (e) { fail(e); return false; } toast('Lead added'); return true; }),
      table([
        { t: 'Lead', v: (r) => [h('b', {}, r.name), ' ', r.source === 'ai_research' ? h('span', { class: 'chip ' + (r.verified ? 'ok' : 'warn'), title: r.verify_note || 'Not checked yet' }, r.verified ? '✓ Verified real' : 'Not verified') : null,
          r.business && r.business !== r.name ? h('div', { class: 'sub' }, r.business) : null, h('div', { class: 'sub' }, `${r.segment} · ${r.source}${r.city ? ' · ' + r.city : ''}`),
          /^https:\/\//.test(r.source_url || '') ? h('a', { class: 'sub', href: r.source_url, target: '_blank', rel: 'noopener noreferrer' }, 'Source ↗') : null,
          r.verify_note ? h('div', { class: 'sub' }, r.verify_note) : null] },
        { t: 'Contact', v: (r) => [r.phone ? h('div', {}, r.phone) : null, r.email ? h('div', {}, r.email) : null, h('div', { class: 'sub' }, r.consent ? 'OK to contact' : 'No consent yet')] },
        { t: 'Need', v: (r) => [r.need || '', r.ai_summary ? h('div', { class: 'sub' }, 'AI: ' + r.ai_summary) : null] },
        { t: 'Status', v: (r) => statusSelect(r.status, LEAD_ST, (s) => save('leads', r.id, { status: s })) },
        { t: 'Follow up', v: (r) => { const d = h('input', { type: 'date', value: r.next_follow_up || '', 'aria-label': 'Next follow-up' }); d.addEventListener('change', () => save('leads', r.id, { next_follow_up: d.value || null })); return d; } },
      ], data, 'No leads here yet.'));
  }

  // ---------------------------------------------------------------- Customers (website accounts at jhoomwave.com/account)
  async function pageCustomers(page) {
    const { data, error } = await sb.rpc('customers_admin'); if (error) throw error;
    const rows = data || [], weekAgo = Date.now() - 7 * 864e5;
    const n = (f) => rows.filter(f).length;
    const LANG = { hinglish: 'Hinglish', hindi: 'Hindi', punjabi: 'Punjabi', english: 'English' };
    const peopleBox = async (id, td) => {
      const { data: ps } = await sb.from('people').select('name,relation,pronunciation,birthday,anniversary').eq('user_id', id).order('created_at');
      td.replaceChildren(...((ps || []).length ? ps.map((p) => h('div', { class: 'sub' }, `${p.name}${p.relation ? ' (' + p.relation + ')' : ''}${p.pronunciation ? ' · say ' + p.pronunciation : ''}${p.birthday ? ' · 🎂 ' + p.birthday : ''}${p.anniversary ? ' · 💍 ' + p.anniversary : ''}`)) : [h('div', { class: 'sub' }, 'No people saved.')]));
    };
    const stat = (v, l) => h('div', { class: 'kchip' }, h('div', {}, h('div', { class: 'v' }, String(v)), h('div', { class: 'l' }, l)));
    const since = new Date(Date.now() - 30 * 864e5).toISOString();
    const vq = await sb.from('visits').select('anon_id,at,region,page,ref,utm,is_return').gte('at', since).order('at', { ascending: false }).limit(5000);
    const vs = vq.error ? [] : (vq.data || []), dayAgo = Date.now() - 864e5;
    const uniq = (arr) => new Set(arr.map((v) => v.anon_id)).size;
    const top = (key) => { const c = {}; vs.forEach((v) => { const k = v[key] || '(direct)'; c[k] = (c[k] || 0) + 1; }); return Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => `${k} ${n}`).join(' · ') || '—'; };
    const visitBox = vq.error ? null : h('section', { class: 'board', style: 'margin:14px 0' },
      h('div', { class: 'sech' }, h('h2', {}, '🌍 Website visitors'), h('small', {}, 'only people who tapped OK on the cookie notice · last 30 days')),
      h('div', { class: 'chips2' }, stat(uniq(vs.filter((v) => new Date(v.at) > dayAgo)), 'Visitors today'), stat(uniq(vs.filter((v) => new Date(v.at) > weekAgo)), 'Visitors 7 days'), stat(uniq(vs), 'Visitors 30 days'), stat(vs.length ? Math.round((uniq(vs.filter((v) => v.is_return)) / uniq(vs)) * 100) + '%' : '—', 'Came back')),
      h('p', { class: 'small' }, h('b', {}, 'Regions: '), top('region')), h('p', { class: 'small' }, h('b', {}, 'Pages: '), top('page')), h('p', { class: 'small' }, h('b', {}, 'Came from: '), top('ref')), h('p', { class: 'small' }, h('b', {}, 'Campaigns: '), top('utm')));
    const [wp, wh, wv, wb] = await Promise.all([sb.from('wish_pages').select('slug,title'), sb.from('wish_hearts').select('slug'), sb.from('wish_views').select('slug'), sb.from('wish_blessings').select('id,slug,name,msg,at,hidden,approved').order('at', { ascending: false }).limit(300)]);
    const cnt = (q, slug) => (q.data || []).filter((r) => r.slug === slug).length;
    const wishBox = wp.error ? null : h('section', { class: 'board', style: 'margin:14px 0' },
      h('div', { class: 'sech' }, h('h2', {}, '💌 Wish pages'), h('small', {}, 'hearts, views and blessings (आशीर्वाद) from family links')),
      ...(wp.data || []).map((w) => h('details', { class: 'more' },
        h('summary', {}, `${w.title} · ❤️ ${cnt(wh, w.slug)} · 👀 ${cnt(wv, w.slug)} · 🙏 ${(wb.data || []).filter((b) => b.slug === w.slug && b.approved && !b.hidden).length}` + ((n) => n ? ` · ⏳ ${n} waiting for approval` : '')((wb.data || []).filter((b) => b.slug === w.slug && !b.approved && !b.hidden).length)),
        h('p', { class: 'small' }, h('a', { href: 'https://jhoomwave.com/wish/' + w.slug + '/', target: '_blank', rel: 'noopener' }, 'Open page ↗')),
        ...(wb.data || []).filter((b) => b.slug === w.slug).map((b) => h('div', { class: 'sub', style: 'margin:6px 0;' + (b.hidden ? 'opacity:.5' : '') },
          b.approved ? null : h('span', { class: 'nbadge' }, '⏳ waiting'), ' ',
          h('b', {}, b.name), ' · ' + ago(b.at) + ' — ', b.msg, ' ',
          b.approved || b.hidden ? null : h('button', { type: 'button', class: 'lnk', onclick: async (e) => { const { error: er } = await sb.from('wish_blessings').update({ approved: true }).eq('id', b.id); if (er) { e.target.textContent = 'Not allowed'; return; } b.approved = true; e.target.textContent = '✓ Approved'; e.target.disabled = true; const bd = e.target.parentNode.querySelector('.nbadge'); if (bd) bd.remove(); } }, '✓ Approve'), ' ',
          h('button', { type: 'button', class: 'lnk', onclick: async (e) => { const { error: er } = await sb.from('wish_blessings').update({ hidden: !b.hidden }).eq('id', b.id); if (er) { e.target.textContent = 'Not allowed'; return; } b.hidden = !b.hidden; e.target.textContent = b.hidden ? 'Show again' : 'Hide'; e.target.parentNode.style.opacity = b.hidden ? '.5' : '1'; } }, b.hidden ? 'Show again' : 'Hide'))))));
    page.replaceChildren(
      h('h1', {}, 'Customers'),
      h('p', { class: 'mut' }, 'People who signed up at jhoomwave.com/account. Contact them only about their own orders, or with offers if they ticked "offers".'),
      h('div', { class: 'chips2' }, stat(rows.length, 'Signed up'), stat(n((r) => new Date(r.joined_at) > weekAgo), 'New this week'), stat(n((r) => r.name), 'Finished setup'),
        stat(n((r) => r.orders_count > 0), 'Asked for a song'), stat(n((r) => r.offers_ok), 'OK with offers'), stat(n((r) => r.voice_interest), 'My voice waitlist')),
      visitBox,
      wishBox,
      table([
        { t: 'Customer', v: (r) => [h('b', {}, r.name || '(setup not finished)'), h('div', { class: 'sub' }, r.email || ''), r.phone ? h('div', { class: 'sub' }, '📞 ' + r.phone) : null] },
        { t: 'Joined', v: (r) => [fmtDate(r.joined_at), h('div', { class: 'sub' }, 'last seen ' + (r.last_sign_in ? ago(r.last_sign_in) : '—'))] },
        { t: 'Likes', v: (r) => [LANG[r.language] || '—', r.offers_ok ? h('div', { class: 'sub' }, '✓ offers OK') : null, r.voice_interest ? h('div', { class: 'sub' }, '🎙️ wants My voice') : null] },
        { t: 'Songs', v: (r) => r.orders_count ? h('a', { href: '#orders' }, `${r.orders_count} request${r.orders_count > 1 ? 's' : ''} →`) : '0' },
        { t: 'People', v: (r) => { const td = h('div', {}); if (!r.people_count) return '0'; const b = h('button', { type: 'button', class: 'lnk', onclick: () => peopleBox(r.user_id, td) }, `Show ${r.people_count}`); td.append(b); return td; } },
      ], rows, 'No customers yet. Share jhoomwave.com/account!'));
  }

  // ---------------------------------------------------------------- Enquiries
  async function pageEnquiries(page) {
    const { data, error } = await sb.from('enquiries').select('*').order('created_at', { ascending: false }).limit(200); if (error) throw error;
    page.replaceChildren(h('h1', {}, 'Enquiries'), h('p', { class: 'mut' }, 'Questions from the website, Instagram and WhatsApp. Open ones first need an answer.'),
      table([
        { t: 'When', v: (r) => [fmtDate(r.created_at), h('div', { class: 'sub' }, `${r.channel} · ${r.kind.replace('_', ' ')}`)] },
        { t: 'From', v: (r) => [r.name || '—', h('div', { class: 'sub' }, r.contact || '')] },
        { t: 'Message', v: (r) => [r.message, r.reply_draft ? h('details', {}, h('summary', { class: 'sub' }, 'AI reply draft'), h('p', {}, r.reply_draft)) : null] },
        { t: 'Status', v: (r) => statusSelect(r.status, ['open', 'answered', 'closed', 'spam'], (s) => save('enquiries', r.id, { status: s })) },
      ], data.sort((a, b) => (a.status !== 'open') - (b.status !== 'open')), 'No enquiries yet.'));
  }

  // ---------------------------------------------------------------- Orders
  async function pageOrders(page) {
    const { data, error } = await sb.from('orders').select('*').order('created_at', { ascending: false }).limit(200); if (error) throw error;
    async function songLink(r) {
      const days = C.songLinkDays || 7;
      const { data: d, error: e } = await sb.storage.from('songs').createSignedUrl(r.song_path, days * 86400, { download: true });
      if (e) return fail(e);
      try { await navigator.clipboard.writeText(d.signedUrl); toast(`Link copied. It works for ${days} days.`); } catch (x) { prompt('Copy this link', d.signedUrl); }
    }
    page.replaceChildren(h('h1', {}, 'Orders'), h('p', { class: 'mut' }, 'Every paid song. Before delivery, listen once: is the name said right?'),
      table([
        { t: 'When', v: (r) => fmtDate(r.created_at) },
        { t: 'Customer', v: (r) => [r.customer_name, h('div', { class: 'sub' }, r.contact || '')] },
        { t: 'Song', v: (r) => [r.product, h('div', { class: 'sub' }, Object.entries(r.details || {}).map(([k, v]) => `${k}: ${v}`).join(' · '))] },
        { t: 'Price', v: (r) => [inr(r.price_inr), r.payment_ref ? h('div', { class: 'sub' }, r.payment_ref) : null] },
        { t: 'Status', v: (r) => statusSelect(r.status, ['new', 'paid', 'making', 'quality_check', 'delivered', 'refunded', 'cancelled'], (s) => save('orders', r.id, { status: s })) },
        { t: 'File', v: (r) => (r.song_path ? h('button', { class: 'btn2', type: 'button', onclick: () => songLink(r) }, 'Copy customer link') : h('span', { class: 'sub' }, 'Not ready')) },
      ], data, 'No orders yet. They appear here once checkout is live.'));
  }

  // ---------------------------------------------------------------- Social
  async function pageSocial(page) {
    const [p, s] = await Promise.all([sb.from('social_posts').select('*').order('planned_for', { ascending: true, nullsFirst: false }).limit(200), sb.rpc('lead_stats')]);
    if (p.error) throw p.error;
    const bySource = {}; for (const r of s.data || []) bySource[r.source] = (bySource[r.source] || 0) + Number(r.n);
    page.replaceChildren(h('h1', {}, 'Social media'),
      h('h2', {}, 'Leads by where they came from'),
      h('div', { class: 'tiles' }, Object.keys(bySource).length ? Object.entries(bySource).map(([k, v]) => h('div', { class: 'tile' }, h('span', { class: 'l' }, k), h('span', { class: 'v' }, v))) : h('p', { class: 'mut' }, 'No leads yet.')),
      h('h2', {}, 'Content plan'),
      addForm('➕ Plan a post', [
        { k: 'title', label: 'Post *', req: true }, { k: 'platform', label: 'Where', options: ['instagram', 'facebook', 'youtube', 'whatsapp', 'other'] },
        { k: 'planned_for', label: 'Date', type: 'date' }, { k: 'caption', label: 'Caption', area: true, max: 4000 },
      ], async (v) => { const { error: e } = await sb.from('social_posts').insert(v); if (e) { fail(e); return false; } toast('Post planned'); return true; }),
      table([
        { t: 'Date', v: (r) => r.planned_for || '—' },
        { t: 'Post', v: (r) => [h('b', {}, r.title), h('div', { class: 'sub' }, r.platform), r.caption ? h('details', {}, h('summary', { class: 'sub' }, 'Caption'), h('p', {}, r.caption)) : null] },
        { t: 'Status', v: (r) => statusSelect(r.status, ['idea', 'draft', 'approved', 'posted', 'dropped'], (st) => save('social_posts', r.id, { status: st })) },
        { t: 'Results', v: (r) => Object.entries(r.results || {}).map(([k, v]) => `${k}: ${v}`).join(' · ') || '—' },
      ], p.data, 'No posts planned yet.'));
  }

  // ---------------------------------------------------------------- Team (owner)
  async function pageTeam(page) {
    const [m, i] = await Promise.all([sb.from('members').select('*').order('created_at'), sb.from('invites').select('*').order('created_at', { ascending: false })]);
    if (m.error) throw m.error;
    page.replaceChildren(h('h1', {}, 'Team access'),
      h('p', { class: 'mut' }, 'Each person sees only their part. Everyone needs the email code and an authenticator app to get in.'),
      table([
        { t: 'Person', v: (r) => [h('b', {}, r.name || r.email), h('div', { class: 'sub' }, r.email)] },
        { t: 'Role', v: (r) => (r.user_id === ME.user_id ? h('span', { class: 'chip' }, r.role + ' (you)') : statusSelect(r.role, ['owner', 'marketing', 'sales', 'support', 'viewer'], (x) => save('members', r.user_id, { role: x }, 'user_id'))) },
        { t: 'Access', v: (r) => (r.user_id === ME.user_id ? 'On' : statusSelect(r.active ? 'on' : 'off', ['on', 'off'], (x) => save('members', r.user_id, { active: x === 'on' }, 'user_id'))) },
      ], m.data, 'No members.'),
      h('h2', {}, 'Invite someone'),
      h('p', { class: 'mut small' }, 'Add their email and role here. Their login is then created by the AI (or in Supabase → Authentication → Invite user). They get exactly this role.'),
      addForm('➕ New invite', [
        { k: 'email', label: 'Email *', req: true, type: 'email' }, { k: 'name', label: 'Name', max: 120 },
        { k: 'role', label: 'Role', options: ['marketing', 'sales', 'support', 'viewer'] },
      ], async (v) => { v.email = v.email.toLowerCase(); const { error: e } = await sb.from('invites').insert(v); if (e) { fail(e); return false; } toast('Invite saved'); return true; }),
      table([
        { t: 'Email', v: (r) => r.email }, { t: 'Role', v: (r) => r.role },
        { t: 'Status', v: (r) => (r.used_at ? 'Joined ' + fmtDate(r.used_at) : 'Waiting for login') },
        { t: '', v: (r) => (r.used_at ? '' : h('button', { class: 'btn2', type: 'button', onclick: async () => { const { error: e } = await sb.from('invites').delete().eq('email', r.email); if (e) fail(e); else rerender(); } }, 'Cancel')) },
      ], i.data || [], 'No pending invites.'));
  }

  // ---------------------------------------------------------------- Audit (owner)
  async function pageAudit(page) {
    const { data, error } = await sb.from('audit_log').select('*').order('at', { ascending: false }).limit(150); if (error) throw error;
    page.replaceChildren(h('h1', {}, 'Audit log'), h('p', { class: 'mut' }, 'Every change, by whom (staff, the AI, or the website form). Newest first.'),
      table([{ t: 'When', v: (r) => fmtDate(r.at) }, { t: 'Who', v: (r) => r.actor }, { t: 'What', v: (r) => `${r.action} ${r.table_name}` }, { t: 'Row', v: (r) => h('code', {}, (r.row_id || '').slice(0, 12)) }], data, 'Nothing yet.'));
  }

  // ---------------------------------------------------------------- Asset Vault (owner): every song, set, video and image, rights-labelled
  // Files are in the private bucket 'vault'; play/download only through short-lived signed links made for the signed-in owner.
  const RIGHTS = {
    own_original: ['✅ Public kar sakte hain', 'ok', 'JHOOMWAVE ka apna AI-original. Website/Instagram pe daal sakte hain.'],
    client: ['🤝 Client ki permission chahiye', 'warn', 'Client ke liye banaya. Client ka OK mile tabhi public.'],
    private_only: ['🔒 Sirf private — kabhi public nahi', 'bad', 'Isme khareeda hua / doosron ka music hai. Kabhi public nahi ho sakta.'],
  };
  const KINDS = { song: '🎵 Song', dj_set: '🎧 DJ set', drop: '📢 Drop', video: '🎬 Video', image: '🖼️ Image', doc: '📄 Doc', other: '📦 Other' };
  const VST = ['draft', 'approved', 'public'];
  const mb = (b) => (b == null ? '' : (b / 1048576).toFixed(b < 10485760 ? 1 : 0) + ' MB');
  const mmss = (s) => (s == null ? '' : Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0'));
  async function vaultLink(a, download) {
    const name = download ? (a.title.replace(/[^\w\- ]+/g, '').trim() || 'jhoomwave') + (a.storage_path.match(/\.[a-z0-9]+$/) || [''])[0] : undefined;
    const { data, error } = await sb.storage.from('vault').createSignedUrl(a.storage_path, download ? 300 : 900, download ? { download: name } : undefined);
    if (error || !data) { fail(error || new Error('no link')); return null; }
    return data.signedUrl;
  }
  async function pageVault(page) {
    const { data, error } = await sb.from('assets').select('*').order('collection').order('title').limit(2000); if (error) throw error;
    const rows = data || [];
    let f = { q: '', collection: '', kind: '', rights: '', status: '' };
    try { f = Object.assign(f, JSON.parse(sessionStorage.getItem('jw_vault_f') || '{}')); } catch (e) {}
    const used = rows.reduce((t, r) => t + Number(r.size_bytes || 0), 0);
    const cnt = (k, v) => rows.filter((r) => r[k] === v).length;
    const stat = (v, l) => h('div', { class: 'kchip' }, h('div', {}, h('div', { class: 'v' }, String(v)), h('div', { class: 'l' }, l)));
    const opts = (k, label, values, names) => {
      const s = h('select', { 'aria-label': label, 'data-f': k }, h('option', { value: '' }, label + ': sab'), values.map((v) => h('option', { value: v, selected: f[k] === v }, names ? names(v) : v)));
      s.addEventListener('change', () => { f[k] = s.value; apply(); });
      return s;
    };
    const search = h('input', { type: 'search', placeholder: '🔎 Gaana, set, video dhoondo…', 'aria-label': 'Search the vault', value: f.q, maxlength: 80 });
    search.addEventListener('input', () => { f.q = search.value; apply(); });
    const list = h('div', { class: 'vlist' });
    const count = h('p', { class: 'small mut', role: 'status' });
    function card(a) {
      const r = RIGHTS[a.rights] || RIGHTS.private_only;
      const media = h('div', { class: 'vmedia' });
      const st = h('select', { 'aria-label': 'Status of ' + a.title, disabled: a.rights === 'private_only' }, VST.map((v) => h('option', { value: v, selected: v === a.status, disabled: v === 'public' && a.rights === 'private_only' }, v)));
      st.addEventListener('change', async () => {
        const v = st.value;
        if (v === 'public' && a.rights === 'client' && !confirm('Client ne public karne ka OK diya hai? Sirf tab hi "public" chuno.')) { st.value = a.status; return; }
        const { error: e } = await sb.from('assets').update({ status: v }).eq('id', a.id);
        if (e) { st.value = a.status; return fail(e); }
        a.status = v; toast('Status: ' + v + ' (website pe abhi kuch publish nahi hota)'); apply();
      });
      const play = h('button', { type: 'button', class: 'btn2', onclick: async () => {
        if (media.firstChild) { media.replaceChildren(); play.textContent = playLabel; return; }
        const u = await vaultLink(a, false); if (!u) return;
        const el = a.kind === 'image' || /^image\//.test(a.mime || '') ? h('img', { src: u, alt: a.title, loading: 'lazy' })
          : /^video\//.test(a.mime || '') ? h('video', { src: u, controls: true, playsinline: true, preload: 'metadata' })
          : /^audio\//.test(a.mime || '') ? h('audio', { src: u, controls: true, preload: 'metadata' }) : h('p', { class: 'small mut' }, 'Is file ka preview nahi hai, Download karo.');
        media.replaceChildren(el); play.textContent = '✕ Band karo';
        if (el.play) { try { if (radio.el && !radio.el.paused) radio.el.pause(); radioUI(); } catch (e) {} el.play().catch(() => {}); }
      } });
      const playLabel = a.kind === 'image' || /^image\//.test(a.mime || '') ? '👁️ Dekho' : /^(audio|video)\//.test(a.mime || '') ? '▶ Chalao' : '👁️ Dekho';
      play.textContent = playLabel;
      const dl = h('button', { type: 'button', class: 'btn2', onclick: async () => { const u = await vaultLink(a, true); if (u) { const x = h('a', { href: u, rel: 'noopener' }); document.body.append(x); x.click(); x.remove(); } } }, '⬇ Download');
      return h('article', { class: 'vcard r-' + a.rights },
        h('div', { class: 'vhd' }, h('b', { class: 'vt' }, a.title), h('span', { class: 'chip ' + r[1], title: r[2] }, r[0])),
        h('div', { class: 'small mut' }, [KINDS[a.kind] || a.kind, a.collection, mmss(a.duration_s), mb(a.size_bytes)].filter(Boolean).join(' · ')),
        a.notes ? h('div', { class: 'small' }, a.notes) : null,
        h('div', { class: 'vact' }, play, dl, h('label', { class: 'vst' }, 'Status ', st)),
        a.rights === 'private_only' ? h('div', { class: 'small mut' }, '🔒 Private file: status "public" ho hi nahi sakta (database bhi rok deta hai).') : null,
        media);
    }
    function apply() {
      try { sessionStorage.setItem('jw_vault_f', JSON.stringify(f)); } catch (e) {}
      const q = f.q.trim().toLowerCase();
      const shown = rows.filter((r) => (!f.collection || r.collection === f.collection) && (!f.kind || r.kind === f.kind) && (!f.rights || r.rights === f.rights) && (!f.status || r.status === f.status)
        && (!q || [r.title, r.collection, r.notes, r.storage_path].join(' ').toLowerCase().includes(q)));
      count.textContent = `${shown.length} of ${rows.length} files`;
      const groups = {}; shown.forEach((r) => { (groups[r.collection] = groups[r.collection] || []).push(r); });
      list.replaceChildren(...(shown.length ? Object.entries(groups).map(([c, items]) => h('section', { class: 'vgroup' }, h('h2', {}, c, ' ', h('small', { class: 'mut' }, String(items.length))), h('div', { class: 'vgrid' }, items.map(card))))
        : [h('p', { class: 'empty' }, rows.length ? 'Is filter mein kuch nahi mila.' : 'Vault abhi khaali hai. AI upload script chalne ke baad yahan sab dikhega.')]));
    }
    const cols = [...new Set(rows.map((r) => r.collection))].sort();
    page.replaceChildren(
      h('div', { class: 'sech' }, h('h1', {}, '🗄️ Asset Vault'), h('small', {}, 'Sirf founder ke liye · har file private · link 15 min mein expire')),
      h('div', { class: 'chips2' }, stat(rows.length, 'Files'), stat(mb(used) + ' / 1024 MB', 'Storage used (free plan)'),
        stat(cnt('rights', 'own_original'), '✅ Public kar sakte hain'), stat(cnt('rights', 'client'), '🤝 Client OK chahiye'), stat(cnt('rights', 'private_only'), '🔒 Sirf private')),
      h('details', { class: 'more vhelp' }, h('summary', {}, 'Rights labels ka matlab'), h('ul', { class: 'small' }, Object.values(RIGHTS).map((r) => h('li', {}, h('b', {}, r[0]), ' — ', r[2])),
        h('li', {}, 'Status: draft (kaam chal raha) → approved (founder ne pasand kiya) → public (bahar daalne layak). Website pe abhi yahan se kuch publish nahi hota.'))),
      h('div', { class: 'vfilters' }, search, opts('collection', 'Collection', cols), opts('kind', 'Type', Object.keys(KINDS), (v) => KINDS[v]),
        opts('rights', 'Rights', Object.keys(RIGHTS), (v) => RIGHTS[v][0]), opts('status', 'Status', VST)),
      count, list);
    apply();
  }

  // ---------------------------------------------------------------- Song Council (owner): AI experts write, review and score songs; the founder decides
  // Keys never touch the browser: the edge function 'song-council' holds them as secrets. This page reads council_* tables
  // (owner-only RLS) and calls the function for status / start / step / approve / reject.
  const PROV = { anthropic: 'Claude', openai: 'GPT', gemini: 'Gemini' };
  const CRUB = [['lyrics', 'Lyrics', 15], ['emotion', 'Emotion', 15], ['melody_hook', 'Melody / hook', 20], ['vocal_pronunciation', 'Vocal & uchcharan', 10], ['composition_arrangement', 'Composition', 10],
    ['rhythm_percussion', 'Rhythm', 10], ['progression_climax', 'Climax', 5], ['production', 'Production', 10], ['replay', 'Replay', 5]];
  const CSTAGE = [['trend', 'Trend'], ['propose', 'Proposals'], ['compose', 'Melody'], ['review', 'Reviews'], ['revise', 'Revision'], ['decide', 'Decision'], ['done', 'Done']];
  const CST = { running: ['⏳ Chal raha hai', 'waiting'], awaiting_approval: ['🟡 Founder approval baaki', 'waiting'], no_winner: ['⛔ Koi pass nahi hua', 'blocked'], approved: ['✅ Approved', 'working'],
    rejected: ['✕ Rejected', 'blocked'], stopped: ['⏹ Roka gaya', 'planned'], stopped_budget: ['💸 Budget cap pe ruka', 'blocked'], failed: ['⚠️ Fail', 'blocked'] };
  const CATS = ['sufi', 'party', 'romantic', 'birthday', 'newyear', 'friendship', 'wedding', 'kids', 'other'];
  const usd = (n) => '$' + Number(n || 0).toFixed(Number(n || 0) < 1 ? 3 : 2);
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  let councilBusy = false;
  async function council(action, extra) {
    try {
      const { data, error } = await sb.functions.invoke('song-council', { body: Object.assign({ action }, extra || {}) });
      if (error) { let msg = error.message || 'error'; try { const j = await error.context.json(); msg = j.error || msg; } catch (e) {} return { ok: false, error: msg }; }
      return data || { ok: false, error: 'Server ne jawab nahi diya.' };
    } catch (e) { return { ok: false, error: 'Song Council server tak nahi pahunch paaye.' }; }
  }
  async function councilDrive(runId) {
    if (councilBusy) return; councilBusy = true;
    try {
      for (let i = 0; i < 24; i++) {
        const r = await council('step', { run_id: runId });
        if (!r.ok) { toast(r.error || 'Step fail hua.'); break; }
        if (r.busy) { await pause(5000); continue; }
        if (location.hash === '#council') rerender();
        if ((r.status && r.status !== 'running') || r.stage === 'done' || r.status == null && r.stage == null) break;
      }
    } finally { councilBusy = false; if (location.hash === '#council') rerender(); }
  }
  const lineList = (sections) => h('div', { class: 'clyr' }, (sections || []).map((s) => h('div', {}, h('div', { class: 'small mut' }, '[' + (s.name || '') + ']'),
    (s.lines || []).map((l) => h('p', {}, h('span', { class: 'dev' }, l.dev || ''), l.roman ? h('span', { class: 'small mut' }, ' · ' + l.roman) : null,
      l.syllables ? h('span', { class: 'small mut' }, ' · ' + l.syllables + ' syl') : null)))));

  async function pageCouncil(page) {
    const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString();
    const [st, runsQ, rolesQ, budQ, monthQ] = await Promise.all([
      council('status'),
      sb.from('council_runs').select('*').order('created_at', { ascending: false }).limit(20),
      sb.from('council_roles').select('*').order('sort'),
      sb.from('council_budget').select('*').maybeSingle(),
      sb.from('council_calls').select('cost_usd,at').gte('at', monthStart).limit(5000),
    ]);
    if (runsQ.error) throw runsQ.error;
    const runs = runsQ.data || [], roles = rolesQ.data || [], bud = budQ.data || {};
    const inrRate = Number(bud.usd_to_inr || (st.ok && st.usd_to_inr) || 88);
    const inrOf = (n) => '₹' + Math.round(Number(n || 0) * inrRate).toLocaleString('en-IN');
    const monthUsd = (monthQ.data || []).reduce((t, r) => t + Number(r.cost_usd || 0), 0);
    const prov = (st.ok && st.providers) || {};
    const roleName = (id) => (roles.find((r) => r.id === id) || {}).name || id;

    // provider chips (never a key: only connected / not connected)
    const chip = (label, on, sub) => h('span', { class: 'chip pchip ' + (on ? 'working' : 'planned'), title: sub }, (on ? '✅ ' : '⚪ ') + label + (on ? ' connected' : ' not connected'));
    const chips = h('div', { class: 'chips2' }, ['anthropic', 'openai', 'gemini'].map((p) => chip(PROV[p], !!(prov[p] && prov[p].connected), prov[p] ? prov[p].secret_name : '')),
      chip('ElevenLabs', !!(st.ok && st.elevenlabs && st.elevenlabs.connected), 'ELEVENLABS_API_KEY'));
    const serverNote = st.ok ? null : h('p', { class: 'msg' }, 'Song Council server se status nahi mila: ' + (st.error || '') + ' (keys ki jaankari ke bina sab "not connected" dikh raha hai).');
    const stat = (v, l) => h('div', { class: 'kchip' }, h('div', {}, h('div', { class: 'v' }, String(v)), h('div', { class: 'l' }, l)));
    const spend = h('div', { class: 'chips2' },
      stat(usd(monthUsd) + ' · ' + inrOf(monthUsd), 'Is mahine kharch (LLM)'), stat(usd(bud.monthly_usd_cap), 'Mahine ka cap'), stat(usd(bud.per_run_usd_cap) + ' · ' + inrOf(bud.per_run_usd_cap), 'Ek run ka max'));
    const keysHelp = h('details', { class: 'more vhelp' }, h('summary', {}, '🔑 Keys kaise jodein (founder, 5 min)'), h('ol', { class: 'small' },
      h('li', {}, 'supabase.com → apna project "jhoomwave" kholiye → left menu mein "Edge Functions" → upar "Secrets" tab.'),
      h('li', {}, '"Add new secret" dabaiye. Name bilkul aisa likhiye: ANTHROPIC_API_KEY (Claude), OPENAI_API_KEY (GPT), GEMINI_API_KEY (Gemini). Value mein us company ki key paste kijiye → Save.'),
      h('li', {}, 'Key kahan se: Claude → console.anthropic.com → API Keys · GPT → platform.openai.com → API keys · Gemini → aistudio.google.com → Get API key. Har jagah billing/limit aap khud set karein.'),
      h('li', {}, 'Key kabhi chat, WhatsApp, email ya is page mein paste mat kijiye. Sirf Supabase Secrets mein.'),
      h('li', {}, 'Wapas yahan aaiye aur page reload kijiye: chip "✅ connected" ho jaayega. Jis company ki key nahi, woh expert skip hota hai (ya doosre connected model par chalta hai, card par likha aata hai).'),
      h('li', {}, 'ElevenLabs (ELEVENLABS_API_KEY) baad mein: abhi Approve button band hai aur gaana generate karna wired nahi hai.')));

    // new brief
    const f = h('form', { class: 'fgrid', novalidate: true });
    const fld = (id, label, el) => h('div', { class: el.tagName === 'TEXTAREA' ? 'full' : '' }, h('label', { for: id }, label), el);
    const inTitle = h('input', { id: 'cb-title', maxlength: 120, placeholder: 'jaise: मैं तू हो गया / New Year ka evergreen gaana', required: true });
    const inCat = h('select', { id: 'cb-cat' }, CATS.map((c) => h('option', { value: c }, c)));
    const inStudio = h('select', { id: 'cb-studio' }, [['moments', 'Moments (celebration)'], ['flagship', 'Flagship (timeless)'], ['experience', 'Experience']].map(([v, l]) => h('option', { value: v }, l)));
    const inLang = h('input', { id: 'cb-lang', maxlength: 60, value: 'Hindi-Urdu' });
    const inLen = h('input', { id: 'cb-len', type: 'number', min: 20, max: 240, value: 60 });
    const inMood = h('textarea', { id: 'cb-mood', maxlength: 300, placeholder: 'Mood / feeling: jaise "joyful surrender, crowd chilla ke gaaye"' });
    const inRef = h('textarea', { id: 'cb-ref', maxlength: 800, placeholder: 'Reference sirf PATTERN se: "taali + dholak, 100 BPM, call-and-response hook". Kisi gaane ya singer ka naam NAHI.' });
    const startBtn = h('button', { class: 'btn', type: 'submit', disabled: !(st.ok && st.can_start) }, '🎼 Council bithao');
    const fmsg = h('p', { class: 'msg', role: 'status' }, st.ok && !st.can_start ? 'Abhi koi lyricist key connected nahi — upar "Keys kaise jodein" dekhiye. Bina key ke koi call nahi hota, kuch kharch nahi hota.' : '');
    f.append(fld('cb-title', 'Title idea *', inTitle), fld('cb-cat', 'Category', inCat), fld('cb-studio', 'Studio', inStudio), fld('cb-lang', 'Language', inLang), fld('cb-len', 'Length (second)', inLen),
      fld('cb-mood', 'Mood', inMood), fld('cb-ref', 'References (pattern only)', inRef), h('div', { class: 'full' }, startBtn, fmsg));
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const brief = { title_idea: inTitle.value.trim(), category: inCat.value, studio: inStudio.value, language: inLang.value.trim(), length_s: Number(inLen.value), mood: inMood.value.trim(), references_pattern: inRef.value.trim() };
      if (brief.title_idea.length < 2) { fmsg.textContent = 'Title idea likhiye.'; return; }
      if (!confirm(`Council shuru karein? Is run ka max LLM kharcha ${usd(bud.per_run_usd_cap)} (~${inrOf(bud.per_run_usd_cap)}). Gaana (audio) nahi banega — sirf lyrics, reviews aur plan.`)) return;
      startBtn.disabled = true; fmsg.textContent = 'Shuru ho raha hai…';
      const r = await council('start', { brief });
      if (!r.ok) { fmsg.textContent = r.error || 'Shuru nahi hua.'; startBtn.disabled = false; return; }
      try { sessionStorage.setItem('jw_council_run', r.run_id); } catch (er) {}
      toast('Council baith gayi — har stage ek-ek karke chalega.');
      councilDrive(r.run_id);
    });
    const briefBox = h('details', { class: 'add', open: !runs.length }, h('summary', {}, '➕ Naya song brief'), f);

    // run picker + run view
    let sel = null; try { sel = sessionStorage.getItem('jw_council_run'); } catch (e) {}
    const run = runs.find((r) => r.id === sel) || runs[0] || null;
    const picker = runs.length ? h('select', { 'aria-label': 'Council run' }, runs.map((r) => h('option', { value: r.id, selected: run && r.id === run.id },
      fmtDate(r.created_at) + ' · ' + ((r.brief && r.brief.title_idea) || '') + ' · ' + ((CST[r.status] || [r.status])[0])))) : null;
    if (picker) picker.addEventListener('change', () => { try { sessionStorage.setItem('jw_council_run', picker.value); } catch (e) {} rerender(); });
    const runBox = h('div', { class: 'cview' });
    if (run) await councilRun(runBox, run, st, bud, roleName, inrOf);
    else runBox.append(h('p', { class: 'empty' }, 'Abhi tak koi council run nahi. Keys jodiye, phir upar brief bhariye.'));

    // settings: roles + caps (owner may edit these; RLS allows only these columns)
    const roleEd = roles.map((r) => {
      const ps = h('select', { 'aria-label': 'Provider for ' + r.name }, Object.keys(PROV).map((p) => h('option', { value: p, selected: p === r.provider }, PROV[p])));
      const md = h('input', { value: r.model, maxlength: 60, 'aria-label': 'Model for ' + r.name });
      const ac = h('input', { type: 'checkbox', checked: r.active });
      const tx = h('textarea', { maxlength: 20000, rows: 8, 'aria-label': 'Prompt for ' + r.name }); tx.value = r.system_prompt || '';
      const sv = h('button', { class: 'btn2', type: 'button', onclick: async () => {
        if (!/^[a-z0-9][a-z0-9._-]{1,60}$/.test(md.value.trim())) return toast('Model id galat lag raha hai.');
        await save('council_roles', r.id, { provider: ps.value, model: md.value.trim(), active: ac.checked, system_prompt: tx.value });
      } }, '💾 Save');
      return h('details', { class: 'crole' }, h('summary', {}, r.name, ' ', h('span', { class: 'small mut' }, '· ' + PROV[r.provider] + ' ' + r.model + (r.active ? '' : ' · off') + (r.rubric_items && r.rubric_items.length ? ' · scores: ' + r.rubric_items.join(', ') : ''))),
        h('div', { class: 'fgrid' }, h('div', {}, h('label', {}, 'Provider'), ps), h('div', {}, h('label', {}, 'Model'), md), h('div', {}, h('label', {}, h('span', {}, ac, ' Active'))),
          h('div', { class: 'full' }, h('label', {}, 'System prompt (editable)'), tx), h('div', { class: 'full' }, sv)));
    });
    const bnum = (k, label, step) => { const i = h('input', { type: 'number', step: step || '1', value: bud[k] == null ? '' : bud[k], 'data-k': k }); return h('div', {}, h('label', {}, label), i); };
    const elOn = h('input', { type: 'checkbox', checked: !!bud.elevenlabs_enabled });
    const budForm = h('div', { class: 'fgrid' }, bnum('per_run_usd_cap', 'Ek run ka cap ($)', '0.5'), bnum('monthly_usd_cap', 'Mahine ka cap ($)', '1'), bnum('usd_to_inr', '$1 = ₹ (andaza)', '0.5'),
      bnum('max_revision_rounds', 'Revision rounds (max 2)'), bnum('target_score', 'Target score (paper)'), bnum('elevenlabs_max_credits_per_take', 'ElevenLabs credits cap / take'),
      h('div', {}, h('label', {}, h('span', {}, elOn, ' ElevenLabs Approve ON (key bhi chahiye)'))),
      h('div', { class: 'full' }, h('button', { class: 'btn2', type: 'button', onclick: async () => {
        const p = {}; budForm.querySelectorAll('input[data-k]').forEach((i) => { if (i.value !== '') p[i.getAttribute('data-k')] = Number(i.value); });
        p.elevenlabs_enabled = elOn.checked;
        if (p.max_revision_rounds > 2) return toast('Revision rounds max 2.');
        if (await save('council_budget', 'default', p)) rerender();
      } }, '💾 Caps save')));

    page.replaceChildren(
      h('div', { class: 'sech' }, h('h1', {}, '🎼 Song Council'), h('small', {}, 'Lyricist se composer tak AI experts likhte, review karte, score dete hain · faisla aapka · kaan final judge')),
      chips, serverNote, keysHelp, spend, briefBox,
      h('div', { class: 'sech' }, h('h2', {}, 'Runs'), picker), runBox,
      h('details', { class: 'more vhelp' }, h('summary', {}, '⚙️ Experts ke prompts / models aur caps'),
        h('p', { class: 'small mut' }, 'Har expert ka prompt yahan badal sakte hain. Alag experts alag company ke model par = alag rai. Critic blind hai: use pata nahi kisne likha.'), roleEd,
        h('h3', {}, 'Caps'), budForm),
      h('p', { class: 'small mut' }, 'Sab score AI judgement hai (paper par, audio nahi). Asli faisla: aapke kaan + real blind test. Koi listener data banaya nahi jaata.'));
  }

  async function councilRun(box, run, st, bud, roleName, inrOf) {
    const [mq, dq, cq] = await Promise.all([
      sb.from('council_messages').select('*').eq('run_id', run.id).order('id').limit(500),
      sb.from('council_decisions').select('*').eq('run_id', run.id).maybeSingle(),
      sb.from('council_calls').select('*').eq('run_id', run.id).order('id').limit(500),
    ]);
    const msgs = mq.data || [], dec = dq.data, calls = cq.data || [];
    const [stl, stc] = CST[run.status] || [run.status, 'planned'];
    const stageIdx = CSTAGE.findIndex((s) => s[0] === run.stage);
    const revealed = run.stage === 'done' || run.status !== 'running';
    const labels = run.labels || {};
    const pv = (m) => (m.provider ? PROV[m.provider] + ' · ' + (m.model || '') : '') + (m.fallback ? ' (fallback: apni key nahi thi)' : '');
    const head = h('div', { class: 'card' },
      h('div', { class: 'vhd' }, h('b', { class: 'vt' }, (run.brief && run.brief.title_idea) || 'Run'), h('span', { class: 'chip ' + stc }, stl)),
      h('div', { class: 'small mut' }, [run.brief && run.brief.category, run.brief && run.brief.studio, run.brief && run.brief.length_s ? run.brief.length_s + ' s' : '', 'round ' + run.round,
        'kharch ' + usd(run.spent_usd) + ' (' + inrOf(run.spent_usd) + ') / cap ' + usd(run.cap_usd)].filter(Boolean).join(' · ')),
      h('ol', { class: 'csteps' }, CSTAGE.map((s, i) => h('li', { class: i < stageIdx ? 'done' : i === stageIdx ? 'now' : '' }, s[1]))),
      run.error ? h('p', { class: 'msg' }, run.error) : null,
      run.status === 'running' ? h('div', { class: 'vact' },
        h('button', { class: 'btn2', type: 'button', disabled: councilBusy, onclick: () => councilDrive(run.id) }, councilBusy ? '⏳ Chal raha…' : '▶ Aage badhao'),
        h('button', { class: 'btn2', type: 'button', onclick: async () => { const r = await council('stop', { run_id: run.id }); if (!r.ok) toast(r.error); rerender(); } }, '⏹ Roko')) : null);
    const out = [head];

    const trend = msgs.find((m) => m.stage === 'trend' && m.ok);
    if (trend) {
      const t = trend.content || {}, tg = t.targets || {};
      out.push(h('details', { class: 'card' }, h('summary', {}, '📈 Trend Scout · ', h('span', { class: 'small mut' }, pv(trend))),
        h('div', { class: 'small' }, Object.entries(tg).map(([k, v]) => h('div', {}, h('b', {}, k + ': '), Array.isArray(v) ? v.join(', ') : String(v)))),
        t.our_angle ? h('p', { class: 'small' }, h('b', {}, 'Hamara angle: '), t.our_angle) : null, t.data_note ? h('p', { class: 'small mut' }, t.data_note) : null));
    }

    const rounds = [...new Set(msgs.filter((m) => m.stage === 'proposal').map((m) => m.round))].sort((a, b) => b - a);
    for (const rd of rounds) {
      const props = msgs.filter((m) => m.stage === 'proposal' && m.round === rd && m.ok);
      const mel = msgs.filter((m) => m.stage === 'melody' && m.round === rd && m.ok);
      const revs = msgs.filter((m) => m.stage === 'review' && m.round === rd);
      const verdictM = msgs.filter((m) => m.stage === 'verdict' && m.round === rd).slice(-1)[0];
      const v = verdictM && verdictM.content;
      const sec = h('section', { class: 'cround' }, h('h2', {}, 'Round ' + rd + (rd > 1 ? ' (revision)' : '')));
      // candidates side by side
      sec.append(h('div', { class: 'ccgrid' }, props.sort((a, b) => (a.candidate < b.candidate ? -1 : 1)).map((p) => {
        const c = p.content || {}, mm = (mel.find((x) => x.candidate === p.candidate) || {}).content || {};
        const warn = v && v.diction_warnings && v.diction_warnings[p.candidate];
        const win = v && v.winner === p.candidate;
        return h('article', { class: 'ccard' + (win ? ' win' : '') },
          h('div', { class: 'vhd' }, h('b', {}, 'Candidate ' + p.candidate), win ? h('span', { class: 'chip working' }, '🏆 Aage') : null),
          revealed ? h('div', { class: 'small mut' }, 'Likha: ' + roleName(labels[p.candidate] || p.role_id) + (p.provider ? ' · ' + pv(p) : '') + (c.carried_forward ? ' · (bina badlav aage)' : '')) : h('div', { class: 'small mut' }, 'Likhne wala abhi chhupa hai (blind review)'),
          h('div', { class: 'ctitle' }, h('span', { class: 'dev' }, c.title || ''), c.title_roman ? h('span', { class: 'small mut' }, ' · ' + c.title_roman) : null),
          c.central_idea ? h('p', { class: 'small' }, c.central_idea) : null,
          c.hook ? h('div', { class: 'chook' }, h('div', { class: 'dev' }, c.hook.dev || ''), h('div', { class: 'small mut' }, [c.hook.roman, c.hook.syllables ? c.hook.syllables + ' syl' : '', c.hook.beat_map].filter(Boolean).join(' · '))) : null,
          lineList(c.sections),
          mm.bpm || mm.meter_or_taal ? h('div', { class: 'small' }, h('b', {}, '🎵 Melody: '), [mm.meter_or_taal, mm.bpm ? mm.bpm + ' BPM' : '', mm.key_or_raag, mm.hook_contour_sargam].filter(Boolean).join(' · ')) : null,
          mm.climax_plan ? h('div', { class: 'small mut' }, 'Climax: ' + mm.climax_plan) : null,
          warn && warn.length ? h('div', { class: 'small cwarn' }, '⚠️ Diction risk (Tujh-sa lesson): ' + warn.join('; ')) : null,
          Array.isArray(c.changes) && c.changes.length ? h('details', { class: 'small' }, h('summary', {}, c.changes.length + ' badlav'), h('ul', {}, c.changes.map((x) => h('li', {}, (x.old || '') + ' → ' + (x.new || '') + (x.why ? ' (' + x.why + ')' : ''))))) : null);
      })));
      // reviews side by side
      if (revs.length) sec.append(h('h3', {}, 'Reviews'), h('div', { class: 'ccgrid' }, revs.map((m) => {
        const rs = (m.content && m.content.reviews) || [];
        return h('article', { class: 'ccard' }, h('div', { class: 'vhd' }, h('b', {}, roleName(m.role_id)), h('span', { class: 'small mut' }, pv(m))),
          !m.ok ? h('p', { class: 'msg' }, 'Jawab nahi aaya: ' + ((m.content && m.content.error) || '')) : null,
          rs.map((x) => h('div', { class: 'crev' }, h('b', {}, 'Candidate ' + x.candidate),
            h('div', { class: 'small' }, Object.entries(x.scores || {}).map(([k, val]) => k + ' ' + val).join(' · ')),
            (x.hard_reject || []).filter((f) => f && f.code).map((f) => h('div', { class: 'small cbad' }, '⛔ ' + f.code + ': ' + (f.reason || ''))),
            (x.line_fixes || []).length ? h('ul', { class: 'small' }, x.line_fixes.slice(0, 6).map((lf) => h('li', {}, h('span', { class: 'dev' }, lf.line || ''), ' — ' + (lf.problem || '') + (lf.fix ? ' → ' : ''), lf.fix ? h('span', { class: 'dev' }, lf.fix) : null))) : null,
            x.summary ? h('p', { class: 'small mut' }, x.summary) : null)));
      })));
      // verdict table
      if (v && v.candidates) {
        const cs = v.candidates;
        const cell = (c, k) => { const it = c.items[k] || {}; return it.median == null ? '—' : String(it.median) + (it.n > 1 ? ' (' + it.min + '–' + it.max + ')' : ''); };
        sec.append(h('h3', {}, 'Verdict (median, hard reject = block)'),
          table([{ t: 'Item', v: (r) => r.l }, ...cs.map((c) => ({ t: 'Cand. ' + c.candidate + (v.winner === c.candidate ? ' 🏆' : ''), v: (r) => r.f(c) }))], [
            ...CRUB.map(([k, l, mx]) => ({ l: l + ' /' + mx, f: (c) => cell(c, k) })),
            { l: 'Total /100', f: (c) => h('b', {}, String(c.total)) },
            { l: 'Hard reject', f: (c) => (c.hard_rejects.length ? h('span', { class: 'cbad' }, c.hard_rejects.map((x) => x.code + ' (' + roleName(x.reviewer) + ')').join(', ')) : 'none') },
          ], ''),
          h('p', { class: 'small' }, v.note || ''),
          (v.disagreements || []).length ? h('details', { class: 'small' }, h('summary', {}, '⚖️ ' + v.disagreements.length + ' disagreements (experts alag soch rahe)'),
            h('ul', {}, v.disagreements.map((d) => h('li', {}, 'Candidate ' + d.candidate + ' · ' + (d.item === 'hard_reject'
              ? 'hard reject: ' + d.flagged_by.map(roleName).join(', ') + ' ne block kiya; ' + d.not_flagged_by.map(roleName).join(', ') + ' ne nahi'
              : d.item + ': ' + Object.entries(d.by).map(([rv, val]) => roleName(rv) + ' ' + val).join(' vs ')))))) : null);
      }
      out.push(sec);
    }

    if (dec) {
      const okToApprove = !!(st.ok && st.approve_ready && dec.plan_ok && dec.status === 'awaiting_approval' && Number(dec.est_credits_high) <= Number(bud.elevenlabs_max_credits_per_take));
      const why = !st.ok ? 'server status nahi mila' : !(st.elevenlabs && st.elevenlabs.connected) ? 'ELEVENLABS_API_KEY secret abhi nahi juda'
        : !bud.elevenlabs_enabled ? 'Caps mein "ElevenLabs Approve ON" band hai' : !dec.plan_ok ? 'plan mein galti hai (neeche dekhiye)'
        : Number(dec.est_credits_high) > Number(bud.elevenlabs_max_credits_per_take) ? 'credits cap se zyada' : dec.status !== 'awaiting_approval' ? 'faisla ho chuka' : '';
      const ctl = dec.controller || {}, voc = dec.vocal || {};
      out.push(h('section', { class: 'card cdec' },
        h('div', { class: 'vhd' }, h('h2', {}, '📜 Decision record'), h('span', { class: 'chip ' + (dec.status === 'approved' ? 'working' : dec.status === 'awaiting_approval' ? 'waiting' : 'blocked') }, dec.status.replace('_', ' '))),
        dec.chosen_candidate ? h('p', {}, 'Chuna: Candidate ' + dec.chosen_candidate + (dec.chosen_role ? ' (' + roleName(dec.chosen_role) + ')' : '') + ' — ', h('span', { class: 'dev' }, dec.title || '')) : h('p', { class: 'msg' }, 'Koi candidate pass nahi hua. Brief badal kar dobara chalaiye, ya founder khud chuniye.'),
        dec.lyrics ? h('pre', { class: 'clyrics' }, dec.lyrics) : null,
        dec.est_credits != null ? h('p', {}, h('b', {}, 'ElevenLabs andaza: '), '~' + Number(dec.est_credits).toLocaleString('en-IN') + ' credits (naya call shape ho to ' + Number(dec.est_credits_high).toLocaleString('en-IN') + ' tak). 1 take = 1 approval. Balance take se theek pehle check hoga.') : null,
        ctl.approval_message_hinglish ? h('p', { class: 'small' }, h('b', {}, 'Production Controller: '), ctl.approval_message_hinglish) : null,
        voc.voice_persona ? h('p', { class: 'small' }, h('b', {}, 'Vocal: '), voc.voice_persona) : null,
        (dec.plan_errors || []).length ? h('div', { class: 'small cbad' }, 'Plan errors: ' + dec.plan_errors.join('; ')) : null,
        dec.composition_plan ? h('details', { class: 'small' }, h('summary', {}, 'Composition plan JSON (music_v2_5)'), h('pre', { class: 'cjson' }, JSON.stringify(dec.composition_plan, null, 2))) : null,
        h('div', { class: 'vact' },
          h('button', { class: 'btn', type: 'button', disabled: !okToApprove, title: why, onclick: async () => {
            if (!confirm('Sirf 1 take approve? (Abhi generation wired nahi hai — sirf approval log hoga.)')) return;
            const r = await council('approve', { run_id: run.id }); toast(r.ok ? (r.note || 'Approved') : (r.error || 'Nahi hua')); rerender();
          } }, '✅ Approve (1 take)'),
          h('button', { class: 'btn2', type: 'button', disabled: dec.status !== 'awaiting_approval', onclick: async () => {
            const note = prompt('Kyun reject? (chhota note, optional)') || '';
            const r = await council('reject', { run_id: run.id, note }); toast(r.ok ? 'Rejected' : (r.error || 'Nahi hua')); rerender();
          } }, '✕ Reject')),
        why ? h('p', { class: 'small mut' }, 'Approve band hai: ' + why + '.') : null,
        dec.founder_note ? h('p', { class: 'small' }, 'Founder note: ' + dec.founder_note) : null));
    }

    if (calls.length) {
      const tot = calls.reduce((t, c) => t + Number(c.cost_usd || 0), 0);
      out.push(h('details', { class: 'more vhelp' }, h('summary', {}, '🧾 ' + calls.length + ' LLM calls · ' + usd(tot) + ' (' + inrOf(tot) + ')'),
        table([{ t: 'Expert', v: (c) => roleName(c.role_id) }, { t: 'Model', v: (c) => PROV[c.provider] + ' · ' + c.model }, { t: 'Tokens in/out', v: (c) => c.tokens_in + ' / ' + c.tokens_out },
          { t: 'Cost', v: (c) => usd(c.cost_usd) }, { t: 'Time', v: (c) => (c.latency_ms / 1000).toFixed(1) + ' s' }, { t: 'OK', v: (c) => (c.ok ? '✅' : '⚠️ ' + (c.error || '')) }], calls, '')));
    }
    box.replaceChildren(...out);
  }

  // ---------------------------------------------------------------- start
  (async () => {
    const { data: { session } } = await sb.auth.getSession();
    // arriving from the email sign-in link: drop the one-time tokens from the address bar
    if (/access_token|error_description/.test(location.hash)) history.replaceState(null, '', location.pathname + '#office');
    if (session) afterLogin(); else show('v-login');
  })();
})();
