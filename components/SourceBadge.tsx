import React from 'react';
import { Provenance } from '../types';

interface SourceBadgeProps {
  provenance?: Provenance;
  className?: string;
}

/** Small pill that says whether a figure is live government data or a sample value. */
const SourceBadge: React.FC<SourceBadgeProps> = ({ provenance, className = '' }) => {
  if (!provenance) return null;
  const title = provenance.live
    ? `${provenance.source}. Period: ${provenance.period}.`
    : provenance.source;
  return provenance.live ? (
    <span title={title} className={`inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 ${className}`}>
      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
      Live data · {provenance.period}
    </span>
  ) : (
    <span title={title} className={`inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 ${className}`}>
      Sample
    </span>
  );
};

export default SourceBadge;
