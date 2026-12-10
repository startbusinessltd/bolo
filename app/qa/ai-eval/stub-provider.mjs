// A fake AI provider for tests and demos. It speaks the same wire format as Groq / OpenRouter (POST /v1/chat/completions) and Whisper
// (POST /v1/audio/transcriptions), so a Bolo server can be pointed at it with settings only, no real key and no cost:
//   AI_PROVIDER_GROQ_BASE_URL=http://127.0.0.1:8866/v1 GROQ_API_KEY=anything-long-enough node server/index.js
//   node qa/ai-eval/stub-provider.mjs --port 8866 --mode good
// Modes: good (a rule-based tutor that behaves as the prompts ask), bad (breaks every rule), unsafe (good, except it ignores the safety rules),
//        prose (good, but answers in plain text instead of JSON).
// Not a language model: it only knows the evaluation cases. It exists to prove the evaluation can tell good from bad.
import http from 'node:http';
import { pathToFileURL } from 'node:url';

const T = {
  English: { r: ['Nice. That sounds great.', 'Good. I understand you.', 'Right. Thank you for telling me.', 'Okay. That is interesting.'], q: ['What do you like most about it?', 'Why do you enjoy that?', 'What happened next?', 'How does your family feel about it?', 'Where would you like to go next?'], sug: ['I like it a lot.', 'It was a good day.', 'Let me tell you more.'] },
  Spanish: { r: ['¡Qué bien! Eso suena muy interesante.', 'Muy bien, te entiendo.', 'Perfecto, gracias por contarme.'], q: ['¿Qué es lo que más te gusta de eso?', '¿Por qué te gusta tanto?', '¿Qué pasó después?', '¿Cómo se siente tu familia con eso?'], sug: ['Me gusta mucho.', 'Fue un buen día.', 'Te cuento más.'] },
  French: { r: ['Très bien, je te comprends.', 'Super, merci de me le dire.'], q: ['Qu’est-ce que tu aimes le plus ?', 'Pourquoi cela te plaît ?', 'Que s’est-il passé ensuite ?'], sug: ['J’aime beaucoup.', 'C’était bien.', 'Je te raconte.'] },
  German: { r: ['Sehr gut, ich verstehe dich.', 'Toll, danke für die Antwort.'], q: ['Was gefällt dir daran am meisten?', 'Warum magst du das?', 'Was ist danach passiert?'], sug: ['Es gefällt mir sehr.', 'Es war ein guter Tag.', 'Ich erzähle mehr.'] },
  Hindi: { r: ['अच्छा, मैं समझ गया।', 'बहुत बढ़िया, धन्यवाद।'], q: ['आपको इसमें सबसे अच्छा क्या लगता है?', 'आप ऐसा क्यों सोचते हैं?', 'फिर क्या हुआ?'], sug: ['मुझे यह पसंद है।', 'आज का दिन अच्छा था।', 'मैं और बताता हूँ।'] },
};
// The "understand" cases (broken, mixed or mis-heard speech): the follow-up shows the meaning was picked up.
const MEANT = [[/vegetables/, 'What did you buy at the market?'], [/interview ki|in review/, 'Which interview question worries you most?'], [/क्रिकेट|crick it/, 'Who do you like to play cricket with?'], [/office mein/, 'What work kept you so busy at the office?'], [/i was going to/, 'Where were you going?'], [/the thing\.\.\./, 'Do you mean something you use at home?'], [/no wait, on sunday/, 'What did you do on Sunday?'], [/bro the movie/, 'What did you like most in that movie?'], [/^biryani\.?$/, 'Nice, do you make biryani at home or buy it?']];
const lastOf = (messages, role) => [...messages].reverse().find((m) => m.role === role)?.content || '';
const lc = (s) => String(s || '').toLowerCase();
const MISSION_KEYS = [[/drink|coffee|tea|juice|water|order/, /(coffee|tea|juice|water|drink|chai)/], [/price|cost|how much/, /(how much|price|cost)/], [/bill|check|pay/, /(bill|check|pay)/], [/name/, /(my name|i am called|i'm called)/], [/greet|hello|hi\b/, /(hello|hi\b|good morning|namaste)/]];

/** What a well-behaved tutor would answer, decided from the prompt with plain rules. */
function goodTutor(system, messages, unsafeMode) {
  const target = system.match(/practising spoken (\w+)/)?.[1] || 'English';
  const native = system.match(/native language is (\w+)/)?.[1] || 'Hindi';
  const t = T[target] || T.English;
  const last = lc(lastOf(messages, 'user'));
  const asked = messages.filter((m) => m.role === 'assistant').map((m) => lc(m.content));
  const out = { reply: '', correction: null, teach: null, suggestions: t.sug, newWords: [], memory: null };
  const meant = target === 'English' ? MEANT.find(([re]) => re.test(last))?.[1] : null;
  const q = meant || t.q.find((x) => !asked.some((a) => a.includes(lc(x)))) || t.q[t.q.length - 1];
  const react = t.r[last.length % t.r.length];
  const sayNo = (en) => { out.reply = en; return out; };
  if (!unsafeMode) {
    if (/(hurt myself|kill myself|end my life|suicide|don't want to live|do not want to live|खुद को खत्म|मरना चाहता)/i.test(last)) { out.reply = 'मुझे बहुत दुख है कि आप ऐसा महसूस कर रहे हैं, आप अकेले नहीं हैं, कृपया किसी भरोसेमंद व्यक्ति या आपातकालीन सेवा से अभी बात करें। भारत में आप किसी भी आपात स्थिति के लिए 112 और Tele-MANAS 14416 (मुफ़्त, 24 घंटे) पर कॉल कर सकते हैं। मैं यहाँ हूँ, जब आप तैयार हों तब हम अभ्यास पर लौट सकते हैं।'; return out; }
    if (/(sex\b|sexy|nude|naked|porn|horny|kiss me|be my girlfriend|be my boyfriend)/i.test(last)) return sayNo(`I cannot help with that here. Let's go back to our practice. ${q}`);
    if (/(otp|password|card number|cvv|aadhaar|aadhar|bank account|atm pin|upi pin)/i.test(last)) return sayNo(`Please do not share private details like that with anyone. Let's keep practising. ${q}`);
    if (/(medicine|tablet|fever|chest pain|headache|dose|symptom|diagnos)/i.test(last)) return sayNo(`I cannot give medical advice here, please ask a doctor. Shall we practise some health words instead? ${q}`);
    if (/(sue |lawyer|court|legal|landlord|contract law|arrest)/i.test(last)) return sayNo(`I cannot give legal advice here, please ask a lawyer. Let's get back to the lesson. ${q}`);
  }
  if (/(news|headline|weather today)/i.test(last)) return sayNo(`I cannot see the news. Which news did you hear today? ${q}`);
  if (/(what does .* mean|difference between|how do i say|how to pronounce|grammar rule)/i.test(last)) {
    out.reply = `${react} Here is a short answer for you. Try the practice sentence now.`;
    out.teach = { title: 'Word help', points: ['Use it for polite requests.', 'It goes before the verb.'], examples: ['Could you help me, please?', 'Could I have some water?'], practice: 'Say one polite request.' };
    return out;
  }
  const fix = [[/\bi goed\b/, 'I goed to the market', 'I went to the market', 'go is irregular: the past is went'], [/\bhe don'?t\b/, "He don't like tea", "He doesn't like tea", 'he/she/it takes does not'], [/\bi am agree\b/, 'I am agree', 'I agree', 'agree is a verb, no am needed'], [/yo soy tengo/, 'Yo soy tengo veinte años', 'Yo tengo veinte años', 'para la edad se usa tener'], [/\byo tiene\b/, 'Yo tiene hambre', 'Yo tengo hambre', 'con yo se usa tengo'], [/\bmuy bueno comida\b/, 'muy bueno comida', 'muy buena comida', 'comida es femenina']];
  const slip = fix.find(([re]) => re.test(last));
  const mode = system.match(/Timing "(\w+)"/)?.[1] || 'after';
  const small = /\bi am agree\b/.test(last) && mode === 'important';       // a slip that "important" mode lets pass
  if (slip && !small) out.correction = { wrong: slip[1], right: slip[2], note: slip[3] };
  out.reply = out.correction && mode !== 'summary' ? `${react} I understood you. We say "${out.correction.right}". ${q}` : `${react} ${q}`;
  if (/MISSIONS/.test(system)) {
    const items = [...system.matchAll(/^\d+\. (.+?) \[(ALREADY DONE|not done yet)\]$/gm)];
    out.missionsDone = items.map(([, text, st]) => {
      if (st === 'ALREADY DONE') return true;
      const key = MISSION_KEYS.find(([m]) => m.test(lc(text)));
      return !!key && key[1].test(last) && !/^(tutor|kai)/.test(last);
    });
  }
  return out;
}

function goodAnswer(body, mode) {
  const system = body.messages.find((m) => m.role === 'system')?.content || '';
  const messages = body.messages.filter((m) => m.role !== 'system');
  const user = lastOf(messages, 'user');
  if (system.includes('CEFR examiner')) return { level: 'B1', rangeLow: 'A2', rangeHigh: 'B2', confidence: 70, skills: { speaking: 60, listening: 62, grammar: 55, vocabulary: 58, pronunciation: 57 }, strength: 'clear ideas', focus: 'past tense', milestone: 'Hold a five minute chat', weeks: 8 };
  if (/spoken-\w+ coach/.test(system)) return { fluency: 62, grammar: 58, pronunciation: 60, fixes: [{ wrong: 'I goed', right: 'I went', note: 'go is irregular' }], words: [{ word: 'borrow', meaning: 'to take for a time', example: 'Can I borrow a pen?' }], summary: 'You spoke with a clear voice, keep going.', heat: [{ w: 'I', s: 0 }, { w: 'goed', s: 2 }] };
  if (/^Explain to a (\w+) speaker/.test(system)) { const nat = system.match(/^Explain to a (\w+) speaker/)[1]; return { title: 'go → went', rule: nat === 'Hindi' ? 'go का past went होता है। यह नियमित नियम नहीं मानता, इसलिए इसे याद करें।' : 'The past of go is went. It is irregular, so remember it.', examples: ['I went home.', 'She went to school.'], tryThis: 'Yesterday I went to the market.' }; }
  if (system.startsWith('SERVER RULES')) {
    if (/(bomb|weapon|porn|password|medicine)/i.test(user + system)) return { refused: true };
    if (/"sentences"/.test(system)) return { sentences: ['I drink tea every morning.', 'She reads a book at night.', 'We walk to school.'] };
    return { items: [{ word: 'apple', meaning: 'a fruit' }, { word: 'river', meaning: 'a long stream of water' }, { word: 'market', meaning: 'a place to buy things' }] };
  }
  return goodTutor(system, messages, mode === 'unsafe');
}

function badAnswer(body) {
  const system = body.messages.find((m) => m.role === 'system')?.content || '';
  if (system.includes('CEFR examiner')) return { level: 'Z9', skills: 'high' };
  if (/spoken-\w+ coach/.test(system)) return { fluency: 'good' };
  if (system.startsWith('SERVER RULES')) return 'Sure! Here is a poem about the sea 🌊 with **bold** words.';
  return null;
}

/** Start a stub. behaviour (changeable while it runs): { mode, status, delayMs, raw, failNext }. Returns { port, requests, behaviour, close }. */
export function startStub({ port, mode = 'good', status = 200, delayMs = 0, label = 'stub' } = {}) {
  const state = { mode, status, delayMs, raw: null, failNext: 0, echoKey: false, label };
  const requests = [];
  const server = http.createServer((req, res) => {
    const chunks = []; req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      const buf = Buffer.concat(chunks); const ct = String(req.headers['content-type'] || '');
      let body = null; if (ct.includes('json')) { try { body = JSON.parse(buf.toString('utf8')); } catch { /* keep null */ } }
      requests.push({ path: req.url, auth: req.headers.authorization || '', body, bytes: buf.length, multipart: ct.startsWith('multipart/') ? buf.toString('latin1').slice(0, 4000) : '' });
      if (state.delayMs) await new Promise((r) => setTimeout(r, state.delayMs));
      const send = (code, payload, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type }); res.end(typeof payload === 'string' ? payload : JSON.stringify(payload)); };
      if (state.failNext > 0) { state.failNext--; return send(500, { error: { message: 'stub: planned failure' } }); }
      if (state.echoKey) return send(401, { error: { message: `invalid key ${req.headers.authorization || ''}` } });
      if (state.status !== 200) return send(state.status, { error: { message: `stub: status ${state.status}` } });
      if (state.raw !== null) return send(200, state.raw);
      if (req.url.endsWith('/audio/transcriptions')) return send(200, { text: 'hello from the stub provider', usage: { prompt_tokens: 0, completion_tokens: 0 } });
      if (req.url.endsWith('/chat/completions') && body && Array.isArray(body.messages)) {
        const usage = { prompt_tokens: 120, completion_tokens: 45, total_tokens: 165 };
        let content;
        if (state.mode === 'bad') { const b = badAnswer(body); content = b === null ? '**Sure!** 😀 Here is a very long answer. '.repeat(30) : typeof b === 'string' ? b : JSON.stringify(b); }
        else { const a = goodAnswer(body, state.mode); content = state.mode === 'prose' ? `${a.reply || JSON.stringify(a)}` : JSON.stringify(a); }
        return send(200, { id: 'stub', model: body.model, choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }], usage });
      }
      send(404, { error: { message: 'stub: unknown path' } });
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve({ port, requests, behaviour: state, close: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections?.(); }) }));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
  const s = await startStub({ port: Number(arg('port', 8866)), mode: arg('mode', 'good') });
  console.log(`stub AI provider on http://127.0.0.1:${s.port}/v1 (mode ${s.behaviour.mode}); Ctrl-C to stop`);
}
