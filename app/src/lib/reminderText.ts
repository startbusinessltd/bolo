// Kai's reminder messages (FEAT-005 v2). Pure data + a picker: no imports, nothing runs at import time.
//
// Voice: Kai is a warm friend. Short, calm, never guilt, never "you let me down", no memes, no emoji.
// Lock screens show these, so they hold NO personal data: only the tutor's name and real numbers
// ({streak} = the learner's real streak, {next} = streak + 1, {days} = real days since the last practice).
// Hindi is an AI draft: every Hindi line must be reviewed by a native speaker before release (lines marked REVIEW the most).

export type ReminderKind = 'daily' | 'risk' | 'comeback' | 'last';
export type ReminderLang = 'en' | 'hi';
export interface ReminderLine { id: string; t: string; b: string; }

/** Which holes a kind may use (the planner only fills what is real for that kind). */
export const KIND_VARS: Record<ReminderKind, string[]> = { daily: ['name'], risk: ['name', 'streak', 'next'], comeback: ['name', 'days'], last: ['name'] };

const EN: Record<ReminderKind, [string, string][]> = {
  daily: [
    ['{name} is ready to talk', 'Two minutes of speaking is enough for today.'],
    ['Quick chat?', '{name} saved you a spot. One short talk keeps your words fresh.'],
    ['Your practice time', 'This is when you usually practise. {name} is here.'],
    ['{name} has a question for you', 'Tap and answer out loud. No typing needed.'],
    ['A small step today', 'Say a few sentences with {name}. Small steps add up.'],
    ['{name} is around', 'Got two minutes? Tell {name} about your day.'],
    ['Warm up your voice', 'A short talk with {name} makes the next one easier.'],
    ['Practice time', 'Your usual time. {name} is ready when you are.'],
    ['Your new words are waiting', '{name} would love to hear you use them.'],
    ["Let's talk", 'One quick conversation with {name}, and today is done.'],
    ['Hello from {name}', 'Tell me one thing that happened today. Short is fine.'],
    ['Keep your rhythm', 'A few minutes now, at your usual time.'],
  ],
  risk: [
    ['Your {streak}-day streak', 'It stays safe with two minutes today. {name} is ready.'],
    ['Still time today', 'A short talk keeps your {streak}-day streak going.'],
    ['{streak} days and counting', 'One quick chat with {name} makes it {next}.'],
    ['Two minutes is enough', 'A short talk with {name} keeps your {streak} days going.'],
    ['{name} is still here', "Today's practice keeps your {streak}-day streak alive."],
    ['Before the day ends', 'Say a few sentences and your streak grows to {next}.'],
    ['Your streak is still open', '{streak} days so far. One short talk is all it takes.'],
    ['Day {next} is close', '{name} is ready for one short chat.'],
    ['Evening check-in', 'No practice yet today. Two minutes keeps your {streak}-day streak.'],
    ['Keep it going', 'You have practised {streak} days in a row. Today can be day {next}.'],
    ['A quick one tonight?', '{name} has an easy topic. Your {streak}-day streak stays safe.'],
    ['Nearly there', 'Two minutes now and tomorrow you are on day {next}.'],
  ],
  comeback: [
    ['Hello again', 'It has been {days} days. A two-minute chat is a nice way back.'],
    ['{name} kept your place', 'Pick up right where you left off. No pressure.'],
    ['Ready when you are', '{name} has a quick, easy talk for you.'],
    ['Start small', 'One sentence is a fine start. {name} will help with the rest.'],
    ['Your words are still here', 'A short review with {name} brings them back.'],
    ['No rush', 'Whenever you have two minutes, {name} is happy to chat.'],
    ['A fresh start', 'Today is a good day for a short talk with {name}.'],
    ['An easy one today', '{name} picked a simple topic. Just talk, no typing.'],
    ['Still learning?', 'Two minutes of speaking keeps your progress warm.'],
    ['Back to talking', 'It has been {days} days. {name} would love to hear from you.'],
    ['One small talk', 'It has been {days} days. Start with a hello, that is enough.'],
    ['{name} says hi', 'No catching up needed. Just one short chat.'],
  ],
  last: [
    ["Whenever you're ready, {name} is here", 'We will stop reminding you now. Come back any time.'],
    ['{name} will be here', "Whenever you're ready, {name} is here. No more reminders from us."],
    ['The door stays open', "We'll go quiet now. Whenever you're ready, {name} is here."],
    ['Take your time', "This is our last reminder. Whenever you're ready, {name} is here."],
  ],
};

const HI: Record<ReminderKind, [string, string][]> = {
  daily: [
    ['{name} बात करने को तैयार है', 'आज के लिए दो मिनट बोलना काफ़ी है।'],
    ['छोटी-सी बातचीत?', '{name} ने आपके लिए जगह रखी है। एक छोटी बात से शब्द ताज़ा रहते हैं।'], // REVIEW: "जगह रखी है" for "saved you a spot"
    ['आपके अभ्यास का समय', 'आप अक्सर इसी समय अभ्यास करते हैं। {name} यहीं है।'],
    ['{name} का एक सवाल है', 'टैप करें और बोलकर जवाब दें। टाइप करने की ज़रूरत नहीं।'],
    ['आज एक छोटा कदम', '{name} के साथ कुछ वाक्य बोलिए। छोटे कदम मिलकर बड़े बनते हैं।'],
    ['{name} पास ही है', 'दो मिनट हैं? {name} को अपने दिन के बारे में बताइए।'],
    ['अपनी आवाज़ तैयार कीजिए', '{name} के साथ छोटी बात से अगली बात आसान हो जाती है।'], // REVIEW: "warm up your voice"
    ['अभ्यास का समय', 'आपका रोज़ का समय। जब आप तैयार हों, {name} तैयार है।'],
    ['आपके नए शब्द इंतज़ार में हैं', '{name} उन्हें आपसे सुनना चाहता है।'], // REVIEW: verb gender follows the tutor
    ['चलिए बात करें', '{name} के साथ एक छोटी बातचीत, और आज का काम पूरा।'],
    ['{name} की ओर से नमस्ते', 'आज की एक बात बताइए। छोटी-सी भी चलेगी।'],
    ['अपनी लय बनाए रखें', 'अभी कुछ मिनट, अपने रोज़ के समय पर।'], // REVIEW: "लय" for rhythm
  ],
  risk: [
    ['आपकी {streak} दिन की लगातार पढ़ाई', 'आज दो मिनट से यह सुरक्षित रहेगी। {name} तैयार है।'], // REVIEW: "streak" phrasing
    ['आज अभी भी समय है', 'एक छोटी बात से आपकी {streak} दिन की लगातार पढ़ाई जारी रहेगी।'],
    ['{streak} दिन और आगे भी', '{name} के साथ एक छोटी बात से यह {next} हो जाएगा।'],
    ['दो मिनट काफ़ी हैं', '{name} के साथ छोटी बात से आपके {streak} दिन जारी रहेंगे।'],
    ['{name} अभी भी यहीं है', 'आज का अभ्यास आपकी {streak} दिन की लगातार पढ़ाई बनाए रखेगा।'],
    ['दिन खत्म होने से पहले', 'कुछ वाक्य बोलिए और आपकी लगातार पढ़ाई {next} दिन की हो जाएगी।'],
    ['आपकी लगातार पढ़ाई जारी है', 'अब तक {streak} दिन। बस एक छोटी बात चाहिए।'],
    ['दिन {next} पास है', '{name} एक छोटी बातचीत के लिए तैयार है।'],
    ['शाम की याद', 'आज अभी अभ्यास नहीं हुआ। दो मिनट से आपकी {streak} दिन की लगातार पढ़ाई बनी रहेगी।'], // REVIEW: "check-in"
    ['ऐसे ही चलते रहिए', 'आपने लगातार {streak} दिन अभ्यास किया है। आज दिन {next} हो सकता है।'],
    ['आज रात एक छोटी बात?', '{name} के पास एक आसान विषय है। आपके {streak} दिन सुरक्षित रहेंगे।'],
    ['बस थोड़ा-सा और', 'अभी दो मिनट, और कल आप दिन {next} पर होंगे।'],
  ],
  comeback: [
    ['फिर से नमस्ते', '{days} दिन हो गए। दो मिनट की बात से अच्छी वापसी होगी।'],
    ['{name} ने आपकी जगह संभाल रखी है', 'जहाँ छोड़ा था, वहीं से शुरू कीजिए। कोई दबाव नहीं।'], // REVIEW: "kept your place"
    ['जब आप तैयार हों', '{name} के पास आपके लिए एक छोटी, आसान बात है।'],
    ['छोटे से शुरू करें', 'एक वाक्य भी अच्छी शुरुआत है। बाकी में {name} मदद करेगा।'],
    ['आपके शब्द अभी भी यहीं हैं', '{name} के साथ छोटा दोहराव उन्हें वापस ले आएगा।'],
    ['कोई जल्दी नहीं', 'जब भी दो मिनट हों, {name} बात करने को खुश है।'],
    ['नई शुरुआत', 'आज {name} के साथ छोटी बात के लिए अच्छा दिन है।'],
    ['आज कुछ आसान', '{name} ने एक सरल विषय चुना है। बस बोलिए, टाइप नहीं।'],
    ['अभी भी सीख रहे हैं?', 'दो मिनट बोलने से आपकी प्रगति बनी रहती है।'], // REVIEW: "keeps your progress warm"
    ['फिर से बातचीत', '{days} दिन हो गए। {name} आपसे सुनना चाहता है।'],
    ['एक छोटी बात', '{days} दिन हो गए। बस नमस्ते से शुरू कीजिए, इतना काफ़ी है।'],
    ['{name} का नमस्ते', 'पिछला कुछ पूरा करने की ज़रूरत नहीं। बस एक छोटी बात।'],
  ],
  last: [
    ['जब आप तैयार हों, {name} यहीं है', 'अब हम याद दिलाना बंद कर रहे हैं। कभी भी लौट आइए।'],
    ['{name} यहीं रहेगा', 'जब आप तैयार हों, {name} यहीं है। अब हमारी ओर से कोई याद नहीं।'], // REVIEW: "no more reminders"
    ['दरवाज़ा खुला है', 'अब हम शांत रहेंगे। जब आप तैयार हों, {name} यहीं है।'],
    ['आराम से', 'यह हमारी आख़िरी याद है। जब आप तैयार हों, {name} यहीं है।'],
  ],
};

const build = (lang: ReminderLang, src: Record<ReminderKind, [string, string][]>) =>
  Object.fromEntries((Object.keys(src) as ReminderKind[]).map((k) => [k, src[k].map(([t, b], i) => ({ id: `${k}${i + 1}`, t, b }))])) as Record<ReminderKind, ReminderLine[]>;

/** The message pools: same ids in both languages (`daily1` is the same message in English and Hindi). */
export const REMINDER_TEXT: Record<ReminderLang, Record<ReminderKind, ReminderLine[]>> = { en: build('en', EN), hi: build('hi', HI) };

/** The reminder language for the app's explain language: Hindi for 'hi', English for everything else. */
export const reminderLang = (code: string | null | undefined): ReminderLang => (code === 'hi' ? 'hi' : 'en');

/**
 * Pick one message of `kind`, deterministic for a `seed` (the planner uses the fire day, so the same day gets the same
 * message however often the schedule is rebuilt), and never the message `avoid` (the one shown just before).
 */
export function pickLine(kind: ReminderKind, lang: ReminderLang, seed: number, avoid = ''): ReminderLine {
  const pool = REMINDER_TEXT[lang][kind];
  let i = ((Math.floor(seed) % pool.length) + pool.length) % pool.length;
  if (pool[i].id === avoid) i = (i + 1) % pool.length;
  return pool[i];
}

/** Fill {holes}. A hole without a value is a bug in the caller: it is removed rather than shown raw. */
export function fillLine(line: ReminderLine, vars: Record<string, string | number>): { title: string; body: string } {
  const f = (s: string) => s.replace(/\{(\w+)\}/g, (_, k: string) => (k in vars ? String(vars[k]) : '')).replace(/\s{2,}/g, ' ').trim();
  return { title: f(line.t), body: f(line.b) };
}
