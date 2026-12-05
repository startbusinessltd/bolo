// Grammar Lab content: 24 core English grammar topics, A1 -> B2, written for Indian learners
// (school, college, job interviews, office). Static and offline. Hindi lines are a draft for review.

export type GrammarLevel = 'A1' | 'A2' | 'B1' | 'B2';
export interface Exercise { q: string; options: string[]; answer: number; why: { en: string; hi: string } }
export interface GrammarTopic {
  id: string;
  level: GrammarLevel;
  title: { en: string; hi: string };
  rule: { en: string[]; hi: string[] };
  examples: string[];
  mistake?: { wrong: string; right: string };
  exercises: Exercise[];
}

const ex = (q: string, options: string[], answer: number, en: string, hi: string): Exercise => ({ q, options, answer, why: { en, hi } });

export const GRAMMAR_TOPICS: GrammarTopic[] = [
  // ───────────── A1 ─────────────
  {
    id: 'be-verb', level: 'A1',
    title: { en: 'am / is / are', hi: 'am / is / are (होना)' },
    rule: {
      en: ['I → am. He, she, it, one person → is.', 'You, we, they, many people → are.', 'Short forms: I\'m, she\'s, they\'re.'],
      hi: ['I के साथ am लगता है। He, she, it या एक व्यक्ति के साथ is।', 'You, we, they या कई लोगों के साथ are।', 'छोटे रूप: I\'m, she\'s, they\'re।'],
    },
    examples: ['I am a second-year B.Com student.', 'My father is a bank clerk.', 'We are ready for the test.', 'The canteen is open till six.', 'Are you from Pune?'],
    mistake: { wrong: 'My parents is at home.', right: 'My parents are at home.' },
    exercises: [
      ex('I ___ from Lucknow.', ['am', 'is', 'are'], 0, 'With "I" we always use "am".', '"I" के साथ हमेशा "am" आता है।'),
      ex('Riya ___ my classmate.', ['am', 'is', 'are'], 1, 'Riya is one person, so "is".', 'रिया एक व्यक्ति है, इसलिए "is"।'),
      ex('My brothers ___ in Delhi.', ['is', 'am', 'are'], 2, '"My brothers" is more than one person, so "are".', '"My brothers" एक से ज़्यादा हैं, इसलिए "are"।'),
      ex('Choose the correct sentence.', ['You is late today.', 'You are late today.', 'You am late today.'], 1, '"You" always takes "are".', '"You" के साथ हमेशा "are" आता है।'),
      ex('The office ___ on the third floor.', ['is', 'are', 'am'], 0, 'One office → "is".', 'एक office है, इसलिए "is"।'),
      ex('___ they your friends?', ['Is', 'Are', 'Am'], 1, 'Question with "they" → "Are they...?"', '"they" वाले सवाल में "Are they...?"'),
      ex('It ___ very hot in May.', ['are', 'am', 'is'], 2, '"It" takes "is".', '"It" के साथ "is" आता है।'),
      ex('Choose the correct sentence.', ['We are in the same college.', 'We is in the same college.', 'We am in the same college.'], 0, '"We" takes "are".', '"We" के साथ "are" आता है।'),
    ],
  },
  {
    id: 'present-simple', level: 'A1',
    title: { en: 'Present simple', hi: 'Present simple (आदतें और सच)' },
    rule: {
      en: ['Use it for habits, routines and facts.', 'He / she / it: add -s or -es (works, goes, watches).', 'I / you / we / they: no -s (I work, they go).'],
      hi: ['आदतों, रोज़ के काम और सच्ची बातों के लिए।', 'He / she / it के साथ verb में -s या -es लगाएँ (works, goes)।', 'I / you / we / they के साथ -s नहीं लगता (I work)।'],
    },
    examples: ['I wake up at six every day.', 'My mother teaches maths in a school.', 'The bus leaves at 8:15.', 'We study together on Sundays.', 'Water boils at 100 degrees.'],
    mistake: { wrong: 'She go to college by metro.', right: 'She goes to college by metro.' },
    exercises: [
      ex('My sister ___ in a hospital.', ['work', 'works', 'working'], 1, '"My sister" = she, so add -s: works.', '"My sister" यानी she, इसलिए works।'),
      ex('They ___ cricket every evening.', ['plays', 'play', 'playing'], 1, '"They" takes the base verb: play.', '"They" के साथ verb बिना -s: play।'),
      ex('Arjun ___ TV after dinner.', ['watchs', 'watch', 'watches'], 2, 'Verbs ending in -ch take -es: watches.', '-ch पर ख़त्म होने वाले verb में -es लगता है: watches।'),
      ex('Choose the correct sentence.', ['The sun rise in the east.', 'The sun rises in the east.', 'The sun rising in the east.'], 1, 'A fact with "the sun" (it) → rises.', 'सच्ची बात, "the sun" यानी it → rises।'),
      ex('I ___ tea in the morning.', ['drink', 'drinks', 'am drink'], 0, '"I" takes the base verb: drink.', '"I" के साथ verb बिना -s: drink।'),
      ex('Our class ___ at 9 a.m.', ['start', 'starts', 'starting'], 1, '"Our class" = it → starts.', '"Our class" यानी it → starts।'),
      ex('He ___ to the gym on weekends.', ['go', 'gos', 'goes'], 2, '"Go" becomes "goes" with he/she/it.', 'he/she/it के साथ "go" बनता है "goes"।'),
      ex('Choose the correct sentence.', ['We lives near the station.', 'We living near the station.', 'We live near the station.'], 2, '"We" takes the base verb: live.', '"We" के साथ verb बिना -s: live।'),
    ],
  },
  {
    id: 'negatives', level: 'A1',
    title: { en: 'Negatives: not, don\'t, doesn\'t', hi: 'नकारात्मक वाक्य: not, don\'t, doesn\'t' },
    rule: {
      en: ['With am/is/are: add "not" (I am not, she isn\'t).', 'Other verbs: don\'t (I/you/we/they), doesn\'t (he/she/it).', 'After doesn\'t, the verb has no -s: She doesn\'t like.'],
      hi: ['am/is/are के बाद "not" लगाएँ (I am not, she isn\'t)।', 'बाकी verbs: don\'t (I/you/we/they), doesn\'t (he/she/it)।', 'doesn\'t के बाद verb में -s नहीं लगता: She doesn\'t like।'],
    },
    examples: ['I don\'t eat non-veg on Tuesdays.', 'He doesn\'t have a laptop.', 'We aren\'t free this evening.', 'The lift isn\'t working today.', 'They don\'t live in the hostel.'],
    mistake: { wrong: 'She doesn\'t knows the answer.', right: 'She doesn\'t know the answer.' },
    exercises: [
      ex('I ___ like spicy food.', ['doesn\'t', 'don\'t', 'not'], 1, '"I" takes "don\'t".', '"I" के साथ "don\'t" आता है।'),
      ex('My father ___ drink coffee.', ['don\'t', 'isn\'t', 'doesn\'t'], 2, 'He/she/it → doesn\'t.', 'He/she/it के साथ doesn\'t।'),
      ex('Choose the correct sentence.', ['He doesn\'t works here.', 'He doesn\'t work here.', 'He don\'t work here.'], 1, 'After "doesn\'t" use the base verb: work.', '"doesn\'t" के बाद verb का मूल रूप: work।'),
      ex('We ___ ready yet.', ['aren\'t', 'don\'t', 'isn\'t'], 0, 'With "ready" we need the verb be: we aren\'t.', '"ready" के साथ be verb चाहिए: we aren\'t।'),
      ex('The shop ___ open on Mondays.', ['don\'t', 'isn\'t', 'aren\'t'], 1, 'One shop + "open" → isn\'t.', 'एक दुकान + "open" → isn\'t।'),
      ex('They ___ speak Tamil.', ['doesn\'t', 'aren\'t', 'don\'t'], 2, '"They" + action verb → don\'t.', '"They" + काम वाला verb → don\'t।'),
      ex('Choose the correct sentence.', ['I am not agree.', 'I don\'t agree.', 'I not agree.'], 1, '"Agree" is a verb, so use "don\'t", not "am not".', '"Agree" verb है, इसलिए "don\'t", "am not" नहीं।'),
      ex('Neha ___ have a bike.', ['doesn\'t', 'don\'t', 'isn\'t'], 0, 'Neha = she → doesn\'t have.', 'नेहा यानी she → doesn\'t have।'),
    ],
  },
  {
    id: 'questions', level: 'A1',
    title: { en: 'Questions: do, does, did, wh-', hi: 'सवाल बनाना: do, does, did, wh-' },
    rule: {
      en: ['Do/Does + subject + verb? (Do you work? Does she know?)', 'Past: Did + subject + verb? (Did you eat?)', 'Wh-word comes first: Where do you live?'],
      hi: ['Do/Does + कर्ता + verb? (Do you work? Does she know?)', 'भूतकाल: Did + कर्ता + verb? (Did you eat?)', 'Wh-शब्द सबसे पहले: Where do you live?'],
    },
    examples: ['Where do you live?', 'Does your brother work in Bengaluru?', 'Did you submit the assignment?', 'What time does the train leave?', 'Why are you late today?'],
    mistake: { wrong: 'Where you are going?', right: 'Where are you going?' },
    exercises: [
      ex('___ you like cricket?', ['Does', 'Do', 'Are'], 1, '"You" + action verb → Do.', '"You" + काम वाला verb → Do।'),
      ex('___ she speak English well?', ['Do', 'Is', 'Does'], 2, 'She → Does.', 'She के साथ Does।'),
      ex('Choose the correct question.', ['What you want?', 'What do you want?', 'What you do want?'], 1, 'Wh-word + do + subject + verb.', 'Wh-शब्द + do + कर्ता + verb।'),
      ex('___ you call me yesterday?', ['Did', 'Do', 'Does'], 0, '"Yesterday" is past → Did.', '"Yesterday" भूतकाल है → Did।'),
      ex('Choose the correct question.', ['Did he went home?', 'Did he go home?', 'Did he goes home?'], 1, 'After "did", use the base verb: go.', '"did" के बाद verb का मूल रूप: go।'),
      ex('Where ___ your sister study?', ['do', 'is', 'does'], 2, 'Your sister = she → does.', 'Your sister यानी she → does।'),
      ex('Choose the correct question.', ['Why you are sad?', 'Why are you sad?', 'Why do you are sad?'], 1, 'With "be": Wh-word + are + you.', '"be" के साथ: Wh-शब्द + are + you।'),
      ex('How ___ you come to office? — By bus.', ['does', 'do', 'are'], 1, 'You + action verb → do.', 'You + काम वाला verb → do।'),
    ],
  },
  {
    id: 'articles', level: 'A1',
    title: { en: 'Articles: a, an, the', hi: 'Articles (आर्टिकल): a, an, the' },
    rule: {
      en: ['a/an = one, not a specific one. "an" before a vowel sound (an apple, an hour).', '"the" = a specific thing both people know (the manager, the sun).', 'No article for general plural or uncountable things: Dogs are loyal.'],
      hi: ['a/an = कोई एक। स्वर ध्वनि से पहले "an" (an apple, an hour)।', '"the" = कोई ख़ास चीज़ जो दोनों जानते हैं (the manager, the sun)।', 'आम बहुवचन या न गिनी जाने वाली चीज़ों पर article नहीं: Dogs are loyal।'],
    },
    examples: ['I have an interview tomorrow.', 'She is an engineer.', 'The interview is at ten.', 'He bought a new phone.', 'Please close the door.'],
    mistake: { wrong: 'He is engineer.', right: 'He is an engineer.' },
    exercises: [
      ex('I need ___ umbrella.', ['a', 'an', 'the'], 1, '"Umbrella" starts with a vowel sound → an.', '"Umbrella" स्वर ध्वनि से शुरू → an।'),
      ex('She is ___ doctor.', ['a', 'an', '(nothing)'], 0, 'Jobs need a/an: a doctor.', 'पेशे के आगे a/an लगता है: a doctor।'),
      ex('We will reach in ___ hour.', ['a', 'an', 'the'], 1, '"Hour" starts with a vowel sound (the h is silent) → an.', '"Hour" में h नहीं बोलते, स्वर ध्वनि → an।'),
      ex('Choose the correct sentence.', ['Please switch off a fan.', 'Please switch off the fan.', 'Please switch off fan.'], 1, 'A specific fan in this room → the.', 'इसी कमरे का ख़ास पंखा → the।'),
      ex('___ moon looks bright tonight.', ['A', 'An', 'The'], 2, 'There is only one moon → the.', 'चाँद एक ही है → the।'),
      ex('He is ___ honest man.', ['a', 'an', 'the'], 1, '"Honest" sounds like "onest" → an.', '"Honest" में h नहीं बोलते → an।'),
      ex('Choose the correct sentence.', ['She is a university student.', 'She is an university student.', 'She is the university student.'], 0, '"University" starts with a "yoo" sound → a.', '"University" "यू" ध्वनि से शुरू → a।'),
      ex('I bought a pen. ___ pen is blue.', ['A', 'An', 'The'], 2, 'Second time we talk about it, it is specific → the.', 'दूसरी बार उसी चीज़ की बात → the।'),
    ],
  },
  {
    id: 'prep-time', level: 'A1',
    title: { en: 'Prepositions of time: in, on, at', hi: 'समय के prepositions: in, on, at' },
    rule: {
      en: ['at + clock time: at 5 o\'clock, at night.', 'on + day or date: on Monday, on 15 August.', 'in + month, year, season, part of day: in May, in 2025, in the morning.'],
      hi: ['at + घड़ी का समय: at 5 o\'clock, at night।', 'on + दिन या तारीख़: on Monday, on 15 August।', 'in + महीना, साल, मौसम: in May, in 2025, in the morning।'],
    },
    examples: ['The meeting is at 11 a.m.', 'My exam is on Friday.', 'I was born in 2008.', 'We go to the village in summer.', 'Diwali is in October or November this year.'],
    mistake: { wrong: 'I will call you on evening.', right: 'I will call you in the evening.' },
    exercises: [
      ex('The class starts ___ 9:30.', ['in', 'on', 'at'], 2, 'Clock time → at.', 'घड़ी का समय → at।'),
      ex('My birthday is ___ 12 March.', ['in', 'on', 'at'], 1, 'A date → on.', 'तारीख़ → on।'),
      ex('He joined the company ___ 2022.', ['in', 'on', 'at'], 0, 'A year → in.', 'साल → in।'),
      ex('Choose the correct sentence.', ['I study in night.', 'I study at night.', 'I study on night.'], 1, 'We say "at night" (but "in the morning").', '"at night" कहते हैं (पर "in the morning")।'),
      ex('Shops are closed ___ Sunday.', ['in', 'at', 'on'], 2, 'A day → on.', 'दिन → on।'),
      ex('It rains a lot ___ July.', ['on', 'in', 'at'], 1, 'A month → in.', 'महीना → in।'),
      ex('Choose the correct sentence.', ['See you on the afternoon.', 'See you at the afternoon.', 'See you in the afternoon.'], 2, 'Part of the day → in the afternoon.', 'दिन का हिस्सा → in the afternoon।'),
      ex('Results come out ___ Monday morning.', ['on', 'in', 'at'], 0, 'With a named day, even "Monday morning" takes on.', 'दिन का नाम हो तो "Monday morning" के साथ भी on।'),
    ],
  },
  // ───────────── A2 ─────────────
  {
    id: 'present-continuous', level: 'A2',
    title: { en: 'Present continuous', hi: 'Present continuous (अभी चल रहा काम)' },
    rule: {
      en: ['am/is/are + verb-ing.', 'Use it for actions happening now or around now.', 'Also for fixed plans: I am meeting him tomorrow.'],
      hi: ['am/is/are + verb-ing।', 'जो काम अभी या इन दिनों चल रहा है।', 'तय योजना के लिए भी: I am meeting him tomorrow।'],
    },
    examples: ['I am reading the notes right now.', 'She is preparing for the bank exam.', 'They are waiting outside the cabin.', 'It is raining heavily in Mumbai.', 'We are leaving for Jaipur tonight.'],
    mistake: { wrong: 'He sleeping now.', right: 'He is sleeping now.' },
    exercises: [
      ex('Look! The baby ___.', ['sleeps', 'is sleeping', 'sleep'], 1, '"Look!" shows it is happening now → is sleeping.', '"Look!" यानी अभी हो रहा है → is sleeping।'),
      ex('I ___ for my phone. Have you seen it?', ['am looking', 'look', 'looks'], 0, 'Happening now → am looking.', 'अभी हो रहा है → am looking।'),
      ex('Choose the correct sentence.', ['They are play outside.', 'They playing outside.', 'They are playing outside.'], 2, 'are + verb-ing: are playing.', 'are + verb-ing: are playing।'),
      ex('Please be quiet. Papa ___ on the phone.', ['talks', 'is talking', 'talk'], 1, 'Right now → is talking.', 'अभी → is talking।'),
      ex('We ___ a new project this month.', ['are doing', 'does', 'is doing'], 0, '"We" + are + doing (around now).', '"We" + are + doing (इन दिनों)।'),
      ex('Choose the correct sentence.', ['She is writeing an email.', 'She is writing an email.', 'She is writting an email.'], 1, 'write → writing (drop the e).', 'write → writing (e हट जाता है)।'),
      ex('Why ___ you laughing?', ['do', 'is', 'are'], 2, 'You + are + verb-ing.', 'You + are + verb-ing।'),
      ex('I ___ my cousin tomorrow; it is all planned.', ['meet', 'am meeting', 'meets'], 1, 'A fixed plan → present continuous.', 'तय योजना → present continuous।'),
    ],
  },
  {
    id: 'simple-vs-continuous', level: 'A2',
    title: { en: 'Simple vs continuous', hi: 'Simple बनाम continuous' },
    rule: {
      en: ['Simple = habits and facts: I take the metro every day.', 'Continuous = now or temporary: I am taking an auto today.', 'Verbs like know, like, want, have (own) are usually not in -ing.'],
      hi: ['Simple = आदत और सच: I take the metro every day।', 'Continuous = अभी या कुछ समय के लिए: I am taking an auto today।', 'know, like, want, have (मालिकाना) जैसे verb अक्सर -ing में नहीं आते।'],
    },
    examples: ['I usually walk to college, but today I am taking a bus.', 'She works in HR.', 'She is working from home this week.', 'I know the answer.', 'He wants a government job.'],
    mistake: { wrong: 'I am knowing him since school.', right: 'I have known him since school.' },
    exercises: [
      ex('He ___ to the temple every Tuesday.', ['goes', 'is going', 'go'], 0, '"Every Tuesday" is a habit → simple.', '"Every Tuesday" आदत है → simple।'),
      ex('Shh! The teacher ___.', ['speaks', 'is speaking', 'speak'], 1, 'Happening now → continuous.', 'अभी हो रहा है → continuous।'),
      ex('Choose the correct sentence.', ['I am understanding the lesson.', 'I understand the lesson.', 'I understanding the lesson.'], 1, '"Understand" is a thinking verb → simple.', '"Understand" सोचने वाला verb है → simple।'),
      ex('My uncle ___ a shop in Indore.', ['is having', 'have', 'has'], 2, '"Have" meaning own → simple: has.', '"Have" (मालिक होना) → simple: has।'),
      ex('These days I ___ for the CAT exam.', ['prepare', 'am preparing', 'prepares'], 1, '"These days" = temporary → continuous.', '"These days" = कुछ समय के लिए → continuous।'),
      ex('Choose the correct sentence.', ['Water is boiling at 100 °C.', 'Water boils at 100 °C.', 'Water boil at 100 °C.'], 1, 'A scientific fact → simple.', 'वैज्ञानिक सच → simple।'),
      ex('I ___ you are right.', ['am thinking', 'think', 'thinks'], 1, '"Think" meaning believe → simple.', '"Think" (मानना) → simple।'),
      ex('Where is Rohan? — He ___ lunch in the canteen.', ['has', 'is having', 'have'], 1, '"Have lunch" is an action now → is having.', '"Have lunch" अभी का काम है → is having।'),
    ],
  },
  {
    id: 'past-simple', level: 'A2',
    title: { en: 'Past simple (regular and irregular)', hi: 'Past simple (बीता हुआ काम)' },
    rule: {
      en: ['Regular verbs add -ed: work → worked, study → studied.', 'Irregular verbs change: go → went, buy → bought, see → saw.', 'Negative and question use did + base verb: I didn\'t go. Did you go?'],
      hi: ['Regular verbs में -ed लगता है: work → worked।', 'Irregular verbs बदल जाते हैं: go → went, buy → bought।', 'नकार और सवाल में did + मूल verb: I didn\'t go. Did you go?'],
    },
    examples: ['I visited my grandparents last week.', 'She cleared the interview in May.', 'We went to Goa after the exams.', 'He bought a second-hand scooter.', 'I didn\'t see your message.'],
    mistake: { wrong: 'I didn\'t went to class.', right: 'I didn\'t go to class.' },
    exercises: [
      ex('Yesterday I ___ my old school friend.', ['meet', 'met', 'meeted'], 1, '"Meet" is irregular: met.', '"Meet" irregular है: met।'),
      ex('She ___ hard for the exam.', ['studyed', 'studied', 'studies'], 1, 'Consonant + y → -ied: studied.', 'व्यंजन + y → -ied: studied।'),
      ex('Choose the correct sentence.', ['We goed to the mall.', 'We went to the mall.', 'We go to the mall yesterday.'], 1, '"Go" → went.', '"Go" का past: went।'),
      ex('Did you ___ the movie?', ['saw', 'seen', 'see'], 2, 'After "did" use the base verb: see.', '"did" के बाद मूल verb: see।'),
      ex('The train ___ two hours late.', ['arrive', 'arrived', 'arriving'], 1, 'Regular verb → arrived.', 'Regular verb → arrived।'),
      ex('I ___ my wallet in the auto.', ['leaved', 'left', 'leave'], 1, '"Leave" → left.', '"Leave" का past: left।'),
      ex('Choose the correct sentence.', ['He didn\'t called me.', 'He didn\'t call me.', 'He not called me.'], 1, 'didn\'t + base verb: call.', 'didn\'t + मूल verb: call।'),
      ex('Last year they ___ a new house.', ['buyed', 'bought', 'brought'], 1, '"Buy" → bought ("brought" is the past of "bring").', '"Buy" → bought ("brought" तो "bring" का past है)।'),
    ],
  },
  {
    id: 'past-continuous', level: 'A2',
    title: { en: 'Past continuous', hi: 'Past continuous (बीते समय में चल रहा काम)' },
    rule: {
      en: ['was/were + verb-ing.', 'An action in progress at a time in the past: At 8 p.m. I was studying.', 'Often with past simple: I was cooking when the light went.'],
      hi: ['was/were + verb-ing।', 'बीते समय में किसी पल चल रहा काम: At 8 p.m. I was studying।', 'अक्सर past simple के साथ: I was cooking when the light went।'],
    },
    examples: ['I was sleeping when you called.', 'They were playing when it started to rain.', 'She was talking to the HR manager at that time.', 'What were you doing at ten last night?', 'We were waiting at the bus stop for an hour.'],
    mistake: { wrong: 'When you called, I was take a bath.', right: 'When you called, I was taking a bath.' },
    exercises: [
      ex('At 7 p.m. yesterday I ___ dinner.', ['was having', 'were having', 'am having'], 0, 'I + was + verb-ing.', 'I + was + verb-ing।'),
      ex('The children ___ when the teacher came in.', ['was shouting', 'were shouting', 'shouting'], 1, 'Plural → were.', 'बहुवचन → were।'),
      ex('Choose the correct sentence.', ['I was walk home when I saw her.', 'I was walking home when I saw her.', 'I walking home when I saw her.'], 1, 'was + verb-ing: was walking.', 'was + verb-ing: was walking।'),
      ex('What ___ you doing at midnight?', ['was', 'were', 'did'], 1, 'You → were.', 'You → were।'),
      ex('She ___ a bike when she fell.', ['was riding', 'rode', 'were riding'], 0, 'The longer action in progress → was riding.', 'चल रहा लंबा काम → was riding।'),
      ex('While I was reading, my phone ___.', ['was ring', 'rang', 'ringing'], 1, 'The short action that interrupts → past simple: rang.', 'बीच में आया छोटा काम → past simple: rang।'),
      ex('Choose the correct sentence.', ['We were watching TV when the power went off.', 'We was watching TV when the power went off.', 'We were watch TV when the power went off.'], 0, 'We + were + verb-ing.', 'We + were + verb-ing।'),
      ex('It ___ heavily all night.', ['was raining', 'were raining', 'is raining'], 0, 'It + was + verb-ing.', 'It + was + verb-ing।'),
    ],
  },
  {
    id: 'future', level: 'A2',
    title: { en: 'Future: will and going to', hi: 'भविष्य: will और going to' },
    rule: {
      en: ['will + verb: quick decisions, promises, predictions. I\'ll help you.', 'am/is/are going to + verb: plans already made. I\'m going to apply.', 'After will, the verb has no -s: She will come.'],
      hi: ['will + verb: तुरंत फ़ैसला, वादा, अंदाज़ा। I\'ll help you।', 'am/is/are going to + verb: पहले से बनी योजना। I\'m going to apply।', 'will के बाद verb में -s नहीं: She will come।'],
    },
    examples: ['I will call you after the meeting.', 'We are going to visit Shimla in December.', 'Don\'t worry, I\'ll send the file tonight.', 'She is going to join an MBA course.', 'Look at those clouds. It is going to rain.'],
    mistake: { wrong: 'He will comes tomorrow.', right: 'He will come tomorrow.' },
    exercises: [
      ex('The phone is ringing. — I ___ get it.', ['will', 'am going to', 'going to'], 0, 'A decision made right now → will.', 'अभी लिया गया फ़ैसला → will।'),
      ex('I have bought the tickets. We ___ watch the match on Sunday.', ['will', 'are going to', 'going'], 1, 'Plan already made → going to.', 'पहले से बनी योजना → going to।'),
      ex('Choose the correct sentence.', ['She will helps you.', 'She will help you.', 'She will to help you.'], 1, 'will + base verb.', 'will + मूल verb।'),
      ex('I promise I ___ be late again.', ['won\'t', 'am not going', 'don\'t'], 0, 'A promise → will / won\'t.', 'वादा → will / won\'t।'),
      ex('He ___ going to start a business.', ['will', 'are', 'is'], 2, 'He + is + going to.', 'He + is + going to।'),
      ex('Choose the correct sentence.', ['I am going to buy a laptop next month.', 'I going to buy a laptop next month.', 'I am go to buy a laptop next month.'], 0, 'am + going to + verb.', 'am + going to + verb।'),
      ex('Look at the score! India ___ win.', ['is going to', 'will to', 'are going'], 0, 'Clear sign now → going to.', 'अभी दिख रहा संकेत → going to।'),
      ex('Maybe it ___ be cold tomorrow.', ['is going', 'will', 'are'], 1, 'A guess with "maybe" → will.', '"maybe" वाला अंदाज़ा → will।'),
    ],
  },
  {
    id: 'countable', level: 'A2',
    title: { en: 'Countable, uncountable, some, any', hi: 'गिनने वाली / न गिनने वाली चीज़ें, some, any' },
    rule: {
      en: ['Countable: one book, two books. Uncountable: water, information, advice (no -s).', 'some: positive sentences and offers. any: negatives and questions.', 'many (countable) / much (uncountable); a lot of for both.'],
      hi: ['गिनने वाली: one book, two books। न गिनने वाली: water, information, advice (-s नहीं)।', 'some: सकारात्मक वाक्य और पेशकश। any: नकार और सवाल।', 'many (गिनने वाली) / much (न गिनने वाली); a lot of दोनों के लिए।'],
    },
    examples: ['Can you give me some advice?', 'I don\'t have any money right now.', 'There is a lot of traffic today.', 'How many students are in your class?', 'We need some information about the course.'],
    mistake: { wrong: 'He gave me many informations.', right: 'He gave me a lot of information.' },
    exercises: [
      ex('There isn\'t ___ milk in the fridge.', ['some', 'any', 'many'], 1, 'Negative → any.', 'नकार वाक्य → any।'),
      ex('I bought ___ apples.', ['some', 'any', 'much'], 0, 'Positive sentence → some.', 'सकारात्मक वाक्य → some।'),
      ex('Choose the correct sentence.', ['She gave me good advices.', 'She gave me good advice.', 'She gave me a good advices.'], 1, '"Advice" is uncountable: no -s.', '"Advice" गिनी नहीं जाती: -s नहीं।'),
      ex('How ___ sugar do you take?', ['many', 'much', 'any'], 1, 'Sugar is uncountable → much.', 'चीनी गिनी नहीं जाती → much।'),
      ex('How ___ people came to the function?', ['much', 'many', 'some'], 1, 'People are countable → many.', 'लोग गिने जाते हैं → many।'),
      ex('Do you have ___ questions?', ['some', 'any', 'much'], 1, 'A question → any.', 'सवाल → any।'),
      ex('Choose the correct sentence.', ['I have a lot of homework.', 'I have many homeworks.', 'I have a homework.'], 0, '"Homework" is uncountable → a lot of homework.', '"Homework" गिना नहीं जाता → a lot of homework।'),
      ex('Would you like ___ tea?', ['any', 'some', 'many'], 1, 'An offer → some.', 'पेशकश → some।'),
    ],
  },
  {
    id: 'prep-place', level: 'A2',
    title: { en: 'Prepositions of place', hi: 'जगह के prepositions' },
    rule: {
      en: ['in = inside a space: in the room, in Delhi.', 'on = on a surface: on the table, on the wall.', 'at = a point or place for an activity: at the gate, at college, at home.'],
      hi: ['in = किसी जगह के अंदर: in the room, in Delhi।', 'on = किसी सतह पर: on the table, on the wall।', 'at = कोई बिंदु या काम की जगह: at the gate, at college, at home।'],
    },
    examples: ['Your keys are on the table.', 'She lives in Chennai.', 'I will wait for you at the main gate.', 'The printer is next to the window.', 'There is a temple opposite our house.'],
    mistake: { wrong: 'I am in home.', right: 'I am at home.' },
    exercises: [
      ex('The calendar is ___ the wall.', ['in', 'on', 'at'], 1, 'A surface → on.', 'सतह → on।'),
      ex('My brother works ___ Hyderabad.', ['at', 'on', 'in'], 2, 'A city → in.', 'शहर → in।'),
      ex('Choose the correct sentence.', ['Meet me on the bus stop.', 'Meet me at the bus stop.', 'Meet me in the bus stop.'], 1, 'A point/place → at.', 'कोई बिंदु या जगह → at।'),
      ex('The cat is hiding ___ the bed.', ['under', 'on', 'at'], 0, 'Below the bed → under.', 'पलंग के नीचे → under।'),
      ex('The pen is ___ my bag.', ['on', 'in', 'at'], 1, 'Inside the bag → in.', 'बैग के अंदर → in।'),
      ex('He sits ___ me in class.', ['next to', 'next', 'beside of'], 0, 'We say "next to" (or "beside").', '"next to" (या "beside") कहते हैं।'),
      ex('Choose the correct sentence.', ['She is at the kitchen.', 'She is on the kitchen.', 'She is in the kitchen.'], 2, 'Inside a room → in.', 'कमरे के अंदर → in।'),
      ex('The bank is ___ the post office and the school.', ['between', 'among', 'in'], 0, 'Two things on each side → between.', 'दो चीज़ों के बीच → between।'),
    ],
  },
  {
    id: 'comparatives', level: 'A2',
    title: { en: 'Comparatives and superlatives', hi: 'तुलना: -er / -est, more / most' },
    rule: {
      en: ['Short words: -er / -est (tall, taller, the tallest).', 'Long words: more / the most (more useful, the most useful).', 'Irregular: good, better, best; bad, worse, worst. Use "than" after a comparative.'],
      hi: ['छोटे शब्द: -er / -est (tall, taller, the tallest)।', 'लंबे शब्द: more / the most (more useful, the most useful)।', 'अलग रूप: good, better, best; bad, worse, worst। तुलना के बाद "than"।'],
    },
    examples: ['Delhi is bigger than Chandigarh.', 'This phone is more expensive than that one.', 'She is the best speaker in our batch.', 'Today is hotter than yesterday.', 'This is the most important chapter.'],
    mistake: { wrong: 'He is more taller than me.', right: 'He is taller than me.' },
    exercises: [
      ex('My room is ___ than yours.', ['small', 'smaller', 'smallest'], 1, 'Comparing two → smaller than.', 'दो की तुलना → smaller than।'),
      ex('This is the ___ day of the year.', ['hotter', 'hottest', 'most hot'], 1, 'One out of many → the hottest.', 'सबमें से एक → the hottest।'),
      ex('Choose the correct sentence.', ['Maths is more easier than physics.', 'Maths is easier than physics.', 'Maths is easier then physics.'], 1, 'Use -er OR more, not both; and "than", not "then".', '-er या more, दोनों नहीं; और "than", "then" नहीं।'),
      ex('Her English is ___ than mine.', ['gooder', 'better', 'best'], 1, 'good → better.', 'good → better।'),
      ex('It is the ___ beautiful place I have seen.', ['more', 'most', 'much'], 1, 'Long adjective, superlative → the most.', 'लंबा शब्द, सबसे ज़्यादा → the most।'),
      ex('The traffic today is ___ than last week.', ['bad', 'worse', 'worst'], 1, 'bad → worse.', 'bad → worse।'),
      ex('Choose the correct sentence.', ['He is the most intelligent student in class.', 'He is the intelligentest student in class.', 'He is most intelligent than all.'], 0, 'Long word → the most intelligent.', 'लंबा शब्द → the most intelligent।'),
      ex('A train is ___ than a bus.', ['fast', 'faster', 'more fast'], 1, 'Short word → faster.', 'छोटा शब्द → faster।'),
    ],
  },
  // ───────────── B1 ─────────────
  {
    id: 'modals', level: 'B1',
    title: { en: 'Modal verbs: can, could, should, must', hi: 'Modal verbs (सकना, चाहिए, ज़रूर): can, could, should, must' },
    rule: {
      en: ['can = ability or permission; could = past ability or polite request.', 'should = advice; must = strong need or rule.', 'After a modal: base verb, no "to", no -s. She can swim.'],
      hi: ['can = क्षमता या अनुमति; could = बीती क्षमता या विनम्र अनुरोध।', 'should = सलाह; must = ज़रूरी या नियम।', 'modal के बाद मूल verb, न "to", न -s: She can swim।'],
    },
    examples: ['Can I leave early today?', 'Could you please repeat the question?', 'You should revise every day.', 'Employees must wear their ID cards.', 'I could run fast when I was young.'],
    mistake: { wrong: 'She can speaks three languages.', right: 'She can speak three languages.' },
    exercises: [
      ex('You look tired. You ___ rest.', ['must to', 'should', 'can to'], 1, 'Advice → should.', 'सलाह → should।'),
      ex('___ you help me with this form, please?', ['Could', 'Must', 'Should'], 0, 'A polite request → Could.', 'विनम्र अनुरोध → Could।'),
      ex('Choose the correct sentence.', ['He can drives a car.', 'He can drive a car.', 'He can to drive a car.'], 1, 'Modal + base verb.', 'Modal + मूल verb।'),
      ex('Passengers ___ wear seat belts. It is the law.', ['must', 'could', 'can'], 0, 'A rule → must.', 'नियम → must।'),
      ex('When I was ten, I ___ swim.', ['can', 'could', 'should'], 1, 'Past ability → could.', 'बीते समय की क्षमता → could।'),
      ex('Choose the correct sentence.', ['You should to see a doctor.', 'You should see a doctor.', 'You should seeing a doctor.'], 1, 'No "to" after should.', 'should के बाद "to" नहीं।'),
      ex('You ___ use your phone during the exam. It is not allowed.', ['mustn\'t', 'don\'t must', 'shouldn\'t to'], 0, 'Not allowed → mustn\'t.', 'मना है → mustn\'t।'),
      ex('___ I come in, sir?', ['May', 'Must', 'Should'], 0, 'Asking permission politely → May I...?', 'विनम्रता से अनुमति → May I...?'),
    ],
  },
  {
    id: 'present-perfect', level: 'B1',
    title: { en: 'Present perfect', hi: 'Present perfect (अभी-अभी पूरा हुआ काम: has/have + V3)' },
    rule: {
      en: ['have/has + past participle (V3): I have finished.', 'Past action with a link to now, no exact time: I have lost my ID card.', 'Often with just, already, yet, ever, never, since, for.'],
      hi: ['have/has + verb का तीसरा रूप (V3): I have finished।', 'बीता काम जिसका असर अभी है, समय नहीं बताया: I have lost my ID card।', 'अक्सर just, already, yet, ever, never, since, for के साथ।'],
    },
    examples: ['I have just sent the email.', 'She has never been to Kerala.', 'Have you ever spoken on stage?', 'We have lived here since 2015.', 'He has worked here for three years.'],
    mistake: { wrong: 'I have seen him yesterday.', right: 'I saw him yesterday.' },
    exercises: [
      ex('I ___ my homework. Can I go out now?', ['have finished', 'finished yesterday', 'has finished'], 0, 'Done, with a result now → have finished.', 'काम हो गया, असर अभी → have finished।'),
      ex('She ___ to Mumbai many times.', ['has been', 'have been', 'is been'], 0, 'She → has + been.', 'She → has + been।'),
      ex('Choose the correct sentence.', ['Have you ever eaten dosa?', 'Did you ever eaten dosa?', 'Have you ever ate dosa?'], 0, 'Have + V3 (eaten).', 'Have + V3 (eaten)।'),
      ex('We have known each other ___ 2019.', ['for', 'since', 'from'], 1, 'A starting point → since.', 'शुरुआत का समय → since।'),
      ex('He has been ill ___ three days.', ['since', 'for', 'from'], 1, 'A length of time → for.', 'समय की अवधि → for।'),
      ex('I haven\'t received the offer letter ___.', ['already', 'yet', 'just'], 1, 'Negative → yet.', 'नकार वाक्य → yet।'),
      ex('Choose the correct sentence.', ['They have went home.', 'They have gone home.', 'They has gone home.'], 1, 'go → gone (V3); they → have.', 'go → gone (V3); they → have।'),
      ex('The results ___ just come out.', ['has', 'have', 'are'], 1, 'Results (plural) → have.', 'Results (बहुवचन) → have।'),
    ],
  },
  {
    id: 'perfect-vs-past', level: 'B1',
    title: { en: 'Present perfect vs past simple', hi: 'Present perfect बनाम past simple' },
    rule: {
      en: ['Finished time (yesterday, in 2020, last week, ago) → past simple.', 'No time, or time up to now (ever, yet, so far, this year) → present perfect.', 'Questions with "When...?" → past simple.'],
      hi: ['ख़त्म हो चुका समय (yesterday, in 2020, ago) → past simple।', 'समय नहीं बताया या अब तक का समय (ever, yet, so far) → present perfect।', '"When...?" वाले सवाल → past simple।'],
    },
    examples: ['I have visited Agra twice.', 'I visited Agra last December.', 'She has already submitted the form.', 'She submitted the form two days ago.', 'When did you join this company?'],
    mistake: { wrong: 'I have completed my B.Tech in 2023.', right: 'I completed my B.Tech in 2023.' },
    exercises: [
      ex('I ___ him last Monday.', ['have met', 'met', 'has met'], 1, '"Last Monday" is finished time → past simple.', '"Last Monday" बीता समय → past simple।'),
      ex('I ___ three interviews so far this month.', ['gave', 'have given', 'give'], 1, '"So far" = up to now → present perfect.', '"So far" = अब तक → present perfect।'),
      ex('Choose the correct sentence.', ['When have you come?', 'When did you come?', 'When you came?'], 1, '"When" questions → past simple.', '"When" वाले सवाल → past simple।'),
      ex('She ___ in Pune since 2020.', ['lived', 'has lived', 'lives'], 1, '"Since" + still true → present perfect.', '"Since" + अभी भी सच → present perfect।'),
      ex('We ___ the project two weeks ago.', ['have started', 'started', 'has started'], 1, '"Ago" → past simple.', '"Ago" → past simple।'),
      ex('Choose the correct sentence.', ['I have lost my phone. Can I use yours?', 'I lost my phone. Can I use yours yesterday?', 'I have lost my phone yesterday.'], 0, 'Result now, no time → present perfect.', 'असर अभी, समय नहीं → present perfect।'),
      ex('___ you ever ___ a flight?', ['Did / took', 'Have / taken', 'Have / took'], 1, '"Ever" → have + V3 (taken).', '"Ever" → have + V3 (taken)।'),
      ex('He ___ his degree in 2021.', ['has finished', 'finished', 'have finished'], 1, '"In 2021" is a finished time → past simple.', '"In 2021" बीता समय → past simple।'),
    ],
  },
  {
    id: 'first-conditional', level: 'B1',
    title: { en: 'First conditional (if + present, will)', hi: 'First conditional (शर्त वाले वाक्य: if + present, will)' },
    rule: {
      en: ['If + present simple, will + verb.', 'For real, possible situations in the future.', 'No "will" in the if-part: If it rains (not "if it will rain").'],
      hi: ['If + present simple, will + verb।', 'भविष्य की असली, संभव स्थिति के लिए।', 'if वाले हिस्से में "will" नहीं: If it rains ("if it will rain" नहीं)।'],
    },
    examples: ['If you study daily, you will clear the exam.', 'If it rains, the match will be cancelled.', 'I will call you if I get the job.', 'If we leave now, we will catch the train.', 'If you don\'t hurry, you will miss the bus.'],
    mistake: { wrong: 'If you will come, I will be happy.', right: 'If you come, I will be happy.' },
    exercises: [
      ex('If you ___ hard, you will pass.', ['will work', 'work', 'worked'], 1, 'If-part → present simple.', 'if वाला हिस्सा → present simple।'),
      ex('If it rains, we ___ at home.', ['stay', 'will stay', 'stayed'], 1, 'Result → will + verb.', 'नतीजा → will + verb।'),
      ex('Choose the correct sentence.', ['If I will get leave, I will visit you.', 'If I get leave, I will visit you.', 'If I get leave, I visit you tomorrow.'], 1, 'If + present, will + verb.', 'If + present, will + verb।'),
      ex('She will be angry if you ___ late again.', ['are', 'will be', 'were'], 0, 'If-part → present: are.', 'if वाला हिस्सा → present: are।'),
      ex('If he ___ the bus, he will take an auto.', ['misses', 'will miss', 'miss'], 0, 'He → misses (present simple).', 'He → misses (present simple)।'),
      ex('What ___ you do if they offer you the job?', ['do', 'will', 'are'], 1, 'Result question → will.', 'नतीजे का सवाल → will।'),
      ex('Choose the correct sentence.', ['If you don\'t eat, you will feel weak.', 'If you won\'t eat, you will feel weak.', 'If you don\'t eat, you feel weak tomorrow.'], 0, 'If + present (don\'t eat), will + verb.', 'If + present (don\'t eat), will + verb।'),
      ex('I ___ you the notes if I find them.', ['send', 'will send', 'sent'], 1, 'Result → will send.', 'नतीजा → will send।'),
    ],
  },
  {
    id: 'gerund-infinitive', level: 'B1',
    title: { en: 'Gerund (-ing) vs infinitive (to + verb)', hi: 'Gerund (-ing) बनाम infinitive (to + verb)' },
    rule: {
      en: ['After enjoy, finish, avoid, mind, suggest → -ing: I enjoy reading.', 'After want, decide, hope, plan, agree → to + verb: I want to learn.', 'After a preposition → -ing: I am good at speaking.'],
      hi: ['enjoy, finish, avoid, mind, suggest के बाद → -ing: I enjoy reading।', 'want, decide, hope, plan, agree के बाद → to + verb: I want to learn।', 'preposition के बाद → -ing: I am good at speaking।'],
    },
    examples: ['I enjoy listening to old songs.', 'She decided to apply for the job.', 'Do you mind waiting for five minutes?', 'We are planning to start a small business.', 'He is interested in learning French.'],
    mistake: { wrong: 'I am looking forward to meet you.', right: 'I am looking forward to meeting you.' },
    exercises: [
      ex('I enjoy ___ cricket.', ['to play', 'playing', 'play'], 1, 'enjoy + -ing.', 'enjoy + -ing।'),
      ex('She wants ___ a teacher.', ['becoming', 'to become', 'become'], 1, 'want + to + verb.', 'want + to + verb।'),
      ex('Choose the correct sentence.', ['He avoided to answer.', 'He avoided answering.', 'He avoided answer.'], 1, 'avoid + -ing.', 'avoid + -ing।'),
      ex('We decided ___ a taxi.', ['taking', 'to take', 'take'], 1, 'decide + to + verb.', 'decide + to + verb।'),
      ex('I am good at ___ presentations.', ['make', 'to make', 'making'], 2, 'After a preposition (at) → -ing.', 'preposition (at) के बाद → -ing।'),
      ex('Have you finished ___ the report?', ['writing', 'to write', 'write'], 0, 'finish + -ing.', 'finish + -ing।'),
      ex('Choose the correct sentence.', ['I hope to see you soon.', 'I hope seeing you soon.', 'I hope see you soon.'], 0, 'hope + to + verb.', 'hope + to + verb।'),
      ex('Thank you for ___ me.', ['help', 'to help', 'helping'], 2, 'After "for" → -ing.', '"for" के बाद → -ing।'),
    ],
  },
  {
    id: 'relative-clauses', level: 'B1',
    title: { en: 'Relative clauses: who, which, that', hi: 'Relative clauses (जोड़ने वाले शब्द): who, which, that' },
    rule: {
      en: ['who → people: the girl who won.', 'which → things and animals: the bus which goes to Andheri.', 'that → people or things (in everyday English): the book that I bought.'],
      hi: ['who → लोगों के लिए: the girl who won।', 'which → चीज़ों और जानवरों के लिए: the bus which goes to Andheri।', 'that → लोग या चीज़ें (रोज़ की अंग्रेज़ी में): the book that I bought।'],
    },
    examples: ['The man who lives next door is a pilot.', 'This is the laptop which I bought last month.', 'The teacher that taught us English has retired.', 'I lost the pen that you gave me.', 'Students who finish early can leave.'],
    mistake: { wrong: 'The boy which sits next to me is from Assam.', right: 'The boy who sits next to me is from Assam.' },
    exercises: [
      ex('The doctor ___ treated me was very kind.', ['which', 'who', 'where'], 1, 'A person → who.', 'व्यक्ति → who।'),
      ex('The phone ___ I bought is very fast.', ['who', 'which', 'whom'], 1, 'A thing → which.', 'चीज़ → which।'),
      ex('Choose the correct sentence.', ['She is the girl who sings well.', 'She is the girl which sings well.', 'She is the girl who sing well.'], 0, 'Person → who; she → sings.', 'व्यक्ति → who; she → sings।'),
      ex('The train ___ leaves at 6 is always late.', ['who', 'that', 'whose'], 1, 'A thing → that (or which).', 'चीज़ → that (या which)।'),
      ex('I know a boy ___ father is a pilot.', ['who', 'whose', 'which'], 1, 'Belonging (his father) → whose.', 'किसी का (उसके पिता) → whose।'),
      ex('Choose the correct sentence.', ['The book what you gave me is good.', 'The book that you gave me is good.', 'The book who you gave me is good.'], 1, 'A thing → that/which, never "what" here.', 'चीज़ → that/which, यहाँ "what" नहीं।'),
      ex('People ___ exercise daily stay fit.', ['which', 'who', 'whose'], 1, 'People → who.', 'लोग → who।'),
      ex('This is the city ___ I was born.', ['which', 'where', 'who'], 1, 'A place + "I was born" → where.', 'जगह + "I was born" → where।'),
    ],
  },

  // ───────────── B2 ─────────────
  {
    id: 'second-conditional', level: 'B2',
    title: { en: 'Second conditional (if + past, would)', hi: 'Second conditional (काल्पनिक शर्त: if + past, would)' },
    rule: {
      en: ['If + past simple, would + verb.', 'For unreal or unlikely situations now or in the future.', 'With "be", use "were" for all: If I were you...'],
      hi: ['If + past simple, would + verb।', 'अभी या भविष्य की काल्पनिक या मुश्किल स्थिति के लिए।', '"be" के लिए सबके साथ "were": If I were you...'],
    },
    examples: ['If I had more time, I would learn the guitar.', 'If I were you, I would accept the offer.', 'If she lived closer, we would meet more often.', 'What would you do if you won the lottery?', 'If we had a car, we wouldn\'t take the bus.'],
    mistake: { wrong: 'If I would have money, I would buy a house.', right: 'If I had money, I would buy a house.' },
    exercises: [
      ex('If I ___ rich, I would travel the world.', ['am', 'were', 'will be'], 1, 'Unreal → If I were.', 'काल्पनिक → If I were।'),
      ex('If she studied more, she ___ better marks.', ['will get', 'would get', 'gets'], 1, 'Result → would + verb.', 'नतीजा → would + verb।'),
      ex('Choose the correct sentence.', ['If I would know, I would tell you.', 'If I knew, I would tell you.', 'If I know, I would tell you.'], 1, 'If + past simple (knew), no "would" in the if-part.', 'If + past simple (knew), if वाले हिस्से में "would" नहीं।'),
      ex('If I were you, I ___ talk to the manager.', ['will', 'would', 'am'], 1, 'Advice → would.', 'सलाह → would।'),
      ex('What would you do if you ___ a snake?', ['see', 'saw', 'will see'], 1, 'If + past simple → saw.', 'If + past simple → saw।'),
      ex('He would buy a bike if he ___ enough money.', ['has', 'had', 'would have'], 1, 'If + past simple → had.', 'If + past simple → had।'),
      ex('Choose the correct sentence.', ['If we lived in Shimla, we would see snow.', 'If we live in Shimla, we would see snow.', 'If we lived in Shimla, we will see snow.'], 0, 'If + past, would + verb.', 'If + past, would + verb।'),
      ex('If it ___ so expensive, I would buy it.', ["isn't", "weren't", "won't be"], 1, "If + past simple. In this pattern \"weren't\" is best (\"wasn't\" is also heard in speech).", "If + past simple। इस पैटर्न में \"weren't\" सबसे सही है (बोलचाल में \"wasn't\" भी सुनते हैं)।"),
    ],
  },
  {
    id: 'passive', level: 'B2',
    title: { en: 'Passive voice (present and past)', hi: 'Passive voice (present और past)' },
    rule: {
      en: ['be + past participle (V3). Present: is/are made. Past: was/were made.', 'Use it when the action matters more than who did it.', 'Add "by" to say who: The bridge was built by engineers.'],
      hi: ['be + V3। Present: is/are made। Past: was/were made।', 'जब काम ज़्यादा ज़रूरी हो, करने वाला नहीं।', 'करने वाला बताने के लिए "by": The bridge was built by engineers।'],
    },
    examples: ['English is spoken in many countries.', 'The results were announced yesterday.', 'Tea is grown in Assam.', 'The meeting was cancelled.', 'These phones are made in India.'],
    mistake: { wrong: 'The letter was wrote by him.', right: 'The letter was written by him.' },
    exercises: [
      ex('Rice ___ in many states of India.', ['grows', 'is grown', 'are grown'], 1, 'Rice (uncountable) → is + grown.', 'Rice (एकवचन) → is + grown।'),
      ex('The thief ___ by the police last night.', ['caught', 'was caught', 'is caught'], 1, 'Past passive → was + V3.', 'Past passive → was + V3।'),
      ex('Choose the correct sentence.', ['The windows are cleaned every week.', 'The windows is cleaned every week.', 'The windows cleaned every week.'], 0, 'Windows (plural) → are + V3.', 'Windows (बहुवचन) → are + V3।'),
      ex('This temple ___ 500 years ago.', ['was built', 'is built', 'built'], 0, '"Ago" → past passive: was built.', '"Ago" → past passive: was built।'),
      ex('The emails ___ every morning.', ['is checked', 'are checked', 'checked'], 1, 'Emails (plural), present → are checked.', 'Emails (बहुवचन), present → are checked।'),
      ex('Choose the correct sentence.', ['The match was watched by millions.', 'The match was watch by millions.', 'The match watched by millions.'], 0, 'was + V3 (watched).', 'was + V3 (watched)।'),
      ex('My bike ___ last week.', ['was stolen', 'was stole', 'stolen'], 0, 'steal → stolen (V3).', 'steal → stolen (V3)।'),
      ex('Hindi and English ___ in our office.', ['is used', 'are used', 'used'], 1, 'Two languages (plural) → are used.', 'दो भाषाएँ (बहुवचन) → are used।'),
    ],
  },
  {
    id: 'reported-speech', level: 'B2',
    title: { en: 'Reported speech basics', hi: 'Reported speech (किसी की बात बताना)' },
    rule: {
      en: ['After "said", move the tense one step back: "I am tired" → He said he was tired.', 'will → would, can → could, am/is → was.', 'Change pronouns and time words: today → that day, tomorrow → the next day.'],
      hi: ['"said" के बाद tense एक कदम पीछे: "I am tired" → He said he was tired।', 'will → would, can → could, am/is → was।', 'सर्वनाम और समय के शब्द बदलें: today → that day, tomorrow → the next day।'],
    },
    examples: ['She said that she was busy.', 'He told me he would call later.', 'The manager said the meeting had started.', 'Riya said she could come.', 'They asked me where I lived.'],
    mistake: { wrong: 'He said me that he is coming.', right: 'He told me that he was coming.' },
    exercises: [
      ex('"I am hungry." → She said she ___ hungry.', ['is', 'was', 'were'], 1, 'is → was.', 'is → was।'),
      ex('"I will help you." → He said he ___ help me.', ['will', 'would', 'can'], 1, 'will → would.', 'will → would।'),
      ex('Choose the correct sentence.', ['She said me the truth.', 'She told me the truth.', 'She told to me the truth.'], 1, '"Tell" takes a person directly: told me.', '"Tell" के बाद सीधे व्यक्ति: told me।'),
      ex('"I can drive." → Amit said he ___ drive.', ['can', 'could', 'would'], 1, 'can → could.', 'can → could।'),
      ex('"We live in Noida." → They said they ___ in Noida.', ['lived', 'live', 'living'], 0, 'Present → past: lived.', 'Present → past: lived।'),
      ex('"Where do you work?" → He asked me where I ___.', ['work', 'worked', 'do work'], 1, 'Reported question: normal word order, past tense.', 'बताया गया सवाल: सीधा क्रम, past tense।'),
      ex('Choose the correct sentence.', ['He asked me what was my name.', 'He asked me what my name was.', 'He asked me what is my name.'], 1, 'Reported question: subject before verb (my name was).', 'बताया गया सवाल: पहले कर्ता फिर verb (my name was)।'),
      ex('"I am coming tomorrow." → She said she was coming ___.', ['tomorrow', 'the next day', 'yesterday'], 1, 'tomorrow → the next day.', 'tomorrow → the next day।'),
    ],
  },


  {
    id: 'indian-english', level: 'B2',
    title: { en: 'Common Indian-English mistakes', hi: 'Indian English की आम गलतियाँ' },
    rule: {
      en: ['Some phrases sound fine in India but confuse others.', 'Say "this morning", not "today morning"; "discuss the plan", not "discuss about".', 'Say "reply", not "revert back"; "I have a car", not "I am having a car".'],
      hi: ['कुछ वाक्य भारत में ठीक लगते हैं, पर बाहर के लोगों को उलझाते हैं।', '"today morning" नहीं, "this morning"; "discuss about" नहीं, "discuss the plan"।', '"revert back" नहीं, "reply"; "I am having a car" नहीं, "I have a car"।'],
    },
    examples: ['I have a car.', 'Let us discuss the budget.', 'Please reply by Friday.', 'I met him this morning.', 'He is my cousin.'],
    mistake: { wrong: 'We will discuss about it today morning.', right: 'We will discuss it this morning.' },
    exercises: [
      ex('Choose the correct sentence.', ['I am having two brothers.', 'I have two brothers.', 'I am have two brothers.'], 1, '"Have" meaning own is not used with -ing.', '"Have" (होना/मालिक) -ing के साथ नहीं आता।'),
      ex('Choose the correct sentence.', ['We discussed about the plan.', 'We discussed the plan.', 'We discussed on the plan.'], 1, '"Discuss" needs no "about".', '"Discuss" के साथ "about" नहीं लगता।'),
      ex('Choose the correct sentence.', ['Please revert back soon.', 'Please reply soon.', 'Please revert back to me back.'], 1, '"Revert" already means return; "reply" is clearer.', '"Revert" में पहले से "back" का मतलब है; "reply" साफ़ है।'),
      ex('I saw him ___.', ['today morning', 'this morning', 'morning today'], 1, 'We say "this morning", "yesterday evening".', '"this morning", "yesterday evening" कहते हैं।'),
      ex('Choose the correct sentence.', ['She is my cousin sister.', 'She is my cousin.', 'She is my sister cousin.'], 1, '"Cousin" is enough for a boy or girl.', '"Cousin" लड़का-लड़की दोनों के लिए काफ़ी है।'),
      ex('Choose the best sentence.', ['Do one thing, call him now.', 'Here\'s an idea: call him now.', 'Do one thing call him.'], 1, '"Do one thing" is Indian English; say "Here\'s an idea" or just "Call him now".', '"Do one thing" Indian English है; "Here\'s an idea" या सीधे "Call him now" कहें।'),
      ex('Choose the correct sentence.', ['I am from Bihar only.', 'I am from Bihar.', 'I am only from Bihar itself.'], 1, 'Extra "only" / "itself" is not needed.', 'फ़ालतू "only" / "itself" की ज़रूरत नहीं।'),
      ex('Choose the correct sentence.', ['Kindly do the needful.', 'Could you please send the report?', 'Please do needful.'], 1, 'Say exactly what you need instead of "do the needful".', '"do the needful" की जगह साफ़ बताएँ कि क्या चाहिए।'),
    ],
  },];

const BY_ID = new Map(GRAMMAR_TOPICS.map((t) => [t.id, t]));
export const grammarById = (id: string | undefined | null): GrammarTopic | undefined => (id ? BY_ID.get(id) : undefined);
