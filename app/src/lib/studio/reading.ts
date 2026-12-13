// i18n-source: reading passages are learning content, written in the language being learned
// Reading Lab (Learning Studio): 16 short graded passages (4 each at A1, A2, B1, B2) about the lives of Indian
// students and job seekers. Original text. Each has a glossary of harder words (keyed by the lowercase word exactly as
// it appears in the text) and 3 comprehension questions.

export type ReadingLevel = 'A1' | 'A2' | 'B1' | 'B2';
export interface ReadingQuestion { q: string; options: string[]; answer: number; }
export interface Reading {
  id: string;
  level: ReadingLevel;
  title: { en: string; hi: string };
  text: string;
  glossary: Record<string, { en: string; hi: string }>;
  questions: ReadingQuestion[];
}

export const READING_LEVELS: ReadingLevel[] = ['A1', 'A2', 'B1', 'B2'];

export const READINGS: Reading[] = [
  // ---------------- A1 ----------------
  {
    id: 'a1-hostel', level: 'A1',
    title: { en: 'A Room in the Hostel', hi: 'हॉस्टल का कमरा' },
    text: 'Ravi lives in a college hostel. His room is small, but it is clean. He shares it with his friend Arjun. Every morning, they wake up at six. They drink tea in the mess and walk to class together. In the evening, Ravi calls his mother. He misses her food, but he is happy. The hostel feels like a second home now.',
    glossary: {
      hostel: { en: 'a building where students live', hi: 'छात्रावास' },
      clean: { en: 'not dirty', hi: 'साफ़' },
      shares: { en: 'uses something with another person', hi: 'साझा करता है' },
      wake: { en: 'stop sleeping', hi: 'जागना' },
      mess: { en: 'a place where students eat together', hi: 'भोजनालय (मेस)' },
      together: { en: 'with each other', hi: 'साथ-साथ' },
      evening: { en: 'the time after the afternoon', hi: 'शाम' },
      misses: { en: 'feels sad because something is not there', hi: 'याद करता है' },
      feels: { en: 'seems', hi: 'लगता है' },
    },
    questions: [
      { q: 'Who shares the room with Ravi?', options: ['His brother', 'His friend Arjun', 'His mother', 'A teacher'], answer: 1 },
      { q: 'Where do they drink tea?', options: ['In the mess', 'At home', 'In class', 'On the train'], answer: 0 },
      { q: 'How does Ravi feel about the hostel now?', options: ['It is too small', 'He wants to leave', 'It feels like a second home', 'He does not like it'], answer: 2 },
    ],
  },
  {
    id: 'a1-train', level: 'A1',
    title: { en: 'A Train Journey', hi: 'रेल यात्रा' },
    text: "Meena is going to her grandmother's village by train. The journey takes eight hours. She sits near the window and watches green fields go by. A man sells hot tea and samosas on the platform. Meena buys one cup of tea. She reads a book and sleeps a little. At night, the train reaches the station. Her uncle is waiting there with a big smile.",
    glossary: {
      village: { en: 'a small place in the countryside', hi: 'गाँव' },
      journey: { en: 'a trip from one place to another', hi: 'यात्रा' },
      window: { en: 'an opening in a wall to look out', hi: 'खिड़की' },
      fields: { en: 'open land where crops grow', hi: 'खेत' },
      sells: { en: 'gives things for money', hi: 'बेचता है' },
      platform: { en: 'the place where you wait for a train', hi: 'प्लेटफ़ॉर्म' },
      reaches: { en: 'arrives at', hi: 'पहुँचती है' },
      station: { en: 'a place where trains stop', hi: 'स्टेशन' },
      waiting: { en: 'staying until someone comes', hi: 'इंतज़ार कर रहा' },
    },
    questions: [
      { q: 'How long is the journey?', options: ['Two hours', 'Eight hours', 'One day', 'Five hours'], answer: 1 },
      { q: 'What does Meena buy?', options: ['A book', 'A samosa', 'One cup of tea', 'A ticket'], answer: 2 },
      { q: 'Who is waiting at the station?', options: ['Her uncle', 'Her grandmother', 'Her friend', 'Her teacher'], answer: 0 },
    ],
  },
  {
    id: 'a1-festival', level: 'A1',
    title: { en: 'Festival of Lights', hi: 'रोशनी का त्योहार' },
    text: "Diwali is Priya's favourite festival. A week before, her family cleans the whole house. They buy new clothes and sweets. On the festival night, Priya lights small clay lamps and puts them at the door. Her little brother makes a colourful rangoli. Neighbours visit and share sweets. Everyone laughs and takes photos. Priya feels warm and happy inside.",
    glossary: {
      favourite: { en: 'liked the most', hi: 'सबसे पसंदीदा' },
      festival: { en: 'a special day of celebration', hi: 'त्योहार' },
      cleans: { en: 'makes something not dirty', hi: 'साफ़ करता है' },
      clothes: { en: 'things you wear', hi: 'कपड़े' },
      clay: { en: 'soft earth used to make pots', hi: 'मिट्टी' },
      lamps: { en: 'small lights', hi: 'दीये' },
      colourful: { en: 'with many bright colours', hi: 'रंग-बिरंगा' },
      neighbours: { en: 'people who live near you', hi: 'पड़ोसी' },
      share: { en: 'give a part to others', hi: 'बाँटते हैं' },
    },
    questions: [
      { q: 'What does the family do a week before Diwali?', options: ['They travel', 'They go to school', 'They clean the whole house', 'They sleep all day'], answer: 2 },
      { q: 'What does Priya\'s little brother make?', options: ['A cake', 'A rangoli', 'A lamp', 'A kite'], answer: 1 },
      { q: 'Who visits and shares sweets?', options: ['Neighbours', 'Teachers', 'Doctors', 'Shopkeepers'], answer: 0 },
    ],
  },
  {
    id: 'a1-habits', level: 'A1',
    title: { en: 'Healthy Habits', hi: 'अच्छी आदतें' },
    text: 'Karan wants to stay healthy. He goes to bed early and sleeps for eight hours. In the morning, he walks for thirty minutes in the park. He drinks a lot of water every day. He eats fruit and dal, not much fried food. He does not use his phone at the dinner table. Now he feels fresh and strong in class.',
    glossary: {
      healthy: { en: 'well, not ill', hi: 'स्वस्थ' },
      early: { en: 'before the usual time', hi: 'जल्दी' },
      walks: { en: 'goes on foot', hi: 'पैदल चलता है' },
      thirty: { en: 'the number 30', hi: 'तीस' },
      fruit: { en: 'sweet food from plants, like a mango', hi: 'फल' },
      fried: { en: 'cooked in hot oil', hi: 'तला हुआ' },
      dinner: { en: 'the evening meal', hi: 'रात का खाना' },
      fresh: { en: 'full of energy, not tired', hi: 'तरोताज़ा' },
      strong: { en: 'having power, not weak', hi: 'मज़बूत' },
    },
    questions: [
      { q: 'How long does Karan walk in the morning?', options: ['Ten minutes', 'Thirty minutes', 'One hour', 'Two hours'], answer: 1 },
      { q: 'What does Karan NOT eat much of?', options: ['Fruit', 'Dal', 'Fried food', 'Vegetables'], answer: 2 },
      { q: 'How does Karan feel in class now?', options: ['Fresh and strong', 'Tired', 'Sleepy', 'Sad'], answer: 0 },
    ],
  },

  // ---------------- A2 ----------------
  {
    id: 'a2-college', level: 'A2',
    title: { en: 'First Year at College', hi: 'कॉलेज का पहला साल' },
    text: 'Sana is in her first year of college. On the first day, she felt nervous because she did not know anyone. In the canteen, a girl named Divya asked to sit with her. They started talking about books and films, and soon they became good friends. Now they study together in the library every afternoon. Sana has also joined the debate club, where she practises speaking in English. She still finds some lectures difficult, but she asks questions after class. College is teaching her more than just subjects.',
    glossary: {
      nervous: { en: 'a little afraid and worried', hi: 'घबराई हुई' },
      canteen: { en: 'a place in college to eat', hi: 'कैंटीन' },
      became: { en: 'started to be', hi: 'बन गईं' },
      library: { en: 'a place with many books to read', hi: 'पुस्तकालय' },
      afternoon: { en: 'the time after midday', hi: 'दोपहर' },
      joined: { en: 'became a member of', hi: 'शामिल हुई' },
      debate: { en: 'a formal discussion with two sides', hi: 'वाद-विवाद' },
      practises: { en: 'does again and again to improve', hi: 'अभ्यास करती है' },
      lectures: { en: 'talks given by teachers in class', hi: 'व्याख्यान' },
      difficult: { en: 'hard', hi: 'कठिन' },
      subjects: { en: 'things you study, like maths', hi: 'विषय' },
    },
    questions: [
      { q: 'Why was Sana nervous on the first day?', options: ['She was late', 'She lost her bag', 'She did not know anyone', 'She was ill'], answer: 2 },
      { q: 'Where do Sana and Divya study every afternoon?', options: ['In the library', 'In the canteen', 'At home', 'In the park'], answer: 0 },
      { q: 'What does Sana do when lectures are difficult?', options: ['She sleeps in class', 'She asks questions after class', 'She stops going', 'She changes college'], answer: 1 },
    ],
  },
  {
    id: 'a2-cricket', level: 'A2',
    title: { en: 'The Sunday Match', hi: 'रविवार का मैच' },
    text: 'Every Sunday, the boys of our colony play cricket in the empty ground behind the school. Last week we played against a team from the next street. They scored eighty runs in ten overs. Our batting started badly, and we lost three wickets quickly. Then my friend Imran hit four big sixes. In the last over, we needed five runs. We took one run, and then I hit the final ball for four. We won! Everyone shouted and ran onto the ground. We celebrated with cold lemon juice.',
    glossary: {
      colony: { en: 'a group of houses in one area', hi: 'कॉलोनी, मोहल्ला' },
      empty: { en: 'with nothing or nobody in it', hi: 'खाली' },
      ground: { en: 'an open field for sports', hi: 'मैदान' },
      against: { en: 'playing on the other side from', hi: 'के ख़िलाफ़' },
      scored: { en: 'made points or runs', hi: 'बनाए' },
      overs: { en: 'sets of six balls in cricket', hi: 'ओवर' },
      batting: { en: 'hitting the ball with a bat', hi: 'बल्लेबाज़ी' },
      wickets: { en: 'times a batter is out', hi: 'विकेट' },
      quickly: { en: 'fast, in a short time', hi: 'जल्दी से' },
      needed: { en: 'had to get', hi: 'ज़रूरत थी' },
      celebrated: { en: 'did something happy for a special event', hi: 'जश्न मनाया' },
    },
    questions: [
      { q: 'How many runs did the other team score?', options: ['Fifty', 'Sixty', 'One hundred', 'Eighty'], answer: 3 },
      { q: 'Who hit four big sixes?', options: ['The writer', 'Imran', 'The captain', 'A teacher'], answer: 1 },
      { q: 'How did the boys celebrate?', options: ['With cold lemon juice', 'With a big party', 'With ice cream', 'With a film'], answer: 0 },
    ],
  },
  {
    id: 'a2-saving', level: 'A2',
    title: { en: 'Saving Money', hi: 'पैसे बचाना' },
    text: 'Rahul gets two thousand rupees every month from his parents for college expenses. Earlier, he spent most of it on snacks and online games, and by the end of the month his pocket was empty. Then his elder sister gave him a simple idea. Every time he gets money, he first keeps five hundred rupees aside in a small box. He writes down what he spends in a notebook. After six months, Rahul has saved three thousand rupees. He wants to buy a good dictionary and a new pair of shoes.',
    glossary: {
      expenses: { en: 'money you spend on things', hi: 'ख़र्चे' },
      earlier: { en: 'before now', hi: 'पहले' },
      spent: { en: 'used money', hi: 'ख़र्च किया' },
      snacks: { en: 'small amounts of food between meals', hi: 'नाश्ता, चटपटी चीज़ें' },
      empty: { en: 'with nothing in it', hi: 'खाली' },
      elder: { en: 'older', hi: 'बड़ी' },
      simple: { en: 'easy, not difficult', hi: 'सरल' },
      aside: { en: 'away, to use later', hi: 'अलग' },
      spends: { en: 'uses money', hi: 'ख़र्च करता है' },
      saved: { en: 'kept money and did not spend it', hi: 'बचाए' },
      dictionary: { en: 'a book that gives meanings of words', hi: 'शब्दकोश' },
    },
    questions: [
      { q: 'How much does Rahul keep aside each time he gets money?', options: ['Two thousand rupees', 'Five hundred rupees', 'One hundred rupees', 'Three thousand rupees'], answer: 1 },
      { q: 'Who gave Rahul the idea?', options: ['His father', 'His friend', 'His teacher', 'His elder sister'], answer: 3 },
      { q: 'What does Rahul want to buy?', options: ['A dictionary and shoes', 'A new phone', 'A bicycle', 'Online games'], answer: 0 },
    ],
  },
  {
    id: 'a2-parttime', level: 'A2',
    title: { en: 'A Part-time Job', hi: 'पार्ट-टाइम नौकरी' },
    text: 'Neha is a second-year commerce student. Three evenings a week, she works part-time at a bookshop near her college. She arranges books on the shelves, helps customers find what they need, and handles the cash counter. At first, she was shy with customers. Now she greets them with a smile and talks confidently. The job does not pay a lot, but it pays her bus fare and mobile bill. More importantly, Neha is learning how to manage time and talk to strangers. She thinks this experience will help her in interviews.',
    glossary: {
      commerce: { en: 'the study of business and trade', hi: 'वाणिज्य' },
      arranges: { en: 'puts things in order', hi: 'सजाती है, लगाती है' },
      shelves: { en: 'flat boards to keep things on', hi: 'अलमारियाँ, रैक' },
      customers: { en: 'people who buy things', hi: 'ग्राहक' },
      handles: { en: 'takes care of', hi: 'संभालती है' },
      counter: { en: 'a table where you pay in a shop', hi: 'काउंटर' },
      greets: { en: 'says hello to', hi: 'स्वागत करती है' },
      confidently: { en: 'without fear, sure of yourself', hi: 'आत्मविश्वास से' },
      fare: { en: 'money you pay to travel', hi: 'किराया' },
      manage: { en: 'control and use well', hi: 'संभालना, प्रबंधन करना' },
      strangers: { en: 'people you do not know', hi: 'अजनबी' },
      experience: { en: 'what you learn by doing', hi: 'अनुभव' },
    },
    questions: [
      { q: 'Where does Neha work?', options: ['In a bank', 'In a hotel', 'At a bookshop', 'At a hospital'], answer: 2 },
      { q: 'What does the job pay for?', options: ['Her bus fare and mobile bill', 'Her college fees', 'Her rent', 'Her new clothes'], answer: 0 },
      { q: 'What is Neha learning from the job?', options: ['Cooking', 'How to manage time', 'Driving', 'Singing'], answer: 1 },
    ],
  },

  // ---------------- B1 ----------------
  {
    id: 'b1-online', level: 'B1',
    title: { en: 'Classes on a Screen', hi: 'स्क्रीन पर कक्षाएँ' },
    text: "When Aman's college moved its classes online for a semester, he was excited at first. He could attend lectures from his bed, and nobody would notice if he wore a T-shirt. However, within a few weeks, the problems began. The internet connection in his small town was unreliable, so the video often froze in the middle of an important explanation. He also found it hard to concentrate, because his younger cousins were always playing loudly in the next room. Slowly, Aman developed a routine. He sat at a proper table, kept his phone in another room, and downloaded the recorded lectures at night, when the network was faster. He also formed a small study group with three classmates on a video call every Saturday. By the end of the semester, his marks had actually improved.",
    glossary: {
      semester: { en: 'one half of a college year', hi: 'सत्र, सेमेस्टर' },
      attend: { en: 'be present at', hi: 'में भाग लेना, हाज़िर होना' },
      however: { en: 'but', hi: 'लेकिन, फिर भी' },
      unreliable: { en: 'cannot be trusted to work well', hi: 'भरोसे लायक नहीं' },
      froze: { en: 'stopped moving suddenly', hi: 'अटक गया' },
      explanation: { en: 'words that make something clear', hi: 'व्याख्या, समझाना' },
      concentrate: { en: 'give all your attention', hi: 'ध्यान लगाना' },
      developed: { en: 'slowly made or built', hi: 'विकसित किया, बनाया' },
      routine: { en: 'a fixed way of doing things daily', hi: 'दिनचर्या' },
      proper: { en: 'right and suitable', hi: 'ठीक, उचित' },
      recorded: { en: 'saved to watch later', hi: 'रिकॉर्ड किए हुए' },
      improved: { en: 'became better', hi: 'सुधर गए' },
    },
    questions: [
      { q: 'What was the problem with the internet in Aman\'s town?', options: ['It was too expensive', 'It was unreliable', 'There was no internet at all', 'It was too fast'], answer: 1 },
      { q: 'Why was it hard for Aman to concentrate?', options: ['He was ill', 'His teacher was boring', 'He had no laptop', 'His cousins played loudly nearby'], answer: 3 },
      { q: 'When did Aman download the recorded lectures?', options: ['At night', 'In the morning', 'During class', 'On Sundays only'], answer: 0 },
    ],
  },
  {
    id: 'b1-salary', level: 'B1',
    title: { en: 'The First Salary', hi: 'पहली तनख़्वाह' },
    text: 'Pooja got her first salary last month after joining an office in Pune as a junior accountant. When the message from the bank arrived on her phone, she read the amount three times. It was not a huge sum, but it felt enormous because she had earned it herself. Her first plan was to buy expensive gifts for everyone. Then she sat down and made a budget. She sent a part of the money home to her parents, who had supported her education for years. She paid her rent and kept some for daily needs. She also opened a recurring deposit, so that a small amount would be saved automatically every month. Finally, she took her roommates out for a simple dinner. Pooja realised that managing money wisely gave her more happiness than spending it all at once.',
    glossary: {
      salary: { en: 'money paid every month for work', hi: 'वेतन, तनख़्वाह' },
      junior: { en: 'lower in position, new', hi: 'कनिष्ठ, जूनियर' },
      accountant: { en: 'a person who keeps money records', hi: 'लेखाकार, अकाउंटेंट' },
      enormous: { en: 'very big', hi: 'बहुत बड़ा' },
      earned: { en: 'got by working', hi: 'कमाया' },
      expensive: { en: 'costing a lot of money', hi: 'महँगा' },
      budget: { en: 'a plan for spending money', hi: 'बजट, ख़र्च की योजना' },
      supported: { en: 'helped, mainly with money', hi: 'सहारा दिया' },
      recurring: { en: 'happening again and again', hi: 'आवर्ती, बार-बार होने वाला' },
      deposit: { en: 'money put into a bank', hi: 'जमा राशि' },
      automatically: { en: 'by itself, without doing it each time', hi: 'अपने-आप' },
      realised: { en: 'understood clearly', hi: 'समझ गई, एहसास हुआ' },
    },
    questions: [
      { q: 'Who did Pooja send part of her salary to?', options: ['Her roommates', 'Her parents', 'Her manager', 'Her teacher'], answer: 1 },
      { q: 'Why did Pooja open a recurring deposit?', options: ['To buy gifts', 'To pay her rent', 'To save a small amount every month', 'To get a loan'], answer: 2 },
      { q: 'What gave Pooja more happiness?', options: ['Managing money wisely', 'Spending it all at once', 'Buying expensive gifts', 'Taking a long holiday'], answer: 0 },
    ],
  },
  {
    id: 'b1-team', level: 'B1',
    title: { en: 'The Team Project', hi: 'टीम प्रोजेक्ट' },
    text: "In the final year of engineering, Vikram's class was divided into teams of four for a major project. His team decided to build a simple mobile app that would help farmers check local crop prices. At first, everything went wrong. Two members wanted to do all the coding, and nobody wanted to write the report. Meetings turned into arguments, and the deadline was getting closer. Then their guide, a calm professor, suggested that each person should choose one clear responsibility. Vikram took charge of testing, Fatima handled the design, and the others divided the coding and the report. They also agreed to meet for fifteen minutes every evening to share progress. Two days before the deadline, the app was ready. During the presentation, the examiners praised not only the app but also how well the team worked together.",
    glossary: {
      divided: { en: 'split into parts', hi: 'बाँटा गया' },
      major: { en: 'big and important', hi: 'बड़ा, प्रमुख' },
      crop: { en: 'plants grown by farmers, like wheat', hi: 'फ़सल' },
      prices: { en: 'how much things cost', hi: 'दाम, क़ीमतें' },
      arguments: { en: 'angry talks where people disagree', hi: 'बहस, झगड़े' },
      deadline: { en: 'the last date to finish work', hi: 'अंतिम तारीख़' },
      suggested: { en: 'gave an idea', hi: 'सुझाव दिया' },
      responsibility: { en: 'a duty or job you must do', hi: 'ज़िम्मेदारी' },
      charge: { en: 'control of a task', hi: 'ज़िम्मा, कार्यभार' },
      progress: { en: 'how much work is done', hi: 'प्रगति' },
      presentation: { en: 'showing your work to others', hi: 'प्रस्तुति' },
      praised: { en: 'said good things about', hi: 'तारीफ़ की' },
    },
    questions: [
      { q: 'What did the team\'s app help farmers do?', options: ['Sell their land', 'Buy seeds', 'Check local crop prices', 'Get loans'], answer: 2 },
      { q: 'What did the professor suggest?', options: ['Each person should choose one clear responsibility', 'They should stop the project', 'Vikram should do all the work', 'They should change teams'], answer: 0 },
      { q: 'What was Vikram\'s job in the team?', options: ['Design', 'Testing', 'Writing the report', 'Coding'], answer: 1 },
    ],
  },
  {
    id: 'b1-traffic', level: 'B1',
    title: { en: 'Stuck in Traffic', hi: 'ट्रैफ़िक में फँसे' },
    text: "Anyone who lives in a big Indian city knows that traffic can eat up hours of the day. Every morning, Sunil leaves home at eight to reach his office by ten, even though it is only twelve kilometres away. The roads are crowded with buses, cars, autos and two-wheelers, and horns blow constantly. Sometimes a single broken-down truck blocks an entire junction for half an hour. Sunil used to arrive at work tired and irritated. Last year, a metro line opened near his home. Now he walks ten minutes to the station and reaches the office in forty minutes. He uses the travel time to listen to English podcasts and read the news. He believes that better public transport, not wider roads, is the real solution to the city's traffic problem.",
    glossary: {
      crowded: { en: 'full of people or things', hi: 'भीड़-भरा' },
      constantly: { en: 'all the time', hi: 'लगातार' },
      single: { en: 'only one', hi: 'एक अकेला' },
      blocks: { en: 'stops things from moving', hi: 'रोक देता है' },
      entire: { en: 'whole', hi: 'पूरा' },
      junction: { en: 'a place where roads meet', hi: 'चौराहा' },
      irritated: { en: 'a little angry', hi: 'चिढ़ा हुआ' },
      metro: { en: 'a fast city train', hi: 'मेट्रो रेल' },
      podcasts: { en: 'audio shows you can listen to online', hi: 'पॉडकास्ट (ऑडियो कार्यक्रम)' },
      transport: { en: 'ways to travel, like buses and trains', hi: 'परिवहन' },
      wider: { en: 'more wide, broader', hi: 'ज़्यादा चौड़ी' },
      solution: { en: 'the answer to a problem', hi: 'हल, समाधान' },
    },
    questions: [
      { q: 'How far is Sunil\'s office from his home?', options: ['Two kilometres', 'Ten kilometres', 'Twelve kilometres', 'Forty kilometres'], answer: 2 },
      { q: 'How does Sunil travel to work now?', options: ['By metro', 'By car', 'By bus', 'By bicycle'], answer: 0 },
      { q: 'What does Sunil think is the real solution?', options: ['Wider roads', 'Better public transport', 'More cars', 'Leaving home earlier'], answer: 1 },
    ],
  },

  // ---------------- B2 ----------------
  {
    id: 'b2-interview', level: 'B2',
    title: { en: 'Interview Day', hi: 'इंटरव्यू का दिन' },
    text: "Arjun's alarm rang at five-thirty, although he had hardly slept. Today was his first face-to-face interview, for the post of trainee analyst at a mid-sized software company. He had prepared thoroughly: he had researched the company, rehearsed answers aloud in front of the mirror, and ironed his only formal shirt the night before. Still, as he waited in the reception area with six other candidates, his palms were sweating. The first round was a written aptitude test, which went better than he expected. In the second round, a panel of two managers asked him about his final-year project and why he wanted the job. When one of them asked about his biggest weakness, Arjun paused. Instead of giving a rehearsed answer, he admitted honestly that he sometimes hesitated to speak in large meetings, and explained that he had joined a public-speaking club to overcome it. The interviewers exchanged a glance and nodded. As he left the building, Arjun realised that the interview had felt less like an examination and more like a conversation. Whatever the result, he knew he had represented himself genuinely.",
    glossary: {
      hardly: { en: 'almost not', hi: 'मुश्किल से' },
      trainee: { en: 'a person learning a job', hi: 'प्रशिक्षु' },
      thoroughly: { en: 'completely and carefully', hi: 'पूरी तरह, अच्छी तरह' },
      rehearsed: { en: 'practised before', hi: 'पहले से अभ्यास किया' },
      formal: { en: 'suitable for serious occasions', hi: 'औपचारिक' },
      candidates: { en: 'people trying to get a job', hi: 'उम्मीदवार' },
      aptitude: { en: 'natural ability to do something', hi: 'योग्यता, अभिरुचि' },
      panel: { en: 'a group of people who judge', hi: 'पैनल, निर्णायक समूह' },
      weakness: { en: 'something you are not good at', hi: 'कमज़ोरी' },
      hesitated: { en: 'paused because of doubt', hi: 'झिझकता था' },
      overcome: { en: 'deal with a problem successfully', hi: 'पार पाना, जीतना' },
      genuinely: { en: 'truly, honestly', hi: 'सच्चे मन से' },
    },
    questions: [
      { q: 'How did Arjun prepare for the interview?', options: ['He did not prepare', 'He researched the company and rehearsed answers', 'He asked a friend to go for him', 'He only slept early'], answer: 1 },
      { q: 'What was the first round?', options: ['A group discussion', 'A phone call', 'A medical test', 'A written aptitude test'], answer: 3 },
      { q: 'How did Arjun answer the question about his weakness?', options: ['Honestly, and said how he is working on it', 'He refused to answer', 'With a memorised answer', 'He changed the topic'], answer: 0 },
    ],
  },
  {
    id: 'b2-hr', level: 'B2',
    title: { en: 'A Call from HR', hi: 'HR का फ़ोन' },
    text: "On a Tuesday afternoon, Riya's phone rang with an unknown number. The caller introduced herself as an HR executive from a logistics firm where Riya had applied a fortnight ago. She wanted to schedule a preliminary interview and asked whether Riya had a few minutes to talk. Riya was standing in a noisy market, so she politely requested a moment, walked to a quieter lane, and then continued. The executive asked about her current location, her expected salary and her notice period. Riya had anticipated the salary question, so she mentioned a range based on industry standards instead of a single figure. When asked if she was comfortable with rotational shifts, she asked a clarifying question about the timings before answering. At the end of the call, the executive confirmed the interview for Friday and promised to send the details by email. Riya immediately wrote down the date, the time and the executive's name. Later, she replied to the email to acknowledge it. She had learned that a professional phone manner, clear answers and a prompt follow-up can create a strong first impression even before the real interview begins.",
    glossary: {
      executive: { en: 'an officer in a company', hi: 'अधिकारी' },
      logistics: { en: 'moving and storing goods', hi: 'माल ढुलाई और भंडारण' },
      fortnight: { en: 'two weeks', hi: 'पंद्रह दिन, पखवाड़ा' },
      preliminary: { en: 'first, coming before the main one', hi: 'प्रारंभिक' },
      politely: { en: 'in a kind, respectful way', hi: 'विनम्रता से' },
      notice: { en: 'time you must work after resigning', hi: 'नोटिस (नौकरी छोड़ने से पहले की अवधि)' },
      anticipated: { en: 'expected and was ready for', hi: 'पहले से अंदाज़ा लगाया' },
      standards: { en: 'usual levels that most follow', hi: 'मानक' },
      rotational: { en: 'changing in turns', hi: 'बारी-बारी से बदलने वाली' },
      clarifying: { en: 'making something clear', hi: 'स्पष्ट करने वाला' },
      acknowledge: { en: 'say that you have received it', hi: 'प्राप्ति की पुष्टि करना' },
      prompt: { en: 'quick, done without delay', hi: 'तुरंत, फ़ौरन' },
    },
    questions: [
      { q: 'Why did Riya walk to a quieter lane?', options: ['She was lost', 'The call dropped', 'The market was noisy', 'She wanted to buy something'], answer: 2 },
      { q: 'How did Riya answer the salary question?', options: ['She gave a range based on industry standards', 'She refused to answer', 'She asked for the highest salary', 'She said any salary is fine'], answer: 0 },
      { q: 'What did Riya do after the call?', options: ['She forgot about it', 'She wrote down the details and replied to the email', 'She called back to cancel', 'She asked a friend to reply'], answer: 1 },
    ],
  },
  {
    id: 'b2-social', level: 'B2',
    title: { en: 'Who Controls Whom?', hi: 'कौन किसे चला रहा है?' },
    text: "For Tanvi, a final-year student, social media began as a harmless way to stay in touch with school friends. Gradually, however, she noticed that she was reaching for her phone the moment she woke up and scrolling late into the night. Short videos and endless updates left her feeling restless, and she often compared her ordinary life with the carefully edited lives of others. Her concentration during lectures suffered, and her exam preparation fell behind. Rather than deleting every app, Tanvi decided to use them more deliberately. She switched off non-essential notifications, set a daily limit of forty-five minutes, and kept her phone outside the bedroom at night. She also started following accounts that shared practical career advice and English lessons, turning her feed into a source of learning. Within a month, she was sleeping better and felt noticeably calmer. Tanvi now believes that social media is neither good nor bad in itself; what matters is whether we control it or allow it to control us. Her advice to juniors is simple: notice how an app makes you feel, and adjust your habits accordingly.",
    glossary: {
      harmless: { en: 'not able to cause any damage', hi: 'हानिरहित' },
      gradually: { en: 'slowly, little by little', hi: 'धीरे-धीरे' },
      scrolling: { en: 'moving up or down a screen', hi: 'स्क्रॉल करना' },
      restless: { en: 'unable to relax or keep still', hi: 'बेचैन' },
      ordinary: { en: 'normal, not special', hi: 'साधारण' },
      edited: { en: 'changed to look better', hi: 'संपादित, बदला हुआ' },
      concentration: { en: 'the ability to focus', hi: 'एकाग्रता' },
      deliberately: { en: 'on purpose, with a plan', hi: 'जान-बूझकर, सोच-समझकर' },
      notifications: { en: 'alerts that appear on your phone', hi: 'सूचनाएँ' },
      noticeably: { en: 'in a way that is easy to see', hi: 'साफ़ तौर पर' },
      juniors: { en: 'younger students', hi: 'जूनियर, छोटे विद्यार्थी' },
      accordingly: { en: 'in a suitable way', hi: 'उसी के अनुसार' },
    },
    questions: [
      { q: 'What problem did Tanvi notice?', options: ['She had no friends online', 'Her phone was broken', 'She did not like videos', 'She was using her phone too much'], answer: 3 },
      { q: 'Which of these did Tanvi NOT do?', options: ['Switch off some notifications', 'Delete every app', 'Set a daily time limit', 'Keep her phone outside the bedroom'], answer: 1 },
      { q: 'What is Tanvi\'s view of social media?', options: ['It is always bad', 'It is always good', 'It depends on whether we control it', 'It is only for students'], answer: 2 },
    ],
  },
  {
    id: 'b2-career', level: 'B2',
    title: { en: 'Choosing a Career', hi: 'करियर का चुनाव' },
    text: "Throughout school, Harsh assumed he would become an engineer, mainly because his father and two cousins were engineers. After clearing the entrance exam, he joined a reputed college, but by the second year he felt increasingly disconnected from his subjects. What genuinely excited him was explaining concepts to juniors; he noticed how their faces lit up when an idea finally made sense. Harsh was torn. Switching paths seemed risky, and he worried about disappointing his family, who had made financial sacrifices for his education. Instead of making an impulsive decision, he spoke to a career counsellor, volunteered to teach at an evening school for underprivileged children, and read about careers in education and training. The experience confirmed his instinct. He completed his degree, since it would still be valuable, and then applied for a teacher-training programme. When he finally discussed his plan with his parents, he presented it calmly, with facts and a clear timeline. His father was initially hesitant but eventually appreciated his son's maturity. Harsh's story shows that a good career choice is not about following others; it is about understanding yourself and planning carefully.",
    glossary: {
      assumed: { en: 'believed without checking', hi: 'मान लिया था' },
      reputed: { en: 'well known and respected', hi: 'प्रतिष्ठित' },
      disconnected: { en: 'not feeling connected or interested', hi: 'कटा हुआ, जुड़ाव न होना' },
      concepts: { en: 'ideas', hi: 'अवधारणाएँ' },
      torn: { en: 'unable to choose between two things', hi: 'दुविधा में' },
      risky: { en: 'possibly dangerous or harmful', hi: 'जोखिम भरा' },
      sacrifices: { en: 'giving up things for others', hi: 'त्याग' },
      impulsive: { en: 'done quickly without thinking', hi: 'बिना सोचे-समझे' },
      counsellor: { en: 'a person who gives advice', hi: 'सलाहकार, काउंसलर' },
      underprivileged: { en: 'having less money and chances', hi: 'वंचित' },
      instinct: { en: 'a natural feeling about what is right', hi: 'सहज भावना, अंतर्मन' },
      maturity: { en: 'thinking like a grown-up', hi: 'परिपक्वता, समझदारी' },
    },
    questions: [
      { q: 'Why did Harsh first plan to become an engineer?', options: ['He loved machines', 'His teacher told him to', 'His father and cousins were engineers', 'It was the easiest course'], answer: 2 },
      { q: 'What genuinely excited Harsh?', options: ['Explaining concepts to juniors', 'Playing cricket', 'Writing code', 'Travelling abroad'], answer: 0 },
      { q: 'What did Harsh do before making his decision?', options: ['He left college immediately', 'He let his cousins decide', 'He did nothing', 'He met a counsellor and volunteered to teach'], answer: 3 },
    ],
  },
];

const BY_ID = new Map(READINGS.map((r) => [r.id, r]));
export const readingById = (id: string | undefined | null): Reading | undefined => (id ? BY_ID.get(id) : undefined);

/** Words of a passage, for the reader: letters with inner apostrophes/hyphens (so "grandmother's" stays one token). */
export const WORD_RE = /[A-Za-z]+(?:['’-][A-Za-z]+)*/g;
