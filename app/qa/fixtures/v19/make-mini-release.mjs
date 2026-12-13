// Generator for the mini content release used as test data by the Adaptive Learning milestones.
// Plain node ESM, deterministic, no dependencies.  Run from app/:  node qa/fixtures/v19/make-mini-release.mjs
// Writes qa/fixtures/v19/mini-release/ (same layout as server/learning/content/, contract 4.1).
// programs/, rules/ and banned-phrases.json are byte copies of the real files in server/learning/content/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'mini-release');
const REAL = path.resolve(HERE, '../../../server/learning/content');

// ---------------------------------------------------------------- helpers
const nfc = (v) => {
  if (typeof v === 'string') return v.normalize('NFC');
  if (Array.isArray(v)) return v.map(nfc);
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = nfc(v[k]); return o; }
  return v;
};
const writeJson = (rel, obj) => {
  const f = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(nfc(obj), null, 2) + '\n', 'utf8');
};
const T = (en, hi) => (hi ? { en, hi } : { en });
const TIERS = ['support', 'core', 'stretch'];
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

// ---------------------------------------------------------------- error pattern explanations
const ERR = {
  'gram.be_verb': 'Use am with I, is with he, she, it, and are with you, we, they.',
  'gram.question_form': 'In a question the helper word comes before the subject: Where is the bus stop?',
  'gram.third_person_s': 'With he, she and it, the verb takes -s or -es: she goes, he starts.',
  'gram.prepositions': 'Use at for clock time and places, in for cities and buildings, from for the home place.',
  'gram.articles': 'Use an before a vowel sound (an engineer) and a before a consonant sound (a student).',
  'gram.tense_mix': 'Keep one tense in a sentence. For daily habits use the simple present.',
  'gram.modal': 'After can, could and would, use the plain verb: Can you repeat that?',
  'gram.past_simple': 'For finished actions use the past form: told, went, came.',
  'gram.word_order': 'English word order is subject, verb, then the rest of the sentence.',
};

// ---------------------------------------------------------------- unit data (authored language data)
// item: [key, text, type, pos, gloss, hi, example, exampleHi, difficulty, taught]
const UNITS = {
  GREET: {
    levelBand: 'A1', title: ['Greetings and names', 'अभिवादन और नाम'], canDo: 'I can greet someone, say my name and ask how they are.',
    focus: 'Clear vowels in hello and thanks.',
    items: [
      ['hello', 'hello', 'word', 'interjection', 'a word to greet someone', 'हैलो', 'Hello, I am Ravi.', 'हैलो, मैं रवि हूँ।', 1],
      ['name', 'name', 'word', 'noun', 'what people call you', 'नाम', 'My name is Asha.', 'मेरा नाम आशा है।', 1],
      ['friend', 'friend', 'word', 'noun', 'a person you know and like', 'दोस्त', 'Meera is my friend.', 'मीरा मेरी दोस्त है।', 1],
      ['morning', 'morning', 'word', 'noun', 'the early part of the day', 'सुबह', 'I drink chai in the morning.', 'मैं सुबह चाय पीता हूँ।', 1],
      ['thanks', 'thanks', 'word', 'noun', 'a word to show you are grateful', 'धन्यवाद', 'Thanks for the chai.', 'चाय के लिए धन्यवाद।', 1],
      ['sorry', 'sorry', 'word', 'adjective', 'a word you say after a mistake', 'माफ़ कीजिए', 'Sorry, I am late.', 'माफ़ कीजिए, मुझे देर हो गई।', 1],
      ['welcome', 'welcome', 'word', 'adjective', 'a kind word for a new guest', 'स्वागत', 'Welcome to our home.', 'हमारे घर में आपका स्वागत है।', 2],
      ['good_morning', 'good morning', 'phrase', 'phrase', 'a greeting for the early day', 'सुप्रभात', 'Good morning, sir.', 'सुप्रभात, सर।', 1],
      ['how_are_you', 'how are you', 'phrase', 'phrase', 'a question about how someone feels', 'आप कैसे हैं?', 'Hello, how are you?', 'हैलो, आप कैसे हैं?', 1],
      ['nice_to_meet_you', 'nice to meet you', 'phrase', 'phrase', 'polite words when you meet someone', 'आपसे मिलकर खुशी हुई', 'Nice to meet you, Asha.', 'आपसे मिलकर खुशी हुई, आशा।', 2],
      ['my_name_is', 'my name is', 'phrase', 'phrase', 'words to tell your name', 'मेरा नाम ... है', 'My name is Ravi.', 'मेरा नाम रवि है।', 1],
      ['goodbye', 'goodbye', 'word', 'interjection', 'a word you say when leaving', 'अलविदा', 'Goodbye, see you tomorrow.', 'अलविदा, कल मिलते हैं।', 1, false],
      ['see_you_tomorrow', 'see you tomorrow', 'phrase', 'phrase', 'words to say you will meet again', 'कल मिलते हैं', 'See you tomorrow at the bus stop.', 'कल बस स्टॉप पर मिलते हैं।', 2, false],
    ],
    sets: [['core', 'Greetings core', 0, 11, [0, 1]]],
    patterns: [
      ['my_name_is', 'My name is + name', 'My name is + your name', 'Use My name is to tell your name.', 'अपना नाम बताने के लिए My name is बोलें।', 'My name is Asha.', 'मेरा नाम आशा है।', ['gram.be_verb'], 'I am name Asha.', 'My name is Asha.'],
      ['how_are_you', 'How are you?', 'How + are + you?', 'Ask about a person with How are you?', 'किसी का हाल पूछने के लिए How are you? बोलें।', 'How are you, Meera?', 'मीरा, आप कैसी हैं?', ['gram.question_form'], 'How you are?', 'How are you?'],
    ],
    gram: [
      ['support', '___ are you today?', ['How', 'What', 'Who'], 0, 'gram.question_form'],
      ['support', 'I ___ Ravi.', ['am', 'is', 'are'], 0, 'gram.be_verb'],
      ['core', 'My name ___ Asha.', ['am', 'is', 'are'], 1, 'gram.be_verb'],
      ['core', 'How ___ you, Meera?', ['is', 'am', 'are'], 2, 'gram.question_form'],
      ['stretch', 'They ___ my friends from college.', ['is', 'are', 'am'], 1, 'gram.be_verb'],
      ['stretch', 'I am ___ Pune.', ['from', 'at', 'on'], 0, 'gram.prepositions'],
    ],
    order: [['support', 'My name is Ravi.'], ['core', 'How are you today?'], ['stretch', 'Nice to meet you, Asha.']],
    scripts: [
      ['meet_asha', 'Meeting Asha', 'Meeting Asha', [['A', 'Good morning! My name is Ravi.'], ['B', 'Good morning, Ravi. I am Asha.'], ['A', 'Nice to meet you, Asha.'], ['B', 'Nice to meet you too.']],
        [['support', 'What is the man\'s name?', ['Ravi', 'Asha', 'Amit'], 0], ['core', 'What does Asha say at the end?', ['Goodbye.', 'Nice to meet you too.', 'Sorry.'], 1]]],
      ['bus_stop', 'At the bus stop', 'बस स्टॉप पर', [['A', 'Hello, Meera! How are you?'], ['B', 'I am fine, thanks. And you?'], ['A', 'I am good. See you tomorrow.'], ['B', 'Goodbye!']],
        [['core', 'How is Meera?', ['She is late.', 'She is sorry.', 'She is fine.'], 2], ['stretch', 'When will they meet again?', ['Today', 'Tomorrow', 'On Sunday'], 1]]],
    ],
    speaking: [
      ['say_hello', 'support', 'Say hello and tell me your name.', ['Hello, my name is ___.', 'Nice to meet you, ___.'], [0, 1], [0], 4],
      ['meet_friend', 'core', 'Greet a new friend and ask how they are.', ['Good morning, ___.'], [8, 9], [1], 6],
      ['polite_chat', 'stretch', 'Meet a new neighbour, greet them, ask two things about them and say goodbye politely.', [], [9, 10], [0, 1], 8],
    ],
    roleplays: [['meet_maya', 'Meet Maya', 'Maya, a new classmate', 'You meet Maya in a college hall. Greet her and share your name.', ['daily', 'confidence'], 'Hi! I am Maya. What is your name?', ['say hello', 'tell your name']]],
  },
  PERSON: {
    levelBand: 'A1', title: ['About me', 'मेरे बारे में'], canDo: 'I can tell my country, age, work or study, and say simple numbers.',
    focus: 'The -ty ending in twenty and the r in country.',
    items: [
      ['country', 'country', 'word', 'noun', 'the land where you live', 'देश', 'My country is India.', 'मेरा देश भारत है।', 1],
      ['age', 'age', 'word', 'noun', 'how many years old you are', 'उम्र', 'My age is twenty.', 'मेरी उम्र बीस साल है।', 1],
      ['student', 'student', 'word', 'noun', 'a person who studies', 'विद्यार्थी', 'I am a student.', 'मैं एक विद्यार्थी हूँ।', 1],
      ['teacher', 'teacher', 'word', 'noun', 'a person who teaches', 'शिक्षक', 'My teacher is kind.', 'मेरे शिक्षक दयालु हैं।', 1],
      ['work', 'work', 'word', 'verb', 'to do a job', 'काम करना', 'I work in a shop.', 'मैं एक दुकान में काम करता हूँ।', 1],
      ['number', 'number', 'word', 'noun', 'a figure like 5 or 20', 'संख्या', 'My phone number is on this card.', 'मेरा फ़ोन नंबर इस कार्ड पर है।', 1],
      ['twenty', 'twenty', 'word', 'number', 'the number 20', 'बीस', 'I have twenty rupees.', 'मेरे पास बीस रुपये हैं।', 2],
      ['ten', 'ten', 'word', 'number', 'the number 10', 'दस', 'Ten people are on the bus.', 'बस में दस लोग हैं।', 1],
      ['i_am_from', 'I am from', 'phrase', 'phrase', 'words to say your home place', 'मैं ... से हूँ', 'I am from Jaipur.', 'मैं जयपुर से हूँ।', 1],
      ['years_old', 'years old', 'phrase', 'phrase', 'words used to tell your age', 'साल का', 'I am twenty years old.', 'मैं बीस साल का हूँ।', 2],
      ['i_work_in', 'I work in', 'phrase', 'phrase', 'words to say where you work', 'मैं ... में काम करता हूँ', 'I work in a bank.', 'मैं एक बैंक में काम करता हूँ।', 2],
      ['i_study_at', 'I study at', 'phrase', 'phrase', 'words to say where you study', 'मैं ... में पढ़ता हूँ', 'I study at a college in Delhi.', 'मैं दिल्ली के एक कॉलेज में पढ़ता हूँ।', 2],
      ['hundred', 'hundred', 'word', 'number', 'the number 100', 'सौ', 'The ticket costs one hundred rupees.', 'टिकट की कीमत सौ रुपये है।', 2, false],
      ['phone_number', 'phone number', 'phrase', 'phrase', 'the digits you call', 'फ़ोन नंबर', 'What is your phone number?', 'आपका फ़ोन नंबर क्या है?', 2, false],
    ],
    sets: [['facts', 'Facts about me', 0, 8, [0, 1]], ['self_intro', 'Self-introduction', 4, 12, [0, 1]], ['numbers', 'Numbers', 3, 12, [2]]],
    patterns: [
      ['i_am', 'I am + job, age or place', 'I + am + job / age', 'Use I am to say your job or your age.', 'अपना काम या उम्र बताने के लिए I am बोलें।', 'I am a student.', 'मैं एक विद्यार्थी हूँ।', ['gram.be_verb'], 'I student.', 'I am a student.'],
      ['i_work_in', 'I work in / I study at', 'I + work in / study at + place', 'Use in for a city or a building, and at for a college.', 'शहर या इमारत के लिए in और कॉलेज के लिए at बोलें।', 'I work in a bank.', 'मैं एक बैंक में काम करता हूँ।', ['gram.prepositions'], 'I work on a bank.', 'I work in a bank.'],
      ['how_old', 'How old are you?', 'How old + are + you?', 'Ask the age of a person with How old are you?', 'उम्र पूछने के लिए How old are you? बोलें।', 'How old are you?', 'आपकी उम्र कितनी है?', ['gram.question_form'], 'How old you are?', 'How old are you?'],
    ],
    gram: [
      ['support', 'I ___ a student.', ['am', 'is', 'are'], 0, 'gram.be_verb'],
      ['support', 'How old ___ you?', ['is', 'are', 'am'], 1, 'gram.question_form'],
      ['core', 'She ___ twenty years old.', ['are', 'am', 'is'], 2, 'gram.be_verb'],
      ['core', 'I work ___ a bank.', ['in', 'on', 'under'], 0, 'gram.prepositions'],
      ['stretch', 'My brother ___ in a shop in Pune.', ['work', 'works', 'working'], 1, 'gram.third_person_s'],
      ['stretch', 'I am ___ engineer.', ['a', 'the', 'an'], 2, 'gram.articles'],
    ],
    order: [['support', 'I am from India.'], ['core', 'I work in a bank in Pune.'], ['stretch', 'I study at a college in Delhi.']],
    scripts: [
      ['new_classmate', 'A new classmate', 'नया सहपाठी', [['A', 'Hi, where are you from?'], ['B', 'I am from Jaipur. I am twenty years old.'], ['A', 'What do you do?'], ['B', 'I study at a college in Delhi.']],
        [['support', 'Where is the speaker from?', ['Delhi', 'Pune', 'Jaipur'], 2], ['core', 'How old is the speaker?', ['Twelve', 'Twenty', 'Thirty'], 1]]],
      ['phone_number', 'A phone number', 'फ़ोन नंबर', [['A', 'What is your phone number?'], ['B', 'My number is nine, eight, one, two, three, four, five, six, seven, zero.'], ['A', 'Nine, eight, one, two, three. Is that right?'], ['B', 'Yes, that is right. Thank you.']],
        [['core', 'What does A ask for?', ['A phone number', 'A bus ticket', 'A name'], 0], ['stretch', 'What is the first number?', ['Eight', 'One', 'Nine'], 2]]],
    ],
    speaking: [
      ['my_facts', 'support', 'Tell me your name, age and country.', ['I am ___ years old.', 'I am from ___.'], [0, 1, 8, 9], [0], 4],
      ['my_work', 'core', 'Tell me about your work or study in four sentences.', ['I study at ___.'], [2, 4, 10, 11], [1], 6],
      ['intro_60', 'stretch', 'Give a one-minute introduction about yourself: name, age, place, work or study.', [], [0, 1, 8, 9], [0, 1], 8],
    ],
    roleplays: [['new_colleague', 'New colleague at the tea stall', 'a new colleague', 'You meet a new colleague at a tea stall and exchange simple details.', ['work', 'daily'], 'Hello! Where are you from?', ['say where you are from', 'say your work']]],
  },
  ROUTINE: {
    levelBand: 'A1', title: ['Daily routine and time', 'दिनचर्या और समय'], canDo: 'I can say what I do every day and tell the time.',
    focus: 'The -s ending in starts and goes.',
    items: [
      ['wake_up', 'wake up', 'word', 'verb', 'to stop sleeping', 'जागना', 'I wake up at six.', 'मैं छह बजे जागता हूँ।', 1],
      ['breakfast', 'breakfast', 'word', 'noun', 'the first meal of the day', 'नाश्ता', 'We eat breakfast at eight.', 'हम आठ बजे नाश्ता करते हैं।', 1],
      ['bus', 'bus', 'word', 'noun', 'a big vehicle for many people', 'बस', 'I go to work by bus.', 'मैं बस से काम पर जाता हूँ।', 1],
      ['study', 'study', 'word', 'verb', 'to learn from books', 'पढ़ाई करना', 'I study in the evening.', 'मैं शाम को पढ़ाई करता हूँ।', 1],
      ['start', 'start', 'word', 'verb', 'to begin something', 'शुरू करना', 'I start work at nine.', 'मैं नौ बजे काम शुरू करता हूँ।', 1],
      ['sleep', 'sleep', 'word', 'verb', 'to rest with closed eyes', 'सोना', 'I sleep at eleven.', 'मैं ग्यारह बजे सोता हूँ।', 1],
      ['evening', 'evening', 'word', 'noun', 'the time after the afternoon', 'शाम', 'I drink chai in the evening.', 'मैं शाम को चाय पीता हूँ।', 1],
      ['always', 'always', 'word', 'adverb', 'every time, without a break', 'हमेशा', 'I always walk to the market.', 'मैं हमेशा बाज़ार पैदल जाता हूँ।', 2],
      ['get_ready', 'get ready', 'phrase', 'phrase', 'to prepare yourself for something', 'तैयार होना', 'I get ready in twenty minutes.', 'मैं बीस मिनट में तैयार हो जाता हूँ।', 2],
      ['every_day', 'every day', 'phrase', 'phrase', 'on each day of the week', 'हर दिन', 'I walk every day.', 'मैं हर दिन पैदल चलता हूँ।', 1],
      ['what_time_is_it', 'what time is it', 'phrase', 'phrase', 'a question to ask the clock time', 'क्या समय हुआ है?', 'Excuse me, what time is it?', 'सुनिए, क्या समय हुआ है?', 1],
      ['half_past', 'half past', 'phrase', 'phrase', 'thirty minutes after the hour', 'साढ़े', 'It is half past nine.', 'साढ़े नौ बजे हैं।', 2],
      ['night', 'night', 'word', 'noun', 'the dark part of the day', 'रात', 'I sleep early at night.', 'मैं रात को जल्दी सोता हूँ।', 1, false],
      ['on_sundays', 'on Sundays', 'phrase', 'phrase', 'every Sunday of the year', 'रविवार को', 'I rest on Sundays.', 'मैं रविवार को आराम करता हूँ।', 2, false],
    ],
    sets: [['habits', 'Habits (I, you, we, they)', 0, 8, [0, 2]], ['third_person', 'He, she, it', 2, 10, [1]], ['time', 'Time and appointments', 4, 12, [2, 0]]],
    patterns: [
      ['present_simple', 'I / you / we / they + verb', 'I / You / We / They + verb', 'For daily habits use the simple present: I wake up at six.', 'रोज़ की आदतों के लिए सिंपल प्रेज़ेंट इस्तेमाल करें।', 'We drink chai every evening.', 'हम हर शाम चाय पीते हैं।', ['gram.tense_mix'], 'I am wake up at six.', 'I wake up at six.'],
      ['third_person_s', 'He / she / it + verb-s', 'He / She / It + verb + s', 'Add -s or -es after he, she and it.', 'he, she, it के साथ क्रिया में -s या -es जोड़ें।', 'She starts work at nine.', 'वह नौ बजे काम शुरू करती है।', ['gram.third_person_s'], 'He go to college.', 'He goes to college.'],
      ['time_at', 'at + time', 'at + clock time', 'Use at before a clock time: at six, at half past nine.', 'घड़ी के समय से पहले at लगाएँ।', 'The bus leaves at eight.', 'बस आठ बजे निकलती है।', ['gram.prepositions'], 'I wake up in six.', 'I wake up at six.'],
    ],
    gram: [
      ['support', 'I ___ up at six.', ['wake', 'wakes', 'waking'], 0, 'gram.third_person_s'],
      ['support', 'The bus leaves ___ eight.', ['in', 'at', 'on'], 1, 'gram.prepositions'],
      ['core', 'She ___ breakfast at nine.', ['eat', 'eating', 'eats'], 2, 'gram.third_person_s'],
      ['core', 'We ___ chai every evening.', ['drink', 'drinks', 'drinking'], 0, 'gram.tense_mix'],
      ['stretch', 'He ___ to college by bus.', ['go', 'goes', 'going'], 1, 'gram.third_person_s'],
      ['stretch', 'My father ___ work at ten.', ['start', 'starting', 'starts'], 2, 'gram.third_person_s'],
    ],
    order: [['support', 'I wake up at six.'], ['core', 'She starts work at nine.'], ['stretch', 'He goes to college by bus every day.']],
    scripts: [
      ['three_people', 'Three routines', 'तीन दिनचर्याएँ', [['A', 'What time does Ravi start work?'], ['B', 'He starts at nine. He goes by bus.'], ['A', 'And his sister?'], ['B', 'She wakes up at six and studies in the evening.']],
        [['support', 'What time does Ravi start work?', ['Eight', 'Nine', 'Ten'], 1], ['core', 'How does Ravi go to work?', ['By car', 'On foot', 'By bus'], 2]]],
      ['sunday_plan', 'Sunday plan', 'रविवार की योजना', [['A', 'What do you do on Sundays?'], ['B', 'I sleep late and drink chai with my family.'], ['A', 'Do you study?'], ['B', 'Yes, I study for one hour in the evening.']],
        [['core', 'What does the speaker drink?', ['Milk', 'Chai', 'Juice'], 1], ['stretch', 'How long does the speaker study?', ['Two hours', 'Thirty minutes', 'One hour'], 2]]],
    ],
    speaking: [
      ['my_morning', 'support', 'Tell me what you do in the morning.', ['I wake up at ___.', 'I eat breakfast at ___.'], [0, 1, 4], [0], 4],
      ['describe_three', 'core', 'Tell me what three people in your family do every day.', ['My brother ___ at ___.'], [4, 9, 10], [1, 2], 6],
      ['week_plan', 'stretch', 'Describe your week from Monday to Sunday, with times.', [], [3, 6, 11], [0, 2], 8],
    ],
    roleplays: [['phone_friend', 'Phone chat with a friend', 'a friend', 'You call a friend and talk about what your sister does every day.', ['daily', 'study'], 'Hi! What are you doing today?', ['ask about their day', 'use he/she verb-s']]],
  },
  QUESTIONS: {
    levelBand: 'A1', title: ['Asking questions', 'सवाल पूछना'], canDo: 'I can ask simple questions about people, places, time and price.',
    focus: 'A rising tone at the end of yes-no questions.',
    items: [
      ['who', 'who', 'word', 'pronoun', 'a word to ask about a person', 'कौन', 'Who is that man?', 'वह आदमी कौन है?', 1],
      ['what', 'what', 'word', 'pronoun', 'a word to ask about a thing', 'क्या', 'What is this?', 'यह क्या है?', 1],
      ['where', 'where', 'word', 'adverb', 'a word to ask about a place', 'कहाँ', 'Where is the bus stop?', 'बस स्टॉप कहाँ है?', 1],
      ['when', 'when', 'word', 'adverb', 'a word to ask about time', 'कब', 'When does the shop open?', 'दुकान कब खुलती है?', 1],
      ['why', 'why', 'word', 'adverb', 'a word to ask for a reason', 'क्यों', 'Why are you late?', 'आप देर से क्यों आए?', 1],
      ['which', 'which', 'word', 'pronoun', 'a word to choose from a group', 'कौन सा', 'Which bus goes to Pune?', 'कौन सी बस पुणे जाती है?', 2],
      ['ask', 'ask', 'word', 'verb', 'to put a question to someone', 'पूछना', 'May I ask a question?', 'क्या मैं एक सवाल पूछ सकता हूँ?', 1],
      ['answer', 'answer', 'word', 'noun', 'what you say after a question', 'उत्तर', 'Please give the answer.', 'कृपया उत्तर दीजिए।', 1],
      ['how_much', 'how much', 'phrase', 'phrase', 'a question about price or amount', 'कितना', 'How much is this?', 'यह कितने का है?', 1],
      ['how_many', 'how many', 'phrase', 'phrase', 'a question about a number of things', 'कितने', 'How many tickets do you need?', 'आपको कितने टिकट चाहिए?', 2],
      ['can_i_ask', 'can I ask', 'phrase', 'phrase', 'polite words before a question', 'क्या मैं पूछ सकता हूँ', 'Can I ask a question?', 'क्या मैं एक सवाल पूछ सकता हूँ?', 2],
      ['do_you_speak', 'do you speak', 'phrase', 'phrase', 'a question about a language', 'क्या आप ... बोलते हैं', 'Do you speak Hindi?', 'क्या आप हिंदी बोलते हैं?', 1],
      ['question', 'question', 'word', 'noun', 'words you ask to learn something', 'सवाल', 'I have one question.', 'मेरे पास एक सवाल है।', 1, false],
      ['excuse_me', 'excuse me', 'phrase', 'phrase', 'polite words to get attention', 'सुनिए', 'Excuse me, where is the station?', 'सुनिए, स्टेशन कहाँ है?', 1, false],
    ],
    sets: [['core', 'Questions core', 0, 12, [0, 1]]],
    patterns: [
      ['wh_question', 'Wh- + is/are + noun?', 'Wh- word + is/are + noun?', 'Put the question word first, then is or are: Where is the bus stop?', 'सवाल वाला शब्द पहले आता है, फिर is या are।', 'Where is the ticket counter?', 'टिकट काउंटर कहाँ है?', ['gram.question_form'], 'Where the bus stop is?', 'Where is the bus stop?'],
      ['do_question', 'Do / Does + subject + verb?', 'Do / Does + subject + verb?', 'For yes-no questions use Do or Does first: Do you like chai?', 'हाँ-ना वाले सवाल Do या Does से शुरू करें।', 'Do you like chai?', 'क्या आपको चाय पसंद है?', ['gram.question_form'], 'You like chai?', 'Do you like chai?'],
    ],
    gram: [
      ['support', '___ is the bus stop?', ['Why', 'Where', 'Who'], 1, 'gram.question_form'],
      ['support', '___ is your name?', ['What', 'Where', 'When'], 0, 'gram.question_form'],
      ['core', 'Where ___ the ticket counter?', ['do', 'are', 'is'], 2, 'gram.question_form'],
      ['core', '___ you speak Hindi?', ['Does', 'Do', 'Are'], 1, 'gram.question_form'],
      ['stretch', 'How ___ tickets do you need?', ['much', 'many', 'long'], 1, 'gram.question_form'],
      ['stretch', 'When ___ the shop open?', ['do', 'is', 'does'], 2, 'gram.question_form'],
    ],
    order: [['support', 'Where is the bus stop?'], ['core', 'Do you speak Hindi?'], ['stretch', 'How much is a ticket to Pune?']],
    scripts: [
      ['at_station', 'At the station', 'स्टेशन पर', [['A', 'Excuse me, where is the ticket counter?'], ['B', 'It is near the gate.'], ['A', 'How much is a ticket to Pune?'], ['B', 'It is one hundred and fifty rupees.']],
        [['support', 'Where is the ticket counter?', ['Near the shop', 'Near the gate', 'Near the bus'], 1], ['core', 'How much is the ticket?', ['100 rupees', '50 rupees', '150 rupees'], 2]]],
      ['chai_stall', 'At the chai stall', 'चाय की दुकान पर', [['A', 'Do you have chai?'], ['B', 'Yes, we do. How many cups do you want?'], ['A', 'Two cups, please.'], ['B', 'Okay. That is twenty rupees.']],
        [['core', 'How many cups does A want?', ['Two', 'Three', 'One'], 0], ['stretch', 'How much does A pay?', ['30 rupees', '10 rupees', '20 rupees'], 2]]],
    ],
    speaking: [
      ['ask_basic', 'support', 'Ask me two simple questions with who and what.', ['Who is ___?', 'What is ___?'], [0, 1], [0], 4],
      ['ask_station', 'core', 'You are at a station. Ask for the place, the time and the price.', ['Where is ___?'], [2, 3, 8], [0, 1], 6],
      ['interview', 'stretch', 'Interview me about my day. Ask five different questions.', [], [0, 1, 2, 3, 9], [0, 1], 8],
    ],
    roleplays: [['ticket_counter', 'Station enquiry', 'a ticket clerk', 'You are at a station. Ask the clerk about the bus, the time and the price.', ['travel', 'daily'], 'Yes, how can I help you?', ['ask where and when', 'ask the price']]],
  },
  OPENCONV: {
    levelBand: 'B1', title: ['Open conversation and mock tests', 'खुली बातचीत और अभ्यास परीक्षण'], canDo: 'I can talk about a topic, give my opinion and ask for help when I do not understand.',
    focus: 'Slow, clear pauses between linked ideas.',
    items: [
      ['goal', 'goal', 'word', 'noun', 'something you want to reach', 'लक्ष्य', 'My goal is to speak clearly.', 'मेरा लक्ष्य साफ़ बोलना है।', 2],
      ['topic', 'topic', 'word', 'noun', 'the subject of a talk', 'विषय', 'Choose a topic you like.', 'अपनी पसंद का विषय चुनिए।', 2],
      ['opinion', 'opinion', 'word', 'noun', 'what you think about something', 'राय', 'My opinion is simple.', 'मेरी राय सीधी-सादी है।', 2],
      ['plan', 'plan', 'word', 'noun', 'an idea of what you will do', 'योजना', 'I have a plan for Sunday.', 'रविवार के लिए मेरी एक योजना है।', 1],
      ['problem', 'problem', 'word', 'noun', 'something that is difficult', 'समस्या', 'I have a problem with my phone.', 'मेरे फ़ोन में एक समस्या है।', 2],
      ['explain', 'explain', 'word', 'verb', 'to make something clear', 'समझाना', 'Can you explain this word?', 'क्या आप यह शब्द समझा सकते हैं?', 2],
      ['example', 'example', 'word', 'noun', 'a case that shows an idea', 'उदाहरण', 'Let me give an example.', 'मैं एक उदाहरण देता हूँ।', 2],
      ['repeat', 'repeat', 'word', 'verb', 'to say something again', 'दोहराना', 'Please repeat that slowly.', 'कृपया उसे धीरे-धीरे दोहराइए।', 1],
      ['in_my_opinion', 'in my opinion', 'phrase', 'phrase', 'words to start your view', 'मेरी राय में', 'In my opinion, the bus is faster.', 'मेरी राय में बस ज़्यादा तेज़ है।', 2],
      ['for_example', 'for example', 'phrase', 'phrase', 'words to introduce a case', 'उदाहरण के लिए', 'For example, I pay by UPI.', 'उदाहरण के लिए, मैं यूपीआई से भुगतान करता हूँ।', 2],
      ['sorry_can_you_repeat', 'sorry, can you repeat', 'phrase', 'phrase', 'a polite way to ask again', 'माफ़ कीजिए, क्या आप दोहरा सकते हैं', 'Sorry, can you repeat that?', 'माफ़ कीजिए, क्या आप उसे दोहरा सकते हैं?', 2],
      ['let_me_think', 'let me think', 'phrase', 'phrase', 'words you say to get time', 'मुझे सोचने दीजिए', 'Let me think for a second.', 'मुझे एक पल सोचने दीजिए।', 2],
      ['slowly', 'slowly', 'word', 'adverb', 'not fast, with small steps', 'धीरे-धीरे', 'Please speak slowly.', 'कृपया धीरे-धीरे बोलिए।', 1, false],
      ['on_the_other_hand', 'on the other hand', 'phrase', 'phrase', 'words to show a different side', 'दूसरी ओर', 'On the other hand, a bus is cheaper.', 'दूसरी ओर, बस सस्ती है।', 3, false],
    ],
    sets: [['challenge', 'Conversation challenge', 0, 8, []], ['final', 'Final assessment', 2, 10, []], ['open_chat', 'Open chat', 4, 12, []], ['mock', 'Mock conversation', 0, 12, []]],
    patterns: [],
    gram: [
      ['support', '___ example, I pay by UPI.', ['At', 'For', 'On'], 1, 'gram.prepositions'],
      ['support', 'I ___ that the bus is late.', ['think', 'thinks', 'thinking'], 0, 'gram.tense_mix'],
      ['core', 'Can you ___ that, please?', ['repeating', 'repeated', 'repeat'], 2, 'gram.modal'],
      ['core', 'In my opinion, the metro ___ faster.', ['are', 'is', 'am'], 1, 'gram.be_verb'],
      ['stretch', 'I ___ like to answer your question.', ['would', 'am', 'do'], 0, 'gram.modal'],
      ['stretch', 'She ___ me about her plan yesterday.', ['tell', 'telling', 'told'], 2, 'gram.past_simple'],
    ],
    order: [['support', 'Let me think for a second.'], ['core', 'Sorry, can you repeat that?'], ['stretch', 'In my opinion, the bus is cheaper.']],
    scripts: [
      ['clinic_visit', 'A clinic visit', 'क्लिनिक में', [['A', 'Good morning. What is the problem?'], ['B', 'I have a bad cough. Can you help me?'], ['A', 'Yes. Please sit down. How long do you have it?'], ['B', 'For three days.']],
        [['support', 'What is the problem?', ['A broken phone', 'A cough', 'A late bus'], 1], ['core', 'For how many days?', ['Three', 'Five', 'Two'], 0]]],
      ['ticket_counter', 'At the ticket counter', 'टिकट काउंटर पर', [['A', 'I want two tickets for Jaipur.'], ['B', 'Sorry, the morning bus is full.'], ['A', 'Can you repeat that, please?'], ['B', 'The morning bus is full. The evening bus has seats.']],
        [['core', 'Which bus has seats?', ['The morning bus', 'No bus', 'The evening bus'], 2], ['stretch', 'What does A ask B to do?', ['Open the door', 'Repeat the answer', 'Give a discount'], 1]]],
    ],
    speaking: [
      ['topic_chai', 'support', 'Tell me one thing you like about chai.', ['I like chai because ___.'], [1, 2], [], 4],
      ['topic_city', 'core', 'Talk about your city. Give an opinion and an example.', ['In my opinion, ___.', 'For example, ___.'], [2, 8, 9], [], 6],
      ['topic_future', 'stretch', 'Talk about a plan for next year and explain why it matters to you.', [], [0, 3, 5], [], 8],
    ],
    roleplays: [
      ['clinic_visit', 'Clinic visit', 'a clinic receptionist', 'You visit a clinic. Explain your problem and answer the questions.', ['daily', 'study'], 'Good morning. How can I help you?', ['explain the problem', 'ask for help']],
      ['ticket_counter', 'Ticket counter', 'a ticket clerk', 'You buy two bus tickets and ask the clerk to repeat the time.', ['travel', 'confidence'], 'Hello. Where do you want to go?', ['ask for tickets', 'ask to repeat']],
      ['job_chat', 'Short job chat', 'a hiring manager', 'You talk about your goal and your experience in a short job chat.', ['work', 'confidence'], 'Hello. Tell me about your goal.', ['state your goal', 'give an example']],
    ],
  },
};
const UNIT_ORDER = ['GREET', 'PERSON', 'ROUTINE', 'QUESTIONS', 'OPENCONV'];

// ---------------------------------------------------------------- build units
const itemIdOf = (code, it) => `${code.toLowerCase()}.${it[2] === 'word' ? 'v' : 'f'}.${it[0]}`;
const pickOptions = (arr, idx, n, ans) => {
  // deterministic distractors: following entries; correct answer inserted at position `ans`
  const others = [];
  for (let k = 1; others.length < n - 1 && k < arr.length; k++) {
    const v = arr[(idx + k) % arr.length];
    if (v !== arr[idx] && !others.includes(v)) others.push(v);
  }
  others.splice(ans % n, 0, arr[idx]);
  return others;
};
const replaceCI = (sentence, text) => {
  const i = sentence.toLowerCase().indexOf(text.toLowerCase());
  if (i < 0) throw new Error(`example "${sentence}" does not contain "${text}"`);
  return sentence.slice(0, i) + '___' + sentence.slice(i + text.length);
};

const unitIds = {}; // code -> {items:{taught:[ids], untaught:[ids]}, patterns, prompts, scripts, roleplays}
function buildUnit(code) {
  const u = UNITS[code];
  const lc = code.toLowerCase();
  const items = u.items.map((it) => ({
    id: itemIdOf(code, it), type: it[2], text: it[1], pos: it[3], gloss: it[4], meanings: { hi: it[5] },
    examples: [{ text: it[6], meanings: { hi: it[7] } }], difficulty: it[8], taught: it[9] !== false,
  }));
  const taught = items.filter((i) => i.taught);
  const untaught = items.filter((i) => !i.taught);
  const patterns = u.patterns.map((p) => ({
    id: `${lc}.p.${p[0]}`, title: T(p[1]), formula: p[2], explain: T(p[3], p[4]),
    examples: [{ text: p[5], meanings: { hi: p[6] } }], errorKeys: p[7], commonErrors: [{ wrong: p[8], right: p[9] }],
  }));
  const sets = u.sets.map((s) => ({
    key: s[0], title: T(s[1]),
    itemIds: [...taught.slice(s[2], s[3]).map((i) => i.id), ...untaught.map((i) => i.id)],
    patternIds: s[4].map((k) => patterns[k]?.id).filter(Boolean),
  }));
  if (!sets.some((s) => s.key === 'core')) {
    sets.push({ key: 'core', title: T('All items'), itemIds: items.map((i) => i.id), patternIds: patterns.map((p) => p.id) });
  }
  const listening = u.scripts.map((s) => ({
    id: `${lc}.l.${s[0]}`, title: T(s[1], s[2]), script: s[3].map(([speaker, text]) => ({ speaker, text })),
    speeds: { slow: 0.8, normal: 1.0 },
    questions: s[4].map((q, i) => ({ id: `${lc}.l.${s[0]}.q${i + 1}`, type: 'mcq', tier: q[0], prompt: T(q[1]), options: q[2], answer: q[3] })),
  }));
  const speaking = u.speaking.map((s) => ({
    id: `${lc}.s.${s[0]}`, tier: s[1], prompt: T(s[2]), frames: s[3],
    targetItemIds: s[4].map((k) => taught[k % taught.length].id), targetPatternIds: s[5].map((k) => patterns[k]?.id).filter(Boolean),
    expectedTurns: s[6], pronunciationFocus: null,
  }));
  const roleplays = u.roleplays.map((r) => ({
    id: `${lc}.r.${r[0]}`, title: T(r[1]), aiRole: r[2], learnerRole: 'you', situation: T(r[3]), goalTags: r[4], openingLine: r[5],
    tiers: {
      support: { aiSpeed: 'slow', hints: true, turns: 4 },
      core: { aiSpeed: 'normal', hints: false, turns: 6 },
      stretch: { aiSpeed: 'fast', hints: false, turns: 8, twist: T('The other person changes the plan at the last moment.') },
    },
    objectives: r[6],
  }));

  // exercises (graded by the server)
  const ex = [];
  let n = 0;
  const nid = () => `${lc}.x.${String(++n).padStart(3, '0')}`;
  const glosses = taught.map((i) => i.gloss);
  const his = taught.map((i) => i.meanings.hi);
  const texts = taught.map((i) => i.text);
  taught.forEach((it, i) => {
    const eText = it.examples[0].text;
    const ans = i % 4;
    ex.push({
      id: nid(), kind: 'mcq_meaning', tier: 'support', skill: 'vocabulary', itemRefs: [it.id],
      prompt: T(`Choose the meaning of "${it.text}".`), options: pickOptions(glosses, i, 4, ans), answer: ans,
      explain: T(`"${it.text}" means: ${it.gloss}.`),
    });
    const ans2 = (i + 1) % 4;
    ex.push({
      id: nid(), kind: 'mcq_meaning', tier: 'core', skill: 'vocabulary', itemRefs: [it.id],
      prompt: T(`What does "${it.text}" mean in Hindi?`), options: pickOptions(his, i, 4, ans2), answer: ans2,
      explain: T(`"${it.text}" means ${it.meanings.hi}. Example: ${eText}`),
    });
    const ans3 = (i + 2) % 4;
    ex.push({
      id: nid(), kind: 'gap_fill', tier: 'stretch', skill: 'vocabulary', itemRefs: [it.id],
      prompt: T('Choose the word or words that fit the gap.'), stem: replaceCI(eText, it.text), options: pickOptions(texts, i, 4, ans3), answer: ans3,
      explain: T(`The sentence is: ${eText}`),
    });
  });
  taught.forEach((it) => {
    const e = it.examples[0].text;
    ex.push({ id: nid(), kind: 'say_it', tier: 'support', skill: 'pronunciation', itemRefs: [it.id], prompt: T('Say this word or phrase clearly. Listen first, then repeat.'), target: it.text, explain: T(`Aim to be clear, not fast: "${it.text}".`) });
    ex.push({ id: nid(), kind: 'say_it', tier: 'core', skill: 'pronunciation', itemRefs: [it.id], prompt: T('Say this sentence clearly.'), target: e, explain: T(`Say the whole sentence in one smooth line: ${e}`) });
    ex.push({ id: nid(), kind: 'say_it', tier: 'stretch', skill: 'pronunciation', itemRefs: [it.id], prompt: T('Say this sentence at a normal speed without stopping.'), target: e, explain: T(`Keep a steady rhythm: ${e}`) });
  });
  // listening: two listen_pick per tier from taught items
  TIERS.forEach((tier, ti) => {
    [0, 1].forEach((k) => {
      const i = (ti * 3 + k * 5) % taught.length;
      const ans = (i + k) % 4;
      ex.push({
        id: nid(), kind: 'listen_pick', tier, skill: 'listening', itemRefs: [taught[i].id],
        prompt: T('Listen and pick the word or phrase you hear.'), audio: taught[i].text, options: pickOptions(texts, i, 4, ans), answer: ans,
        explain: T(`You should hear: "${taught[i].text}".`),
      });
    });
  });
  // grammar
  u.gram.forEach((g) => {
    ex.push({
      id: nid(), kind: 'gap_fill', tier: g[0], skill: 'grammar', itemRefs: [],
      prompt: T('Choose the word or words that fit the gap.'), stem: g[1], options: g[2], answer: g[3], explain: T(ERR[g[4]]),
    });
  });
  u.order.forEach(([tier, sentence]) => {
    const words = sentence.split(' ');
    const len = words.length;
    const tokens = words.map((_, i) => words[(i + 1) % len]); // rotated by one
    const answer = words.map((_, j) => (j - 1 + len) % len);   // index in tokens of the j-th word
    ex.push({
      id: nid(), kind: 'order_words', tier, skill: 'grammar', itemRefs: [],
      prompt: T('Put the words in the right order to make a sentence.'), tokens, answer, explain: T(`Correct order: ${sentence}`),
    });
  });

  const unit = {
    schema: 'bolo.unit/1', version: 1, lang: 'en', code, status: 'draft', levelBand: u.levelBand,
    title: T(u.title[0], u.title[1]), canDo: T(u.canDo),
    sets, items, patterns, listening, speaking, roleplays, exercises: ex,
  };
  unitIds[code] = {
    taught: taught.map((i) => i.id), untaught: untaught.map((i) => i.id), sets: Object.fromEntries(sets.map((s) => [s.key, s])),
    patterns: patterns.map((p) => p.id), prompts: speaking.map((s) => s.id), scripts: listening.map((s) => s.id),
    roleplays: roleplays.map((r) => r.id), focus: u.focus, unit,
  };
  return unit;
}
const UNIT_FILES = {};
for (const c of UNIT_ORDER) { UNIT_FILES[c] = buildUnit(c); writeJson(`units/en/${c}.json`, UNIT_FILES[c]); }

// ---------------------------------------------------------------- copy the real programs / rules / banned phrases
const COPIES = ['programs/p20.json', 'programs/p30.json', 'programs/p45.json', 'rules/adaptation.rules.json', 'banned-phrases.json'];
const missing = [];
for (const rel of COPIES) {
  const src = path.join(REAL, rel);
  if (fs.existsSync(src)) { fs.mkdirSync(path.dirname(path.join(OUT, rel)), { recursive: true }); fs.copyFileSync(src, path.join(OUT, rel)); }
  else missing.push(rel);
}
const readProgram = (code) => {
  const f = path.join(OUT, 'programs', `${code}.json`);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
};

// Fallback program facts (contract 4.3) used only when the real file is not there yet.
const FALLBACK = {
  p20: { durationDays: 20, newItemsCap: 12, exposureExtra: 4, phases: [['ph1', 1, 5], ['ph2', 6, 10], ['ph3', 11, 15], ['ph4', 16, 20]],
    milestones: [['cp1', 5, 'checkpoint'], ['cp2', 10, 'checkpoint'], ['cp3', 15, 'checkpoint'], ['final', 20, 'final']] },
  p30: { durationDays: 30, newItemsCap: 10, exposureExtra: 4, phases: [['wk1', 1, 7], ['wk2', 8, 14], ['wk3', 15, 21], ['wk4', 22, 30]],
    milestones: [['cp1', 6, 'checkpoint'], ['cp2', 13, 'checkpoint'], ['lc1', 17, 'listening_check'], ['cp3', 20, 'checkpoint'], ['repair', 28, 'repair'], ['final', 30, 'final']] },
  p45: { durationDays: 45, newItemsCap: 8, exposureExtra: 4, phases: [['s1', 1, 9], ['s2', 10, 18], ['s3', 19, 27], ['s4', 28, 36], ['s5', 37, 45]],
    milestones: [['stage1', 9, 'stage'], ['stage2', 18, 'stage'], ['stage3', 27, 'stage'], ['stage4', 36, 'stage'], ['final', 45, 'final']] },
};
function programFacts(code) {
  const p = readProgram(code);
  if (!p) {
    const f = FALLBACK[code];
    return { durationDays: f.durationDays, cap: f.newItemsCap, extra: f.exposureExtra, phases: f.phases.map(([key, a, b]) => ({ key, days: [a, b] })),
      milestones: f.milestones.map(([key, day, kind]) => ({ key, day, kind })) };
  }
  return { durationDays: p.durationDays, cap: p.newItemsCap, extra: p.exposureExtra, phases: p.phases, milestones: p.milestones };
}

// ---------------------------------------------------------------- day card templates
const SPEAK = {
  GREET: ['Greet three people in English and tell each one your name.', 'Role-play a polite first meeting and use two greeting phrases.', 'Say hello, ask how the other person is, and say goodbye politely.'],
  PERSON: ['Tell a partner your name, age, country and work or study.', 'Introduce yourself in six clear sentences with numbers.', 'Give a short self-introduction and ask one question back.'],
  ROUTINE: ['Describe your own day from morning to night with clock times.', 'Describe the routine of three family members or friends.', 'Tell a partner what you do every day after work or college.'],
  QUESTIONS: ['Ask five different questions with who, what, where, when and why.', 'Ask a partner about their day using at least four question words.', 'Ask for a place, a time and a price in one short talk.'],
  OPENCONV: ['Talk about one topic for two minutes and give an example.', 'Share your opinion on a topic and answer a follow-up question.', 'Speak freely about a plan and ask for repetition when needed.'],
};
const LISTEN = {
  GREET: ['Hear short greetings and pick the right reply for each one.', 'Listen to two people meet and note their names.', 'Hear a morning chat and answer two short questions.'],
  PERSON: ['Hear two people share facts about themselves and match the details.', 'Listen for ages, cities and jobs in a short talk.', 'Hear a phone number and write the digits you catch.'],
  ROUTINE: ['Hear three short routines and match each one to a person.', 'Listen for clock times in a talk about a busy day.', 'Hear a weekend plan and answer two short questions.'],
  QUESTIONS: ['Hear short questions at a station and pick the right answer.', 'Listen to a shop chat and catch the price and the number.', 'Hear four questions and match each with its answer.'],
  OPENCONV: ['Hear a clinic visit and answer three detail questions.', 'Listen to a ticket counter chat and note the problem.', 'Hear a short opinion talk and find the main idea.'],
};
const ROLE = {
  GREET: ['Meet a new classmate and share your name and how you feel.', 'Greet a neighbour in the morning and ask about their day.', 'Welcome a guest at your door and offer chai politely.'],
  PERSON: ['Meet a new colleague and exchange your age, city and work.', 'Fill a simple form by answering a clerk about yourself.', 'Talk to a new friend at college about your study.'],
  ROUTINE: ['Phone a friend and tell them what your sister does every day.', 'Plan a meeting time with a friend for later this week.', 'Compare your morning with a classmate who wakes up early.'],
  QUESTIONS: ['Ask a ticket clerk for the bus, the time and the price.', 'Ask a shopkeeper about three things and their prices.', 'Interview a new student and ask five clear questions.'],
  OPENCONV: ['Visit a clinic, explain your problem and answer questions.', 'Buy two bus tickets and ask the clerk to repeat the time.', 'Join a short job chat and talk about your goal.'],
};
const HOME = {
  GREET: ['Write six greeting lines you can use tomorrow.', 'Write a short message that greets a friend and asks how they are.', 'Say your name and one greeting aloud five times.'],
  PERSON: ['Write six sentences about yourself with your age and work or study.', 'Record or say your self-introduction two times and fix one mistake.', 'Write the numbers from one to twenty in words.'],
  ROUTINE: ['Write six sentences about a friend\'s day with clock times.', 'Write your own day in eight short sentences.', 'Tell a family member your plan for tomorrow with times.'],
  QUESTIONS: ['Write ten questions you could ask a stranger at a station.', 'Write five questions with who, what, where, when and why.', 'Ask three people a question today and note their answers.'],
  OPENCONV: ['Write three opinions on topics you like with one example each.', 'Prepare a one-minute talk about your goal for this month.', 'List five phrases that help you keep a conversation going.'],
};
const EXT = ['Optional: say your answers aloud for five more minutes.', 'Optional: write a short paragraph and read it aloud twice.', 'Optional: record one extra answer and listen to it once.'];

// day shorthands -> [unit, set]
const S = {
  G: ['GREET', 'core'], Pf: ['PERSON', 'facts'], Pn: ['PERSON', 'numbers'], Ps: ['PERSON', 'self_intro'],
  Rh: ['ROUTINE', 'habits'], R3: ['ROUTINE', 'third_person'], Rt: ['ROUTINE', 'time'], Q: ['QUESTIONS', 'core'],
  Oc: ['OPENCONV', 'challenge'], Of: ['OPENCONV', 'final'], Oo: ['OPENCONV', 'open_chat'], Om: ['OPENCONV', 'mock'],
};
const MAPS = {
  p20: [
    ['Greetings and Introductions', 'G'], ['About Me: Country, Age, Work or Study', 'Pf'], ['Things Around Me: This, That, I Have', 'Pn'], ['Family and People', 'Ps'],
    ['Survival Phrases + Checkpoint 1', 'G'], ['My Daily Routine', 'Rh'], ['Time, Days and Appointments', 'Rt'], ['Asking Questions: Who, What, Where, When', 'Q'],
    ['Food and Drink', 'R3'], ['Shopping and Prices + Checkpoint 2', 'Q'], ['Places and Directions', 'Q'], ['Transport and Travel', 'Rt'],
    ['Restaurant Conversation', 'G'], ['Health and Emergencies', 'Rh'], ['Making Plans and Phone Calls + Checkpoint 3', 'Q'], ['Talking About Yesterday', 'R3'],
    ['Plans and Future', 'Rt'], ['Opinions, Likes and Describing', 'Oo'], ['Full Conversation Challenge', 'Oc'], ['Final Assessment and Learning Report', 'Of'],
  ],
  p30: [
    ['Greetings and Names', 'G'], ['About Me: Country, Age, Work or Study', 'Pf'], ['My First Introduction (60 seconds)', 'Ps'], ['Sentence Building I: Word Order', 'Rh'],
    ['Things and Places Around Me', 'Pn'], ['Family and People + Checkpoint 1', 'Pf'], ['Week 1 Review and Speaking Practice', 'G'], ['Daily Routine I', 'Rh'],
    ['Daily Routine II: He, She, It', 'R3'], ['Time, Days and Weekly Plans', 'Rt'], ['Questions I: Yes/No and Wh-', 'Q'], ['Food, Drink and Ordering', 'G'],
    ['Shopping and Prices + Checkpoint 2', 'Q'], ['Week 2 Review and Vocabulary Builder', 'Rh'], ['Listening Skills I: Catching Key Words', 'Q'], ['Pronunciation Clinic', 'G'],
    ['Listening Lab II + Listening Check', 'Rt'], ['Directions and Transport', 'Q'], ['Health and Emergencies', 'Rh'], ['Travel Problems and Hotel + Checkpoint 3', 'Rt'],
    ['Week 3 Review and Speaking Lab: Describe a Photo', 'Pf'], ['Talking About the Past', 'R3'], ['Future Plans and Goals', 'Rt'], ['Opinions and Descriptions: Longer Answers', 'Oo'],
    ['Phone Calls and Voice Messages', 'Q'], ['Real-World Conversation I: Open Chat', 'Oo'], ['Real-World Conversation II: Work and Study Situations', 'Ps'],
    ['Revision and Weak-Area Repair (Catch-up Day)', null], ['Mock Conversation Day', 'Om'], ['Final Assessment and Learning Report', 'Of'],
  ],
  p45: [
    ['Greetings, Names and the Alphabet', 'G'], ['Numbers, Age and Phone Numbers', 'Pn'], ['About Me: Country, Languages, Work or Study', 'Pf'], ['My Self-Introduction (60 Seconds)', 'Ps'],
    ['Things Around Me: This, That, These, Those', 'Pf'], ['Family and Friends', 'Pn'], ['Daily Routine I: I, You, We, They', 'Rh'], ['Daily Routine II: He, She, It and Time', 'R3'],
    ['Review + Stage 1 Assessment: Foundation', null], ['Asking Questions: Yes/No and Wh-', 'Q'], ['Food, Drink and Ordering', 'G'], ['Shopping, Money and Prices', 'Pn'],
    ['Places, Directions and Maps', 'Q'], ['Transport and Travel', 'Rt'], ['Health and Emergencies', 'Rh'], ['Phone Calls and Making Plans', 'Q'],
    ['Past Simple: Yesterday and Last Weekend', 'R3'], ['Review + Stage 2 Assessment: Everyday Conversations', null], ['Describing People and Places', 'Pf'], ['Likes, Preferences and Opinions', 'Oo'],
    ['Future Plans and Goals', 'Rt'], ['Telling a Story I: Sequencing', 'Rh'], ['Telling a Story II: Past Continuous', 'R3'], ['Follow-up Questions and Keeping a Conversation Going', 'Q'],
    ['Connected Speech and Natural Rhythm', 'G'], ['Comparing, Choosing and Deciding', 'Oo'], ['Review + Stage 3 Assessment: Storytelling and Opinion', null], ['Job Interview I: About You', 'Ps'],
    ['Job Interview II: Experience and Why This Job', 'Ps'], ['Workplace Communication', 'Rh'], ['Group Discussions', 'Oo'], ['Short Presentation I: Structure', 'Ps'],
    ['Short Presentation II: Delivery and Questions', 'Pf'], ['Customer Service and Problem Solving', 'Q'], ['Giving Advice and Instructions', 'Rt'], ['Review + Stage 4 Assessment: Interview and Presentation', null],
    ['Roleplay I: Travel Problems', 'Q'], ['Roleplay II: Settling in a New City', 'Pf'], ['Debate Basics I: State Your Position', 'Oo'], ['Debate Basics II: Respond and Rebut Politely', 'Oo'],
    ['Explaining Complex Things Simply', 'R3'], ['Handling Misunderstandings and Natural Phrases', 'G'], ['Real-World Listening: News, Podcasts and Voice Notes', 'Q'], ['Full Mock Conversation Day', 'Om'],
    ['Final Performance Assessment and Learning Report', 'Of'],
  ],
};
const NEW_COUNT = { p20: 6, p30: 5, p45: 4 };
const ADAPTIVE = { // day -> count
  p20: { 5: 15, 19: 40, 20: 25 },
  p30: { 7: 15, 14: 20, 28: 30, 30: 25 },
  p45: { 9: 25, 18: 30, 27: 30, 36: 30, 44: 35, 45: 30 },
};
const SECONDARY = { // extra review refs on some days
  p20: { 5: [['PERSON', 'facts']], 19: [['QUESTIONS', 'core']], 20: [['GREET', 'core']] },
  p30: { 7: [['PERSON', 'facts']], 10: [['QUESTIONS', 'core']], 14: [['QUESTIONS', 'core']], 21: [['ROUTINE', 'habits']], 29: [['QUESTIONS', 'core']], 30: [['QUESTIONS', 'core']] },
  p45: { 8: [['ROUTINE', 'time']], 44: [['GREET', 'core']], 45: [['PERSON', 'facts']] },
};
const HUMAN = { p45: [27, 31, 40] };
const REVIEW_REFS = [['GREET', 'core'], ['PERSON', 'facts'], ['ROUTINE', 'habits']];
const FINAL_RUBRIC = 'Speak clearly for the whole task and listen for the main idea.';

function buildDays(code) {
  const f = programFacts(code);
  const msByDay = new Map(f.milestones.map((m) => [m.day, m]));
  const phaseOf = (d) => f.phases.find((p) => d >= p.days[0] && d <= p.days[1])?.key ?? f.phases[0].key;
  const typeOf = (m) => (!m ? 'LESSON' : { checkpoint: 'LESSON_CHECKPOINT', listening_check: 'LESSON_CHECKPOINT', repair: 'REVISION_CATCHUP', stage: 'REVIEW_STAGE', final: 'FINAL' }[m.kind]);
  const map = MAPS[code];
  const days = [];
  for (let d = 1; d <= f.durationDays; d++) {
    const [baseTitle, short] = map[d - 1];
    const m = msByDay.get(d) || null;
    const type = typeOf(m);
    const title = baseTitle.split(/\s+/).length >= 4 ? baseTitle : `${baseTitle} (Day ${d})`;
    const adaptive = ADAPTIVE[code][d] ? { kind: 'weak_items', count: ADAPTIVE[code][d] } : null;
    const reviewOnly = type === 'REVIEW_STAGE' || type === 'REVISION_CATCHUP';
    // unit references
    let refs;
    if (reviewOnly) refs = REVIEW_REFS.map(([unit, set]) => ({ unit, set, role: 'review' }));
    else {
      refs = [{ unit: S[short][0], set: S[short][1], role: 'primary' }];
      for (const [unit, set] of SECONDARY[code][d] || []) refs.push({ unit, set, role: type === 'FINAL' ? 'review' : 'secondary' });
    }
    const lead = refs[0];
    const U = unitIds[lead.unit];
    const set = U.sets[lead.set];
    // OPENCONV has no patterns: borrow the QUESTIONS patterns so grammar is never empty
    let patternHost = U;
    if (!U.patterns.length) {
      patternHost = unitIds.QUESTIONS;
      if (!refs.some((r) => r.unit === 'QUESTIONS')) refs.push({ unit: 'QUESTIONS', set: 'core', role: 'secondary' });
    }
    const taughtInSet = set.itemIds.filter((id) => U.taught.includes(id));
    let newIds = [];
    let exposure = [];
    if (!reviewOnly && type !== 'FINAL') {
      const n = Math.min(NEW_COUNT[code], taughtInSet.length);
      const start = (d * 3) % taughtInSet.length;
      for (let i = 0; i < n; i++) newIds.push(taughtInSet[(start + i) % taughtInSet.length]);
      if (code === 'p20' && d % 2 === 0) exposure = U.untaught.slice(0, 1);
    }
    const patternIds = (patternHost !== U ? patternHost.sets.core.patternIds : set.patternIds.length ? set.patternIds : U.patterns).slice(0, 2);
    const pid = U.prompts[d % U.prompts.length];
    const scid = U.scripts[d % U.scripts.length];
    const rpid = U.roleplays[d % U.roleplays.length];
    const pat = patternHost.unit.patterns.find((p) => p.id === patternIds[0]);
    const k = (d - 1) % 3;
    const sp = SPEAK[lead.unit][k], li = LISTEN[lead.unit][k], rp = ROLE[lead.unit][k], hw = HOME[lead.unit][k];
    const label = reviewOnly || type === 'FINAL' ? 'Review focus' : 'Theme';
    const target = m && ['checkpoint', 'stage', 'final'].includes(m.kind) ? ` Target: speaking and listening at the path level for ${m.key}.` : m && m.kind === 'listening_check' ? ' Target: listening at the path level for the check.' : '';
    const card = {
      day: d, type, phase: phaseOf(d),
      title: T(title),
      objective: T(type === 'FINAL' ? 'I can show what I learned in speaking and listening tasks.' : reviewOnly ? `I can review my weak items and repair mistakes on day ${d}.` : `I can use the key words and sentences of "${baseTitle}" in simple talk.`),
      unitRefs: refs,
      vocabPhrases: { newItemIds: newIds, exposureItemIds: exposure, patternIds, adaptive },
      speaking: { task: T(`${sp} ${label}: ${baseTitle}.`), promptIds: [pid], pronunciationFocus: T(U.focus), targetSeconds: code === 'p20' ? 120 : code === 'p30' ? 90 : 75 },
      listening: { task: T(`${li} ${label}: ${baseTitle}.`), scriptIds: [scid], speeds: ['slow', 'normal'] },
      grammar: { pattern: T(pat ? pat.explain.en : 'Use short, clear sentences with the words you know.'), patternIds, drill: { exerciseKind: d % 2 ? 'gap_fill' : 'order_words', count: 6 } },
      roleplay: { scenario: T(`${rp} ${label}: ${baseTitle}.`), roleplayId: rpid, aiPersona: T('A friendly and patient partner.'), turns: code === 'p20' && d === 1 ? 4 : code === 'p45' ? 8 : 6, twist: d % 5 === 0 ? T('The partner changes the plan at the last moment.') : null },
      homework: { task: T(`${hw} Theme: ${baseTitle}.`), extensionTask: code === 'p45' && type === 'LESSON' ? T(EXT[d % 3]) : null },
      expectedOutcome: T(type === 'FINAL' ? `I can finish the final tasks and read my learning report. ${FINAL_RUBRIC}` : `I can finish the tasks for ${baseTitle} with simple, clear sentences.${target}`),
      milestone: m ? { key: m.key } : null,
      optional: { vision: null, humanPartner: (HUMAN[code] || []).includes(d) },
    };
    if (card.milestone === null) card.milestone = null;
    days.push(card);
  }
  return { schema: 'bolo.days/1', version: 1, lang: 'en', program: code, days };
}
for (const c of ['p20', 'p30', 'p45']) writeJson(`days/en/${c}.days.json`, buildDays(c));

// ---------------------------------------------------------------- assessment bank
const bank = [];
const add = (o) => bank.push(o);
// listen_mcq: [unit, difficulty, speed, group, script, question, options, answer]
const LM = [
  ['GREET', 1, 'slow', 'L-greet-a', [['A', 'Hello! My name is Ravi.'], ['B', 'Hello, Ravi. I am Asha.']], 'What is the man\'s name?', ['Ravi', 'Asha', 'Amit'], 0],
  ['GREET', 1, 'slow', 'L-greet-a', [['A', 'Good morning, madam.'], ['B', 'Good morning. How are you?'], ['A', 'I am fine, thanks.']], 'What time of day is it?', ['Evening', 'Morning', 'Night'], 1],
  ['GREET', 2, 'slow', 'L-greet-a', [['A', 'Thanks for the chai.'], ['B', 'You are welcome.']], 'What does B say?', ['I am sorry.', 'Goodbye.', 'You are welcome.'], 2],
  ['PERSON', 1, 'slow', 'L-person-a', [['A', 'Where are you from?'], ['B', 'I am from Jaipur.']], 'Where is B from?', ['Jaipur', 'Delhi', 'Pune'], 0],
  ['PERSON', 2, 'slow', 'L-person-a', [['A', 'How old is your brother?'], ['B', 'He is twenty years old.']], 'How old is the brother?', ['Twelve', 'Twenty', 'Thirty'], 1],
  ['PERSON', 2, 'normal', 'L-person-a', [['A', 'What do you do?'], ['B', 'I work in a bank in Pune.']], 'Where does B work?', ['In a school', 'In a bank', 'In a shop'], 1],
  ['ROUTINE', 3, 'normal', 'L-routine-a', [['A', 'When does your sister wake up?'], ['B', 'She wakes up at six, then she studies.']], 'What does the sister do after waking up?', ['She studies', 'She sleeps', 'She cooks'], 0],
  ['ROUTINE', 3, 'normal', 'L-routine-a', [['A', 'How do you go to college?'], ['B', 'I go by bus. It leaves at eight.']], 'What time does the bus leave?', ['Seven', 'Eight', 'Nine'], 1],
  ['ROUTINE', 4, 'normal', 'L-routine-a', [['A', 'Do you drink chai in the evening?'], ['B', 'Yes, every day, at about five o\'clock.']], 'When does B drink chai?', ['At five in the morning', 'At night', 'At five in the evening'], 2],
  ['ROUTINE', 4, 'normal', 'L-routine-a', [['A', 'What does Ravi do on Sundays?'], ['B', 'He sleeps late and then visits his grandmother.']], 'Who does Ravi visit?', ['His teacher', 'His grandmother', 'His friend'], 1],
  ['QUESTIONS', 3, 'normal', 'L-questions-a', [['A', 'Excuse me, which bus goes to Pune?'], ['B', 'Bus number twelve.']], 'Which bus goes to Pune?', ['Number 2', 'Number 12', 'Number 20'], 1],
  ['QUESTIONS', 4, 'normal', 'L-questions-a', [['A', 'When does the shop open?'], ['B', 'It opens at ten in the morning.']], 'What time does the shop open?', ['Nine', 'Ten', 'Eleven'], 1],
  ['QUESTIONS', 5, 'normal', 'L-questions-a', [['A', 'How many tickets do you need?'], ['B', 'Three tickets, please. How much is that?'], ['A', 'It is four hundred and fifty rupees.']], 'How much do three tickets cost?', ['350 rupees', '450 rupees', '540 rupees'], 1],
  ['QUESTIONS', 5, 'fast', 'L-questions-a', [['A', 'Why are you late today?'], ['B', 'The bus did not come. I waited for forty minutes.']], 'How long did B wait?', ['Forty minutes', 'Fourteen minutes', 'Four minutes'], 0],
  ['QUESTIONS', 5, 'normal', 'L-questions-a', [['A', 'Where is the clinic and when does it close?'], ['B', 'It is near the market and it closes at eight.']], 'When does the clinic close?', ['At six', 'At seven', 'At eight'], 2],
];
LM.forEach((l, i) => add({
  code: `A-L-${String(i + 1).padStart(3, '0')}`, kind: 'listen_mcq', skill: 'listening', unit: l[0], difficulty: l[1], variantGroup: l[3],
  script: l[4].map(([speaker, text]) => ({ speaker, text })), speed: l[2], question: T(l[5]), options: l[6], answer: l[7],
}));
// vocab_mcq: 5 per placement unit, derived from the unit items (gloss options)
let vn = 0;
for (const code of ['GREET', 'PERSON', 'ROUTINE', 'QUESTIONS']) {
  const words = UNIT_FILES[code].items.filter((i) => i.taught && i.type === 'word').slice(0, 5);
  const pool = UNIT_FILES[code].items.filter((i) => i.taught).map((i) => i.gloss);
  words.forEach((w, i) => {
    const ans = (vn + i) % 4;
    add({
      code: `A-V-${String(++vn).padStart(3, '0')}`, kind: 'vocab_mcq', skill: 'vocabulary', unit: code, difficulty: w.difficulty, variantGroup: `V-${code.toLowerCase()}-a`,
      prompt: T(`Choose the closest meaning of "${w.text}".`), options: pickOptions(pool, pool.indexOf(w.gloss), 4, ans), answer: ans,
    });
  });
}
// grammar_gap: 5 per placement unit from the unit grammar data
let gn = 0;
const GDIFF = { support: 1, core: 2, stretch: 3 };
for (const code of ['GREET', 'PERSON', 'ROUTINE', 'QUESTIONS']) {
  UNITS[code].gram.slice(0, 5).forEach((g) => {
    add({
      code: `A-G-${String(++gn).padStart(3, '0')}`, kind: 'grammar_gap', skill: 'grammar', unit: code, difficulty: GDIFF[g[0]], variantGroup: `G-${code.toLowerCase()}-a`,
      stem: g[1], options: g[2], answer: g[3], errorKey: g[4],
    });
  });
}
// read_aloud
[
  ['GREET', 1, 'R-a', 'Good morning, how are you?'], ['GREET', 1, 'R-a', 'My name is Asha.'], ['GREET', 2, 'R-a', 'Thank you very much.'], ['PERSON', 2, 'R-a', 'I am from Jaipur and I study in Delhi.'],
  ['ROUTINE', 3, 'R-b', 'She wakes up at six and starts work at nine.'], ['QUESTIONS', 2, 'R-b', 'Where is the ticket counter?'], ['QUESTIONS', 3, 'R-b', 'How much is a ticket to Pune?'], ['OPENCONV', 4, 'R-b', 'Sorry, can you repeat that slowly, please?'],
].forEach((r, i) => add({ code: `A-R-${String(i + 1).padStart(3, '0')}`, kind: 'read_aloud', skill: 'pronunciation', unit: r[0], difficulty: r[1], variantGroup: r[2], target: r[3] }));
// speak_open
[
  ['GREET', 1, 'S-intro', 'Tell me about your day in a few sentences.', 12], ['PERSON', 2, 'S-intro', 'Introduce yourself: name, city and work or study.', 15], ['GREET', 1, 'S-intro', 'Say hello and tell me about your family.', 10],
  ['QUESTIONS', 3, 'S-scene', 'You are at a bus stop. Ask a stranger about the next bus.', 12], ['ROUTINE', 3, 'S-scene', 'Tell me what you do every morning, step by step.', 20], ['OPENCONV', 4, 'S-scene', 'Describe a place you like in your city and say why.', 25],
].forEach((s, i) => add({ code: `A-S-${String(i + 1).padStart(3, '0')}`, kind: 'speak_open', skill: 'speaking', unit: s[0], difficulty: s[1], variantGroup: s[2], prompt: T(s[3]), minWords: s[4], scoresAlso: ['communication'] }));
writeJson('bank/en/assessment.items.json', { schema: 'bolo.bank/1', version: 1, lang: 'en', items: bank });

// ---------------------------------------------------------------- self-check (light, the real validator is server/learning/tools/validate-content.mjs)
const problems = [];
const BAN = /\b(fluent|fluency)\b|guarantee|certificate|certified|native-like|pass the (ielts|toefl)|exam result/i;
const walk = (v, p, cb) => { if (typeof v === 'string') cb(v, p); else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${p}[${i}]`, cb)); else if (v && typeof v === 'object') for (const k of Object.keys(v)) walk(v[k], `${p}.${k}`, cb); };
for (const rel of ['bank/en/assessment.items.json', ...['p20', 'p30', 'p45'].map((c) => `days/en/${c}.days.json`), ...UNIT_ORDER.map((c) => `units/en/${c}.json`)]) {
  const j = JSON.parse(fs.readFileSync(path.join(OUT, rel), 'utf8'));
  walk(j, rel, (s, p) => {
    if (BAN.test(s)) problems.push(`banned word ${p}: ${s}`);
    if (/<[a-z/]/i.test(s) || s.includes('|||')) problems.push(`html or ||| ${p}`);
    if (s !== s.normalize('NFC')) problems.push(`not NFC ${p}`);
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s)) problems.push(`control char ${p}`);
    if (/\.options\[\d+\]$/.test(p) && s.length > 60) problems.push(`option too long ${p}`);
    if (/\.(prompt|stem)\.en$|\.prompt$/.test(p) && s.length > 240) problems.push(`prompt too long ${p}`);
    if (/\.examples\[\d+\]\.text$/.test(p) && s.length > 160) problems.push(`example too long ${p}`);
    if (/\.explain\.en$/.test(p) && s.length > 300) problems.push(`explain too long ${p}`);
    if (/\.gloss$/.test(p)) { const n = s.split(/\s+/).length; if (n < 2 || n > 10) problems.push(`gloss words ${p}: ${s}`); }
  });
}
for (const c of ['p20', 'p30', 'p45']) {
  const d = JSON.parse(fs.readFileSync(path.join(OUT, `days/en/${c}.days.json`), 'utf8'));
  const seen = { title: new Set(), s: new Set(), l: new Set(), r: new Set(), h: new Set() };
  for (const card of d.days) {
    for (const key of ['title', 'objective', 'speaking.task', 'listening.task', 'grammar.pattern', 'roleplay.scenario', 'homework.task', 'expectedOutcome']) {
      const v = key.split('.').reduce((o, k) => o[k], card).en;
      if (!v || v.split(/\s+/).length < 4) problems.push(`${c} day ${card.day} ${key} too short`);
    }
    const dup = (set, v, name) => { const k = v.toLowerCase(); if (set.has(k)) problems.push(`${c} day ${card.day} duplicate ${name}`); set.add(k); };
    dup(seen.title, card.title.en, 'title'); dup(seen.s, card.speaking.task.en, 'speaking'); dup(seen.l, card.listening.task.en, 'listening'); dup(seen.r, card.roleplay.scenario.en, 'roleplay'); dup(seen.h, card.homework.task.en, 'homework');
  }
}
for (const code of UNIT_ORDER) {
  const u = UNIT_FILES[code];
  const ids = new Set(u.items.map((i) => i.id));
  if (ids.size !== u.items.length) problems.push(`${code}: duplicate item ids`);
  for (const e of u.exercises) {
    if (e.options && (new Set(e.options).size !== e.options.length || e.answer >= e.options.length)) problems.push(`${code} ${e.id}: bad options`);
    if (e.kind === 'gap_fill' && e.stem.split('___').length !== 2) problems.push(`${code} ${e.id}: stem needs one ___`);
    if (e.kind === 'order_words' && [...e.answer].sort((a, b) => a - b).join() !== e.tokens.map((_, i) => i).join()) problems.push(`${code} ${e.id}: answer not a permutation`);
    for (const r of e.itemRefs) if (!ids.has(r)) problems.push(`${code} ${e.id}: bad itemRef ${r}`);
  }
}
if (missing.length) console.log(`NOTE: not copied yet (real files missing): ${missing.join(', ')}. Day cards used contract defaults for phases and milestones; run again after the files exist.`);
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log('mini-release written to', OUT);
