'use client';
import { useEffect, useState } from 'react';
import { SOURCE_LABELS, type Job, type JobStatus } from '@/lib/types';
import { api, SOURCE_COLORS, timeAgo, type DashboardData } from './api';
import { ScoreRing } from './Dashboard';

export default function JobModal({ job, cv, gmail, onClose, onChange, notify }: {
  job: Job; cv: DashboardData['cv']; gmail: boolean;
  onClose: () => void; onChange: (j: Job) => void; notify: (m: string, err?: boolean) => void;
}) {
  const app = job.application;
  const [busy, setBusy] = useState<string | null>(null);
  const [to, setTo] = useState(app?.to ?? job.contactEmail ?? '');
  const [subject, setSubject] = useState(app?.subject ?? '');
  const [letter, setLetter] = useState(app?.coverLetter ?? '');
  const [attachCv, setAttachCv] = useState(!!cv?.attachable);

  useEffect(() => {
    setTo(job.application?.to ?? job.contactEmail ?? '');
    setSubject(job.application?.subject ?? '');
    setLetter(job.application?.coverLetter ?? '');
  }, [job.id, job.application?.generatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const act = async (key: string, fn: () => Promise<{ job: Job }>, ok?: string) => {
    setBusy(key);
    try { const r = await fn(); onChange(r.job); if (ok) notify(ok); }
    catch (e) { notify((e as Error).message, true); }
    finally { setBusy(null); }
  };

  const setStatus = (status: JobStatus) =>
    act(status, () => api(`/api/jobs/${job.id}`, { method: 'PATCH', json: { status } }), `Marked ${status}`);

  const generate = () => {
    if (app && !confirm('Replace the current draft with a new one?')) return;
    act('gen', () => api(`/api/jobs/${job.id}/apply`, { method: 'POST' }), 'Draft ready — review it before sending');
  };

  const save = () => act('save', () => api(`/api/jobs/${job.id}/apply`, { method: 'PUT', json: { to, subject, coverLetter: letter } }), 'Draft saved');

  const send = () => {
    const ok = confirm(
      `Send this application from your Gmail?\n\nTo: ${to}\nSubject: ${subject}\nCV attached: ${attachCv && cv?.attachable ? 'yes' : 'no'}\n\nThis cannot be undone.`,
    );
    if (!ok) return;
    act('send', () => api(`/api/jobs/${job.id}/send`, { method: 'POST', json: { to, subject, coverLetter: letter, attachCv, approved: true } }), `Sent to ${to}`);
  };

  const sent = !!app?.sentAt;
  const dirty = !!app && (to !== (app.to ?? '') || subject !== app.subject || letter !== app.coverLetter);

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="glass modal" role="dialog" aria-modal="true" aria-label={job.title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <ScoreRing score={job.score} big />
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2>{job.title}</h2>
            <div className="muted">{[job.company, job.location, job.contract, job.salary].filter(Boolean).join(' · ')}</div>
            <div className="row" style={{ marginTop: 8 }}>
              <span className="tag"><i className="dot" style={{ background: SOURCE_COLORS[job.source] }} />{SOURCE_LABELS[job.source]}</span>
              <span className="faint">collected {timeAgo(job.collectedAt)}</span>
              <a href={job.url} target="_blank" rel="noopener noreferrer">Open listing ↗</a>
            </div>
          </div>
          <button className="btn ghost small" onClick={onClose} aria-label="Close">✕</button>
        </div>

        <div className="row" style={{ marginTop: 14 }}>
          {(['shortlisted', 'applied', 'rejected', 'archived'] as JobStatus[]).map((s) => (
            <button key={s} className={`btn small ${job.status === s ? 'primary' : ''}`} disabled={!!busy || job.status === s} onClick={() => setStatus(s)}>
              {busy === s ? <span className="spin" /> : s[0].toUpperCase() + s.slice(1)}
            </button>
          ))}
          {job.status !== 'new' && <button className="btn small ghost" disabled={!!busy} onClick={() => setStatus('new')}>Reset</button>}
        </div>

        {(job.scoreReason || job.strengths?.length || job.gaps?.length) && (
          <div className="section">
            <h3>Gemini fit assessment</h3>
            {job.scoreReason && <p style={{ marginTop: 0 }}>{job.scoreReason}</p>}
            <div className="two">
              <div><b className="good-t">Strengths</b><ul className="clean">{job.strengths?.map((s, i) => <li key={i}>{s}</li>)}</ul></div>
              <div><b className="bad-t">Gaps</b><ul className="clean">{job.gaps?.map((s, i) => <li key={i}>{s}</li>)}</ul></div>
            </div>
          </div>
        )}

        {job.description && (
          <div className="section">
            <h3>Listing</h3>
            <div className="desc">{job.description}</div>
          </div>
        )}

        <div className="section">
          <h3>Application</h3>
          {!cv ? <p className="muted">Upload your CV to generate a tailored application.</p> : !app ? (
            <button className="btn primary" disabled={!!busy} onClick={generate}>
              {busy === 'gen' ? <><span className="spin" /> Writing with Gemini — up to a minute…</> : '✦ Generate cover letter & CV tips'}
            </button>
          ) : (
            <div className="stack" style={{ display: 'grid', gap: 12 }}>
              {sent && <div className="sent">✓ Sent to {app.to} {timeAgo(app.sentAt)} via Gmail</div>}

              <div>
                <b>Suggested CV updates for this role</b>
                <ul className="clean" style={{ marginTop: 6 }}>{app.cvSuggestions.map((s, i) => <li key={i}>{s}</li>)}</ul>
              </div>

              <label className="field">Subject
                <input className="input" value={subject} disabled={sent} onChange={(e) => setSubject(e.target.value)} />
              </label>
              <label className="field">Cover letter
                <textarea className="textarea" rows={14} value={letter} disabled={sent} onChange={(e) => setLetter(e.target.value)} />
              </label>

              {!sent && (
                <>
                  <label className="field">Recipient email {job.contactEmail ? '(from the listing)' : '— most job sites apply through their own form: copy the letter there, or find the recruiter’s address'}
                    <input className="input" type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="recruteur@entreprise.fr" />
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={attachCv} disabled={!cv.attachable} onChange={(e) => setAttachCv(e.target.checked)} />
                    Attach my CV ({cv.fileName}){!cv.attachable && ' — too large to attach'}
                  </label>
                  <div className="row">
                    <button className="btn" disabled={!!busy} onClick={() => { navigator.clipboard.writeText(letter); notify('Letter copied'); }}>Copy letter</button>
                    <button className="btn" disabled={!!busy || !dirty} onClick={save}>{busy === 'save' ? <span className="spin" /> : 'Save draft'}</button>
                    <button className="btn ghost" disabled={!!busy} onClick={generate}>{busy === 'gen' ? <span className="spin" /> : 'Regenerate'}</button>
                    <span style={{ flex: 1 }} />
                    <button className="btn success" disabled={!!busy || !gmail || !to.trim() || letter.trim().length < 50} onClick={send}
                      title={gmail ? '' : 'Configure Gmail in your environment variables first'}>
                      {busy === 'send' ? <span className="spin" /> : '✓ Approve & send via Gmail'}
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
