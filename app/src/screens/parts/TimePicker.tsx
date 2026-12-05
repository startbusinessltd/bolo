import { useRef, useState } from 'react';
import { haptic } from '@/lib/store';

const SIZE = 264;                 // dial size in px
const R = SIZE / 2;
const NUM_R = R - 30;             // radius the numbers sit on

/**
 * Bolo's own clock-dial time picker: big "HH : MM" boxes, AM/PM, and a round dial to tap or drag (no typing).
 * Pick the hour, it moves on to the minutes by itself. value / onDone use "HH:MM" (24 h).
 */
export function TimePicker({ value, labels, onDone, onCancel }: {
  value: string;
  labels: { am: string; pm: string; hour: string; minute: string; done: string; cancel: string };
  onDone: (t: string) => void;
  onCancel: () => void;
}) {
  const [h0, m0] = value.split(':').map(Number);
  const [pm, setPm] = useState((h0 || 0) >= 12);
  const [hour, setHour] = useState(((h0 || 0) + 11) % 12 + 1);      // 1-12
  const [min, setMin] = useState((m0 || 0) % 60);
  const [mode, setMode] = useState<'h' | 'm'>('h');
  const dial = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const h24 = (hour % 12) + (pm ? 12 : 0);
  const out = `${String(h24).padStart(2, '0')}:${String(min).padStart(2, '0')}`;

  const pick = (e: React.PointerEvent, end: boolean) => {
    const box = dial.current?.getBoundingClientRect(); if (!box) return;
    const dx = e.clientX - (box.left + R); const dy = e.clientY - (box.top + R);
    const deg = (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360;
    if (mode === 'h') { const v = Math.round(deg / 30) % 12 || 12; if (v !== hour) { haptic(); setHour(v); } if (end) setMode('m'); }
    else { const v = Math.round(deg / 6) % 60; if (v !== min) { if (v % 5 === 0) haptic(); setMin(v); } }
  };

  const nums = mode === 'h' ? [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] : [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
  const sel = mode === 'h' ? hour % 12 : min;                       // position of the hand, in steps
  const handDeg = mode === 'h' ? sel * 30 : sel * 6;
  const knobOnNumber = mode === 'h' || min % 5 === 0;
  const kx = R + NUM_R * Math.sin(handDeg * Math.PI / 180); const ky = R - NUM_R * Math.cos(handDeg * Math.PI / 180);

  const box = (on: boolean) => `w-[92px] h-[76px] rounded-[16px] grid place-items-center font-display font-extrabold text-[46px] tabular-nums transition-colors ${on ? 'grad-btn text-white' : 'bg-ink/5 text-ink'}`;
  const ampm = (on: boolean) => `min-w-[64px] h-[36px] px-3 rounded-[12px] border-2 font-display font-extrabold text-[14px] transition-colors ${on ? 'bg-cyan/15 border-cyan text-cyan' : 'border-ink/15 text-muted'}`;

  return (
    <div className="flex flex-col items-center gap-5 pb-2" data-testid="time-picker">
      <div className="flex items-center gap-2" aria-live="polite">
        <button aria-label={labels.hour} aria-pressed={mode === 'h'} onClick={() => { haptic(); setMode('h'); }} className={box(mode === 'h')}>{String(hour).padStart(2, '0')}</button>
        <span className="font-display font-extrabold text-[40px] text-ink">:</span>
        <button aria-label={labels.minute} aria-pressed={mode === 'm'} onClick={() => { haptic(); setMode('m'); }} className={box(mode === 'm')}>{String(min).padStart(2, '0')}</button>
        <div className="flex flex-col gap-1.5 ml-2" role="radiogroup">
          <button role="radio" aria-checked={!pm} onClick={() => { haptic(); setPm(false); }} className={ampm(!pm)}>{labels.am}</button>
          <button role="radio" aria-checked={pm} onClick={() => { haptic(); setPm(true); }} className={ampm(pm)}>{labels.pm}</button>
        </div>
      </div>

      <div ref={dial} role="slider" aria-label={mode === 'h' ? labels.hour : labels.minute} aria-valuenow={mode === 'h' ? hour : min}
        className="relative rounded-full bg-ink/5 touch-none select-none cursor-pointer" style={{ width: SIZE, height: SIZE }}
        onPointerDown={(e) => { dragging.current = true; (e.target as Element).setPointerCapture?.(e.pointerId); pick(e, false); }}
        onPointerMove={(e) => { if (dragging.current) pick(e, false); }}
        onPointerUp={(e) => { if (dragging.current) { dragging.current = false; pick(e, true); } }}
        onPointerCancel={() => { dragging.current = false; }}>
        {/* hand */}
        <svg className="absolute inset-0 pointer-events-none" width={SIZE} height={SIZE}>
          <line x1={R} y1={R} x2={kx} y2={ky} strokeWidth={2.5} className="stroke-cyan" />
          <circle cx={R} cy={R} r={5} className="fill-cyan" />
          <circle cx={kx} cy={ky} r={knobOnNumber ? 22 : 6} className="fill-cyan" opacity={knobOnNumber ? 0.95 : 1} />
        </svg>
        {nums.map((n, i) => {
          const a = i * 30 * Math.PI / 180; const x = R + NUM_R * Math.sin(a); const y = R - NUM_R * Math.cos(a);
          const on = mode === 'h' ? n === hour : n === min;
          return (
            <span key={n} className={`absolute w-11 h-11 -ml-[22px] -mt-[22px] grid place-items-center font-display font-extrabold text-[17px] tabular-nums pointer-events-none ${on ? 'text-white' : 'text-ink'}`}
              style={{ left: x, top: y }}>{mode === 'm' ? String(n).padStart(2, '0') : n}</span>
          );
        })}
      </div>

      <div className="w-full flex justify-end gap-2">
        <button onClick={() => { haptic(); onCancel(); }} className="min-h-[48px] px-5 rounded-[14px] font-display font-extrabold text-[16px] text-muted">{labels.cancel}</button>
        <button onClick={() => { haptic(20); onDone(out); }} className="min-h-[48px] px-6 rounded-[14px] grad-btn lip text-white font-display font-extrabold text-[16px]">{labels.done}</button>
      </div>
    </div>
  );
}
