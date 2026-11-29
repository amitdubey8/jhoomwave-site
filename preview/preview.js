/* JHOOMWAVE preview: subtle scroll reveal + the business hero equalizer. No libraries, no network.
   Respects prefers-reduced-motion and pauses the canvas when it is off screen. */
(function () {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const body = document.body;
  if (!still && 'IntersectionObserver' in window) {
    const els = document.querySelectorAll('.pv section .sh, .pv .shelf, .pv .steps, .pv .songs, .pv .xp, .pv .biz, .pv .road, .pv .faq, .pv .aud, .pv .flow, .pv .final, .pv .film, .pv .split > *, .pv .demo');
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
    els.forEach((el, i) => {
      if (el.closest('.hero, .bh')) return;
      el.classList.add('rv'); io.observe(el);
    });
    body.classList.add('rv-on');
  }
  const c = document.querySelector('.bh .eqc');
  if (!c || !c.getContext) return;
  const x = c.getContext('2d'); let w = 0, h = 0, vis = true, raf = 0;
  const size = () => { const d = Math.min(devicePixelRatio || 1, 2); w = c.clientWidth; h = c.clientHeight; c.width = w * d; c.height = h * d; x.setTransform(d, 0, 0, d, 0, 0); };
  function draw(t) {
    raf = 0; x.clearRect(0, 0, w, h);
    const g = x.createLinearGradient(0, h, 0, 0); g.addColorStop(0, '#7B2FF7'); g.addColorStop(.6, '#FF2E88'); g.addColorStop(1, '#FF8A00');
    x.fillStyle = g;
    const bw = Math.max(6, w / 48), gap = bw * .7, n = Math.ceil(w / (bw + gap));
    for (let i = 0; i < n; i++) {
      const p = i / n, a = Math.max(.08, Math.min(1, .45 + .35 * Math.sin(p * 7 + t * .0011) * Math.cos(p * 2.3 - t * .0006) + .2 * Math.sin(p * 23 + t * .0025)));
      const bh = a * h * .9; x.globalAlpha = .35 + .65 * a;
      x.beginPath(); x.roundRect ? x.roundRect(i * (bw + gap), h - bh, bw, bh, bw / 2) : x.rect(i * (bw + gap), h - bh, bw, bh); x.fill();
    }
    x.globalAlpha = 1;
    if (vis && !still) raf = requestAnimationFrame(draw);
  }
  const go = () => { if (!raf && vis) raf = requestAnimationFrame(draw); };
  size(); addEventListener('resize', () => { size(); go(); });
  if ('IntersectionObserver' in window) new IntersectionObserver(es => { vis = es[0].isIntersecting; go(); }).observe(c);
  go();
})();
