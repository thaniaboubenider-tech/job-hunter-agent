import { NextResponse } from 'next/server';
import { getStore } from '@/lib/store';
import type { JobStatus } from '@/lib/types';

const STATUSES: JobStatus[] = ['new', 'shortlisted', 'applied', 'rejected', 'archived'];

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { status } = await req.json().catch(() => ({}));
  if (!STATUSES.includes(status)) return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
  const store = getStore();
  const [job] = await store.getJobsByIds([id]);
  if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 });
  const updated = { ...job, status };
  await store.saveJobs([updated]);
  return NextResponse.json({ job: updated });
}
