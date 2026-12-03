// One-time helper: obtains a Gmail refresh token (scope: gmail.send only).
// Usage: GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... npm run gmail:auth
// The OAuth client must be of type "Desktop app" in Google Cloud Console.
import http from 'node:http';

const { GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: secret } = process.env;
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
  if (data.refresh_token) console.log(`\nGMAIL_REFRESH_TOKEN=${data.refresh_token}\n\nAdd it to .env.local and to Vercel → Settings → Environment Variables.`);
  else console.error(data);
  server.close();
});
server.listen(PORT, '127.0.0.1', () => console.log(`Open this URL in your browser and approve:\n\n${auth}\n`));
