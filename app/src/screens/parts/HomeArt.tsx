// Small decorative drawings for Home (original SVG, theme colors). All are aria-hidden: they carry no information.
const blue = 'rgb(var(--cyan))';
const amber = 'rgb(var(--amber))';

export function TrophyArt({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 72 72" className={className} aria-hidden>
      <path d="M20 16h-9c0 10 5 16 12 17M52 16h9c0 10-5 16-12 17" fill="none" stroke="#E9A100" strokeWidth="4" strokeLinecap="round" />
      <path d="M19 11h34v14c0 12-7 20-17 20S19 37 19 25z" fill="#FFC531" />
      <path d="M36 11h17v14c0 12-7 20-17 20z" fill="#F2AE0D" />
      <path d="M36 17l2.7 5.6 6 .8-4.4 4.2 1.1 6-5.4-2.9-5.4 2.9 1.1-6-4.4-4.2 6-.8z" fill="#FFF3C4" />
      <path d="M32 45h8v9h-8z" fill="#E9A100" /><rect x="22" y="53" width="28" height="11" rx="3" fill="#1D2A57" /><rect x="29" y="57" width="14" height="3" rx="1.5" fill="#FFC531" />
    </svg>
  );
}

export function MountainArt({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 96 44" className={className} aria-hidden>
      <path d="M0 44l24-22 16 14 22-22 34 30z" fill={blue} opacity=".20" />
      <path d="M36 44l26-30 28 30z" fill={blue} opacity=".28" />
      <path d="M62 14V2" stroke={blue} strokeWidth="2" strokeLinecap="round" /><path d="M63 2h12l-3 3.5 3 3.5H63z" fill="#F4622E" />
    </svg>
  );
}

/** A phone looking at a mug: what the camera does, with two word bubbles. */
export function CameraPhoneArt({ word, phrase }: { word: string; phrase: string }) {
  return (
    <span aria-hidden className="relative block w-[106px] h-[125px]">
      <svg viewBox="0 0 132 156" className="absolute inset-0 w-full h-full">
        <g transform="rotate(-6 60 80)">
          <rect x="22" y="8" width="80" height="142" rx="14" fill="#101B45" />
          <rect x="27" y="14" width="70" height="130" rx="9" fill="#DCE8FF" />
          <path d="M27 105h70v30a9 9 0 01-9 9H36a9 9 0 01-9-9z" fill="#C99B6B" />
          <ellipse cx="61" cy="110" rx="22" ry="4" fill="#000" opacity=".15" />
          <path d="M76 76h5a9 9 0 010 18h-6" fill="none" stroke="#fff" strokeWidth="5" />
          <path d="M45 68h32v32a10 10 0 01-10 10H55a10 10 0 01-10-10z" fill="#fff" />
          <ellipse cx="61" cy="68" rx="16" ry="4" fill="#8A5A34" />
          <path d="M54 60c-4-5 3-7 0-13M65 60c-4-5 3-7 0-13" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
          <g fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round">
            <path d="M36 54v-8h9M86 54v-8h-9M36 112v8h9M86 112v-8M86 120h-9" />
          </g>
          <rect x="49" y="17" width="26" height="6" rx="3" fill="#101B45" />
        </g>
      </svg>
      <span className="absolute -right-1 top-2 px-1.5 py-0.5 rounded-lg rounded-bl-sm bg-surface border border-ink/10 text-ink text-[9.5px] font-extrabold whitespace-nowrap">{word}</span>
      <span className="absolute -right-1 bottom-6 px-1.5 py-0.5 rounded-lg rounded-tl-sm grad-btn text-[9.5px] font-extrabold whitespace-nowrap">{phrase}</span>
    </span>
  );
}
