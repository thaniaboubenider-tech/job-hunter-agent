import { NextResponse } from 'next/server';
import { runFranceTravail, scorePending } from '@/lib/pipeline';
import { errMsg } from '@/lib/util';

export const maxDuration = 120;

export async function POST() {
  try {
    const ft = await runFranceTravail('manual');
    const scoring = await scorePending({ budgetMs: 35_000 });
    return NextResponse.json({ francetravail: ft, scoring });
  } catch (e) {
    return NextResponse.json({ error: errMsg(e) }, { status: 500 });
  }
}
