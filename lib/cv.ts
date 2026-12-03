import type { CvRecord } from './types';
import { extractPdfText } from './gemini';

async function localPdfText(buf: Buffer): Promise<string> {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const { text } = await extractText(pdf, { mergePages: false });
  return (Array.isArray(text) ? text : [text]).join('\n\n');
}

const MAX_ATTACH_BYTES = 1_500_000;
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export async function parseCv(file: File): Promise<CvRecord> {
  const buf = Buffer.from(await file.arrayBuffer());
  const name = file.name || 'cv';
  const lower = name.toLowerCase();
  let text: string;
  let mimeType = file.type;

  if (lower.endsWith('.pdf') || mimeType === 'application/pdf') {
    mimeType = 'application/pdf';
    text = await localPdfText(buf).catch(() => '');
    // Scanned/image PDFs have no text layer: fall back to Gemini.
    if (text.replace(/\s+/g, ' ').trim().length < 200) text = await extractPdfText(buf.toString('base64'));
  } else if (lower.endsWith('.docx') || mimeType === DOCX) {
    mimeType = DOCX;
    const mammoth = await import('mammoth');
    text = (await mammoth.extractRawText({ buffer: buf })).value;
  } else if (lower.endsWith('.doc')) {
    throw new Error('Old .doc files are not supported — in Word, use "Save as" .docx or PDF.');
  } else if (lower.endsWith('.txt') || lower.endsWith('.md')) {
    mimeType = 'text/plain';
    text = buf.toString('utf8');
  } else {
    throw new Error('Upload your CV as PDF or Word (.docx).');
  }

  text = text.replace(/\n{3,}/g, '\n\n').trim();
  if (text.length < 200) throw new Error('Could not read enough text from this file. Is it a scanned image? Try another export.');
  return {
    fileName: name,
    mimeType,
    text,
    base64: buf.length <= MAX_ATTACH_BYTES ? buf.toString('base64') : undefined,
    uploadedAt: new Date().toISOString(),
  };
}
