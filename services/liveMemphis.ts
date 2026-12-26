import {
  EconomicIndicator, GapMetric, GeographicHotspot, HistoricalTrend, LiveDataStatus,
  LiveMemphisResponse, LiveValue, Provenance, RegionDataBundle,
} from '../types';

const LIVE_ENDPOINT = '/api/memphis-live';
const CLIENT_TIMEOUT_MS = 20000;

const SAMPLE: Provenance = { live: false, source: 'Sample figure for illustration, not from a government source', period: 'n/a' };

const prov = (v: LiveValue<unknown>): Provenance => ({ live: true, source: v.source, period: v.period, url: v.url });

const usd = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n);
const r1 = (n: number) => Math.round(n * 10) / 10;

export async function fetchMemphisLive(): Promise<LiveMemphisResponse> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), CLIENT_TIMEOUT_MS);
  try {
    const res = await fetch(LIVE_ENDPOINT, { signal: ctrl.signal });
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) throw new Error('live data service not available here');
    const json = (await res.json()) as LiveMemphisResponse;
    if (!res.ok && !json.unemployment && !json.metroJobs) throw new Error(`live data service returned ${res.status}`);
    return json;
  } finally {
    clearTimeout(t);
  }
}

/** Mark every figure in the sample bundle as sample, so nothing claims a source it didn't come from. */
function markAllSample(base: RegionDataBundle): RegionDataBundle {
  return {
    ...base,
    indicators: base.indicators.map(i => ({ ...i, context: 'Sample figure, not from a government source', provenance: SAMPLE })),
    gaps: base.gaps.map(g => ({ ...g, source: 'Sample figure, not verified', provenance: SAMPLE })),
    historicalTrends: base.historicalTrends.map(t => ({ ...t, provenance: SAMPLE })),
    laborProvenance: SAMPLE,
    hotspotsProvenance: SAMPLE,
  };
}

const SAMPLE_ITEMS = [
  'Underemployment (U-6) and discouraged workers by race',
  'Median net worth and business equity',
  'Loan denial, loan size, interest rates and fear of rejection',
  'Sector multipliers, leakage and regional demand',
  'Contract opportunities (RFPs), anchors and partners',
  'Net worth trend chart',
];

export function unavailableMemphis(base: RegionDataBundle, note: string): RegionDataBundle {
  return {
    ...markAllSample(base),
    liveData: { status: 'unavailable', fetchedAt: null, liveSeries: [], sampleItems: ['Every figure on this page'], note },
  };
}

/** Put the live Census and BLS figures on top of the Memphis sample bundle. */
export function mergeMemphisLive(base: RegionDataBundle, live: LiveMemphisResponse): RegionDataBundle {
  const b = markAllSample(base);
  const liveSeries: LiveDataStatus['liveSeries'] = [];

  // --- Context ---
  if (live.population) {
    b.context = { ...b.context, population: live.population.value.total, blackPopulationPct: live.population.value.blackPct };
    liveSeries.push({ label: 'Population and Black share of population', provenance: prov(live.population) });
  }

  // --- Labor: U-3 and participation by race (Census). U-6 and discouraged workers stay sample. ---
  if (live.unemployment || live.participation) {
    const ls = { ...b.laborStats };
    if (live.unemployment) {
      ls.officialUnemploymentRate = live.unemployment.value.black;
      ls.whiteOfficialUnemploymentRate = live.unemployment.value.white;
      if (live.unemployment.value.nationalBlack !== null) ls.nationalBlackUnemploymentRate = live.unemployment.value.nationalBlack;
      liveSeries.push({ label: 'Unemployment rate by race (Black, White non-Hispanic)', provenance: prov(live.unemployment) });
    }
    if (live.participation) {
      ls.laborForceParticipationRate = live.participation.value.black;
      ls.whiteLaborForceParticipationRate = live.participation.value.white;
      liveSeries.push({ label: 'Labor force participation by race', provenance: prov(live.participation) });
    }
    b.laborStats = ls;
    b.laborProvenance = prov((live.unemployment || live.participation)!);
  }

  // --- Hero cards ---
  b.indicators = b.indicators.map((ind): EconomicIndicator => {
    if (ind.id === 'unemp' && live.unemployment) {
      const u = live.unemployment.value;
      const delta = u.priorBlack !== null ? r1(u.black - u.priorBlack) : null;
      return {
        ...ind,
        value: `${u.black}%`,
        trend: delta === null || delta === 0 ? 'flat' : delta > 0 ? 'up' : 'down',
        trendTone: delta === null || delta === 0 ? 'neutral' : delta > 0 ? 'bad' : 'good',
        trendLabel: delta === null ? `ACS ${live.unemployment.period}` : `${delta > 0 ? '+' : ''}${delta} pts vs ${u.priorYear}`,
        context: `Source: Census ACS 1-Year ${live.unemployment.period}, Table S2301`,
        provenance: prov(live.unemployment),
      };
    }
    if (ind.id === 'wage' && live.income) {
      const i = live.income.value;
      const change = i.priorBlack ? r1(((i.black - i.priorBlack) / i.priorBlack) * 100) : null;
      return {
        ...ind,
        value: usd(i.black),
        trend: change === null || change === 0 ? 'flat' : change > 0 ? 'up' : 'down',
        trendTone: change === null || change === 0 ? 'neutral' : change > 0 ? 'good' : 'bad',
        trendLabel: change === null ? `ACS ${live.income.period}` : `${change > 0 ? '+' : ''}${change}% vs ${i.priorYear}`,
        context: `Source: Census ACS 1-Year ${live.income.period}, Table B19013B (not inflation-adjusted)`,
        provenance: prov(live.income),
      };
    }
    if (ind.id === 'biz-own' && live.business) {
      const bz = live.business.value;
      const delta = bz.priorSharePct !== null ? r1(bz.sharePct - bz.priorSharePct) : null;
      return {
        ...ind,
        label: 'Black-Owned Employer Firms',
        value: `${bz.sharePct}%`,
        trend: delta === null || delta === 0 ? 'flat' : delta > 0 ? 'up' : 'down',
        trendTone: delta === null || delta === 0 ? 'neutral' : delta > 0 ? 'good' : 'bad',
        trendLabel: delta === null ? live.business.period : `${delta > 0 ? '+' : ''}${delta} pts vs ABS ${bz.priorYear}`,
        context: `Source: Census ${live.business.period}. ${bz.blackFirms.toLocaleString()} of ${bz.totalFirms.toLocaleString()} employer firms`,
        provenance: prov(live.business),
      };
    }
    return ind;
  });
  if (live.income) liveSeries.push({ label: 'Median household income by race', provenance: prov(live.income) });
  if (live.business) liveSeries.push({ label: 'Black-owned share of employer businesses', provenance: prov(live.business) });

  // --- Equity gaps ---
  b.gaps = b.gaps.map((g): GapMetric => {
    if (g.category === 'Median HH Income' && live.income) {
      const i = live.income.value;
      return { ...g, blackValue: i.black, whiteValue: i.white, nationalBlackAvg: i.nationalBlack ?? g.nationalBlackAvg, source: `Census ACS 1-Year ${live.income.period} (B19013B/H)`, provenance: prov(live.income) };
    }
    if (g.category === 'Home Ownership' && live.homeownership) {
      const h = live.homeownership.value;
      return { ...g, blackValue: h.black, whiteValue: h.white, nationalBlackAvg: h.nationalBlack ?? g.nationalBlackAvg, source: `Census ACS 1-Year ${live.homeownership.period} (B25003B/H)`, provenance: prov(live.homeownership) };
    }
    return g;
  });
  if (live.homeownership) liveSeries.push({ label: 'Homeownership rate by race', provenance: prov(live.homeownership) });

  // --- Trends ---
  b.historicalTrends = b.historicalTrends.map((t): HistoricalTrend => {
    const lt = t.id === 'unemployment' ? live.trends?.unemployment : t.id === 'income' ? live.trends?.income : undefined;
    return lt ? { ...t, series: lt.value, provenance: prov(lt) } : t;
  });
  if (live.trends?.unemployment) liveSeries.push({ label: `Unemployment trend chart (${live.trends.unemployment.period})`, provenance: prov(live.trends.unemployment) });
  if (live.trends?.income) liveSeries.push({ label: `Income trend chart (${live.trends.income.period})`, provenance: prov(live.trends.income) });

  // --- Hotspots (ZIP / city level). The "policy target" labels are SMA's own suggestions. ---
  if (live.hotspots) {
    const target = new Map(base.hotspots.map(h => [h.id, h.interventionTarget]));
    b.hotspots = live.hotspots.value.map((h): GeographicHotspot => ({ ...h, interventionTarget: target.get(h.id) ?? 'None' }));
    b.hotspotsProvenance = prov(live.hotspots);
    liveSeries.push({ label: 'Neighborhood hotspots (ZIP codes 38114, 38116; Germantown)', provenance: prov(live.hotspots) });
  }

  // --- BLS metro jobs ---
  if (live.metroJobs) {
    b.metroJobs = { ...live.metroJobs.value, provenance: prov(live.metroJobs) };
    liveSeries.push({ label: 'Metro unemployment rate and total jobs (all workers)', provenance: prov(live.metroJobs) });
  }

  const census = live.unemployment && live.income;
  b.liveData = {
    status: census && live.metroJobs ? 'live' : liveSeries.length ? 'partial' : 'unavailable',
    fetchedAt: live.fetchedAt,
    liveSeries,
    sampleItems: [
      ...SAMPLE_ITEMS,
      ...(!live.unemployment ? ['Unemployment and participation by race (Census)'] : []),
      ...(!live.income ? ['Median household income by race (Census)'] : []),
      ...(!live.homeownership ? ['Homeownership by race (Census)'] : []),
      ...(!live.trends?.unemployment && !live.trends?.income ? ['Unemployment and income trend charts (Census)'] : []),
      ...(!live.business ? ['Black business ownership share'] : []),
      ...(!live.hotspots ? ['Neighborhood hotspots'] : []),
      ...(!live.metroJobs ? ['Metro jobs and unemployment (BLS)'] : []),
    ],
    note: live.errors.some(e => e.startsWith('Census:') && /key/i.test(e))
      ? 'Census Bureau figures are waiting on a working Census API key. Until then, those cards show sample values.'
      : live.errors.some(e => !/^ACS \d{4}:/.test(e))
        ? `${live.errors.filter(e => !/^ACS \d{4}:/.test(e)).length} source(s) could not be reached; those figures show sample values.`
        : live.errors.length ? 'One or more past years could not be loaded, so the trend charts may skip a year.' : undefined,
  };
  b.lastUpdated = live.fetchedAt;
  return b;
}
