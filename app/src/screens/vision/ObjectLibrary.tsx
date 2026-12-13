// The object list (words scanned on this phone, never photos) and the daily object mission.
//   mode "summary": the mission card and a button that opens the list (shown on the capture screen)
//   mode "full":    the list itself, each word can be heard or removed
import { CheckCircle2, Library, Target, Trash2, Volume2 } from 'lucide-react';
import { useState } from 'react';
import { Button, Card, EmptyState } from '@/components/ui';
import { speak } from '@/lib/voice';
import { library, missionDone, missionIndex } from '@/lib/vision/api';
import { useVT } from '@/lib/vision/text';
import type { VisionKey } from '@/locales/vision';

export default function ObjectLibrary({ mode, onOpen, onClose, learn }: { mode: 'summary' | 'full'; onOpen?: () => void; onClose?: () => void; learn: string }) {
  const v = useVT();
  const [items, setItems] = useState(() => library.list());
  const refresh = () => setItems(library.list());

  if (mode === 'summary') {
    const done = missionDone(items);
    return (
      <div className="space-y-3 pt-2">
        <Card className="space-y-1.5" data-vision="mission">
          <div className="flex items-center gap-2 text-[12px] font-extrabold tracking-[0.06em] uppercase text-amber">{done ? <CheckCircle2 size={14} /> : <Target size={14} />}{v('vision.mission.title')}</div>
          <p className="text-[15px] font-semibold leading-snug">{done ? v('vision.mission.done') : v(`vision.mission.${missionIndex()}` as VisionKey)}</p>
        </Card>
        <Button variant="ghost" icon={<Library size={18} />} onClick={onOpen} data-vision="library-open">{v('vision.library.open', { n: items.length })}</Button>
      </div>
    );
  }
  const mine = items.filter((x) => x.lang === learn || !x.lang);
  return (
    <div className="space-y-3 pt-4" data-vision="library">
      <h2 className="font-display font-extrabold text-[22px]">{v('vision.library.title')}</h2>
      {!mine.length ? <EmptyState icon={<Library size={26} />} title={v('vision.library.empty')} /> : (
        <>
          <p className="text-[13px] text-muted">{v('vision.library.count', { n: mine.length })}</p>
          {mine.map((x) => (
            <Card key={`${x.lang}:${x.name}`} className="flex items-center gap-3 !p-3">
              <button type="button" aria-label={v('vision.result.hear', { word: x.name })} onClick={() => void speak(x.name, { lang: x.lang })} className="w-11 h-11 rounded-full grid place-items-center bg-cyan/10 text-cyan shrink-0"><Volume2 size={18} /></button>
              <div className="min-w-0 flex-1"><div className="font-display font-bold text-[16px] truncate">{x.name}</div>{x.meaning && <div className="text-[13px] text-muted truncate">{x.meaning}</div>}</div>
              {x.saved && <CheckCircle2 size={18} className="text-mint shrink-0" aria-label={v('vision.saved')} />}
              <button type="button" aria-label={v('vision.library.remove', { word: x.name })} onClick={() => { library.remove(x.name, x.lang); refresh(); }} className="w-11 h-11 rounded-full grid place-items-center text-muted shrink-0"><Trash2 size={17} /></button>
            </Card>
          ))}
          <Button variant="ghost" onClick={() => { library.clear(); refresh(); }}>{v('vision.library.clear')}</Button>
        </>
      )}
      <Button variant="soft" onClick={onClose}>{v('vision.back')}</Button>
    </div>
  );
}
