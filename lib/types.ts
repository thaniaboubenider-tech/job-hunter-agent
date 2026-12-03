export const SOURCES = ['wttj', 'indeed', 'hellowork', 'fashionjobs', 'meteojob', 'francetravail'] as const;
export type Source = (typeof SOURCES)[number];

export const SOURCE_LABELS: Record<Source, string> = {
  wttj: 'Welcome to the Jungle',
  indeed: 'Indeed',
  hellowork: 'HelloWork',
  fashionjobs: 'FashionJobs',
  meteojob: 'Meteojob',
  francetravail: 'France Travail',
};

export type JobStatus = 'new' | 'shortlisted' | 'applied' | 'rejected' | 'archived';

export interface RawJob {
  title: string;
  url: string;
  company?: string;
  location?: string;
  contract?: string;
  salary?: string;
  description?: string;
  postedAt?: string;
  externalId?: string;
  contactEmail?: string;
}

export interface Application {
  subject: string;
  coverLetter: string;
  cvSuggestions: string[];
  to?: string;
  generatedAt: string;
  sentAt?: string;
  gmailMessageId?: string;
}

export interface Job extends RawJob {
  id: string;
  source: Source;
  collectedAt: string;
  status: JobStatus;
  score?: number;
  scoreReason?: string;
  strengths?: string[];
  gaps?: string[];
  scoredAt?: string;
  scoreError?: string;
  application?: Application;
}

export interface CvRecord {
  fileName: string;
  mimeType: string;
  text: string;
  base64?: string; // kept (when small enough) so it can be attached to emails
  uploadedAt: string;
}

export interface Settings {
  candidateName: string;
  keywords: string[];
  locations: string[];
}

export interface RunLog {
  at: string;
  source: Source | 'scoring';
  trigger: 'cron' | 'extension' | 'manual' | 'capture';
  found: number;
  added: number;
  error?: string;
}
