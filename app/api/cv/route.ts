import { NextResponse } from 'next/server';
import { getStore } from '@/lib/store';
import { parseCv } from '@/lib/cv';
import { errMsg } from '@/lib/util';

export const maxDuration = 300;

export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'No file uploaded' }, { status: 400 });
  if (file.size > 4_000_000) return NextResponse.json({ error: 'File too large (max 4 MB)' }, { status: 413 });
  try {
    const cv = await parseCv(file);
    await getStore().setCv(cv);
    return NextResponse.json({ fileName: cv.fileName, uploadedAt: cv.uploadedAt, chars: cv.text.length, attachable: !!cv.base64 });
  } catch (e) {
    return NextResponse.json({ error: errMsg(e) }, { status: 400 });
  }
}
