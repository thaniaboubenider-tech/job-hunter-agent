import { createHash } from 'crypto';
import { getStore } from './store';
import { geminiConfigured, gradeJob } from './gemini';
import { franceTravailConfigured, searchOffers } from './francetravail';
import { errMsg, mapLimit } from './util';
import { SOURCES, type Job, type RawJob, type RunLog, type Source } from './types';

export const isSource = (s: unknown): s is Source => SOURCES.includes(s as Source);

function canonicalUrl(url: string): string {
  try {
    const u = new URL(url);
    const jk = u.searchParams.get('jk'); // Indeed job key
    return jk ? `${u.origin}/viewjob?jk=${jk}` : `${u.origin}${u.pathname}`.replace(/\/$/, '');
  } catch { return url.trim(); }
}

export const jobId = (source: Source, r: RawJob) =>
  createHash('sha1').update(`${source}|${r.externalId || canonicalUrl(r.url)}`).digest('hex').slice(0, 16);

const clip = (s: unknown, n: number) => (typeof s === 'string' && s.trim() ? s.trim().slice(0, n) : undefined);

export async function ingest(source: Source, raws: RawJob[], trigger: RunLog['trigger']) {
  const store = getStore();
  const clean = raws
    .filter((r) => r && typeof r.title === 'string' && typeof r.url === 'string' && /^https?:\/\//.test(r.url))
    .slice(0, 300)
    .map((r) => ({
      title: clip(r.title, 200)!, url: r.url.trim().slice(0, 1000),
      company: clip(r.company, 160), location: clip(r.location, 160), contract: clip(r.contract, 80),
      salary: clip(r.salary, 120), description: clip(r.description, 10000), postedAt: clip(r.postedAt, 40),
      externalId: clip(r.externalId, 120), contactEmail: clip(r.contactEmail, 200),
    }))
    .filter((r) => r.title);

  const byId = new Map<string, RawJob>();
  for (const r of clean) byId.set(jobId(source, r), r);
  const ids = [...byId.keys()];
  const existing = await store.getJobsByIds(ids);
  const now = new Date().toISOString();
  const toSave: Job[] = [];
  ids.forEach((id, i) => {
    const r = byId.get(id)!;
    const old = existing[i];
    if (!old) toSave.push({ ...r, id, source, collectedAt: now, status: 'new' });
    else if (r.description && r.description.length > (old.description?.length ?? 0) + 50) {
      toSave.push({ ...old, description: r.description }); // richer capture → keep it
    }
  });
  await store.saveJobs(toSave);
  const added = existing.filter((e) => !e).length;
  await store.addRun({ at: now, source, trigger, found: clean.length, added });
  return { found: clean.length, added };
}

/** Grade un-scored jobs with Gemini, within a time budget (serverless-friendly). */
export async function scorePending({ budgetMs = 45_000, max = 30 } = {}) {
  if (!geminiConfigured()) return { scored: 0, remaining: 0, note: 'GEMINI_API_KEY not set' };
  const store = getStore();
  const cv = await store.getCv();
  if (!cv) return { scored: 0, remaining: 0, note: 'Upload your CV first' };
  const pending = (await store.listJobs()).filter((j) => j.score == null && !j.scoreError && j.status !== 'archived');
  const batch = pending.slice(0, max);
  const deadline = Date.now() + budgetMs;
  let scored = 0;
  await mapLimit(batch, 3, async (job) => {
    if (Date.now() > deadline) return;
    try {
      // Never let a slow/overloaded Gemini call run past the budget (the function would time out).
      const left = deadline - Date.now();
      const g = await Promise.race([
        gradeJob(cv.text, job),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('503 budget exceeded')), Math.max(left, 1_000))),
      ]);
      await store.saveJobs([{ ...job, score: g.score, scoreReason: g.reason, strengths: g.strengths, gaps: g.gaps, scoredAt: new Date().toISOString() }]);
      scored++;
    } catch (e) {
      const msg = errMsg(e);
      if (!/429|503|quota|high demand|UNAVAILABLE/i.test(msg)) await store.saveJobs([{ ...job, scoreError: msg.slice(0, 300) }]);
    }
  });
  return { scored, remaining: pending.length - scored };
}

export async function resetScores() {
  const store = getStore();
  const jobs = await store.listJobs();
  await store.saveJobs(jobs.map(({ score, scoreReason, strengths, gaps, scoredAt, scoreError, ...rest }) => rest as Job));
  return jobs.length;
}

export async function runFranceTravail(trigger: RunLog['trigger']) {
  const store = getStore();
  const at = new Date().toISOString();
  // Optional: France Travail is normally collected by the Chrome extension from francetravail.fr.
  if (!franceTravailConfigured()) return { found: 0, added: 0, skipped: 'API not configured' };
  const settings = await store.getSettings();
  if (!settings.keywords.length) {
    await store.addRun({ at, source: 'francetravail', trigger, found: 0, added: 0, error: 'No search keywords configured' });
    return { found: 0, added: 0 };
  }
  const locations = settings.locations.length ? settings.locations.slice(0, 3) : [undefined];
  const all: RawJob[] = [];
  const errors: string[] = [];
  for (const kw of settings.keywords.slice(0, 6)) {
    for (const loc of locations) {
      try { all.push(...(await searchOffers(kw, loc))); }
      catch (e) { errors.push(errMsg(e)); }
    }
  }
  if (!all.length && errors.length) {
    await store.addRun({ at, source: 'francetravail', trigger, found: 0, added: 0, error: errors[0] });
    return { found: 0, added: 0 };
  }
  return ingest('francetravail', all, trigger);
}
