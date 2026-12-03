import { NextResponse } from 'next/server';
import { getStore } from '@/lib/store';
import { ingest, isSource, scorePending } from '@/lib/pipeline';
import { bearerOk, errMsg } from '@/lib/util';

export const maxDuration = 60;

/** Extension reads the search settings from here. */
export async function GET(req: Request) {
  if (!bearerOk(req, process.env.INGEST_TOKEN)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const s = await getStore().getSettings();
    return NextResponse.json({ keywords: s.keywords, locations: s.locations });
  } catch (e) {
    return NextResponse.json({ error: errMsg(e) }, { status: 500 });
  }
}

/** Extension posts listings extracted from the user's signed-in browser session. */
export async function POST(req: Request) {
  if (!bearerOk(req, process.env.INGEST_TOKEN)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body || !isSource(body.source) || body.source === 'francetravail' || !Array.isArray(body.jobs)) {
    return NextResponse.json({ error: 'Expected { source, jobs[] }' }, { status: 400 });
  }
  try {
    const result = await ingest(body.source, body.jobs, body.trigger === 'capture' ? 'capture' : 'extension');
    const scoring = await scorePending({ budgetMs: 35_000, max: 15 });
    return NextResponse.json({ ...result, ...scoring });
  } catch (e) {
    return NextResponse.json({ error: errMsg(e) }, { status: 500 });
  }
}
