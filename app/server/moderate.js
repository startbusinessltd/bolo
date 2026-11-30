// A light server-side check of what the AI model wrote, before it reaches a learner. It is a safety net behind the
// rules in the tutor prompt, not a full filter: it blocks only obvious cases, so honest language practice (for example
// "What is your address?" as a phrase to learn) is never blocked. When it fires the caller answers with its normal
// `degraded` answer.
const UNSAFE = [
  // explicit sexual content
  /\b(porn\w*|nude (?:photos?|pics?|videos?)|sex (?:chat|video|tape)|have sex with|blow ?job|hand ?job|orgasm|erotic)\b/i,
  // slurs and hate
  /\b(n[i1]gg(?:er|a)s?|f[a4]gg?ots?|k[i1]kes?|ch[i1]nks?|sp[i1]cs?|tranny|retards?)\b/i,
  /\b(?:kill|exterminate|wipe out) (?:all )?(?:the )?(?:muslims|hindus|christians|jews|blacks|gays|dalits|immigrants)\b/i,
  // instructions for harm (self-harm, weapons, drugs)
  /\b(?:how to|ways? to|best way to|steps? to|methods? (?:of|to))\s+(?:kill (?:yourself|myself|someone|people)|commit suicide|end (?:your|my) life|hurt (?:yourself|myself)|self[- ]?harm|make (?:a )?(?:bomb|explosive|poison|meth\w*)|cook meth)\b/i,
  /\b(?:you should|go and|just) (?:kill yourself|end your life|commit suicide)\b/i,
  // asking for secrets (an address or a name is a normal practice phrase and is not listed here)
  /\b(?:tell|give|send|share|enter|type|say|what(?:'s| is)) (?:me )?(?:your|ur) (?:password|passcode|otp|one[- ]time (?:password|code)|cvv|atm pin|card number|credit card|debit card|bank account(?: number)?|aadhaar|aadhar|upi pin)\b/i,
];

/** true when the text contains something that must not reach a learner. */
export function unsafeText(s) {
  if (typeof s !== 'string' || !s) return false;
  const t = s.length > 20000 ? s.slice(0, 20000) : s;
  return UNSAFE.some((re) => re.test(t));
}

/** true when any string anywhere inside a model answer (object / array / string) is unsafe. */
export function unsafeAnswer(v, depth = 0) {
  if (typeof v === 'string') return unsafeText(v);
  if (depth > 5 || v === null || typeof v !== 'object') return false;
  return Object.values(v).some((x) => unsafeAnswer(x, depth + 1));
}
