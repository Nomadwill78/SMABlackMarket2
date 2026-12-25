import { RegionDataBundle } from '../types';
import { REGION_DB } from '../constants';
import { fetchMemphisLive, mergeMemphisLive, unavailableMemphis } from './liveMemphis';

export class EconomicDataService {
  /**
   * Memphis: sample bundle overlaid with live Census Bureau and BLS figures
   * from /api/memphis-live (a Vercel serverless function). Any figure the
   * live service can't supply keeps its sample value and is labelled sample.
   * Other regions: illustrative sample data only.
   */
  static async fetchRegionData(regionId: string): Promise<RegionDataBundle> {
    const data = REGION_DB[regionId];
    if (!data) {
      throw new Error(`Data unavailable for region ID: ${regionId}`);
    }

    if (regionId === 'memphis') {
      try {
        const live = await fetchMemphisLive();
        return mergeMemphisLive(data, live);
      } catch (e) {
        const reason = e instanceof Error ? e.message : String(e);
        return unavailableMemphis(data, `Live Census and BLS data could not be loaded (${reason}). Showing sample figures.`);
      }
    }

    // Short pause so the loading state doesn't flash for sample regions.
    await new Promise(resolve => setTimeout(resolve, 300));
    return { ...data, lastUpdated: data.lastUpdated };
  }

  static getAvailableRegions() {
    return [
      { id: 'memphis', name: 'Memphis, TN' },
      { id: 'birmingham', name: 'Birmingham, AL' },
      { id: 'atlanta', name: 'Atlanta, GA' }
    ];
  }

  // --- NEW: EXPORT UTILITY ---
  static exportRegionDataAsCSV(data: RegionDataBundle) {
    const rows = [];
    
    // Header
    rows.push(['SMA ECONOMIC EQUITY EXPORT', `Region: ${data.context.name}`, `Exported: ${new Date().toISOString()}`]);
    if (data.liveData && data.liveData.status !== 'unavailable') {
        rows.push([`LIVE GOVERNMENT DATA where marked (retrieved ${data.liveData.fetchedAt}). All other figures are ILLUSTRATIVE SAMPLE DATA.`]);
        data.liveData.liveSeries.forEach(s => rows.push(['Live', `"${s.label}"`, `"${s.provenance.source}"`, s.provenance.period, s.provenance.url || '']));
    } else {
        rows.push(['ILLUSTRATIVE SAMPLE DATA - not a live feed or verified current contract listing']);
    }
    rows.push([]);

    // 1. GAPS & BENCHMARKS
    rows.push(['EQUITY GAPS & BENCHMARKS']);
    rows.push(['Metric', 'Black Value', 'White Value', 'Gap Multiplier', 'National Black Avg', 'Source']);
    data.gaps.forEach(g => {
        const gap = (g.whiteValue / g.blackValue).toFixed(2);
        rows.push([g.category, g.blackValue, g.whiteValue, `${gap}x`, g.nationalBlackAvg, `"${g.source}"`]);
    });
    rows.push([]);

    // 2. LABOR
    rows.push(['LABOR MARKET']);
    rows.push(['Metric', 'Black', 'White', 'National Black Avg']);
    rows.push(['Unemployment (U-3)', `${data.laborStats.officialUnemploymentRate}%`, `${data.laborStats.whiteOfficialUnemploymentRate}%`, `${data.laborStats.nationalBlackUnemploymentRate}%`]);
    rows.push(['Underemployment (U-6) - SAMPLE', `${data.laborStats.underemploymentRate}%`, `${data.laborStats.whiteUnderemploymentRate}%`, 'N/A']);
    if (data.metroJobs) {
        rows.push(['Metro unemployment, all workers (BLS)', `${data.metroJobs.unemploymentRate}%`, data.metroJobs.unemploymentPeriod]);
        rows.push(['Metro total nonfarm jobs, thousands (BLS)', data.metroJobs.jobsThousands, data.metroJobs.jobsPeriod]);
    }
    rows.push([]);

    // 3. SECTOR OPPORTUNITIES
    rows.push(['SECTOR OPPORTUNITIES & PROCUREMENT - SAMPLE']);
    rows.push(['Sector', 'Demand', 'Leakage %', 'Active RFPs']);
    data.sectors.forEach(s => {
        rows.push([s.name, s.regionalDemand, `${s.netLeakagePct}%`, s.activeRFPs.length]);
    });

    // Convert to CSV String
    const csvContent = "data:text/csv;charset=utf-8," 
        + rows.map(e => e.join(",")).join("\n");

    // Trigger Download
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `SMA_Data_Export_${data.context.id}_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
}
