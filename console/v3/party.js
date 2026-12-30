/* JHOOM party layer (NYE 2027 preset) on top of the v3 engine. Control only: picks energy, speaks, counts down, watches for
   silence, mirrors state to the TV display (party.html, BroadcastChannel). Nothing here touches the audio clock directly
   except scheduled countdown ticks; if this file throws, the mix keeps playing. No network needed after load. */
(function () {
  'use strict';
  const J = window.JHOOM; if (!J) return;
  const $ = id => document.getElementById(id), Q = new URLSearchParams(location.search);
  const store = { get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
  const MIDNIGHT = Date.UTC(2026, 11, 31, 18, 30, 0);           // 1 Jan 2027 00:00:00 IST (UTC+5:30)
  const PHASES = [   // start = minutes after 20:00 IST on 31 Dec; target energy 0..1; mc = minutes between announcements
    { id: 'welcome', name: 'Welcome', start: 0, e: 0.30, mc: 16 },
    { id: 'social', name: 'Social party', start: 60, e: 0.55, mc: 13 },
    { id: 'dance', name: 'Dance floor', start: 120, e: 0.78, mc: 10 },
    { id: 'peak', name: 'Peak energy', start: 180, e: 0.88, mc: 9 },
    { id: 'prep', name: 'Build to midnight', start: 210, e: 0.94, mc: 6 },
    { id: 'countdown', name: 'Countdown', start: 239, e: 1.0, mc: 999 },
    { id: 'celebration', name: '2027 celebration', start: 240, e: 1.0, mc: 999 },
    { id: 'after', name: 'After-party', start: 245, e: 0.85, mc: 11 },
    { id: 'closing', name: 'Closing', start: 330, e: 0.50, mc: 15 }];
  // Hinglish host lines (original). If renders exist in nye/voice/<key>.mp3 they are used; otherwise the browser voice speaks.
  const LINES = {
    welcome: ['Namaste aur welcome! Main hoon JHOOM, aaj raat ka aapka AI DJ. Drink uthao, dost dhoondo, party shuru ho rahi hai.',
      'Welcome welcome! Aaj saal ki aakhri raat hai, aur music ki zimmedaari meri. Aap bas enjoy karo.'],
    social: ['Kaisa lag raha hai sabko? Baatein chalti rahein, gaane main chalata rahunga.', 'Jo log abhi aaye hain, welcome! Party abhi garam ho rahi hai.'],
    dance: ['Ab dance floor khul gaya hai! Jo bhi baitha hai, uth jao. Chalo!', 'Haath upar! Ab asli party shuru!'],
    peak: ['Energy full! Yeh wala sabko nachayega.', 'Shor machao! Aaj raat koi nahi baithega.'],
    prep: ['Midnight bas thodi der mein! 2026 ko shandaar tareeke se vidaai dete hain.', 'Ready ho jao, countdown aa raha hai. Apne logon ko paas bula lo!'],
    min1: ['Bas ek minute bacha hai! Sab ek saath aa jao, countdown ke liye ready!'],
    newyear: ['Happy New Year! Welcome 2027! Naya saal, nayi khushiyaan. Gale milo, aur nacho!'],
    after: ['2027 ki pehli party chal rahi hai! Ruko mat.', 'Naye saal ka pehla dance floor. Chalo!'],
    closing: ['Kya shaandaar raat thi! Thank you sabko. JHOOM ki taraf se, Happy New Year.']
  };
  const P = { offset: 0, synced: false, override: store.get('jhoom.party.override', ''), rehearse: null, phase: null, lastMc: Date.now(), mcText: '',
    speaking: false, voices: {}, anthem: store.get('jhoom.party.anthem', null), silentFor: 0, health: 'ok', displaySeen: 0, cd: null, celebrateUntil: 0, backupEl: null, log: [] };
  const nowMs = () => Date.now() + P.offset;
  const target = () => P.rehearse || MIDNIGHT;
  const log = m => { P.log.unshift(new Date(nowMs()).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }) + '  ' + m); P.log.length = Math.min(P.log.length, 40); };

  /* ---------- clock: compare with the server's Date header (1 s resolution), keep the median of 3 tries */
  async function syncClock() {
    const offs = [];
    for (let i = 0; i < 3; i++) { try { const t0 = Date.now(), r = await fetch('party.js?c=' + t0, { method: 'HEAD', cache: 'no-store' }), t1 = Date.now(), d = Date.parse(r.headers.get('date'));
      if (d) offs.push(d + 500 - (t0 + t1) / 2); } catch (e) {} }
    if (offs.length) { offs.sort((a, b) => a - b); const o = offs[Math.floor(offs.length / 2)]; P.offset = Math.abs(o) > 1500 ? o : 0; P.synced = true;
      log(`clock checked: device ${Math.abs(o) < 1500 ? 'is correct' : (o > 0 ? 'slow' : 'fast') + ' by ' + Math.round(Math.abs(o) / 1000) + ' s (corrected)'}`); }
    else log('clock check failed (offline): using the device clock');
  }

  /* ---------- phase from the IST clock (or the operator's override) */
  function phaseNow() {
    if (P.override) return PHASES.find(p => p.id === P.override) || PHASES[0];
    const left = (target() - nowMs()) / 1000;
    if (left <= 60 && left > -1) return PHASES.find(p => p.id === 'countdown');
    if (left <= 0 && left > -300) return PHASES.find(p => p.id === 'celebration');
    if (P.rehearse) return left > 0 ? PHASES.find(p => p.id === 'prep') : PHASES.find(p => p.id === 'after');
    const mins = (nowMs() - (MIDNIGHT - 240 * 60000)) / 60000;     // minutes after 20:00 IST
    let cur = PHASES[0]; for (const p of PHASES) if (mins >= p.start && p.id !== 'countdown' && p.id !== 'celebration') cur = p;
    return cur;
  }
  function steer(ph) {   // make the engine's set curve land on this phase's energy
    const S = J.S; if (!S.auto) return;
    const sp = S.setStart && J.ac() ? (J.ac().currentTime - S.setStart) / J.setLenSec() : 0;
    const base = J.L.targetEnergy(sp, 0); const b = Math.max(-0.7, Math.min(0.7, ph.e - base));
    if (Math.abs(b - S.bias) > 0.04) J.setBias(b);
  }

  /* ---------- voice */
  async function loadVoices() {
    const ac = J.ensureAudio(); let have = [];
    try { have = await (await fetch('nye/voice/manifest.json', { cache: 'no-store' })).json(); } catch (e) {}
    for (const k of Object.keys(LINES)) for (let i = 0; i < LINES[k].length; i++) {
      if (!have.includes(`${k}_${i + 1}`)) continue;
      try { const r = await fetch(`nye/voice/${k}_${i + 1}.mp3`); if (!r.ok) continue; const ab = await r.arrayBuffer();
        P.voices[`${k}_${i + 1}`] = await new Promise((res, rej) => { const p = ac.decodeAudioData(ab, res, rej); if (p && p.then) p.then(res, rej); }); } catch (e) {} }
    log(`host voice: ${Object.keys(P.voices).length ? Object.keys(P.voices).length + ' recorded lines' : 'browser voice (no recorded lines yet)'}`);
  }
  function speak(key, textOverride) {
    const pool = LINES[key] || [], i = Math.floor(Math.random() * Math.max(1, pool.length)), text = textOverride || pool[i] || '';
    if (!text) return;
    P.mcText = text; P.lastMc = Date.now(); log('host: ' + text.slice(0, 60));
    const buf = !textOverride && P.voices[`${key}_${i + 1}`];
    if (buf) { const r = J.playBuffer(buf, text, 0.35); P.speaking = true; setTimeout(() => { P.speaking = false; }, r.dur * 1000 + 300); return; }
    if (!('speechSynthesis' in window)) return;
    try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text), vs = speechSynthesis.getVoices();
      u.voice = vs.find(v => /hi-IN/i.test(v.lang)) || vs.find(v => /en-IN/i.test(v.lang)) || null; u.lang = u.voice ? u.voice.lang : 'hi-IN'; u.rate = 1.0; u.pitch = 1.05;
      u.onstart = () => { P.speaking = true; J.duckTo(0.35, 0.3); }; const end = () => { P.speaking = false; J.duckTo(1, 0.8); }; u.onend = end; u.onerror = end;
      speechSynthesis.speak(u); setTimeout(() => { if (P.speaking) end(); }, 15000); } catch (e) {}
  }
  function dedication(to, from, msg) {
    const t = `Yeh special dedication ${to} ke liye${from ? ', ' + from + ' ki taraf se' : ''}. ${msg ? msg + '. ' : ''}Isko poora enjoy karo!`;
    speak('dedication', t); P.dedication = { to, from, msg, until: Date.now() + 15000 };
  }

  /* ---------- midnight */
  function tickSound(t, last) {   // short bright tick, scheduled on the audio clock
    const ac = J.ac(), o = ac.createOscillator(), g = ac.createGain(); o.type = 'triangle'; o.frequency.value = last ? 1320 : 880;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.5, t + 0.005); g.gain.exponentialRampToValueAtTime(0.001, t + (last ? 0.6 : 0.25));
    o.connect(g); g.connect(J.M.drops); o.start(t); o.stop(t + 0.7);
  }
  function celebrationSound(t) {   // our own synthesis: rising whoosh, firework pops, bright major chord swell
    const ac = J.ac(), out = J.M.drops, nb = J.M.noise;
    const sw = ac.createBufferSource(); sw.buffer = nb; sw.loop = true; const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 3;
    bp.frequency.setValueAtTime(300, t - 1.5); bp.frequency.exponentialRampToValueAtTime(6000, t); const sg = ac.createGain(); sg.gain.setValueAtTime(0, t - 1.5); sg.gain.linearRampToValueAtTime(0.25, t - 0.05); sg.gain.linearRampToValueAtTime(0, t + 0.1);
    sw.connect(bp); bp.connect(sg); sg.connect(out); sw.start(t - 1.5); sw.stop(t + 0.2);
    for (let i = 0; i < 14; i++) { const tt = t + i * 0.23 + Math.random() * 0.15, s = ac.createBufferSource(); s.buffer = nb; const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 800 + Math.random() * 3000; f.Q.value = 1.5;
      const g = ac.createGain(); g.gain.setValueAtTime(0.6, tt); g.gain.exponentialRampToValueAtTime(0.001, tt + 0.35); s.connect(f); f.connect(g); g.connect(out); s.start(tt, Math.random()); s.stop(tt + 0.4); }
    [261.6, 329.6, 392.0, 523.3, 659.3].forEach((fq, i) => { const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sawtooth'; o.frequency.value = fq; const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2500;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.06, t + 0.3); g.gain.setValueAtTime(0.06, t + 2.2); g.gain.linearRampToValueAtTime(0, t + 3.5); o.connect(lp); lp.connect(g); g.connect(out); o.start(t + i * 0.02); o.stop(t + 3.6); });
  }
  function midnightLoop() {
    const left = (target() - nowMs()) / 1000, S = J.S, ac = J.ac();
    if (!ac) return;
    if (left <= 65 && left > 14 && !P.cd) { P.cd = { stage: 'min1' }; speak('min1'); S.hold = true; log(`midnight: ${Math.round(left)} s call, holding the current song`); }
    if (left <= 14 && left > 0.5 && !(P.cd && P.cd.scheduled)) { P.cd = P.cd || { stage: 'late' };
      P.cd.scheduled = true; const t0 = ac.currentTime + left;   // audio-clock time of midnight
      J.duckTo(0.18, 2.5); for (let n = 10; n >= 1; n--) tickSound(t0 - n, false); tickSound(t0, true); celebrationSound(t0);
      setTimeout(() => {   // at midnight: unduck, roll into the biggest song, cheer
        J.duckTo(1, 1.5); S.hold = false; P.celebrateUntil = Date.now() + 60000; log('MIDNIGHT: celebration');
        const an = J.ready().find(t => t.title === P.anthem); if (an) { S.requests = [an.id, ...S.requests.filter(i => i !== an.id)]; log('midnight anthem: ' + an.title); }
        try { J.drop(); } catch (e) {}
        setTimeout(() => speak('newyear'), 2500);
      }, Math.max(0, left * 1000));
      log('midnight: countdown scheduled on the audio clock');
    }
    if (left < -310 && P.cd) { P.cd = null; if (P.rehearse) { P.rehearse = null; log('rehearsal finished'); } }
  }

  /* ---------- watchdog: silence → skip → backup player */
  const tbuf = new Float32Array(512);
  function watchdog() {
    const ac = J.ac(), S = J.S; if (!ac || !J.M.anL) return;
    J.M.anL.getFloatTimeDomainData(tbuf); let s = 0; for (let i = 0; i < tbuf.length; i++) s += tbuf[i] * tbuf[i]; const rms = Math.sqrt(s / tbuf.length);
    const quietOk = P.cd && P.cd.scheduled && (target() - nowMs()) > -3000;
    if (S.auto && rms < 0.002 && !quietOk && ac.state === 'running') P.silentFor++; else { P.silentFor = 0; if (P.backupEl && rms > 0.01 && J.nowPlaying()) stopBackup(); }
    if (P.silentFor === 5) { P.health = 'silence: recovering'; log('silence 5 s: asking the engine to recover'); try { if (S.live) J.skip(); else { J.setAuto(false); J.setAuto(true); } } catch (e) {} }
    if (P.silentFor === 12) startBackup();
    if (!P.silentFor && !P.backupEl) P.health = 'ok';
  }
  function startBackup() {
    const pool = J.ready(); if (!pool.length) { P.health = 'silence: no songs loaded'; return; }
    const t = pool[Math.floor(Math.random() * pool.length)];
    try { const a = new Audio(URL.createObjectURL(t.file)); a.volume = 0.9; a.play(); P.backupEl = a; a.onended = () => { P.backupEl = null; startBackup(); };
      P.health = 'BACKUP player on: ' + t.title; log('backup player started: ' + t.title); } catch (e) { P.health = 'backup failed: ' + e.message; }
  }
  function stopBackup() { try { P.backupEl.pause(); } catch (e) {} P.backupEl = null; log('engine back: backup stopped'); }

  /* ---------- songs survive a reload: File objects kept in IndexedDB (this browser only, never uploaded) */
  const idb = () => new Promise((res, rej) => { const r = indexedDB.open('jhoom-party', 1); r.onupgradeneeded = () => r.result.createObjectStore('files'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  async function keepFiles(files) { try { const db = await idb(), tx = db.transaction('files', 'readwrite'); for (const f of files) tx.objectStore('files').put(f, f.name + '|' + f.size); } catch (e) {} }
  async function restoreFiles() { try { const db = await idb(); return await new Promise(res => { const r = db.transaction('files').objectStore('files').getAll(); r.onsuccess = () => res(r.result || []); r.onerror = () => res([]); }); } catch (e) { return []; } }
  const origAdd = J.addFiles; const fileIn = $('files');
  if (fileIn) fileIn.addEventListener('change', () => { if (fileIn.files.length) keepFiles([...fileIn.files]); }, true);

  /* ---------- TV display mirror */
  const bc = 'BroadcastChannel' in window ? new BroadcastChannel('jhoom-party') : null;
  if (bc) bc.onmessage = e => { if (e.data && e.data.type === 'hello') P.displaySeen = Date.now(); };
  const bins = new Uint8Array(256);
  function mirror() {
    if (!bc) return; let b = [];
    if (J.M.anL) { J.M.anL.getByteFrequencyData(bins); for (let i = 0; i < 32; i++) { let m = 0; const a = Math.floor(Math.pow(i / 32, 1.6) * 200), z = Math.max(a + 1, Math.floor(Math.pow((i + 1) / 32, 1.6) * 200)); for (let k = a; k < z; k++) m = Math.max(m, bins[k]); b.push(m); } }
    const np = J.nowPlaying(), ph = P.phase || phaseNow();
    bc.postMessage({ type: 'state', t: nowMs(), target: target(), rehearse: !!P.rehearse, np: np && { title: np.title, bpm: Math.round(np.bpm) }, next: J.upNext() && J.upNext().title,
      phase: ph.name, phaseId: ph.id, mc: Date.now() - P.lastMc < 12000 ? P.mcText : '', speaking: P.speaking, bins: b, mixing: J.mixing(), celebrate: Date.now() < P.celebrateUntil,
      ded: P.dedication && Date.now() < P.dedication.until ? P.dedication : null });
  }

  /* ---------- operator panel */
  const css = `#pty{position:fixed;right:14px;bottom:14px;z-index:60;width:330px;max-width:calc(100vw - 28px);background:#0d0b16ee;border:1px solid #3a2d5c;border-radius:14px;padding:12px 14px;color:#eee;font:13px/1.35 Inter,system-ui,sans-serif;box-shadow:0 10px 40px #0008}
  #pty h3{margin:0 0 6px;font-size:13px;letter-spacing:.12em;color:#ff8ad8}#pty .row{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0}#pty button,#pty select,#pty input{background:#1d1830;color:#eee;border:1px solid #3a2d5c;border-radius:8px;padding:6px 8px;font:inherit}
  #pty button:hover{border-color:#ff8ad8}#pty .big{font-size:22px;font-weight:700;font-variant-numeric:tabular-nums}#pty .ok{color:#7dffb0}#pty .bad{color:#ff7a7a}#pty small{color:#aaa}#pty .lg{max-height:90px;overflow:auto;font:11px/1.3 ui-monospace,monospace;color:#bbb;white-space:pre-wrap}
  #pty.min .body{display:none}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  const box = document.createElement('div'); box.id = 'pty'; box.innerHTML = `<h3>JHOOM PARTY · NYE 2027 <button id="pt-min" style="float:right;padding:0 6px">–</button></h3><div class="body">
    <div class="big" id="pt-cd">--:--:--</div><small id="pt-clock"></small>
    <div class="row"><b>Phase:</b> <span id="pt-ph"></span></div>
    <div class="row"><select id="pt-ov"><option value="">Auto (by IST clock)</option>${PHASES.map(p => `<option value="${p.id}">${p.name}</option>`).join('')}</select></div>
    <div class="row"><b>12 baje ka gaana:</b> <select id="pt-an" style="flex:1"><option value="">JHOOM chunega (sabse dhamakedar)</option></select></div>
    <div class="row"><button id="pt-tv">📺 Open TV display</button><button id="pt-restore">↺ Restore songs</button></div>
    <div class="row"><button id="pt-say">🎤 Host line now</button><button id="pt-reh">⏱ Rehearse midnight (90 s)</button></div>
    <div class="row"><input id="pt-to" placeholder="Dedication: kiske liye" style="flex:1"><input id="pt-from" placeholder="kisne" style="width:80px"></div>
    <div class="row"><input id="pt-msg" placeholder="message (optional)" style="flex:1"><button id="pt-ded">Announce</button></div>
    <div class="row"><b>Health:</b> <span id="pt-h"></span></div><div class="row"><b>TV:</b> <span id="pt-dv"></span></div>
    <div class="lg" id="pt-log"></div></div>`;
  document.body.appendChild(box);
  $('pt-min').onclick = () => box.classList.toggle('min');
  $('pt-ov').value = P.override; $('pt-ov').onchange = () => { P.override = $('pt-ov').value; store.set('jhoom.party.override', P.override); log('phase override: ' + (P.override || 'auto')); };
  $('pt-tv').onclick = () => window.open('party.html', 'jhoom-tv', 'popup,width=1280,height=720');
  $('pt-say').onclick = () => { J.ensureAudio(); speak((P.phase || phaseNow()).id); };
  $('pt-ded').onclick = () => { const to = $('pt-to').value.trim(); if (!to) return; J.ensureAudio(); dedication(to, $('pt-from').value.trim(), $('pt-msg').value.trim()); $('pt-to').value = $('pt-msg').value = ''; };
  $('pt-reh').onclick = () => { J.ensureAudio(); P.cd = null; P.rehearse = nowMs() + 90000; log('REHEARSAL: fake midnight in 90 s (device clock untouched)'); };
  $('pt-restore').onclick = async () => { const fs = await restoreFiles(); const have = new Set(J.crate.map(t => t.file && t.file.name + '|' + t.file.size));
    const add = fs.filter(f => !have.has(f.name + '|' + f.size)); if (add.length) { J.addFiles(add); log(`restored ${add.length} songs from this browser`); } else log('nothing new to restore'); };
  $('pt-an').onchange = () => { P.anthem = $('pt-an').value ? $('pt-an').selectedOptions[0].text : null; store.set('jhoom.party.anthem', P.anthem); log('midnight song: ' + ($('pt-an').selectedOptions[0].text)); };
  let anN = -1; function anthemList() { const r = J.ready(); if (r.length === anN) return; anN = r.length; const sel = $('pt-an'), keep = P.anthem;
    sel.innerHTML = '<option value="">JHOOM chunega (sabse dhamakedar)</option>' + r.map(t => `<option value="${t.id}">${String(t.title).replace(/[<&"]/g, '')}</option>`).join('');
    const k = keep && r.find(t => t.title === keep); if (k) sel.value = k.id;
    else { const g = r.find(t => /abhi\s*toh\s*shuru|anthem|world\s*awake/i.test(t.title)); if (g && !keep) { sel.value = g.id; P.anthem = g.title; } } }
  const fmt = s => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}`; };
  function panel() {
    const left = (target() - nowMs()) / 1000, ph = P.phase || phaseNow();
    $('pt-cd').textContent = left > 0 ? fmt(left) + (P.rehearse ? '  (rehearsal)' : '') : (left > -300 ? 'HAPPY NEW YEAR 2027' : 'After midnight');
    $('pt-clock').textContent = 'IST ' + new Date(nowMs()).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }) + (P.synced ? ' · clock checked' : ' · device clock');
    $('pt-ph').textContent = `${ph.name} · target energy ${Math.round(ph.e * 100)}%` + (P.override ? ' (manual)' : '');
    $('pt-h').innerHTML = `<span class="${P.health === 'ok' ? 'ok' : 'bad'}">${P.health}</span>` + (J.S.auto ? '' : ' · <span class="bad">JHOOM not driving (tap Party shuru)</span>');
    $('pt-dv').innerHTML = Date.now() - P.displaySeen < 4000 ? '<span class="ok">connected</span>' : '<small>not open</small>';
    $('pt-log').textContent = P.log.slice(0, 12).join('\n');
  }

  /* ---------- loops */
  let lastPhase = null;
  setInterval(() => { try {
    const ph = phaseNow(); P.phase = ph;
    if (J.S.auto && ph.id !== lastPhase) { if (lastPhase && LINES[ph.id]) setTimeout(() => speak(ph.id), 4000); log('phase → ' + ph.name); lastPhase = ph.id; J.S.next = J.S.committed ? J.S.next : null; }
    steer(ph); midnightLoop(); watchdog();
    if (J.S.auto && !J.mixing() && LINES[ph.id] && Date.now() - P.lastMc > ph.mc * 60000) speak(ph.id);
  } catch (e) { log('party layer error: ' + e.message); } }, 1000);
  setInterval(() => { try { mirror(); } catch (e) {} }, 100);
  setInterval(() => { try { panel(); anthemList(); } catch (e) {} }, 500);
  document.addEventListener('pointerdown', function once() { document.removeEventListener('pointerdown', once); loadVoices(); }, { once: true });
  syncClock(); setInterval(syncClock, 10 * 60000);
  if (Q.has('rehearse')) P.rehearse = Date.now() + (+Q.get('rehearse') || 90) * 1000;
  window.JHOOM_PARTY = { P, log, speak, dedication, phaseNow, target: () => target(), rehearse: s => { P.cd = null; P.rehearse = nowMs() + s * 1000; } };
  log('party layer ready');
})();
