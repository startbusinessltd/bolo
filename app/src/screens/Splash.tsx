import { motion } from 'framer-motion';
import { AudioLines } from 'lucide-react';
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { BrandLine } from '@/components/BrandLine';
import { IconBadge, Screen } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { useStore } from '@/lib/store';

const ease = [0.22, 1, 0.36, 1] as const;

export default function Splash() {
  const navigate = useNavigate();
  const t = useT();
  useEffect(() => {
    const timer = window.setTimeout(() => { const st = useStore.getState(); navigate(st.onboarded ? (st.token ? '/home' : '/login') : st.token && st.onboardAt ? st.onboardAt : '/welcome', { replace: true }); }, 1800);
    return () => clearTimeout(timer);
  }, [navigate]);

  return (
    <Screen scroll={false} footer={<BrandLine />}>
      <div className="h-full flex flex-col items-center justify-center text-center pb-10">
        <motion.div initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.5, ease }}>
          <IconBadge size={64}><AudioLines size={28} strokeWidth={2.4} /></IconBadge>
        </motion.div>
        <motion.h1 initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2, duration: 0.45, ease }} className="font-display font-extrabold text-[48px] leading-none tracking-tight mt-5">
          Bolo<span className="text-cyan">.</span>{/* i18n-ok: brand name */}
        </motion.h1>
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.45, duration: 0.45 }} className="text-muted text-[15px] mt-3">
          {t('splashx.tagline')}
        </motion.p>
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5 }} className="w-24 h-1 rounded-full bg-ink/10 overflow-hidden mt-10" role="status" aria-label={t('splashx.loading')}>
          <motion.div className="h-full rounded-full bg-cyan" initial={{ width: '0%' }} animate={{ width: '100%' }} transition={{ delay: 0.5, duration: 1.2, ease: 'easeInOut' }} />
        </motion.div>
      </div>
    </Screen>
  );
}
