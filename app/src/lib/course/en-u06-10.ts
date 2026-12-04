// FEAT-021 built-in English course, units 6-10 (lessons u06l1 .. u10l4).
// status 'reviewed' means the English text (words, tiles, distractors, meaning.en) was hand-built for this course.
// NOTE: the Hindi meanings (meaning.hi) are an AI draft and MUST be reviewed by a Hindi speaker before release.
import type { LessonFill, Phrase, Word } from './types';

const w = (id: string, text: string, en: string, hi: string): Word => ({ id, text, meaning: { en, hi } });
const p = (id: string, tiles: string[], distractors: string[], en: string, hi: string): Phrase => ({ id, tiles, distractors, meaning: { en, hi } });
const lesson = (lessonId: string, words: Word[], phrases: Phrase[]): LessonFill => ({ lessonId, lang: 'en', status: 'reviewed', words, phrases });

const LESSONS: LessonFill[] = [
  // ---------- Unit 6: My home ----------
  lesson('u06l1', [
    w('house', 'house', 'The building where a family lives.', 'घर / मकान'),
    w('door', 'door', 'You open it to go in or out.', 'दरवाज़ा'),
    w('bed', 'bed', 'You sleep on it.', 'बिस्तर / पलंग'),
    w('chair', 'chair', 'You sit on it.', 'कुर्सी'),
  ], [
    p('p-this-is-my-house', ['This is', 'my', 'house'], ['your'], 'This is my house.', 'यह मेरा घर है।'),
  ]),
  lesson('u06l2', [
    w('tv', 'TV', 'You watch shows and cricket on it.', 'टीवी'),
    w('phone', 'phone', 'You call people on it.', 'फ़ोन'),
    w('light', 'light', 'It makes the room bright at night.', 'बत्ती / लाइट'),
    w('computer', 'computer', 'A machine to type, learn and play on.', 'कंप्यूटर'),
  ], [
    p('p-turn-on-the-light', ['Turn on', 'the', 'light'], ['off'], 'Turn on the light.', 'लाइट जलाओ।'),
  ]),
  lesson('u06l3', [
    w('kitchen', 'kitchen', 'The room where we cook food.', 'रसोई / किचन'),
    w('plate', 'plate', 'You put food on it to eat.', 'थाली / प्लेट'),
    w('spoon', 'spoon', 'You eat dal and rice with it.', 'चम्मच'),
    w('soap', 'soap', 'You wash your hands with it.', 'साबुन'),
  ], [
    p('p-wash-your-hands', ['Wash', 'your', 'hands'], ['my'], 'Wash your hands.', 'अपने हाथ धोओ।'),
  ]),
  lesson('u06l4', [
    w('book', 'book', 'You read it. It has pages.', 'किताब'),
    w('bag', 'bag', 'You carry books in it.', 'बस्ता / बैग'),
    w('key', 'key', 'It opens a lock.', 'चाबी'),
    w('pen', 'pen', 'You write with it.', 'पेन / कलम'),
    w('umbrella', 'umbrella', 'It keeps you dry in the rain.', 'छाता'),
  ], [
    p('p-i-have-a-pen', ['I have', 'a', 'pen'], ['book'], 'I have a pen.', 'मेरे पास एक पेन है।'),
    p('p-my-bag-is-here', ['My bag', 'is', 'here'], ['there'], 'My bag is here.', 'मेरा बैग यहाँ है।'),
  ]),

  // ---------- Unit 7: My day ----------
  lesson('u07l1', [
    w('wake-up', 'wake up', 'To open your eyes after sleep.', 'जागना / उठना'),
    w('bath', 'bath', 'You wash your body with water.', 'नहाना / स्नान'),
    w('breakfast', 'breakfast', 'The first food of the day.', 'नाश्ता'),
  ], [
    p('p-i-wake-up-at-seven', ['I wake up', 'at', 'seven'], ['in'], 'I wake up at seven.', 'मैं सात बजे उठता/उठती हूँ।'),
  ]),
  lesson('u07l2', [
    w('study', 'study', 'To read and learn things.', 'पढ़ाई करना'),
    w('work', 'work', 'What grown-ups do at a job.', 'काम'),
    w('play', 'play', 'To have fun with games.', 'खेलना'),
    w('cricket', 'cricket', 'A game with a bat and a ball.', 'क्रिकेट'),
  ], [
    p('p-i-play-cricket', ['I play', 'cricket'], ['study'], 'I play cricket.', 'मैं क्रिकेट खेलता/खेलती हूँ।'),
    p('p-i-go-to-school', ['I go', 'to', 'school'], ['at'], 'I go to school.', 'मैं स्कूल जाता/जाती हूँ।'),
  ]),
  lesson('u07l3', [
    w('walk', 'walk', 'To go on your feet.', 'चलना / टहलना'),
    w('dinner', 'dinner', 'The food we eat at night.', 'रात का खाना'),
    w('music', 'music', 'Songs and sounds you listen to.', 'संगीत / गाना'),
    w('sleep', 'sleep', 'To close your eyes and rest at night.', 'सोना'),
  ], [
    p('p-i-sleep-at-ten', ['I sleep', 'at', 'ten'], ['on'], 'I sleep at ten.', 'मैं दस बजे सोता/सोती हूँ।'),
  ]),
  lesson('u07l4', [
    w('time', 'time', 'What a clock shows.', 'समय'),
    w('early', 'early', 'Before the right time.', 'जल्दी'),
    w('late', 'late', 'After the right time.', 'देर से'),
  ], [
    p('p-i-am-late-today', ['I am', 'late', 'today'], ['early'], 'I am late today.', 'आज मुझे देर हो गई।'),
  ]),

  // ---------- Unit 8: Going out ----------
  lesson('u08l1', [
    w('auto', 'auto', 'An auto-rickshaw with three wheels.', 'ऑटो / ऑटो-रिक्शा'),
    w('bus', 'bus', 'A big vehicle for many people.', 'बस'),
    w('train', 'train', 'It runs on rails from station to station.', 'रेलगाड़ी / ट्रेन'),
    w('cycle', 'cycle', 'A bicycle with two wheels.', 'साइकिल'),
  ], [
    p('p-i-go-by-bus', ['I go', 'by', 'bus'], ['in'], 'I go by bus.', 'मैं बस से जाता/जाती हूँ।'),
  ]),
  lesson('u08l2', [
    w('station', 'station', 'Where you get on a train.', 'स्टेशन'),
    w('market', 'market', 'Where people buy and sell things.', 'बाज़ार'),
    w('hospital', 'hospital', 'Where doctors help sick people.', 'अस्पताल'),
    w('park', 'park', 'A green place with trees to play.', 'पार्क / बगीचा'),
  ], [
    p('p-go-to-the-station', ['Go to', 'the station', 'please'], ['market'], 'Go to the station, please.', 'स्टेशन चलिए, प्लीज़।'),
  ]),
  lesson('u08l3', [
    w('left', 'left', 'The side of your left hand.', 'बाएँ'),
    w('right', 'right', 'The side of your right hand.', 'दाएँ'),
    w('straight', 'straight', 'Go on, do not turn.', 'सीधे'),
    w('stop', 'stop', 'Do not move any more.', 'रुको'),
  ], [
    p('p-turn-left', ['Turn', 'left'], ['right'], 'Turn left.', 'बाएँ मुड़िए।'),
    p('p-stop-here-please', ['Stop', 'here', 'please'], ['there'], 'Stop here, please.', 'यहीं रोकिए, प्लीज़।'),
  ]),
  lesson('u08l4', [
    w('money', 'money', 'Rupees you pay with.', 'पैसे'),
    w('ticket', 'ticket', 'A paper you need for a bus or train.', 'टिकट'),
    w('road', 'road', 'Cars and autos drive on it.', 'सड़क'),
  ], [
    p('p-one-ticket-please', ['One', 'ticket', 'please'], ['two'], 'One ticket, please.', 'एक टिकट, प्लीज़।'),
    p('p-here-is-the-money', ['Here is', 'the', 'money'], ['ticket'], 'Here is the money.', 'ये लीजिए पैसे।'),
  ]),

  // ---------- Unit 9: Simple questions ----------
  lesson('u09l1', [
    w('what', 'what', 'A word to ask about a thing.', 'क्या'),
    w('who', 'who', 'A word to ask about a person.', 'कौन'),
    w('why', 'why', 'A word to ask for the reason.', 'क्यों'),
  ], [
    p('p-what-is-this', ['What', 'is', 'this?'], ['who'], 'What is this?', 'यह क्या है?'),
    p('p-who-is-she', ['Who', 'is', 'she?'], ['what'], 'Who is she?', 'वह कौन है?'),
  ]),
  lesson('u09l2', [
    w('where', 'where', 'A word to ask about a place.', 'कहाँ'),
    w('here', 'here', 'In this place, near me.', 'यहाँ'),
    w('there', 'there', 'In that place, not near me.', 'वहाँ'),
  ], [
    p('p-where-is-the-market', ['Where', 'is', 'the market?'], ['here'], 'Where is the market?', 'बाज़ार कहाँ है?'),
  ]),
  lesson('u09l3', [
    w('how-much', 'how much', 'Words to ask the price.', 'कितने का / कितना'),
    w('how-many', 'how many', 'Words to ask the number of things.', 'कितने'),
    w('expensive', 'expensive', 'It costs a lot of money.', 'महँगा'),
  ], [
    p('p-how-much-is-this', ['How much', 'is', 'this?'], ['How many'], 'How much is this?', 'यह कितने का है?'),
    p('p-it-is-too-expensive', ['It is', 'too', 'expensive'], ['cheap'], 'It is too expensive.', 'यह बहुत महँगा है।'),
  ]),
  lesson('u09l4', [
    w('when', 'when', 'A word to ask about the time or day.', 'कब'),
    w('now', 'now', 'At this time.', 'अभी'),
    w('tomorrow', 'tomorrow', 'The day after today.', 'कल (आने वाला)'),
    w('yesterday', 'yesterday', 'The day before today.', 'कल (बीता हुआ)'),
  ], [
    p('p-what-time-is-it', ['What', 'time', 'is it?'], ['when'], 'What time is it?', 'कितने बजे हैं?'),
    p('p-when-is-diwali', ['When', 'is', 'Diwali?'], ['where'], 'When is Diwali?', 'दिवाली कब है?'),
  ]),

  // ---------- Unit 10: Festivals and feelings ----------
  lesson('u10l1', [
    w('happy', 'happy', 'Feeling good, with a smile.', 'खुश'),
    w('sad', 'sad', 'Feeling bad, maybe with tears.', 'उदास / दुखी'),
    w('angry', 'angry', 'Feeling very upset.', 'गुस्सा / नाराज़'),
    w('tired', 'tired', 'You want to rest or sleep.', 'थका हुआ'),
  ], [
    p('p-how-are-you', ['How', 'are you?'], ['who'], 'How are you?', 'आप कैसे हैं?'),
    p('p-i-am-happy', ['I am', 'happy'], ['you are'], 'I am happy.', 'मैं खुश हूँ।'),
  ]),
  lesson('u10l2', [
    w('fine', 'fine', 'Well and okay.', 'ठीक'),
    w('sick', 'sick', 'Not well. You may need a doctor.', 'बीमार'),
    w('scared', 'scared', 'Afraid of something.', 'डरा हुआ'),
  ], [
    p('p-i-am-fine-thank-you', ['I am', 'fine', 'thank you'], ['sick'], 'I am fine, thank you.', 'मैं ठीक हूँ, धन्यवाद।'),
  ]),
  lesson('u10l3', [
    w('diwali', 'Diwali', 'The festival of lights.', 'दिवाली'),
    w('sweets', 'sweets', 'Sweet food like laddoo and barfi.', 'मिठाई'),
    w('fireworks', 'fireworks', 'Bright lights that go bang in the sky.', 'आतिशबाज़ी / पटाखे'),
    w('gift', 'gift', 'Something nice you give to a person.', 'तोहफ़ा / उपहार'),
  ], [
    p('p-happy-diwali', ['Happy', 'Diwali'], ['Holi'], 'Happy Diwali!', 'दिवाली की शुभकामनाएँ!'),
  ]),
  lesson('u10l4', [
    w('eid', 'Eid', 'A happy festival with prayers and sweet seviyan.', 'ईद'),
    w('holi', 'Holi', 'The festival of colours.', 'होली'),
    w('colour', 'colour', 'Red, blue, green and yellow are colours.', 'रंग'),
    w('festival', 'festival', 'A special day to celebrate together.', 'त्योहार'),
  ], [
    p('p-eid-mubarak', ['Eid', 'Mubarak'], ['Happy Holi'], 'Eid Mubarak! (Happy Eid)', 'ईद मुबारक!'),
    p('p-happy-holi', ['Happy', 'Holi'], ['Diwali'], 'Happy Holi!', 'होली की शुभकामनाएँ!'),
  ]),
];

/** lessonId -> English fill for units 6-10. */
export const EN_U06_10: Record<string, LessonFill> = Object.fromEntries(LESSONS.map((l) => [l.lessonId, l]));
