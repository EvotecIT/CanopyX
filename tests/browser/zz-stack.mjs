import { chromium } from '@playwright/test';
const browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const cdp = await page.context().newCDPSession(page);
const scripts = new Map();
cdp.on('Debugger.scriptParsed', e => scripts.set(e.scriptId, e));
await cdp.send('Debugger.enable'); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start');
await page.goto(process.argv[2], { waitUntil: 'load' }); await page.waitForTimeout(3000);
const { profile } = await cdp.send('Profiler.stop');
const nodes = new Map(profile.nodes.map(n => [n.id, n])); const parent = new Map();
for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
const self = new Map(); profile.samples.forEach((id, i) => self.set(id, (self.get(id) || 0) + (profile.timeDeltas[i] || 0)));
const src = new Map();
async function snip(f) { if (!f.scriptId || f.scriptId === '0') return ''; if (!src.has(f.scriptId)) src.set(f.scriptId, (await cdp.send('Debugger.getScriptSource', { scriptId: f.scriptId })).scriptSource.split('\n'));
  const line = src.get(f.scriptId)[f.lineNumber] || ''; return line.slice(Math.max(0, f.columnNumber - 10), f.columnNumber + 110); }
// group querySelectorAll self time by full caller chain (3 frames)
const chains = {};
for (const [id, us] of self) { const n = nodes.get(id); if (n.callFrame.functionName !== process.argv[3]) continue;
  let p = parent.get(id), chain = []; while (p && chain.length < 4) { chain.push(nodes.get(p).callFrame); p = parent.get(p); }
  const key = JSON.stringify(chain.map(f => [f.scriptId, f.lineNumber, f.columnNumber, f.functionName])); chains[key] = (chains[key] || { us: 0, chain }); chains[key].us += us; }
for (const { us, chain } of Object.values(chains).sort((a, b) => b.us - a.us).slice(0, 4)) {
  console.log('==', (us / 1000).toFixed(0) + 'ms');
  for (const f of chain) console.log('  ', f.functionName || '(anon)', 'script', f.scriptId, (scripts.get(f.scriptId)?.length || 0), ':', (await snip(f)).replace(/\s+/g, ' '));
}
await browser.close();
