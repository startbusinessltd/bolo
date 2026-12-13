// Entry points for the camera that other screens can mount (M7 journey screens own those screens; this is only a component):
//   <VisionDayButton />   a small "Scan something near you" button for a day card that has an optional vision task. It shows only when the
//                         server has Smart Vision on AND a provider ready, so it never leads to a dead end. Not shown on Home.
import { Camera } from 'lucide-react';
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui';
import { useVisionFlag } from '@/lib/vision/api';
import { useVT } from '@/lib/vision/text';

export function VisionDayButton({ className = '' }: { className?: string }) {
  const v = useVT();
  const navigate = useNavigate();
  const flag = useVisionFlag();
  useEffect(() => { void flag.load(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!flag.on || flag.provider !== 'ready') return null;
  return (
    <div className={className} data-vision="day-entry">
      <Button variant="soft" icon={<Camera size={18} />} onClick={() => navigate('/camera')}>{v('vision.dayButton')}</Button>
      <p className="mt-1.5 text-[12.5px] text-muted text-center">{v('vision.dayHint')}</p>
    </div>
  );
}
