// Level n = lesson days (day_no) 5n-4 .. 5n. Keys and titles from docs/prd/level-progression.md section 2 (p30 and p45 Hindi: needs content review).
export const DAYS_PER_LEVEL = 5;
const T = (key, en, hi) => ({ key, en, hi });
export const LEVELS = {
  p20: [
    T('foundation', 'Foundation', 'बुनियाद'),
    T('daily_life', 'Daily Life', 'रोज़मर्रा की ज़िंदगी'),
    T('real_situations', 'Real Situations', 'असली स्थितियाँ'),
    T('confidence', 'Confidence and Conversation', 'आत्मविश्वास और बातचीत'),
  ],
  p30: [
    T('first_words', 'First Words', 'पहले शब्द'),
    T('family_routine', 'Family and Routine', 'परिवार और दिनचर्या'),
    T('asking_food_shopping', 'Asking, Food and Shopping', 'सवाल, खाना और खरीदारी'),
    T('getting_around', 'Getting Around', 'आना-जाना'),
    T('past_plans_opinions', 'Past, Plans and Opinions', 'बीता समय, योजनाएँ और राय'),
    T('real_conversations', 'Real Conversations', 'असली बातचीत'),
  ],
  p45: [
    T('hello_about_me', 'Hello and About Me', 'नमस्ते और अपने बारे में'),
    T('family_routine', 'Family and Routine', 'परिवार और दिनचर्या'),
    T('everyday_places', 'Everyday Places', 'रोज़ की जगहें'),
    T('past_opinions', 'Past and Opinions', 'बीता समय और राय'),
    T('telling_stories', 'Telling Stories', 'कहानी सुनाना'),
    T('interviews_work', 'Interviews and Work', 'इंटरव्यू और काम'),
    T('speaking_at_work', 'Speaking at Work', 'काम पर बोलना'),
    T('problems_debate', 'Problems and Debate', 'समस्याएँ और बहस'),
    T('advanced_final', 'Advanced Talk and Final', 'ऊँचे स्तर की बातचीत और फ़ाइनल'),
  ],
};
export const SKILL_LABELS = {
  speaking: T('speaking', 'Speaking', 'बोलना'), listening: T('listening', 'Listening', 'सुनना'), vocabulary: T('vocabulary', 'Words', 'शब्द'),
  grammar: T('grammar', 'Grammar', 'व्याकरण'), pronunciation: T('pronunciation', 'Pronunciation', 'उच्चारण'), communication: T('communication', 'Conversation', 'बातचीत'),
};
export const levelCount = (durationDays) => Math.ceil(durationDays / DAYS_PER_LEVEL);
export const levelOfDay = (dayNo) => Math.ceil(dayNo / DAYS_PER_LEVEL);
export function levelName(program, n, ui = 'en') {
  const l = LEVELS[program]?.[n - 1];
  return { key: l?.key || `level_${n}`, title: l ? l[ui === 'hi' ? 'hi' : 'en'] : `Level ${n}` };
}
