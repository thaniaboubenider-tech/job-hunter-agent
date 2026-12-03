export const gmailConfigured = () =>
  !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GMAIL_REFRESH_TOKEN);

async function accessToken(): Promise<string> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: process.env.GOOGLE_CLIENT_ID ?? '',
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? '',
      refresh_token: process.env.GMAIL_REFRESH_TOKEN ?? '',
    }),
  });
  if (!res.ok) throw new Error(`Google OAuth ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return (await res.json()).access_token;
}

const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();
const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64');
const wrap = (s: string) => s.replace(/.{1,76}/g, '$&\r\n');
const encodeHeader = (s: string) => `=?UTF-8?B?${b64(oneLine(s))}?=`;

export const EMAIL_RE = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[^\s@<>()",;]+$/;

export async function sendEmail(opts: {
  to: string; subject: string; text: string; fromName?: string;
  attachment?: { filename: string; mimeType: string; base64: string };
}): Promise<string> {
  const to = oneLine(opts.to);
  if (!EMAIL_RE.test(to)) throw new Error(`Invalid recipient address: ${to}`);
  const boundary = `jh_${Math.random().toString(36).slice(2)}`;
  const from = process.env.GMAIL_FROM;
  const headers = [
    from && `From: ${opts.fromName ? `${encodeHeader(opts.fromName)} ` : ''}<${oneLine(from)}>`,
    `To: ${to}`,
    `Subject: ${encodeHeader(opts.subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
  ].filter(Boolean).join('\r\n');
  const parts = [
    `--${boundary}\r\nContent-Type: text/plain; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(b64(opts.text))}`,
  ];
  if (opts.attachment) {
    const name = oneLine(opts.attachment.filename).replace(/"/g, '');
    parts.push(
      `--${boundary}\r\nContent-Type: ${opts.attachment.mimeType}; name="${name}"\r\n` +
      `Content-Disposition: attachment; filename="${name}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(opts.attachment.base64)}`,
    );
  }
  const mime = `${headers}\r\n\r\n${parts.join('\r\n')}\r\n--${boundary}--`;
  const raw = Buffer.from(mime).toString('base64url');
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json' },
    body: JSON.stringify({ raw }),
  });
  if (!res.ok) throw new Error(`Gmail ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()).id;
}
