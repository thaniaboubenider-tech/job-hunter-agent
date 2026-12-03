import { NextResponse } from 'next/server';
import { resetScores, scorePending } from '@/lib/pipeline';
import { errMsg } from '@/lib/util';

export const maxDuration = 120;

export async function POST(req: Request) {
  const { reset } = await req.json().catch(() => ({}));
  try {
    if (reset === true) await resetScores();
    return NextResponse.json(await scorePending({ budgetMs: 50_000 }));
  } catch (e) {
    return NextResponse.json({ error: errMsg(e) }, { status: 500 });
  }
}
