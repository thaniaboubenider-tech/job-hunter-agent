import { NextResponse } from 'next/server';
import { getStore } from '@/lib/store';
import { EMAIL_RE, gmailConfigured, sendEmail } from '@/lib/gmail';
import { errMsg } from '@/lib/util';

/**
 * Sends ONLY when called from the dashboard's explicit "Approve & send" action,
 * with the exact subject/body/recipient the user reviewed.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { to, subject, coverLetter, attachCv, approved } = await req.json().catch(() => ({}));
  if (approved !== true) return NextResponse.json({ error: 'Explicit approval required' }, { status: 400 });
  if (!gmailConfigured()) return NextResponse.json({ error: 'Gmail is not configured' }, { status: 400 });
  if (typeof to !== 'string' || !EMAIL_RE.test(to.trim())) return NextResponse.json({ error: 'Enter a valid recipient email' }, { status: 400 });
  if (typeof subject !== 'string' || typeof coverLetter !== 'string' || coverLetter.trim().length < 50) {
    return NextResponse.json({ error: 'Subject and letter are required' }, { status: 400 });
  }
  const store = getStore();
  const [[job], cv, settings] = await Promise.all([store.getJobsByIds([id]), store.getCv(), store.getSettings()]);
  if (!job?.application) return NextResponse.json({ error: 'Generate the application first' }, { status: 404 });
  if (job.application.sentAt) return NextResponse.json({ error: 'This application was already sent' }, { status: 409 });
  try {
    const messageId = await sendEmail({
      to: to.trim(), subject, text: coverLetter, fromName: settings.candidateName,
      attachment: attachCv && cv?.base64 ? { filename: cv.fileName, mimeType: cv.mimeType, base64: cv.base64 } : undefined,
    });
    const updated = {
      ...job, status: 'applied' as const,
      application: { ...job.application, to: to.trim(), subject, coverLetter, sentAt: new Date().toISOString(), gmailMessageId: messageId },
    };
    await store.saveJobs([updated]);
    return NextResponse.json({ job: updated });
  } catch (e) {
    return NextResponse.json({ error: errMsg(e) }, { status: 502 });
  }
}
