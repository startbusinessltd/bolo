import { motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion';
import { AlarmClock, ChevronUp, Clock, Languages, MessageCircle, Phone, PhoneOff } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Orb } from '@/components/Orb';
import { Pill, Screen, Title, item, spring, stagger } from '@/components/ui';
import { companionById, langByCode } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';

function slotLabel(h: number) { return h < 12 ? 'Morning warm-up' : h < 17 ? 'Lunch break' : 'Night reflection'; }

export default function IncomingCall() {
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  const companion = companionById(useStore((s) => s.companionId));
  const learnLang = useStore((s) => s.learnLang);
  const minutes = useStore((s) => s.intensity);
  const name = useStore((s) => s.name);
  const done = useRef(false);

  const { slot, topic } = useMemo(() => {
    const now = new Date();
    return { slot: slotLabel(now.getHours()), topic: companion.topics[(now.getDate() + now.getHours()) % companion.topics.length] };
  }, [companion]);

  useEffect(() => { haptic([200, 100, 200]); }, []);

  const answer = () => { if (done.current) return; done.current = true; haptic(30); navigate('/live?topic=' + encodeURIComponent(topic), { replace: true }); };
  const y = useMotionValue(0);
  const hint = useTransform(y, [-90, 0], [0, 1]);
  const grow = useTransform(y, [-110, 0], [1.12, 1]);

  return (
    <Screen scroll={false} className="overflow-hidden bg-bg">
      <motion.div variants={stagger} initial="hidden" animate="show" className="h-full flex flex-col items-center text-center pb-[max(24px,env(safe-area-inset-bottom))]">
        <motion.div variants={item} className="pt-6">
          <Title lead={slot}>{companion.name} is <em>calling</em></Title>
        </motion.div>
        <motion.p variants={item} className="text-[15px] text-muted mt-2 max-w-[280px]">{name ? `${name}, let's` : "Let's"} talk about <span className="text-ink font-semibold">{topic.toLowerCase()}</span></motion.p>

        <motion.div variants={item} className="relative flex-1 min-h-0 w-full grid place-items-center">
          {/* the one calm pulse on this screen */}
          {!reduce && [0, 1].map((i) => (
            <motion.span key={i} aria-hidden className="absolute rounded-full border border-cyan/50" style={{ width: 168, height: 168 }}
              animate={{ scale: [1, 1.9], opacity: [0.5, 0] }} transition={{ duration: 3, delay: i * 1.5, repeat: Infinity, ease: 'easeOut' }} />
          ))}
          <Orb size={168} image={companion.image} state="idle">{companion.name[0]}</Orb>
        </motion.div>

        <motion.div variants={item} className="flex flex-wrap justify-center gap-2 mb-8">
          {[{ Icon: MessageCircle, t: topic }, { Icon: Clock, t: `${minutes} min` }, { Icon: Languages, t: langByCode(learnLang).name }].map(({ Icon, t }) => (
            <Pill key={t} icon={<Icon size={14} className="text-cyan" aria-hidden />}>{t}</Pill>
          ))}
        </motion.div>

        <motion.div variants={item} className="w-full flex items-end justify-between px-3">
          <div className="flex flex-col items-center gap-2 w-[84px]">
            <motion.button aria-label="Snooze, call me in 15 minutes" whileTap={{ scale: 0.9 }} transition={spring} onClick={() => { haptic(); navigate('/home', { replace: true }); }} className="w-14 h-14 rounded-full grid place-items-center border border-ink/25 text-ink"><AlarmClock size={22} /></motion.button>
            <span className="text-[12px] text-muted">In 15 min</span>
          </div>

          <div className="flex flex-col items-center gap-2">
            <motion.div style={{ opacity: hint }} className="text-muted" aria-hidden><ChevronUp size={20} /></motion.div>
            <motion.button aria-label={`Answer ${companion.name}. Tap or swipe up`} onClick={answer}
              drag="y" dragConstraints={{ top: -120, bottom: 0 }} dragElastic={0.1} dragSnapToOrigin style={{ y, scale: grow, touchAction: 'none' }}
              onDragEnd={(_, info) => { if (info.offset.y < -70 || info.velocity.y < -500) answer(); }}
              className="relative w-[88px] h-[88px] rounded-full grid place-items-center bg-mint text-bg">
              <Phone size={32} fill="currentColor" />
            </motion.button>
            <span className="text-[12px] text-muted">Tap or swipe up</span>
          </div>

          <div className="flex flex-col items-center gap-2 w-[84px]">
            <motion.button aria-label="Decline call" whileTap={{ scale: 0.9 }} transition={spring} onClick={() => { haptic(); navigate('/home', { replace: true }); }} className="w-14 h-14 rounded-full grid place-items-center bg-rose text-white"><PhoneOff size={22} /></motion.button>
            <span className="text-[12px] text-muted">Decline</span>
          </div>
        </motion.div>
      </motion.div>
    </Screen>
  );
}
