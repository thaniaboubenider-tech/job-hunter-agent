import type { Job, Settings } from './types';
import { sleep } from './util';

export const geminiConfigured = () => !!process.env.GEMINI_API_KEY;
const model = () => process.env.GEMINI_MODEL || 'gemini-2.5-flash';

type Part = { text: string } | { inline_data: { mime_type: string; data: string } };

async function generate(parts: Part[], opts: { schema?: object; temperature?: number } = {}): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY is not set');
  const body = JSON.stringify({
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature: opts.temperature ?? 0.3,
      ...(opts.schema ? { responseMimeType: 'application/json', responseSchema: opts.schema } : {}),
    },
  });
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model()}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body,
    });
    if ((res.status === 429 || res.status >= 500) && attempt < 2) { await sleep(2000 * (attempt + 1)); continue; }
    if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = await res.json();
    const text: string = (data.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('');
    if (!text) throw new Error(`Gemini returned no text (${data.candidates?.[0]?.finishReason ?? 'unknown reason'})`);
    return text;
  }
}

/** Extract plain text from a PDF CV (Gemini reads PDFs natively). */
export async function extractPdfText(base64: string): Promise<string> {
  return generate([
    { inline_data: { mime_type: 'application/pdf', data: base64 } },
    { text: 'Transcribe this CV to plain text. Keep every section, date, job title, skill and language. Output only the text.' },
  ], { temperature: 0 });
}

function jobBlock(job: Job): string {
  return [
    `Title: ${job.title}`,
    job.company && `Company: ${job.company}`,
    job.location && `Location: ${job.location}`,
    job.contract && `Contract: ${job.contract}`,
    job.salary && `Salary: ${job.salary}`,
    `Source: ${job.source}`,
    `Description:\n${(job.description || '(only the listing card was captured — judge from the title and snippet)').slice(0, 7000)}`,
  ].filter(Boolean).join('\n');
}

export interface Grade { score: number; reason: string; strengths: string[]; gaps: string[] }

export async function gradeJob(cvText: string, job: Job): Promise<Grade> {
  const prompt = `You are a strict, honest career advisor. Grade how well this candidate fits this job, from 1 to 10.

Rubric:
10 = near-perfect match (role, seniority, skills, sector, location, contract all align)
8-9 = strong match, minor gaps
6-7 = plausible, some notable gaps
4-5 = weak, major gaps or different seniority/field
1-3 = clearly not a fit

Be calibrated: most jobs should not score 8+. Write reason/strengths/gaps in English, concise.

=== CANDIDATE CV ===
${cvText.slice(0, 12000)}

=== JOB ===
${jobBlock(job)}`;
  const text = await generate([{ text: prompt }], {
    temperature: 0.1,
    schema: {
      type: 'OBJECT',
      properties: {
        score: { type: 'INTEGER', description: '1 to 10' },
        reason: { type: 'STRING', description: 'One or two sentences' },
        strengths: { type: 'ARRAY', items: { type: 'STRING' } },
        gaps: { type: 'ARRAY', items: { type: 'STRING' } },
      },
      required: ['score', 'reason', 'strengths', 'gaps'],
    },
  });
  const g = JSON.parse(text) as Grade;
  g.score = Math.max(1, Math.min(10, Math.round(Number(g.score) || 1)));
  g.strengths = (g.strengths ?? []).slice(0, 5);
  g.gaps = (g.gaps ?? []).slice(0, 5);
  return g;
}

export interface Draft { subject: string; coverLetter: string; cvSuggestions: string[] }

export async function draftApplication(cvText: string, job: Job, settings: Settings): Promise<Draft> {
  const prompt = `Write a job application for ${settings.candidateName}.

Rules:
- Write the cover letter in the language of the job posting (French if the posting is in French).
- 250–350 words, specific to this company and role, professional but warm. No clichés, no placeholders like [Company].
- Use ONLY facts from the CV. Never invent experience, degrees, numbers or skills.
- Plain text suitable for an email body, ending with the signature "${settings.candidateName}".
- subject: a short email subject line in the posting's language (e.g. "Candidature – <job title>").
- cvSuggestions: 4–7 concrete, actionable edits to tailor the CV to this job (reorder, reword, emphasise, keywords to add if truthful). In English.

=== CV ===
${cvText.slice(0, 12000)}

=== JOB ===
${jobBlock(job)}`;
  const text = await generate([{ text: prompt }], {
    temperature: 0.6,
    schema: {
      type: 'OBJECT',
      properties: {
        subject: { type: 'STRING' },
        coverLetter: { type: 'STRING' },
        cvSuggestions: { type: 'ARRAY', items: { type: 'STRING' } },
      },
      required: ['subject', 'coverLetter', 'cvSuggestions'],
    },
  });
  return JSON.parse(text) as Draft;
}
