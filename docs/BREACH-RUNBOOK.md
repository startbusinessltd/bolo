# Bolo — Data Leak (Breach) Plan

Agar users ka data galat haathon mein chala jaaye, ya ho sakta hai chala gaya ho, to ye plan follow karo.
Ye plan India ke DPDP Act 2023 aur DPDP Rules 2025 (Rule 7) ke hisaab se hai. Final check lawyer se karwana.

**Sabse zaroori baat:** user ko aur Data Protection Board ko **bina deri** batana hai. Board ko poori report **72 ghante** ke andar deni hai.

---

## 1. Breach kya hota hai

Koi bhi aisi ghatna jisme personal data:

- bina permission ke dekha, copy, badla ya delete hua
- galti se kisi aur ko bhej diya gaya
- kho gaya (server, backup, laptop, phone)
- ya band ho gaya aur wapas nahi mil raha

**Example:**
- Server hack ho gaya.
- `data/` folder ya backup file leak ho gayi.
- Admin key leak ho gayi.
- `.env` (keys) GitHub par chala gaya.
- Kisi staff ne users ki list bahar bhej di.
- AI provider (Groq) ne bataya ki unke yahan leak hua.

**Shak ho to breach maan ke chalo.** Baad mein "breach nahi tha" likhna aasaan hai. Deri karna kanoon ke against hai.

---

## 2. Team (pehle se naam bhar ke rakho)

| Kaam | Kaun | Phone / Email |
| --- | --- | --- |
| Incident lead (faisla lene wala) | Owner | |
| Tech lead (server band/theek karna) | | |
| Grievance officer (users se baat) | `GRIEVANCE_OFFICER_NAME` | `GRIEVANCE_EMAIL` |
| Lawyer | | |
| Hosting company support | | |

---

## 3. Pehla 1 ghanta — rokna (contain)

1. **Note banao.** Kya hua, kab pata chala, kisne bataya. Har kaam ka time likhte jao (section 7 ka log).
2. **Raasta band karo.**
   - Leak hui key turant badlo:
     - `ADMIN_KEY`
     - `GROQ_API_KEY` / `OPENROUTER_API_KEY` / `OPENAI_API_KEY`
     - `FAST2SMS_API_KEY`
     - MySQL password
     - Play service account
   - Sabko logout karna ho to `AUTH_SECRET` badlo.
     - Isse saare login tokens bekaar ho jaate hain.
     - **Pehle check karo ki `BILLING_SALT` set hai.** Warna purchases ka account-link toot jaayega.
   - Hack chal raha ho to server ko maintenance mode mein daalo, ya internet se hata do.
3. **Saboot bachao.** Server logs, `data/` ka copy aur backup files ek safe jagah copy karo.
   - Kuch bhi delete mat karo.
   - Logs: `data/` ke andar audit log, crash log aur sign-in log.
4. **Kitna data gaya, andaza lagao.**
   - Kaunsi files ya tables?
   - Kitne users?
   - Kya-kya: mobile number, naam, age, transcripts, AI memory?
   - Kya 18 se kam umar ke users bhi hain?

---

## 4. Board ko batana (bina deri, phir 72 ghante mein poori report)

**Pehli suchna (jitni jaldi ho sake)**, jo pata hai utna:

- breach kya hai, aur kab aur kaise hua
- kitna data aur kitne log (andaza)
- data kis tarah ka hai
- users par kya asar ho sakta hai

**72 ghante ke andar detailed report:**

- poori jaankari: kya, kab, kaise, kitna
- kya kaaran tha
- abhi tak kya kiya, aur aage kya karenge taaki dobara na ho
- jisne breach kiya, agar pata ho
- users ko kab aur kaise bataya, uska saboot
- Board ki website par diya gaya tarika use karo (Data Protection Board of India).
- Board aur time maang sakta hai, lekin uske liye likh ke request karni hogi.

---

## 5. Users ko batana (bina deri)

Har affected user ko seedha batana hai: SMS, app notification ya email.
Message simple bhasha mein ho, English + Hindi dono mein, aur usme ye sab ho:

- kya hua (breach ki jaankari)
- kab hua
- kaunsa data gaya
- unpar kya asar ho sakta hai
- humne kya kiya
- user khud kya kare (safety steps)
- sawaal ke liye kisse baat karein (grievance officer)

### Message template (Hindi)

> Namaste. Bolo app mein [tareekh] ko ek suraksha ghatna hui, jisme aapka [mobile number / naam / lesson ki baatein] shayad kisi anjaan vyakti tak pahunch gaya.
> Humne turant [kya kiya, jaise: server band kiya, keys badli, sab logout kiya].
> Aap ye karein: [koi OTP ya call jo Bolo ke naam se aaye, usse savdhaan rahein. Bolo kabhi OTP nahi maangta.]
> Sawaal ya shikayat: app mein Help > Shikayat, ya [GRIEVANCE_EMAIL].
> Aap Data Protection Board of India mein bhi shikayat kar sakte hain.
> — Team Bolo

### Message template (English)

> Hello. On [date] Bolo had a security incident in which your [mobile number / name / lesson transcripts] may have been accessed by someone unauthorised.
> We immediately [what we did].
> Please: [be careful of calls or messages claiming to be Bolo. Bolo never asks for your OTP.]
> Questions or complaints: in the app, Help > Grievance, or [GRIEVANCE_EMAIL].
> You may also complain to the Data Protection Board of India.
> — Team Bolo

### Agar 18 se kam umar ke users affected hain

Unke parent ke number par bhi message bhejo.

---

## 6. Theek karna aur seekhna (pehle 2 hafte)

1. Kaaran dhoondh ke theek karo: patch, password, permission.
2. Agar processor ki galti thi (Groq, Fast2SMS, hosting), to unse likhit report maango.
3. Ek "post-mortem" likho:
   - kya hua
   - kyun hua
   - kya badla
   - aage kaise rokenge
4. Ye plan update karo.

---

## 7. Incident log (har breach ke liye ek copy)

| Time (IST) | Kya hua / kya kiya | Kisne |
| --- | --- | --- |
| | Breach ka pata chala | |
| | Keys badli / server band | |
| | Board ko pehli suchna | |
| | Users ko message | |
| | Board ko 72 ghante wali report | |

**Ye log aur saare saboot kam se kam 1 saal rakho.**

---

## 8. Pehle se taiyaari (abhi karo)

- [ ] Section 2 ki team table bharo.
- [ ] Server `.env` mein `GRIEVANCE_OFFICER_NAME` aur `GRIEVANCE_EMAIL` daalo.
- [ ] `BILLING_SALT` set karo, taaki zaroorat padne par `AUTH_SECRET` badal sako.
- [ ] Backups ko encryption ke saath chalao (backup key set karo).
- [ ] Saal mein ek baar is plan ki practice (mock drill) karo.
- [ ] Har processor (Groq, OpenRouter, Fast2SMS, hosting) ka security contact likh ke rakho.
