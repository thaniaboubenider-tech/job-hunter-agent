import { NextResponse } from 'next/server';
import { runFranceTravail, scorePending } from '@/lib/pipeline';
import { bearerOk, errMsg } from '@/lib/util';

export const maxDuration = 120;
export const dynamic = 'force-dynamic';

/** Called by Vercel Cron twice a day (see vercel.json). */
export async function GET(req: Request) {
  if (!bearerOk(req, process.env.CRON_SECRET)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const ft = await runFranceTravail('cron');
    const scoring = await scorePending({ budgetMs: 40_000 });
    return NextResponse.json({ francetravail: ft, scoring });
  } catch (e) {
    return NextResponse.json({ error: errMsg(e) }, { status: 500 });
  }
}
