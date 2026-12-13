# Review sheet: M2 Batch C (9 units)

For the human English educator and the Hindi reviewer. Files are in `app/server/learning/content/units/en/`. All nine have `status: "draft"`. Nothing here is a promise of results; it is practice content.

Units: TRAVELP, WORKSTUDY, STORY, DISCUSS, CLARIFY, ADVICE, LISTENSKILL, PRONUN, OPENCONV.

## How to review (all units)

English educator:
1. Read every `examples[].text`, pattern `explain.en`, listening `script`, `speaking[].prompt`, roleplay `openingLine`. Natural, correct, level-appropriate (A2 rising to B1/B2)?
2. Gap-fill (`gap_fill`): exactly ONE option is correct. The wrong options are meant to be clearly wrong. Flag any sentence where a second option could pass.
3. Listening questions: the answer index matches the script. No question can be answered without hearing the script.
4. `order_words`: the intended sentence is the only natural order (tokens keep their punctuation).
5. Grammar explanations are short, plain and not misleading (for example "Neither of ... knows", "suggest + verb-ing", "no but after although").
6. India-flavoured settings are realistic (UPI, chai, auto, metro, tiffin). No brand names, real people or phone numbers.
7. Tiers: `support` is easier than `core`, `core` easier than `stretch`. Support speaking prompts have usable `frames`.
8. No fluency, guarantee, certificate or exam-result wording anywhere.

Hindi reviewer:
1. Every `meanings.hi`, example `hi`, pattern `explain.hi`, grammar `explain.hi`, title, canDo. Correct, natural everyday Hindi, not word-by-word translation.
2. Gender: examples are mostly written in the masculine form. Where a phrase is said by "me", check if `/सकती` or a neutral form is better.
3. Respect level: `आप` is used in most places. Check the few informal `तुम` forms in STORY.
4. Devanagari spelling, nukta (`ज़`, `फ़`), anusvara, chandrabindu.

## Format notes (please do not "fix" these)

- Every item has exactly 2 examples. Example 1 is used for a gap-fill; example 2 (16 words or fewer) is used for a word-order exercise.
- Item `difficulty` (1 easy, 3 hard) is the tier tag; `taught: true` for all items (OPENCONV has no new vocabulary in the blueprint but day cards need at least 1 new item per lesson day, so its items are marked taught).
- `listen_pick` and `say_it` exercises carry the sentence in a `target` field. The contract does not define a field for the listen_pick sentence; `target` was chosen to match `say_it`. M5/M7 must read it from there.
- Generated exercises per item: support = meaning choice, core = gap-fill, stretch = word order. Grammar, listening and pronunciation exercises (6 or more per tier each) are written by hand.
- `soundTags` and `pronunciationFocus.soundTag` use only `v_w`, `th`, `s_endings` (the keys of `rules.R6.sound_map`).
- Homework and revision items are not part of the unit schema. They live in the day cards (M3) and are built from these items.

## Counts delivered (minimum in brackets, contract 5.1)

| Unit | Words (V) | Phrases (P) | Patterns | Listening | Speaking | Roleplays | Sets |
|---|---|---|---|---|---|---|---|
| TRAVELP | 21 (16) | 16 (12) | 3 (3) | 5 (5) | 8 (6) | 5 (4) | core, sim, settle |
| WORKSTUDY | 25 (24) | 18 (16) | 5 (5) | 6 (6) | 9 (8) | 5 (5) | core, interview1, interview2, workplace, service |
| STORY | 19 (18) | 12 (10) | 4 (4) | 6 (5) | 9 (8) | 5 (4) | sequence, past_continuous, followups |
| DISCUSS | 26 (24) | 22 (20) | 6 (5) | 7 (6) | 12 (10) | 6 (5) | group, present1, present2, debate1, debate2, explain |
| CLARIFY | 13 (12) | 17 (10) | 2 (2) | 4 (4) | 8 (6) | 4 (3) | core |
| ADVICE | 14 (12) | 12 (8) | 3 (3) | 4 (3) | 8 (6) | 4 (3) | core |
| LISTENSKILL | 16 (12) | 13 (10) | 2 (2) | 13 (12) | 9 (6) | 4 (3) | keywords, lab, real |
| PRONUN | 15 (10) | 9 (6) | 4 (2) | 5 (4) | 7 (6) | 3 (2) | clinic, connected (+ 23 minimal pairs, min 20) |
| OPENCONV | 20 (20) | 21 (20) | 0 (0) | 7 (6) | 15 (12) | 9 (6) | open_chat, challenge, mock, final |

Each unit also has 6 or more exercises per tier per skill (vocabulary, grammar, listening, pronunciation) and at least 5 exercise kinds.

## Per-unit checklist and doubts

### TRAVELP (travel problems, hotel, settling in)
- [ ] Hindi of `compensation` (मुआवज़ा), `deposit` (जमा राशि), `agreement` (समझौता/अनुबंध): right word for a rent agreement?
- [ ] Indirect question pattern: "Do you know what time the bus leaves?" explanation is simple enough?
- [ ] Phrase gap-fills such as "Is there any other option?" use wrong options that are other polite phrases. Check none fits.
- [ ] Listening `lost_luggage`, `rent_call`: numbers and rupee amounts are invented. Fine for practice.
- [ ] Phrase `bank_account` mentions an ID card (Aadhaar) only as a document name. Reviewer to confirm the owner is comfortable with that word.

### WORKSTUDY (interviews, workplace, customer service)
- [ ] Wrong options in phrase gap-fills are deliberately silly or ungrammatical (for example "I am afraid of this position"). Check none could pass as correct.
- [ ] Hindi of `working_since` and `send_update` keeps "..." in the text (for example "मेरी ज़िम्मेदारी ... की है"). Does it read naturally?
- [ ] Present perfect with for/since (interview2): explanation clear?
- [ ] Interview answers use statement + reason + example. Are the model sentences suitable for a real Indian interview?
- [ ] Roleplay twists (angry customer, tough question) are polite and realistic.

### STORY (storytelling, past continuous, follow-ups)
- [ ] Hindi of `how_did_you_feel` ("तुम्हें कैसा लगा?") and `no_way` is informal `तुम`. Keep or change to `आपको`?
- [ ] `go_on` wrong options (for example "Good night, please.") are clearly wrong?
- [ ] "To make a long story short" may be too idiomatic for B1. Keep or drop?
- [ ] Hindi glosses for `witness`, `chase`, `rush`, `noticed`.
- [ ] Listening questions that depend on was/were + -ing versus simple past: unambiguous?
- [ ] Distractor `crowded` in the `crowd` gap-fill (a grammar-form distractor).

### DISCUSS (group discussion, presentation, debate, explaining)
- [ ] Hindi of `today_talk` and formal phrases ("बीच में टोकने के लिए माफ़ कीजिए, लेकिन", "आसान शब्दों में").
- [ ] One grammar item uses a second conditional ("If more students used buses, traffic ___ decrease."). Above the unit's other grammar. Keep for stretch only?
- [ ] Pattern `p_concede` teaches "no but after although". Check the Hindi explanation.
- [ ] Wrong options built as malformed phrases (for example "I strong believe that") are clearly ungrammatical.
- [ ] `allow` distractors (`allows`, `allowing`, `allowed`) all make the sentence ungrammatical after "does not".
- [ ] Percentages and survey numbers in scripts are invented illustrations.

### CLARIFY (misunderstandings, natural phrases, idioms)
- [ ] Idioms and their Hindi: piece of cake, under the weather, call it a day, break the ice, hit the books, on the same page. Accurate and not too casual?
- [ ] `say_tell_check` explanation (say versus tell) may be too strict.
- [ ] Idiom gap-fill wrong options are clearly wrong ("a cup of rain", "under the sun").
- [ ] Clarification phrases are also used by the engine as the `clarificationPhrases` list (contract 6.2). Please mark any phrase you would not want counted as a "move".

### ADVICE (advice and instructions)
- [ ] `had_better` Hindi ("जल्दी कीजिए, वरना...") is a loose rendering.
- [ ] `whatever` Hindi ("कुछ भी करो, पर ... मत करना") check tone.
- [ ] `suggest` explanation says "suggest + verb-ing". Simplified; "I suggest you see..." is also correct.
- [ ] Health advice sentences are general everyday advice only (rest, water, see a doctor). Check none sounds like medical instruction.
- [ ] Step-by-step instruction scripts (recipe, app sign-in, form): clear and correct order words.

### LISTENSKILL (key words, lab, real-world listening)
- [ ] 13 scripts: clinic, railway and airport announcements, voicemails, phone message with spelled name and booking reference, shop announcement, weather, news clip, reported speech (He said that / She told me that), college notice, bus conductor. Natural spoken English at A2 to B1?
- [ ] Reported-speech pattern: "will becomes would, is becomes was" is correct and simple enough.
- [ ] `fifteen_fifty` and number-pair listening items: TTS must pronounce them with the right stress.
- [ ] Booking reference "BK729" and names (Kavita, Meena, Anil) are invented; no real phones.
- [ ] Hindi of `keyword`, `gist`, `voicemail`.

### PRONUN (pronunciation clinic, connected speech)
- [ ] 23 minimal pairs: only `v_w`, `th`, `s_endings` tags (the R6 sound map). Confirm the pairs are real contrasts (for example `bus`/`buzz`, `price`/`prize`, `ice`/`eyes` are sound contrasts, not only spelling).
- [ ] Pattern `v_w_th`, `s_endings`: Hindi mouth-shape instructions correct and easy ("दाँत निचले होंठ से छुएँ")?
- [ ] Linking and weak forms: respelled examples ("a cu-pov chai", "tur-ni-toff") are for learners only, not exact phonetics. Confirm they help rather than confuse.
- [ ] The unit says intelligibility, not accent. No wording asks the learner to copy an accent.
- [ ] The word "wine" is included because it is in the R6 sound map list (`v_w`). Owner may replace if undesired (18+ product).
- [ ] TTS quality for listen_pick minimal-pair items is a technical check: the voice must pronounce v/w and th clearly.

### OPENCONV (open conversation, mock, final tests)
- [ ] 20 goal words (4 each across daily, travel, work, study, confidence) and 21 filler/linking phrases. Are they the right set for "Sorry? count" and "linking words" tasks?
- [ ] `sorry_query` ("Sorry?") is included as a phrase for the Sorry-count task.
- [ ] Scenario pool roleplays: clinic, shop, ticket counter, hotel (final-test pool); goal roleplays: job, travel, study, daily life; plus `new_people` (confidence). Goal tags cover daily, travel, work, study, confidence.
- [ ] 15 speaking topics, 5 per tier, across the five goals; `free_chat_five` is the 5-minute mock.
- [ ] Hindi of the fillers (for example "अच्छा, तो", "असल में", "सच कहूँ तो").
- [ ] Grammar exercises are general (linking words, tenses, conditionals up to unreal if). Check stretch items are not above B1/B2.

## Open points for the owner / M3 authors
- Sets overlap on purpose (a word can sit in `core` and in a day set). Day cards must pick `newItemIds` within the path cap (20-day 12, 30-day 10, 45-day 8).
- CLARIFY `core` (30 items) and ADVICE `core` (26 items) are one-day units on p45; day cards take a subset as new and the rest as exposure.
- Validator: `node server/learning/tools/validate-content.mjs --units` was not available when this batch was written. The author's own builder checked all contract 4.2 rules (counts, answer ranges, ids, lengths, NFC, banned phrases). Re-run the real validator when M1 lands.
