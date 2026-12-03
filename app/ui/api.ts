import type { Job, RunLog, Settings } from '@/lib/types';

export interface DashboardData {
  jobs: Job[];
  runs: RunLog[];
  settings: Settings;
  cv: { fileName: string; uploadedAt: string; chars: number; attachable: boolean } | null;
  config: { gemini: boolean; francetravail: boolean; gmail: boolean; store: 'redis' | 'file'; extension: boolean };
}

export async function api<T = any>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const r = await fetch(path, {
    ...rest,
    ...(json !== undefined ? { body: JSON.stringify(json), headers: { 'content-type': 'application/json' } } : {}),
  });
  if (r.status === 401) { window.location.href = '/login'; throw new Error('Signed out'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `${r.status} ${r.statusText}`);
  return data as T;
}

export const SOURCE_COLORS: Record<string, string> = {
  wttj: '#facc15', indeed: '#60a5fa', hellowork: '#fb923c',
  fashionjobs: '#f472b6', meteojob: '#38bdf8', francetravail: '#a78bfa',
};

export const scoreClass = (s?: number) => (s == null ? '' : s >= 8 ? 'good' : s >= 5 ? 'mid' : 'bad');

export function timeAgo(iso?: string): string {
  if (!iso) return '';
  const d = (Date.now() - Date.parse(iso)) / 1000;
  if (d < 60) return 'just now';
  if (d < 3600) return `${Math.floor(d / 60)} min ago`;
  if (d < 86400) return `${Math.floor(d / 3600)} h ago`;
  return `${Math.floor(d / 86400)} d ago`;
}
