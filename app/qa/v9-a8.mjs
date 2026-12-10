// A8 server checks: the "Kai remembers me" switch and the one-time "Download my data" link.
// Start your own API first:  PORT=8899 DATA_DIR=<fresh folder> AUTH_REQUIRED=true node server/index.js   (dev mode: the OTP code comes back)
// Then: node qa/v9-a8.mjs
const B=(process.env.BOLO_URL||'http://127.0.0.1:8899').replace(/\/$/,''); let ok=0, bad=0; const c=(n,v,x)=>{ if(v){ok++;console.log('PASS',n);} else {bad++;console.log('FAIL',n,x??'');} };
const j=(r)=>r.json();
const s=await fetch(B+'/api/auth/otp/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mobile:'9000088801'})}).then(j);
const v=await fetch(B+'/api/auth/otp/verify',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mobile:'9000088801',code:s.devCode,...(s.sid?{sid:s.sid}:{})})}).then(j);
const H={Authorization:`Bearer ${v.token}`,'Content-Type':'application/json'};
// DPDP opt-in: memory starts OFF for an account that did not tick "Remember things about me"; the switch on is the consent
let m=await fetch(B+'/api/memory',{headers:H}).then(j); c('memory starts off (no consent yet)', m.off===true, m);
const r0=await fetch(B+'/api/memory/switch',{method:'POST',headers:H,body:JSON.stringify({on:true})}).then(j); c('switch on (gives consent)', r0.off===false, r0);
let r=await fetch(B+'/api/memory/switch',{method:'POST',headers:H,body:JSON.stringify({on:'x'})}); c('bad switch body is 400', r.status===400);
r=await fetch(B+'/api/memory/switch',{method:'POST',headers:H,body:JSON.stringify({on:false})}).then(j); c('switch off answers off', r.off===true, r);
m=await fetch(B+'/api/memory',{headers:H}).then(j); c('memory reads off and empty', m.off===true && m.facts.length===0, m);
r=await fetch(B+'/api/memory/switch',{method:'POST',headers:H,body:JSON.stringify({on:true})}).then(j); c('switch on again', r.off===false, r);
r=await fetch(B+'/api/account/export-link',{method:'POST',headers:H,body:'{}'}); c('export link needs nothing but sign-in', r.status===200); const {path}=await r.json();
c('link path holds no token', !path.includes(v.token) && /^\/api\/account\/export\/file\/[\w-]{20,}$/.test(path), path);
r=await fetch(B+path); const body=await r.json().catch(()=>null); c('link downloads the file', r.status===200 && body?.account && (r.headers.get('content-disposition')||'').includes('bolo-data.json'));
r=await fetch(B+path); c('link works only once', r.status===410);
r=await fetch(B+'/api/account/export/file/nope'); c('unknown link is 410', r.status===410);
r=await fetch(B+'/api/account/export-link',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}); c('export link without sign-in is 401', r.status===401);
console.log(`${ok} passed, ${bad} failed`);
