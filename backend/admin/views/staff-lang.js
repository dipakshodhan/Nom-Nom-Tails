// Words on the simple staff screens in English, Hindi and Kannada. English is the default; each phone keeps its own choice.
// Names, addresses and dish names come from the data and stay as typed.

const KEY = 'nnt_staff_lang'
export const LANGS = [['en', 'English'], ['hi', 'हिंदी'], ['kn', 'ಕನ್ನಡ']]
export function lang() {
  try { const l = localStorage.getItem(KEY); return LANGS.some(([c]) => c === l) ? l : 'en' } catch { return 'en' }
}
export function setLang(l) {
  try { localStorage.setItem(KEY, l) } catch {}
}
export const LOCALE = { en: 'en-IN', hi: 'hi-IN', kn: 'kn-IN' }

/** "Tue, 16 Dec" in the chosen language. */
export const dayLabel = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString(LOCALE[lang()], { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
/** Month name in the chosen language. */
export const monthWord = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString(LOCALE[lang()], { month: 'long', timeZone: 'UTC' })
export const timeLabel = (d) => new Date(d).toLocaleString(LOCALE[lang()], { hour: 'numeric', minute: '2-digit' })

// [English, Hindi, Kannada]. {x} is filled in.
const W = {
  // pages
  kitchen: ['Kitchen', 'रसोई', 'ಅಡುಗೆಮನೆ'],
  kitchenSub: ['Cook, weigh, pack.', 'पकाओ, तौलो, पैक करो।', 'ಬೇಯಿಸಿ, ತೂಕ ಮಾಡಿ, ಪ್ಯಾಕ್ ಮಾಡಿ.'],
  deliveries: ['Deliveries', 'डिलीवरी', 'ಡೆಲಿವರಿ'],
  cooking: ['Cooking', 'खाना बनाना', 'ಅಡುಗೆ'],
  packing: ['Packing', 'पैकिंग', 'ಪ್ಯಾಕಿಂಗ್'],
  myDeliveries: ['My deliveries', 'मेरी डिलीवरी', 'ನನ್ನ ಡೆಲಿವರಿ'],
  community: ['Community dog food', 'गली के कुत्तों का खाना', 'ಬೀದಿ ನಾಯಿಗಳ ಊಟ'],
  // days and shared
  today: ['Today', 'आज', 'ಇಂದು'],
  tomorrow: ['Tomorrow', 'कल', 'ನಾಳೆ'],
  allDone: ['All done!', 'सब हो गया!', 'ಎಲ್ಲಾ ಮುಗಿಯಿತು!'],
  tapWhenDone: ['Tap when done', 'होने पर दबाएँ', 'ಆದ ಮೇಲೆ ಒತ್ತಿ'],
  map: ['Map', 'नक्शा', 'ನಕ್ಷೆ'],
  call: ['Call', 'फ़ोन', 'ಕರೆ'],
  sharePdf: ['Share PDF', 'PDF भेजें', 'PDF ಕಳುಹಿಸಿ'],
  goBack: ['Go back', 'वापस', 'ಹಿಂದೆ'],
  yesGiven: ['Yes, given', 'हाँ, दे दिया', 'ಹೌದು, ಕೊಟ್ಟೆ'],
  delivered: ['Delivered', 'डिलीवर हो गया', 'ಡೆಲಿವರಿ ಆಯಿತು'],
  deliveredCount: ['delivered', 'डिलीवर हुए', 'ಡೆಲಿವರಿ ಆಗಿದೆ'],
  done: ['Done', 'हो गया', 'ಮುಗಿದಿದೆ'],
  undo: ['Undo', 'वापस लें', 'ರದ್ದು ಮಾಡಿ'],
  undoQ: ['Undo {x}?', '{x} वापस लें?', '{x} ರದ್ದು ಮಾಡಬೇಕೆ?'],
  onlyIfNot: ['Only if it was NOT delivered.', 'सिर्फ़ तब, जब डिलीवरी नहीं हुई।', 'ಡೆಲಿವರಿ ಆಗದಿದ್ದರೆ ಮಾತ್ರ.'],
  yesUndo: ['Yes, undo', 'हाँ, वापस लें', 'ಹೌದು, ರದ್ದು ಮಾಡಿ'],
  undone: ['Undone', 'वापस ले लिया', 'ರದ್ದಾಯಿತು'],
  plan: ['PLAN', 'प्लान', 'ಪ್ಲಾನ್'],
  trial: ['TRIAL', 'ट्रायल', 'ಟ್ರಯಲ್'],
  // kitchen
  noFood: ['NO {x}', '{x} नहीं देना', '{x} ಕೊಡಬೇಡಿ'],
  forPet: ['for {x}', '{x} के लिए', '{x} ಗಾಗಿ'],
  cook: ['Cook', 'पकाओ', 'ಬೇಯಿಸಿ'],
  weigh: ['Weigh', 'तौलो', 'ತೂಕ ಮಾಡಿ'],
  extras: ['Extra (add-ons)', 'एक्स्ट्रा', 'ಹೆಚ್ಚುವರಿ'],
  makes: ['Makes {x}', '{x} बनेगा', '{x} ಆಗುತ್ತದೆ'],
  packBags: ['Pack bags', 'थैले पैक करो', 'ಚೀಲ ಪ್ಯಾಕ್ ಮಾಡಿ'],
  bagsPacked: ['bags packed', 'थैले पैक हुए', 'ಚೀಲ ಪ್ಯಾಕ್ ಆಗಿದೆ'],
  meals: ['{x} meals', '{x} खाना', '{x} ಊಟ'],
  seeRecipe: ['See recipe for this bag', 'इस थैले की रेसिपी देखें', 'ಈ ಚೀಲದ ರೆಸಿಪಿ ನೋಡಿ'],
  packed: ['Packed', 'पैक हो गया', 'ಪ್ಯಾಕ್ ಆಯಿತು'],
  notPacked: ['Not packed', 'पैक नहीं हुआ', 'ಪ್ಯಾಕ್ ಆಗಿಲ್ಲ'],
  tapPacked: ['Tap when packed', 'पैक होने पर दबाएँ', 'ಪ್ಯಾಕ್ ಆದ ಮೇಲೆ ಒತ್ತಿ'],
  nothingCook: ['Nothing to cook this day.', 'इस दिन कुछ नहीं पकाना है।', 'ಈ ದಿನ ಏನೂ ಬೇಯಿಸಬೇಕಿಲ್ಲ.'],
  // deliveries
  noAddress: ['No address. Call the customer.', 'पता नहीं है। ग्राहक को फ़ोन करें।', 'ವಿಳಾಸ ಇಲ್ಲ. ಗ್ರಾಹಕರಿಗೆ ಕರೆ ಮಾಡಿ.'],
  startGoing: ['Start going', 'निकलें', 'ಹೊರಡಿ'],
  customerTold: ['Customer told you are coming', 'ग्राहक को बता दिया', 'ಗ್ರಾಹಕರಿಗೆ ತಿಳಿಸಲಾಗಿದೆ'],
  foodGivenTo: ['Food given to {x}?', '{x} को खाना दे दिया?', '{x} ಅವರಿಗೆ ಊಟ ಕೊಟ್ಟಿರಾ?'],
  foodGivenAt: ['Food given at {x}?', '{x} पर खाना दे दिया?', '{x} ನಲ್ಲಿ ಊಟ ಕೊಟ್ಟಿರಾ?'],
  noDeliveries: ['No deliveries this day.', 'इस दिन कोई डिलीवरी नहीं।', 'ಈ ದಿನ ಡೆಲಿವರಿ ಇಲ್ಲ.'],
  noDeliveriesYou: ['No deliveries for you this day.', 'इस दिन आपकी कोई डिलीवरी नहीं।', 'ಈ ದಿನ ನಿಮಗೆ ಡೆಲಿವರಿ ಇಲ್ಲ.'],
  // cooking
  toCook: ['TO COOK', 'पकाना है', 'ಬೇಯಿಸಬೇಕು'],
  onePot: ['1 pot', '1 बर्तन', '1 ಪಾತ್ರೆ'],
  potsTimes: ['{x} pots', '{x} बर्तन', '{x} ಪಾತ್ರೆ'],
  changedAfterStart: ['CHANGED AFTER START', 'शुरू होने के बाद बदला', 'ಶುರುವಾದ ಮೇಲೆ ಬದಲಾಗಿದೆ'],
  chickenPieces: ['Chicken pieces', 'चिकन के टुकड़े', 'ಚಿಕನ್ ತುಂಡುಗಳು'],
  cookingStarted: ['Cooking started {x}', 'खाना बनना शुरू {x}', 'ಅಡುಗೆ ಶುರು {x}'],
  startCooking: ['Start cooking', 'खाना बनाना शुरू करें', 'ಅಡುಗೆ ಶುರು ಮಾಡಿ'],
  startCookingNote: ['Tap when cooking starts. Changes after this show in red.', 'खाना बनाना शुरू करते समय दबाएँ। इसके बाद के बदलाव लाल रंग में दिखेंगे।', 'ಅಡುಗೆ ಶುರು ಮಾಡುವಾಗ ಒತ್ತಿ. ನಂತರದ ಬದಲಾವಣೆಗಳು ಕೆಂಪು ಬಣ್ಣದಲ್ಲಿ ಕಾಣುತ್ತವೆ.'],
  startNowQ: ['Start cooking now?', 'अभी खाना बनाना शुरू करें?', 'ಈಗ ಅಡುಗೆ ಶುರು ಮಾಡಬೇಕೆ?'],
  yesStart: ['Yes, start', 'हाँ, शुरू करें', 'ಹೌದು, ಶುರು ಮಾಡಿ'],
  cookingStartedFlash: ['Cooking started', 'खाना बनना शुरू', 'ಅಡುಗೆ ಶುರುವಾಯಿತು'],
  samePot: ['Same for these pots', 'इन सब बर्तनों में यही', 'ಈ ಎಲ್ಲಾ ಪಾತ್ರೆಗೆ ಇದೇ'],
  potsDone: ['pots done', 'बर्तन हो गए', 'ಪಾತ್ರೆ ಮುಗಿದಿದೆ'],
  pot: ['Pot {x}', 'बर्तन {x}', 'ಪಾತ್ರೆ {x}'],
  kgFood: ['{x} kg food', '{x} kg खाना', '{x} kg ಊಟ'],
  cookAlone: ['Cook separately', 'अलग से पकाएँ', 'ಬೇರೆಯಾಗಿ ಬೇಯಿಸಿ'],
  ownPot: ['Its own pot', 'अलग बर्तन', 'ಬೇರೆ ಪಾತ್ರೆ'],
  notMixed: ['Do not mix with the other pots', 'दूसरे बर्तनों में न मिलाएँ', 'ಬೇರೆ ಪಾತ್ರೆಗಳ ಜೊತೆ ಬೆರೆಸಬೇಡಿ'],
  notWithChicken: ['Do not mix with the chicken pots', 'चिकन वाले बर्तनों में न मिलाएँ', 'ಚಿಕನ್ ಪಾತ್ರೆಗಳ ಜೊತೆ ಬೆರೆಸಬೇಡಿ'],
  potDone: ['Pot done', 'बर्तन हो गया', 'ಪಾತ್ರೆ ಮುಗಿಯಿತು'],
  notDone: ['Not done', 'नहीं हुआ', 'ಆಗಿಲ್ಲ'],
  wholeDay: ['Whole day total', 'पूरे दिन का कुल', 'ಇಡೀ ದಿನದ ಒಟ್ಟು'],
  // community packing
  homeOrder: ['HOME ORDER', 'घर का ऑर्डर', 'ಮನೆ ಆರ್ಡರ್'],
  changed: ['CHANGED: {x}', 'बदला: {x}', 'ಬದಲಾಗಿದೆ: {x}'],
  bagsOf: ['{n} × {x} kg bags', '{x} kg के {n} थैले', '{x} kg ನ {n} ಚೀಲ'],
  bagOf: ['1 bag of {x} kg', '{x} kg का 1 थैला', '{x} kg ನ 1 ಚೀಲ'],
  loose: ['{x} kg loose', '{x} kg खुला', '{x} kg ಬಿಡಿ'],
  pieces: ['{x} pieces', '{x} टुकड़े', '{x} ತುಂಡು'],
  doneOf: ['{x} done', '{x} हो गए', '{x} ಮುಗಿದಿದೆ'],
  reload: ['Go back to kitchen. Load again.', 'रसोई वापस जाओ। फिर से लोड करो।', 'ಅಡುಗೆಮನೆಗೆ ಹಿಂತಿರುಗಿ. ಮತ್ತೆ ಲೋಡ್ ಮಾಡಿ.'],
  trip: ['Trip {x}', 'चक्कर {x}', 'ಟ್ರಿಪ್ {x}'],
  packedCount: ['packed', 'पैक हुए', 'ಪ್ಯಾಕ್ ಆಗಿದೆ'],
  nothingPack: ['Nothing to pack this day.', 'इस दिन कुछ पैक नहीं करना।', 'ಈ ದಿನ ಏನೂ ಪ್ಯಾಕ್ ಮಾಡಬೇಕಿಲ್ಲ.'],
  noRoute: ['No route', 'कोई रूट नहीं', 'ರೂಟ್ ಇಲ್ಲ'],
  production: ['Production', 'खाना बनाना', 'ಅಡುಗೆ'],
  notPaid: ['Not paid yet. Do not deliver. Ask the office.', 'अभी पैसे नहीं मिले। डिलीवरी न करें। ऑफिस से पूछें।', 'ಇನ್ನೂ ಹಣ ಬಂದಿಲ್ಲ. ಡೆಲಿವರಿ ಮಾಡಬೇಡಿ. ಆಫೀಸ್‌ನಲ್ಲಿ ಕೇಳಿ.'],
  // automatic attendance (no money is shown to staff)
  attToday: ['Today is counted ✓', 'आज का दिन गिना गया ✓', 'ಇಂದಿನ ದಿನ ಎಣಿಕೆಯಾಗಿದೆ ✓'],
  attFirst: ['First work {x}', 'पहला काम {x}', 'ಮೊದಲ ಕೆಲಸ {x}'],
  attNotYet: ['Today is not counted yet', 'आज का दिन अभी गिना नहीं गया', 'ಇಂದಿನ ದಿನ ಇನ್ನೂ ಎಣಿಕೆಯಾಗಿಲ್ಲ'],
  attHow: ['It counts when you tick your first work.', 'पहला काम टिक करते ही गिना जाएगा।', 'ಮೊದಲ ಕೆಲಸ ಟಿಕ್ ಮಾಡಿದಾಗ ಎಣಿಕೆಯಾಗುತ್ತದೆ.'],
  myDays: ['My days · {x}', 'मेरे दिन · {x}', 'ನನ್ನ ದಿನಗಳು · {x}'],
  daysWorked: ['Days worked', 'काम के दिन', 'ಕೆಲಸದ ದಿನಗಳು'],
  daysOff: ['Days off', 'छुट्टी', 'ರಜೆ'],
  daysLeft: ['Days left', 'बाकी दिन', 'ಉಳಿದ ದಿನಗಳು'],
  workedShort: ['{x} worked', '{x} दिन काम', '{x} ದಿನ ಕೆಲಸ'],
  wkOrders: ['Orders', 'ऑर्डर', 'ಆರ್ಡರ್'],
  wkOffice: ['Office work', 'ऑफिस का काम', 'ಕಚೇರಿ ಕೆಲಸ'],
  missionCf: ['Every bag you pack feeds a hungry streetie. Thank you! 🐾', 'आपका हर पैकेट एक भूखे गली के कुत्ते का पेट भरता है। धन्यवाद! 🐾', 'ನೀವು ಪ್ಯಾಕ್ ಮಾಡುವ ಪ್ರತಿ ಚೀಲ ಒಂದು ಹಸಿದ ಬೀದಿ ನಾಯಿಯ ಹೊಟ್ಟೆ ತುಂಬಿಸುತ್ತದೆ. ಧನ್ಯವಾದ! 🐾'],
  missionShop: ['Fresh, healthy food for furbabies, made with your care. Thank you! 🐾', 'आपकी मेहनत से पालतू कुत्तों को ताज़ा, पौष्टिक खाना मिलता है। धन्यवाद! 🐾', 'ನಿಮ್ಮ ಶ್ರಮದಿಂದ ಸಾಕು ನಾಯಿಗಳಿಗೆ ತಾಜಾ, ಪೌಷ್ಟಿಕ ಊಟ ಸಿಗುತ್ತದೆ. ಧನ್ಯವಾದ! 🐾'],
  cheerCfDelivered: ['Thank you! Streeties at {x} eat today 💛', 'धन्यवाद! {x} के कुत्तों को आज खाना मिला 💛', 'ಧನ್ಯವಾದ! {x} ನ ನಾಯಿಗಳಿಗೆ ಇಂದು ಊಟ ಸಿಕ್ಕಿತು 💛'],
  cheerShopDelivered: ['Fresh, healthy food delivered to {x} 💛', '{x} को ताज़ा, पौष्टिक खाना पहुँच गया 💛', '{x} ಅವರಿಗೆ ತಾಜಾ, ಪೌಷ್ಟಿಕ ಊಟ ತಲುಪಿತು 💛'],
  cheerOnWay: ['On the way! A furbaby is waiting 🐶', 'रास्ते में! एक पालतू आपका इंतज़ार कर रहा है 🐶', 'ದಾರಿಯಲ್ಲಿ! ಒಂದು ಸಾಕು ನಾಯಿ ನಿಮಗಾಗಿ ಕಾಯುತ್ತಿದೆ 🐶'],
  cheerAllBags: ['All bags packed! Great work 🎉', 'सारे थैले पैक हो गए! बहुत बढ़िया 🎉', 'ಎಲ್ಲಾ ಚೀಲ ಪ್ಯಾಕ್ ಆಯಿತು! ಅದ್ಭುತ ಕೆಲಸ 🎉'],
  cheerWeighed: ['Everything weighed! Now cook and pack 🍲', 'सब तौल लिया! अब पकाएँ और पैक करें 🍲', 'ಎಲ್ಲಾ ತೂಕ ಆಯಿತು! ಈಗ ಬೇಯಿಸಿ, ಪ್ಯಾಕ್ ಮಾಡಿ 🍲'],
  cheerRoutePacked: ['Route packed! Streeties will be so happy 🎉', 'रूट पैक हो गया! कुत्ते बहुत खुश होंगे 🎉', 'ರೂಟ್ ಪ್ಯಾಕ್ ಆಯಿತು! ನಾಯಿಗಳು ತುಂಬಾ ಖುಷಿಯಾಗುತ್ತವೆ 🎉'],
  cheerAllPots: ['All pots cooked! Thank you, chef 👩‍🍳', 'सारे बर्तन पक गए! धन्यवाद, शेफ़ 👩‍🍳', 'ಎಲ್ಲಾ ಪಾತ್ರೆ ಬೆಂದಿದೆ! ಧನ್ಯವಾದ, ಶೆಫ್ 👩‍🍳'],
  cheerPot: ['Pot done! Nourishing food for streeties 🍲', 'बर्तन हो गया! कुत्तों के लिए पौष्टिक खाना 🍲', 'ಪಾತ್ರೆ ಮುಗಿಯಿತು! ನಾಯಿಗಳಿಗೆ ಪೌಷ್ಟಿಕ ಊಟ 🍲'],
  cheerCookStart: ['Cooking started! Thank you 🔥', 'खाना बनना शुरू! धन्यवाद 🔥', 'ಅಡುಗೆ ಶುರು! ಧನ್ಯವಾದ 🔥'],
  cheerAllCf: ['All done! You fed {x} streetie spots today 💛', 'सब हो गया! आज आपने {x} जगहों पर कुत्तों को खाना खिलाया 💛', 'ಎಲ್ಲಾ ಮುಗಿಯಿತು! ಇಂದು ನೀವು {x} ಕಡೆ ನಾಯಿಗಳಿಗೆ ಊಟ ತಲುಪಿಸಿದಿರಿ 💛'],
  cheerAllShop: ['All done! {x} furbabies got fresh food today 💛', 'सब हो गया! आज {x} पालतू कुत्तों को ताज़ा खाना मिला 💛', 'ಎಲ್ಲಾ ಮುಗಿಯಿತು! ಇಂದು {x} ಸಾಕು ನಾಯಿಗಳಿಗೆ ತಾಜಾ ಊಟ ಸಿಕ್ಕಿತು 💛'],
  hero: ['You are a hero!', 'आप हीरो हैं!', 'ನೀವು ಹೀರೋ!'],
  impactCf: ['Today: {kg} kg food for {n} streetie spots', 'आज: {n} जगहों के कुत्तों के लिए {kg} kg खाना', 'ಇಂದು: {n} ಕಡೆಯ ನಾಯಿಗಳಿಗೆ {kg} kg ಊಟ'],
  impactShop: ['Today: fresh meals for {n} furbabies', 'आज: {n} पालतू कुत्तों के लिए ताज़ा खाना', 'ಇಂದು: {n} ಸಾಕು ನಾಯಿಗಳಿಗೆ ತಾಜಾ ಊಟ'],
  packTab: ['Packing', 'पैकिंग', 'ಪ್ಯಾಕಿಂಗ್'],
  pickRoute: ['Pack one route at a time', 'एक बार में एक रूट पैक करें', 'ಒಂದು ಸಲಕ್ಕೆ ಒಂದು ರೂಟ್ ಪ್ಯಾಕ್ ಮಾಡಿ'],
  specialPacking: ['Special packing', 'खास पैकिंग', 'ವಿಶೇಷ ಪ್ಯಾಕಿಂಗ್'],
  routePacked: ['Route packed. Go deliver!', 'रूट पैक हो गया। डिलीवरी पर जाएँ!', 'ರೂಟ್ ಪ್ಯಾಕ್ ಆಯಿತು. ಡೆಲಿವರಿಗೆ ಹೋಗಿ!'],
  deliverTab: ['Delivery', 'डिलीवरी', 'ಡೆಲಿವರಿ'],
  fromShopKitchen: ['Home order, packed by shop kitchen', 'घर का ऑर्डर, दुकान की रसोई पैक करेगी', 'ಮನೆ ಆರ್ಡರ್, ಅಂಗಡಿ ಅಡುಗೆಮನೆ ಪ್ಯಾಕ್ ಮಾಡುತ್ತದೆ'],
  // photo proof; a runner picks a route and sees all its stops
  pickRouteGo: ['Pick your route', 'अपना रूट चुनें', 'ನಿಮ್ಮ ರೂಟ್ ಆರಿಸಿ'],
  deliveredShort: ['delivered', 'डिलीवर', 'ಡೆಲಿವರಿ'],
  stillPacking: ['Still packing', 'अभी पैक हो रहा है', 'ಇನ್ನೂ ಪ್ಯಾಕ್ ಆಗುತ್ತಿದೆ'],
  routeAllDone: ['Every stop on this route is delivered', 'इस रूट के सारे स्टॉप डिलीवर हो गए', 'ಈ ರೂಟ್‌ನ ಎಲ್ಲಾ ಸ್ಟಾಪ್ ಡೆಲಿವರಿ ಆಗಿದೆ'],
  stepsHint: ['At each stop: 🗺️ Map → 📞 Call if needed → 📷 Photo → 💬 Send if needed → ✓ Delivered', 'हर स्टॉप पर: 🗺️ मैप → 📞 ज़रूरत हो तो कॉल → 📷 फ़ोटो → 💬 ज़रूरत हो तो भेजें → ✓ डिलीवर', 'ಪ್ರತಿ ಸ್ಟಾಪ್‌ನಲ್ಲಿ: 🗺️ ಮ್ಯಾಪ್ → 📞 ಬೇಕಾದರೆ ಕಾಲ್ → 📷 ಫೋಟೋ → 💬 ಬೇಕಾದರೆ ಕಳುಹಿಸಿ → ✓ ಡೆಲಿವರಿ'],
  ifNeeded: ['Only if needed', 'सिर्फ़ ज़रूरत हो तो', 'ಬೇಕಾದರೆ ಮಾತ್ರ'],
  inBox: ['Home order bag is in the box', 'घर के ऑर्डर का थैला डिब्बे में है', 'ಮನೆ ಆರ್ಡರ್ ಚೀಲ ಬಾಕ್ಸ್‌ನಲ್ಲಿದೆ'],
  packAllFirst: ['Pack all bags first ({x})', 'पहले सारे थैले पैक करें ({x})', 'ಮೊದಲು ಎಲ್ಲಾ ಚೀಲ ಪ್ಯಾಕ್ ಮಾಡಿ ({x})'],
  waitPacking: ['{x} is still being packed', '{x} अभी पैक हो रहा है', '{x} ಇನ್ನೂ ಪ್ಯಾಕ್ ಆಗುತ್ತಿದೆ'],
  waitPackingSub: ['{x} bags ready. Your stops open when every bag is packed.', '{x} थैले तैयार। सारे थैले पैक होने पर आपके स्टॉप खुलेंगे।', '{x} ಚೀಲ ಸಿದ್ಧ. ಎಲ್ಲಾ ಚೀಲ ಪ್ಯಾಕ್ ಆದಾಗ ನಿಮ್ಮ ಸ್ಟಾಪ್ ತೆರೆಯುತ್ತದೆ.'],
  checkAgain: ['Check again', 'फिर से देखें', 'ಮತ್ತೆ ನೋಡಿ'],
  takePhoto: ['Take photo', 'फ़ोटो खींचें', 'ಫೋಟೋ ತೆಗೆಯಿರಿ'],
  takePhotoNote: ['Photo of the food at this place', 'यहाँ रखे खाने की फ़ोटो', 'ಇಲ್ಲಿ ಇಟ್ಟ ಊಟದ ಫೋಟೋ'],
  photoTaken: ['Photo taken', 'फ़ोटो हो गई', 'ಫೋಟೋ ಆಯಿತು'],
  retake: ['Take again', 'फिर से खींचें', 'ಮತ್ತೆ ತೆಗೆಯಿರಿ'],
  photoFirst: ['Take photo first', 'पहले फ़ोटो खींचें', 'ಮೊದಲು ಫೋಟೋ ತೆಗೆಯಿರಿ'],
  photoSaving: ['Saving photo…', 'फ़ोटो सेव हो रही है…', 'ಫೋಟೋ ಉಳಿಸಲಾಗುತ್ತಿದೆ…'],
  sendWa: ['Send photo on WhatsApp', 'WhatsApp पर फ़ोटो भेजें', 'WhatsApp ನಲ್ಲಿ ಫೋಟೋ ಕಳುಹಿಸಿ'],
  sentWa: ['Sent on WhatsApp', 'WhatsApp पर भेज दिया', 'WhatsApp ನಲ್ಲಿ ಕಳುಹಿಸಲಾಗಿದೆ'],
  sendAgain: ['Send again', 'फिर से भेजें', 'ಮತ್ತೆ ಕಳುಹಿಸಿ'],
  newStops: ['New: {n} added since you last looked', 'नया: पिछली बार के बाद {n} जुड़ा', 'ಹೊಸದು: ಕಳೆದ ಬಾರಿ ನೋಡಿದ ಮೇಲೆ {n} ಸೇರಿದೆ'],
  liveList: ['This list updates by itself every minute. Use only this app, not a printed or shared list.', 'यह लिस्ट हर मिनट अपने आप अपडेट होती है। सिर्फ़ यही ऐप इस्तेमाल करें, छपी या भेजी हुई लिस्ट नहीं।', 'ಈ ಪಟ್ಟಿ ಪ್ರತಿ ನಿಮಿಷ ತಾನಾಗಿ ಅಪ್‌ಡೇಟ್ ಆಗುತ್ತದೆ. ಈ ಆ್ಯಪ್ ಮಾತ್ರ ಬಳಸಿ, ಪ್ರಿಂಟ್ ಅಥವಾ ಕಳುಹಿಸಿದ ಪಟ್ಟಿ ಬೇಡ.'],
  repack: ['Changed after packing: was {x} kg, now {y} kg', 'पैकिंग के बाद बदला: पहले {x} kg, अब {y} kg', 'ಪ್ಯಾಕಿಂಗ್ ನಂತರ ಬದಲಾಗಿದೆ: ಮೊದಲು {x} kg, ಈಗ {y} kg'],
  repackSub: ['Pack this bag again.', 'यह थैला फिर से पैक करें।', 'ಈ ಚೀಲ ಮತ್ತೆ ಪ್ಯಾಕ್ ಮಾಡಿ.'],
  waitOffice: ['Waiting for the office', 'ऑफ़िस का इंतज़ार', 'ಆಫೀಸ್‌ಗಾಗಿ ಕಾಯುತ್ತಿದೆ'],
  // easier screens (2026-12-17): help guide, read aloud, numbered steps, one open card, change stop order
  help: ['Help', 'मदद', 'ಸಹಾಯ'],
  listen: ['Listen', 'सुनें', 'ಕೇಳಿ'],
  gotIt: ['OK, got it', 'ठीक है, समझ गया', 'ಸರಿ, ಅರ್ಥವಾಯಿತು'],
  howTo: ['How to use this page', 'यह पेज कैसे चलाएँ', 'ಈ ಪುಟ ಹೇಗೆ ಬಳಸುವುದು'],
  nowStep: ['Do this now', 'अभी यह करें', 'ಈಗ ಇದು ಮಾಡಿ'],
  stDelivered: ['Tap Delivered', 'डिलीवर दबाएँ', 'ಡೆಲಿವರಿ ಒತ್ತಿ'],
  photoOptional: ['Photo is saved. Sending it is optional.', 'फ़ोटो सेव हो गई। भेजना ज़रूरी नहीं।', 'ಫೋಟೋ ಉಳಿಸಲಾಗಿದೆ. ಕಳುಹಿಸುವುದು ಬೇಕಾದರೆ ಮಾತ್ರ.'],
  otherStops: ['Other stops. Tap a name to open it.', 'बाकी स्टॉप। खोलने के लिए नाम दबाएँ।', 'ಉಳಿದ ಸ್ಟಾಪ್. ತೆರೆಯಲು ಹೆಸರು ಒತ್ತಿ.'],
  stopNo: ['Stop {x}', 'स्टॉप {x}', 'ಸ್ಟಾಪ್ {x}'],
  changeOrder: ['Change order', 'क्रम बदलें', 'ಕ್ರಮ ಬದಲಿಸಿ'],
  orderHint: ['Move the stops up or down to the order you ride. Then tap Save.', 'जिस क्रम में आप जाते हैं, स्टॉप को ऊपर या नीचे करें। फिर सेव दबाएँ।', 'ನೀವು ಹೋಗುವ ಕ್ರಮಕ್ಕೆ ಸ್ಟಾಪ್ ಮೇಲೆ ಅಥವಾ ಕೆಳಗೆ ಸರಿಸಿ. ನಂತರ ಉಳಿಸಿ ಒತ್ತಿ.'],
  saveOrder: ['Save order', 'क्रम सेव करें', 'ಕ್ರಮ ಉಳಿಸಿ'],
  cancel: ['Cancel', 'रद्द करें', 'ರದ್ದು'],
  orderSaved: ['Order saved. It stays the same next time.', 'क्रम सेव हो गया। अगली बार भी यही रहेगा।', 'ಕ್ರಮ ಉಳಿಸಲಾಗಿದೆ. ಮುಂದಿನ ಸಲವೂ ಇದೇ ಇರುತ್ತದೆ.'],
  up: ['Up', 'ऊपर', 'ಮೇಲೆ'],
  down: ['Down', 'नीचे', 'ಕೆಳಗೆ'],
  bagsLeft: ['Bags still to pack. Tap one to open it.', 'बाकी थैले। खोलने के लिए दबाएँ।', 'ಉಳಿದ ಚೀಲ. ತೆರೆಯಲು ಒತ್ತಿ.'],
  packedList: ['Packed', 'पैक हो गए', 'ಪ್ಯಾಕ್ ಆಗಿದೆ'],
  kWhat: ['What to make', 'क्या बनाना है', 'ಏನು ಮಾಡಬೇಕು'],
  nextTo: ['Next: {x}', 'अगला: {x}', 'ಮುಂದೆ: {x}'],
  stepOf: ['Step {x} of {y}', 'स्टेप {x} / {y}', 'ಹಂತ {x} / {y}'],
  g_run1: ['Pick your route. Wait until all its bags are packed.', 'अपना रूट चुनें। उसके सारे थैले पैक होने तक रुकें।', 'ನಿಮ್ಮ ರೂಟ್ ಆರಿಸಿ. ಎಲ್ಲಾ ಚೀಲ ಪ್ಯಾಕ್ ಆಗುವವರೆಗೆ ಕಾಯಿರಿ.'],
  g_run2: ['Only one stop is open. Tap Map to find the place. Tap Call if you cannot find it.', 'एक समय में एक स्टॉप खुला रहता है। जगह ढूँढने के लिए मैप दबाएँ। न मिले तो फ़ोन दबाएँ।', 'ಒಂದು ಸಲಕ್ಕೆ ಒಂದು ಸ್ಟಾಪ್ ತೆರೆದಿರುತ್ತದೆ. ಸ್ಥಳ ಹುಡುಕಲು ನಕ್ಷೆ ಒತ್ತಿ. ಸಿಗದಿದ್ದರೆ ಕರೆ ಒತ್ತಿ.'],
  g_run3: ['Put the food down. Take a photo of it.', 'खाना रखें। उसकी फ़ोटो खींचें।', 'ಊಟ ಇಡಿ. ಅದರ ಫೋಟೋ ತೆಗೆಯಿರಿ.'],
  g_run4: ['Tap the green Delivered button. The next stop opens by itself.', 'हरा "डिलीवर हो गया" बटन दबाएँ। अगला स्टॉप अपने आप खुलेगा।', 'ಹಸಿರು "ಡೆಲಿವರಿ ಆಯಿತು" ಬಟನ್ ಒತ್ತಿ. ಮುಂದಿನ ಸ್ಟಾಪ್ ತಾನಾಗಿ ತೆರೆಯುತ್ತದೆ.'],
  g_run5: ['You ride in a different order? Tap Change order and move the stops up or down.', 'आप अलग क्रम में जाते हैं? "क्रम बदलें" दबाकर स्टॉप ऊपर-नीचे करें।', 'ನೀವು ಬೇರೆ ಕ್ರಮದಲ್ಲಿ ಹೋಗುತ್ತೀರಾ? "ಕ್ರಮ ಬದಲಿಸಿ" ಒತ್ತಿ ಸ್ಟಾಪ್ ಮೇಲೆ-ಕೆಳಗೆ ಸರಿಸಿ.'],
  g_go1: ['Tap Start going when you leave. The customer gets a message.', 'निकलते समय "निकलें" दबाएँ। ग्राहक को खबर जाएगी।', 'ಹೊರಡುವಾಗ "ಹೊರಡಿ" ಒತ್ತಿ. ಗ್ರಾಹಕರಿಗೆ ಸಂದೇಶ ಹೋಗುತ್ತದೆ.'],
  g_pack1: ['Pick a route at the top. Pack one route at a time.', 'ऊपर एक रूट चुनें। एक बार में एक रूट पैक करें।', 'ಮೇಲೆ ಒಂದು ರೂಟ್ ಆರಿಸಿ. ಒಂದು ಸಲಕ್ಕೆ ಒಂದು ರೂಟ್ ಪ್ಯಾಕ್ ಮಾಡಿ.'],
  g_pack2: ['The big card is one place: how many bags, and how many kg.', 'बड़ा कार्ड एक जगह का है: कितने थैले और कितने kg।', 'ದೊಡ್ಡ ಕಾರ್ಡ್ ಒಂದು ಸ್ಥಳದ್ದು: ಎಷ್ಟು ಚೀಲ, ಎಷ್ಟು kg.'],
  g_pack3: ['Pack the bags, then tap the green Packed button. The next place opens.', 'थैले पैक करें, फिर हरा "पैक हो गया" दबाएँ। अगली जगह खुलेगी।', 'ಚೀಲ ಪ್ಯಾಕ್ ಮಾಡಿ, ನಂತರ ಹಸಿರು "ಪ್ಯಾಕ್ ಆಯಿತು" ಒತ್ತಿ. ಮುಂದಿನ ಸ್ಥಳ ತೆರೆಯುತ್ತದೆ.'],
  g_pack4: ['When every bag on the route is packed, the runner can go.', 'रूट के सारे थैले पैक होने पर रनर जा सकता है।', 'ರೂಟ್‌ನ ಎಲ್ಲಾ ಚೀಲ ಪ್ಯಾಕ್ ಆದ ಮೇಲೆ ರನ್ನರ್ ಹೋಗಬಹುದು.'],
  g_kit1: ['Step 1: see what to make.', 'पहला: देखें क्या बनाना है।', 'ಹಂತ 1: ಏನು ಮಾಡಬೇಕು ನೋಡಿ.'],
  g_kit2: ['Step 2: weigh each thing. Tap it when it is weighed.', 'दूसरा: हर चीज़ तौलें। तौलने के बाद उसे दबाएँ।', 'ಹಂತ 2: ಪ್ರತಿಯೊಂದನ್ನು ತೂಕ ಮಾಡಿ. ತೂಕ ಆದ ಮೇಲೆ ಅದನ್ನು ಒತ್ತಿ.'],
  g_kit3: ['Step 3: pack each customer\'s bag. Tap Packed.', 'तीसरा: हर ग्राहक का थैला पैक करें। "पैक हो गया" दबाएँ।', 'ಹಂತ 3: ಪ್ರತಿ ಗ್ರಾಹಕರ ಚೀಲ ಪ್ಯಾಕ್ ಮಾಡಿ. "ಪ್ಯಾಕ್ ಆಯಿತು" ಒತ್ತಿ.'],
  g_cook1: ['Tap Start cooking when you start.', 'खाना बनाना शुरू करते समय "शुरू करें" दबाएँ।', 'ಅಡುಗೆ ಶುರು ಮಾಡುವಾಗ "ಶುರು ಮಾಡಿ" ಒತ್ತಿ.'],
  g_cook2: ['Each pot shows what goes in it. Put in exactly that much.', 'हर बर्तन पर लिखा है उसमें क्या डालना है। उतना ही डालें।', 'ಪ್ರತಿ ಪಾತ್ರೆಗೆ ಏನು ಹಾಕಬೇಕು ಎಂದು ತೋರಿಸಿದೆ. ಅಷ್ಟೇ ಹಾಕಿ.'],
  g_cook3: ['When a pot is cooked, tap Pot done.', 'बर्तन पक जाए तो "बर्तन हो गया" दबाएँ।', 'ಪಾತ್ರೆ ಬೆಂದ ಮೇಲೆ "ಪಾತ್ರೆ ಮುಗಿಯಿತು" ಒತ್ತಿ.'],
  // one screen per route (2026-12-21): 1 pack, 2 deliver; one button for photo + delivered
  packDeliver: ['Pack & deliver', 'पैक और डिलीवरी', 'ಪ್ಯಾಕ್ ಮತ್ತು ಡೆಲಿವರಿ'],
  step1Pack: ['Pack the bags', 'थैले पैक करें', 'ಚೀಲ ಪ್ಯಾಕ್ ಮಾಡಿ'],
  step2Go: ['Deliver', 'डिलीवर करें', 'ಡೆಲಿವರಿ ಮಾಡಿ'],
  tapBag: ['Tap a bag when it is packed.', 'थैला पैक हो जाए तो उसे दबाएँ।', 'ಚೀಲ ಪ್ಯಾಕ್ ಆದ ಮೇಲೆ ಅದನ್ನು ಒತ್ತಿ.'],
  lockedGo: ['Opens when every bag is packed', 'सारे थैले पैक होने पर खुलेगा', 'ಎಲ್ಲಾ ಚೀಲ ಪ್ಯಾಕ್ ಆದಾಗ ತೆರೆಯುತ್ತದೆ'],
  routePackedGo: ['Every bag is packed. The runner can go.', 'सारे थैले पैक हो गए। रनर जा सकता है।', 'ಎಲ್ಲಾ ಚೀಲ ಪ್ಯಾಕ್ ಆಯಿತು. ರನ್ನರ್ ಹೋಗಬಹುದು.'],
  packedShort: ['packed', 'पैक', 'ಪ್ಯಾಕ್'],
  photoDone: ['Photo & Delivered', 'फ़ोटो और डिलीवर', 'ಫೋಟೋ ಮತ್ತು ಡೆಲಿವರಿ'],
  photoDoneNote: ['Put the food down and take its photo. That is all.', 'खाना रखें और उसकी फ़ोटो खींचें। बस।', 'ಊಟ ಇಟ್ಟು ಅದರ ಫೋಟೋ ತೆಗೆಯಿರಿ. ಅಷ್ಟೇ.'],
  send: ['Send', 'भेजें', 'ಕಳುಹಿಸಿ'],
  settings: ['Language, sound and my days', 'भाषा, आवाज़ और मेरे दिन', 'ಭಾಷೆ, ಧ್ವನಿ ಮತ್ತು ನನ್ನ ದಿನಗಳು'],
  g_f1: ['Pick your route at the top.', 'ऊपर अपना रूट चुनें।', 'ಮೇಲೆ ನಿಮ್ಮ ರೂಟ್ ಆರಿಸಿ.'],
  g_f2: ['Step 1: pack each bag and tap it. Step 2 opens when all bags are packed.', 'पहला: हर थैला पैक करें और उसे दबाएँ। सारे थैले पैक होने पर दूसरा खुलेगा।', 'ಹಂತ 1: ಪ್ರತಿ ಚೀಲ ಪ್ಯಾಕ್ ಮಾಡಿ ಅದನ್ನು ಒತ್ತಿ. ಎಲ್ಲಾ ಪ್ಯಾಕ್ ಆದಾಗ ಹಂತ 2 ತೆರೆಯುತ್ತದೆ.'],
  g_f3: ['Step 2: tap Map to find the place. Tap Call if you cannot find it.', 'दूसरा: जगह ढूँढने के लिए मैप दबाएँ। न मिले तो कॉल दबाएँ।', 'ಹಂತ 2: ಸ್ಥಳ ಹುಡುಕಲು ಮ್ಯಾಪ್ ಒತ್ತಿ. ಸಿಗದಿದ್ದರೆ ಕಾಲ್ ಒತ್ತಿ.'],
  g_f4: ['Put the food down. Tap the green Photo & Delivered button and take the photo. The next stop opens by itself.', 'खाना रखें। हरा "फ़ोटो और डिलीवर" दबाकर फ़ोटो खींचें। अगला स्टॉप अपने आप खुलेगा।', 'ಊಟ ಇಡಿ. ಹಸಿರು "ಫೋಟೋ ಮತ್ತು ಡೆಲಿವರಿ" ಒತ್ತಿ ಫೋಟೋ ತೆಗೆಯಿರಿ. ಮುಂದಿನ ಸ್ಟಾಪ್ ತಾನಾಗಿ ತೆರೆಯುತ್ತದೆ.'],
}
const IDX = { en: 0, hi: 1, kn: 2 }

/** t('foodGivenTo', { x: name }). Values are put in as given, so escape them first. */
export function t(key, vars = {}) {
  const row = W[key]
  if (!row) return key
  return (row[IDX[lang()]] || row[0]).replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''))
}

// Common ingredients, so kitchen staff can read them in their language under the English name.
const FOOD = [
  [/chicken/, 'चिकन', 'ಚಿಕನ್'], [/mutton/, 'मटन', 'ಮಟನ್'], [/fish/, 'मछली', 'ಮೀನು'], [/egg/, 'अंडा', 'ಮೊಟ್ಟೆ'],
  [/rice/, 'चावल', 'ಅಕ್ಕಿ'], [/water/, 'पानी', 'ನೀರು'], [/pumpkin/, 'कद्दू', 'ಕುಂಬಳಕಾಯಿ'], [/carrot/, 'गाजर', 'ಕ್ಯಾರೆಟ್'],
  [/spinach|palak/, 'पालक', 'ಪಾಲಕ್ ಸೊಪ್ಪು'], [/beans/, 'बीन्स', 'ಬೀನ್ಸ್'], [/sweet potato/, 'शकरकंद', 'ಗೆಣಸು'], [/potato/, 'आलू', 'ಆಲೂಗಡ್ಡೆ'],
  [/turmeric|haldi/, 'हल्दी', 'ಅರಿಶಿನ'], [/salt/, 'नमक', 'ಉಪ್ಪು'], [/oil/, 'तेल', 'ಎಣ್ಣೆ'], [/ghee/, 'घी', 'ತುಪ್ಪ'],
  [/curd/, 'दही', 'ಮೊಸರು'], [/milk/, 'दूध', 'ಹಾಲು'], [/ragi/, 'रागी', 'ರಾಗಿ'], [/oats/, 'ओट्स', 'ಓಟ್ಸ್'], [/dal|lentil/, 'दाल', 'ಬೇಳೆ'],
  [/vegetable|veggies/, 'सब्ज़ी', 'ತರಕಾರಿ'], [/^veg\b/, 'वेज', 'ವೆಜ್'],
]
/** "Boneless chicken" → "चिकन" in Hindi; '' in English or when no word is known. */
export function foodWord(name) {
  const l = lang()
  if (l === 'en') return ''
  let n = String(name).toLowerCase()
  const found = []
  for (const [re, hi, kn] of FOOD) {
    const m = n.match(re)
    if (m) {
      found.push([m.index, l === 'hi' ? hi : kn])
      n = n.replace(re, (s) => ' '.repeat(s.length))
    }
  }
  return found.sort((a, b) => a[0] - b[0]).map((f) => f[1]).join(' + ')
}

/** Bottom-bar and strip names for staff, in their language. */
const NAV = { kitchen: 'kitchen', deliveries: 'deliveries', 'cf-production': 'production', 'cf-packing': 'packing' }
export const navLabel = (id) => (NAV[id] && lang() !== 'en' ? t(NAV[id]) : '')
