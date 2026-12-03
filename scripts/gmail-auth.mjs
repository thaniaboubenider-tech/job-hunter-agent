// One-time helper: obtains a Gmail refresh token (scope: gmail.send only).
// Usage: GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... npm run gmail:auth
// The OAuth client must be of type "Desktop app" in Google Cloud Console.
import http from 'node:http';
import fs from 'node:fs';

// Reads GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET from the environment or .env.local.
const fromFile = (k) => { try { return (fs.readFileSync('.env.local', 'utf8').match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1]?.trim(); } catch { return undefined; } };
const id = process.env.GOOGLE_CLIENT_ID || fromFile('GOOGLE_CLIENT_ID');
const secret = process.env.GOOGLE_CLIENT_SECRET || fromFile('GOOGLE_CLIENT_SECRET');
if (!id || !secret) { console.error('Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET first.'); process.exit(1); }
const PORT = 53682;
const redirect = `http://127.0.0.1:${PORT}/callback`;
const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
auth.search = new URLSearchParams({
  client_id: id, redirect_uri: redirect, response_type: 'code', access_type: 'offline', prompt: 'consent',
  scope: 'https://www.googleapis.com/auth/gmail.send',
}).toString();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, redirect);
  if (url.pathname !== '/callback') return res.end();
  const code = url.searchParams.get('code');
  if (!code) { res.end('No code received.'); return; }
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: id, client_secret: secret, redirect_uri: redirect, grant_type: 'authorization_code' }),
  });
  const data = await r.json();
  res.end(data.refresh_token ? 'Done — return to your terminal.' : 'Failed — see terminal.');
  if (data.refresh_token) {
    // Write the token into .env.local instead of printing it.
    const f = '.env.local';
    const lines = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n') : [];
    const i = lines.findIndex((l) => l.startsWith('GMAIL_REFRESH_TOKEN='));
    if (i >= 0) lines[i] = `GMAIL_REFRESH_TOKEN=${data.refresh_token}`; else lines.push(`GMAIL_REFRESH_TOKEN=${data.refresh_token}`);
    fs.writeFileSync(f, lines.join('\n'));
    console.log('\nGMAIL_REFRESH_TOKEN saved to .env.local (not shown). Add it to Vercel too.');
  } else console.error('Token exchange failed:', data.error, data.error_description ?? '');
  server.close();
});
server.listen(PORT, '127.0.0.1', () => console.log(`Open this URL in your browser and approve:\n\n${auth}\n`));
