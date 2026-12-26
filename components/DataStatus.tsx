import React, { useState } from 'react';
import { Activity, Database, Clock, ChevronDown } from 'lucide-react';
import { LiveDataStatus } from '../types';

interface DataStatusProps {
  isLoading: boolean;
  liveData?: LiveDataStatus;
}

const DataStatus: React.FC<DataStatusProps> = ({ isLoading, liveData }) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const hasLive = !!liveData && liveData.status !== 'unavailable';

  const headline = isLoading
    ? 'Loading data...'
    : hasLive
      ? 'Live Census Bureau and BLS figures where marked "Live data". Everything marked "Sample" is illustrative.'
      : liveData
        ? 'Live data unavailable right now. Showing sample figures.'
        : 'Sample data, not a live government feed';

  return (
    <div className="bg-slate-900 text-slate-300 text-xs border-b border-slate-800 relative z-40">
      <div className="py-2 px-4 flex flex-col md:flex-row md:items-center justify-between gap-2">
        <div className="flex items-center gap-4 flex-wrap">
          <div className="flex items-center gap-1.5">
            <Activity size={12} className={isLoading ? 'animate-pulse text-amber-400' : hasLive ? 'text-emerald-500' : 'text-amber-400'} />
            <span>{headline}</span>
          </div>
          {!isLoading && liveData && (
            <button onClick={() => setIsExpanded(!isExpanded)} className="flex items-center gap-1.5 text-slate-400 hover:text-slate-200 transition-colors">
              <Database size={12} />
              <span>{isExpanded ? 'Hide' : 'Show'} sources</span>
              <ChevronDown size={12} className={`transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
            </button>
          )}
        </div>
        {!isLoading && hasLive && liveData?.fetchedAt && (
          <div className="flex items-center gap-1.5">
            <Clock size={12} />
            <span>Retrieved {new Date(liveData.fetchedAt).toLocaleString()}</span>
          </div>
        )}
      </div>

      {isExpanded && liveData && (
        <div className="bg-slate-800 px-4 py-3 grid grid-cols-1 md:grid-cols-2 gap-6 border-t border-slate-700 animate-fade-in text-sm">
          <div>
            <div className="font-bold text-emerald-400 mb-2">Live government data</div>
            {liveData.liveSeries.length === 0 && <div className="text-slate-400">None right now.</div>}
            <ul className="space-y-2">
              {liveData.liveSeries.map(s => (
                <li key={s.label}>
                  <div className="text-slate-200">{s.label} <span className="text-slate-400">({s.provenance.period})</span></div>
                  <div className="text-slate-400 text-xs">
                    {s.provenance.source}
                    {s.provenance.url && <> · <a href={s.provenance.url} target="_blank" rel="noreferrer" className="underline hover:text-slate-200">data link</a></>}
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <div className="font-bold text-amber-400 mb-2">Still sample (illustrative)</div>
            <ul className="list-disc list-inside space-y-1 text-slate-300">
              {liveData.sampleItems.map(i => <li key={i}>{i}</li>)}
            </ul>
            {liveData.note && <p className="text-slate-400 text-xs mt-3">{liveData.note}</p>}
          </div>
        </div>
      )}
    </div>
  );
};

export default DataStatus;
