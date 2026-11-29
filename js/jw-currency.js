/* JHOOMWAVE region pricing: India sees ₹ (INR), everyone else can see $ (USD).
 *
 * No paid or external API: the region is guessed from the browser's time zone
 * (Asia/Kolkata / Asia/Calcutta) and language list (anything ending in "-IN").
 *
 * Markup it understands:
 *   <span data-inr="99">₹99</span>            price text, swapped to the USD price
 *   <a data-usd-href="#stripe-coming-soon">    link target used when showing USD
 *   <span data-region-only="inr">              shown only for INR (GST, UPI text)
 *   <span data-region-only="usd" hidden>       shown only for USD
 *
 * Preview while USD is off:  add ?cur=usd to any page URL (?cur=inr goes back).
 * Exposes window.jwCurrency = { region, cur, format(amount), apply(), set(cur) }.
 */
(function () {
  'use strict';

  /* ===================== CONFIG (founder edits only this block) ===================== */
  var CONFIG = {
    // false = real visitors always see ₹, exactly like today. Only ?cur=usd previews USD.
    // Set to true ONLY after the founder approves the USD prices + Stripe checkout is live.
    USD_ENABLED: false,

    // DRAFT — founder must approve. INR price -> USD price shown to visitors outside India.
    // Key = INR amount used in data-inr="..." on the page. Value = USD amount.
    USD_PRICES: {
      9: 0.99,       // ready song, add-on: WhatsApp status video
      19: 0.99,      // add-on: instrumental
      29: 1.99,      // name card / fun announcement, second language, DJ wholesale
      99: 4.99,      // name song, kids songs, bakery add-on
      149: 6.99,     // couple song, Plus (per month)
      199: 8.99,     // devotional, varmala, festival
      249: 9.99,     // kids pack, 1st birthday
      299: 12.99,    // wedding entry, anniversary, Booth Night Pass
      499: 19.99,    // family mashup (8), sangeet, golden anniversary
      999: 39.99,    // family mashup (20), Yaadein, shop jingle
      1999: 79.99,   // Wedding Pack
      2999: 49,      // business Starter / Schools / DJs (per month)
      3999: 69,      // corporate birthdays (per month)
      7999: 129,     // business Growth (per month)
      9999: 169,     // business Venue (per month)
      19999: 299     // brand anthem (one-time)
    },

    STRIPE_PLACEHOLDER: '#stripe-coming-soon', // no keys, no live payment code yet
    STORAGE_KEY: 'jw_cur'
  };
  /* ================================================================================== */

  function detectRegion() {
    try {
      var tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      if (tz === 'Asia/Kolkata' || tz === 'Asia/Calcutta') return 'IN';
    } catch (e) {}
    try {
      var langs = navigator.languages || [navigator.language || ''];
      for (var i = 0; i < langs.length; i++) if (/-IN$/i.test(langs[i] || '')) return 'IN';
    } catch (e) {}
    return 'GLOBAL';
  }

  function readStore() { try { return localStorage.getItem(CONFIG.STORAGE_KEY); } catch (e) { return null; } }
  function writeStore(v) { try { localStorage.setItem(CONFIG.STORAGE_KEY, v); } catch (e) {} }
  function urlCur() {
    try { var c = (new URLSearchParams(location.search).get('cur') || '').toLowerCase(); return c === 'usd' || c === 'inr' ? c : null; }
    catch (e) { return null; }
  }

  var region = detectRegion();
  var fromUrl = urlCur();
  var preview = !CONFIG.USD_ENABLED && fromUrl === 'usd';
  var cur = 'inr';
  if (fromUrl) cur = fromUrl;
  else if (CONFIG.USD_ENABLED) {
    var saved = readStore();
    cur = saved === 'usd' || saved === 'inr' ? saved : (region === 'IN' ? 'inr' : 'usd');
  }
  if (!CONFIG.USD_ENABLED && cur === 'usd' && !preview) cur = 'inr';

  function fmtInr(n) { return '₹' + Number(n).toLocaleString('en-IN'); }
  function fmtUsd(n) { n = Number(n); return '$' + (n % 1 ? n.toFixed(2) : String(n)); }
  function usdFor(inr) { var u = CONFIG.USD_PRICES[Number(inr)]; return u == null ? null : u; }

  // format(amount): amount is the INR price; returns text in the active currency.
  function format(amount) {
    if (cur !== 'usd') return fmtInr(amount);
    var u = usdFor(amount);
    return u == null ? 'Price on request' : fmtUsd(u);
  }

  var active = CONFIG.USD_ENABLED || preview;

  function apply() {
    document.documentElement.setAttribute('data-cur', cur);
    document.querySelectorAll('[data-inr]').forEach(function (el) { el.textContent = format(el.getAttribute('data-inr')); });
    document.querySelectorAll('[data-usd-href]').forEach(function (a) {
      if (!a.hasAttribute('data-inr-href')) a.setAttribute('data-inr-href', a.getAttribute('href') || '');
      a.setAttribute('href', cur === 'usd' ? a.getAttribute('data-usd-href') : a.getAttribute('data-inr-href'));
    });
    document.querySelectorAll('[data-region-only]').forEach(function (el) { el.hidden = el.getAttribute('data-region-only') !== cur; });
    document.querySelectorAll('.jwc-tg button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-c') === cur)); });
    api.cur = cur;
  }

  function set(c) {
    if (c !== 'usd' && c !== 'inr') return;
    if (c === 'usd' && !active) return;
    cur = c;
    if (CONFIG.USD_ENABLED) writeStore(c); // preview mode never stores anything
    apply();
  }

  // Small bar under the nav: currency toggle + "international checkout coming soon".
  // Only appears when USD is enabled, or during a ?cur=usd preview.
  function bar() {
    if (!active || document.getElementById('stripe-coming-soon')) return;
    var st = document.createElement('style');
    st.textContent = '.jwc{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px 14px;padding:8px 16px;font:500 13.5px var(--body,system-ui);color:var(--mute,#bbb);background:rgb(255 255 255/.04);border-bottom:1px solid var(--line,#333);text-align:center}' +
      '.jwc-tg{display:inline-flex;padding:3px;border-radius:999px;border:1px solid var(--line,#333);background:var(--night-2,#1a1024)}' +
      '.jwc-tg button{min-height:32px;padding:0 12px;border:0;border-radius:999px;background:none;color:inherit;font:600 13px var(--body,system-ui);cursor:pointer}' +
      '.jwc-tg button[aria-pressed="true"]{background:var(--wave,#7B2FF7);color:#fff}' +
      '.jwc a{color:#fff;text-decoration:underline}.jwc b{color:#fff}';
    document.head.appendChild(st);
    var d = document.createElement('div');
    d.className = 'jwc'; d.id = 'stripe-coming-soon'; d.tabIndex = -1;
    d.innerHTML = (preview ? '<b>USD preview (draft prices, not live)</b>' : '') +
      '<span class="jwc-tg" role="group" aria-label="Show prices in"><button type="button" data-c="inr" aria-pressed="false">₹ INR</button><button type="button" data-c="usd" aria-pressed="false">$ USD</button></span>' +
      '<span data-region-only="usd" hidden>International checkout coming soon — <a href="#" data-chat>contact us</a> to order.</span>' +
      '<span data-region-only="inr">Prices in Indian rupees, GST included.</span>';
    d.querySelectorAll('.jwc-tg button').forEach(function (b) { b.addEventListener('click', function () { set(b.getAttribute('data-c')); }); });
    var nav = document.querySelector('nav.jn');
    if (nav && nav.parentNode) nav.parentNode.insertBefore(d, nav.nextSibling); else document.body.insertBefore(d, document.body.firstChild);
  }

  var api = window.jwCurrency = { region: region, cur: cur, preview: preview, enabled: CONFIG.USD_ENABLED, format: format, apply: apply, set: set, config: CONFIG };

  // USD off and no ?cur=usd preview: touch nothing, the page stays exactly as written (₹).
  function init() { if (!active) return; bar(); apply(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
