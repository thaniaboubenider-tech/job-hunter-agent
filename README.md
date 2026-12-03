# Job Hunter Agent — for Thania Boubenider

Twice-daily job search across **Welcome to the Jungle, Indeed, HelloWork, FashionJobs, Meteojob and France Travail** (francetravail.fr), collected by a Chrome extension running in your own signed-in browser. The official France Travail *Offres d'emploi* API is supported too, but optional: it's no longer in francetravail.io's self-service catalogue. Every listing is graded **1–10 against your CV with Gemini**. For any job you pick, Gemini drafts a **tailored cover letter + CV suggestions**; nothing is emailed until you press **Approve & send via Gmail** and confirm.

```
 Chrome extension (your session) ──► /api/ingest ─┐
   08:00 & 18:00, background tabs                 │      ┌─ Gemini: grade 1–10
                                                  ├─► Redis ─┤
 Vercel Cron 06:00 & 16:00 UTC ──► /api/cron ─────┘      └─ Dashboard ─► draft ─► you approve ─► Gmail
   France Travail API (OAuth2 client credentials)
```

## 1. Get the keys

| What | Where | Env vars |
|---|---|---|
| Gemini | <https://aistudio.google.com/apikey> | `GEMINI_API_KEY`; optional `GEMINI_MODEL` / `GEMINI_WRITER_MODEL` (comma-separated fallbacks) |
| France Travail API (optional) | Only if France Travail grants your francetravail.io application access to *Offres d'emploi*. Otherwise the extension collects francetravail.fr listings. | `FT_CLIENT_ID`, `FT_CLIENT_SECRET` |
| Gmail | Google Cloud Console → enable **Gmail API** → OAuth client of type **Desktop app**; add yourself as a test user on the consent screen. Then run `GOOGLE_CLIENT_ID=… GOOGLE_CLIENT_SECRET=… npm run gmail:auth` and approve — it prints the refresh token. Scope is **gmail.send only** (cannot read your mail). | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, `GMAIL_FROM` |
| Database | Vercel → Storage → **Upstash for Redis** (free tier) — it injects the env vars for you | `UPSTASH_REDIS_REST_URL`/`_TOKEN` (or `KV_REST_API_URL`/`_TOKEN`) |
| Secrets you invent | `openssl rand -hex 24` for each | `DASHBOARD_PASSWORD`, `SESSION_SECRET`, `INGEST_TOKEN`, `CRON_SECRET` |

> Keep the Google OAuth app in *Testing* mode only if you re-run `gmail:auth` weekly — test-mode refresh tokens expire after 7 days. Publishing the app (no verification needed for personal use with your own account) avoids that.

## 2. Run locally

```bash
npm install
cp .env.example .env.local   # fill in what you have
npm run dev                  # http://localhost:3000
```
Without Redis, local dev stores data in `.data/db.json`. Without `DASHBOARD_PASSWORD`, local dev skips the login.

## 3. Deploy (GitHub + Vercel)

```bash
git remote add origin git@github.com:<you>/job-hunter-agent.git   # create a PRIVATE repo first
git push -u origin main
```
Then on vercel.com → **Add New Project** → import the repo → add the env vars above → add Upstash Redis under *Storage* → **Deploy**.
`vercel.json` registers two cron jobs (06:00 and 16:00 UTC ≈ 07:00/17:00 Paris in winter, 08:00/18:00 in summer). Vercel sends `CRON_SECRET` automatically. Two daily crons fit the Hobby plan.

## 4. Install the Chrome extension

1. `chrome://extensions` → enable **Developer mode** → **Load unpacked** → select the `extension/` folder.
   (It's a standard Manifest V3 extension; it works in Chrome and Chromium browsers alongside the Antigravity browser extension.)
2. Click the extension icon → enter your dashboard URL and `INGEST_TOKEN` → **Save** (approve the permission prompt for custom domains).
3. Sign in to the job sites in that Chrome profile as you normally would.
4. Click **Run all now** once to test. After that it runs at the two times you set, whenever Chrome is open (a missed run fires when the computer wakes).

**How it collects:** it opens each site's search page for your keywords in a background tab, waits like a person would, scrolls, reads the listing cards that are rendered for you, closes the tab, and posts them to your dashboard. It waits 6–14 s between pages and caps at 3 keywords × 5 sites per run.
**What it won't do:** it doesn't solve CAPTCHAs or bypass bot checks. If a site shows a verification page, that site is skipped and the popup tells you; complete the check yourself, then use **Capture this page** on any results page to grab its listings manually.
Personal, low-volume use from your own account is the intent; automated collection may still be against a site's terms, so keep the volume modest.

France Travail's site filters by département: locations like `Paris`, `75` or `92` narrow its results; other city names search all of France (Gemini still weighs location when grading).

If a site changes its URLs or markup, edit the search templates and link patterns in [`extension/sites.js`](extension/sites.js).

## 5. Daily use

- Upload your CV (PDF or .docx) and set keywords/locations in the left panel. The extension and cron both read these.
- Cards are sorted by fit; click one for Gemini's reasoning, strengths and gaps.
- **Generate cover letter & CV tips** → edit freely → enter the recruiter's email (pre-filled when France Travail provides one) → **Approve & send via Gmail** → confirm. Most WTTJ/Indeed listings use the site's own apply form: use **Copy letter** there instead.
- After replacing your CV, use **Re-grade all**.

Note: browser-collected listings only include the card text, so Gemini grades them on title + snippet; France Travail listings include the full description.

## Privacy

Your CV text, listings and drafts are stored in your own Upstash Redis database; the CV and listings are sent to Google's Gemini API for grading. The dashboard is password-protected; the extension and cron endpoints require their own tokens. Keep the GitHub repo private.
