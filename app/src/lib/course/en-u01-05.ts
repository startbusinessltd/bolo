// FEAT-021 built-in English course, units 1-5 (lessons u01l1 .. u05l4).
// status 'reviewed' means the English text (words, tiles, distractors, meaning.en) was hand-built for this course.
// NOTE: the Hindi meanings (meaning.hi) are an AI draft and MUST be reviewed by a Hindi speaker before release.
// About me (unit 2) uses example values only ("ten", "Delhi"); "My name is" ends before the name, so nothing personal is needed or stored.
import type { LessonFill, Phrase, Word } from './types';

const w = (id: string, text: string, en: string, hi: string): Word => ({ id, text, meaning: { en, hi } });
const p = (id: string, tiles: string[], distractors: string[], en: string, hi: string): Phrase => ({ id, tiles, distractors, meaning: { en, hi } });
const lesson = (lessonId: string, words: Word[], phrases: Phrase[]): LessonFill => ({ lessonId, lang: 'en', status: 'reviewed', words, phrases });

const LESSONS: LessonFill[] = [
  // ---------- Unit 1: Hello! ----------
  lesson('u01l1', [
    w('hello', 'hello', 'What you say when you meet someone.', 'नमस्ते / हैलो'),
    w('good-morning', 'good morning', 'Hello in the morning.', 'सुप्रभात / गुड मॉर्निंग'),
    w('good-night', 'good night', 'What you say before you sleep.', 'शुभ रात्रि'),
  ], [
    p('p-hello-my-friend', ['Hello', 'my friend'], ['goodbye'], 'Hello, my friend!', 'नमस्ते, मेरे दोस्त!'),
  ]),
  lesson('u01l2', [
    w('thank-you', 'thank you', 'What you say when someone helps you.', 'धन्यवाद / शुक्रिया'),
    w('please', 'please', 'A polite word when you ask for something.', 'कृपया'),
    w('sorry', 'sorry', 'What you say when you make a mistake.', 'माफ़ कीजिए / सॉरी'),
  ], [
    p('p-thank-you-very-much', ['Thank you', 'very', 'much'], ['sorry'], 'Thank you very much.', 'बहुत-बहुत धन्यवाद।'),
  ]),
  lesson('u01l3', [
    w('goodbye', 'goodbye', 'What you say when you leave.', 'अलविदा / फिर मिलेंगे'),
    w('good-afternoon', 'good afternoon', 'Hello in the afternoon.', 'नमस्कार (दोपहर में)'),
    w('good-evening', 'good evening', 'Hello in the evening.', 'शुभ संध्या'),
  ], [
    p('p-see-you-tomorrow', ['See you', 'tomorrow'], ['today'], 'See you tomorrow.', 'कल मिलते हैं।'),
  ]),
  lesson('u01l4', [
    w('yes', 'yes', 'The word for agreeing.', 'हाँ'),
    w('no', 'no', 'The word for not agreeing.', 'नहीं'),
    w('okay', 'okay', 'It is fine. All right.', 'ठीक है'),
    w('friend', 'friend', 'A person you like and play with.', 'दोस्त'),
  ], [
    p('p-yes-please', ['Yes', 'please'], ['no'], 'Yes, please.', 'हाँ, ज़रूर।'),
    p('p-no-thank-you', ['No', 'thank you'], ['sorry'], 'No, thank you.', 'नहीं, धन्यवाद।'),
  ]),

  // ---------- Unit 2: About me ----------
  lesson('u02l1', [
    w('name', 'name', 'What people call you.', 'नाम'),
    w('me', 'me', 'The word for yourself.', 'मैं / मुझे'),
    w('you', 'you', 'The person you talk to.', 'तुम / आप'),
  ], [
    p('p-my-name-is', ['My name', 'is'], ['are'], 'My name is ... (then say your name).', 'मेरा नाम ... है (फिर अपना नाम बोलें)।'),
    p('p-what-is-your-name', ['What', 'is', 'your name?'], ['my name'], 'What is your name?', 'आपका नाम क्या है?'),
  ]),
  lesson('u02l2', [
    w('birthday', 'birthday', 'The day you were born, every year.', 'जन्मदिन'),
    w('child', 'child', 'A young boy or girl.', 'बच्चा'),
    w('grown-up', 'grown-up', 'A big person, not a child.', 'बड़ा (वयस्क)'),
  ], [
    p('p-how-old-are-you', ['How old', 'are', 'you?'], ['is'], 'How old are you?', 'आपकी उम्र क्या है?'),
    p('p-i-am-ten-years-old', ['I am', 'ten', 'years old'], ['you are'], 'I am ten years old. (an example)', 'मैं दस साल का/की हूँ। (एक उदाहरण)'),
  ]),
  lesson('u02l3', [
    w('city', 'city', 'A big town with many people.', 'शहर'),
    w('village', 'village', 'A small place with fields and farms.', 'गाँव'),
    w('country', 'country', 'A land like India.', 'देश'),
  ], [
    p('p-i-live-in-delhi', ['I live', 'in', 'Delhi'], ['on'], 'I live in Delhi. (an example city)', 'मैं दिल्ली में रहता/रहती हूँ। (एक उदाहरण)'),
    p('p-i-am-from-india', ['I am', 'from', 'India'], ['to'], 'I am from India.', 'मैं भारत से हूँ।'),
  ]),
  lesson('u02l4', [
    w('language', 'language', 'Words people speak, like Hindi or English.', 'भाषा'),
    w('speak', 'speak', 'To say words out loud.', 'बोलना'),
    w('english', 'English', 'The language you are learning now.', 'अंग्रेज़ी'),
    w('school', 'school', 'The place where children learn.', 'स्कूल / विद्यालय'),
  ], [
    p('p-i-speak-hindi', ['I speak', 'Hindi'], ['school'], 'I speak Hindi.', 'मैं हिंदी बोलता/बोलती हूँ।'),
    p('p-i-am-learning-english', ['I am', 'learning', 'English'], ['speak'], 'I am learning English.', 'मैं अंग्रेज़ी सीख रहा/रही हूँ।'),
  ]),

  // ---------- Unit 3: Numbers 1-20 ----------
  lesson('u03l1', [
    w('one', 'one', 'The number 1.', 'एक (1)'),
    w('two', 'two', 'The number 2.', 'दो (2)'),
    w('three', 'three', 'The number 3.', 'तीन (3)'),
    w('four', 'four', 'The number 4.', 'चार (4)'),
    w('five', 'five', 'The number 5.', 'पाँच (5)'),
  ], [
    p('p-one-two-three', ['One', 'two', 'three'], ['five'], 'One, two, three!', 'एक, दो, तीन!'),
    p('p-five-rupees', ['Five', 'rupees'], ['four'], 'Five rupees.', 'पाँच रुपये।'),
  ]),
  lesson('u03l2', [
    w('six', 'six', 'The number 6.', 'छह (6)'),
    w('seven', 'seven', 'The number 7.', 'सात (7)'),
    w('eight', 'eight', 'The number 8.', 'आठ (8)'),
    w('nine', 'nine', 'The number 9.', 'नौ (9)'),
    w('ten', 'ten', 'The number 10.', 'दस (10)'),
  ], [
    p('p-ten-rupees', ['Ten', 'rupees'], ['nine'], 'Ten rupees.', 'दस रुपये।'),
  ]),
  lesson('u03l3', [
    w('eleven', 'eleven', 'The number 11.', 'ग्यारह (11)'),
    w('twelve', 'twelve', 'The number 12.', 'बारह (12)'),
    w('thirteen', 'thirteen', 'The number 13.', 'तेरह (13)'),
    w('fourteen', 'fourteen', 'The number 14.', 'चौदह (14)'),
    w('fifteen', 'fifteen', 'The number 15.', 'पंद्रह (15)'),
  ], [
    p('p-fifteen-rupees', ['Fifteen', 'rupees'], ['fifty'], 'Fifteen rupees.', 'पंद्रह रुपये।'),
  ]),
  lesson('u03l4', [
    w('sixteen', 'sixteen', 'The number 16.', 'सोलह (16)'),
    w('seventeen', 'seventeen', 'The number 17.', 'सत्रह (17)'),
    w('eighteen', 'eighteen', 'The number 18.', 'अठारह (18)'),
    w('nineteen', 'nineteen', 'The number 19.', 'उन्नीस (19)'),
    w('twenty', 'twenty', 'The number 20.', 'बीस (20)'),
  ], [
    p('p-twenty-rupees', ['Twenty', 'rupees'], ['twelve'], 'Twenty rupees.', 'बीस रुपये।'),
    p('p-how-many-rupees', ['How many', 'rupees?'], ['What'], 'How many rupees?', 'कितने रुपये?'),
  ]),

  // ---------- Unit 4: My family ----------
  lesson('u04l1', [
    w('mother', 'mother', 'Your mum. Your mummy.', 'माँ / मम्मी'),
    w('father', 'father', 'Your dad. Your papa.', 'पिता / पापा'),
    w('family', 'family', 'The people you live with and love.', 'परिवार'),
  ], [
    p('p-this-is-my-mother', ['This is', 'my', 'mother'], ['your'], 'This is my mother.', 'ये मेरी माँ हैं।'),
  ]),
  lesson('u04l2', [
    w('brother', 'brother', 'A boy with the same mother and father as you.', 'भाई'),
    w('sister', 'sister', 'A girl with the same mother and father as you.', 'बहन'),
    w('baby', 'baby', 'A very small child.', 'छोटा बच्चा / बेबी'),
  ], [
    p('p-i-have-a-sister', ['I have', 'a', 'sister'], ['brothers'], 'I have a sister.', 'मेरी एक बहन है।'),
  ]),
  lesson('u04l3', [
    w('grandmother', 'grandmother', 'The mother of your mother or father.', 'दादी / नानी'),
    w('grandfather', 'grandfather', 'The father of your mother or father.', 'दादा / नाना'),
    w('uncle', 'uncle', 'The brother of your mother or father.', 'चाचा / मामा'),
  ], [
    p('p-i-have-one-uncle', ['I have', 'one', 'uncle'], ['two'], 'I have one uncle.', 'मेरे एक चाचा/मामा हैं।'),
  ]),
  lesson('u04l4', [
    w('love', 'love', 'A big happy feeling for someone.', 'प्यार'),
    w('dog', 'dog', 'An animal that barks.', 'कुत्ता'),
    w('cat', 'cat', 'An animal that says meow.', 'बिल्ली'),
  ], [
    p('p-i-love-my-family', ['I love', 'my', 'family'], ['your'], 'I love my family.', 'मैं अपने परिवार से प्यार करता/करती हूँ।'),
  ]),

  // ---------- Unit 5: Chai and food ----------
  lesson('u05l1', [
    w('chai', 'chai', 'Hot tea with milk.', 'चाय'),
    w('milk', 'milk', 'A white drink from cows.', 'दूध'),
    w('biscuit', 'biscuit', 'A small dry sweet snack.', 'बिस्किट'),
    w('water', 'water', 'What you drink when you are thirsty.', 'पानी'),
  ], [
    p('p-one-chai-please', ['One', 'chai', 'please'], ['two'], 'One chai, please.', 'एक चाय, प्लीज़।'),
  ]),
  lesson('u05l2', [
    w('roti', 'roti', 'Round flat Indian bread.', 'रोटी'),
    w('rice', 'rice', 'Small white grains we cook and eat.', 'चावल'),
    w('dal', 'dal', 'Lentil curry.', 'दाल'),
    w('vegetables', 'vegetables', 'Plants we cook, like potato and peas.', 'सब्ज़ियाँ'),
  ], [
    p('p-roti-and-dal', ['Roti', 'and', 'dal'], ['or'], 'Roti and dal.', 'रोटी और दाल।'),
    p('p-i-want-rice', ['I want', 'rice'], ['water'], 'I want rice.', 'मुझे चावल चाहिए।'),
  ]),
  lesson('u05l3', [
    w('banana', 'banana', 'A long yellow fruit.', 'केला'),
    w('mango', 'mango', 'A sweet yellow summer fruit.', 'आम'),
    w('apple', 'apple', 'A round red fruit.', 'सेब'),
    w('orange', 'orange', 'A round orange fruit with juice.', 'संतरा'),
  ], [
    p('p-i-like-mangoes', ['I like', 'mangoes'], ['apple'], 'I like mangoes.', 'मुझे आम पसंद हैं।'),
  ]),
  lesson('u05l4', [
    w('food', 'food', 'What we eat.', 'खाना'),
    w('eat', 'eat', 'To put food in your mouth.', 'खाना (जैसे: रोटी खाना)'),
    w('drink', 'drink', 'To have water, milk or juice.', 'पीना'),
    w('hot', 'hot', 'Very warm, like fire.', 'गरम'),
    w('cold', 'cold', 'Not warm, like ice.', 'ठंडा'),
  ], [
    p('p-can-i-have-water', ['Can I', 'have', 'water', 'please?'], ['eat'], 'Can I have water, please?', 'क्या मुझे पानी मिलेगा, प्लीज़?'),
    p('p-the-chai-is-hot', ['The chai', 'is', 'hot'], ['cold'], 'The chai is hot.', 'चाय गरम है।'),
  ]),
];

/** lessonId -> English fill for units 1-5. */
export const EN_U01_05: Record<string, LessonFill> = Object.fromEntries(LESSONS.map((l) => [l.lessonId, l]));
