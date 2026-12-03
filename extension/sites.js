// Search URL templates. {q} = keyword, {l} = location. If a site changes its URLs, edit them here.
export const SITES = {
  wttj:        { label: 'Welcome to the Jungle', search: 'https://www.welcometothejungle.com/fr/jobs?query={q}&refinementList%5Boffices.country_code%5D%5B%5D=FR&sortBy=mostRecent' },
  indeed:      { label: 'Indeed',      search: 'https://fr.indeed.com/jobs?q={q}&l={l}&fromage=3&sort=date' },
  hellowork:   { label: 'HelloWork',   search: 'https://www.hellowork.com/fr-fr/emploi/recherche.html?k={q}&l={l}&st=date' },
  meteojob:    { label: 'Meteojob',    search: 'https://www.meteojob.com/jobsearch/offers?what={q}&where={l}&sorting=DATE' },
  fashionjobs: { label: 'FashionJobs', search: 'https://fr.fashionjobs.com/emploi/?q={q}' },
  // {ft} = France Travail location filter (département code, e.g. 75D), empty when unknown.
  francetravail: { label: 'France Travail', search: 'https://candidat.francetravail.fr/offres/recherche?motsCles={q}{ft}&offresPartenaires=true&tri=1' },
};

/** France Travail's search filters by département; map common inputs to its "lieux" code. */
export function ftLocation(loc) {
  const l = (loc || '').trim();
  const dep = /^(\d{2}|2[AB]|97\d)$/i.test(l) ? l.toUpperCase() : /^paris$/i.test(l) ? '75' : null;
  return dep ? `&lieux=${dep}D` : '';
}

export function siteFromHost(host) {
  if (host.includes('welcometothejungle')) return 'wttj';
  if (host.includes('indeed.')) return 'indeed';
  if (host.includes('hellowork')) return 'hellowork';
  if (host.includes('meteojob')) return 'meteojob';
  if (host.includes('fashionjobs')) return 'fashionjobs';
  if (host.includes('francetravail.fr')) return 'francetravail';
  return null;
}

/**
 * Runs INSIDE the job-site page (injected with chrome.scripting.executeScript),
 * so it must be fully self-contained. Reads only what is rendered for you.
 */
export async function extractJobs(site) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const blocked = /just a moment|attention required|captcha|access denied|vérification|security check|are you a robot/i;
  if (blocked.test(document.title) || document.querySelector('iframe[src*="captcha"], #challenge-form, .cf-challenge')) {
    return { blocked: true, jobs: [] };
  }
  // Gentle scroll so lazy lists render, like a person skimming the page.
  for (let i = 0; i < 4; i++) { window.scrollBy(0, window.innerHeight * 0.9); await wait(700 + Math.random() * 600); }
  window.scrollTo(0, 0);

  const LINK = {
    wttj: /\/companies\/[^/]+\/jobs\/[^/?#]+/,
    indeed: /[?&]jk=|\/viewjob/,
    hellowork: /\/emplois\/\d+\.html/,
    meteojob: /offre-d-emploi|\/offres?\/\d+/i,
    fashionjobs: /\/emploi\/[^/?#]+,\d+\.html/i,
    francetravail: /\/offres\/recherche\/detail\/[A-Z0-9]+/i,
  }[site];
  if (!LINK) return { blocked: false, jobs: [] };

  const txt = (el) => (el?.innerText || el?.textContent || '').replace(/\s+/g, ' ').trim();
  const CONTRACT = /\b(CDI|CDD|Stage|Alternance|Apprentissage|Intérim|Interim|Freelance|Indépendant|VIE|Temps partiel|Temps plein)\b/i;
  const PLACE = /\b(\d{5}|\(\d{2,3}\)|Paris|Lyon|Marseille|Lille|Bordeaux|Toulouse|Nantes|Nice|Strasbourg|Rennes|Montpellier|France|Île-de-France|Ile-de-France|Télétravail|Remote)\b/i;

  const seen = new Set();
  const jobs = [];
  for (const a of document.querySelectorAll('a[href]')) {
    const href = a.href;
    if (!LINK.test(href)) continue;
    let url = href;
    try {
      const u = new URL(href);
      const jk = u.searchParams.get('jk');
      url = jk ? `${u.origin}/viewjob?jk=${jk}` : `${u.origin}${u.pathname}`;
    } catch { /* keep */ }
    if (seen.has(url)) continue;

    const card = a.closest('li, article, [data-testid*="job" i], [data-testid*="search-results-list-item"], [class*="card" i], [class*="offer" i]') || a.parentElement?.parentElement || a;
    let title = txt(card.querySelector('h2, h3, h4, [data-testid*="title" i], .jobTitle')) || txt(a) || a.getAttribute('aria-label') || a.title;
    if (!title || title.length < 3 || title.length > 180) continue;

    const lines = (card.innerText || '').split('\n').map((s) => s.trim()).filter((s) => s && s !== title && s.length < 140);
    let company, location;
    if (site === 'indeed') {
      company = txt(card.querySelector('[data-testid="company-name"]')) || undefined;
      location = txt(card.querySelector('[data-testid="text-location"]')) || undefined;
    }
    if (site === 'francetravail') {
      // Card text: "Title / COMPANY - 75 - PARIS / snippet / CDI - Temps plein / Publié …"
      const raw = (card.innerText || '').split('\n').map((s) => s.trim()).filter(Boolean);
      title = raw[0] || title;
      const parts = (raw[1] || '').split(/\s+-\s+/).filter(Boolean);
      const isDep = (p) => /^(\d{2,3}|2[AB])$/i.test(p);
      if (parts.length && !isDep(parts[0])) { company = parts[0]; parts.shift(); }
      location = parts.join(' - ') || undefined;
      company = company || '—'; // no company shown on the listing; don't guess from the snippet
    }
    if (company === '—') company = undefined;
    else company = company || lines.find((l) => !PLACE.test(l) && !CONTRACT.test(l) && !/€|il y a|ago|nouveau|new|sponsoris/i.test(l));
    location = location || lines.find((l) => PLACE.test(l));
    const contract = (lines.join(' ').match(CONTRACT) || [])[0];
    const salary = lines.find((l) => /€|k€|EUR/i.test(l));

    seen.add(url);
    jobs.push({
      title, url, company, location, contract, salary,
      description: (card.innerText || '').trim().slice(0, 1500),
    });
    if (jobs.length >= 60) break;
  }
  return { blocked: false, jobs };
}
