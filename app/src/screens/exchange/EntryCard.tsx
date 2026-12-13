// The ONE entry point to the exchange: a card on the community (call) lobby. It is not drawn at all unless GET /api/features says exchange is on.
import { Handshake } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Card } from '@/components/ui';
import { useExchangeOn } from '@/lib/exchange-api';
import { useXT } from '@/lib/exchange/text';

export default function ExchangeEntryCard({ className = '' }: { className?: string }) {
  const x = useXT();
  const navigate = useNavigate();
  const on = useExchangeOn();
  if (!on) return null;
  return (
    <Card className={`!p-4 flex items-center gap-3 ${className}`} data-testid="exchange-entry" onClick={() => navigate('/exchange')}>
      <span className="w-11 h-11 rounded-[14px] bg-mint/15 text-mint grid place-items-center shrink-0"><Handshake size={22} aria-hidden /></span>
      <span className="flex-1 min-w-0">
        <span className="block font-display font-extrabold text-[16px] leading-tight">{x('xch.home.entry')}</span>
        <span className="block text-[13px] text-muted leading-snug mt-0.5">{x('xch.home.entrySub')}</span>
      </span>
    </Card>
  );
}
