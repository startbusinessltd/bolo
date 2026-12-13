/** @type {import('tailwindcss').Config} */
const v = (n) => `rgb(var(--${n}) / <alpha-value>)`;
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: v('bg'), surface: v('surface'), surface2: v('surface2'), line: v('line'),
        ink: v('ink'), muted: v('muted'), dim: v('dim'),
        cyan: v('cyan'), accent: v('cyan'), violet: v('violet'), mint: v('mint'), amber: v('amber'), rose: v('rose'),
      },
      fontFamily: { display: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'], sans: ['Inter', 'system-ui', 'sans-serif'] },
      spacing: { page: 'var(--page-x)', sec: 'var(--sec-gap)', card: 'var(--card-pad)', ctl: 'var(--ctl-gap)' },
      minHeight: { stage: 'var(--stage-card-min)' },
      height: { hero: 'var(--hero-h)', badge: 'var(--badge)', hdr: 'var(--hdr-h)' },
      width: { badge: 'var(--badge)' },
      borderRadius: { xl2: '20px', xl3: '28px' },
      boxShadow: { glow: '0 10px 30px rgb(var(--cyan) / 0.28)', glowv: '0 10px 30px rgb(var(--violet) / 0.25)' },
    },
  },
  plugins: [],
};
