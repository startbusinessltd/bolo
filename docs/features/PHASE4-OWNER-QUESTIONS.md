# Phase 4 (growth and revenue): questions for the owner

Each question has my recommended answer. Items 1-3 are already built with the recommended answer (you can change it later); items 4-6 wait for your answers before any building starts.

## Built with the recommended answer (change any time)
| # | Feature | Question | Recommended (built) |
|---|---|---|---|
| A1 | Certificate (FEAT-030) | Put the learner's name on the certificate image? | Yes on the image; never on the public check page |
| A2 | Certificate | Public check page `bolo.bsoft.ltd/c/<ID>`? | Yes: level, score, language, date only; hidden from Google |
| A3 | Certificate | Disclaimer wording | "Practice level from a short AI speaking check. Not an official exam or CEFR certificate." (lawyer to confirm) |
| A4 | Tracks (FEAT-031) | Use the word "IELTS"? | Only to describe practice ("IELTS speaking mock") with "not linked to IELTS"; lawyer before ads/Play text |
| A5 | Tracks | Free or Pro? | Free until FEAT-006/033 decide; later 1 free mock a week |
| A6 | Friends (FEAT-032) | Can 13-17 learners have friends? | Only with parent consent, only other consented teens and their own consenting parent |
| A7 | Friends | Reward for a finished weekly quest? | None for now; next: +1 streak freeze each |
| A8 | All three | Turn them on in production? | Each has a switch, default off: `CERTS=1`, `TRACKS=1`, `FRIENDS=1` in the server `.env` |
| A9 | Friends/Certificate | Links on your domain | nginx must pass `/c/` and `/f/` to the API; for one-tap app opening, publish `/.well-known/assetlinks.json` with the release key fingerprint |

## Waiting for your answer (nothing built)
| # | Feature | Question | Recommended |
|---|---|---|---|
| B1 | Pricing (FEAT-033) | Prices? | Test Pro Rs 199/month, Rs 1,499/year; Family (4) Rs 299/month, Rs 2,199/year; 7-day trial on yearly. Decide after 4 weeks of cost data |
| B2 | Pricing | Payment route? | Google Play Billing only (UPI + UPI autopay inside Play); Razorpay later |
| B3 | Pricing | Family size? | 4 seats incl. payer; teens only with their consenting parent as payer |
| B4 | Pricing | Free tier? | 15 voice minutes a week, games free, 1 certificate a month, 1 IELTS mock a week |
| B5 | Pricing | GST + Play merchant account for BSoft Digital Pvt Ltd? | Accountant task, needed before charging |
| B6 | Parent view (FEAT-034) | What can a parent see? | Minutes, streak, level, tracks, words. Never conversations |
| B7 | Parent view | Weekly report channel? | In-app only (free). SMS/WhatsApp cost money per message: needs your yes |
| B8 | Parent view | Parent can withdraw consent in the app? | Yes |
| B9 | Languages (FEAT-035) | Order? | Marathi, Bengali, then Tamil, Telugu |
| B10 | Languages | Paid native reviewers? | Yes, one per language (about 1,000 short lines each); needs budget |
| B11 | Languages | AI draft (small paid AI use)? | Yes |
| B12 | Tracks | Pay an IELTS-trained teacher to mark 30 mocks to calibrate the band? | Yes before marketing the band |
