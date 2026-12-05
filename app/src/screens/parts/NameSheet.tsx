// The first time the Connect tab is opened: Bolo already picked a short public name and an animal avatar.
// One tap keeps them; "Change" offers ready names, a name from the learner's own first name (adults only), a nickname
// said out loud, and the avatars. No typing anywhere. The server checks every name again on save.
import { motion } from 'framer-motion';
import { Mic, RefreshCw, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, Chip, Sheet } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { AVATARS } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';
import { ensureMic, listenOnce, stopListening } from '@/lib/voice';
import type { Key, Params } from '@/lib/i18n';
import { Avatar } from './IdentityParts';

const WORDS = ['Tiger', 'Panda', 'Mango', 'Lotus', 'Kite', 'Owl', 'Lion', 'Wave', 'Star', 'Comet', 'River', 'Spark', 'Sunny', 'Lucky'];
const offline = () => Array.from({ length: 6 }, () => `${WORDS[Math.floor(Math.random() * WORDS.length)]}${1 + Math.floor(Math.random() * 999)}`);
/** "mujhe Tiger bulao" / "call me tiger" -> "tiger": the word that is not a filler. */
function nickOf(said: string): string {
  const skip = new Set(['mujhe', 'mujhko', 'mera', 'naam', 'nam', 'bulao', 'bulaiye', 'call', 'me', 'my', 'name', 'is', 'i', 'am', 'hai', 'please', 'se', 'ko']);
  return said.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).find((w) => w.length >= 2 && !skip.has(w)) ?? '';
}

export function NameSheet({ open, onClose, grown, tm }: { open: boolean; onClose: () => void; grown: boolean; tm: (k: Key, p?: Params) => string }) {
  const set = useStore((s) => s.set);
  const [view, setView] = useState<'confirm' | 'change'>('confirm');
  const [names, setNames] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [own, setOwn] = useState('');                      // a name from the learner's own first name, when asked for
  const [avatar, setAvatar] = useState(() => useStore.getState().avatar || AVATARS[Math.floor(Math.random() * AVATARS.length)].id);
  const [mic, setMic] = useState<'idle' | 'listening' | 'thinking'>('idle');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; stopListening(false); }; }, []);

  const load = async () => {
    const got = await api.suggestUsernames();
    if (!alive.current) return;
    const list = got.length ? got : offline();
    setNames(list); setName((n) => n || list[0]);
  };
  useEffect(() => { if (open) { setView('confirm'); setNote(''); void load(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const useOwn = async () => {
    haptic();
    const got = await api.suggestUsernames({ own: true });
    if (!alive.current) return;
    if (got[0]) { setOwn(got[0]); setName(got[0]); setNote(''); } else setNote(tm('name.ownNone'));
  };
  const sayNick = async () => {
    if (mic === 'listening') { stopListening(true); return; }
    if (mic === 'thinking') return;
    if (!(await ensureMic())) { setNote(tm('name.micOff')); return; }
    setMic('listening'); setNote('');
    const r = await listenOnce({ noSpeechMs: 5000, maxMs: 5000 });
    if (!alive.current) return;
    if (!r.blob) { setMic('idle'); setNote(tm('name.missed')); return; }
    setMic('thinking');
    const said = await api.stt(r.blob, 'en');
    const nick = nickOf(said);
    const got = nick ? await api.suggestUsernames({ base: nick }) : [];
    if (!alive.current) return;
    setMic('idle');
    if (got.length) { setNames((l) => [...got.slice(0, 2), ...l.filter((x) => !got.includes(x))].slice(0, 8)); setName(got[0]); setOwn(''); }
    else setNote(tm('name.missed'));
  };

  const save = async () => {
    if (saving || !name) return;
    setSaving(true); setNote('');
    try {
      await api.saveMe({ username: name, avatar, ...(name === own ? { ownName: true } : {}) });
      set({ username: name, avatar, needsUsername: false });
      if (alive.current) onClose();
    } catch (e) {
      if (!alive.current) return;
      const code = e instanceof ApiError ? e.code : '';
      setNote(tm(code === 'USERNAME_TAKEN' ? 'name.taken' : code === 'BAD_USERNAME' ? 'name.bad' : 'name.offline'));
      if (code === 'USERNAME_TAKEN' || code === 'BAD_USERNAME') { setName(''); setView('change'); void load(); }
    } finally { if (alive.current) setSaving(false); }
  };

  return (
    <Sheet open={open} onClose={onClose} title={view === 'change' ? tm('name.changeTitle') : undefined}>
      {view === 'confirm' ? (
        <div className="flex flex-col items-center text-center gap-3 pb-2" data-testid="name-confirm">
          <motion.div initial={{ scale: 0.8 }} animate={{ scale: 1 }}><Avatar id={avatar} name={name} size={88} ring /></motion.div>
          <div className="font-display font-extrabold text-[30px] text-ink tracking-tight">{name || '…'}</div>
          <p className="text-[14px] text-muted max-w-[290px] leading-relaxed">{tm('name.why')}</p>
          {note && <p role="status" className="text-[13px] text-amber">{note}</p>}
          <Button disabled={!name || saving} onClick={() => void save()}>{tm('name.keep')}</Button>
          <button onClick={() => { haptic(); setView('change'); }} className="min-h-[44px] px-4 text-[15px] font-semibold text-cyan">{tm('name.change')}</button>
        </div>
      ) : (
        <div className="flex flex-col gap-4 pb-2" data-testid="name-change">
          <div className="flex items-center gap-3">
            <Avatar id={avatar} name={name} size={56} ring />
            <div className="font-display font-extrabold text-[24px] text-ink">{name || '…'}</div>
          </div>

          <div>
            <div className="font-display text-[11px] font-extrabold tracking-[0.08em] text-muted mb-2">{tm('name.pick')}</div>
            <div className="flex flex-wrap gap-2">
              {names.map((n) => <Chip key={n} active={n === name} onClick={() => { haptic(); setName(n); }}>{n}</Chip>)}
              <Chip icon={<RefreshCw size={14} />} onClick={() => { haptic(); setNames([]); void load(); }}>{tm('name.more')}</Chip>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button onClick={() => void sayNick()} aria-label={tm('name.say')}
              className={`min-h-[48px] px-4 rounded-full flex items-center gap-2 font-display font-extrabold text-[14px] ${mic === 'listening' ? 'btn-mint' : 'bg-cyan/10 text-cyan'}`}>
              {mic === 'listening' ? <Square size={16} /> : <Mic size={16} />}{mic === 'listening' ? tm('name.listening') : mic === 'thinking' ? '…' : tm('name.say')}
            </button>
            {grown && (
              <button onClick={() => void useOwn()} className={`min-h-[48px] px-4 rounded-full font-display font-extrabold text-[14px] ${own && own === name ? 'bg-cyan text-white' : 'glass text-ink'}`}>
                {own || tm('name.own')}
              </button>
            )}
          </div>
          {grown && <p className="text-[12px] text-muted -mt-2">{tm('name.ownNote')}</p>}

          <div>
            <div className="font-display text-[11px] font-extrabold tracking-[0.08em] text-muted mb-2">{tm('name.avatar')}</div>
            <div className="grid grid-cols-8 gap-1.5" role="radiogroup" aria-label={tm('name.avatar')}>
              {AVATARS.map((a) => (
                <button key={a.id} role="radio" aria-checked={a.id === avatar} onClick={() => { haptic(); setAvatar(a.id); }} className="grid place-items-center">
                  <Avatar id={a.id} name={name} size={34} ring={a.id === avatar} />
                </button>
              ))}
            </div>
          </div>

          {note && <p role="status" className="text-[13px] text-amber">{note}</p>}
          <Button disabled={!name || saving} onClick={() => void save()}>{tm('name.save')}</Button>
        </div>
      )}
    </Sheet>
  );
}
