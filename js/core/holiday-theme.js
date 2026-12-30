/*
 * Holiday themes (lazy module). Loaded by js/app.js only while a theme is active, so it costs nothing on a normal visit.
 * A theme is a config in THEMES below: adding e.g. a Lunar New Year theme means adding one entry here and one line to
 * the small activation table in js/app.js (id + date window), plus nothing else.
 *   id        theme id (also the value of ?theme=<id> and of html[data-holiday])
 *   stickers  display colors for the 3D stickers and the graph nodes, keyed by PHYSICAL color (W Y G B R O ...).
 *             Only rendering changes: P.colors (net editor, palette, camera scan, color names) is untouched.
 *   css       stylesheet, loaded only with the theme
 *   effect    'fireworks' -> canvas fireworks + greeting when a solve finishes
 *   greet     greeting per language ({y} = year), close = accessible label of the dismiss button
 *   year      shown in the greeting
 */
(function (root) {
  'use strict';
  var CL = root.CubeLab, doc = root.document;

  var THEMES = {
    'newyear-2027': {
      id: 'newyear-2027',
      year: 2027,
      css: 'css/holiday-theme.css',
      effect: 'fireworks',
      // festive variant: champagne white, gold yellow, emerald, midnight blue, ruby, amber.
      // Checked with CIE deltaE76 under normal vision and Machado 2009 protan / deutan / tritan simulation:
      // the closest pair is at least as far apart as in the standard palette for every vision type.
      stickers: { W: '#fbf1d3', Y: '#f6c945', G: '#1c8563', B: '#1f3f9c', R: '#c8203a', O: '#f08a2c' },
      greet: {
        en: 'Happy New Year {y}!',
        'zh-Hans': '{y} 新年快乐！',
        'zh-Hant': '{y} 新年快樂！',
        es: '¡Feliz Año Nuevo {y}!',
        ar: 'كل عام وأنتم بخير! عام {y} سعيد',
        pt: 'Feliz Ano Novo de {y}!',
        id: 'Selamat Tahun Baru {y}!',
        ms: 'Selamat Tahun Baharu {y}!',
        fr: 'Bonne année {y} !',
        ja: 'あけまして おめでとうございます！ {y}',
        ru: 'С Новым {y} годом!',
        de: 'Frohes neues Jahr {y}!'
      },
      close: { en: 'Dismiss', 'zh-Hans': '关闭', 'zh-Hant': '關閉', es: 'Cerrar', ar: 'إغلاق', pt: 'Fechar', id: 'Tutup', ms: 'Tutup',
        fr: 'Fermer', ja: '閉じる', ru: 'Закрыть', de: 'Schließen' }
    }
  };

  var cur = null, setSeq = 0, cssLink = null, fx = null, greetEl = null, hideTimer = 0, bound = false;

  function reduced() { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function lang() { return CL.i18n ? CL.i18n.lang() : 'en'; }

  var cssWait = [];
  function cssDone() { var w = cssWait; cssWait = []; w.forEach(function (f) { f(); }); }
  function loadCss(href) {
    return new Promise(function (res) {
      if (cssLink && cssLink.sheet) return res();          // already loaded
      cssWait.push(res);                                     // still loading: wait for it too (don't apply before the CSS)
      if (cssLink) return;
      var l = doc.createElement('link'); l.rel = 'stylesheet'; l.href = href;
      l.onload = l.onerror = function () { if (cssLink === l) cssDone(); };
      doc.head.appendChild(l); cssLink = l;
    });
  }
  function dropCss() {
    if (cssLink && cssLink.parentNode) cssLink.parentNode.removeChild(cssLink);
    cssLink = null; cssDone();                               // pending waiters resolve; their request is stale by now
  }

  /** recolor the current views without touching puzzle data */
  function repaint() {
    var app = root.app; if (!app || !app.view) return;
    var v = app.view, g = app.graph;
    if (v.lastState) v.setState(v.lastState);
    if (g && g.state) { g.fills = g.fills.map(function () { return null; }); g.setState(g.state); }
  }

  function apply(theme) {
    cur = theme;
    CL.themeStickers = theme ? theme.stickers : null;
    if (theme) doc.documentElement.setAttribute('data-holiday', theme.id); else doc.documentElement.removeAttribute('data-holiday');
    if (!theme) dropCss();
    repaint();
    if (!theme) dismiss();
  }

  // ---------------------------------------------------------------- fireworks (own code, canvas 2D, about 3.5 s)
  var COLORS = ['#f6d77a', '#fff1c2', '#ffffff', '#ffd166', '#8fb4ff', '#ff7a8a', '#7fe0c0'];
  function fireworks(host) {
    var cv = doc.createElement('canvas'), ctx = cv.getContext('2d');
    if (!ctx) return null;
    cv.className = 'holiday-fx'; cv.setAttribute('aria-hidden', 'true');
    host.appendChild(cv);
    var dpr = Math.min(root.devicePixelRatio || 1, 2), W = host.clientWidth, H = host.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr; ctx.scale(dpr, dpr);
    var parts = [], rockets = [], t0 = performance.now(), last = t0, shots = 0, nextShot = 0, raf = 0, api;
    function burst(x, y) {
      var col = COLORS[(Math.random() * COLORS.length) | 0], n = 46, gold = Math.random() < 0.5;
      for (var i = 0; i < n; i++) {
        var a = (i / n) * Math.PI * 2 + Math.random() * 0.1, sp = (70 + Math.random() * 90) * Math.min(1, Math.max(0.6, W / 600));
        parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, col: gold && i % 3 === 0 ? '#fff6d8' : col });
      }
    }
    function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; if (cv.parentNode) cv.parentNode.removeChild(cv); if (fx === api) fx = null; }
    function frame(now) {
      var dt = Math.min(0.05, (now - last) / 1000), t = (now - t0) / 1000; last = now;
      ctx.clearRect(0, 0, W, H);
      if (t >= nextShot && shots < 6) {
        shots++; nextShot = t + 0.38;
        rockets.push({ x: W * (0.15 + Math.random() * 0.7), y: H, vy: -(H * 1.05), target: H * (0.15 + Math.random() * 0.3) });
      }
      rockets = rockets.filter(function (r) {
        r.y += r.vy * dt; r.vy += 160 * dt;
        if (r.y <= r.target || r.vy >= 0) { burst(r.x, r.y); return false; }
        ctx.fillStyle = '#ffe9a8'; ctx.fillRect(r.x - 1.5, r.y, 3, 8);
        return true;
      });
      ctx.globalCompositeOperation = 'lighter';
      parts = parts.filter(function (p) {
        p.life -= dt / 1.3; if (p.life <= 0) return false;
        p.vy += 60 * dt; p.vx *= 0.985; p.vy *= 0.985;
        p.x += p.vx * dt; p.y += p.vy * dt;
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.fillStyle = p.col; ctx.beginPath(); ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2); ctx.fill();
        return true;
      });
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      if (t < 3.6 && (rockets.length || parts.length || shots < 6)) raf = requestAnimationFrame(frame);
      else stop();
    }
    api = { stop: stop };
    raf = requestAnimationFrame(frame);
    return api;
  }

  function dismiss() {
    clearTimeout(hideTimer); hideTimer = 0;
    if (fx) fx.stop();
    if (greetEl && greetEl.parentNode) greetEl.parentNode.removeChild(greetEl);
    greetEl = null;
  }

  function fillGreeting() {
    if (!greetEl || !cur) return;
    var L = lang(), g = cur.greet[L] || cur.greet.en;
    greetEl.querySelector('.holiday-greet-text').textContent = g.replace('{y}', String(cur.year));
    greetEl.querySelector('.holiday-greet-close').setAttribute('aria-label', cur.close[L] || cur.close.en);
    greetEl.lang = L; greetEl.dir = L === 'ar' ? 'rtl' : 'ltr';
  }

  /** called by js/app.js when a solve really finishes (playback reached the end solved, or free play was solved) */
  function solved() {
    if (!cur || cur.effect !== 'fireworks') return;
    var host = doc.querySelector('.stage'); if (!host) return;
    dismiss();
    var calm = reduced();
    if (!calm) fx = fireworks(host);
    greetEl = doc.createElement('div');
    greetEl.className = 'holiday-greet' + (calm ? ' calm' : '');
    greetEl.setAttribute('role', 'status');
    greetEl.innerHTML = '<span class="holiday-greet-spark" aria-hidden="true">\u2726</span><span class="holiday-greet-text"></span>' +
      '<button type="button" class="holiday-greet-close">\u00d7</button>';
    greetEl.querySelector('.holiday-greet-close').addEventListener('click', dismiss);
    host.appendChild(greetEl);
    fillGreeting();
    hideTimer = setTimeout(dismiss, calm ? 6000 : 4500);
  }

  function bindOnce() {
    if (bound) return; bound = true;
    if (CL.i18n) CL.i18n.onChange(fillGreeting);
    doc.addEventListener('keydown', function (e) { if (e.key === 'Escape' && greetEl) dismiss(); });
  }

  CL.holidayTheme = {
    themes: THEMES,
    /** show the theme with this id (unknown id: nothing), or hide with null */
    set: function (id) {
      bindOnce();
      var token = ++setSeq;                                  // latest set() wins: an older one still waiting for its CSS is dropped
      var theme = id && THEMES[id];
      if (!theme) { apply(null); return Promise.resolve(null); }
      if (cur === theme) { repaint(); return Promise.resolve(theme); }
      return loadCss(theme.css).then(function () { if (token !== setSeq) return null; apply(theme); return theme; });
    },
    active: function () { return cur ? cur.id : null; },
    /** a puzzle was (re)mounted: its fresh views need the theme colors */
    attach: function () { if (cur) repaint(); },
    solved: solved,
    dismiss: dismiss
  };
})(typeof self !== 'undefined' ? self : globalThis);
