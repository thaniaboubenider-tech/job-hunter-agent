import type { Job, Settings } from './types';
import { sleep } from './util';

export const geminiConfigured = () => !!process.env.GEMINI_API_KEY;
// Fast model for grading many listings; stronger model for letters and CV reading.
// Each list is tried in order: a model that is overloaded (503) or retired (404) falls through to the next.
const list = (v: string | undefined, d: string[]) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : d);
const GRADER = () => list(process.env.GEMINI_MODEL, ['gemini-3.1-flash-lite', 'gemini-3.5-flash', 'gemini-flash-lite-latest']);
const WRITER = () => list(process.env.GEMINI_WRITER_MODEL, ['gemini-3.5-flash', 'gemini-flash-latest', 'gemini-3.1-flash-lite']);

type Part = { text: string } | { inline_data: { mime_type: string; data: string } };

async function generate(parts: Part[], opts: { schema?: object; temperature?: number; models?: string[] } = {}): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY is not set');
  const body = JSON.stringify({
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature: opts.temperature ?? 0.3,
      ...(opts.schema ? { responseMimeType: 'application/json', responseSchema: opts.schema } : {}),
    },
  });
  const models = opts.models ?? GRADER();
  let lastError = 'no model available';
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body,
      });
      if (res.ok) {
        const data = await res.json();
        const text: string = (data.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('');
        if (text) return text;
        lastError = `${model} returned no text (${data.candidates?.[0]?.finishReason ?? 'unknown reason'})`;
        break;
      }
      lastError = `Gemini ${model} ${res.status}: ${(await res.text()).slice(0, 200)}`;
      if (res.status === 404 || res.status === 503) break; // retired or overloaded → next model
      if (res.status === 429 || res.status >= 500) { await sleep(1500 * (attempt + 1)); continue; }
      throw new Error(lastError); // bad key / bad request: no point trying other models
    }
  }
  throw new Error(lastError);
}

/** Extract plain text from a PDF CV (Gemini reads PDFs natively). */
export async function extractPdfText(base64: string): Promise<string> {
  return generate([
    { inline_data: { mime_type: 'application/pdf', data: base64 } },
    { text: 'Transcribe this CV to plain text. Keep every section, date, job title, skill and language. Output only the text.' },
  ], { temperature: 0, models: WRITER() });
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
    models: WRITER(),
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
