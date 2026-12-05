// B7 server checks: Learning Studio progress (`studio`) is kept in the cloud document, cleaned, and comes back on sign-in.
// Start your own API first:  PORT=8899 DATA_DIR=<fresh folder> AUTH_REQUIRED=true node server/index.js   (dev mode: the OTP code comes back)
// Then: node qa/v10-studio-sync.mjs
const B=(process.env.BOLO_URL||'http://127.0.0.1:8899').replace(/\/$/,''); let ok=0, bad=0; const c=(n,v,x)=>{ if(v){ok++;console.log('PASS',n);} else {bad++;console.log('FAIL',n,x??'');} };
const j=(r)=>r.json(); const J={'Content-Type':'application/json'};
const s=await fetch(B+'/api/auth/otp/send',{method:'POST',headers:J,body:JSON.stringify({mobile:'9000088802'})}).then(j);
const v=await fetch(B+'/api/auth/otp/verify',{method:'POST',headers:J,body:JSON.stringify({mobile:'9000088802',code:s.devCode,...(s.sid?{sid:s.sid}:{})})}).then(j);
const H={Authorization:`Bearer ${v.token}`,...J};
let d=await fetch(B+'/api/me/data',{headers:H}).then(j);
const studio={grammar:{'be-verb':87.6,'x\u0001':5,bad:'9'},path:{'a2-01:test':150,'a2-01:practice':-3},evil:{a:1},dictionary:{['w'.repeat(61)]:100,"don't":100}};
let r=await fetch(B+'/api/me/data',{method:'PUT',headers:H,body:JSON.stringify({baseRev:d.rev||0,data:{onboarded:true,studio}})});
c('save with studio works', r.status===200, r.status);
d=await fetch(B+'/api/me/data',{headers:H}).then(j);
const st=d.data?.studio||{};
c('scores come back rounded', st.grammar?.['be-verb']===88, st);
c('scores kept within 0-100', st.path?.['a2-01:test']===100 && st.path?.['a2-01:practice']===0, st.path);
c('unknown lab dropped', !('evil' in st), st);
c('bad item ids and non-numbers dropped', !('x\u0001' in (st.grammar||{})) && !('bad' in (st.grammar||{})) && Object.keys(st.dictionary||{}).join()==="don't", st);
const many=Object.fromEntries(Array.from({length:350},(_,i)=>[`w${i}`,50]));
r=await fetch(B+'/api/me/data',{method:'PUT',headers:H,body:JSON.stringify({baseRev:d.rev,data:{onboarded:true,studio:{dictionary:many}}})});
d=await fetch(B+'/api/me/data',{headers:H}).then(j);
const keys=Object.keys(d.data?.studio?.dictionary||{});
c('at most 300 items per lab, newest kept', keys.length===300 && keys[0]==='w50' && keys.at(-1)==='w349', [keys.length,keys[0],keys.at(-1)]);
r=await fetch(B+'/api/me/data',{method:'PUT',headers:H,body:JSON.stringify({baseRev:d.rev,data:{onboarded:true,studio:[1,2]}})});
d=await fetch(B+'/api/me/data',{headers:H}).then(j);
c('a list instead of an object is not kept', r.status===200 && d.data?.studio===undefined, d.data);
await fetch(B+'/api/account',{method:'DELETE',headers:H}).catch(()=>{});
console.log(`${ok} passed, ${bad} failed`);
