// 节日主题竞态回归测试：主题 JS / CSS 慢加载期间改设置，最终状态必须等于最后一次设置
// node tests/holiday-race.e2e.js [base]   （需要先 node tests/serve.js 8765）
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:8765/';
const EXE = require('fs').existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined;
let fails = 0; const ok = (c, m) => { console.log((c ? '  ✔ ' : '  ✘ FAIL: ') + m); if (!c) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const FESTIVE = ['#fbf1d3', '#f6c945', '#1c8563', '#1f3f9c', '#c8203a', '#f08a2c'];
const ready = p => p.waitForFunction(() => window.app && document.body.dataset.solverReady === '1', null, { timeout: 60000 });

async function open(br, { js = 0, css = 0, url = '?theme=newyear-2027' } = {}) {
  const ctx = await br.newContext(), p = await ctx.newPage(), errs = [], done = { js: 0, css: 0 };
  p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/GL Driver/.test(m.text())) errs.push(m.text()); });
  // held = the response is withheld until release() is called (deterministic slow network)
  const gates = [];
  const hold = () => new Promise(r => gates.push(r));
  const release = () => { gates.splice(0).forEach(f => f()); };
  if (js) await p.route(/\/js\/core\/holiday-theme\.js/, async r => { if (js === 'hold') await hold(); else await sleep(js); await r.continue(); done.js++; });
  if (css) await p.route(/\/css\/holiday-theme\.css/, async r => { if (css === 'hold') await hold(); else await sleep(css); await r.continue(); done.css++; });
  await p.addInitScript(() => {
    window.__hol = window.__hol || { sets: 0, attrs: 0 };
    const desc = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
    // count greeting creations
    new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.classList && n.classList.contains('holiday-greet')) window.__hol.sets++; })))
      .observe(document, { childList: true, subtree: true });
    new MutationObserver(() => { if (document.documentElement.hasAttribute('data-holiday')) window.__hol.attrs++; })
      .observe(document, { attributes: true, subtree: true, attributeFilter: ['data-holiday'] });
  });
  await p.goto(BASE + url, { waitUntil: 'domcontentloaded' }); await ready(p);
  return { ctx, p, errs, done, release };
}
async function setPref(p, v) {
  if (!(await p.isVisible('#holidayTheme'))) await p.click('#settingsBtn');
  await p.selectOption('#holidayTheme', v);
}
const state = p => p.evaluate(() => ({
  attr: document.documentElement.getAttribute('data-holiday'),
  stick: [...new Set(app.view.stickerMats.map(m => '#' + m.color.getHexString()))],
  themeStickers: !!CubeLab.themeStickers,
  links: document.querySelectorAll('link[href*="holiday-theme.css"]').length,
  active: CubeLab.holidayTheme ? CubeLab.holidayTheme.active() : null,
  pref: localStorage.getItem('cubelab.holiday'),
  greetCount: window.__hol.sets, attrSets: window.__hol.attrs
}));
const festive = s => s.stick.some(c => FESTIVE.includes(c) && c !== '#f6c945') && s.stick.includes('#1f3f9c');
async function solveToEnd(p) {
  await p.keyboard.press('Escape');
  await p.click('#btnSolve'); await p.waitForSelector('#solutionBox:not([hidden])', { timeout: 60000 });
  await p.evaluate(() => { const s = document.getElementById('speed'); s.value = '8'; s.dispatchEvent(new Event('change')); });
  await p.click('#btnPlay');
  await p.waitForFunction(() => app.player.length() && app.player.index === app.player.length() && !app.player.playing, null, { timeout: 120000 });
  await p.waitForTimeout(1000);
}
const greet = p => p.evaluate(() => !!document.querySelector('.holiday-greet'));


const linksInert = p => p.evaluate(() => !document.documentElement.hasAttribute('data-holiday') && [...document.querySelectorAll('link[href*="holiday-theme.css"]')].every(l => l.disabled || !l.sheet));

/** start with the theme on (?theme=...), keep js and/or css withheld, run toggle(p), release, settle */
async function during(br, delays, toggle) {
  const o = await open(br, delays);
  const { p } = o;
  if (delays.js === 'hold') await p.waitForFunction(() => [...document.scripts].some(s => /holiday-theme\.js/.test(s.src)), null, { timeout: 30000 });
  if (delays.css === 'hold') await p.waitForFunction(() => !!document.querySelector('link[href*="holiday-theme.css"]'), null, { timeout: 30000 }).catch(() => {});
  await p.waitForTimeout(200);
  const mid = await state(p);
  await toggle(p);
  await p.waitForTimeout(150);
  o.release();
  if (delays.css === 'hold' && delays.js === 'hold') { await p.waitForTimeout(400); o.release(); }   // css request starts after js arrives
  await p.waitForTimeout(1200);
  return { ...o, mid };
}

async function offDuringLoad(br, label, delays) {
  const { ctx, p, errs, mid } = await during(br, delays, p => setPref(p, 'off'));
  ok(!mid.attr, label + ': theme not yet applied when Off was chosen (load really pending)');
  const s = await state(p);
  ok(s.pref === 'off', label + ': setting saved as off');
  ok(!s.attr && !s.themeStickers && !s.active, label + ': no data-holiday / theme palette after load ' + JSON.stringify({ attr: s.attr, active: s.active, themeStickers: s.themeStickers }));
  ok(!festive(s), label + ': default sticker colors ' + s.stick.join(' '));
  ok(await linksInert(p), label + ': theme stylesheet removed or inert (' + s.links + ' link)');
  await solveToEnd(p);
  ok(!(await greet(p)), label + ': no greeting on solve');
  ok(errs.length === 0, label + ': console clean ' + errs.join(' | '));
  await ctx.close();
}

(async () => {
  const br = await chromium.launch({ executablePath: EXE });

  // control: normal load, then Off works
  {
    const { ctx, p } = await open(br);
    await p.waitForFunction(() => document.documentElement.hasAttribute('data-holiday'));
    await setPref(p, 'off'); await p.waitForTimeout(300);
    const s = await state(p);
    ok(!s.attr && !festive(s), 'control: Off after normal load removes theme');
    await ctx.close();
  }

  const H = 'hold';
  await offDuringLoad(br, 'Off while JS+CSS delayed', { js: H, css: H });
  await offDuringLoad(br, 'Off while JS delayed (CSS fast)', { js: H });
  await offDuringLoad(br, 'Off while CSS delayed (JS fast)', { css: H });

  // On → Off → On quickly while loading: ends themed, applied once
  for (const [label, delays] of [['JS+CSS delayed', { js: H, css: H }], ['CSS delayed', { css: H }], ['JS delayed', { js: H }]]) {
    const { ctx, p, errs } = await during(br, delays, async p => { await setPref(p, 'off'); await p.waitForTimeout(150); await setPref(p, 'on'); });
    const s = await state(p);
    ok(s.attr === 'newyear-2027' && s.active === 'newyear-2027' && festive(s), 'On→Off→On (' + label + '): ends themed ' + JSON.stringify({ attr: s.attr, active: s.active }));
    ok(s.links === 1, 'On→Off→On (' + label + '): exactly one theme stylesheet (' + s.links + ')');
    await solveToEnd(p);
    const gc = await p.evaluate(() => window.__hol.sets);
    ok(await greet(p) && gc === 1, 'On→Off→On (' + label + '): greeting once on solve (' + gc + ')');
    ok(errs.length === 0, 'On→Off→On (' + label + '): console clean ' + errs.join(' | '));
    await ctx.close();
  }

  // Off → On → Off quickly while loading: ends off
  {
    const { ctx, p } = await during(br, { js: H, css: H }, async p => { await setPref(p, 'off'); await p.waitForTimeout(100); await setPref(p, 'on'); await p.waitForTimeout(100); await setPref(p, 'off'); });
    const s = await state(p);
    ok(!s.attr && !s.themeStickers && !festive(s) && await linksInert(p), 'Off→On→Off while loading: ends off ' + JSON.stringify({ attr: s.attr, links: s.links }));
    await ctx.close();
  }

  // midnight leaving the window while the theme is still loading (auto mode)
  {
    const ctx = await br.newContext(), p = await ctx.newPage(), gates = [];
    await p.addInitScript(() => { window.__hol = { sets: 0, attrs: 0 }; });
    await p.clock.install({ time: new Date('2027-01-03T23:59:30') });
    await p.route(/\/js\/core\/holiday-theme\.js/, async r => { await new Promise(f => gates.push(f)); await r.continue(); });
    await p.goto(BASE, { waitUntil: 'domcontentloaded' }); await ready(p);
    await p.waitForTimeout(300);
    const before = await p.evaluate(() => [...document.scripts].some(s => /holiday-theme\.js/.test(s.src)));
    await p.clock.fastForward('00:40');   // crosses Jan 4 00:00:05 → auto turns off
    await p.clock.resume();
    await p.waitForTimeout(200);
    gates.splice(0).forEach(f => f());
    await p.waitForTimeout(1500);
    const s = await state(p);
    ok(before, 'auto: theme JS was requested (and held) before midnight');
    ok(!s.attr && !s.themeStickers && !festive(s), 'auto: midnight Jan 4 during load → theme stays off ' + JSON.stringify({ attr: s.attr }));
    await ctx.close();
  }

  await br.close();
  console.log(fails ? fails + ' FAILED' : 'ALL OK');
  process.exitCode = fails ? 1 : 0;
})().catch(e => { console.error(e); process.exit(1); });
