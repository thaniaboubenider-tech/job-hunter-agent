import { NextResponse } from 'next/server';
import { getStore } from '@/lib/store';
import { draftApplication } from '@/lib/gemini';
import { errMsg } from '@/lib/util';

export const maxDuration = 300;

/** Generate a tailored cover letter + CV suggestions (draft only — nothing is sent). */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const store = getStore();
  const [[job], cv, settings] = await Promise.all([store.getJobsByIds([id]), store.getCv(), store.getSettings()]);
  if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 });
  if (!cv) return NextResponse.json({ error: 'Upload your CV first' }, { status: 400 });
  try {
    const d = await draftApplication(cv.text, job, settings);
    const updated = {
      ...job,
      application: { ...d, to: job.application?.to ?? job.contactEmail, generatedAt: new Date().toISOString() },
    };
    await store.saveJobs([updated]);
    return NextResponse.json({ job: updated });
  } catch (e) {
    return NextResponse.json({ error: errMsg(e) }, { status: 502 });
  }
}

/** Save edits to the draft. */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const store = getStore();
  const [job] = await store.getJobsByIds([id]);
  if (!job?.application) return NextResponse.json({ error: 'No draft to update' }, { status: 404 });
  if (job.application.sentAt) return NextResponse.json({ error: 'Already sent' }, { status: 409 });
  const a = job.application;
  const updated = {
    ...job,
    application: {
      ...a,
      subject: typeof body.subject === 'string' ? body.subject.slice(0, 300) : a.subject,
      coverLetter: typeof body.coverLetter === 'string' ? body.coverLetter.slice(0, 20000) : a.coverLetter,
      to: typeof body.to === 'string' ? body.to.trim().slice(0, 200) : a.to,
    },
  };
  await store.saveJobs([updated]);
  return NextResponse.json({ job: updated });
}
