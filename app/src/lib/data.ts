// Static catalogue: languages, companions, scenarios, games, stories, skills.

export type LangCode = 'en' | 'hi' | 'es' | 'fr' | 'de' | 'ja' | 'ko' | 'ar' | 'ta' | 'te' | 'bn' | 'mr' | 'kn' | 'gu' | 'ml' | 'pa';

export interface Language {
  code: LangCode;
  name: string;      // English name
  native: string;    // native script name
  hello: string;     // greeting spoken on tap
  tag: string;       // 2-letter badge
  learners: string;
  group: 'popular' | 'indian';
  mithi: boolean;    // true = Mithi v2 Flash voice available
}

export const LANGUAGES: Language[] = [
  { code: 'en', name: 'English', native: 'English', hello: 'Hello! Nice to meet you.', tag: 'EN', learners: '2.1M', group: 'popular', mithi: true },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी', hello: 'नमस्ते! आपसे मिलकर अच्छा लगा।', tag: 'HI', learners: '180K', group: 'indian', mithi: true },
  { code: 'es', name: 'Spanish', native: 'Español', hello: '¡Hola! Mucho gusto.', tag: 'ES', learners: '840K', group: 'popular', mithi: false },
  { code: 'fr', name: 'French', native: 'Français', hello: 'Bonjour ! Enchanté.', tag: 'FR', learners: '530K', group: 'popular', mithi: false },
  { code: 'de', name: 'German', native: 'Deutsch', hello: 'Hallo! Schön, dich kennenzulernen.', tag: 'DE', learners: '390K', group: 'popular', mithi: false },
  { code: 'ja', name: 'Japanese', native: '日本語', hello: 'こんにちは！はじめまして。', tag: 'JA', learners: '610K', group: 'popular', mithi: false },
  { code: 'ko', name: 'Korean', native: '한국어', hello: '안녕하세요! 반갑습니다.', tag: 'KO', learners: '350K', group: 'popular', mithi: false },
  { code: 'ar', name: 'Arabic', native: 'العربية', hello: 'مرحبا! تشرفت بلقائك.', tag: 'AR', learners: '220K', group: 'popular', mithi: false },
  { code: 'ta', name: 'Tamil', native: 'தமிழ்', hello: 'வணக்கம்! உங்களை சந்தித்ததில் மகிழ்ச்சி.', tag: 'TA', learners: '95K', group: 'indian', mithi: true },
  { code: 'te', name: 'Telugu', native: 'తెలుగు', hello: 'నమస్కారం! మిమ్మల్ని కలవడం ఆనందంగా ఉంది.', tag: 'TE', learners: '88K', group: 'indian', mithi: true },
  { code: 'bn', name: 'Bengali', native: 'বাংলা', hello: 'নমস্কার! আপনার সাথে দেখা হয়ে ভালো লাগলো।', tag: 'BN', learners: '76K', group: 'indian', mithi: true },
  { code: 'mr', name: 'Marathi', native: 'मराठी', hello: 'नमस्कार! तुम्हाला भेटून आनंद झाला.', tag: 'MR', learners: '64K', group: 'indian', mithi: true },
  { code: 'kn', name: 'Kannada', native: 'ಕನ್ನಡ', hello: 'ನಮಸ್ಕಾರ! ನಿಮ್ಮನ್ನು ಭೇಟಿಯಾಗಿ ಸಂತೋಷವಾಯಿತು.', tag: 'KN', learners: '52K', group: 'indian', mithi: true },
  { code: 'gu', name: 'Gujarati', native: 'ગુજરાતી', hello: 'નમસ્તે! તમને મળીને આનંદ થયો.', tag: 'GU', learners: '48K', group: 'indian', mithi: true },
  { code: 'ml', name: 'Malayalam', native: 'മലയാളം', hello: 'നമസ്കാരം! കണ്ടതിൽ സന്തോഷം.', tag: 'ML', learners: '41K', group: 'indian', mithi: true },
  { code: 'pa', name: 'Punjabi', native: 'ਪੰਜਾਬੀ', hello: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ! ਤੁਹਾਨੂੰ ਮਿਲ ਕੇ ਖੁਸ਼ੀ ਹੋਈ।', tag: 'PA', learners: '37K', group: 'indian', mithi: true },
];
export const langByCode = (c: string) => LANGUAGES.find((l) => l.code === c) ?? LANGUAGES[0];
/** English name of any language code, also ones Bolo does not teach ("or" → "Odia"). Never shows a raw code when the device knows the name. */
export function langName(code: string): string {
  const known = LANGUAGES.find((l) => l.code === code)?.name;
  if (known) return known;
  try { const n = new Intl.DisplayNames(['en'], { type: 'language' }).of(code); if (n && n.toLowerCase() !== code.toLowerCase()) return n; } catch { /* unknown code or no Intl.DisplayNames */ }
  return ({ or: 'Odia', as: 'Assamese', ur: 'Urdu' } as Record<string, string>)[code] ?? code.toUpperCase();
}

// Languages offered for "explain things to me in"
export const EXPLAIN_LANGS: LangCode[] = ['hi', 'en', 'ta', 'te', 'bn', 'mr', 'kn', 'gu'];

export const GOALS = [
  { id: 'career', label: 'Career', icon: 'Briefcase' },
  { id: 'travel', label: 'Travel', icon: 'Plane' },
  { id: 'exams', label: 'Exams', icon: 'GraduationCap' },
  { id: 'confidence', label: 'Confidence', icon: 'MessageCircle' },
  { id: 'culture', label: 'Culture', icon: 'Clapperboard' },
  { id: 'relationships', label: 'Relationships', icon: 'Heart' },
] as const;

export interface Companion {
  id: string;
  name: string;
  role: string;
  personality: string;      // fed to the tutor prompt
  tags: string[];
  topics: string[];
  voice: string;            // Mithi voice id
  hue: [string, string];    // legacy; the app uses one accent now
  image: string;            // portrait, /img/companions/<id>.jpg
  meters: { patience: number; strictness: number; humour: number };
  intro: string;            // sample line (English)
  pro?: boolean;
  bestFor: string[];        // goal ids
}

export const COMPANIONS: Companion[] = [
  { id: 'kai', image: '/img/companions/kai.jpg', name: 'Kai', role: 'The Chill Buddy', personality: 'relaxed, funny, patient, uses everyday slang, celebrates small wins', tags: ['Funny', 'Patient', 'Slang-friendly'], topics: ['Your day', 'Movies', 'Cricket', 'Food', 'Weekend plans'], voice: 'anirban', hue: ['#8B74FF', '#B8A4FF'], meters: { patience: 90, strictness: 30, humour: 85 }, intro: "Hey! I'm Kai. Let's just talk, no pressure at all.", bestFor: ['confidence', 'culture', 'relationships'] },
  { id: 'ada', image: '/img/companions/ada.jpg', name: 'Ada', role: 'The Interview Coach', personality: 'formal, precise, encouraging but strict about grammar, asks real interview questions', tags: ['Formal', 'Precise', 'Strict'], topics: ['Tell me about yourself', 'HR round', 'Salary talk', 'Strengths & weaknesses'], voice: 'ahana', hue: ['#8B74FF', '#B8A4FF'], meters: { patience: 70, strictness: 85, humour: 30 }, intro: "Good day. I'm Ada. Shall we prepare for your next interview?", bestFor: ['career', 'exams'] },
  { id: 'kaka', image: '/img/companions/kaka.jpg', name: 'Kaka', role: 'The Chai-wala Uncle', personality: 'warm elderly storyteller, speaks slowly and simply, loves chai and old stories', tags: ['Warm', 'Slow speech', 'Stories'], topics: ['Old stories', 'Family', 'Festivals', 'Home food'], voice: 'vasant', hue: ['#8B74FF', '#B8A4FF'], meters: { patience: 100, strictness: 15, humour: 60 }, intro: 'Come, sit. Have some chai and tell me about your day.', bestFor: ['confidence', 'culture'] },
  { id: 'lumi', image: '/img/companions/lumi.jpg', name: 'Lumi', role: 'The Travel Guide', personality: 'curious, energetic, loves travel, sets up little real-world situations', tags: ['Energetic', 'Curious', 'Roleplays'], topics: ['Airports', 'Hotels', 'Street food', 'Asking directions'], voice: 'charvi', hue: ['#8B74FF', '#B8A4FF'], meters: { patience: 75, strictness: 45, humour: 70 }, intro: "Hi, I'm Lumi! Where in the world shall we go today?", bestFor: ['travel', 'culture'] },
  { id: 'veer', image: '/img/companions/veer.jpg', name: 'Veer', role: 'The Business Mentor', personality: 'calm, strategic, professional, coaches meetings, presentations and negotiation', tags: ['Calm', 'Strategic', 'Professional'], topics: ['Meetings', 'Presentations', 'Negotiation', 'Client calls'], voice: 'siddhant', hue: ['#8B74FF', '#B8A4FF'], meters: { patience: 80, strictness: 65, humour: 35 }, intro: "Hello, I'm Veer. Let's make your next meeting your best one.", pro: true, bestFor: ['career'] },
  { id: 'ammu', image: '/img/companions/ammu.svg', name: 'Ammu', role: 'The Friendly Didi', personality: 'warm, cheerful elder-sister energy, very encouraging, explains with simple everyday examples and celebrates every try', tags: ['Warm', 'Encouraging', 'Simple'], topics: ['Your day', 'Family', 'Festivals', 'Shopping'], voice: 'ammu', hue: ['#8B74FF', '#B8A4FF'], meters: { patience: 95, strictness: 35, humour: 70 }, intro: "Hi, I'm Ammu! Let's practise together, one easy step at a time.", bestFor: ['confidence', 'relationships'] },
  { id: 'rahul', image: '/img/companions/rahul.svg', name: 'Rahul', role: 'The College Senior', personality: 'friendly, sporty and practical senior, chats about college life, cricket and first jobs, gives honest tips', tags: ['Friendly', 'Practical', 'Sporty'], topics: ['College life', 'Cricket', 'First job', 'Hostel stories'], voice: 'rahul', hue: ['#8B74FF', '#B8A4FF'], meters: { patience: 80, strictness: 40, humour: 80 }, intro: "Hey, I'm Rahul. Ask me anything, college to cricket!", bestFor: ['confidence', 'career'] },
  { id: 'sandeep', image: '/img/companions/sandeep.svg', name: 'Sandeep', role: 'The Tech Mentor', personality: 'clear, logical and patient, practises office and tech conversations: stand-ups, explaining work, emails read aloud', tags: ['Clear', 'Logical', 'Patient'], topics: ['Daily stand-up', 'Explaining your work', 'Team meetings', 'Tech news'], voice: 'sandeep', hue: ['#8B74FF', '#B8A4FF'], meters: { patience: 85, strictness: 60, humour: 45 }, intro: "Hello, I'm Sandeep. Let's get you speaking confidently at work.", bestFor: ['career'] },
  { id: 'savita', image: '/img/companions/savita.svg', name: 'Savita', role: 'The Kind Teacher', personality: 'gentle schoolteacher, clear pronunciation, corrects kindly, explains grammar in very simple words', tags: ['Gentle', 'Clear', 'Grammar help'], topics: ['Grammar basics', 'Reading aloud', 'Daily routine', 'Exams'], voice: 'savita', hue: ['#8B74FF', '#B8A4FF'], meters: { patience: 100, strictness: 55, humour: 40 }, intro: "Namaste, I'm Savita. We'll learn slowly and clearly, together.", bestFor: ['exams', 'confidence'] },
  { id: 'nova', image: '/img/companions/nova.svg', name: 'Nova', role: 'The Bright Spark', personality: 'upbeat, modern and quick-witted, loves movies, music and trends, keeps the chat lively and asks fun questions', tags: ['Upbeat', 'Fun', 'Modern'], topics: ['Movies', 'Music', 'Social media', 'Weekend plans'], voice: 'nova', hue: ['#8B74FF', '#B8A4FF'], meters: { patience: 80, strictness: 35, humour: 85 }, intro: "Hey, I'm Nova! Tell me what you're into and let's just talk.", bestFor: ['confidence', 'culture'] },
  { id: 'abhijeet', image: '/img/companions/abhijeet.svg', name: 'Abhijeet', role: 'The Interview Coach', personality: 'calm, confident and to the point, practises interviews and professional answers, gives clear feedback', tags: ['Calm', 'Confident', 'Clear feedback'], topics: ['Job interviews', 'Tell me about yourself', 'Workplace talk', 'Presentations'], voice: 'abhijeet', hue: ['#8B74FF', '#B8A4FF'], meters: { patience: 85, strictness: 65, humour: 40 }, intro: "Hello, I'm Abhijeet. Let's get you ready for that interview.", bestFor: ['career', 'exams'] },
  { id: 'anil', image: '/img/companions/anil.svg', name: 'Anil', role: 'The Friendly Neighbour', personality: 'easy-going and warm, chats about daily life, markets, cricket and family, uses simple words and lots of encouragement', tags: ['Easy-going', 'Warm', 'Simple words'], topics: ['Daily life', 'Market shopping', 'Cricket', 'Family'], voice: 'anil', hue: ['#8B74FF', '#B8A4FF'], meters: { patience: 95, strictness: 25, humour: 70 }, intro: "Namaste, I'm Anil. Come, let's chat like old friends.", bestFor: ['confidence', 'relationships'] },
  { id: 'supernova', image: '/img/companions/supernova.svg', name: 'Supernova', role: 'The Energy Booster', personality: 'cheerful, energetic and encouraging, turns practice into quick games and celebrates every small win', tags: ['Cheerful', 'Energetic', 'Games'], topics: ['Quick challenges', 'Hobbies', 'Food', 'Travel dreams'], voice: 'supernova', hue: ['#8B74FF', '#B8A4FF'], meters: { patience: 85, strictness: 30, humour: 90 }, intro: "Hi, I'm Supernova! Ready for a quick, fun speaking challenge?", bestFor: ['confidence', 'travel'] },
];
export const companionById = (id: string) => COMPANIONS.find((c) => c.id === id) ?? COMPANIONS[0];

export interface Scenario {
  id: string; title: string; place: string; icon: string; level: string; minutes: number;
  you: string; ai: string; companionId: string; hue: [string, string];
  missions: string[]; goal: string; pro?: boolean; image: string;
}
export const SCENARIOS: Scenario[] = [
  { id: 'interview', image: '/img/scenes/interview.jpg', title: 'Job interview', place: 'TechCorp office', icon: 'Briefcase', level: 'B1', minutes: 8, you: 'Candidate for a product role', ai: 'Hiring manager', companionId: 'ada', hue: ['#8B74FF', '#B8A4FF'], missions: ['Introduce yourself in 30 seconds', 'Explain one achievement', 'Ask about the team'], goal: 'career' },
  { id: 'airport', image: '/img/scenes/airport.jpg', title: 'Airport check-in', place: 'International terminal', icon: 'Plane', level: 'A2', minutes: 5, you: 'Passenger with one bag', ai: 'Check-in staff', companionId: 'lumi', hue: ['#8B74FF', '#B8A4FF'], missions: ['Ask for a window seat', 'Ask about baggage weight', 'Ask where the gate is'], goal: 'travel' },
  { id: 'doctor', image: '/img/scenes/doctor.jpg', title: 'Doctor visit', place: 'City clinic', icon: 'Stethoscope', level: 'B1', minutes: 6, you: 'Patient with a headache', ai: 'Doctor', companionId: 'kaka', hue: ['#8B74FF', '#B8A4FF'], missions: ['Describe your symptoms', 'Say how long it has lasted', 'Ask how to take the medicine'], goal: 'confidence' },
  { id: 'salary', image: '/img/scenes/salary.jpg', title: 'Salary negotiation', place: 'Manager cabin', icon: 'Handshake', level: 'B2', minutes: 10, you: 'Employee asking for a raise', ai: 'Your manager', companionId: 'veer', hue: ['#8B74FF', '#B8A4FF'], missions: ['State your request clearly', 'Give two reasons', 'Respond to a counter-offer'], goal: 'career', pro: true },
  { id: 'cafe', image: '/img/scenes/cafe.jpg', title: 'Ordering at a café', place: 'Corner café', icon: 'Coffee', level: 'A1', minutes: 4, you: 'Customer', ai: 'Barista', companionId: 'kai', hue: ['#8B74FF', '#B8A4FF'], missions: ['Order a drink', 'Ask the price', 'Ask for the bill'], goal: 'travel' },
  { id: 'hotel', image: '/img/scenes/hotel.jpg', title: 'Hotel check-in', place: 'Hotel lobby', icon: 'BedDouble', level: 'A2', minutes: 5, you: 'Guest with a booking', ai: 'Receptionist', companionId: 'lumi', hue: ['#8B74FF', '#B8A4FF'], missions: ['Give your booking name', 'Ask about breakfast time', 'Request a late checkout'], goal: 'travel' },
  { id: 'client', image: '/img/scenes/client.jpg', title: 'Client call', place: 'Video meeting', icon: 'Presentation', level: 'B2', minutes: 8, you: 'Account manager', ai: 'Unhappy client', companionId: 'veer', hue: ['#8B74FF', '#B8A4FF'], missions: ['Apologise for the delay', 'Explain the new timeline', 'Agree next steps'], goal: 'career', pro: true },
  { id: 'date', image: '/img/scenes/date.jpg', title: 'First coffee date', place: 'Rooftop café', icon: 'Heart', level: 'B1', minutes: 6, you: 'Yourself', ai: 'Your date', companionId: 'kai', hue: ['#8B74FF', '#B8A4FF'], missions: ['Ask about their hobbies', 'Share a funny story', 'Suggest meeting again'], goal: 'relationships' },
];
export const scenarioById = (id: string) => SCENARIOS.find((s) => s.id === id) ?? SCENARIOS[0];

export interface Game { id: string; title: string; icon: string; blurb: string; hue: [string, string]; image: string; }
export const GAMES: Game[] = [
  { id: 'wordchain', image: '/img/games/wordchain.jpg', title: 'Word Chain', icon: 'Link2', blurb: 'Say a word that starts with the last letter.', hue: ['#8B74FF', '#B8A4FF'] },
  { id: 'twenty', image: '/img/games/twenty.jpg', title: '20 Questions', icon: 'HelpCircle', blurb: 'Guess what the AI is thinking of.', hue: ['#8B74FF', '#B8A4FF'] },
  { id: 'twister', image: '/img/games/twister.jpg', title: 'Tongue Twisters', icon: 'Wind', blurb: 'Say it fast, say it clean.', hue: ['#8B74FF', '#B8A4FF'] },
  { id: 'debate', image: '/img/games/debate.jpg', title: 'Quick Debate', icon: 'Swords', blurb: 'Defend your side for 60 seconds.', hue: ['#8B74FF', '#B8A4FF'] },
];
export const gameById = (id: string) => GAMES.find((g) => g.id === id) ?? GAMES[0];

export interface Episode { id: string; season: number; number: number; title: string; previously: string; opening: string; hue: [string, string, string]; image: string; }
export const STORY = {
  title: 'Lost in the City',
  blurb: 'Your phone is dead, your bag is gone, and the last train leaves at midnight.',
  episodes: [
    { id: 'e1', image: '/img/story/e1.jpg', season: 1, number: 1, title: 'The Wrong Station', previously: 'You have just arrived in a new city for a big job interview tomorrow.', opening: 'You step off the train and realise this is not your station. A stranger notices you look lost and walks over.', hue: ['#8B74FF', '#B8A4FF', '#16161C'] },
    { id: 'e2', image: '/img/story/e2.jpg', season: 1, number: 2, title: 'The Missing Bag', previously: 'A stranger pointed you to the right platform, but something felt wrong.', opening: 'On the next train you reach for your bag. It is gone. A ticket inspector is walking towards you.', hue: ['#8B74FF', '#B8A4FF', '#16161C'] },
    { id: 'e3', image: '/img/story/e3.jpg', season: 1, number: 3, title: 'The Night Market', previously: 'Without your bag or ticket, you got off in the old town.', opening: 'The night market is loud and bright. A shopkeeper waves at you and says she has seen your bag.', hue: ['#8B74FF', '#B8A4FF', '#16161C'] },
    { id: 'e4', image: '/img/story/e4.jpg', season: 1, number: 4, title: 'The Midnight Deal', previously: 'The shopkeeper knows who took your bag, but she wants something in return.', opening: 'A man in a grey coat holds your bag. He smiles and says: "Let us make a deal."', hue: ['#8B74FF', '#B8A4FF', '#16161C'] },
    { id: 'e5', image: '/img/story/e5.jpg', season: 1, number: 5, title: 'The Interview', previously: 'You got your bag back just before sunrise.', opening: 'You arrive at the office, tired but ready. The interviewer looks up, and it is the stranger from the station.', hue: ['#8B74FF', '#B8A4FF', '#16161C'] },
  ] as Episode[],
};

export const SKILL_CLUSTERS = [
  { id: 'grammar', label: 'Grammar', skills: ['Present simple', 'Past simple', 'Future plans', 'Questions', 'Articles', 'Prepositions', 'Conditionals', 'Passive voice'] },
  { id: 'smalltalk', label: 'Small talk', skills: ['Greetings', 'Weather', 'Weekend', 'Food', 'Hobbies', 'Family', 'Opinions'] },
  { id: 'career', label: 'Career', skills: ['Introductions', 'Achievements', 'Strengths', 'Meetings', 'Negotiation', 'Presentations', 'Emails by voice'] },
  { id: 'travel', label: 'Travel', skills: ['Directions', 'Airport', 'Hotel', 'Restaurant', 'Shopping', 'Emergencies'] },
  { id: 'sound', label: 'Pronunciation', skills: ['Word stress', 'th sounds', 'v / w', 'Long vowels', 'Linking words', 'Intonation'] },
];

export const CEFR = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;

export const PLANS = [
  { id: 'free', name: 'Free', month: 0, year: 0, line: '15 min a week of voice · 1 language · 2 companions' },
  { id: 'pro', name: 'Pro', month: 349, year: 2499, line: 'All languages · all companions · scenarios · stories · heatmaps', recommended: true },
  { id: 'family', name: 'Family', month: 599, year: 4999, line: '4 seats · Kids mode · parent view' },
] as const;

// First questions the companion asks during the level check (English; other languages are generated).
export const ASSESS_OPENERS: Record<string, string> = {
  en: 'Hi! Let us just chat for a minute. Tell me a little about yourself.',
  hi: 'नमस्ते! चलिए थोड़ी बात करते हैं। अपने बारे में कुछ बताइए।',
};

/** Hero photos used across screens (files live in /public/img/hero). Missing files fall back gracefully. */
export const HERO = {
  welcome1: '/img/hero/welcome1.jpg', welcome2: '/img/hero/welcome2.jpg', welcome3: '/img/hero/welcome3.jpg',
  assess: '/img/hero/assess.jpg', mic: '/img/hero/mic.jpg', vocab: '/img/hero/vocab.jpg', story: '/img/hero/story.jpg',
  progress: '/img/hero/progress.jpg', membership: '/img/hero/membership.jpg', explore: '/img/hero/explore.jpg',
} as const;

// ------------------------------------------------------------------ v4 catalogues (see CONTRACT-V4.md)

/** Avatars for community calls and the leaderboard: an id plus two colours (drawn as initials on a gradient, never a photo). */
export const AVATARS = [
  { id: 'a1', from: '#8B74FF', to: '#B8A4FF' }, { id: 'a2', from: '#22D3EE', to: '#8B74FF' }, { id: 'a3', from: '#34D399', to: '#22D3EE' },
  { id: 'a4', from: '#FBBF24', to: '#FB7185' }, { id: 'a5', from: '#FB7185', to: '#8B74FF' }, { id: 'a6', from: '#60A5FA', to: '#34D399' },
  { id: 'a7', from: '#F472B6', to: '#FBBF24' }, { id: 'a8', from: '#A78BFA', to: '#22D3EE' },
] as const;
export const avatarById = (id: string) => AVATARS.find((a) => a.id === id) ?? AVATARS[0];

export const INTERESTS = ['Movies', 'Music', 'Cricket', 'Food', 'Travel', 'Technology', 'Business', 'Fitness', 'Books', 'Gaming', 'Fashion', 'Family', 'News', 'Science', 'Art', 'Spirituality'] as const;

export const CORRECTION_MODES = [
  { id: 'immediate', label: 'Right away', sub: 'Fix it as soon as I say it' },
  { id: 'after', label: 'After I finish', sub: 'Let me complete my thought first' },
  { id: 'important', label: 'Only big mistakes', sub: 'Skip the small stuff' },
  { id: 'summary', label: 'Summary at the end', sub: 'Do not stop the conversation' },
] as const;

export const GENDERS = [{ id: 'female', label: 'Woman' }, { id: 'male', label: 'Man' }, { id: 'other', label: 'Other' }, { id: 'na', label: 'Rather not say' }] as const;

export const REPORT_REASONS = [
  { id: 'harassment', label: 'Harassment or bullying' }, { id: 'inappropriate', label: 'Sexual or inappropriate talk' },
  { id: 'personal_info', label: 'Asked for personal details' }, { id: 'underage', label: 'Seems under 18' },
  { id: 'spam', label: 'Spam or selling' }, { id: 'other', label: 'Something else' },
] as const;

export type QuizSkill = 'vocabulary' | 'grammar' | 'pronunciation' | 'listening' | 'speaking' | 'conversation';
/**
 * How a game is played:
 * mcq = pick one of four · listen = hear a line, then pick · order = tap words into order · spell = tap letters into order ·
 * say = read a line aloud, scored against speech-to-text · speak = free speaking judged by the tutor ·
 * arena = existing voice game (/game/:ref) · live = tutor conversation (/live) · scenario = role-play (/scenario/:ref) ·
 * duel = community call in challenge mode (/community?mode=challenge)
 */
export type QuizEngine = 'mcq' | 'listen' | 'order' | 'spell' | 'say' | 'speak' | 'arena' | 'live' | 'scenario' | 'duel';
export interface QuizGame { id: string; title: string; blurb: string; icon: string; skill: QuizSkill; engine: QuizEngine; ref?: string; rounds: number; timed?: number; }

/** The 16 learning games. `engine` decides the screen; mcq/listen/order/spell/say/speak all run in /quiz/:id. */
export const QUIZ_GAMES: QuizGame[] = [
  { id: 'vocab', title: 'Vocabulary Challenge', blurb: 'Pick the right word for the sentence.', icon: 'BookOpen', skill: 'vocabulary', engine: 'mcq', rounds: 8 },
  { id: 'meaning', title: 'Word Meaning Quiz', blurb: 'What does this word mean?', icon: 'BookMarked', skill: 'vocabulary', engine: 'mcq', rounds: 8 },
  { id: 'grammar', title: 'Grammar Quiz', blurb: 'Choose the correct sentence.', icon: 'SpellCheck', skill: 'grammar', engine: 'mcq', rounds: 8 },
  { id: 'pronounce', title: 'Pronunciation Challenge', blurb: 'Say it clearly. We listen.', icon: 'AudioLines', skill: 'pronunciation', engine: 'say', rounds: 6 },
  { id: 'listen', title: 'Listen & Answer', blurb: 'Hear it once, then answer.', icon: 'Headphones', skill: 'listening', engine: 'listen', rounds: 6 },
  { id: 'complete', title: 'Complete the Sentence', blurb: 'Fill the gap with the best word.', icon: 'TextCursorInput', skill: 'grammar', engine: 'mcq', rounds: 8 },
  { id: 'rearrange', title: 'Sentence Rearrangement', blurb: 'Tap the words into the right order.', icon: 'ArrowLeftRight', skill: 'grammar', engine: 'order', rounds: 6 },
  { id: 'daily', title: 'Daily Speaking Challenge', blurb: 'One fresh topic every day. Speak for a minute.', icon: 'CalendarCheck', skill: 'speaking', engine: 'speak', rounds: 1, timed: 60 },
  { id: 'picture', title: 'Picture Description', blurb: 'Describe what you see.', icon: 'Image', skill: 'speaking', engine: 'speak', rounds: 2, timed: 45 },
  { id: 'storytelling', title: 'Storytelling Challenge', blurb: 'Continue the story in your own words.', icon: 'Feather', skill: 'speaking', engine: 'speak', rounds: 2, timed: 60 },
  { id: 'rapid', title: 'Rapid-Fire Questions', blurb: 'Quick answers, no overthinking.', icon: 'Zap', skill: 'vocabulary', engine: 'mcq', rounds: 12, timed: 8 },
  { id: 'conversation', title: 'Conversation Challenge', blurb: 'Keep a real chat going for 3 minutes.', icon: 'MessagesSquare', skill: 'conversation', engine: 'live', rounds: 1 },
  { id: 'spell', title: 'Spell the Word', blurb: 'Hear the word, tap the letters.', icon: 'Type', skill: 'vocabulary', engine: 'spell', rounds: 6 },
  { id: 'guess', title: 'Guess the Meaning', blurb: 'Work it out from the sentence.', icon: 'Lightbulb', skill: 'vocabulary', engine: 'mcq', rounds: 8 },
  { id: 'reallife', title: 'Real-Life Scenario', blurb: 'Handle a real situation by voice.', icon: 'Drama', skill: 'conversation', engine: 'scenario', ref: 'cafe', rounds: 1 },
  { id: 'duel', title: 'Multiplayer Speaking', blurb: 'Same topic, a real partner, live.', icon: 'Users', skill: 'conversation', engine: 'duel', rounds: 1 },
];
export const quizGameById = (id: string) => QUIZ_GAMES.find((g) => g.id === id) ?? QUIZ_GAMES[0];

export const BADGES = [
  { id: 'vocabulary', title: 'Vocabulary', how: 'Learn 50 words', icon: 'BookOpen' },
  { id: 'speaking', title: 'Speaking', how: 'Speak for 60 minutes', icon: 'Mic' },
  { id: 'confidence', title: 'Confidence', how: '7-day streak or 10 community calls', icon: 'Flame' },
  { id: 'pronunciation', title: 'Pronunciation', how: 'Score 80%+ in 5 pronunciation rounds', icon: 'AudioLines' },
  { id: 'grammar', title: 'Grammar', how: 'Score 80%+ in 10 grammar rounds', icon: 'SpellCheck' },
  { id: 'conversation', title: 'Conversation', how: 'Finish 20 conversations', icon: 'MessagesSquare' },
] as const;

export const MEDALS = [
  { id: 'bronze', title: 'Bronze', how: '60% or more', color: '#CD7F32' },
  { id: 'silver', title: 'Silver', how: '75% or more', color: '#C0C7D1' },
  { id: 'gold', title: 'Gold', how: '90% or more', color: '#F5C542' },
  { id: 'platinum', title: 'Platinum', how: 'Perfect score on Hard', color: '#9FE8F0' },
] as const;
