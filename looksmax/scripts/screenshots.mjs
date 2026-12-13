// Design QA: screenshots of every page at 390x844 and 1440x900 plus mechanical checks (overflow, raw i18n keys, console errors).
//   BASE_URL=http://localhost:4140 LOCALE=en OUT_DIR=.tmp/shots node scripts/screenshots.mjs
// Needs a running server with the seeded demo account (npm run demo).
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';


/** Playwright 1.66 wants chromium build 1259 but sandboxes often ship an older preinstalled one; use whatever is on disk. */
function findChromium() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const roots = [process.env.PLAYWRIGHT_BROWSERS_PATH, '/opt/pw-browsers', `${process.env.HOME ?? ''}/.cache/ms-playwright`].filter(Boolean);
  for (const root of roots) {
    let dirs = [];
    try { dirs = readdirSync(root).sort().reverse(); } catch { continue; }
    for (const [prefix, rel] of [['chromium_headless_shell-', 'chrome-headless-shell-linux64/chrome-headless-shell'], ['chromium-', 'chrome-linux64/chrome'], ['chromium-', 'chrome-linux/chrome']]) {
      for (const d of dirs) { const p = `${root}/${d}/${rel}`; if (d.startsWith(prefix) && existsSync(p)) return p; }
    }
  }
  return undefined;
}

const BASE = process.env.BASE_URL ?? 'http://localhost:4140';
const OUT = process.env.OUT_DIR ?? '.tmp/shots';
const LOCALE = process.env.LOCALE ?? 'en';
const EMAIL = process.env.DEMO_EMAIL ?? 'demo@chiaro.test';
const PASSWORD = process.env.DEMO_PASSWORD ?? 'demo-passphrase-2024';
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const VIEWPORTS = [{ name: 'mobile', width: 390, height: 844 }, { name: 'desktop', width: 1440, height: 900 }];
const ROUTES = ['/', '/face', '/roadmap', '/grooming', '/wardrobe', '/tryon', '/lookbook', '/progress', '/lifestyle', '/style', '/status', '/settings'];
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: findChromium(), args: ['--no-sandbox'] });
const report = [];

async function audit(page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const inScroller = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') return true; } return false; };
    const wide = [];
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if ((r.right > vw + 1 || r.left < -1) && !inScroller(el) && getComputedStyle(el).position !== 'fixed') wide.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0, 2).join('.')}: ${Math.round(r.left)}..${Math.round(r.right)} "${(el.textContent ?? '').trim().slice(0, 30)}"`);
      if (wide.length >= 6) break;
    }
    const raw = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const s = (n.textContent ?? '').trim();
      if (/^[a-z]{2,10}\.[a-zA-Z0-9]+(\.[a-zA-Z0-9-]+)*$/.test(s) && !s.includes('@') && !/\.(com|test|js|ts|png|jpg|json|zip|html)$/.test(s)) raw.push(s);
    }
    const clipped = [];
    for (const el of document.querySelectorAll('h1,h2,h3,p,button,a,label,span')) {
      if (el.closest('.sr-only')) continue;
      if (el.children.length === 0 && el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflow !== 'visible' && getComputedStyle(el).textOverflow !== 'ellipsis') clipped.push((el.textContent ?? '').trim().slice(0, 40));
      if (clipped.length >= 5) break;
    }
    return { overflowX: document.documentElement.scrollWidth - vw, wide, raw: [...new Set(raw)].slice(0, 8), clipped, title: document.title, h1: document.querySelector('h1')?.textContent?.trim().slice(0, 60) ?? null, lang: document.documentElement.lang };
  });
}

async function run(authed) {
  for (const vp of VIEWPORTS) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, reducedMotion: 'reduce', locale: LOCALE === 'de' ? 'de-DE' : 'en-US' });
    const page = await ctx.newPage();
    const issues = [];
    page.on('console', (m) => { if (m.type() === 'error') issues.push(`console: ${m.text().slice(0, 140)}`); });
    page.on('pageerror', (e) => issues.push(`pageerror: ${String(e).slice(0, 140)}`));
    page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('/api/auth/me')) issues.push(`http ${r.status()} ${r.url().replace(BASE, '')}`); });
    if (authed) {
      const login = await ctx.request.post(`${BASE}/api/auth/login`, { data: { email: EMAIL, password: PASSWORD } });
      if (!login.ok()) throw new Error(`login failed ${login.status()}`);
      const { csrfToken } = await login.json();
      const p = await ctx.request.patch(`${BASE}/api/auth/me`, { data: { locale: LOCALE }, headers: { 'x-csrf-token': csrfToken } });
      if (!p.ok()) throw new Error(`locale patch failed ${p.status()}`);
    }
    for (const route of authed ? ROUTES : ['/login']) {
      if (ONLY && !ONLY.includes(route)) continue;
      issues.length = 0;
      await page.goto(BASE + route, { waitUntil: 'networkidle' });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(500);
      const slug = route === '/' ? 'studio' : route.slice(1);
      const file = `${OUT}/${LOCALE}-${vp.name}-${slug}.jpg`;
      if (vp.name === 'mobile') await page.screenshot({ path: file.replace('.jpg', '-fold.jpg'), type: 'jpeg', quality: 70 });
      await page.addStyleTag({ content: 'nav[aria-label="Primary"]{display:none!important}' }).catch(() => undefined);
      await page.screenshot({ path: file, fullPage: true, type: 'jpeg', quality: 60 });
      const a = await audit(page);
      report.push({ locale: LOCALE, viewport: vp.name, route, file, issues: [...issues], ...a });
      const flags = [a.overflowX > 0 && `overflowX=${a.overflowX}`, a.wide.length && `wide=${a.wide.length}`, a.raw.length && `rawKeys=${a.raw.join('|')}`, a.clipped.length && `clipped=${a.clipped.join('|')}`, issues.length && `issues=${issues.length}`].filter(Boolean);
      console.log(`${vp.name.padEnd(7)} ${route.padEnd(11)} ${flags.length ? flags.join('  ') : 'clean'}`);
    }
    await ctx.close();
  }
}
await run(false);
await run(true);
writeFileSync(`${OUT}/report-${LOCALE}.json`, JSON.stringify(report, null, 1));
await browser.close();
