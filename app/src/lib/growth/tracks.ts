// FEAT-031: the goal tracks. Each step points at something Bolo already has: a companion talk on a topic (/live), a
// role-play scenario (/scenario/:id) or the IELTS mock (/track/ielts/mock). A step is done when a saved talk with the
// step's topic lasted 30 seconds or more (the same floor the server uses for XP). Ticks are also remembered on this
// phone per account (the talk history keeps only the newest 60 talks).
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useMemo } from 'react';
import { SCENARIOS, scenarioById } from '@/lib/data';
import { useStore, type Session } from '@/lib/store';

export type L10n = { en: string; hi: string };
export type Step =
  | { id: string; kind: 'talk'; companion: string; topic: string; title: L10n; minutes: number }
  | { id: string; kind: 'scenario'; scenario: string; title: L10n; minutes: number }
  | { id: string; kind: 'mock'; title: L10n; minutes: number };
export interface Track { id: 'interview' | 'work' | 'ielts'; title: L10n; sub: L10n; icon: 'Briefcase' | 'Building2' | 'GraduationCap'; steps: Step[] }

export const MOCK_TOPIC = 'IELTS speaking mock';
const MIN_SECONDS = 30;

export const TRACKS: Track[] = [
  { id: 'interview', icon: 'Briefcase', title: { en: 'Job interview', hi: 'जॉब इंटरव्यू' }, sub: { en: 'From "Tell me about yourself" to the salary talk', hi: '"अपने बारे में बताइए" से सैलरी की बात तक' }, steps: [
    { id: 'iv-about', kind: 'talk', companion: 'abhijeet', topic: 'Tell me about yourself', minutes: 5, title: { en: 'Tell me about yourself', hi: 'अपने बारे में बताइए' } },
    { id: 'iv-strengths', kind: 'talk', companion: 'ada', topic: 'Strengths & weaknesses', minutes: 6, title: { en: 'Strengths and weaknesses', hi: 'खूबियाँ और कमियाँ' } },
    { id: 'iv-hr', kind: 'talk', companion: 'ada', topic: 'HR round', minutes: 6, title: { en: 'The HR round', hi: 'HR राउंड' } },
    { id: 'iv-hire', kind: 'talk', companion: 'abhijeet', topic: 'Why should we hire you?', minutes: 5, title: { en: 'Why should we hire you?', hi: 'हम आपको क्यों चुनें?' } },
    { id: 'iv-mock', kind: 'scenario', scenario: 'interview', minutes: 8, title: { en: 'Mock interview (role-play)', hi: 'मॉक इंटरव्यू (रोल-प्ले)' } },
    { id: 'iv-salary-talk', kind: 'talk', companion: 'ada', topic: 'Salary talk', minutes: 5, title: { en: 'Talking about salary', hi: 'सैलरी पर बात' } },
    { id: 'iv-salary', kind: 'scenario', scenario: 'salary', minutes: 10, title: { en: 'Salary negotiation (role-play)', hi: 'सैलरी की बातचीत (रोल-प्ले)' } },
  ] },
  { id: 'work', icon: 'Building2', title: { en: 'English for work', hi: 'काम के लिए अंग्रेज़ी' }, sub: { en: 'Stand-ups, meetings, presentations, client calls', hi: 'स्टैंड-अप, मीटिंग, प्रेज़ेंटेशन, क्लाइंट कॉल' }, steps: [
    { id: 'wk-standup', kind: 'talk', companion: 'sandeep', topic: 'Daily stand-up', minutes: 5, title: { en: 'Your daily stand-up', hi: 'रोज़ का स्टैंड-अप' } },
    { id: 'wk-explain', kind: 'talk', companion: 'sandeep', topic: 'Explaining your work', minutes: 6, title: { en: 'Explaining your work', hi: 'अपना काम समझाना' } },
    { id: 'wk-meetings', kind: 'talk', companion: 'veer', topic: 'Meetings', minutes: 6, title: { en: 'Speaking up in meetings', hi: 'मीटिंग में अपनी बात रखना' } },
    { id: 'wk-team', kind: 'talk', companion: 'sandeep', topic: 'Team meetings', minutes: 6, title: { en: 'Team meetings', hi: 'टीम मीटिंग' } },
    { id: 'wk-present', kind: 'talk', companion: 'veer', topic: 'Presentations', minutes: 7, title: { en: 'Giving a presentation', hi: 'प्रेज़ेंटेशन देना' } },
    { id: 'wk-client', kind: 'scenario', scenario: 'client', minutes: 8, title: { en: 'Client call (role-play)', hi: 'क्लाइंट कॉल (रोल-प्ले)' } },
    { id: 'wk-negotiate', kind: 'talk', companion: 'veer', topic: 'Negotiation', minutes: 6, title: { en: 'Negotiating politely', hi: 'शालीनता से मोल-भाव' } },
  ] },
  { id: 'ielts', icon: 'GraduationCap', title: { en: 'IELTS speaking mock', hi: 'IELTS स्पीकिंग मॉक' }, sub: { en: 'Practise all three parts and get an estimated band', hi: 'तीनों भागों की प्रैक्टिस करें और अनुमानित बैंड पाएँ' }, steps: [
    { id: 'ie-p1', kind: 'talk', companion: 'ada', topic: 'IELTS speaking Part 1: home, work or study, hobbies', minutes: 5, title: { en: 'Part 1: questions about you', hi: 'भाग 1: आपके बारे में सवाल' } },
    { id: 'ie-p2', kind: 'talk', companion: 'abhijeet', topic: 'IELTS speaking Part 2: describe a person, a place or an event for two minutes', minutes: 6, title: { en: 'Part 2: speak for two minutes', hi: 'भाग 2: दो मिनट बोलें' } },
    { id: 'ie-p3', kind: 'talk', companion: 'ada', topic: 'IELTS speaking Part 3: discuss opinions about society', minutes: 6, title: { en: 'Part 3: give and defend opinions', hi: 'भाग 3: राय दें और समझाएँ' } },
    { id: 'ie-linking', kind: 'talk', companion: 'kai', topic: 'Linking words and giving examples in spoken answers', minutes: 5, title: { en: 'Linking words and examples', hi: 'जोड़ने वाले शब्द और उदाहरण' } },
    { id: 'ie-mock', kind: 'mock', minutes: 12, title: { en: 'Full speaking mock with a band', hi: 'बैंड के साथ पूरा स्पीकिंग मॉक' } },
  ] },
];
export const trackById = (id: string | undefined) => TRACKS.find((t) => t.id === id) ?? null;

/** The topic a step's talk is saved under (Live.tsx: scenario title, or the topic). */
export function stepTopic(s: Step): string {
  if (s.kind === 'scenario') return SCENARIOS.some((x) => x.id === s.scenario) ? scenarioById(s.scenario).title : s.scenario;
  return s.kind === 'mock' ? MOCK_TOPIC : s.topic;
}
/** Where a step's button goes. */
export function stepRoute(s: Step): string {
  if (s.kind === 'scenario') return `/scenario/${s.scenario}`;
  if (s.kind === 'mock') return '/track/ielts/mock';
  return `/live?companion=${encodeURIComponent(s.companion)}&topic=${encodeURIComponent(s.topic)}`;
}
const stepDoneBy = (s: Step, sess: Session) => sess.seconds >= MIN_SECONDS && sess.topic === stepTopic(s);

/** Ticks remembered on this phone, per account uid. */
interface Ticks { byUser: Record<string, string[]>; add: (uid: string, ids: string[]) => void }
export const useTicks = create<Ticks>()(persist((set, get) => ({
  byUser: {},
  add: (uid, ids) => {
    const have = new Set(get().byUser[uid] || []);
    const fresh = ids.filter((i) => !have.has(i));
    if (!uid || !fresh.length) return;
    set({ byUser: { ...get().byUser, [uid]: [...have, ...fresh].slice(-200) } });
  },
}), { name: 'bolo-tracks-v1', version: 1 }));

/** Done step ids for the signed-in learner (talk history + remembered ticks). */
export function useDoneSteps(): Set<string> {
  const sessions = useStore((s) => s.sessions);
  const uid = useStore((s) => s.uid || s.phone || 'local');
  const remembered = useTicks((s) => s.byUser[uid]);
  return useMemo(() => {
    const done = new Set(remembered || []);
    const found: string[] = [];
    for (const t of TRACKS) for (const st of t.steps) if (!done.has(st.id) && sessions.some((x) => stepDoneBy(st, x))) { done.add(st.id); found.push(st.id); }
    if (found.length) queueMicrotask(() => useTicks.getState().add(uid, found));
    return done;
  }, [sessions, uid, remembered]);
}
