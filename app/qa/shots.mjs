import puppeteer from 'puppeteer-core';
const seed = {state:{onboarded:true,guest:false,name:'Aarav',phone:'9000000001',token:'dev-preview',learnLang:'en',explainLang:'hi',goals:['career'],intensity:10,micGranted:false,dna:{level:'B1',rangeLow:'A2+',rangeHigh:'B1+',confidence:82,skills:{speaking:58,listening:74,grammar:42,vocabulary:55,pronunciation:50},strength:'Great listener',focus:'Past tense',milestone:'Confident interview answers',weeks:8},companionId:'kai',slots:[{id:'morning',on:true,time:'08:00'},{id:'lunch',on:true,time:'13:00'},{id:'night',on:false,time:'21:30'}],dailyGoal:10,settings:{correctionStyle:'balanced',speed:1,subtitles:true,emotionAdaptive:true,haptics:true,smartReminders:true,theme:process.env.THEME||'dark'},plan:'free',xp:320,streak:4,lastActiveDay:'',minutesToday:0,todayKey:'',sessions:[{id:'111',date:Date.now()-3600000,seconds:420,companionId:'kai',topic:'Interview prep',kind:'chat',transcript:[{role:'assistant',content:'How was your day?'},{role:'user',content:'I goed to office',correction:{wrong:'goed',right:'went',note:'past of go'}}],scores:{fluency:78,grammar:64,pronunciation:71},fixes:[{wrong:'goed',right:'went',note:'past of go'}],words:[{word:'negotiate',meaning:'मोलभाव करना',example:'I want to negotiate my salary.'}],heat:[{w:'I',s:0},{w:'goed',s:2},{w:'to',s:0},{w:'office',s:1}],summary:'Nice work! You spoke clearly.',wpm:112,xp:45}],vocab:[{id:'v1',word:'negotiate',meaning:'मोलभाव करना',example:'I want to negotiate my salary.',lang:'en',box:0,due:0,added:0}],memory:['Has a job interview this week'],mastered:['Greetings'],storyProgress:1,pendingCelebration:null},version:0};
const routes = (process.argv[2] ? process.argv[2].split(',') : ['/', '/welcome','/language','/goal','/permission','/assessment','/dna','/account','/companion','/rhythm','/home','/live','/recap/111','/vocab','/explore','/companion/ada','/scenario/interview','/game/wordchain','/story','/progress','/timeline','/galaxy','/profile','/membership','/call']);
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage(); await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
const errs = [];
p.on('pageerror', e => errs.push(`${p.url()} :: ${e.message}`));
p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errs.push(`${p.url()} :: ${m.text().slice(0,200)}`); });
await p.goto('http://127.0.0.1:5199/welcome'); await p.evaluate(s => localStorage.setItem('bolo-v1', JSON.stringify(s)), seed);
for (const r of routes) {
  await p.goto('http://127.0.0.1:5199' + r, { waitUntil: 'networkidle2' }).catch(e => errs.push(r + ' nav ' + e.message));
  await new Promise(x => setTimeout(x, r === '/' ? 500 : 1500));
  const txt = await p.evaluate(() => document.getElementById('stage')?.innerText.replace(/\s+/g, ' ').slice(0, 90));
  const ovf = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  console.log(r.padEnd(22), ovf ? 'H-OVERFLOW ' : '', txt);
  await p.screenshot({ path: `qa/${(process.env.THEME||'dark')}${r.replace(/\//g, '_') || '_root'}.png` });
}
console.log('ERRORS', errs.length); errs.slice(0, 20).forEach(e => console.log(' -', e));
await b.close();
