'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SOURCES, SOURCE_LABELS, type Job, type JobStatus, type Source } from '@/lib/types';
import { api, scoreClass, SOURCE_COLORS, timeAgo, type DashboardData } from './api';
import JobModal from './JobModal';

type Sort = 'score' | 'recent';
type StatusFilter = 'active' | JobStatus | 'all';

export default function Dashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; error?: boolean } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const [sources, setSources] = useState<Set<Source>>(new Set());
  const [minScore, setMinScore] = useState(0);
  const [status, setStatus] = useState<StatusFilter>('active');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('score');

  const notify = useCallback((msg: string, error = false) => {
    setToast({ msg, error });
    setTimeout(() => setToast(null), error ? 7000 : 4000);
  }, []);

  const load = useCallback(async () => {
    try { setData(await api<DashboardData>('/api/jobs')); setLoadError(''); }
    catch (e) { setLoadError((e as Error).message); }
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 60_000); return () => clearInterval(t); }, [load]);

  const run = async (key: string, fn: () => Promise<string | void>) => {
    setBusy(key);
    try { const m = await fn(); if (m) notify(m); await load(); }
    catch (e) { notify((e as Error).message, true); }
    finally { setBusy(null); }
  };

  const updateJob = (job: Job) => setData((d) => d && { ...d, jobs: d.jobs.map((j) => (j.id === job.id ? job : j)) });

  const jobs = data?.jobs ?? [];
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return jobs
      .filter((j) => !sources.size || sources.has(j.source))
      .filter((j) => (minScore ? (j.score ?? 0) >= minScore : true))
      .filter((j) => status === 'all' ? true : status === 'active' ? !['rejected', 'archived'].includes(j.status) : j.status === status)
      .filter((j) => !needle || `${j.title} ${j.company ?? ''} ${j.location ?? ''}`.toLowerCase().includes(needle))
      .sort((a, b) => sort === 'score'
        ? (b.score ?? -1) - (a.score ?? -1) || b.collectedAt.localeCompare(a.collectedAt)
        : b.collectedAt.localeCompare(a.collectedAt));
  }, [jobs, sources, minScore, status, q, sort]);

  const stats = useMemo(() => {
    const scored = jobs.filter((j) => j.score != null);
    const dayAgo = Date.now() - 86400_000;
    return {
      total: jobs.length,
      today: jobs.filter((j) => Date.parse(j.collectedAt) > dayAgo).length,
      avg: scored.length ? (scored.reduce((s, j) => s + (j.score ?? 0), 0) / scored.length).toFixed(1) : '—',
      top: scored.filter((j) => (j.score ?? 0) >= 8).length,
      applied: jobs.filter((j) => j.status === 'applied').length,
      pending: jobs.filter((j) => j.score == null && !j.scoreError && j.status !== 'archived').length,
    };
  }, [jobs]);

  const selectedJob = jobs.find((j) => j.id === selected) ?? null;

  if (!data) {
    return (
      <main className="shell">
        <div className="glass empty">{loadError ? <span className="bad-t">{loadError}</span> : <span className="spin" style={{ display: 'inline-block' }} />}</div>
      </main>
    );
  }

  const { config, cv, settings } = data;
  const needsSetup = !cv || !settings.keywords.length;

  return (
    <main className="shell">
      <header className="glass topbar">
        <div className="brand">
          <img src="/icon.svg" alt="" />
          <div>
            <h1>Job Hunter Agent</h1>
            <p>for <b>Thania Boubenider</b> · searches twice a day</p>
          </div>
        </div>
        <div className="top-actions">
          <div className="pills">
            <Pill on={config.gemini} label="Gemini" />
            <Pill on={config.francetravail} label="France Travail" />
            <Pill on={config.gmail} label="Gmail" />
            <Pill on={config.extension} label="Extension" />
            <Pill on={config.store === 'redis'} label={config.store === 'redis' ? 'Redis' : 'Local file'} />
          </div>
          <button className="btn" disabled={!!busy} onClick={() => run('ft', async () => {
            const r = await api('/api/run', { method: 'POST' });
            return `France Travail: ${r.francetravail.added} new of ${r.francetravail.found} · graded ${r.scoring.scored}`;
          })}>{busy === 'ft' ? <span className="spin" /> : '⟳'} Run France Travail</button>
          <button className="btn" disabled={!!busy || !stats.pending} onClick={() => run('score', async () => {
            const r = await api('/api/score', { method: 'POST' });
            return r.note ?? `Graded ${r.scored} · ${r.remaining} left`;
          })}>{busy === 'score' ? <span className="spin" /> : '✦'} Grade pending ({stats.pending})</button>
          <button className="btn ghost small" onClick={async () => { await fetch('/api/logout', { method: 'POST' }); location.href = '/login'; }}>Sign out</button>
        </div>
      </header>

      {needsSetup && (
        <div className="glass banner">
          <b>Finish setup:</b>
          <span className="muted">{!cv && 'upload your CV'}{!cv && !settings.keywords.length && ' and '}{!settings.keywords.length && 'add search keywords'} in the left panel, so jobs can be collected and graded.</span>
        </div>
      )}

      <section className="stats">
        <Stat label="Listings" value={stats.total} />
        <Stat label="New · 24 h" value={stats.today} />
        <Stat label="Avg fit" value={stats.avg} />
        <Stat label="Strong fit 8+" value={stats.top} />
        <Stat label="Applied" value={stats.applied} />
      </section>

      <div className="layout">
        <aside className="side">
          <CvCard cv={cv} busy={busy} onUpload={(file) => run('cv', async () => {
            const fd = new FormData(); fd.append('file', file);
            const r = await api('/api/cv', { method: 'POST', body: fd });
            return `CV loaded (${r.chars.toLocaleString()} characters)${r.attachable ? '' : ' — too large to attach to emails'}`;
          })} onRescore={() => run('rescore', async () => {
            if (!confirm('Re-grade every listing against your current CV? This uses Gemini quota.')) return;
            const r = await api('/api/score', { method: 'POST', json: { reset: true } });
            return `Re-graded ${r.scored} · ${r.remaining} left (use “Grade pending” to continue)`;
          })} />
          <SearchCard settings={settings} busy={busy} onSave={(s) => run('settings', async () => {
            await api('/api/settings', { method: 'PUT', json: s });
            return 'Search settings saved';
          })} />
          <RunsCard runs={data.runs} />
        </aside>

        <section>
          <div className="glass filters">
            <div className="chips">
              {SOURCES.map((s) => (
                <button key={s} className={`chip ${sources.has(s) ? 'active' : ''}`} onClick={() => setSources((prev) => {
                  const n = new Set(prev); n.has(s) ? n.delete(s) : n.add(s); return n;
                })}>
                  <i className="dot" style={{ background: SOURCE_COLORS[s] }} />{SOURCE_LABELS[s]}
                  <span className="faint">{jobs.filter((j) => j.source === s).length}</span>
                </button>
              ))}
            </div>
            <input className="input" placeholder="Search title, company, city…" value={q} onChange={(e) => setQ(e.target.value)} />
            <label className="range">Min fit <input type="range" min={0} max={10} value={minScore} onChange={(e) => setMinScore(+e.target.value)} /><b>{minScore || 'any'}</b></label>
            <select className="input" style={{ flex: '0 0 auto' }} value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)}>
              <option value="active">Active</option><option value="new">New</option><option value="shortlisted">Shortlisted</option>
              <option value="applied">Applied</option><option value="rejected">Rejected</option><option value="archived">Archived</option><option value="all">All</option>
            </select>
            <select className="input" style={{ flex: '0 0 auto' }} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="score">Best fit</option><option value="recent">Most recent</option>
            </select>
          </div>

          {filtered.length ? (
            <div className="grid">
              {filtered.map((j) => <JobCard key={j.id} job={j} onOpen={() => setSelected(j.id)} />)}
            </div>
          ) : (
            <div className="glass empty" style={{ marginTop: 12 }}>
              {jobs.length ? 'No listings match these filters.' : 'No listings yet. Run France Travail now, or let the Chrome extension collect from the other sites.'}
            </div>
          )}
        </section>
      </div>

      {selectedJob && (
        <JobModal job={selectedJob} cv={cv} gmail={config.gmail} onClose={() => setSelected(null)} onChange={updateJob} notify={notify} />
      )}
      {toast && <div className={`glass toast ${toast.error ? 'error' : ''}`} role="status">{toast.msg}</div>}
    </main>
  );
}

function Pill({ on, label }: { on: boolean; label: string }) {
  return <span className={`pill ${on ? 'on' : ''}`} title={on ? 'Configured' : 'Not configured'}><i />{label}</span>;
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return <div className="glass stat"><span>{label}</span><b>{value}</b></div>;
}

function JobCard({ job, onOpen }: { job: Job; onOpen: () => void }) {
  return (
    <button className="glass job" onClick={onOpen}>
      <div>
        <h3>{job.title}</h3>
        <div className="meta">{[job.company, job.location].filter(Boolean).join(' · ') || '—'}</div>
      </div>
      <ScoreRing score={job.score} />
      {(job.scoreReason || job.scoreError) && <div className="reason">{job.scoreReason ?? <span className="bad-t">Grading failed: {job.scoreError}</span>}</div>}
      <div className="foot">
        <div className="tags">
          <span className="tag"><i className="dot" style={{ background: SOURCE_COLORS[job.source] }} />{SOURCE_LABELS[job.source]}</span>
          {job.contract && <span className="tag">{job.contract}</span>}
          {job.status !== 'new' && <span className={`tag status-${job.status}`}>{job.status}</span>}
          {job.application && !job.application.sentAt && <span className="tag">✎ draft</span>}
        </div>
        <span className="faint">{timeAgo(job.collectedAt)}</span>
      </div>
    </button>
  );
}

export function ScoreRing({ score, big }: { score?: number; big?: boolean }) {
  return (
    <div className={`score ${scoreClass(score)} ${big ? 'big' : ''}`} style={{ ['--p' as string]: (score ?? 0) * 10 }}
      title={score == null ? 'Not graded yet' : `Fit ${score}/10`}>
      <b>{score ?? '·'}</b>
    </div>
  );
}

function CvCard({ cv, busy, onUpload, onRescore }: {
  cv: DashboardData['cv']; busy: string | null; onUpload: (f: File) => void; onRescore: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div className="glass card">
      <h2>Your CV {cv && <button className="btn small ghost" disabled={!!busy} onClick={onRescore}>Re-grade all</button>}</h2>
      <div className={`drop ${over ? 'over' : ''}`} onClick={() => ref.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onUpload(f); }}>
        <input ref={ref} type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) onUpload(f); e.target.value = ''; }} />
        {busy === 'cv' ? <span className="spin" style={{ display: 'inline-block' }} /> : cv ? (
          <><b>{cv.fileName}</b><div className="faint">Uploaded {timeAgo(cv.uploadedAt)} · click or drop to replace</div></>
        ) : (
          <><b>Drop your CV here</b><div className="faint">PDF or Word (.docx)</div></>
        )}
      </div>
    </div>
  );
}

function SearchCard({ settings, busy, onSave }: {
  settings: DashboardData['settings']; busy: string | null;
  onSave: (s: { candidateName: string; keywords: string[]; locations: string[] }) => void;
}) {
  const [keywords, setKeywords] = useState(settings.keywords.join('\n'));
  const [locations, setLocations] = useState(settings.locations.join(', '));
  const [name, setName] = useState(settings.candidateName);
  return (
    <div className="glass card">
      <h2>Search</h2>
      <div className="stack">
        <label className="field">Keywords · one per line
          <textarea className="textarea" rows={4} value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder={'chargée de communication\nchef de projet marketing'} />
        </label>
        <label className="field">Locations · comma-separated (city or département code)
          <input className="input" value={locations} onChange={(e) => setLocations(e.target.value)} placeholder="Paris, 92" />
        </label>
        <label className="field">Signature name
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <button className="btn primary" disabled={!!busy} onClick={() => onSave({
          candidateName: name,
          keywords: keywords.split('\n').map((s) => s.trim()).filter(Boolean),
          locations: locations.split(',').map((s) => s.trim()).filter(Boolean),
        })}>{busy === 'settings' ? <span className="spin" /> : 'Save search'}</button>
        <p className="faint" style={{ margin: 0 }}>The Chrome extension and the France Travail cron both read these settings.</p>
      </div>
    </div>
  );
}

function RunsCard({ runs }: { runs: DashboardData['runs'] }) {
  return (
    <div className="glass card">
      <h2>Recent runs</h2>
      {runs.length ? (
        <div className="runs">
          {runs.map((r, i) => (
            <div className="run" key={i}>
              <i className="dot" style={{ background: r.error ? 'var(--bad)' : SOURCE_COLORS[r.source] ?? '#888' }} />
              <span>{SOURCE_LABELS[r.source as Source] ?? r.source} <span className="faint">· {r.trigger}</span></span>
              <span className="faint">{r.error ? 'failed' : `+${r.added}/${r.found}`} · {timeAgo(r.at)}</span>
              {r.error && <span className="err">{r.error}</span>}
            </div>
          ))}
        </div>
      ) : <p className="faint" style={{ margin: 0 }}>No runs yet.</p>}
    </div>
  );
}
