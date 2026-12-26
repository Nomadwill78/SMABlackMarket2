/**
 * Vercel serverless function: GET /api/memphis-live
 *
 * Pulls live Memphis figures from two public government APIs and returns them
 * as one JSON object. The browser never calls the agencies directly, so API
 * keys (optional) stay on the server and the CDN caches the answer for a day.
 *
 *   U.S. Census Bureau API  https://api.census.gov/data/
 *     - ACS 1-Year (metro): unemployment + labor force participation by race
 *       (Table S2301), median household income by race (B19013B / B19013H),
 *       homeownership by race (B25003B / B25003H), population (B01003, B02001)
 *     - ACS 5-Year (ZIP codes / city): neighborhood hotspot figures
 *     - Annual Business Survey: Black-owned share of employer businesses
 *   BLS Public Data API     https://api.bls.gov/publicAPI/
 *     - LAUS: Memphis metro unemployment rate, all workers (monthly)
 *     - CES: Memphis metro total nonfarm jobs (monthly)
 *
 * Optional environment variables (set in Vercel > Settings > Environment Variables):
 *   CENSUS_API_KEY  raises the Census daily request limit
 *   BLS_API_KEY     switches BLS to API v2 (500 requests/day instead of 25)
 *
 * Any figure that cannot be fetched or does not pass a label check is left
 * out of the response; the dashboard then keeps showing its sample value,
 * clearly labelled as sample.
 */
import type { HistoricalPoint, LiveHotspot, LiveMemphisResponse } from '../types';

const CENSUS = 'https://api.census.gov/data';
const MSA_GEO = 'metropolitan statistical area/micropolitan statistical area:32820'; // Memphis, TN-MS-AR
const US_GEO = 'us:1';
const FIRST_TREND_YEAR = 2015;
const TIMEOUT_MS = 8000;

const BLS_UNEMP = 'LAUMT473282000000003'; // LAUS, Memphis MSA, unemployment rate (not seasonally adjusted)
const BLS_JOBS = 'SMU47328200000000001';  // CES, Memphis MSA, total nonfarm, thousands (not seasonally adjusted)

const env = (name: string): string | undefined => {
  const p = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return p?.env?.[name] || undefined;
};

// ---------- helpers ----------

/** One retry for a timeout or a server error, which the Census API gives now and then under load. */
async function fetchJson(url: string, init?: RequestInit): Promise<any> {
  try {
    return await fetchJsonOnce(url, init);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/abort|^5\d\d|fetch failed/i.test(msg)) return fetchJsonOnce(url, init);
    throw e;
  }
}

async function fetchJsonOnce(url: string, init?: RequestInit): Promise<any> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    const text = await res.text();
    if (/<title>\s*Missing Key\s*<\/title>/i.test(text)) {
      throw new Error('KEY: missing');
    }
    if (/<title>\s*Invalid Key\s*<\/title>/i.test(text) || /invalid key/i.test(text.slice(0, 600))) {
      throw new Error('KEY: invalid');
    }
    if (!res.ok) throw new Error(`${res.status} ${text.slice(0, 160)}`);
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`not JSON: ${text.slice(0, 160)}`);
    }
  } finally {
    clearTimeout(t);
  }
}

/** Public (key-free) URL shown to users as the source link. */
function censusUrl(path: string, params: Record<string, string>): string {
  const q = Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%2C/g, ',').replace(/%3A/g, ':')}`)
    .join('&');
  return `${CENSUS}/${path}?${q}`;
}

function withKey(url: string): string {
  const key = env('CENSUS_API_KEY')?.trim();
  return key ? `${url}&key=${encodeURIComponent(key)}` : url;
}

/** Census returns [[header...],[row...],...]. Turn the first data row into an object. */
async function censusRow(path: string, params: Record<string, string>): Promise<{ row: Record<string, string>; url: string }> {
  const url = censusUrl(path, params);
  const data = await fetchJson(withKey(url));
  if (!Array.isArray(data) || data.length < 2) throw new Error(`empty response from ${path}`);
  const [header, first] = data as string[][];
  const row: Record<string, string> = {};
  header.forEach((h, i) => (row[h] = first[i]));
  return { row, url };
}

/** Census uses large negative numbers (e.g. -666666666) for "not available". */
function num(v: string | undefined): number | null {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const pct = (part: number | null, whole: number | null) =>
  part !== null && whole ? round1((part / whole) * 100) : null;

// ---------- ACS Table S2301: find variable names by their labels ----------

type S2301Vars = { unempBlack: string; unempWhite: string; lfprBlack: string; lfprWhite: string };

/**
 * Row numbers in S2301 have shifted between years, so instead of hard-coding
 * them we read the table's variable list and pick the rows whose labels say
 * exactly what we need. A year whose labels don't match is skipped.
 */
async function s2301Vars(year: number, dataset: 'acs1' | 'acs5'): Promise<S2301Vars> {
  const meta = await fetchJson(withKey(`${CENSUS}/${year}/acs/${dataset}/subject/groups/S2301.json?`).replace('?&', '?'));
  const vars: Record<string, { label: string }> = meta?.variables ?? {};
  const find = (measure: RegExp, group: RegExp) => {
    const hit = Object.entries(vars).find(([name, v]) => {
      if (!name.endsWith('E')) return false;
      // Labels look like "Estimate!!Unemployment rate!!...!!Black or African American alone";
      // older years put the measure first ("Unemployment rate!!Estimate!!...").
      const parts = v.label.split(/!!|; | - /).map(s => s.trim().replace(/:$/, ''));
      return parts.includes('Estimate')
        && !parts.some(p => /Margin of Error/i.test(p))
        && parts.some(p => measure.test(p))
        && parts.some(p => /RACE AND HISPANIC OR LATINO ORIGIN/i.test(p))
        && group.test(parts[parts.length - 1]);
    });
    if (!hit) throw new Error(`S2301 ${year}: no variable for ${measure} / ${group}`);
    return hit[0];
  };
  const black = /^Black or African American alone$/i;
  const whiteNH = /^White alone, not Hispanic or Latino$/i;
  return {
    unempBlack: find(/^Unemployment rate$/i, black),
    unempWhite: find(/^Unemployment rate$/i, whiteNH),
    lfprBlack: find(/^Labor Force Participation Rate$/i, black),
    lfprWhite: find(/^Labor Force Participation Rate$/i, whiteNH),
  };
}

type AcsYear = {
  year: number;
  unempBlack: number | null; unempWhite: number | null;
  lfprBlack: number | null; lfprWhite: number | null;
  incomeBlack: number | null; incomeWhite: number | null;
  ownBlack: number | null; ownWhite: number | null;
  popTotal: number | null; popBlack: number | null;
  subjectUrl: string; detailUrl: string;
};

const DETAIL_VARS = [
  'B19013B_001E', 'B19013H_001E', // median household income: Black alone / White alone not Hispanic
  'B25003B_001E', 'B25003B_002E', // occupied housing units, Black householder: total / owner-occupied
  'B25003H_001E', 'B25003H_002E', // same, White alone not Hispanic householder
  'B01003_001E', 'B02001_003E',   // total population / Black or African American alone
];

async function acsYear(year: number, geo: string): Promise<AcsYear> {
  const v = await s2301Vars(year, 'acs1');
  const [subj, det] = await Promise.all([
    censusRow(`${year}/acs/acs1/subject`, { get: ['NAME', v.unempBlack, v.unempWhite, v.lfprBlack, v.lfprWhite].join(','), for: geo }),
    censusRow(`${year}/acs/acs1`, { get: ['NAME', ...DETAIL_VARS].join(','), for: geo }),
  ]);
  const s = subj.row, d = det.row;
  return {
    year,
    unempBlack: num(s[v.unempBlack]), unempWhite: num(s[v.unempWhite]),
    lfprBlack: num(s[v.lfprBlack]), lfprWhite: num(s[v.lfprWhite]),
    incomeBlack: num(d.B19013B_001E), incomeWhite: num(d.B19013H_001E),
    ownBlack: pct(num(d.B25003B_002E), num(d.B25003B_001E)),
    ownWhite: pct(num(d.B25003H_002E), num(d.B25003H_001E)),
    popTotal: num(d.B01003_001E), popBlack: num(d.B02001_003E),
    subjectUrl: subj.url, detailUrl: det.url,
  };
}

// ---------- Annual Business Survey ----------

type AbsYear = { year: number; black: number; total: number; url: string };

async function absYear(year: number): Promise<AbsYear> {
  // The NAICS filter name changes with the industry classification vintage.
  let lastErr: unknown;
  for (const naics of ['NAICS2017', 'NAICS2022']) {
    try {
      const url = censusUrl(`${year}/abscs`, {
        get: 'NAME,RACE_GROUP,RACE_GROUP_LABEL,FIRMPDEMP',
        for: MSA_GEO,
        [naics]: '00',
        SEX: '001',
        ETH_GROUP: '001',
        VET_GROUP: '001',
      });
      const data: string[][] = await fetchJson(withKey(url));
      const [h, ...rows] = data;
      const iLabel = h.indexOf('RACE_GROUP_LABEL'), iFirms = h.indexOf('FIRMPDEMP');
      const firms = (re: RegExp) => {
        const r = rows.find(row => re.test(row[iLabel]));
        return r ? num(r[iFirms]) : null;
      };
      const total = firms(/^Total$/i);
      const black = firms(/^Black or African American$/i);
      if (!total || black === null) throw new Error(`ABS ${year}: missing Total or Black rows`);
      return { year, black, total, url };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

// ---------- ACS 5-Year neighborhood hotspots ----------

const HOTSPOT_GEOS: { id: string; name: string; type: LiveHotspot['type']; geo: string; in?: string; nameCheck: RegExp }[] = [
  { id: 'orange-mound', name: 'Orange Mound area (ZIP 38114)', type: 'ZIP Code', geo: 'zip code tabulation area:38114', nameCheck: /38114/ },
  { id: 'whitehaven', name: 'Whitehaven area (ZIP 38116)', type: 'ZIP Code', geo: 'zip code tabulation area:38116', nameCheck: /38116/ },
  { id: 'germantown', name: 'Germantown (city)', type: 'City', geo: 'place:28960', in: 'state:47', nameCheck: /Germantown city, Tennessee/i },
];

async function hotspotsFor(year: number): Promise<{ list: LiveHotspot[]; url: string }> {
  const list = await Promise.all(HOTSPOT_GEOS.map(async g => {
    const params: Record<string, string> = {
      get: 'NAME,B01003_001E,B19013_001E,B25003_001E,B25003_002E,B23025_003E,B23025_005E',
      for: g.geo,
    };
    if (g.in) params.in = g.in;
    const { row } = await censusRow(`${year}/acs/acs5`, params);
    if (!g.nameCheck.test(row.NAME)) throw new Error(`hotspot ${g.id}: unexpected NAME ${row.NAME}`);
    const pop = num(row.B01003_001E), inc = num(row.B19013_001E);
    const own = pct(num(row.B25003_002E), num(row.B25003_001E));
    const unemp = pct(num(row.B23025_005E), num(row.B23025_003E));
    if (pop === null || inc === null || own === null || unemp === null) throw new Error(`hotspot ${g.id}: missing values`);
    return { id: g.id, name: g.name, type: g.type, population: pop, medianIncome: inc, homeOwnershipRate: own, unemploymentRate: unemp };
  }));
  return { list, url: censusUrl(`${year}/acs/acs5`, { get: 'NAME,B01003_001E,B19013_001E,B25003_001E,B25003_002E,B23025_003E,B23025_005E', for: 'zip code tabulation area:38114,38116' }) };
}

// ---------- BLS ----------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

async function blsMetro(): Promise<NonNullable<LiveMemphisResponse['metroJobs']>> {
  const key = env('BLS_API_KEY');
  const endYear = new Date().getUTCFullYear();
  const url = key
    ? 'https://api.bls.gov/publicAPI/v2/timeseries/data/'
    : 'https://api.bls.gov/publicAPI/v1/timeseries/data/';
  const body: Record<string, unknown> = { seriesid: [BLS_UNEMP, BLS_JOBS], startyear: String(endYear - 2), endyear: String(endYear) };
  if (key) body.registrationkey = key;
  const json = await fetchJson(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (json.status !== 'REQUEST_SUCCEEDED') throw new Error(`BLS: ${json.status} ${(json.message || []).join(' ')}`);

  type Obs = { year: string; period: string; periodName: string; value: string; footnotes?: { code?: string }[] };
  const series = (id: string): Obs[] => {
    const s = (json.Results?.series || []).find((x: { seriesID: string }) => x.seriesID === id);
    return (s?.data || []).filter((o: Obs) => /^M(0[1-9]|1[0-2])$/.test(o.period) && o.value !== '-');
  };
  const latest = (obs: Obs[]) => obs[0]; // BLS lists newest first
  const label = (o: Obs) => `${MONTHS[Number(o.period.slice(1)) - 1]} ${o.year}`;
  const isPrelim = (o: Obs) => (o.footnotes || []).some(f => f.code === 'P');

  const u = series(BLS_UNEMP), j = series(BLS_JOBS);
  if (!u.length || !j.length) throw new Error('BLS: no monthly observations returned');
  const lu = latest(u), lj = latest(j);
  const yearAgo = j.find(o => o.period === lj.period && Number(o.year) === Number(lj.year) - 1);
  const jobs = Number(lj.value);
  const yoy = yearAgo ? round1(((jobs - Number(yearAgo.value)) / Number(yearAgo.value)) * 100) : null;

  return {
    value: {
      unemploymentRate: Number(lu.value),
      unemploymentPeriod: label(lu),
      jobsThousands: jobs,
      jobsPeriod: label(lj),
      jobsYoYPct: yoy,
      preliminary: isPrelim(lu) || isPrelim(lj),
    },
    source: `U.S. Bureau of Labor Statistics: LAUS (${BLS_UNEMP}) and CES (${BLS_JOBS}), not seasonally adjusted`,
    period: label(lu),
    url: `https://data.bls.gov/timeseries/${BLS_UNEMP}`,
  };
}

// ---------- main ----------

async function settle<T>(label: string, p: Promise<T>, errors: string[]): Promise<T | null> {
  try {
    return await p;
  } catch (e) {
    errors.push(`${label}: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

export async function buildMemphisLive(): Promise<LiveMemphisResponse> {
  const rawErrors: string[] = [];
  const errors = rawErrors;
  const out: LiveMemphisResponse = { fetchedAt: new Date().toISOString(), errors };
  const thisYear = new Date().getUTCFullYear();

  // ACS 1-Year: every year from 2015 to now (2020 was never released as a standard 1-year file).
  const years: number[] = [];
  for (let y = FIRST_TREND_YEAR; y <= thisYear; y++) if (y !== 2020) years.push(y);
  const acsTask = Promise.all(years.map(y => acsYear(y, MSA_GEO).catch(e => {
    // Years that are not released yet (404) and pre-2018 tables laid out differently are skipped quietly.
    const msg = String(e?.message);
    if (!/^404/.test(msg) && !(y < 2018 && /no variable for/.test(msg))) errors.push(`ACS ${y}: ${e?.message ?? e}`);
    return null;
  })));
  const absTask = Promise.all([thisYear - 1, thisYear - 2, thisYear - 3, thisYear - 4, thisYear - 5].map(y => absYear(y).catch(() => null)));
  const hotspotTask = (async () => {
    for (const y of [thisYear - 1, thisYear - 2, thisYear - 3]) {
      try { return { year: y, ...(await hotspotsFor(y)) }; } catch (e) {
        if (!/^404/.test(String((e as Error)?.message))) errors.push(`ACS 5-Year ${y} hotspots: ${(e as Error)?.message ?? e}`);
      }
    }
    return null;
  })();
  const blsTask = settle('BLS', blsMetro(), errors);

  const acs = (await acsTask).filter((x): x is AcsYear => x !== null).sort((a, b) => a.year - b.year);
  const latest = [...acs].reverse().find(a => a.unempBlack !== null && a.incomeBlack !== null);

  if (latest) {
    const prior = [...acs].reverse().find(a => a.year < latest.year && a.unempBlack !== null);
    const national = await settle(`ACS ${latest.year} national`, acsYear(latest.year, US_GEO), errors);
    const src1 = (tables: string) => `U.S. Census Bureau, American Community Survey 1-Year (${tables}), Memphis TN-MS-AR metro`;
    const period = String(latest.year);

    if (latest.popTotal && latest.popBlack !== null) {
      out.population = { value: { total: latest.popTotal, blackPct: round1((latest.popBlack / latest.popTotal) * 100) }, source: src1('B01003, B02001'), period, url: latest.detailUrl };
    }
    if (latest.unempBlack !== null && latest.unempWhite !== null) {
      out.unemployment = {
        value: { black: latest.unempBlack, white: latest.unempWhite, nationalBlack: national?.unempBlack ?? null, priorBlack: prior?.unempBlack ?? null, priorYear: prior?.year ?? null },
        source: src1('Table S2301'), period, url: latest.subjectUrl,
      };
    }
    if (latest.lfprBlack !== null && latest.lfprWhite !== null) {
      out.participation = { value: { black: latest.lfprBlack, white: latest.lfprWhite }, source: src1('Table S2301'), period, url: latest.subjectUrl };
    }
    if (latest.incomeBlack !== null && latest.incomeWhite !== null) {
      const priorInc = [...acs].reverse().find(a => a.year < latest.year && a.incomeBlack !== null);
      out.income = {
        value: { black: latest.incomeBlack, white: latest.incomeWhite, nationalBlack: national?.incomeBlack ?? null, priorBlack: priorInc?.incomeBlack ?? null, priorYear: priorInc?.year ?? null },
        source: src1('B19013B, B19013H'), period, url: latest.detailUrl,
      };
    }
    if (latest.ownBlack !== null && latest.ownWhite !== null) {
      out.homeownership = { value: { black: latest.ownBlack, white: latest.ownWhite, nationalBlack: national?.ownBlack ?? null }, source: src1('B25003B, B25003H'), period, url: latest.detailUrl };
    }

    const unempSeries: HistoricalPoint[] = acs.filter(a => a.unempBlack !== null && a.unempWhite !== null)
      .map(a => ({ year: a.year, blackValue: a.unempBlack as number, whiteValue: a.unempWhite as number }));
    const incSeries: HistoricalPoint[] = acs.filter(a => a.incomeBlack !== null && a.incomeWhite !== null)
      .map(a => ({ year: a.year, blackValue: a.incomeBlack as number, whiteValue: a.incomeWhite as number }));
    const span = (s: HistoricalPoint[]) => `${s[0].year}-${s[s.length - 1].year}`;
    out.trends = {};
    if (unempSeries.length >= 2) out.trends.unemployment = { value: unempSeries, source: src1('Table S2301'), period: span(unempSeries), url: latest.subjectUrl };
    if (incSeries.length >= 2) out.trends.income = { value: incSeries, source: `${src1('B19013B, B19013H')}; current dollars, not adjusted for inflation`, period: span(incSeries), url: latest.detailUrl };
  } else {
    errors.push('ACS 1-Year: no usable year found');
  }

  const abs = (await absTask).filter((x): x is AbsYear => x !== null).sort((a, b) => b.year - a.year);
  if (abs.length) {
    const [a, b] = abs;
    out.business = {
      value: { blackFirms: a.black, totalFirms: a.total, sharePct: round1((a.black / a.total) * 100), priorSharePct: b ? round1((b.black / b.total) * 100) : null, priorYear: b ? b.year : null },
      source: 'U.S. Census Bureau, Annual Business Survey (employer businesses), Memphis TN-MS-AR metro',
      period: `ABS ${a.year}`,
      url: a.url,
    };
  } else {
    errors.push('Annual Business Survey: no usable year found');
  }

  const hs = await hotspotTask;
  if (hs) {
    out.hotspots = { value: hs.list, source: 'U.S. Census Bureau, American Community Survey 5-Year (B01003, B19013, B25003, B23025)', period: `${hs.year - 4}-${hs.year}`, url: hs.url };
  }

  const bls = await blsTask;
  if (bls) out.metroJobs = bls;

  // One clear message instead of a dozen identical "missing key" lines.
  const keyErrs = rawErrors.filter(e => e.includes('KEY:'));
  if (keyErrs.length) {
    const rest = rawErrors.filter(e => !e.includes('KEY:') && !/no usable year found/.test(e));
    const msg = keyErrs.some(e => e.includes('KEY: invalid'))
      ? 'Census: the Census Bureau rejected the API key (it may not be activated yet from the Census email, or was copied with extra characters).'
      : env('CENSUS_API_KEY')
        ? 'Census: the Census Bureau says no key was sent.'
        : 'Census: the Census Bureau API requires an API key for data requests, and CENSUS_API_KEY is not set for this deployment.';
    out.errors = [msg, ...rest];
  }
  // Whether keys are configured (never their values), to help diagnose setup.
  out.keys = { census: Boolean(env('CENSUS_API_KEY')), bls: Boolean(env('BLS_API_KEY')) };
  return out;
}

export async function GET(): Promise<Response> {
  const body = await buildMemphisLive();
  const anyData = Boolean(body.unemployment || body.income || body.metroJobs || body.business);
  return new Response(JSON.stringify(body), {
    status: anyData ? 200 : 502,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      // Full answer: cached at Vercel's edge for a day, served for up to a week while refreshing.
      // Failed pulls are cached briefly so a temporary outage clears quickly.
      // A partial answer (some source down) is cached for an hour only.
      'Cache-Control': !anyData ? 'public, s-maxage=300'
        : body.unemployment && body.income && body.metroJobs ? 'public, s-maxage=86400, stale-while-revalidate=604800'
        : 'public, s-maxage=3600',
    },
  });
}
