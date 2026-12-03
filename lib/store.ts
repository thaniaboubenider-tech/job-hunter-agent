import { Redis } from '@upstash/redis';
import { promises as fs } from 'fs';
import path from 'path';
import type { CvRecord, Job, RunLog, Settings } from './types';

export const DEFAULT_SETTINGS: Settings = {
  candidateName: 'Thania Boubenider',
  keywords: [],
  locations: ['Paris'],
};

export interface Store {
  kind: 'redis' | 'file';
  getJobsByIds(ids: string[]): Promise<(Job | null)[]>;
  saveJobs(jobs: Job[]): Promise<void>;
  listJobs(limit?: number): Promise<Job[]>;
  getCv(): Promise<CvRecord | null>;
  setCv(cv: CvRecord): Promise<void>;
  getSettings(): Promise<Settings>;
  saveSettings(s: Settings): Promise<void>;
  addRun(r: RunLog): Promise<void>;
  listRuns(n?: number): Promise<RunLog[]>;
}

const K = { job: (id: string) => `jh:job:${id}`, index: 'jh:jobs', cv: 'jh:cv', settings: 'jh:settings', runs: 'jh:runs' };

function redisStore(redis: Redis): Store {
  return {
    kind: 'redis',
    async getJobsByIds(ids) {
      if (!ids.length) return [];
      return (await redis.mget<(Job | null)[]>(...ids.map(K.job))) ?? ids.map(() => null);
    },
    async saveJobs(jobs) {
      if (!jobs.length) return;
      const p = redis.pipeline();
      for (const j of jobs) {
        p.set(K.job(j.id), j);
        p.zadd(K.index, { score: Date.parse(j.collectedAt) || Date.now(), member: j.id });
      }
      await p.exec();
    },
    async listJobs(limit = 1000) {
      const ids = await redis.zrange<string[]>(K.index, 0, limit - 1, { rev: true });
      if (!ids.length) return [];
      const jobs = await redis.mget<(Job | null)[]>(...ids.map(K.job));
      return jobs.filter((j): j is Job => !!j);
    },
    getCv: () => redis.get<CvRecord>(K.cv),
    async setCv(cv) { await redis.set(K.cv, cv); },
    async getSettings() { return { ...DEFAULT_SETTINGS, ...((await redis.get<Settings>(K.settings)) ?? {}) }; },
    async saveSettings(s) { await redis.set(K.settings, s); },
    async addRun(r) { await redis.lpush(K.runs, r); await redis.ltrim(K.runs, 0, 99); },
    listRuns: (n = 30) => redis.lrange<RunLog>(K.runs, 0, n - 1),
  };
}

/* Local development fallback: a single JSON file. Not usable on Vercel (read-only FS). */
interface FileDb { jobs: Record<string, Job>; cv: CvRecord | null; settings: Settings | null; runs: RunLog[] }
function fileStore(): Store {
  const file = path.join(process.cwd(), '.data', 'db.json');
  let chain: Promise<unknown> = Promise.resolve();
  const read = async (): Promise<FileDb> => {
    try { return JSON.parse(await fs.readFile(file, 'utf8')); }
    catch { return { jobs: {}, cv: null, settings: null, runs: [] }; }
  };
  const mutate = (fn: (db: FileDb) => void) => {
    const next = chain.then(async () => {
      const db = await read();
      fn(db);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, JSON.stringify(db, null, 2));
    });
    chain = next.catch(() => {});
    return next;
  };
  return {
    kind: 'file',
    async getJobsByIds(ids) { const db = await read(); return ids.map((id) => db.jobs[id] ?? null); },
    saveJobs: (jobs) => mutate((db) => { for (const j of jobs) db.jobs[j.id] = j; }),
    async listJobs(limit = 1000) {
      const db = await read();
      return Object.values(db.jobs).sort((a, b) => b.collectedAt.localeCompare(a.collectedAt)).slice(0, limit);
    },
    async getCv() { return (await read()).cv; },
    setCv: (cv) => mutate((db) => { db.cv = cv; }),
    async getSettings() { return { ...DEFAULT_SETTINGS, ...((await read()).settings ?? {}) }; },
    saveSettings: (s) => mutate((db) => { db.settings = s; }),
    addRun: (r) => mutate((db) => { db.runs.unshift(r); db.runs = db.runs.slice(0, 100); }),
    async listRuns(n = 30) { return (await read()).runs.slice(0, n); },
  };
}

let cached: Store | null = null;
export function getStore(): Store {
  if (cached) return cached;
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (url && token) cached = redisStore(new Redis({ url, token }));
  else if (process.env.VERCEL) throw new Error('No database configured: add an Upstash Redis store (UPSTASH_REDIS_REST_URL / _TOKEN) in Vercel.');
  else cached = fileStore();
  return cached;
}
