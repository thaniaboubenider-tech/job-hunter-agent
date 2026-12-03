import type { RawJob } from './types';

const TOKEN_URL = 'https://authentification-partenaire.francetravail.io/connexion/oauth2/access_token?realm=%2Fpartenaire';
const SEARCH_URL = 'https://api.francetravail.io/partenaire/offresdemploi/v2/offres/search';

export const franceTravailConfigured = () => !!(process.env.FT_CLIENT_ID && process.env.FT_CLIENT_SECRET);

let token: { value: string; exp: number } | null = null;

async function accessToken(): Promise<string> {
  if (token && token.exp > Date.now() + 30_000) return token.value;
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: process.env.FT_CLIENT_ID ?? '',
      client_secret: process.env.FT_CLIENT_SECRET ?? '',
      scope: process.env.FT_SCOPE || 'api_offresdemploiv2 o2dsoffre',
    }),
  });
  if (!res.ok) throw new Error(`France Travail OAuth ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  token = { value: data.access_token, exp: Date.now() + (data.expires_in ?? 1400) * 1000 };
  return token.value;
}

interface FtOffer {
  id: string; intitule: string; description?: string; dateCreation?: string;
  lieuTravail?: { libelle?: string }; entreprise?: { nom?: string };
  typeContratLibelle?: string; salaire?: { libelle?: string };
  origineOffre?: { urlOrigine?: string }; contact?: { courriel?: string };
}

/** Search offers published in the last 3 days. `location` may be a département code (75, 69, 2A…). */
export async function searchOffers(keyword: string, location?: string): Promise<RawJob[]> {
  const params = new URLSearchParams({ motsCles: keyword, range: '0-49', publieeDepuis: '3', sort: '1' });
  const loc = location?.trim();
  if (loc && /^(\d{2,3}|2[AB])$/i.test(loc)) params.set('departement', loc.toUpperCase());
  const res = await fetch(`${SEARCH_URL}?${params}`, {
    headers: { authorization: `Bearer ${await accessToken()}`, accept: 'application/json' },
  });
  if (res.status === 204) return [];
  if (!res.ok && res.status !== 206) throw new Error(`France Travail search ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { resultats?: FtOffer[] };
  let offers = data.resultats ?? [];
  // Free-text city names (e.g. "Paris") aren't API parameters: filter client-side.
  if (loc && !params.has('departement')) {
    const needle = loc.toLowerCase();
    offers = offers.filter((o) => (o.lieuTravail?.libelle ?? '').toLowerCase().includes(needle));
  }
  return offers.map((o) => ({
    externalId: o.id,
    title: o.intitule,
    company: o.entreprise?.nom,
    location: o.lieuTravail?.libelle,
    contract: o.typeContratLibelle,
    salary: o.salaire?.libelle,
    description: o.description,
    postedAt: o.dateCreation,
    contactEmail: o.contact?.courriel,
    url: o.origineOffre?.urlOrigine || `https://candidat.francetravail.fr/offres/recherche/detail/${o.id}`,
  }));
}
