// A8 Help & FAQ: short answers to what learners ask most, in the app language, and a way to reach a person.
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, ChevronRight, ExternalLink, LifeBuoy, MessageSquareWarning, ScrollText } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Screen, item, stagger } from '@/components/ui';
import { LEGAL } from '@/lib/config';
import { haptic } from '@/lib/store';
import { useT, type Key } from '@/lib/i18n';

const FAQ = [1, 2, 3, 4, 5, 6, 7, 8] as const;

export default function Help() {
  const tl = useT();
  const [open, setOpen] = useState<number | null>(1);
  const navigate = useNavigate();
  return (
    <Screen back title={tl('help.title')}>
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-2.5 pt-2 pb-6" data-testid="help-faq">
        <motion.p variants={item} className="text-[14px] text-muted px-1">{tl('help.lead')}</motion.p>
        {FAQ.map((n) => {
          const on = open === n;
          return (
            <motion.div key={n} variants={item} className="glass rounded-[20px] overflow-hidden">
              <button onClick={() => { haptic(); setOpen(on ? null : n); }} aria-expanded={on} className="w-full min-h-[56px] px-4 py-3 flex items-center gap-3 text-left">
                <span className="flex-1 font-display font-extrabold text-[15px] leading-snug">{tl(`help.q${n}` as Key)}</span>
                <ChevronDown size={18} className={`text-dim shrink-0 transition-transform ${on ? 'rotate-180' : ''}`} aria-hidden />
              </button>
              <AnimatePresence initial={false}>
                {on && (
                  <motion.p initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="px-4 pb-3.5 text-[14px] leading-relaxed text-ink/85">
                    {tl(`help.a${n}` as Key)}
                  </motion.p>
                )}
              </AnimatePresence>
            </motion.div>
          );
        })}
        {([['/privacy-notice', ScrollText, 'notice.row', 'notice.rowSub', 'bg-mint/15 text-mint'], ['/grievance', MessageSquareWarning, 'grievance.row', 'grievance.rowSub', 'bg-rose/10 text-rose']] as const).map(([to, Icon, title, sub, tint]) => (
          <motion.button key={to} variants={item} type="button" onClick={() => { haptic(); navigate(to); }} className="mt-2 glass rounded-[20px] min-h-[64px] px-4 py-3 flex items-center gap-3 text-left" data-testid={`help-${to.slice(1)}`}>
            <span className={`w-10 h-10 rounded-full grid place-items-center shrink-0 ${tint}`}><Icon size={19} /></span>
            <span className="flex-1 min-w-0">
              <span className="block font-display font-extrabold text-[15px]">{tl(title)}</span>
              <span className="block text-[13px] text-muted">{tl(sub)}</span>
            </span>
            <ChevronRight size={18} className="text-dim shrink-0" aria-hidden />
          </motion.button>
        ))}
        <motion.a variants={item} href={LEGAL.support} target="_blank" rel="noopener noreferrer" className="mt-2 glass rounded-[20px] min-h-[64px] px-4 py-3 flex items-center gap-3">
          <span className="w-10 h-10 rounded-full bg-amber/15 text-amber grid place-items-center shrink-0"><LifeBuoy size={19} /></span>
          <span className="flex-1 min-w-0">
            <span className="block font-display font-extrabold text-[15px]">{tl('help.contact')}</span>
            <span className="block text-[13px] text-muted">{tl('help.contactSub')}</span>
          </span>
          <ExternalLink size={16} className="text-dim shrink-0" aria-hidden />
        </motion.a>
      </motion.div>
    </Screen>
  );
}
