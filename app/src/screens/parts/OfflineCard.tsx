// FEAT-022 Part 5: the "Save for offline" card on the path (/learn), and the offline banner above it.
// Shows the size first, then Save -> a progress bar with Stop -> "Saved for offline ✓" with "Remove offline lessons".
// A refusal (not enough space, over the 40 MB cap, no connection) is said in plain words. Taps only, 56 px targets.
// The download itself lives in lib/offline.ts, so it goes on (and is shown again) when this screen is left and opened.
import { CloudDownload, CloudOff, Square, Trash2, WifiOff } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Bar } from '@/components/ui';
import { fmtNum, useT } from '@/lib/i18n';
import { cancelOffline, estimateBytes, offlineState, offlineSubscribe, OFFLINE_LESSONS, refreshOffline, removeOffline, saveOffline } from '@/lib/offline';
import { haptic } from '@/lib/store';

const mb = (lang: string, bytes: number) => fmtNum(lang, Math.max(0.1, Math.round(bytes / 1024 / 102.4) / 10));

/** true while the phone says it has no connection */
function useOnline() {
  const [on, setOn] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const up = () => setOn(true); const down = () => setOn(false);
    window.addEventListener('online', up); window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);
  return on;
}

export default function OfflineCard() {
  const t = useT();
  const online = useOnline();
  const st = useSyncExternalStore(offlineSubscribe, offlineState);
  const [size, setSize] = useState<number | null>(null);   // null until counted: no made-up size is shown
  useEffect(() => { refreshOffline(); void estimateBytes().then(setSize); }, []);
  useEffect(() => { if (!st.running) void estimateBytes().then(setSize); }, [st.running, st.saved]);

  const pct = st.total ? Math.min(100, Math.round((st.done / st.total) * 100)) : 0;
  const btn = 'min-h-[56px] px-5 rounded-full font-display font-bold text-[16px] inline-flex items-center justify-center gap-2 shrink-0';
  const save = () => { haptic(); void saveOffline(); };

  return (
    <>
      {!online && (
        <div role="status" data-offline-banner className="rounded-[22px] p-3 flex items-center gap-3 bg-amber/15 text-ink hairline">
          <span aria-hidden className="w-10 h-10 rounded-full grid place-items-center bg-amber/20 text-amber shrink-0"><WifiOff size={20} /></span>
          <p className="flex-1 min-w-0 text-[16px] font-display font-bold leading-snug">{t('offline.banner')}</p>
        </div>
      )}

      <section data-offline-card data-offline-state={st.running ? 'saving' : st.saved ? 'saved' : st.error ? 'error' : 'idle'} data-offline-error={st.error ?? ''}
        aria-label={t('offline.title')} className="glass rounded-[26px] p-3.5 flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <span aria-hidden className={`w-11 h-11 rounded-full grid place-items-center shrink-0 ${st.saved ? 'bg-mint/15 text-mint' : 'bg-cyan/10 text-cyan'}`}>
            {st.saved ? <CloudDownload size={21} /> : online ? <CloudDownload size={21} /> : <CloudOff size={21} />}
          </span>
          <div className="flex-1 min-w-0">
            <div className="font-display font-extrabold text-[17px] leading-tight">{st.saved && !st.running ? t('offline.saved') : t('offline.title')}</div>
            <div className="text-[14px] text-muted leading-snug min-h-[20px]" data-offline-size={st.saved ? st.saved.bytes : size ?? 0}>
              {st.saved && !st.running ? t('offline.savedSub', { n: st.saved.lessons.length || OFFLINE_LESSONS.length, mb: mb(t.lang, st.saved.bytes) }) : size !== null ? t('offline.sub', { mb: mb(t.lang, size) }) : ''}
            </div>
          </div>
        </div>

        {st.running && (
          <div className="flex items-center gap-3">
            <div className="flex-1 min-w-0" data-offline-pct={pct}>
              <div className="text-[14px] font-bold tabular-nums mb-1.5">{t('offline.saving', { p: pct })}</div>
              <Bar value={pct} color="rgb(var(--mint))" className="!h-3" />
            </div>
            <button type="button" data-act="offline-cancel" onClick={() => { haptic(); cancelOffline(); }} className={`${btn} bg-ink/5 hairline`}>
              <Square size={16} aria-hidden />{t('offline.cancel')}
            </button>
          </div>
        )}

        {!st.running && st.error && <p role="alert" data-offline-msg className="text-[15px] text-rose leading-snug">{t(`offline.err.${st.error}`)}</p>}

        {!st.running && (
          st.saved
            ? <button type="button" data-act="offline-remove" onClick={() => { haptic(); void removeOffline(); }} className={`${btn} w-full bg-ink/5 hairline`}>
                <Trash2 size={18} aria-hidden />{t('offline.remove')}
              </button>
            : <button type="button" data-act="offline-save" onClick={save} className={`${btn} w-full grad-btn lip`}>
                <CloudDownload size={18} aria-hidden />{t('offline.save')}
              </button>
        )}
      </section>
    </>
  );
}
