import { NextResponse } from 'next/server';
import { getStore } from '@/lib/store';

const list = (v: unknown, max: number) =>
  Array.isArray(v) ? [...new Set(v.map((x) => String(x).trim()).filter(Boolean))].slice(0, max).map((s) => s.slice(0, 80)) : [];

export async function PUT(req: Request) {
  const body = await req.json().catch(() => ({}));
  const store = getStore();
  const current = await store.getSettings();
  const settings = {
    candidateName: typeof body.candidateName === 'string' && body.candidateName.trim() ? body.candidateName.trim().slice(0, 80) : current.candidateName,
    keywords: list(body.keywords, 10),
    locations: list(body.locations, 5),
  };
  await store.saveSettings(settings);
  return NextResponse.json({ settings });
}
