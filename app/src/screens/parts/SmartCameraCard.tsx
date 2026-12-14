// The featured Smart Camera card on Home. It only opens the existing /camera flow, and exists only when the server has the
// camera on (same rule as the Explore tile). The picture is a drawing: no numbers, no photos of the learner.
import { motion } from 'framer-motion';
import { ArrowRight, Camera } from 'lucide-react';
import { useEffect } from 'react';
import { spring } from '@/components/ui';
import { useVisionFlag } from '@/lib/vision/api';
import { useVT } from '@/lib/vision/text';
import { CameraPhoneArt } from './HomeArt';

export function SmartCameraCard({ onOpen }: { onOpen: () => void }) {
  const v = useVT();
  const on = useVisionFlag((s) => s.on);
  useEffect(() => { void useVisionFlag.getState().load(); }, []);
  if (!on) return null;
  return (
    <motion.button whileTap={{ scale: 0.98 }} transition={spring} onClick={onOpen} data-testid="home-camera"
      aria-label={`${v('vision.home.title')}. ${v('vision.home.tagline')} ${v('vision.home.cta')}`}
      className="relative overflow-hidden w-full rounded-2xl pl-3.5 pr-2 py-2 flex items-center gap-1 text-left border-2 border-[#F5B83D] bg-cyan/[0.09]">
      <span aria-hidden className="absolute -right-8 -top-6 w-40 h-40 rounded-full bg-cyan/[0.16]" />
      <span className="flex-1 min-w-0">
        <span className="block font-display font-extrabold text-[17px] leading-tight tracking-tight">{v('vision.home.title')}</span>
        <span className="block text-[11.5px] font-extrabold text-cyan leading-snug">{v('vision.home.tagline')}</span>
        <span className="block mt-0.5 text-[11px] text-muted leading-snug">{v('vision.home.desc')}</span>
        <span className="mt-1.5 inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-full grad-btn font-display font-extrabold text-[12.5px]">
          <Camera size={15} strokeWidth={2.4} aria-hidden />{v('vision.home.cta')}<ArrowRight size={14} strokeWidth={2.8} aria-hidden />
        </span>
      </span>
      <span className="relative shrink-0"><CameraPhoneArt word={v('vision.home.word')} phrase={v('vision.home.phrase')} /></span>
    </motion.button>
  );
}
