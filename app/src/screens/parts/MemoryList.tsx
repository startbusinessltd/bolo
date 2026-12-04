// FEAT-022 Part 4: the body of Profile's "Kai remembers" sheet. Shows the account's list from the server (GET /api/memory),
// so facts kept only on the server (moved from another phone, or summaries) can be seen and forgotten too. Forget = by the
// server's id; "Forget everything" needs a second tap. Offline, server memory off or an old server: the phone's own list,
// as before. The phone list follows every change, so a forgotten fact also leaves this phone.
import { Brain, Loader2, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, EmptyState, IconButton } from '@/components/ui';
import { api, type MemoryFact } from '@/lib/api';
import { useStore } from '@/lib/store';
import { useT } from '@/lib/i18n';

type View = { kind: 'loading' } | { kind: 'server'; facts: MemoryFact[] } | { kind: 'phone' };

export function MemoryList({ name }: { name: string }) {
  const tl = useT();
  const s = useStore();
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [busy, setBusy] = useState('');
  const [sure, setSure] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    api.memory().then((r) => { if (live) setView(r.on ? { kind: 'server', facts: r.facts } : { kind: 'phone' }); })
      .catch(() => { if (live) setView({ kind: 'phone' }); });
    return () => { live = false; };
  }, []);

  /** Removes the same text from the phone's list without queueing a second server call (the server already forgot it). */
  const dropLocal = (texts: string[]) => {
    const st = useStore.getState();
    const gone = new Set(texts);
    st.set({ memory: st.memory.filter((m) => !gone.has(m)), forgotten: [...st.forgotten.filter((m) => !gone.has(m)), ...texts].slice(-50) });
  };

  const forgetOne = async (f: MemoryFact) => {
    setBusy(f.id); setFailed(false);
    try {
      await api.forgetMemoryId(f.id);
      dropLocal([f.text]);
      setView((v) => (v.kind === 'server' ? { kind: 'server', facts: v.facts.filter((x) => x.id !== f.id) } : v));
    } catch { setFailed(true); }
    setBusy('');
  };
  const forgetAll = async () => {
    if (!sure) { setSure(true); return; }
    setBusy('all'); setFailed(false); setSure(false);
    try {
      await api.forgetAllMemory();
      dropLocal([...(view.kind === 'server' ? view.facts.map((f) => f.text) : []), ...useStore.getState().memory]);
      setView({ kind: 'server', facts: [] });
    } catch { setFailed(true); }
    setBusy('');
  };

  if (view.kind === 'loading') return <p className="flex items-center gap-2 text-[14px] text-muted py-4" role="status"><Loader2 size={16} className="animate-spin" aria-hidden />{tl('memory.loading', { name })}</p>;

  const rows = view.kind === 'server' ? view.facts.map((f) => ({ key: f.id, text: f.text, forget: () => void forgetOne(f) }))
    : s.memory.map((m, i) => ({ key: m, text: m, forget: () => s.removeMemory(i) }));
  if (!rows.length) return <EmptyState icon={<Brain size={26} />} title={tl('profile.memEmpty', { name })} />;
  return (
    <div className="pb-2" data-memory-list={view.kind}>
      {view.kind === 'phone' && <p className="text-[13px] text-muted mb-2">{tl('memory.phoneOnly')}</p>}
      <ul className="flex flex-col gap-2">
        {rows.map((r) => (
          <li key={r.key} className="flex items-center gap-3 rounded-[16px] bg-surface2 pl-4 pr-2 py-2">
            <span className="flex-1 min-w-0 text-[14px]">{r.text}</span>
            <IconButton label={tl('profile.memForget', { m: r.text })} onClick={() => { if (!busy) r.forget(); }}>{busy === r.key ? <Loader2 size={18} className="animate-spin" /> : <Trash2 size={18} />}</IconButton>
          </li>
        ))}
      </ul>
      {failed && <p className="text-[13px] text-rose mt-2" role="alert">{tl('memory.failed')}</p>}
      {view.kind === 'server' && (
        <Button variant="ghost" className="mt-3" disabled={!!busy} onClick={() => void forgetAll()} data-forget-all>
          {sure ? tl('memory.forgetAllSure') : tl('memory.forgetAll')}
        </Button>
      )}
    </div>
  );
}
