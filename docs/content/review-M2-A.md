# Review sheet: M2 batch A (GREET, PERSON, OBJECTS, FAMILY, SENTENCE, ROUTINE, QUESTIONS, RESCUE)

Files: `app/server/learning/content/units/en/<CODE>.json`. All units are `status: "draft"` until an English educator and a Hindi reviewer sign off.

## How the files were made (please know this before reviewing)
- Words, phrases, patterns, listening scripts, speaking prompts and roleplays are written by hand.
- Vocabulary drills (match pairs, meaning choice), say-it drills, listen-and-pick drills and word-order drills are built from the item list and the example sentences. Their wording is therefore plain and repeated across items. Check that they are correct, not that they are creative.
- Grammar gap-fills and "Which sentence is correct?" questions are written by hand.

## English educator checklist (every unit)
1. Each item: gloss is simple and true; part of speech is right; the two examples sound natural for an Indian adult learner.
2. Each pattern: the rule is correct and simple; "wrong" and "right" sentences are really the common errors of Hindi speakers.
3. Gap-fills: exactly one option is correct. Look for a second option that could also be right.
4. Listening: the answer is clearly in the script; options are not tricky by accident.
5. Distractors in auto-built drills (meaning choice, listen-and-pick): none of them is also correct.
6. Level: A1 words and structures only; anything above A1 is noted below.
7. No claims about fluency, certificates or exam results anywhere.

## Hindi reviewer checklist (every unit)
1. Each `meanings.hi`: correct, natural, Devanagari, not a word-by-word copy.
2. Example translations sound like real spoken Hindi, polite form (आप) in service settings.
3. Gender: many first-person lines use the masculine form (for example "मैं ... करता हूँ"). Items show both forms with "/" where the item is a template ("करता/करती"). Decide whether examples should alternate genders or stay as they are.
4. Hindi title, canDo and pattern explanations: clear for a beginner.

## Unit notes and doubts
- GREET: "Good afternoon / Good evening" are given as "नमस्ते (दोपहर/शाम)"; Hindi has no exact twin. "Good night" = "शुभ रात्रि". The phrase "My name is ..." uses a dotted blank on purpose. Check that "sorry" is labelled adjective (it is also an interjection).
- PERSON: numbers 13/30, 15/50, 40/90 are taught on purpose as confusable pairs (soundTag `th` on thirteen, thirty). Phone numbers in scripts are short made-up numbers; speaking prompts tell the learner to use a made-up number. Check "double eight" style reading is right for Indian use (it is common in India, less so in US English).
- OBJECTS: "I lost my ..." (difficulty 2) and the use of "These/Those" as single words are above the very first lesson. "Under" is a word; "next to", "in front of" are phrases.
- FAMILY: Hindi kinship words differ (चाचा, मामा, ताऊ, फूफा all map to "uncle"; दादी and नानी to "grandmother"). The Hindi gloss lists the common ones. Please confirm. "What does he do?" appears here before ROUTINE teaches "does".
- SENTENCE: examples avoid the he/she -s form on purpose (taught in ROUTINE). "Make" and "cook" glosses: check they are simple enough.
- ROUTINE: largest unit (35 words, 13 phrases) because it serves 5 sets across three paths. Time phrases use British style "half past / quarter past / quarter to". Hindi: साढ़े, सवा, पौने. "Catch" (the bus/train) is difficulty 2. Sound tags `s_endings` are on go, start, watch, wash, catch.
- QUESTIONS: "Which" is difficulty 2. Short answers ("No, it isn't") are taught here; check they are not too much for A1.
- RESCUE: phrases are polite and neutral. "excuse" as a verb is only for "Excuse me for the trouble"; a reviewer may prefer to drop the word and keep the phrase.
- All units: roleplay `aiRole` strings (for example "Maya, a new neighbour") are English labels for the tutor prompt. Names used (Maya, Rahul, Neha, Sunil and similar) are common and neutral.

## Not in these files by design
Revision items are the unit items themselves (the engine schedules them). Homework lives on the day cards (M3), not in the unit files; the contract unit format has no homework field.
