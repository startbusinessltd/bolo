// "Delete my account" sheet (moved from Profile to Settings): the server forgets this person first; only when it says
// yes is the phone wiped too. Hold-to-confirm, never a single tap.
import { Loader2, Trash2, UserX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Sheet, goToLogin } from '@/components/ui';
import { api, whyFailed } from '@/lib/api';
import { useStore } from '@/lib/store';
import { clearAccount } from '@/lib/sync';
import { useT } from '@/lib/i18n';
import { HoldButton } from './ProgressHold';

export function DeleteAccountSheet({ open, onClose, minor }: { open: boolean; onClose: () => void; minor: boolean }) {
  const navigate = useNavigate();
  const tl = useT();
  const [deleting, setDeleting] = useState(false);
  const [delError, setDelError] = useState('');
  useEffect(() => { if (open) setDelError(''); }, [open]);
  const deleteAccount = async () => {
    if (deleting) return;
    setDeleting(true); setDelError('');
    try {
      await api.deleteAccount();
      useStore.getState().reset(); clearAccount(); goToLogin(navigate);
    } catch (e) {
      setDelError(whyFailed(e) === 'offline' ? tl('profile.del.offline') : tl('profile.del.failed'));
      setDeleting(false);
    }
  };
  return (
    <Sheet open={open} onClose={() => { if (!deleting) onClose(); }} title={tl('profile.deleteAccount')}>
      <div className="flex flex-col gap-3 pb-1">
        <h2 className="font-display font-extrabold text-[22px] leading-tight">{tl('profile.del.title')}</h2>
        <div>
          <div className="text-[13px] font-semibold text-muted mb-1.5">{tl('profile.del.forGood')}</div>
          <ul className="flex flex-col gap-1.5 text-[14px] text-ink">
            {[tl('profile.del.account'), tl('profile.del.xp'), ...(minor ? [] : [tl('profile.del.board')]), tl('profile.del.blocked'), tl('profile.del.phone')].map((t) => (
              <li key={t} className="flex items-start gap-2"><Trash2 size={15} className="text-rose shrink-0 mt-[3px]" aria-hidden /><span>{t}</span></li>
            ))}
          </ul>
        </div>
        <p className="text-[13px] text-muted leading-snug">{tl('profile.del.note')}</p>
        {delError && <p role="alert" className="text-[13px] text-rose leading-snug">{delError}</p>}
        <div className={deleting ? 'pointer-events-none opacity-60' : ''}>
          <HoldButton icon={deleting ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <UserX size={18} />} hint={tl('profile.holdHint')} holdingHint={tl('profile.holdKeep')} onConfirm={() => void deleteAccount()}>{deleting ? tl('profile.del.deleting') : tl('profile.del.hold')}</HoldButton>
        </div>
        <Button variant="ghost" className="!min-h-[48px]" disabled={deleting} onClick={onClose}>{tl('profile.del.cancel')}</Button>
      </div>
    </Sheet>
  );
}
