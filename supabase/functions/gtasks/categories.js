// Category catalog, in supermarket walking order, plus keyword → emoji/category guesses.
export const CATEGORIES = [
  { id: 'fruit', emoji: '🍎', he: 'פירות', en: 'Fruit' },
  { id: 'produce', emoji: '🥦', he: 'ירקות', en: 'Vegetables' },
  { id: 'bakery', emoji: '🍞', he: 'לחם ומאפים', en: 'Bakery' },
  { id: 'dairy', emoji: '🧀', he: 'מוצרי חלב וביצים', en: 'Dairy & eggs' },
  { id: 'deli', emoji: '🥙', he: 'מעדנייה וסלטים', en: 'Deli & salads' },
  { id: 'meat', emoji: '🍗', he: 'בשר, עוף ודגים', en: 'Meat & fish' },
  { id: 'grains', emoji: '🍝', he: 'פסטה, אורז וקטניות', en: 'Pasta, rice & legumes' },
  { id: 'canned', emoji: '🥫', he: 'שימורים', en: 'Canned & jarred' },
  { id: 'baking', emoji: '🧁', he: 'אפייה', en: 'Baking' },
  { id: 'nuts', emoji: '🥜', he: 'פירות יבשים ואגוזים', en: 'Nuts & dried fruit' },
  { id: 'spices', emoji: '🧂', he: 'תבלינים, רטבים ושמנים', en: 'Spices, sauces & oils' },
  { id: 'breakfast', emoji: '🥣', he: 'דגני בוקר, ממרחים וקפה', en: 'Cereal, spreads & coffee' },
  { id: 'pantry', emoji: '🫙', he: 'מזווה', en: 'Pantry' },
  { id: 'snacks', emoji: '🍫', he: 'חטיפים ומתוקים', en: 'Snacks & sweets' },
  { id: 'drinks', emoji: '🥤', he: 'שתייה', en: 'Drinks' },
  { id: 'frozen', emoji: '🧊', he: 'קפואים', en: 'Frozen' },
  { id: 'cleaning', emoji: '🧽', he: 'ניקיון וכביסה', en: 'Cleaning' },
  { id: 'disposables', emoji: '🥡', he: 'חד-פעמי ואריזה', en: 'Disposables & wraps' },
  { id: 'hygiene', emoji: '🧴', he: 'טיפוח והיגיינה', en: 'Personal care' },
  { id: 'pharm', emoji: '💊', he: 'בריאות ותרופות', en: 'Health & pharmacy' },
  { id: 'baby', emoji: '🍼', he: 'תינוקות', en: 'Baby' },
  { id: 'pets', emoji: '🐾', he: 'חיות מחמד', en: 'Pets' },
  { id: 'home', emoji: '🏠', he: 'לבית', en: 'Household' },
  { id: 'other', emoji: '🛒', he: 'שונות', en: 'Other' },
];
export const CAT = Object.fromEntries(CATEGORIES.map(c => [c.id, c]));

// [category, emoji, keywords...]  Keywords are matched against normalized words / prefixes.
const RULES = [
  ['produce','🍅','עגבני','tomato'], ['produce','🥒','מלפפו','cucumber'], ['produce','🥕','גזר','carrot'],
  ['produce','🧅','בצל','onion'], ['produce','🧄','שום','garlic'], ['produce','🥔','תפוא','תפוח אדמה','תפוחי אדמה','תפודים','potato'],
  ['produce','🍠','בטטה','sweet potato'], ['produce','🫑','פלפל','pepper'], ['produce','🥬','חסה','כרוב','lettuce','cabbage'],
  ['produce','🥦','ברוקולי','כרובית','broccoli','cauliflower'], ['produce','🍆','חציל','eggplant','aubergine'],
  ['produce','🥒','קישוא','zucchini'], ['produce','🍄','פטרי','mushroom'], ['produce','🌿','פטרוזיליה','כוסברה','שמיר','נענע','בזיליקום','parsley','cilantro','coriander','dill','mint','basil'],
  ['fruit','🍋','לימו','lemon'], ['fruit','🍎','תפוח','תפוחים','apple'], ['fruit','🍌','בננ','banana'],
  ['fruit','🍊','תפוז','קלמנטינ','orange','clementine','mandarin'], ['fruit','🍇','ענב','grape'],
  ['fruit','🍓','תות','strawberr'], ['fruit','🍉','אבטיח','watermelon'], ['fruit','🍈','מלון','melon'],
  ['fruit','🥑','אבוקדו','avocado'], ['fruit','🍐','אגס','pear'], ['fruit','🥭','מנגו','mango'],
  ['fruit','🍑','אפרסק','נקטרינ','peach','nectarine'], ['fruit','🍒','דובדבנ','cherr'], ['fruit','🥝','קיווי','kiwi'],
  ['fruit','🍍','אננס','pineapple'], ['fruit','🫐','אוכמני','blueberr'], ['produce','🥬','תרד','spinach'],
  ['produce','🫚','ג׳ינג׳ר','גינגר','ginger'], ['produce','🌽','תירס','corn'], ['fruit','🍋‍🟩','ליים','lime'],
  ['produce','🥗','סלרי','celery'], ['produce','🎃','דלעת','pumpkin'], ['produce','🥬','ארוגולה','רוקט','arugula'],
  ['bakery','🍞','לחם','bread'], ['bakery','🥖','באגט','baguette'], ['bakery','🥯','בייגל','bagel'],
  ['bakery','🫓','פית','pita'], ['bakery','🫓','לאפה','טורטי','wrap','tortilla'], ['bakery','🥐','קרואסו','croissant'],
  ['bakery','🍞','חלה','challah'], ['bakery','🍞','לחמני','roll','buns'], ['bakery','🍰','עוגה','עוגות','cake'],
  ['dairy','🥛','חלב','milk'], ['dairy','🥚','ביצ','egg'], ['dairy','🧀','גבינ','cheese'], ['dairy','🧀','קוטג','cottage'],
  ['dairy','🥣','יוגורט','yogurt','yoghurt'], ['dairy','🧈','חמאה','butter'], ['dairy','🥛','שמנת','cream'],
  ['dairy','🥛','לבנה','labneh'], ['dairy','🍮','מעדן','מילקי','pudding'], ['dairy','🥛','בולגרית','צפתית','פטה','feta'],
  ['dairy','🧀','מוצרלה','צהובה','פרמזן','mozzarella','parmesan','cheddar'], ['dairy','🥛','אשל','גיל','leben'],
  ['meat','🍗','עוף','chicken'], ['meat','🍗','שניצל','schnitzel'], ['meat','🥩','בשר','בקר','סטייק','אנטריקוט','beef','steak','meat'],
  ['meat','🍔','טחון','קציצ','ground','burger','המבורגר'], ['meat','🐟','דג','סלמון','טונה טרייה','fish','salmon'],
  ['meat','🍗','כרעיים','פרגיות','חזה','שוקיים','thigh','breast','drumstick'], ['meat','🌭','נקניקי','sausage','hot dog'],
  ['meat','🦃','הודו','turkey'],
  ['deli','🥙','חומוס','hummus'], ['breakfast','🫙','טחינה','tahini'], ['deli','🍆','באבגנוש','baba'], ['deli','🥓','פסטרמה','נקניק','salami','pastrami','ham'],
  ['deli','🫒','זית','olive'], ['deli','🥒','חמוצ','pickle'], ['deli','🥗','סלט','salad'],
  ['grains','🍝','פסטה','ספגטי','פתיתים','אטריות','נודלס','pasta','spaghetti','noodle'], ['grains','🍚','אורז','rice'], ['grains','🧀','מק אנד','mac and cheese','mac & cheese'],
  ['produce','🫛','שעועית ירוקה','green beans','green bean','string beans'],
  ['grains','🫘','שעועית','עדשים','חומוס יבש','גרגרי חומוס','beans','lentil','chickpea'], ['canned','🥫','שימור','רסק','רכז','קופסת','עגבניות מרוסקות','עגבניות קצוצות','עגבניות מיובשות','קרם קוקוס','חלב קוקוס','תירס שימורים','canned','can of','tomato paste','coconut milk'], ['canned','🍳','שקשוקה','shakshuka'],
  ['canned','🐟','טונה','tuna'], ['baking','🌾','קמח','flour'], ['baking','🍬','סוכר','אבקת סוכר','sugar'], ['spices','🫒','שמן','oil'], ['spices','🌻','שמן קנולה','קנולה','שמן חמניות','canola','sunflower'],
  ['grains','🥣','קוסקוס','בורגול','קינואה','couscous','bulgur','quinoa'], ['baking','🍞','פירורי לחם','פנקו','breadcrumb','panko'],
  ['breakfast','🍯','דבש','honey'], ['nuts','🥜','אגוז','שקדים','קשיו','בוטנים','פיסטוק','nuts','almond','cashew','peanut','pistachio'], ['nuts','🌰','ערמונים','chestnut'], ['nuts','🫘','צימוקים','פירות יבשים','מיובש','raisins','dried'],
  ['pantry','🍲','מרק','אבקת מרק','soup','stock'], ['baking','🧁','שמרים','אבקת אפייה','סודה לשתייה','תמצית','וניל','קקאו','שוקולד צ׳יפס','ג׳לטין','yeast','baking','vanilla','cocoa'],
  ['spices','🧂','מלח','salt'], ['spices','🧂','כמון','cumin'], ['spices','🌶️','פפריקה','כורכום','קינמון','תבלין','paprika','turmeric','cinnamon','spice'],
  ['spices','🍅','קטשופ','ketchup'], ['spices','🫙','מיונז','mayo'], ['spices','🫙','חרדל','mustard'], ['spices','🍶','סויה','soy'],
  ['spices','🫙','חומץ','vinegar'], ['spices','🌶️','רוטב','sauce','ממרח שום','סילאן','silan'],
  ['breakfast','🥣','קורנפלקס','דגני','גרנולה','שיבולת','cereal','granola','oat'], ['breakfast','🍫','שוקולד למריחה','נוטלה','nutella'],
  ['breakfast','🍓','ריבה','jam'], ['breakfast','🥜','חמאת בוטנים','peanut butter'], ['breakfast','☕','קפה','coffee','נס'],
  ['breakfast','🍵','תה','tea'],
  ['snacks','🍫','שוקולד','chocolate'], ['snacks','🍪','עוגיות','עוגיה','cookie','biscuit'], ['snacks','🥨','במבה','ביסלי','צ׳יפס','ציפס','chips','crisps','pretzel','בייגלה'],
  ['snacks','🍬','סוכריות','ממתק','candy','sweets'], ['snacks','🍦','גלידה','ice cream'], ['snacks','🍿','פופקורן','popcorn'],
  ['snacks','🍘','קרקר','פריכיות','cracker','rice cake'], ['snacks','🌰','גרעינים','seeds'],
  ['drinks','💧','מים','מינרלים','water'], ['drinks','🥤','קולה','ספרייט','סודה','מוגז','cola','soda','sprite'],
  ['drinks','🧃','מיץ','juice','פטל'], ['drinks','🥤','פנטה','קוקה','זירו','fanta','coke'], ['drinks','🍷','יין','wine'], ['drinks','🍺','בירה','beer'], ['drinks','🥛','חלב שקדים','חלב סויה','חלב שיבולת','oat milk','almond milk','soy milk'],
  ['frozen','🧊','קפוא','frozen'], ['frozen','🍕','פיצה','pizza'], ['frozen','🫛','אפונה','peas'], ['frozen','🥟','בורקס','burekas','dumpling','כיסונים'],
  ['frozen','🍟','צ׳יפס קפוא','צ׳יפס פריזר','פריזר','fries'], ['frozen','🧅','טבעות בצל','onion rings'], ['frozen','🍦','ארטיק','popsicle'],
  ['cleaning','🧻','נייר טואלט','טואלט','toilet paper'], ['cleaning','🧻','מגבות נייר','נייר סופג','paper towel'],
  ['cleaning','🧼','סבון כלים','נוזל כלים','dish soap'], ['cleaning','🧺','אבקת כביסה','ג׳ל כביסה','מרכך','detergent','laundry','softener'],
  ['cleaning','🧽','ספוג','sponge'], ['cleaning','🧴','אקונומיקה','בליץ','מנקה','סנו','bleach','cleaner'],
  ['disposables','🗑️','שקיות זבל','שקית זבל','garbage bag','trash bag','bin bag'], ['disposables','📦','נייר כסף','ניילון נצמד','foil','cling'], ['disposables','📜','נייר אפייה','baking paper'], ['disposables','🛍️','שקיות','bags'], ['disposables','🥤','חד"פ','חד פעמי','כוסות','צלחות','מפיות','סכו"ם','disposable','cups','plates','napkins'],
  ['cleaning','🧽','מטליות','wipes'], ['cleaning','🍽️','טבליות למדיח','מדיח','dishwasher'],
  ['hygiene','🧴','שמפו','shampoo'], ['hygiene','🧴','מרכך שיער','conditioner'], ['hygiene','🧼','סבון','soap'],
  ['hygiene','🪥','משחת שיניים','מברשת שיניים','toothpaste','toothbrush'], ['hygiene','🧴','דאודורנט','deodorant'],
  ['hygiene','🧻','טישו','tissues'], ['hygiene','🪒','סכין גילוח','razor'], ['hygiene','🧴','קרם','cream','lotion'],
  ['pharm','🩹','פלסטר','bandaid','plaster'], ['pharm','💊','אקמול','נורופן','תרופ','vitamin','ויטמין','לציטין','אומגה','טרילפטין','medicine','omega'],
  ['hygiene','🧽','תחבושות','טמפונים','pads','tampon'],
  ['baby','🩲','חיתול','האגיס','טיטולים','diaper','nappies'], ['baby','🧻','מגבונים','baby wipes'], ['baby','🍼','מטרנה','סימילאק','formula'],
  ['pets','🐶','אוכל לכלב','כלב','dog'], ['pets','🐱','אוכל לחתול','חתול','חול לחתול','cat'],
  ['home','💡','נורה','נורות','bulb'], ['home','🔋','סוללות','בטריות','batter'], ['home','🕯️','נרות','candle'],
  ['produce','🫜','סלק','beet'], ['produce','🥬','קולורבי','kohlrabi'],
  ['dairy','🧀','צ׳דר','צדר','גאודה','עזים'], ['meat','🫘','טופו','tofu'],
  ['spices','🍛','מחית','קארי','curry'], ['spices','🧂','פלפל שחור','black pepper'],
  ['breakfast','🍁','מייפל','maple'], ['breakfast','🍫','טעמי'], ['breakfast','☕','טייסטרס','נס קפה','decaf'],
  ['snacks','🍫','טוויסט','קראנץ','חטיפ','bar','snack'], ['snacks','🍬','טיק טק','סוכריות','מסטיק','candy','gum'], ['snacks','🍪','פתי בר','ביסקוויט','וופל','wafer'],
  ['cleaning','🧽','רסס','מבריק','סנו'], ['cleaning','🪣','ריצפז','רצפות','floor'], ['cleaning','🚿','אנטיקאלק','limescale'], ['cleaning','🧤','כפפות','gloves'], ['cleaning','🪟','מנקה חלונות','חלונות','window'],
  ['hygiene','👂','מקלות אוזניים','cotton buds'], ['hygiene','🎀','גומיות','hair ties'], ['produce','🫑','גמבה'], ['spices','🌶️','פלפל צ׳ומה','צ׳ומה','חריף','harissa','chili'], ['spices','🍶','רוטב טריאקי','טריאקי','teriyaki'], ['breakfast','🍫','נוטלה','ממרח שוקולד','nutella'], ['nuts','🌴','תמרים','dates'], ['fruit','🍑','שזיף','plum'], ['hygiene','🧴','אלכוג׳ל','ג׳ל ידיים','פינצטה','קיסמים','hand gel','cotton buds','tweezers'],
  ['baby','🍼','תמ\"ל'], ['baby','👶','מוצצ','pacifier'], ['baby','🧴','משחת החתלה','משחה','diaper cream'], ['baby','🧷','משטחי החתלה','משטחי','changing pad'],
  ['home','🛏️','כריות','מצעים','pillow'],
];

export function stripNorm(s) {
  return s.normalize('NFKC').toLowerCase()
    .replace(/[֑-ׇ]/g, '')
    .replace(/[״"]/g, '"').replace(/[׳'`’]/g, "'")
    .replace(/ם/g, 'מ').replace(/ן/g, 'נ').replace(/ץ/g, 'צ').replace(/ף/g, 'פ').replace(/ך/g, 'כ')
    .replace(/[.,!?()\[\]{}:;_\-–—/\\*]+/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

const PREPARED = RULES.map(([cat, emoji, ...kws]) => ({ cat, emoji, kws: kws.map(stripNorm) }))
  // longer keywords first so "חלב שקדים" beats "חלב"
  .flatMap(r => r.kws.map(k => ({ cat: r.cat, emoji: r.emoji, k })))
  .sort((a, b) => b.k.length - a.k.length);

// Hebrew ↔ English names of the same product ("cucumbers" = "מלפפונים"), taken from the rules above.
// Only rules naming one product are used (one Hebrew or one English keyword), and the whole name has to
// be that keyword (plus a short plural ending), so "חלב שיבולת" never matches plain "milk".
const HEB = /[\u0590-\u05ff]/;
const PAIRS = RULES.map(([, , ...kws]) => {
  const k = kws.map(stripNorm), he = k.filter(x => HEB.test(x)), en = k.filter(x => !HEB.test(x));
  return he.length && en.length && (he.length === 1 || en.length === 1) ? k : null;
});
export function transKey(name) {
  const n = stripNorm(name);
  for (let i = 0; i < PAIRS.length; i++) {
    const kws = PAIRS[i]; if (!kws) continue;
    for (const k of kws) if (n === k || (!n.includes(' ') && !k.includes(' ') && n.startsWith(k) && n.length - k.length <= 3)) return 'r' + i;
  }
  return null;
}

export function guess(name) {
  const n = ' ' + stripNorm(name) + ' ';
  let best = null;
  for (const r of PREPARED) {
    // keyword must start a word (optionally after a ה/ו prefix)
    for (const pre of [' ', ' ה', ' ו']) {
      const i = n.indexOf(pre + r.k);
      if (i >= 0 && (!best || i < best.i || (i === best.i && r.k.length > best.k.length))) best = { i, k: r.k, cat: r.cat, emoji: r.emoji };
    }
  }
  return best ? { category: best.cat, emoji: best.emoji } : { category: 'other', emoji: null };
}

export function emojiFor(item) {
  return guess(item.name).emoji || CAT[item.category]?.emoji || '🛒';
}
