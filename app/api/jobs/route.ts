import { NextResponse } from 'next/server';
import { getStore } from '@/lib/store';
import { geminiConfigured } from '@/lib/gemini';
import { franceTravailConfigured } from '@/lib/francetravail';
import { gmailConfigured } from '@/lib/gmail';
import { errMsg } from '@/lib/util';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const store = getStore();
    const [jobs, runs, cv, settings] = await Promise.all([store.listJobs(), store.listRuns(25), store.getCv(), store.getSettings()]);
    return NextResponse.json({
      jobs, runs, settings,
      cv: cv ? { fileName: cv.fileName, uploadedAt: cv.uploadedAt, chars: cv.text.length, attachable: !!cv.base64 } : null,
      config: {
        gemini: geminiConfigured(), francetravail: franceTravailConfigured(), gmail: gmailConfigured(),
        store: store.kind, extension: !!process.env.INGEST_TOKEN,
      },
    });
  } catch (e) {
    return NextResponse.json({ error: errMsg(e) }, { status: 500 });
  }
}
