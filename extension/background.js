import { SITES, extractJobs, siteFromHost } from './sites.js';

const DEFAULTS = {
  backendUrl: '', ingestToken: '',
  morning: '08:00', evening: '18:00',
  enabled: { wttj: true, indeed: true, hellowork: true, meteojob: true, fashionjobs: true },
  maxKeywords: 3,
};
const getCfg = async () => ({ ...DEFAULTS, ...(await chrome.storage.local.get(Object.keys(DEFAULTS))) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (min, max) => min + Math.random() * (max - min);

// ── Scheduling: two alarms a day ──────────────────────────────────
function nextAt(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(); d.setHours(h, m, 0, 0);
  if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
  return d.getTime();
}
async function schedule() {
  const cfg = await getCfg();
  await chrome.alarms.clearAll();
  chrome.alarms.create('jh-morning', { when: nextAt(cfg.morning), periodInMinutes: 1440 });
  chrome.alarms.create('jh-evening', { when: nextAt(cfg.evening), periodInMinutes: 1440 });
}
chrome.runtime.onInstalled.addListener(schedule);
chrome.runtime.onStartup.addListener(schedule);
chrome.alarms.onAlarm.addListener((a) => { if (a.name.startsWith('jh-')) runAll('extension'); });

// ── Backend ───────────────────────────────────────────────────────
async function backend(cfg, path, init = {}) {
  if (!cfg.backendUrl || !cfg.ingestToken) throw new Error('Set the dashboard URL and ingest token in the extension popup.');
  const res = await fetch(cfg.backendUrl.replace(/\/$/, '') + path, {
    ...init,
    headers: { authorization: `Bearer ${cfg.ingestToken}`, 'content-type': 'application/json', ...(init.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Dashboard returned ${res.status}`);
  return data;
}

// ── Collecting from a page in the user's own session ─────────────
function waitForLoad(tabId, timeout = 45000) {
  return new Promise((resolve) => {
    const done = () => { clearTimeout(t); chrome.tabs.onUpdated.removeListener(listener); resolve(); };
    const listener = (id, info) => { if (id === tabId && info.status === 'complete') done(); };
    const t = setTimeout(done, timeout);
    chrome.tabs.onUpdated.addListener(listener);
  });
}

async function openBackgroundTab(url) {
  try { return await chrome.tabs.create({ url, active: false }); }
  catch { const w = await chrome.windows.create({ url, focused: false, state: 'minimized' }); return w.tabs[0]; }
}

async function collectPage(site, url) {
  const tab = await openBackgroundTab(url);
  try {
    await waitForLoad(tab.id);
    await sleep(jitter(3000, 6000)); // let client-rendered lists appear
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractJobs, args: [site] });
    return res?.result ?? { blocked: false, jobs: [] };
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}

let running = false;
async function runAll(trigger) {
  if (running) return { error: 'A run is already in progress' };
  running = true;
  chrome.action.setBadgeBackgroundColor({ color: '#8b5cf6' });
  chrome.action.setBadgeText({ text: '…' });
  const summary = { at: new Date().toISOString(), sites: {} };
  try {
    const cfg = await getCfg();
    const { keywords, locations } = await backend(cfg, '/api/ingest');
    if (!keywords?.length) throw new Error('No keywords set in the dashboard.');
    const loc = locations?.[0] ?? '';
    for (const [site, def] of Object.entries(SITES)) {
      if (!cfg.enabled[site]) continue;
      const jobs = []; let blocked = false; let error;
      for (const kw of keywords.slice(0, cfg.maxKeywords)) {
        const url = def.search.replace('{q}', encodeURIComponent(kw)).replace('{l}', encodeURIComponent(loc));
        try {
          const r = await collectPage(site, url);
          if (r.blocked) { blocked = true; break; } // don't push past a challenge page
          jobs.push(...r.jobs);
        } catch (e) { error = String(e.message || e); }
        await sleep(jitter(6000, 14000)); // human pace between pages
      }
      let result = {};
      if (jobs.length) {
        try { result = await backend(cfg, '/api/ingest', { method: 'POST', body: JSON.stringify({ source: site, jobs, trigger }) }); }
        catch (e) { error = String(e.message || e); }
      }
      summary.sites[site] = { found: jobs.length, added: result.added ?? 0, blocked, error };
    }
  } catch (e) {
    summary.error = String(e.message || e);
  } finally {
    running = false;
    await chrome.storage.local.set({ lastRun: summary });
    const bad = summary.error || Object.values(summary.sites).some((s) => s.blocked || s.error);
    chrome.action.setBadgeBackgroundColor({ color: bad ? '#fb7185' : '#34d399' });
    chrome.action.setBadgeText({ text: bad ? '!' : '✓' });
  }
  return summary;
}

async function captureTab(tabId, url) {
  const site = url ? siteFromHost(new URL(url).hostname) : null;
  if (!site) throw new Error('This page is not one of the supported job sites.');
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: extractJobs, args: [site] });
  const r = res?.result ?? { jobs: [] };
  if (r.blocked) throw new Error('The site is showing a verification page — complete it yourself, then try again.');
  if (!r.jobs.length) throw new Error('No job listings found on this page.');
  const cfg = await getCfg();
  const out = await backend(cfg, '/api/ingest', { method: 'POST', body: JSON.stringify({ source: site, jobs: r.jobs, trigger: 'capture' }) });
  return { site, found: r.jobs.length, added: out.added };
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  (async () => {
    try {
      if (msg.type === 'runNow') reply(await runAll('extension'));
      else if (msg.type === 'capture') reply(await captureTab(msg.tabId, msg.url));
      else if (msg.type === 'reschedule') { await schedule(); reply({ ok: true }); }
      else if (msg.type === 'status') reply({ running, alarms: await chrome.alarms.getAll() });
    } catch (e) { reply({ error: String(e.message || e) }); }
  })();
  return true;
});
