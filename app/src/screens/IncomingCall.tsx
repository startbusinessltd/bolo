import { motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion';
import { AlarmClock, ChevronUp, Phone, PhoneOff, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Img, Screen, item, spring, stagger } from '@/components/ui';
import { companionById, langByCode } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';
import { snoozeReminder } from '@/lib/notify';

function slotLabel(h: number) { return h < 12 ? 'Morning warm-up' : h < 17 ? 'Lunch break' : 'Night reflection'; }
/** Opened from a reminder (`/call?slot=morning`): name that slot, even if the learner taps it a little later. */
const SLOT_LABEL: Record<string, string> = { morning: 'Morning warm-up', lunch: 'Lunch break', night: 'Night reflection' };

// The call screen is always dark (a photo with a deep scrim), like a phone's own call screen, in both themes.
const DEEP = '8 14 34';

export default function IncomingCall() {
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  const companion = companionById(useStore((s) => s.companionId));
  const learnLang = useStore((s) => s.learnLang);
  const minutes = useStore((s) => s.intensity);
  const name = useStore((s) => s.name);
  const done = useRef(false);
  const [params] = useSearchParams();
  const fromSlot = params.get('slot') ?? '';

  const { slot, topic } = useMemo(() => {
    const now = new Date();
    return { slot: SLOT_LABEL[fromSlot] ?? slotLabel(now.getHours()), topic: companion.topics[(now.getDate() + now.getHours()) % companion.topics.length] };
  }, [companion, fromSlot]);

  useEffect(() => { haptic([200, 100, 200]); }, []);

  const answer = () => { if (done.current) return; done.current = true; haptic(30); navigate('/live?topic=' + encodeURIComponent(topic), { replace: true }); };
  const y = useMotionValue(0);
  const hint = useTransform(y, [-90, 0], [0, 1]);
  const grow = useTransform(y, [-110, 0], [1.12, 1]);

  return (
    <Screen scroll={false} pad={false} className="overflow-hidden text-white" >
      <div aria-hidden className="absolute inset-0 -z-10" style={{ background: `rgb(${DEEP})` }}>
        <div className="absolute inset-x-0 top-0 h-[70%] grid place-items-center font-display font-extrabold text-[160px] text-white/10 bg-cyan/30">{companion.name[0]}</div>
        <Img src={companion.image} className="absolute inset-x-0 top-0 w-full h-[70%] object-cover object-[50%_20%]" />
        <div className="absolute inset-0" style={{ background: `linear-gradient(180deg, rgb(${DEEP} / 0.55) 0%, rgb(${DEEP} / 0) 22%, rgb(${DEEP} / 0.35) 45%, rgb(${DEEP}) 68%, rgb(${DEEP}) 100%)` }} />
      </div>

      <motion.div variants={stagger} initial="hidden" animate="show" className="h-full flex flex-col items-center text-center px-7 pb-[max(36px,env(safe-area-inset-bottom))]">
        <motion.span variants={item} className="mt-2 inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-black/40 text-[12px] font-extrabold tracking-[0.06em] uppercase">
          <Sparkles size={14} aria-hidden />Bolo · {slot} · {minutes} min
        </motion.span>

        <div className="flex-1" />

        <motion.div variants={item} className="flex flex-col items-center gap-2 mb-6 w-full">
          <h1 className="font-display font-extrabold text-[42px] leading-none tracking-tight">{companion.name}</h1>
          <p className="text-[15px] font-bold text-white/80">is calling you…</p>
          <p className="mt-2 w-full px-4 py-3 rounded-[18px] bg-white/15 text-[15px] font-semibold leading-snug">
            {name ? `${name}, let's` : "Let's"} talk about {topic.toLowerCase()} in {langByCode(learnLang).name}.
          </p>
        </motion.div>

        <motion.div variants={item} style={{ opacity: hint }} className="flex flex-col items-center gap-0.5 mb-5 text-[12px] font-bold text-white/85" aria-hidden>
          <motion.span animate={reduce ? undefined : { y: [0, -6, 0] }} transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}><ChevronUp size={22} /></motion.span>
          Swipe up to answer
        </motion.div>

        <motion.div variants={item} className="w-full flex items-end justify-between">
          <div className="flex flex-col items-center gap-2 w-[84px]">
            <motion.button aria-label="Decline call" whileTap={{ scale: 0.92 }} transition={spring} onClick={() => { haptic(); navigate('/home', { replace: true }); }} className="btn-coral w-[72px] h-[72px] rounded-full grid place-items-center"><PhoneOff size={26} /></motion.button>
            <span className="text-[13px] font-bold">Decline</span>
          </div>

          <div className="flex flex-col items-center gap-2 w-[84px]">
            <motion.button aria-label="Snooze, call me in 15 minutes" whileTap={{ scale: 0.9 }} transition={spring} onClick={() => { haptic(); void snoozeReminder(companion.name, 15); navigate('/home', { replace: true }); }} className="w-[58px] h-[58px] rounded-full grid place-items-center bg-white/15"><AlarmClock size={24} /></motion.button>
            <span className="text-[13px] font-bold">15 min</span>
          </div>

          <div className="flex flex-col items-center gap-2 w-[84px]">
            <div className="relative grid place-items-center">
              {!reduce && <motion.span aria-hidden className="absolute inset-0 rounded-full bg-mint/50" animate={{ scale: [1, 1.6], opacity: [0.6, 0] }} transition={{ duration: 1.4, repeat: Infinity, ease: 'easeOut' }} />}
              <motion.button aria-label={`Answer ${companion.name}. Tap or swipe up`} onClick={answer}
                drag="y" dragConstraints={{ top: -120, bottom: 0 }} dragElastic={0.1} dragSnapToOrigin style={{ y, scale: grow, touchAction: 'none' }}
                onDragEnd={(_, info) => { if (info.offset.y < -70 || info.velocity.y < -500) answer(); }}
                className="relative btn-mint w-[72px] h-[72px] rounded-full grid place-items-center">
                <Phone size={28} fill="currentColor" />
              </motion.button>
            </div>
            <span className="text-[13px] font-bold">Answer</span>
          </div>
        </motion.div>
      </motion.div>
    </Screen>
  );
}
