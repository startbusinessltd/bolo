// English Path A2 -> B2 (Phase B): 30 units after the beginner course. Each unit = key phrases -> practice ->
// a speaking role-play with the AI tutor -> a unit test. Static content, offline except the role-play.
// Hindi lines are a draft for review by a native speaker.
import type { Exercise } from '@/lib/studio/grammar';

export type PathLevel = 'A2' | 'B1' | 'B2';
export type { Exercise };
/** A useful sentence for the unit: English, its meaning in Hindi and simple English, and an optional usage note. */
export interface KeyPhrase { en: string; hi: string; meaning: string; note?: { en: string; hi: string } }
export interface PathUnit {
  id: string;                      // 'a2-01' ... 'b2-10'
  level: PathLevel;
  emoji: string;
  title: { en: string; hi: string };
  canDo: { en: string; hi: string };   // "I can ..." goal
  phrases: KeyPhrase[];            // exactly 6
  practice: Exercise[];            // exactly 6 (fill the gap / choose the best reply / correct sentence)
  speak: {                         // the role-play with the AI tutor (opened as a scenario)
    title: string; place: string; you: string; ai: string;
    missions: [string, string, string];
    companionId: string;           // one of: kai, ada, kaka, lumi, ammu, rahul, sandeep, savita, nova, abhijeet, anil, supernova
  };
  test: Exercise[];                // exactly 8, new items (not copies of practice)
}
