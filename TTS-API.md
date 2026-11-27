# Mithi TTS API

Base URL: `https://tts.bsoft.ltd`

## Auth
Har request mein API key bhejni hai, in dono mein se kisi ek header mein:

```
Authorization: Bearer <API_KEY>
X-API-Key: <API_KEY>
```

Key server-side rakhiye (backend `.env` mein). APK ke andar key mat daaliye: APK kholkar key nikali ja sakti hai. App → aapka server → Mithi.

## Endpoints

| Method | Path | Kaam | Text limit |
|---|---|---|---|
| GET | `/v1/voices` | Voices + languages ki list | – |
| POST | `/v1/tts` | Text → WAV (general API) | 2000 chars |
| GET | `/api/info` | Voices, languages, sample rate, clones map | – |
| POST | `/speak` | Text → WAV (chhote pieces, app/chat ke liye) | 600 chars |

### GET /v1/voices
```json
{"voices":["satvik","charvi","ahana","vaidehi","malini","jahnavi","anirban","nakul","vasant","siddhant"],
 "langs":["hi","en","bn","gu","kn","ml","mr","or","pa","ta","te"]}
```

### POST /v1/tts
Request (JSON, UTF-8):
```json
{"text": "Namaste, aap kaise hain?", "voice": "satvik", "lang": "hi"}
```
- `voice` default `charvi`, `lang` default `hi`.
- Response: `audio/wav` (PCM 16-bit, mono, 24000 Hz).
- Headers: `X-Gen-Seconds` (banane mein laga time), `X-Audio-Seconds` (audio ki length).

### GET /api/info
```json
{"voices":[...],"langs":[...],"sample_rate":24000,"device":"cpu","threads":6,"clones":{}}
```
`clones` sirf clone-allowed key par bhara hota hai (naam → base voice).

### POST /speak
Body `/v1/tts` jaisa hi. Response `audio/wav`, headers `X-Synth-Ms` aur `X-Audio-Ms` (milliseconds).
Lambe text ko sentence-wise todkar bhejiye: pehla piece jaldi bajega.

## Languages
`hi` Hindi, `en` English, `bn` Bengali, `gu` Gujarati, `kn` Kannada, `ml` Malayalam, `mr` Marathi, `or` Odia,
`pa` Punjabi, `ta` Tamil, `te` Telugu.

## Errors
| Code | Matlab |
|---|---|
| 400 | Text khali / bahut lamba / unknown voice ya lang / text mein us bhasha ke shabd nahi |
| 401 | Key nahi di ya galat key |
| 403 | Ye voice is key ke liye allowed nahi (cloned voices) |
| 429 | Rate limit cross (per key, per minute) |
| 502/530 | Server PC band ya internet down: thodi der baad retry kijiye |

## Examples

curl:
```bash
curl -X POST https://tts.bsoft.ltd/v1/tts -H "Authorization: Bearer $MITHI_KEY" -H "Content-Type: application/json" -d '{"text":"Namaste","voice":"satvik","lang":"hi"}' -o out.wav
```

Node.js (18+):
```js
const r = await fetch('https://tts.bsoft.ltd/v1/tts', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.MITHI_KEY}` },
  body: JSON.stringify({ text: 'Namaste', voice: 'satvik', lang: 'hi' }),
  signal: AbortSignal.timeout(30000),
});
if (!r.ok) throw new Error(`tts ${r.status}: ${await r.text()}`);
const wav = Buffer.from(await r.arrayBuffer());   // save, cache, or send to the app
```

Python:
```python
import os, requests
r = requests.post("https://tts.bsoft.ltd/v1/tts",
                  headers={"Authorization": f"Bearer {os.environ['MITHI_KEY']}"},
                  json={"text": "Namaste", "voice": "satvik", "lang": "hi"}, timeout=30)
r.raise_for_status()
open("out.wav", "wb").write(r.content)
```

## Tips
- Server ek waqt mein ek hi awaaz banata hai; baaki requests line mein lagti hain. Same text ka audio apne server par cache kijiye.
- Ek chhota sentence (~2-3 s audio) lagbhag 1-1.5 s mein banta hai.
- Ye server ek PC par chalta hai: PC band ho toh 502/530 aayega, isliye timeout + retry/fallback rakhiye.
