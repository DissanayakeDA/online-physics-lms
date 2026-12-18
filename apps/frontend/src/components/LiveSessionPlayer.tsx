'use client';

import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface LiveSessionPlayerProps {
  title: string;
  /** Teams town hall embed URL, validated by the backend */
  embedUrl: string;
  onClose: () => void;
}

export default function LiveSessionPlayer({ title, embedUrl, onClose }: LiveSessionPlayerProps) {
  const ref = useRef<HTMLDivElement>(null);

  // The session list can be long: bring the player into view when it opens.
  useEffect(() => {
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  return (
    <div ref={ref} className="card overflow-hidden scroll-mt-20">
      <div className="flex items-center gap-3 p-4">
        <p className="flex-1 min-w-0 font-semibold text-gray-900 text-sm truncate">{title}</p>
        <button type="button" onClick={onClose} aria-label="Close player"
          className="text-gray-400 hover:text-gray-700 transition-colors shrink-0">
          <X className="w-5 h-5" />
        </button>
      </div>
      <iframe
        src={embedUrl}
        title={`Live class: ${title}`}
        className="block w-full h-[70vh] min-h-[420px] border-0 bg-gray-900"
        allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
        allowFullScreen
      />
    </div>
  );
}
