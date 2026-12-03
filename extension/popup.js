import { SITES } from './sites.js';

const $ = (id) => document.getElementById(id);
const status = (html) => { $('status').innerHTML = html; };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function load() {
  const cfg = await chrome.storage.local.get(['backendUrl', 'ingestToken', 'morning', 'evening', 'enabled', 'lastRun']);
  $('backendUrl').value = cfg.backendUrl ?? '';
  $('ingestToken').value = cfg.ingestToken ?? '';
  $('morning').value = cfg.morning ?? '08:00';
  $('evening').value = cfg.evening ?? '18:00';
  const enabled = cfg.enabled ?? {};
  $('sites').innerHTML = Object.entries(SITES).map(([k, s]) =>
    `<label><input type="checkbox" data-site="${k}" ${enabled[k] !== false ? 'checked' : ''}/>${esc(s.label)}</label>`).join('');
  renderLast(cfg.lastRun);
}

function renderLast(r) {
  if (!r) return status('No run yet. Runs happen at the two times above while Chrome is open.');
  const lines = [`<b>Last run</b> · ${new Date(r.at).toLocaleString()}`];
  if (r.error) lines.push(`<span class="bad">${esc(r.error)}</span>`);
  for (const [k, s] of Object.entries(r.sites ?? {})) {
    const label = SITES[k]?.label ?? k;
    if (s.blocked) lines.push(`<span class="bad">${esc(label)}: verification page — open the site and complete it yourself</span>`);
    else if (s.error) lines.push(`<span class="bad">${esc(label)}: ${esc(s.error)}</span>`);
    else lines.push(`${esc(label)}: <span class="good">+${s.added}</span> new of ${s.found}`);
  }
  status(lines.join('<br>'));
}

$('save').onclick = async () => {
  const backendUrl = $('backendUrl').value.trim().replace(/\/$/, '');
  if (backendUrl) {
    const origin = new URL(backendUrl).origin + '/*';
    const granted = await chrome.permissions.contains({ origins: [origin] }) || await chrome.permissions.request({ origins: [origin] });
    if (!granted) return status('<span class="bad">Permission to reach the dashboard was not granted.</span>');
  }
  const enabled = {};
  document.querySelectorAll('[data-site]').forEach((el) => { enabled[el.dataset.site] = el.checked; });
  await chrome.storage.local.set({ backendUrl, ingestToken: $('ingestToken').value.trim(), morning: $('morning').value, evening: $('evening').value, enabled });
  await chrome.runtime.sendMessage({ type: 'reschedule' });
  status('<span class="good">Saved. Next runs at ' + esc($('morning').value) + ' and ' + esc($('evening').value) + '.</span>');
};

$('run').onclick = async () => {
  $('run').disabled = true;
  status('Running… pages open in background tabs and close by themselves. This takes a few minutes; you can close this popup.');
  const r = await chrome.runtime.sendMessage({ type: 'runNow' });
  $('run').disabled = false;
  if (r?.error && !r.sites) status(`<span class="bad">${esc(r.error)}</span>`); else renderLast(r);
};

$('capture').onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  status('Capturing…');
  const r = await chrome.runtime.sendMessage({ type: 'capture', tabId: tab.id, url: tab.url });
  if (r?.error) status(`<span class="bad">${esc(r.error)}</span>`);
  else status(`<span class="good">Captured ${r.found} listings from ${esc(SITES[r.site].label)} · ${r.added} new</span>`);
};

load();
