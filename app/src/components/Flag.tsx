import { useState } from 'react';

// Country flag for each language. Every Indian language shares the India flag,
// so tiles must keep showing the native name to tell them apart.
const FLAG_BY_LANG: Record<string, string> = {
  en: 'gb', es: 'es', fr: 'fr', de: 'de', ja: 'jp', ko: 'kr', ar: 'sa',
  hi: 'in', ta: 'in', te: 'in', bn: 'in', mr: 'in', kn: 'in', gu: 'in', ml: 'in', pa: 'in',
};

/** Public URL of the flag for a language code, or null if there is none. */
export function flagFor(code: string): string | null {
  const cc = FLAG_BY_LANG[code];
  return cc ? `/img/flags/${cc}.svg` : null;
}

interface FlagProps {
  code: string;
  size?: number;
  /** Text shown if the image is missing or fails to load (defaults to the code). */
  tag?: string;
  className?: string;
}

export function Flag({ code, size = 40, tag, className = '' }: FlagProps) {
  const src = flagFor(code);
  const [failed, setFailed] = useState(false);
  const box = { width: size, height: size };

  if (!src || failed) {
    return (
      <span aria-hidden="true" style={{ ...box, fontSize: Math.round(size * 0.32) }}
        className={`rounded-full grid place-items-center font-display font-bold shrink-0 bg-cyan/15 text-cyan ${className}`}>
        {tag ?? code.toUpperCase()}
      </span>
    );
  }
  return (
    <img src={src} alt="" width={size} height={size} style={box} draggable={false} onError={() => setFailed(true)}
      className={`rounded-full object-cover shrink-0 ring-1 ring-ink/10 ${className}`} />
  );
}

export default Flag;
