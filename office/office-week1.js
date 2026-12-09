/* JHOOMWAVE Office — Week 1 sections (docs/OFFICE_PLATFORM_PLAN.md §4 items 2–4), owner only:
   💳 Credits (ElevenLabs balance + LLM spend), 📒 Ledger (every generation take), 📰 Daily Brief (docs/daily/*.md).
   Loaded before app.js; app.js adds these routes and hands each render() its helpers (sb, h, toast, ...).
   Every database value is shown as text (h() uses text nodes); the markdown renderer builds DOM nodes, never HTML. */
(function () {
  'use strict';
  const FLOOR = 20000; // CLAUDE.md: stop and ask below 20,000 credits
  const DAY_CAP = 3;   // CLAUDE.md: max 3 music takes per day
  const istDay = (d) => new Date((d ? new Date(d) : new Date()).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const istStart = (day) => new Date(day + 'T00:00:00+05:30').getTime();
  const num = (n) => (n == null || !isFinite(n) ? '—' : Math.round(Number(n)).toLocaleString('en-IN'));
  const usd = (n) => (n == null ? '—' : '$' + Number(n).toFixed(2));

  // ---------------------------------------------------------------- 💳 Credits & Spend
  async function pageCredits(page, A) {
    const { sb, h } = A;
    const today = istDay();
    const [meterR, snapR, ledR] = await Promise.all([
      sb.functions.invoke('credits-meter', { body: { action: 'refresh' } }).catch((e) => ({ error: e })),
      sb.from('credit_snapshots').select('*').order('at', { ascending: false }).limit(500),
      sb.from('generation_ledger').select('take_id, project, kind, credits, gen_date').eq('gen_date', today),
    ]);
    if (snapR.error) throw snapR.error; if (ledR.error) throw ledR.error;
    const m = (meterR && !meterR.error && meterR.data) || null;
    const snaps = (snapR.data || []).filter((s) => s.credits_left != null).sort((a, b) => new Date(b.at) - new Date(a.at));
    const latest = snaps[0] || null;
    const live = !!(m && m.connected && m.credits_left != null);
    const left = live ? Number(m.credits_left) : latest ? Number(latest.credits_left) : null;
    // baseline = last snapshot before the period started (else the first one inside it)
    const usedSince = (t0) => {
      if (left == null) return null;
      const before = snaps.find((s) => new Date(s.at).getTime() < t0);
      const inside = snaps.filter((s) => new Date(s.at).getTime() >= t0);
      const base = before || inside[inside.length - 1];
      if (!base) return null;
      const d = Number(base.credits_left) - left;
      return d >= 0 ? d : null; // balance went up (top-up / monthly reset): not a usage number
    };
    const usedToday = usedSince(istStart(today));
    const usedMonth = usedSince(istStart(today.slice(0, 8) + '01'));
    const music = (ledR.data || []).filter((r) => r.kind === 'music');
    const llm = (m && m.llm) || null;

    const banners = [];
    if (left != null && left < FLOOR) banners.push(`🚨 Credits ${num(left)} bache — 20,000 ke neeche. Rule: ab koi generation nahi, pehle founder se poochho.`);
    if (music.length >= DAY_CAP) banners.push(`🚨 Aaj ${music.length} music takes ledger mein (cap ${DAY_CAP}/din). Agla take sirf founder ke naye "bana" pe.`);
    const stat = (v, l, cls) => h('div', { class: 'kchip' + (cls ? ' ' + cls : '') }, h('div', {}, h('div', { class: 'v' }, v), h('div', { class: 'l' }, l)));

    const srcLine = live ? `Live: ElevenLabs API${m.tier ? ' · plan ' + m.tier : ''}${m.next_reset ? ' · reset ' + new Date(m.next_reset).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }) : ''}`
      : latest ? `ElevenLabs connected nahi — aakhri snapshot (${latest.source === 'docs' ? 'docs se' : 'API'}, ${A.fmtDate(latest.at)})` : 'Abhi koi balance nahi hai.';

    const connectHelp = live ? null : h('details', { class: 'more w1help', open: true },
      h('summary', {}, '🔌 ElevenLabs balance live kaise dikhe (2 minute, free)'),
      h('ol', { class: 'small' },
        h('li', {}, 'supabase.com kholo → apna project (jhoomwave) → left menu mein "Edge Functions" → "Secrets".'),
        h('li', {}, '"Add new secret": Name mein likho ', h('code', {}, 'ELEVENLABS_API_KEY'), ', Value mein ElevenLabs ki API key (elevenlabs.io → Profile → API Keys).'),
        h('li', {}, 'Save dabao. Phir yahan "🔄 Refresh" dabao. Key kabhi chat ya is page mein mat daalna.'),
        h('li', {}, 'Yeh sirf balance padhta hai — koi gaana nahi banta, koi credit kharch nahi hota.')));

    const llmCard = h('section', { class: 'card w1card' }, h('div', { class: 'hd' }, h('b', {}, '🤖 LLM spend (Song Council)')),
      llm && llm.available ? h('div', { class: 'chips2' },
        stat(usd(llm.today_usd), 'Aaj'),
        stat(usd(llm.month_usd), 'Is mahine' + (llm.monthly_cap_usd != null ? ` (cap ${usd(llm.monthly_cap_usd)})` : '')),
        llm.usd_to_inr ? stat('₹' + num(llm.month_usd * llm.usd_to_inr), 'Is mahine (₹)') : null)
        : h('p', { class: 'small mut' }, m ? 'Song Council tables abhi nahi hain → LLM spend ₹0.' : 'Meter se jawab nahi aaya, LLM spend abhi nahi dikh raha.'));

    const hist = snaps.slice(0, 8);
    page.replaceChildren(
      h('div', { class: 'sech' }, h('h1', {}, '💳 Credits & Spend'), h('small', {}, 'Sirf founder · balance padhna free hai · koi generation nahi')),
      ...banners.map((b) => h('p', { class: 'w1banner', role: 'alert' }, b)),
      h('section', { class: 'card w1card' },
        h('div', { class: 'hd' }, h('b', {}, '🎵 ElevenLabs credits'), h('button', { type: 'button', class: 'btn2', onclick: () => A.rerender() }, '🔄 Refresh')),
        h('div', { class: 'w1big' + (left != null && left < FLOOR ? ' bad' : '') }, num(left), h('small', {}, ' credits bache')),
        h('p', { class: 'small mut' }, srcLine),
        h('div', { class: 'chips2' },
          stat(num(usedToday), 'Aaj kharch (snapshots se)'),
          stat(num(usedMonth), 'Is mahine kharch (snapshots se)'),
          stat(`${music.length} / ${DAY_CAP}`, 'Aaj ke music takes (ledger)', music.length >= DAY_CAP ? 'bad' : ''),
          stat(num(FLOOR), 'Floor (rule)')),
        m && m.error ? h('p', { class: 'msg' }, m.error) : meterR && meterR.error ? h('p', { class: 'msg' }, 'Meter se jawab nahi aaya. Neeche aakhri snapshot dikh raha hai.') : null,
        connectHelp),
      llmCard,
      h('h2', {}, 'Balance history'),
      A.table([{ t: 'Kab', v: (r) => A.fmtDate(r.at) }, { t: 'Credits bache', v: (r) => num(r.credits_left) }, { t: 'Source', v: (r) => (r.source === 'docs' ? '📄 docs' : '⚡ API') }, { t: 'Note', v: (r) => r.note || '' }],
        hist, 'Abhi koi snapshot nahi.'),
      h('p', { class: 'small mut' }, '"Aaj/mahine kharch" = pehle snapshot − abhi ka balance. Top-up ya monthly reset ke baad yeh "—" dikhega. Connector ka "credits shown" kabhi kabhi kam batata hai; asli number account balance hai.'));
  }

  // ---------------------------------------------------------------- 📒 Generation Ledger
  const VERDICT = { final: '🏆 final', kept: '✅ kept', reference: '📎 reference', pending: '⏳ pending', rejected: '❌ rejected', failed: '💥 failed', unknown: '— unknown' };
  const BASIS = { account_delta: 'account', connector_shown: 'connector', batch_total: 'batch total', approx: '~approx', free: 'free', unknown: '?' };
  async function pageLedger(page, A) {
    const { sb, h } = A;
    const { data, error } = await sb.from('generation_ledger').select('*').order('gen_date', { ascending: false }).order('id', { ascending: false }).limit(2000);
    if (error) throw error;
    const rows = data || [];
    const f = { q: '', project: '', kind: '', verdict: '' };
    try { Object.assign(f, JSON.parse(sessionStorage.getItem('jw_ledger_f') || '{}')); } catch (e) {}
    const sel = (k, label, values, names) => {
      const s = h('select', { 'aria-label': label, 'data-f': k }, h('option', { value: '' }, label + ': sab'), values.map((v) => h('option', { value: v, selected: f[k] === v }, names ? names[v] || v : v)));
      s.addEventListener('change', () => { f[k] = s.value; apply(); }); return s;
    };
    const search = h('input', { type: 'search', placeholder: '🔎 Take, model, song-id, note…', 'aria-label': 'Search the ledger', value: f.q, maxlength: 80 });
    search.addEventListener('input', () => { f.q = search.value; apply(); });
    const chips = h('div', { class: 'chips2' }); const totals = h('div', {}); const list = h('div', {}); const count = h('p', { class: 'small mut', role: 'status' });
    const stat = (v, l) => h('div', { class: 'kchip' }, h('div', {}, h('div', { class: 'v' }, v), h('div', { class: 'l' }, l)));
    const sum = (rs) => rs.reduce((t, r) => t + (r.credits == null ? 0 : Number(r.credits)), 0);
    function apply() {
      try { sessionStorage.setItem('jw_ledger_f', JSON.stringify(f)); } catch (e) {}
      const q = f.q.trim().toLowerCase();
      const shown = rows.filter((r) => (!f.project || r.project === f.project) && (!f.kind || r.kind === f.kind) && (!f.verdict || r.verdict === f.verdict)
        && (!q || [r.take_id, r.model, r.song_id, r.notes, r.project].join(' ').toLowerCase().includes(q)));
      count.textContent = `${shown.length} of ${rows.length} takes`;
      chips.replaceChildren(stat(String(shown.length), 'Takes'), stat(num(sum(shown)), 'Credits (jo pata hain)'),
        stat(String(shown.filter((r) => r.credits == null).length), 'Takes: cost pata nahi'), stat(String(shown.filter((r) => r.kept).length), 'Kept / final'));
      const by = {}; shown.forEach((r) => { (by[r.project] = by[r.project] || []).push(r); });
      const proj = Object.entries(by).map(([p, rs]) => ({ p, n: rs.length, c: sum(rs), u: rs.filter((r) => r.credits == null).length, k: rs.filter((r) => r.kept).length, last: rs.map((r) => r.gen_date).sort().pop() }))
        .sort((a, b) => b.c - a.c);
      totals.replaceChildren(A.table([{ t: 'Project', v: (r) => h('b', {}, r.p) }, { t: 'Takes', v: (r) => String(r.n) }, { t: 'Credits', v: (r) => num(r.c) },
        { t: 'Cost ?', v: (r) => (r.u ? String(r.u) : '') }, { t: 'Kept', v: (r) => String(r.k) }, { t: 'Last', v: (r) => r.last }], proj, 'Kuch nahi mila.'));
      list.replaceChildren(A.table([
        { t: 'Date', v: (r) => r.gen_date }, { t: 'Project', v: (r) => r.project }, { t: 'Take', v: (r) => h('b', {}, r.take_id) },
        { t: 'Model', v: (r) => h('span', { class: 'small' }, r.model || '') }, { t: 'Len', v: (r) => (r.duration_s == null ? '' : Math.round(r.duration_s) + ' s') },
        { t: 'Credits', v: (r) => h('span', { title: 'basis: ' + r.credits_basis }, r.credits == null ? '? ' : num(r.credits) + ' ', h('small', { class: 'mut' }, BASIS[r.credits_basis] || r.credits_basis)) },
        { t: 'Verdict', v: (r) => VERDICT[r.verdict] || r.verdict },
        { t: 'Notes', v: (r) => h('span', { class: 'small' }, [r.notes || null, r.song_id ? h('span', { class: 'mut' }, 'id ', h('code', {}, r.song_id)) : null, h('span', { class: 'mut' }, r.source_file)].filter(Boolean).flatMap((x, i) => (i ? [' · ', x] : [x]))) },
      ], shown, rows.length ? 'Is filter mein kuch nahi mila.' : 'Ledger abhi khaali hai.'));
    }
    const projects = [...new Set(rows.map((r) => r.project))].sort();
    page.replaceChildren(
      h('div', { class: 'sech' }, h('h1', {}, '📒 Generation Ledger'), h('small', {}, 'Har take: kab, kya, kitne credits, kya hua · sirf founder')),
      h('details', { class: 'more w1help' }, h('summary', {}, 'Credits column ka matlab'), h('ul', { class: 'small' },
        h('li', {}, h('b', {}, 'account'), ' — balance pehle/baad se (sabse sahi).'),
        h('li', {}, h('b', {}, 'connector'), ' — tool ne jo dikhaya; kabhi kabhi kam batata hai.'),
        h('li', {}, h('b', {}, 'batch total'), ' — poore batch ka kharch pehle take pe; baaki takes pe "?" (per-take split pata nahi).'),
        h('li', {}, h('b', {}, '~approx'), ' — doc mein "~900" likha tha.'),
        h('li', {}, h('b', {}, '?'), ' — cost pata nahi (billing late post hoti hai). Total mein nahi juda.'))),
      chips,
      h('div', { class: 'vfilters' }, search, sel('project', 'Project', projects), sel('kind', 'Type', ['music', 'tts', 'image', 'video', 'edit']), sel('verdict', 'Verdict', Object.keys(VERDICT), VERDICT)),
      h('h2', {}, 'Per-project totals'), totals,
      h('h2', {}, 'Saare takes'), count, list);
    apply();
  }

  // ---------------------------------------------------------------- 📰 Daily Brief (simple, safe markdown)
  function inline(h, s) {
    const out = []; const re = /(\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\((https:\/\/[^\s)]+)\))/g; let i = 0, mm;
    while ((mm = re.exec(s))) {
      if (mm.index > i) out.push(s.slice(i, mm.index));
      if (mm[2]) out.push(h('b', {}, mm[2])); else if (mm[3]) out.push(h('code', {}, mm[3]));
      else out.push(h('a', { href: mm[5], target: '_blank', rel: 'noopener noreferrer' }, mm[4]));
      i = re.lastIndex;
    }
    if (i < s.length) out.push(s.slice(i));
    return out;
  }
  function renderMarkdown(h, md) {
    const box = h('div', { class: 'w1md' }); const lines = String(md || '').replace(/\r/g, '').split('\n');
    let list = null, para = [], tbl = null, code = null;
    const fPara = () => { if (para.length) { box.append(h('p', {}, inline(h, para.join(' ')))); para = []; } };
    const fList = () => { if (list) { box.append(list); list = null; } };
    const fTbl = () => { if (tbl) { box.append(h('div', { class: 'tw' }, tbl)); tbl = null; } };
    const flush = () => { fPara(); fList(); fTbl(); };
    for (const raw of lines) {
      const ln = raw.trimEnd();
      if (code) { if (/^```/.test(ln)) { box.append(h('pre', {}, h('code', {}, code.join('\n')))); code = null; } else code.push(raw); continue; }
      if (/^```/.test(ln)) { flush(); code = []; continue; }
      let m;
      if (!ln.trim()) { flush(); continue; }
      if ((m = ln.match(/^(#{1,4})\s+(.*)$/))) { flush(); box.append(h('h' + Math.min(4, m[1].length + 1), {}, inline(h, m[2]))); continue; }
      if (/^\s*\|/.test(ln)) {
        fPara(); fList();
        const cells = ln.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
        if (!tbl) tbl = h('table', {}, h('thead', {}, h('tr', {}, cells.map((c) => h('th', {}, inline(h, c))))), h('tbody', {}));
        else tbl.tBodies[0].append(h('tr', {}, cells.map((c) => h('td', {}, inline(h, c)))));
        continue;
      }
      if ((m = ln.match(/^\s*(?:[-*]|(\d+)\.)\s+(.*)$/))) {
        fPara(); fTbl();
        const tag = m[1] ? 'ol' : 'ul';
        if (list && list.tagName.toLowerCase() !== tag) fList();
        if (!list) list = h(tag, {});
        list.append(h('li', {}, inline(h, m[2]))); continue;
      }
      fList(); fTbl();
      para.push(ln.trim());
    }
    if (code) box.append(h('pre', {}, h('code', {}, code.join('\n'))));
    flush();
    return box;
  }
  async function pageBrief(page, A) {
    const { sb, h } = A;
    const { data, error } = await sb.from('daily_reports').select('*').order('report_date', { ascending: false }).limit(60);
    if (error) throw error;
    const rows = data || [];
    const head = h('div', { class: 'sech' }, h('h1', {}, '📰 Daily Brief'), h('small', {}, 'Roz ki report · docs/daily/*.md se · sirf founder'));
    if (!rows.length) {
      page.replaceChildren(head, h('p', { class: 'empty' }, 'Abhi koi daily report nahi aayi. Scheduled reporter docs/daily/YYYY-MM-DD.md likhega; tools/office_sync_daily.py usse yahan bhej dega.'));
      return;
    }
    let cur = 0; try { cur = Math.max(0, rows.findIndex((r) => r.report_date === sessionStorage.getItem('jw_brief_d'))); } catch (e) {}
    const view = h('article', { class: 'card w1card' }); const hist = h('ul', { class: 'w1hist' });
    function show(i) {
      cur = i; const r = rows[i];
      try { sessionStorage.setItem('jw_brief_d', r.report_date); } catch (e) {}
      const d = new Date(r.report_date + 'T00:00:00+05:30').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
      view.replaceChildren(h('div', { class: 'hd' }, h('b', {}, (i === 0 ? '🗞️ Latest · ' : '') + d), r.source_file ? h('span', { class: 'small mut' }, r.source_file) : null),
        r.summary ? h('p', { class: 'w1sum' }, r.summary) : null, renderMarkdown(h, r.markdown));
      hist.querySelectorAll('button').forEach((b, k) => b.setAttribute('aria-current', k === i ? 'true' : 'false'));
    }
    rows.forEach((r, i) => hist.append(h('li', {}, h('button', { type: 'button', class: 'lnk', onclick: () => { show(i); view.scrollIntoView({ block: 'start' }); } }, r.report_date), r.summary ? h('span', { class: 'small mut' }, ' — ' + r.summary.slice(0, 90)) : null)));
    page.replaceChildren(head, h('div', { class: 'w1brief' }, view, h('aside', {}, h('h2', {}, 'Purani reports'), hist)));
    show(cur);
  }

  window.JW_EXT = window.JW_EXT || {};
  window.JW_EXT.routes = Object.assign(window.JW_EXT.routes || {}, {
    credits: { label: '💳 Credits', roles: ['owner'], render: pageCredits },
    ledger: { label: '📒 Ledger', roles: ['owner'], render: pageLedger },
    brief: { label: '📰 Daily Brief', roles: ['owner'], render: pageBrief },
  });
  window.JW_EXT.renderMarkdown = renderMarkdown; // for tests
})();
