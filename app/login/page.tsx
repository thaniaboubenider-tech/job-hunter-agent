'use client';
import { useState } from 'react';

export default function Login() {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    const r = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password }) });
    if (r.ok) window.location.href = '/';
    else { setError((await r.json().catch(() => ({}))).error || 'Sign-in failed'); setBusy(false); }
  }

  return (
    <main className="login-wrap">
      <form className="glass login" onSubmit={submit}>
        <img src="/icon.svg" alt="" />
        <div>
          <h1 style={{ fontSize: 22 }}>Job Hunter Agent</h1>
          <p className="muted" style={{ margin: '4px 0 0' }}>for Thania Boubenider</p>
        </div>
        <input className="input" type="password" placeholder="Dashboard password" value={password}
          onChange={(e) => setPassword(e.target.value)} autoFocus autoComplete="current-password" />
        {error && <p className="bad-t" style={{ margin: 0 }}>{error}</p>}
        <button className="btn primary" style={{ justifyContent: 'center' }} disabled={busy || !password}>
          {busy ? <span className="spin" /> : 'Sign in'}
        </button>
      </form>
    </main>
  );
}
