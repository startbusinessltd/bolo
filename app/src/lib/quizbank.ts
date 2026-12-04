// Built-in English question bank for the /quiz/:id games, plus a loader that asks the tutor model for fresh
// items (target language or extra variety). Only English learners fall back to this bank; other languages
// get an honest "could not load" result instead of English rounds. Everything here is pure
// except `loadItems`, which calls `api.generate`.
import { api, type Difficulty } from './api';
import { SCENARIOS } from './data';

export interface McqItem { q: string; options: string[]; answer: number; why: string; }
export interface ListenItem extends McqItem { say: string; }
export interface OrderItem { words: string[]; why: string; /** other word orders that are correct sentences too (most items have none) */ alts?: string[]; }
export interface SpellItem { word: string; hint: string; }
export interface SayItem { text: string; tip: string; }
export interface SpeakItem { prompt: string; image?: string; caption?: string; }

/** One round as the quiz screen plays it (order / spell arrive already shuffled). */
export type QuizItem =
  | ({ kind: 'mcq' } & McqItem)
  | ({ kind: 'listen' } & ListenItem)
  | ({ kind: 'order'; tiles: string[]; target: string[]; sentence: string; why: string; alts?: string[] })
  | ({ kind: 'spell'; tiles: string[]; letters: string[] } & SpellItem)
  | ({ kind: 'say' } & SayItem)
  | ({ kind: 'speak' } & SpeakItem);

export type McqGame = 'vocab' | 'meaning' | 'grammar' | 'complete' | 'guess' | 'rapid';
export type SpeakGame = 'daily' | 'picture' | 'storytelling';
type Levels<T> = Record<Difficulty, T[]>;

// ------------------------------------------------------------------ authoring helpers
/** The right answer is written first; its stored position varies so the raw bank is not "always A". */
const m = (q: string, right: string, w1: string, w2: string, w3: string, why: string): McqItem => {
  const pos = (q.length + right.length * 7 + w1.length) % 4;
  const options = [w1, w2, w3]; options.splice(pos, 0, right);
  return { q, options, answer: pos, why };
};
type Row6 = [string, string, string, string, string, string];
type Row5 = [string, string, string, string, string];
const M = (rows: Row6[]) => rows.map((r) => m(...r));
/** "What does X mean?" rows: [word, meaning, wrong, wrong, wrong]. */
const MEAN = (rows: Row5[]) => rows.map(([w, right, a, b, c]) => m(`What does "${w}" mean?`, right, a, b, c, `"${w}" means ${right}.`));
/** "Which sentence is correct?" rows: [right, wrong, wrong, wrong, why]. */
const GRAM = (rows: Row5[]) => rows.map(([right, a, b, c, why]) => m('Which sentence is correct?', right, a, b, c, why));
const L = (rows: [string, string, string, string, string, string, string][]) => rows.map(([say, q, right, a, b, c, why]): ListenItem => ({ say, ...m(q, right, a, b, c, why) }));
/** Word-order rows: [sentence, why, ...other correct orders of the same words]. */
const O = (rows: [string, string, ...string[]][]) => rows.map(([s, why, ...alts]): OrderItem => ({ words: s.split(' '), why, ...(alts.length ? { alts } : {}) }));
const S = (rows: [string, string][]) => rows.map(([word, hint]): SpellItem => ({ word, hint }));
const P = (rows: [string, string][]) => rows.map(([text, tip]): SayItem => ({ text, tip }));
const T = (rows: string[]) => rows.map((prompt): SpeakItem => ({ prompt }));
const STORY = (rows: string[]) => rows.map((s): SpeakItem => ({ prompt: `Continue the story: "${s}"` }));

// ------------------------------------------------------------------ MCQ: vocabulary (pick the right word)
const VOCAB: Levels<McqItem> = {
  easy: M([
    ['I drink ___ every morning.', 'tea', 'chair', 'shoe', 'window', 'Tea is something you drink.'],
    ['The sun is very ___ today.', 'hot', 'tall', 'fast', 'angry', 'The sun gives heat, so we say it is hot.'],
    ['She ___ a book before bed.', 'reads', 'eats', 'drives', 'wears', 'We read books.'],
    ['We sleep in a ___.', 'bed', 'sink', 'cup', 'oven', 'A bed is made for sleeping.'],
    ['Please ___ the door, it is cold.', 'close', 'cook', 'drink', 'read', 'You close a door to keep the cold out.'],
    ['My mother ___ dinner for us.', 'cooks', 'sings', 'swims', 'climbs', 'We cook food such as dinner.'],
    ['I wash my hands with soap and ___.', 'water', 'paper', 'sand', 'bread', 'We wash with soap and water.'],
    ['A week has seven ___.', 'days', 'months', 'hours', 'years', 'Monday to Sunday makes seven days.'],
    ['He wears a ___ on his head.', 'cap', 'sock', 'belt', 'glove', 'A cap goes on the head.'],
    ['Birds can ___ in the sky.', 'fly', 'swim', 'dig', 'cook', 'Birds use their wings to fly.'],
    ['I am ___, so I want some food.', 'hungry', 'sleepy', 'tall', 'late', 'When you need food, you are hungry.'],
    ['We wear a raincoat when it ___.', 'rains', 'sleeps', 'sings', 'reads', 'A raincoat keeps you dry in the rain.'],
  ]),
  medium: M([
    ['The meeting was ___ to next Monday because the manager was ill.', 'postponed', 'promoted', 'produced', 'pretended', 'To postpone is to move something to a later time.'],
    ['Could you ___ me your pen for a minute?', 'lend', 'borrow', 'owe', 'spend', 'You lend something to a person; you borrow it from them.'],
    ['She was ___ when she heard the good news.', 'delighted', 'exhausted', 'annoyed', 'confused', 'Good news makes people delighted, which means very happy.'],
    ['Please ___ the form and sign at the bottom.', 'fill in', 'look after', 'give up', 'turn off', 'To fill in a form is to write your details on it.'],
    ['The train was ___, so we reached late.', 'delayed', 'decorated', 'delivered', 'deleted', 'A delayed train runs later than planned.'],
    ['He ___ for the job last week and got an interview.', 'applied', 'replied', 'supplied', 'implied', 'You apply for a job.'],
    ['I need to ___ money for my trip.', 'save', 'spill', 'waste', 'lose', 'To save money is to keep it for later.'],
    ['This shirt does not ___ me; it is too small.', 'fit', 'match', 'agree', 'meet', 'Clothes fit you when they are the right size.'],
    ['Can you ___ the volume? I cannot hear the song.', 'turn up', 'turn down', 'turn off', 'turn over', 'To turn up the volume is to make it louder.'],
    ['The doctor gave me a ___ for the medicine.', 'prescription', 'description', 'subscription', 'inscription', 'A prescription is a doctor\'s note for medicine.'],
    ['We had to ___ the picnic because of the storm.', 'cancel', 'celebrate', 'collect', 'continue', 'A storm stops a picnic, so it was cancelled.'],
    ['She speaks so ___ that everyone can understand her.', 'clearly', 'hardly', 'nearly', 'rarely', 'Clear speech is easy to understand.'],
  ]),
  hard: M([
    ['The company had to ___ 200 workers after sales fell.', 'lay off', 'lay out', 'put off', 'set off', 'To lay off workers is to end their jobs.'],
    ['His explanation was so ___ that nobody had any questions.', 'lucid', 'vague', 'tedious', 'hostile', 'Lucid means clear and easy to follow.'],
    ['The new rule will come into ___ next month.', 'effect', 'affect', 'impact', 'result', 'The fixed phrase is "come into effect".'],
    ['She gave a ___ account of the accident, with every small detail.', 'vivid', 'brief', 'faint', 'hollow', 'A vivid account is full of clear detail.'],
    ['We need to ___ the root cause before we fix anything.', 'identify', 'imitate', 'irritate', 'inherit', 'To identify a cause is to find out what it is.'],
    ['The manager ___ the team for finishing ahead of schedule.', 'commended', 'condemned', 'commanded', 'compared', 'To commend is to praise.'],
    ['Prices have risen ___ over the last year, almost doubling.', 'sharply', 'slightly', 'barely', 'gently', 'Almost doubling is a big, fast rise: a sharp one.'],
    ['He is ___ to change; he does the same things the same way.', 'reluctant', 'eager', 'keen', 'quick', 'Reluctant means unwilling.'],
    ['The two reports ___ each other, so one of them must be wrong.', 'contradict', 'complement', 'confirm', 'copy', 'Things that contradict each other cannot both be true.'],
    ['Please ___ from using your phone during the exam.', 'refrain', 'restrain', 'retain', 'remain', 'The phrase is "refrain from doing something".'],
    ['The evidence was ___, so the judge dismissed the case.', 'insufficient', 'abundant', 'convincing', 'overwhelming', 'Insufficient means not enough.'],
    ['After years of hard work, her efforts finally ___.', 'paid off', 'paid up', 'wore off', 'broke off', 'When effort pays off, it brings a good result.'],
  ]),
};

// ------------------------------------------------------------------ MCQ: word meaning
const MEANING: Levels<McqItem> = {
  easy: MEAN([
    ['big', 'large', 'small', 'cold', 'fast'], ['happy', 'glad', 'sad', 'tired', 'hungry'], ['begin', 'start', 'stop', 'wait', 'close'],
    ['quick', 'fast', 'slow', 'heavy', 'quiet'], ['ill', 'sick', 'strong', 'rich', 'late'], ['gift', 'present', 'price', 'letter', 'game'],
    ['shut', 'close', 'open', 'break', 'push'], ['tiny', 'very small', 'very tall', 'very old', 'very loud'],
    ['angry', 'very annoyed', 'very sleepy', 'very hungry', 'very happy'], ['cheap', 'low in price', 'high in price', 'very new', 'very heavy'],
    ['reply', 'answer', 'ask', 'forget', 'repeat'], ['journey', 'trip', 'shop', 'meal', 'song'],
  ]),
  medium: MEAN([
    ['reliable', 'able to be trusted', 'easy to break', 'hard to find', 'quick to anger'], ['purchase', 'buy', 'sell', 'borrow', 'return'],
    ['ancient', 'very old', 'very modern', 'very large', 'very rare'], ['assist', 'help', 'refuse', 'watch', 'follow'],
    ['curious', 'eager to know', 'afraid to try', 'slow to learn', 'happy to leave'], ['exhausted', 'very tired', 'very excited', 'very hungry', 'very bored'],
    ['generous', 'happy to give', 'quick to judge', 'careful with money', 'hard to please'], ['improve', 'get better', 'get older', 'get lost', 'get ready'],
    ['frequently', 'often', 'rarely', 'recently', 'finally'], ['essential', 'absolutely necessary', 'slightly useful', 'easily replaced', 'rarely used'],
    ['postpone', 'move to a later time', 'finish early', 'cancel forever', 'start again'], ['opinion', 'what someone thinks', 'what someone owns', 'a proven fact', 'a written rule'],
  ]),
  hard: MEAN([
    ['meticulous', 'very careful about details', 'easily distracted', 'quick and careless', 'proud of oneself'],
    ['ambiguous', 'having more than one possible meaning', 'completely clear', 'extremely large', 'very old-fashioned'],
    ['reluctant', 'unwilling', 'excited', 'prepared', 'grateful'], ['inevitable', 'certain to happen', 'unlikely to happen', 'easy to avoid', 'hard to notice'],
    ['candid', 'honest and direct', 'shy and quiet', 'sweet and polite', 'clever and funny'], ['diligent', 'hard-working and careful', 'relaxed and slow', 'loud and confident', 'rich and famous'],
    ['obsolete', 'no longer in use', 'newly invented', 'widely popular', 'very expensive'], ['resilient', 'able to recover quickly', 'easy to break', 'slow to react', 'unwilling to change'],
    ['scrutinise', 'examine very closely', 'ignore completely', 'praise loudly', 'copy exactly'], ['tentative', 'not yet certain', 'fully decided', 'badly planned', 'long delayed'],
    ['mitigate', 'make less severe', 'make more complex', 'make public', 'make permanent'], ['pragmatic', 'practical and realistic', 'dreamy and idealistic', 'strict and formal', 'nervous and unsure'],
  ]),
};

// ------------------------------------------------------------------ MCQ: grammar (choose the correct sentence)
const GRAMMAR: Levels<McqItem> = {
  easy: GRAM([
    ['She goes to school every day.', 'She go to school every day.', 'She going to school every day.', 'She gone to school every day.', 'With he, she and it, the verb takes -s or -es: she goes.'],
    ['I am a student.', 'I is a student.', 'I are a student.', 'I be a student.', 'With "I" we use "am".'],
    ['They are playing now.', 'They is playing now.', 'They playing now.', 'They plays now.', 'For something happening now: are + verb-ing.'],
    ['He doesn\'t like milk.', 'He don\'t like milk.', 'He not like milk.', 'He doesn\'t likes milk.', 'With he: doesn\'t + the base verb.'],
    ['I have two brothers.', 'I has two brothers.', 'I having two brothers.', 'I am have two brothers.', 'With "I" we say "have".'],
    ['Where do you live?', 'Where you live?', 'Where does you live?', 'Where you do live?', 'Questions need do: Where do you live?'],
    ['There are three books on the table.', 'There is three books on the table.', 'There be three books on the table.', 'There has three books on the table.', 'More than one thing: there are.'],
    ['We went to the park yesterday.', 'We go to the park yesterday.', 'We goed to the park yesterday.', 'We gone to the park yesterday.', 'Yesterday is past, and the past of go is went.'],
    ['This is my sister\'s bag.', 'This is my sister bag.', 'This is bag my sister.', 'This is my sisters\'s bag.', 'Add \'s to show who owns something.'],
    ['Can you help me?', 'Can you helping me?', 'Can you to help me?', 'Do you can help me?', 'After can, use the base verb: can help.'],
    ['I don\'t have a pen.', 'I no have a pen.', 'I haven\'t a pens.', 'I doesn\'t have a pen.', 'With "I", the negative is don\'t + verb.'],
    ['She is taller than me.', 'She is more tall than me.', 'She is tallest than me.', 'She is tall than me.', 'Short adjectives add -er to compare: taller than.'],
  ]),
  medium: GRAM([
    ['I have lived here since 2019.', 'I am living here since 2019.', 'I live here since 2019.', 'I have lived here from 2019.', 'From a past point until now: have lived + since.'],
    ['If it rains, we will stay home.', 'If it will rain, we stay home.', 'If it rains, we would stay home.', 'If it rained, we will stay home.', 'Real future condition: if + present, will + verb.'],
    ['She told me that she was tired.', 'She said me that she was tired.', 'She told that she was tired.', 'She told to me that she was tired.', 'Tell needs a person: told me. Say does not: said that.'],
    ['I didn\'t see anyone at the door.', 'I didn\'t saw anyone at the door.', 'I didn\'t see no one at the door.', 'I not saw anyone at the door.', 'After didn\'t use the base verb, and only one negative.'],
    ['He has been working here for five years.', 'He is working here for five years.', 'He has been working here since five years.', 'He works here since five years.', 'For a length of time up to now: has been working + for.'],
    ['I\'m looking forward to meeting you.', 'I\'m looking forward to meet you.', 'I\'m looking forward for meeting you.', 'I look forward meet you.', 'After "look forward to" use verb-ing.'],
    ['The film was more interesting than the book.', 'The film was more interesting that the book.', 'The film was interestinger than the book.', 'The film was most interesting than the book.', 'Long adjectives compare with more ... than.'],
    ['How much does this cost?', 'How much this costs?', 'How much is this cost?', 'How much does this costs?', 'Question: does + base verb, so "does this cost".'],
    ['I enjoy cooking at the weekend.', 'I enjoy to cook at the weekend.', 'I enjoy cook at the weekend.', 'I am enjoy cooking at the weekend.', 'Enjoy is followed by verb-ing.'],
    ['Neither of my parents drives.', 'Neither of my parents don\'t drive.', 'Neither my parents drives.', 'Neither of my parent drive.', 'Neither is already negative and takes "of" + a plural noun.'],
    ['She asked me where I lived.', 'She asked me where did I live.', 'She asked me where I did lived.', 'She asked to me where I lived.', 'In a reported question the word order is like a statement.'],
    ['You should have called me earlier.', 'You should had called me earlier.', 'You should have call me earlier.', 'You should called have me earlier.', 'Should have + past participle talks about a past mistake.'],
  ]),
  hard: GRAM([
    ['Had I known, I would have come earlier.', 'Had I knew, I would have come earlier.', 'If I would have known, I would come earlier.', 'Had I known, I will have come earlier.', '"Had I known" is a formal way to say "If I had known"; it pairs with would have.'],
    ['Not only did she win, but she also broke the record.', 'Not only she won, but she also broke the record.', 'Not only did she won, but she also broke the record.', 'Not only she did win, but she also broke the record.', 'After "Not only" at the start, the helper verb comes before the subject.'],
    ['I wish I had studied harder at school.', 'I wish I have studied harder at school.', 'I wish I had study harder at school.', 'I wish I would study harder at school when I was young.', 'A wish about the past uses had + past participle.'],
    ['The report must be submitted by Friday.', 'The report must submitted by Friday.', 'The report must be submit by Friday.', 'The report must been submitted by Friday.', 'Passive after a modal: must be + past participle.'],
    ['Hardly had we sat down when the phone rang.', 'Hardly we had sat down when the phone rang.', 'Hardly had we sit down when the phone rang.', 'Hardly did we sat down when the phone rang.', 'After "Hardly", use had + subject + past participle.'],
    ['She suggested that he see a doctor.', 'She suggested him to see a doctor.', 'She suggested that he to see a doctor.', 'She suggested he seeing a doctor.', 'Suggest is followed by "that + person + base verb", not by "him to".'],
    ['The more you practise, the better you get.', 'The more you practise, the best you get.', 'More you practise, better you get.', 'The more you practise, the more better you get.', 'The pattern is "the + comparative, the + comparative".'],
    ['He denied taking the money.', 'He denied to take the money.', 'He denied that he take the money.', 'He denied to have took the money.', 'Deny is followed by verb-ing.'],
    ['By next June, I will have finished my course.', 'By next June, I will have finish my course.', 'By next June, I have finished my course.', 'By next June, I will had finished my course.', 'Done before a future time: will have + past participle.'],
    ['Each of the students has a laptop.', 'Each of the students have a laptop.', 'Each of the student has a laptop.', 'Each students has a laptop.', 'Each takes a singular verb, and "each of" needs a plural noun.'],
    ['She is used to getting up early.', 'She is used to get up early.', 'She used to getting up early.', 'She is use to getting up early.', '"Be used to" means be comfortable with, and takes verb-ing.'],
    ['The man whose car was stolen called the police.', 'The man who\'s car was stolen called the police.', 'The man which car was stolen called the police.', 'The man whom car was stolen called the police.', 'Whose shows that something belongs to the person.'],
  ]),
};

// ------------------------------------------------------------------ MCQ: complete the sentence
const COMPLETE: Levels<McqItem> = {
  easy: M([
    ['She ___ from India.', 'is', 'are', 'am', 'be', 'With she we use "is".'],
    ['I ___ football every Sunday.', 'play', 'plays', 'playing', 'to play', 'With "I", the verb has no -s.'],
    ['There ___ a cat under the table.', 'is', 'are', 'am', 'be', 'One cat, so: there is.'],
    ['He ___ TV right now.', 'is watching', 'watches', 'watch', 'watched', '"Right now" needs is + verb-ing.'],
    ['I get up ___ six o\'clock.', 'at', 'on', 'in', 'to', 'We use "at" with clock times.'],
    ['My birthday is ___ May.', 'in', 'on', 'at', 'by', 'We use "in" with months.'],
    ['We ___ to the market yesterday.', 'went', 'go', 'going', 'gone', 'Yesterday is past, so we say went.'],
    ['___ you like tea?', 'Do', 'Does', 'Are', 'Is', 'With "you", questions start with Do.'],
    ['This is ___ apple.', 'an', 'a', 'two', 'many', 'Before a vowel sound we say "an".'],
    ['She has two ___.', 'children', 'child', 'childs', 'childrens', 'The plural of child is children.'],
    ['I ___ swim very well.', 'can', 'am', 'has', 'cans', 'Can + base verb shows ability.'],
    ['The book is ___ the table.', 'on', 'between', 'among', 'during', 'Something resting on top of a surface is "on" it.'],
  ]),
  medium: M([
    ['I have ___ finished my homework.', 'already', 'yet', 'still', 'ever', 'Already shows something happened sooner than expected.'],
    ['She has lived here ___ ten years.', 'for', 'since', 'during', 'from', 'Use "for" with a length of time.'],
    ['If I ___ you, I would apologise.', 'were', 'am', 'will be', 'would be', 'For imagined situations we say "If I were you".'],
    ['He is good ___ maths.', 'at', 'in', 'on', 'for', 'The phrase is "good at" something.'],
    ['We arrived ___ the airport two hours early.', 'at', 'to', 'in', 'on', 'Arrive at a building or place; never "arrive to".'],
    ['I ___ dinner when the phone rang.', 'was cooking', 'am cooking', 'cook', 'have cooked', 'An action in progress in the past: was + verb-ing.'],
    ['This is the ___ film I have ever seen.', 'best', 'better', 'good', 'most good', 'The + superlative: the best.'],
    ['You ___ wear a seat belt; it is the law.', 'must', 'might', 'could', 'would', 'Must shows a rule or strong need.'],
    ['She ___ to the gym twice a week.', 'goes', 'go', 'is go', 'going', 'A habit with she: goes.'],
    ['There isn\'t ___ milk left in the fridge.', 'any', 'some', 'many', 'a', 'Use "any" in negative sentences.'],
    ['He asked me ___ I was from.', 'where', 'what', 'who', 'which', 'Where asks about a place.'],
    ['I am interested ___ learning Spanish.', 'in', 'on', 'at', 'for', 'The phrase is "interested in".'],
  ]),
  hard: M([
    ['If she had left earlier, she ___ the train.', 'would have caught', 'would catch', 'had caught', 'will have caught', 'Unreal past: if + had done, would have done.'],
    ['The bridge ___ in 1890.', 'was built', 'built', 'has built', 'was building', 'The bridge did not build itself, so we use the passive: was built.'],
    ['She made me ___ the whole report again.', 'write', 'to write', 'writing', 'wrote', 'Make + person + base verb, without "to".'],
    ['Despite ___ tired, he finished the race.', 'being', 'be', 'to be', 'he was', 'Despite is followed by a noun or verb-ing.'],
    ['No sooner had I arrived ___ it started to rain.', 'than', 'when', 'then', 'that', '"No sooner" always pairs with "than".'],
    ['He is accused ___ stealing company data.', 'of', 'for', 'with', 'about', 'The phrase is "accused of".'],
    ['By the time we arrived, the film ___.', 'had started', 'has started', 'starts', 'would start', 'The earlier of two past actions takes had + past participle.'],
    ['I\'m not used to ___ so early.', 'waking up', 'wake up', 'woke up', 'be waking up', '"Be used to" takes verb-ing.'],
    ['She speaks English as ___ as a native speaker.', 'fluently', 'fluent', 'more fluently', 'most fluent', 'As + adverb + as; the adverb describes how she speaks.'],
    ['Scarcely ___ the door when the alarm went off.', 'had he opened', 'he had opened', 'he opened', 'did he opened', 'After "Scarcely" at the start: had + subject + past participle.'],
    ['The project, ___ took two years, finally ended.', 'which', 'that', 'what', 'who', 'Extra information between commas about a thing uses "which".'],
    ['He apologised ___ being late.', 'for', 'of', 'about', 'to', 'You apologise for something you did.'],
  ]),
};

// ------------------------------------------------------------------ MCQ: guess the meaning from the sentence
const g = (sentence: string, word: string, right: string, a: string, b: string, c: string, clue: string) => m(`${sentence} What does "${word}" mean here?`, right, a, b, c, clue);
type Row7 = [string, string, string, string, string, string, string];
const G = (rows: Row7[]) => rows.map((r) => g(...r));
const GUESS: Levels<McqItem> = {
  easy: G([
    ['The soup is scalding, so wait before you eat it.', 'scalding', 'very hot', 'very cold', 'very sweet', 'very old', 'You wait because it would burn you: it is very hot.'],
    ['After running five kilometres, I was thirsty and drank two glasses of water.', 'thirsty', 'needing a drink', 'needing sleep', 'needing a friend', 'needing money', 'Drinking water is the clue: thirsty means needing a drink.'],
    ['The baby is asleep, so please be quiet.', 'asleep', 'sleeping', 'crying', 'eating', 'playing', 'We stay quiet so we do not wake someone who is sleeping.'],
    ['The hotel room is vacant. Nobody is staying in it.', 'vacant', 'empty', 'very small', 'very new', 'full of people', 'Nobody is staying there, so the room is empty.'],
    ['He is wealthy. He owns three houses and five cars.', 'wealthy', 'rich', 'poor', 'tired', 'young', 'Owning so much means he is rich.'],
    ['The road is narrow. Only one car can pass.', 'narrow', 'not wide', 'not long', 'not clean', 'not safe', 'Only one car fits, so the road is not wide.'],
    ['She whispered so that nobody else could hear.', 'whispered', 'spoke very softly', 'shouted loudly', 'sang happily', 'laughed a lot', 'Nobody else could hear, so she spoke very softly.'],
    ['The test was simple. Everyone finished in ten minutes.', 'simple', 'easy', 'long', 'boring', 'unfair', 'Everyone finished fast, so it was easy.'],
    ['It is freezing outside. Wear a jacket and gloves.', 'freezing', 'very cold', 'very hot', 'very dark', 'very noisy', 'A jacket and gloves are for very cold weather.'],
    ['The shop is nearby. We can walk there in two minutes.', 'nearby', 'close', 'closed', 'expensive', 'crowded', 'A two-minute walk means it is close.'],
    ['The puppy was filthy after playing in the mud.', 'filthy', 'very dirty', 'very tired', 'very clever', 'very hungry', 'Mud makes you very dirty.'],
    ['I adore mangoes. I eat them every single day.', 'adore', 'love', 'hate', 'sell', 'grow', 'Eating them every day shows love.'],
  ]),
  medium: G([
    ['The instructions were baffling; nobody could work out what to do.', 'baffling', 'very confusing', 'very short', 'very helpful', 'very strict', 'Nobody understood them, so they were confusing.'],
    ['She was famished after skipping breakfast and lunch.', 'famished', 'extremely hungry', 'extremely tired', 'extremely busy', 'extremely angry', 'Missing two meals makes you extremely hungry.'],
    ['The hotel room was spacious, with room for two beds and a sofa.', 'spacious', 'large', 'dirty', 'costly', 'noisy', 'So much furniture fits because the room is large.'],
    ['He postponed the trip until the weather improved.', 'postponed', 'delayed', 'cancelled', 'enjoyed', 'booked', '"Until" shows the trip will still happen, only later.'],
    ['The streets were deserted at 3 a.m.; not a single person was out.', 'deserted', 'empty', 'dangerous', 'wet', 'narrow', 'No people at all means empty.'],
    ['My grandfather is frugal. He never spends a rupee he does not need to.', 'frugal', 'careful with money', 'generous', 'very rich', 'forgetful', 'Spending only when needed is being careful with money.'],
    ['The children were thrilled when they saw the birthday cake.', 'thrilled', 'very excited', 'very scared', 'very sleepy', 'very confused', 'A birthday cake makes children very excited.'],
    ['The speaker was so dull that half the audience fell asleep.', 'dull', 'boring', 'loud', 'funny', 'nervous', 'People fall asleep when something is boring.'],
    ['She glanced at her watch and kept walking.', 'glanced', 'took a quick look', 'took a long look', 'took a photo', 'took a break', 'She did not stop, so the look was quick.'],
    ['The medicine gave him relief; the pain stopped within minutes.', 'relief', 'comfort after pain', 'a bad taste', 'a high fever', 'a long sleep', 'The pain stopped, and that comfort is relief.'],
    ['The two brothers resemble each other; people often mix them up.', 'resemble', 'look alike', 'dislike', 'help', 'visit', 'People mix them up because they look alike.'],
    ['The teacher was lenient and let the late students in without punishment.', 'lenient', 'not strict', 'not fair', 'not friendly', 'not patient', 'No punishment shows the teacher was not strict.'],
  ]),
  hard: G([
    ['His candour surprised us; he admitted every mistake openly.', 'candour', 'honesty', 'anger', 'shyness', 'laziness', 'Admitting mistakes openly is honesty.'],
    ['The plan is feasible: we have the money, the people and the time.', 'feasible', 'possible to do', 'too risky', 'very popular', 'badly written', 'With everything needed, the plan can be done.'],
    ['She gave a terse reply: just "No."', 'terse', 'very short', 'very polite', 'very long', 'very funny', 'A one-word answer is very short.'],
    ['The evidence was compelling; even the doubters changed their minds.', 'compelling', 'very convincing', 'very confusing', 'very weak', 'very old', 'It changed minds, so it was convincing.'],
    ['He was oblivious to the noise and kept reading.', 'oblivious to', 'not aware of', 'annoyed by', 'afraid of', 'curious about', 'He kept reading because he did not notice it.'],
    ['Rain is scarce here; some years it falls only twice.', 'scarce', 'rare', 'heavy', 'welcome', 'dangerous', 'Only twice a year is rare.'],
    ['The manager reprimanded him for arriving late three times.', 'reprimanded', 'scolded', 'rewarded', 'thanked', 'invited', 'Being late again and again earns a scolding.'],
    ['Her meagre salary barely covered the rent.', 'meagre', 'very small', 'very steady', 'very late', 'very generous', '"Barely covered" shows the amount was very small.'],
    ['The crowd dispersed once the rain started; soon the square was empty.', 'dispersed', 'went away in different directions', 'grew bigger', 'started to sing', 'stood still', 'The square became empty because people left.'],
    ['He is a novice at chess; he learned the rules only last week.', 'novice', 'beginner', 'champion', 'teacher', 'cheat', 'Someone who has just learned the rules is a beginner.'],
    ['The old bridge is precarious; it shakes whenever a truck crosses.', 'precarious', 'not safe', 'not long', 'not useful', 'not famous', 'A bridge that shakes is not safe.'],
    ['They reached a consensus after everyone finally agreed on one plan.', 'consensus', 'general agreement', 'long argument', 'secret deal', 'final warning', 'Everyone agreed, and that is a consensus.'],
  ]),
};

// ------------------------------------------------------------------ MCQ: rapid fire
const RAPID: Levels<McqItem> = {
  easy: M([
    ['Opposite of "hot"?', 'cold', 'warm', 'dry', 'soft', 'Hot and cold are opposites.'],
    ['Opposite of "up"?', 'down', 'over', 'near', 'back', 'Up and down are opposites.'],
    ['Plural of "child"?', 'children', 'childs', 'childes', 'childrens', 'Child has an irregular plural: children.'],
    ['Which one is a fruit?', 'mango', 'carrot', 'potato', 'onion', 'A mango is a fruit; the others are vegetables.'],
    ['Which one is a colour?', 'green', 'chair', 'seven', 'happy', 'Green is a colour.'],
    ['Past simple of "go"?', 'went', 'goed', 'gone', 'going', 'Go, went, gone: the past simple is went.'],
    ['Opposite of "early"?', 'late', 'soon', 'fast', 'first', 'Early and late are opposites.'],
    ['Which one is an animal?', 'tiger', 'table', 'river', 'bottle', 'A tiger is an animal.'],
    ['What comes after Tuesday?', 'Wednesday', 'Monday', 'Thursday', 'Sunday', 'Tuesday is followed by Wednesday.'],
    ['Opposite of "open"?', 'closed', 'broken', 'empty', 'clean', 'Open and closed are opposites.'],
    ['Which word is a verb?', 'run', 'red', 'river', 'rich', 'Run is an action, so it is a verb.'],
    ['How many months are in a year?', 'twelve', 'ten', 'seven', 'thirty', 'January to December makes twelve.'],
  ]),
  medium: M([
    ['Synonym of "begin"?', 'commence', 'conclude', 'continue', 'compare', 'Commence means begin.'],
    ['Opposite of "generous"?', 'stingy', 'gentle', 'grateful', 'cheerful', 'A stingy person does not like to give.'],
    ['Past simple of "buy"?', 'bought', 'buyed', 'brought', 'boughted', 'Buy becomes bought. Brought is the past of bring.'],
    ['Which word is an adverb?', 'quickly', 'quick', 'quicker', 'quickness', 'Adverbs often end in -ly and describe how.'],
    ['Opposite of "ancient"?', 'modern', 'antique', 'elderly', 'historic', 'Ancient is very old; modern is of today.'],
    ['Plural of "knife"?', 'knives', 'knifes', 'knifs', 'knivs', 'Many words ending in -fe change to -ves.'],
    ['Synonym of "huge"?', 'enormous', 'tiny', 'narrow', 'shallow', 'Enormous means very big.'],
    ['A person who flies a plane?', 'pilot', 'sailor', 'driver', 'porter', 'A pilot flies planes.'],
    ['Opposite of "accept"?', 'reject', 'receive', 'expect', 'except', 'To reject is to say no to something.'],
    ['Past participle of "write"?', 'written', 'wrote', 'writed', 'writing', 'Write, wrote, written.'],
    ['Synonym of "rapid"?', 'swift', 'slow', 'rough', 'calm', 'Swift means fast.'],
    ['Where do you borrow books?', 'library', 'bakery', 'pharmacy', 'laundry', 'A library lends books.'],
  ]),
  hard: M([
    ['Opposite of "scarce"?', 'abundant', 'rare', 'costly', 'brief', 'Abundant means available in large amounts.'],
    ['Synonym of "brave"?', 'courageous', 'cautious', 'curious', 'courteous', 'Courageous means brave.'],
    ['Past participle of "lie" (to rest)?', 'lain', 'laid', 'lied', 'lay', 'Lie, lay, lain. Laid belongs to "lay".'],
    ['Noun form of "decide"?', 'decision', 'decisive', 'decided', 'deciding', 'You make a decision.'],
    ['Opposite of "expand"?', 'contract', 'extend', 'explode', 'export', 'To contract is to get smaller.'],
    ['Synonym of "conceal"?', 'hide', 'reveal', 'cancel', 'confess', 'To conceal is to hide.'],
    ['Plural of "criterion"?', 'criteria', 'criterions', 'criterias', 'criterium', 'One criterion, two criteria.'],
    ['A doctor for teeth?', 'dentist', 'optician', 'chemist', 'vet', 'A dentist looks after teeth.'],
    ['Opposite of "temporary"?', 'permanent', 'recent', 'frequent', 'current', 'Permanent means lasting for ever.'],
    ['Adjective form of "danger"?', 'dangerous', 'dangerously', 'endanger', 'dangers', 'Dangerous describes a noun.'],
    ['Synonym of "obstinate"?', 'stubborn', 'obedient', 'obvious', 'flexible', 'Obstinate means stubborn.'],
    ['Past simple of "seek"?', 'sought', 'seeked', 'sook', 'saught', 'Seek becomes sought.'],
  ]),
};

// ------------------------------------------------------------------ listening
const LISTEN: Levels<ListenItem> = {
  easy: L([
    ['My name is Ravi. I am ten years old.', 'How old is Ravi?', 'ten', 'nine', 'twelve', 'seven', 'He says: "I am ten years old."'],
    ['The shop opens at nine in the morning.', 'When does the shop open?', 'at nine', 'at eight', 'at ten', 'at noon', 'You heard "opens at nine".'],
    ['Meena has a red bicycle.', 'What colour is the bicycle?', 'red', 'blue', 'green', 'black', 'The line says "a red bicycle".'],
    ['We eat lunch at one o\'clock.', 'When do they eat lunch?', 'at one', 'at two', 'at twelve', 'at three', 'You heard "at one o\'clock".'],
    ['Tom has two cats and one dog.', 'How many cats does Tom have?', 'two', 'one', 'three', 'four', 'Two cats, and one dog.'],
    ['It is raining, so take your umbrella.', 'What is the weather like?', 'rainy', 'sunny', 'snowy', 'windy', 'The line says "It is raining".'],
    ['My father is a doctor. He works in a hospital.', 'Where does the father work?', 'in a hospital', 'in a school', 'in a bank', 'in a shop', 'You heard "He works in a hospital."'],
    ['The bus leaves from gate five.', 'Which gate does the bus leave from?', 'five', 'four', 'nine', 'fifteen', 'The line says "gate five".'],
    ['Sara likes apples but she does not like bananas.', 'Which fruit does Sara like?', 'apples', 'bananas', 'oranges', 'grapes', 'She likes apples, not bananas.'],
    ['Today is Friday. Tomorrow we have no school.', 'What day is it today?', 'Friday', 'Saturday', 'Thursday', 'Sunday', 'The speaker says "Today is Friday."'],
    ['Please buy milk and bread from the store.', 'What should you buy?', 'milk and bread', 'milk and eggs', 'bread and butter', 'rice and milk', 'The two things were milk and bread.'],
    ['My sister is older than me. She is in college.', 'Who is in college?', 'the speaker\'s sister', 'the speaker', 'the speaker\'s brother', 'the speaker\'s mother', '"She" is the sister, and she is in college.'],
  ]),
  medium: L([
    ['The train to Delhi will leave from platform three, not platform two, at half past six.', 'Which platform does the train leave from?', 'three', 'two', 'six', 'five', 'It is platform three; two was the wrong one.'],
    ['I wanted to order pasta, but they had run out, so I had a pizza instead.', 'What did the speaker eat?', 'a pizza', 'pasta', 'nothing', 'a sandwich', 'The pasta was finished, so it was pizza "instead".'],
    ['The meeting has been moved from Tuesday to Thursday because the manager is travelling.', 'When is the meeting now?', 'Thursday', 'Tuesday', 'Wednesday', 'Friday', 'It moved from Tuesday to Thursday.'],
    ['Take two tablets after breakfast and one before bed.', 'How many tablets after breakfast?', 'two', 'one', 'three', 'none', 'Two after breakfast, one before bed.'],
    ['Anita missed the bus, so she took a taxi and still arrived on time.', 'How did Anita get there?', 'by taxi', 'by bus', 'on foot', 'by train', 'She missed the bus and took a taxi.'],
    ['The jacket costs fifty dollars, but today it is half price.', 'How much is the jacket today?', 'twenty-five dollars', 'fifty dollars', 'fifteen dollars', 'one hundred dollars', 'Half of fifty is twenty-five.'],
    ['Turn left at the bank, then walk straight until you see the post office.', 'Where do you turn left?', 'at the bank', 'at the post office', 'at the school', 'at the station', 'The turn is at the bank; the post office comes later.'],
    ['I usually walk to work, but this morning I drove because it was raining heavily.', 'Why did the speaker drive?', 'because of the rain', 'because he was late', 'because his leg hurt', 'because the car was new', 'The reason given was heavy rain.'],
    ['The library closes at eight on weekdays and at five on Sundays.', 'When does it close on Sundays?', 'at five', 'at eight', 'at six', 'it stays closed', 'Eight is for weekdays; Sundays are five.'],
    ['My brother was going to study law, but he changed his mind and became a chef.', 'What is the brother\'s job?', 'chef', 'lawyer', 'teacher', 'student', 'He changed his mind and became a chef.'],
    ['Your appointment is on the fourteenth of March at ten fifteen.', 'What is the date of the appointment?', 'the fourteenth of March', 'the fourth of March', 'the fourteenth of May', 'the tenth of March', 'Fourteenth, not fourth, and the month is March.'],
    ['We have enough chairs, but we need three more tables for the party.', 'What do they need?', 'three more tables', 'three more chairs', 'more food', 'a bigger room', 'Chairs are enough; tables are missing.'],
  ]),
  hard: L([
    ['Although sales rose by ten percent, profits fell because of higher transport costs.', 'Why did profits fall?', 'higher transport costs', 'lower sales', 'fewer customers', 'higher taxes', 'Sales went up; the stated reason was transport costs.'],
    ['Had the connecting flight not been delayed, we would have missed it, so the delay actually helped us.', 'What happened in the end?', 'They caught the connecting flight.', 'They missed the connecting flight.', 'The connecting flight was cancelled.', 'The connecting flight left early.', 'The delay gave them time to catch it.'],
    ['The manager said the report was thorough, but she asked for the summary to be shortened to one page.', 'What has to change?', 'The summary must be shorter.', 'The report must be more thorough.', 'The report must be longer.', 'The summary must be removed.', 'The report was fine; only the summary needs to shrink.'],
    ['Not everyone who applied was interviewed; only eight of the forty candidates were called.', 'How many people were interviewed?', 'eight', 'forty', 'thirty-two', 'forty-eight', 'Only eight of the forty were called.'],
    ['I would have called you, but my phone died just as I was leaving the office.', 'Why did the speaker not call?', 'The phone battery died.', 'The speaker forgot.', 'The speaker was in a meeting.', 'The speaker lost the number.', '"My phone died" is the reason given.'],
    ['The museum is free on the first Sunday of each month; on other days, adults pay twelve dollars.', 'When is the museum free?', 'on the first Sunday of the month', 'every Sunday', 'on weekdays', 'on the first day of the month', 'Only the first Sunday of each month is free.'],
    ['Unless you book by Friday, the price will go up by twenty percent.', 'How can you pay less?', 'Book by Friday.', 'Book after Friday.', 'Pay twenty percent now.', 'Wait for a discount.', '"Unless you book by Friday" means booking by Friday keeps the low price.'],
    ['She neither accepted the offer nor rejected it; she asked for a week to think.', 'What did she do?', 'She asked for more time.', 'She accepted the offer.', 'She rejected the offer.', 'She made a new offer.', '"Neither... nor" rules out both; she asked for a week.'],
    ['The earlier model was lighter, but the new one lasts twice as long on a single charge.', 'What is better in the new model?', 'battery life', 'weight', 'price', 'screen size', 'It lasts twice as long on one charge.'],
    ['Rahul was supposed to present first; however, since he was stuck in traffic, Priya went ahead of him.', 'Who presented first?', 'Priya', 'Rahul', 'nobody', 'both together', 'Rahul was delayed, so Priya went first.'],
    ['The doctor advised him to cut down on sugar rather than give it up completely.', 'What was the advice?', 'Eat less sugar.', 'Stop eating sugar.', 'Eat more sugar.', 'Replace sugar with honey.', '"Cut down on" means have less, not none.'],
    ['The price includes breakfast and airport transfer, but not the city tour, which costs extra.', 'What is not included in the price?', 'the city tour', 'breakfast', 'the airport transfer', 'the room', 'The city tour costs extra.'],
  ]),
};

// ------------------------------------------------------------------ sentence rearrangement
// The tiles keep the capital letter of the first word and the final mark on the last word, so a statement cannot be
// rebuilt as a question ("They are playing in the park." / "are They playing in the park.") and a time or place
// phrase cannot move to the front. Every item below was read with that in mind: it has one correct order, except
// where "I" (always a capital) lets a second sentence start. Those other orders are listed and count as correct.
const ORDER: Levels<OrderItem> = {
  easy: O([
    ['I like to drink tea.', 'Subject, verb, then what you like: I like to drink tea.'],
    ['She is my best friend.', 'Subject + is + the description.'],
    ['We go to school by bus.', 'Place comes before how you travel.'],
    ['The cat is under the table.', 'Thing + is + where it is.'],
    ['He plays cricket with his friends.', 'Subject, verb, object, then who with.'],
    ['My mother cooks very well.', '"Very well" comes after the verb.'],
    ['Where do you live?', 'Question word + do + subject + verb.'],
    ['This is a big house.', 'The adjective comes before the noun: a big house.'],
    ['I have two little sisters.', 'Number, then adjective, then noun.'],
    ['Can you open the window?', 'Questions with can start with Can.'],
    ['They are playing in the park.', 'Subject + are + verb-ing + place.'],
    ['What is your name?', 'Question word + is + the thing you ask about.'],
  ]),
  medium: O([
    ['I have never been to London.', 'Never usually sits between have and the main verb.', 'I never have been to London.'],
    ['She does not like spicy food at all.', '"At all" comes at the end to make the negative stronger.'],
    ['What time does the last train leave?', 'Question phrase + does + subject + base verb.'],
    ['He has been waiting for an hour.', 'Has been + verb-ing, then the length of time.'],
    ['We are going to visit our grandparents.', 'Be going to + verb shows a plan.'],
    ['Could you tell me where the station is?', 'In a polite indirect question, the verb "is" goes to the end.'],
    ['I forgot to lock the front door.', 'Forget + to + verb, then the object.'],
    ['She is the tallest girl in her class.', 'The + superlative + noun + the group.'],
    ['How long have you lived in this city?', 'How long + have + subject + past participle.'],
    ['There is not enough milk for everyone.', 'Enough comes before the noun.'],
    ['He told me that he was busy.', 'Tell + person + that + what was said.'],
    ['I would like a cup of coffee.', '"Would like" is a polite way to say want.'],
  ]),
  hard: O([
    ['The meeting has been postponed until next week.', 'Passive: has been + past participle, then the time.'],
    ['She asked me whether I had finished the report.', 'A reported yes/no question uses whether + statement order.'],
    ['I wish I had listened to your advice.', 'A wish about the past: wish + had + past participle.'],
    ['He must have forgotten to send the email.', 'Must have + past participle is a strong guess about the past.'],
    ['The house that we bought needs a new roof.', 'The clause "that we bought" sits right after the noun it describes.'],
    ['You should have told me about the problem.', 'Should have + past participle: something that did not happen but was a good idea.'],
    ['I am looking forward to hearing from you soon.', 'Look forward to + verb-ing.'],
    ['The film was so boring that we left early.', 'So + adjective + that + result.'],
    ['Neither of the answers you gave was correct.', 'Neither of + plural noun takes a singular verb.'],
    ['She has been learning English for almost three years.', 'Has been + verb-ing + for + length of time.'],
    ['Rarely have I seen such a beautiful sunset.', 'After "Rarely" at the start, have comes before the subject. "I have rarely seen..." is the everyday order.', 'I have rarely seen such a beautiful sunset.'],
    ['It was the best decision I have ever made.', 'Superlative + present perfect with ever.'],
  ]),
};

// ------------------------------------------------------------------ spelling
const SPELL: Levels<SpellItem> = {
  easy: S([
    ['apple', 'A round red or green fruit'], ['water', 'You drink it when you are thirsty'], ['house', 'A building where a family lives'], ['happy', 'Feeling glad'],
    ['green', 'The colour of grass'], ['school', 'Children go here to learn'], ['chair', 'You sit on it'], ['bread', 'A baked food made from flour'],
    ['friend', 'A person you like and trust'], ['mother', 'A female parent'], ['window', 'Glass in a wall that lets light in'], ['yellow', 'The colour of a ripe banana'],
  ]),
  medium: S([
    ['because', 'A word that gives a reason'], ['beautiful', 'Very pretty'], ['tomorrow', 'The day after today'], ['different', 'Not the same'],
    ['question', 'Something you ask'], ['language', 'English, Hindi and Spanish are each one'], ['important', 'Mattering a lot'], ['weather', 'Sun, rain, wind or snow'],
    ['kitchen', 'The room where food is cooked'], ['breakfast', 'The first meal of the day'], ['together', 'With each other'], ['holiday', 'A day or time off from work or school'],
  ]),
  hard: S([
    ['necessary', 'Needed; essential'], ['definitely', 'Without any doubt'], ['restaurant', 'A place where you pay to eat a meal'], ['environment', 'The natural world around us'],
    ['embarrass', 'To make someone feel awkward or ashamed'], ['occasion', 'A special event or time'], ['conscious', 'Awake and aware'], ['rhythm', 'A regular repeated beat in music'],
    ['separate', 'Apart; not joined'], ['government', 'The group of people who run a country'], ['knowledge', 'What a person knows'], ['receive', 'To get something that is given or sent'],
  ]),
};

// ------------------------------------------------------------------ pronunciation lines
const SAY: Levels<SayItem> = {
  easy: P([
    ['Good morning, how are you today?', 'Let your voice rise a little on "today".'],
    ['My name is Sam and I live here.', 'Keep "live" short: it rhymes with "give".'],
    ['I would like a cup of tea, please.', 'The "l" in "would" is silent: say "wood".'],
    ['Thank you very much for your help.', 'For "th" in "thank", put your tongue lightly between your teeth.'],
    ['Where is the nearest bus stop?', 'Say "nearest" in two beats: NEAR-est.'],
    ['I am learning English every day.', 'Say "every" in two beats: EV-ree.'],
    ['This is my first day at work.', '"First" and "work" share the same long "er" sound.'],
    ['Can you say that again, please?', 'Stress "again" on the second part: a-GAIN.'],
    ['The weather is nice this morning.', 'The "th" in "weather" is soft and buzzing, like in "this".'],
    ['I have three brothers and one sister.', '"Three" starts with "th", so it should not sound like "tree".'],
    ['What time does the shop open?', '"Does" sounds like "duz".'],
    ['See you tomorrow at the same time.', 'Stress "tomorrow" in the middle: to-MOR-row.'],
  ]),
  medium: P([
    ['I think the third theatre is on the left.', 'Three "th" sounds: tongue between the teeth each time.'],
    ['Could you tell me how to get to the station?', 'Link the words smoothly: "could-you" sounds like "cu-joo".'],
    ['She usually visits her village in the winter.', 'For "v", touch your top teeth to your lip; for "w", round your lips.'],
    ['We were very worried about the weather.', 'Keep "v" and "w" different: very, worried, weather.'],
    ['I have been working here for five years.', '"Been" is short here, like "bin".'],
    ['The comfortable chair is near the window.', '"Comfortable" has three beats: KUMF-tuh-bl.'],
    ['Would you like vegetables with your rice?', '"Vegetables" has three beats: VEJ-tuh-blz.'],
    ['He asked whether Wednesday would work.', '"Wednesday" is said WENZ-day; the first "d" is silent.'],
    ['Let me introduce myself to the team.', 'Stress the last part of "introduce": in-tro-DUCE.'],
    ['I am really looking forward to the weekend.', 'Do not rush "really": two clear beats, REE-lee.'],
    ['Please schedule the meeting for half past four.', 'The "l" in "half" is silent.'],
    ['Although it was late, we kept on walking.', 'Pause briefly at the comma, and keep the "l" in "walking" silent.'],
  ]),
  hard: P([
    ['She sells seashells by the seashore every summer.', 'Keep "s" and "sh" apart: sells, shells, shore.'],
    ['Thirty-three thousand people think that Thursday is their thirtieth birthday.', 'Soft "th" in think and Thursday, buzzing "th" in that and their.'],
    ['Particularly in February, the library is surprisingly quiet.', 'Take "particularly" slowly: par-TIC-u-lar-ly.'],
    ['The photographer photographed the photography exhibition.', 'The stress moves: pho-TOG-ra-pher, PHO-to-graphed, pho-TOG-ra-phy.'],
    ['We thoroughly reviewed the statistics before the presentation.', '"Thoroughly" is THUH-ruh-lee; stress sta-TIS-tics.'],
    ['The entrepreneur\'s enthusiasm was genuinely contagious.', 'Stress the last part of "entrepreneur": on-truh-pruh-NUR.'],
    ['Red lorry, yellow lorry, rolling down a really long road.', 'Keep "r" and "l" clearly different, and go slowly first.'],
    ['Whether the weather is warm or whether the weather is wet, we will walk.', 'Round your lips for every "w".'],
    ['He specifically asked for the sixth edition of the dictionary.', '"Sixth" ends with three sounds together: k, s, th.'],
    ['Unfortunately, the temperature dropped unexpectedly overnight.', '"Temperature" is usually three beats: TEM-pruh-chur.'],
    ['Could you clarify the hierarchy of responsibilities in this organisation?', '"Hierarchy" is HY-uh-rar-kee, with a "k" sound.'],
    ['The rural brewery regularly delivers to our neighbourhood.', 'Slow down for "rural" and "regularly"; each "r" needs space.'],
  ]),
};

// ------------------------------------------------------------------ speaking prompts
const DAILY: Levels<SpeakItem> = {
  easy: T([
    'Talk about your morning routine.', 'Describe your family.', 'What is your favourite food, and why do you like it?', 'Talk about your best friend.',
    'Describe your home.', 'What do you do at the weekend?', 'Talk about your favourite festival.', 'Describe the weather today and what you will wear.',
    'What did you eat yesterday?', 'Talk about a place you like in your town.', 'What do you do after work or school?', 'Talk about your favourite film or show.',
  ]),
  medium: T([
    'Describe a trip you remember well.', 'Talk about a skill you want to learn, and why.', 'Describe your ideal weekend.', 'Talk about a person who has helped you.',
    'Explain how to cook a dish you know.', 'What would you change about your city?', 'Talk about your job or studies and what you enjoy most.', 'Describe a problem you solved recently.',
    'Talk about a book, film or show you would recommend.', 'How do you stay healthy?', 'Describe your plans for the next year.', 'Talk about a time you were surprised.',
  ]),
  hard: T([
    'Should people work from home or from an office? Give your reasons.', 'Describe a decision that changed your life.', 'Is social media good or bad for friendships? Explain.',
    'What makes a good leader? Give an example.', 'Talk about a mistake that taught you something.', 'How will technology change education in the next ten years?',
    'Should cities ban cars from the centre? Argue your side.', 'Describe a time you had to convince someone.', 'Is it better to save money or to spend it on experiences?',
    'Which tradition from your culture should the world know about, and why?', 'Explain a complex idea from your work or studies in simple words.', 'If you could change one rule in your country, what would it be?',
  ]),
};

const PICTURE_ASK: Record<Difficulty, [string, string]> = {
  easy: ['Say what you can see in this picture. Name the people, the things and the colours.', 'Where is this? Say three things that are happening.'],
  medium: ['Describe this scene: where it is, who is there and what they are doing.', 'What happened just before this picture, and what will happen next?'],
  hard: ['Describe the scene and its mood. How do the people feel, and why do you think so?', 'Imagine you are one of the people here. Explain what you want and how you will get it.'],
};
/** 12 per level: every scene photo with the first task, then four of them again with the second. */
const pictureSet = (d: Difficulty): SpeakItem[] => {
  const base = SCENARIOS.map((s) => ({ image: s.image, caption: `${s.title} · ${s.place}` }));
  return [...base.map((b) => ({ ...b, prompt: PICTURE_ASK[d][0] })), ...base.slice(0, 4).map((b) => ({ ...b, prompt: PICTURE_ASK[d][1] }))];
};
const PICTURE: Levels<SpeakItem> = { easy: pictureSet('easy'), medium: pictureSet('medium'), hard: pictureSet('hard') };

const STORIES: Levels<SpeakItem> = {
  easy: STORY([
    'One morning, a little dog followed me to school.', 'I opened the door and saw a big box.', 'Yesterday, I lost my phone on the bus.', 'My friend called me and said, come quickly!',
    'It started to rain, and I had no umbrella.', 'I found a key on the road.', 'On my birthday, there was a knock at the door.', 'The lights went off in the whole street.',
    'I woke up late on an important day.', 'A new family moved into the house next door.', 'At the market, a man gave me the wrong bag.', 'My grandmother showed me an old photo.',
  ]),
  medium: STORY([
    'I was the last person on the train when it suddenly stopped between two stations.', 'The email said I had won a prize, but I had never entered any contest.',
    'On the first day of my new job, I walked into the wrong office.', 'We were halfway up the mountain when the weather changed.',
    'The taxi driver said he knew a shortcut and turned off the main road.', 'I found an old letter inside a library book.',
    'At the wedding, someone had taken my seat, and my name card too.', 'My neighbour asked me to look after his parrot for a week.',
    'The restaurant was empty, yet every table had a reserved sign.', 'I got a message from my own number.',
    'During the power cut, we heard music coming from the roof.', 'The shopkeeper refused my money and said it was already paid.',
  ]),
  hard: STORY([
    'The stranger handed me an envelope and told me not to open it until midnight.', 'Everyone in the office received the same anonymous note that morning, except me.',
    'I had rehearsed the speech for weeks, but when I stood up, the wrong slides were on the screen.', 'The map showed a village that, according to everyone we asked, had never existed.',
    'Ten years after we buried the time capsule, only three of us came back to dig it up.', 'The interviewer closed my file, smiled and said they already knew everything about me.',
    'When the lift doors opened, the floor looked exactly like the one I had just left.', 'My grandfather\'s watch started ticking again on the day he would have turned ninety.',
    'The last passenger left the bus, and the driver turned to me and asked where we should go.', 'I was about to sign the contract when my phone buzzed with a one-word message.',
    'The city woke up to find that every clock had stopped at the same minute.', 'She returned the book twenty years late, with a note that explained everything.',
  ]),
};

/** The whole built-in bank (exported so it can be validated). */
export const BANK = {
  mcq: { vocab: VOCAB, meaning: MEANING, grammar: GRAMMAR, complete: COMPLETE, guess: GUESS, rapid: RAPID } as Record<McqGame, Levels<McqItem>>,
  listen: LISTEN, order: ORDER, spell: SPELL, say: SAY,
  speak: { daily: DAILY, picture: PICTURE, storytelling: STORIES } as Record<SpeakGame, Levels<SpeakItem>>,
};

// ------------------------------------------------------------------ runtime helpers (pure)
export function shuffle<T>(list: readonly T[]): T[] {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
/** Shuffle a list so that it never comes back in its original order (when that is possible). */
function scramble<T>(list: readonly T[]): T[] {
  if (new Set(list.map(String)).size < 2) return list.slice();
  for (let k = 0; k < 12; k++) { const s = shuffle(list); if (s.some((x, i) => String(x) !== String(list[i]))) return s; }
  return [...list.slice(1), list[0]];
}
/** Shuffle the four options and keep `answer` pointing at the right one. */
export function shuffleOptions<T extends McqItem>(it: T): T {
  const order = shuffle(it.options.map((_, i) => i));
  return { ...it, options: order.map((i) => it.options[i]), answer: order.indexOf(it.answer) };
}
/** Split a word into the letters a learner would tap (keeps combining marks with their base letter). */
export function graphemes(word: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: 'grapheme' }) => { segment: (s: string) => Iterable<{ segment: string }> } }).Segmenter;
  if (Seg) { try { return Array.from(new Seg(undefined, { granularity: 'grapheme' }).segment(word), (x) => x.segment); } catch { /* fall through */ } }
  return Array.from(word);
}

const DISTRACTORS = 'aeiourstlnmcdp';
/** The tiles are the words exactly as written: the capital letter and the final mark stay on their words. */
function toOrder(it: OrderItem): QuizItem {
  const target = it.words.filter(Boolean);
  return { kind: 'order', target, tiles: scramble(target), sentence: target.join(' '), why: it.why, ...(it.alts?.length ? { alts: it.alts } : {}) };
}
const plainWords = (s: string) => s.toLowerCase().replace(/[.,!?;:"]/g, ' ').replace(/\s+/g, ' ').trim();
/** Is this the sentence? The built order must be the target, or one of the item's listed other correct orders (compared without capitals and marks). */
export function orderRight(it: { target: string[]; alts?: string[] }, built: string[]): boolean {
  if (built.join(' ') === it.target.join(' ')) return true;
  const mine = plainWords(built.join(' '));
  return (it.alts ?? []).some((a) => plainWords(a) === mine);
}
function toSpell(it: SpellItem, d: Difficulty, latin: boolean): QuizItem {
  const letters = graphemes(latin ? it.word.toLowerCase() : it.word);
  const extra = d === 'hard' && latin ? shuffle(DISTRACTORS.split('').filter((c) => !letters.includes(c))).slice(0, 2) : [];
  return { kind: 'spell', word: letters.join(''), hint: it.hint, letters, tiles: scramble([...letters, ...extra]) };
}

export const MCQ_GAMES: readonly string[] = ['vocab', 'meaning', 'grammar', 'complete', 'guess', 'rapid'];
export const SPEAK_GAMES: readonly string[] = ['daily', 'picture', 'storytelling'];
export type Family = 'mcq' | 'listen' | 'order' | 'spell' | 'say' | 'speak';
/** Which kind of round a game id plays (null = not a /quiz game). */
export function familyOf(gameId: string): Family | null {
  if (MCQ_GAMES.includes(gameId)) return 'mcq';
  if (SPEAK_GAMES.includes(gameId)) return 'speak';
  return ({ listen: 'listen', rearrange: 'order', spell: 'spell', pronounce: 'say' } as Record<string, Family>)[gameId] ?? null;
}
const dayNumber = () => { const d = new Date(); return Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / 86400000); };

/**
 * N shuffled rounds from the built-in English bank for a game and difficulty. Options are shuffled and the right
 * answer tracked. The daily challenge is the same topic for the whole day. Unknown ids return [].
 */
export function pickItems(gameId: string, difficulty: Difficulty, n: number): QuizItem[] {
  const fam = familyOf(gameId);
  if (!fam) return [];
  const take = <T,>(list: T[]) => shuffle(list).slice(0, Math.max(1, n));
  switch (fam) {
    case 'mcq': return take(BANK.mcq[gameId as McqGame][difficulty]).map((it) => ({ kind: 'mcq' as const, ...shuffleOptions(it) }));
    case 'listen': return take(BANK.listen[difficulty]).map((it) => ({ kind: 'listen' as const, ...shuffleOptions(it) }));
    case 'order': return take(BANK.order[difficulty]).map(toOrder);
    case 'spell': return take(BANK.spell[difficulty]).map((it) => toSpell(it, difficulty, true));
    case 'say': return take(BANK.say[difficulty]).map((it) => ({ kind: 'say' as const, ...it }));
    case 'speak': {
      const list = BANK.speak[gameId as SpeakGame][difficulty];
      if (gameId === 'daily') return [{ kind: 'speak' as const, ...list[dayNumber() % list.length] }];
      return take(list).map((it) => ({ kind: 'speak' as const, ...it }));
    }
  }
}

// ------------------------------------------------------------------ fresh items from the tutor model
const str = (x: unknown, max = 400): string => (typeof x === 'string' && x.trim() && x.trim().length <= max ? x.trim() : '');
const rec = (x: unknown): Record<string, unknown> | null => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : null);

/** A valid four-option question or null: non-empty strings, 4 distinct options, integer answer index 0-3. */
export function validMcq(x: unknown): McqItem | null {
  const o = rec(x); if (!o) return null;
  const q = str(o.q), why = str(o.why);
  if (!q || !why || !Array.isArray(o.options) || o.options.length !== 4) return null;
  const options = o.options.map((s) => str(s, 160));
  if (options.some((s) => !s) || new Set(options.map((s) => s.toLowerCase())).size !== 4) return null;
  const answer = o.answer;
  if (typeof answer !== 'number' || !Number.isInteger(answer) || answer < 0 || answer > 3) return null;
  return { q, options, answer, why };
}
function validItem(fam: Family, x: unknown, d: Difficulty, latin: boolean): QuizItem | null {
  const o = rec(x); if (!o) return null;
  switch (fam) {
    case 'mcq': { const it = validMcq(o); return it ? { kind: 'mcq', ...shuffleOptions(it) } : null; }
    case 'listen': { const it = validMcq(o), say = str(o.say); return it && say ? { kind: 'listen', ...shuffleOptions({ ...it, say }) } : null; }
    case 'order': {
      const s = str(o.sentence, 160), why = str(o.why); if (!s || !why) return null;
      const words = s.split(/\s+/); if (words.length < 3 || words.length > 12) return null;
      return toOrder({ words, why });
    }
    case 'spell': {
      const word = str(o.word, 40), hint = str(o.hint, 160); if (!word || !hint || /\s/.test(word)) return null;
      const len = graphemes(word).length; if (len < 3 || len > 12) return null;
      return toSpell({ word, hint }, d, latin);
    }
    case 'say': { const text = str(o.text, 200), tip = str(o.tip, 240); return text && tip ? { kind: 'say', text, tip } : null; }
    case 'speak': { const prompt = str(o.prompt, 300); return prompt ? { kind: 'speak', prompt } : null; }
  }
}

const TASKS: Record<string, string> = {
  vocab: 'a sentence in {L} with one gap written as ___ ; the options are four single words or short phrases in {L} and exactly one fits the gap',
  meaning: 'a question in {X} asking what one {L} word means (show the {L} word in quotes); the options are four short meanings in {X}',
  grammar: 'the question "Which sentence is correct?" written in {X}; the options are four versions of one {L} sentence and exactly one is grammatically correct',
  complete: 'a {L} sentence with one grammar gap written as ___ ; the options are four {L} forms and exactly one is correct',
  guess: 'a short {L} sentence that contains one less common {L} word, followed by a question in {X} asking what that word means; the options are four short meanings in {X}',
  rapid: 'a very short quick-fire {L} vocabulary question (opposite, synonym, plural, category), at most 8 words; the options are single {L} words',
};
const SHAPES: Record<Family, string> = {
  mcq: '{"items":[{"q":"...","options":["...","...","...","..."],"answer":0,"why":"..."}]}',
  listen: '{"items":[{"say":"...","q":"...","options":["...","...","...","..."],"answer":0,"why":"..."}]}',
  order: '{"items":[{"sentence":"...","why":"..."}]}',
  spell: '{"items":[{"word":"...","hint":"..."}]}',
  say: '{"items":[{"text":"...","tip":"..."}]}',
  speak: '{"items":[{"prompt":"..."}]}',
};
const LEVEL_NOTE: Record<Difficulty, string> = { easy: 'beginner (CEFR A1-A2), very common words and short sentences', medium: 'intermediate (CEFR B1), everyday topics', hard: 'upper-intermediate to advanced (CEFR B2-C1)' };

function brief(gameId: string, fam: Family, d: Difficulty, n: number, L: string, X: string): string {
  const fill = (s: string) => s.replace(/\{L\}/g, L).replace(/\{X\}/g, X);
  const head = `You write practice items for a ${L} learner. Level: ${LEVEL_NOTE[d]}. Write exactly ${n} different items. Family-friendly, no politics or religion. `;
  const mcqRule = `Each item has exactly 4 different options and exactly ONE correct option; "answer" is the 0-based index of the correct option; "why" is one short, kind sentence in simple ${X} explaining the answer. `;
  const body: Record<Family, string> = {
    mcq: `Each item is ${fill(TASKS[gameId] ?? TASKS.vocab)}. ${mcqRule}`,
    listen: `Each item has "say": one or two natural spoken sentences in ${L} (the learner only hears it), and "q": a question in ${X} whose answer is stated in "say". ${mcqRule}Options are short and written in ${X}.`,
    order: `Each item has "sentence": one correct ${L} sentence of 4 to 10 words, written normally with its capital letter and its final punctuation mark, separated by single spaces, that has only one correct word order when the first and the last word stay where they are, and "why": one short sentence in simple ${X} about its word order. `,
    spell: `Each item has "word": one single common ${L} word of 4 to 10 letters in its normal script with no spaces, and "hint": a short meaning in simple ${X} that does not contain the word. `,
    say: `Each item has "text": one natural ${L} sentence of 5 to 12 words for reading aloud, in its normal script, and "tip": one short pronunciation tip in simple ${X}. `,
    speak: gameId === 'storytelling'
      ? `Each item has "prompt": the words "Continue the story:" in ${X} followed by one intriguing opening sentence in ${L}. `
      : `Each item has "prompt": one clear speaking topic or question in ${L} that the learner can talk about for a minute. `,
  };
  return `${head}${body[fam]}Return only JSON in exactly this shape: ${SHAPES[fam]}`;
}

export interface LoadOpts {
  /** learner's target language code and English name */
  lang: string; langName: string;
  /** language for explanations (English name) */
  explainName: string;
  /** ask the model even for English (extra variety on a replay) */
  fresh?: boolean;
  /** time limit for one try of the model (a non-English game tries twice) */
  timeoutMs?: number;
}
/**
 * `source`: 'ai' = written by the model, 'bank' = the built-in set, 'none' = nothing could be loaded (items is empty).
 * The built-in set is English, so it is only used for an English learner, and for the speaking games whose task is
 * a topic or a photo and whose answer is spoken and judged in the learner's own target language.
 */
export interface Loaded { items: QuizItem[]; source: 'ai' | 'bank' | 'none'; /** language the round content is written in */ lang: string; }

const LATIN = new Set(['en', 'es', 'fr', 'de']);
const timeout = <T,>(p: Promise<T>, ms: number): Promise<T | null> => new Promise((resolve) => {
  const t = setTimeout(() => resolve(null), ms);
  p.then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(null); });
});

/** One try at the model: exactly `n` valid, distinct items, or as many as came back valid. Never rejects. */
async function askModel(gameId: string, fam: Family, difficulty: Difficulty, n: number, opts: LoadOpts): Promise<QuizItem[]> {
  try {
    const system = brief(gameId, fam, difficulty, n + 2, opts.langName, opts.explainName);
    const data = await timeout(api.generate<{ items?: unknown }>(system, `Write the ${n + 2} items now. Seed: ${Math.random().toString(36).slice(2, 8)}.`, 0.9), opts.timeoutMs ?? 9000);
    const raw = Array.isArray(data?.items) ? data.items : [];
    const seen = new Set<string>(); const items: QuizItem[] = [];
    for (const x of raw) {
      const it = validItem(fam, x, difficulty, LATIN.has(opts.lang)); if (!it) continue;
      const key = JSON.stringify(it.kind === 'mcq' || it.kind === 'listen' ? [it.q, [...it.options].sort()] : it.kind === 'order' ? it.target : it.kind === 'spell' ? it.word : it.kind === 'say' ? it.text : it.prompt).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key); items.push(it);
      if (items.length === n) break;
    }
    return items;
  } catch { return []; }
}

/**
 * Rounds for one game. Tries the tutor model when the target language is not English (or `fresh` is set); every
 * item is validated. English: a null / invalid / slow answer is topped up or replaced from the built-in English bank.
 * Any other language: the model is tried twice, and if both fail the result is `source: 'none'` with no items, so the
 * screen can say so honestly. A non-English learner never gets English written rounds (the speaking games, whose
 * answer is in the target language, are the one exception). Never rejects.
 */
export async function loadItems(gameId: string, difficulty: Difficulty, n: number, opts: LoadOpts): Promise<Loaded> {
  const fam = familyOf(gameId);
  const bank = (): Loaded => ({ items: pickItems(gameId, difficulty, n), source: 'bank', lang: 'en' });
  if (!fam) return { items: [], source: 'none', lang: opts.lang };
  const english = opts.lang === 'en';
  // The picture game is tied to the built-in photos; the daily topic stays the same all day for English.
  if (gameId === 'picture' || (english && (!opts.fresh || gameId === 'daily'))) return bank();
  let items = await askModel(gameId, fam, difficulty, n, opts);
  if (items.length === n) return { items, source: 'ai', lang: opts.lang };
  if (english) {
    // English can be topped up from the bank.
    if (items.length) {
      const rest = pickItems(gameId, difficulty, n).filter((b) => !items.some((a) => JSON.stringify(a) === JSON.stringify(b))).slice(0, n - items.length);
      if (items.length + rest.length === n) return { items: shuffle([...items, ...rest]), source: 'ai', lang: 'en' };
    }
    return bank();
  }
  // Another language cannot be mixed with English rounds: try the model once more.
  items = await askModel(gameId, fam, difficulty, n, opts);
  if (items.length === n) return { items, source: 'ai', lang: opts.lang };
  // Speaking games: the task is a topic, the answer is spoken and judged in the target language.
  if (fam === 'speak') return bank();
  return { items: [], source: 'none', lang: opts.lang };
}
