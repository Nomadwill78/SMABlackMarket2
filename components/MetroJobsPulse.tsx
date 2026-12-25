import React from 'react';
import { Building2 } from 'lucide-react';
import { MetroJobs } from '../types';
import SourceBadge from './SourceBadge';

/** BLS figures for the whole metro (all workers). BLS does not publish these by race for metros. */
const MetroJobsPulse: React.FC<{ jobs: MetroJobs; metroName: string }> = ({ jobs, metroName }) => (
  <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
    <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 mb-4">
      <div className="flex items-center gap-2">
        <Building2 size={20} className="text-indigo-600" />
        <h2 className="text-lg font-bold text-slate-800">{metroName} Jobs Pulse (all workers)</h2>
      </div>
      <SourceBadge provenance={jobs.provenance} />
    </div>
    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
      <div>
        <div className="text-xs font-bold text-gray-500 uppercase tracking-widest">Unemployment rate</div>
        <div className="text-3xl font-mono text-gray-900 mt-1">{jobs.unemploymentRate}%</div>
        <div className="text-sm text-gray-500">{jobs.unemploymentPeriod}</div>
      </div>
      <div>
        <div className="text-xs font-bold text-gray-500 uppercase tracking-widest">Total nonfarm jobs</div>
        <div className="text-3xl font-mono text-gray-900 mt-1">{(jobs.jobsThousands * 1000).toLocaleString()}</div>
        <div className="text-sm text-gray-500">{jobs.jobsPeriod}</div>
      </div>
      <div>
        <div className="text-xs font-bold text-gray-500 uppercase tracking-widest">Jobs vs a year earlier</div>
        <div className={`text-3xl font-mono mt-1 ${jobs.jobsYoYPct === null ? 'text-gray-400' : jobs.jobsYoYPct >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
          {jobs.jobsYoYPct === null ? 'n/a' : `${jobs.jobsYoYPct > 0 ? '+' : ''}${jobs.jobsYoYPct}%`}
        </div>
        <div className="text-sm text-gray-500">Same month, prior year</div>
      </div>
    </div>
    <p className="text-sm text-gray-500 mt-4 border-t border-gray-100 pt-3">
      Source: U.S. Bureau of Labor Statistics, Local Area Unemployment Statistics and Current Employment Statistics, not seasonally adjusted.
      {jobs.preliminary ? ' The latest month is preliminary and may be revised.' : ''} BLS does not publish metro figures by race; the race breakdowns on this page come from the Census Bureau.
    </p>
  </div>
);

export default MetroJobsPulse;
