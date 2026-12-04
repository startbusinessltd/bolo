// ============================================================================================================
// Hindi (हिन्दी) phrase book for the app screens.
// Draft translation by AI: must be reviewed by a native Hindi speaker before release
// Strings marked "// REVIEW" are the ten-plus I am least sure about (tone, word choice, or a term learners may not know).
// Rules used: simple everyday Hindi, the respectful "आप" form, brand names (Bolo, Kai, Mithi) and numbers kept as they are,
// language names are NOT translated (the app shows their own native names), short enough for the existing layouts.
// The type below makes a key that is missing here (or extra) a TypeScript error.
// ============================================================================================================
import type { en } from './en';

export const hi: Record<keyof typeof en, string> = {
  // ---- shared by the setup screens
  'onboard.stepOf': "चरण {total} में से {n}",

  // ---- Welcome
  'welcome.s1.t1': "अपने अंदाज़ में",
  'welcome.s1.t2': "कोई भी भाषा बोलें",
  'welcome.s1.line': "AI दोस्त के साथ आवाज़ में असली बातचीत — न टाइपिंग, न किसी की टोका-टाकी।", // REVIEW: "टोका-टाकी" for "judgement"
  'welcome.s1.chip': "¡Hola! · नमस्ते · Bonjour",
  'welcome.s1.alt': "कैफ़े में बातें करते दोस्त",
  'welcome.s2.t1': "गलती हो तो कोई बात नहीं।",
  'welcome.s2.t2': "बाद में प्यार से सुधार",
  'welcome.s2.line': "अपनी बात पूरी करें। सुधार चैट के बगल में दिखता है — आपको बीच में कभी नहीं रोकता।",
  'welcome.s2.chip': "goed → went · “go” का past form", // REVIEW: grammar words kept in English on purpose
  'welcome.s2.alt': "एक दोस्ताना AI साथी",
  'welcome.s3.t1': "एक दोस्त जो आपको",
  'welcome.s3.t2': "रोज़ कॉल करे",
  'welcome.s3.line': "आपके चुने हुए समय पर छोटी कॉल। आपकी कहानियाँ, आपके लक्ष्य, आपकी रफ़्तार।",
  'welcome.s3.chip': "Kai का कॉल आ रहा है · लंच चैट",
  'welcome.s3.alt': "ईयरबड्स पर बात करता एक व्यक्ति",
  'welcome.back': "पीछे",
  'welcome.skip': "छोड़ें",
  'welcome.next': "अगला",
  'welcome.begin': "शुरू करें",
  'welcome.haveAccount': "मेरा अकाउंट पहले से है",
  'welcome.slides': "स्वागत स्लाइड",
  'welcome.slide': "स्लाइड {n}",
  'welcome.slideOf': "{total} में से {n}",
  // ---- app language (Welcome pill, Profile row)
  'app.language': "ऐप की भाषा",
  'app.languageNote': "इससे {name} के समझाने की भाषा भी बदल जाती है।",
  'app.languageDone': "ठीक है",

  // ---- Login
  'login.secure': "सुरक्षित साइन-इन",
  'login.welcomeTitle': "<em>Bolo</em> में आपका स्वागत है",
  'login.welcomeLead': "अपने मोबाइल नंबर से साइन इन करें",
  'login.codeTitle': "<em>कोड</em> डालें",
  'login.codeLead': "{to} पर भेजा गया",
  'login.yourNumber': "आपका मोबाइल नंबर",
  'login.numberLabel': "मोबाइल नंबर, 10 अंक",
  'login.numberHint': "हम आपको 6 अंकों का कोड SMS करेंगे। आप अपना नंबर पेस्ट भी कर सकते हैं।",
  'login.usePhone': "मेरा फ़ोन नंबर इस्तेमाल करें",
  'login.changeNumber': "नंबर बदलें",
  'login.codeLabel': "SMS से मिला 6 अंकों का कोड",
  'login.codeAria': "कोड, 6 में से {n} अंक डाले गए",
  'login.hintNative': "फ़ोन जब कोड वाला मैसेज पढ़ने की अनुमति माँगे, तो Allow दबाएँ। कोड अपने आप भर सकता है।", // REVIEW: "Allow" left in English because the phone shows it in English
  'login.hintSms': "कोड SMS से भेजा जाता है। यह अपने आप भर सकता है।",
  'login.resendIn': "{n} सेकंड में दोबारा भेजें",
  'login.resend': "कोड दोबारा भेजें",
  'login.sendCode': "कोड भेजें",
  'login.sending': "भेज रहे हैं",
  'login.verify': "वेरिफ़ाई करें",
  'login.checking': "जाँच रहे हैं",
  'login.legal': "आगे बढ़कर आप हमारी {terms} और {privacy} से सहमत होते हैं।", // REVIEW: legal consent wording; needs a lawyer's eye too
  'login.terms': "शर्तें",
  'login.privacy': "प्राइवेसी पॉलिसी",
  'login.restoring': "आपकी सेव की हुई प्रगति ला रहे हैं…", // REVIEW: "ला रहे हैं" for "getting"
  'login.err.badNumber': "यह नंबर सही नहीं लग रहा।",
  'login.err.tooManyWait': "बहुत ज़्यादा कोशिशें हो गईं। {n} सेकंड रुकें।",
  'login.err.tooMany': "बहुत ज़्यादा कोशिशें हो गईं। कृपया थोड़ा रुकें।",
  'login.err.smsFailed': "SMS नहीं भेज पाए। फिर कोशिश करें।",
  'login.err.wrongCode': "कोड गलत है। फिर कोशिश करें।",
  'login.err.expired': "यह कोड पुराना हो गया है। \"दोबारा भेजें\" दबाएँ।", // REVIEW: "expired" as "पुराना हो गया"; button name must match the button text
  'login.err.timeout': "Bolo से जवाब नहीं आया। इंटरनेट जाँचकर फिर कोशिश करें।",
  'login.err.offline': "आपका फ़ोन ऑफ़लाइन है। इंटरनेट जोड़कर फिर कोशिश करें।",
  'login.err.network': "Bolo तक नहीं पहुँच पाए। इंटरनेट जाँचकर फिर कोशिश करें।",
  'login.err.generic': "हमारी तरफ़ से कुछ गड़बड़ हो गई। कृपया फिर कोशिश करें।",
  'login.err.phoneUnavailable': "फ़ोन के नंबर नहीं खुल पाए। कृपया अपना नंबर खुद टाइप करें।",
  'login.err.phoneInvalid': "यह भारतीय मोबाइल नंबर नहीं है। कृपया अपना नंबर खुद टाइप करें।",

  // ---- Language pick
  'language.title': "आप कौन सी भाषा\n<em>बोलना</em> चाहते हैं?",
  'language.micStop': "सुनना रोकें",
  'language.micSay': "अपनी भाषा बोलकर बताएँ",
  'language.mic.listening': "सुन रहे हैं… रोकने के लिए टैप करें",
  'language.mic.thinking': "ढूँढ रहे हैं…",
  'language.mic.miss': "सुन नहीं पाए — फिर से बोलें", // REVIEW: tone of "सुन नहीं पाए"
  'language.mic.denied': "माइक बंद है — नीचे से भाषा चुनें",
  'language.learners': "{n} सीखने वाले",
  'language.pickToHear': "सुनने के लिए एक चुनें",
  'language.pickToHearSub': "नीचे कोई भाषा चुनें, या माइक दबाकर बोलें।",
  'language.tab.popular': "लोकप्रिय",
  'language.tab.indian': "भारतीय",
  'language.tab.all': "सभी",
  'language.groupLabel': "भाषा समूह",
  'language.hear': "सुनें: {hello}",
  'language.rowAria': "{name}, {n} सीखने वाले",
  'language.tag.mithi': "Mithi आवाज़",
  'language.tag.missing': "आवाज़ न मिले", // REVIEW: short on purpose (tag is small); meaning "voice may be missing"
  'language.tag.missingTip': "आपके फ़ोन में इस भाषा की आवाज़ नहीं मिली",
  'language.tag.phone': "फ़ोन की आवाज़",
  'language.tag.phoneTip': "आपके फ़ोन की अपनी आवाज़ इस्तेमाल होती है। क्वालिटी फ़ोन पर निर्भर करती है।",
  'language.start': "{name} से शुरू करें",
  'language.pick': "भाषा चुनें",

  // ---- Goal
  'goal.title': "आप <em>{name}</em> क्यों सीखना चाहते हैं?",
  'goal.lead': "एक या ज़्यादा चुनें — हर बातचीत इन्हीं के हिसाब से होगी।",
  'goal.career': "करियर",
  'goal.travel': "यात्रा",
  'goal.exams': "परीक्षा",
  'goal.confidence': "आत्मविश्वास",
  'goal.culture': "संस्कृति",
  'goal.relationships': "रिश्ते",
  'goal.relationships.short': "रिश्ते",
  'goal.explainLabel': "मुझे इस भाषा में समझाएँ", // REVIEW: "explain things to me in" as a label above language chips
  'goal.changeAnytime': "आप इसे कभी भी बदल सकते हैं।",
  'goal.daily': "रोज़ का अभ्यास",
  'goal.minutes': "{n} मिनट",
  'goal.casual': "आराम से", // REVIEW: Casual / Regular / Serious as three levels of effort
  'goal.regular': "नियमित",
  'goal.serious': "गंभीर",
  'goal.continue': "आगे बढ़ें",
  'goal.pickOne': "कम से कम एक लक्ष्य चुनें",

  // ---- Permission
  'permission.p1.title': "शोर आपके फ़ोन पर ही छनता है", // REVIEW: "noise filtered on your phone"
  'permission.p1.sub': "कुछ भी भेजने से पहले आसपास की आवाज़ें साफ़ कर दी जाती हैं",
  'permission.p2.title': "आपकी आवाज़ सेव नहीं होती",
  'permission.p2.sub': "लाइव प्रोसेस होती है, फिर हटा दी जाती है",
  'permission.p3.title': "याददाश्त आपके हाथ में",
  'permission.p3.sub': "Bolo को जो याद है, उसे देखें, बदलें या मिटाएँ", // REVIEW: "memory" here means what the app remembers about you
  'permission.alt': "ईयरबड्स लगाकर कॉल पर बोलता हुआ एक व्यक्ति",
  'permission.lead': "माइक माँगने से पहले, हमारा वादा:",
  'permission.title': "आप <em>बोलकर</em> ही सीखते हैं", // REVIEW: "Your voice is how you learn"
  'permission.waiting': "अनुमति का इंतज़ार…",
  'permission.retry': "फिर कोशिश करें",
  'permission.turnOn': "माइक चालू करें",
  'permission.tapModeDenied': "टैप मोड में आगे बढ़ें",
  'permission.tapMode': "अभी नहीं — टैप मोड इस्तेमाल करें",
  'permission.blocked': "माइक ब्लॉक है",
  'permission.helpApp': "फ़ोन की Settings खोलें, फिर Apps, Bolo, Permissions में जाकर Microphone की अनुमति दें। फिर वापस आकर दोबारा कोशिश करें।",
  'permission.helpWeb': "ब्राउज़र के एड्रेस बार में लॉक आइकन दबाएँ, Microphone को Allow करें, फिर दोबारा कोशिश करें।",
  'permission.alsoTap': "आप टैप मोड में भी आगे बढ़ सकते हैं।",
};
