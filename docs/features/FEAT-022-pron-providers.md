# FEAT-022: options for per-sound pronunciation scoring (owner decision)

Status: **designed, switched off** (`PRON_PROVIDER` empty = off). Nothing has been signed up for or paid for. Code: `app/server/pron/index.js`.

## What we have without any provider (Step 1, on now)

- The speech service (Whisper on Groq) tells us how sure it was about what it heard. We compare that with the sentence the learner was asked to say.
- Every word is green (clear), amber (heard but not clearly, also when the text matched) or red (wrong or missing).
- Cost: nothing extra. The same speech-to-text call, with `verbose_json`.
- Limit: Groq gives sureness per *segment*, not per word or sound. So it cannot say "your v sounded like w". It can only say "this word was not clear".

## What a provider adds (Step 2)

A per-*sound* score, so the app can say "v in *very* sounded like w" and show the right tip. Our tip table already covers the usual Indian-English pairs: v/w, z/j, zh/j, th/t, th/d, sh/s and a/e.

| Option | Indian English | Per-sound scores | Price (check before signing) | Notes |
|---|---|---|---|---|
| **Azure AI Speech: pronunciation assessment** | `en-IN` locale exists | Yes (phoneme, word, sentence; also fluency/completeness) | Not on Azure's India price page (they say contact sales). Community posts say about **US$1-1.3 per audio hour** on top of standard speech-to-text. There is a free tier of a few hours a month. | Needs WAV/OGG audio: the server must have **ffmpeg** to convert the app's WebM (`PRON_FFMPEG`). Keys: `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` (e.g. centralindia, so the data stays in India). |
| **Speechace API** | Has dialect settings. Whether `en-in` is offered on our plan is **unverified**: ask them. | Yes (phoneme, syllable, word) | Not published. Third-party listings mention plans from about **US$40/month**, used as credit, with overage per 15-second unit. There is a free trial. | Takes WebM directly. Key: `SPEECHACE_KEY`. |
| **Self-hosted (wav2vec2 / MFA-style phoneme alignment)** | Needs our own tuning on Indian speakers | Yes, after work | Server/GPU cost only, no per-minute fee | About 2-4 weeks of ML work. A good later step if usage grows. |

Rough monthly cost example: 1,000 active learners × 5 minutes of scored speaking per day ≈ 2,500 audio hours a month. At about $1.2 per hour that is roughly **$3,000 per month on Azure**. So per-sound scoring should be limited, for example to lesson "say" steps and the Pronunciation Challenge only, not every talk.

## Recommendation

1. Keep Step 1 (free) as the default for everyone.
2. If you want per-sound tips, try the **Azure free tier** with `en-IN` on lesson say steps only, for 2 weeks.
3. Compare it with what learners and teachers say before paying.

Data rule: send audio only for the target sentence. Do not keep audio. Tell the learner in Privacy that a speech partner scores the sound.

## How to switch on (after the owner says yes)

1. Add these to the server's environment (never in code):
   - `PRON_PROVIDER=azure` (or `speechace`)
   - the provider's key
   - for Azure: `AZURE_SPEECH_REGION`, and install ffmpeg
2. Restart the server. Only English targets are sent.
3. If the provider fails, the learner still gets the Step 1 colours.

Sources (checked 2026-12-04):
- [Azure Speech pricing](https://azure.microsoft.com/en-in/pricing/details/cognitive-services/speech-services)
- [Microsoft Q&A on pronunciation assessment pricing](https://learn.microsoft.com/en-us/answers/questions/5608069/pricing-and-usage-of-pronunciation-assessment-feat)
- [Speechace FAQ](https://api-docs.speechace.com/other-resources/faqs)
- [Fitgap listing for Speechace](https://us.fitgap.com/products/speechace-api)
