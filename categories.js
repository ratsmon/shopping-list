// Category catalog, in supermarket walking order, plus keyword → emoji/category guesses.
export const CATEGORIES = [
  { id: 'produce', emoji: '🥦', he: 'ירקות ופירות', en: 'Fruit & veg' },
  { id: 'bakery', emoji: '🍞', he: 'לחם ומאפים', en: 'Bakery' },
  { id: 'dairy', emoji: '🧀', he: 'מוצרי חלב וביצים', en: 'Dairy & eggs' },
  { id: 'meat', emoji: '🍗', he: 'בשר, עוף ודגים', en: 'Meat & fish' },
  { id: 'deli', emoji: '🥙', he: 'מעדנייה וסלטים', en: 'Deli & spreads' },
  { id: 'pantry', emoji: '🍝', he: 'מזווה', en: 'Pantry' },
  { id: 'spices', emoji: '🧂', he: 'תבלינים ורטבים', en: 'Spices & sauces' },
  { id: 'breakfast', emoji: '🥣', he: 'דגני בוקר וממרחים', en: 'Breakfast' },
  { id: 'snacks', emoji: '🍫', he: 'חטיפים ומתוקים', en: 'Snacks & sweets' },
  { id: 'drinks', emoji: '🥤', he: 'שתייה', en: 'Drinks' },
  { id: 'frozen', emoji: '🧊', he: 'קפואים', en: 'Frozen' },
  { id: 'cleaning', emoji: '🧽', he: 'ניקיון וכביסה', en: 'Cleaning' },
  { id: 'hygiene', emoji: '🧴', he: 'טיפוח והיגיינה', en: 'Personal care' },
  { id: 'baby', emoji: '🍼', he: 'תינוקות', en: 'Baby' },
  { id: 'pets', emoji: '🐾', he: 'חיות מחמד', en: 'Pets' },
  { id: 'home', emoji: '🏠', he: 'לבית', en: 'Household' },
  { id: 'other', emoji: '🛒', he: 'שונות', en: 'Other' },
];
export const CAT = Object.fromEntries(CATEGORIES.map(c => [c.id, c]));

// [category, emoji, keywords...]  Keywords are matched against normalized words / prefixes.
const RULES = [
  ['produce','🍅','עגבני','tomato'], ['produce','🥒','מלפפו','cucumber'], ['produce','🥕','גזר','carrot'],
  ['produce','🧅','בצל','onion'], ['produce','🧄','שום','garlic'], ['produce','🥔','תפוא','תפוח אדמה','תפודים','potato'],
  ['produce','🍠','בטטה','sweet potato'], ['produce','🫑','פלפל','pepper'], ['produce','🥬','חסה','כרוב','lettuce','cabbage'],
  ['produce','🥦','ברוקולי','כרובית','broccoli','cauliflower'], ['produce','🍆','חציל','eggplant','aubergine'],
  ['produce','🥒','קישוא','zucchini'], ['produce','🍄','פטרי','mushroom'], ['produce','🌿','פטרוזיליה','כוסברה','שמיר','נענע','בזיליקום','parsley','cilantro','coriander','dill','mint','basil'],
  ['produce','🍋','לימו','lemon'], ['produce','🍎','תפוח','תפוחים','apple'], ['produce','🍌','בננ','banana'],
  ['produce','🍊','תפוז','קלמנטינ','orange','clementine','mandarin'], ['produce','🍇','ענב','grape'],
  ['produce','🍓','תות','strawberr'], ['produce','🍉','אבטיח','watermelon'], ['produce','🍈','מלון','melon'],
  ['produce','🥑','אבוקדו','avocado'], ['produce','🍐','אגס','pear'], ['produce','🥭','מנגו','mango'],
  ['produce','🍑','אפרסק','נקטרינ','peach','nectarine'], ['produce','🍒','דובדבנ','cherr'], ['produce','🥝','קיווי','kiwi'],
  ['produce','🍍','אננס','pineapple'], ['produce','🫐','אוכמני','blueberr'], ['produce','🥬','תרד','spinach'],
  ['produce','🫚','ג׳ינג׳ר','גינגר','ginger'], ['produce','🌽','תירס','corn'], ['produce','🍋‍🟩','ליים','lime'],
  ['produce','🥗','סלרי','celery'], ['produce','🍠','דלעת','pumpkin'], ['produce','🥬','ארוגולה','רוקט','arugula'],
  ['bakery','🍞','לחם','bread'], ['bakery','🥖','באגט','baguette'], ['bakery','🥯','בייגל','bagel'],
  ['bakery','🫓','פית','pita'], ['bakery','🫓','לאפה','טורטי','wrap','tortilla'], ['bakery','🥐','קרואסו','croissant'],
  ['bakery','🍞','חלה','challah'], ['bakery','🍞','לחמני','roll','buns'], ['bakery','🍰','עוגה','עוגות','cake'],
  ['dairy','🥛','חלב','milk'], ['dairy','🥚','ביצ','egg'], ['dairy','🧀','גבינ','cheese'], ['dairy','🧀','קוטג','cottage'],
  ['dairy','🥛','יוגורט','yogurt','yoghurt'], ['dairy','🧈','חמאה','butter'], ['dairy','🥛','שמנת','cream'],
  ['dairy','🥛','לבנה','labneh'], ['dairy','🍮','מעדן','מילקי','pudding'], ['dairy','🥛','בולגרית','צפתית','פטה','feta'],
  ['dairy','🧀','מוצרלה','צהובה','פרמזן','mozzarella','parmesan','cheddar'], ['dairy','🥛','אשל','גיל','leben'],
  ['meat','🍗','עוף','chicken'], ['meat','🍗','שניצל','schnitzel'], ['meat','🥩','בשר','בקר','סטייק','אנטריקוט','beef','steak','meat'],
  ['meat','🍔','טחון','קציצ','ground','burger','המבורגר'], ['meat','🐟','דג','סלמון','טונה טרייה','fish','salmon'],
  ['meat','🍗','כרעיים','פרגיות','חזה','שוקיים','thigh','breast','drumstick'], ['meat','🌭','נקניקי','sausage','hot dog'],
  ['meat','🦃','הודו','turkey'],
  ['deli','🥙','חומוס','hummus'], ['deli','🥙','טחינה','tahini'], ['deli','🍆','באבגנוש','baba'], ['deli','🥓','פסטרמה','נקניק','salami','pastrami','ham'],
  ['deli','🫒','זית','olive'], ['deli','🥒','חמוצ','pickle'], ['deli','🥗','סלט','salad'],
  ['pantry','🍝','פסטה','ספגטי','פתיתים','pasta','spaghetti','noodle'], ['pantry','🍚','אורז','rice'],
  ['pantry','🫘','שעועית','עדשים','חומוס יבש','beans','lentil','chickpea'], ['pantry','🥫','שימור','רסק','קופסת','canned','can of','tomato paste'],
  ['pantry','🐟','טונה','tuna'], ['pantry','🌾','קמח','flour'], ['pantry','🍬','סוכר','sugar'], ['pantry','🫒','שמן','oil'],
  ['pantry','🥣','קוסקוס','בורגול','קינואה','couscous','bulgur','quinoa'], ['pantry','🍞','פירורי לחם','breadcrumb'],
  ['pantry','🍯','דבש','honey'], ['pantry','🥜','אגוז','שקדים','קשיו','בוטנים','nuts','almond','cashew','peanut'],
  ['pantry','🍲','מרק','אבקת מרק','soup','stock'], ['pantry','🧁','שמרים','אבקת אפייה','סודה לשתייה','yeast','baking'],
  ['spices','🧂','מלח','salt'], ['spices','🌶️','פפריקה','כמון','כורכום','קינמון','תבלין','paprika','cumin','turmeric','cinnamon','spice'],
  ['spices','🍅','קטשופ','ketchup'], ['spices','🥫','מיונז','mayo'], ['spices','🌭','חרדל','mustard'], ['spices','🍶','סויה','soy'],
  ['spices','🫙','חומץ','vinegar'], ['spices','🌶️','רוטב','sauce','ממרח שום','סילאן','silan'],
  ['breakfast','🥣','קורנפלקס','דגני','גרנולה','שיבולת','cereal','granola','oat'], ['breakfast','🍫','שוקולד למריחה','נוטלה','nutella'],
  ['breakfast','🍓','ריבה','jam'], ['breakfast','🥜','חמאת בוטנים','peanut butter'], ['breakfast','☕','קפה','coffee','נס'],
  ['breakfast','🍵','תה','tea'],
  ['snacks','🍫','שוקולד','chocolate'], ['snacks','🍪','עוגיות','עוגיה','cookie','biscuit'], ['snacks','🥨','במבה','ביסלי','צ׳יפס','ציפס','chips','crisps','pretzel','בייגלה'],
  ['snacks','🍬','סוכריות','ממתק','candy','sweets'], ['snacks','🍦','גלידה','ice cream'], ['snacks','🍿','פופקורן','popcorn'],
  ['snacks','🍘','קרקר','פריכיות','cracker','rice cake'], ['snacks','🌰','גרעינים','seeds'],
  ['drinks','💧','מים','מינרלים','water'], ['drinks','🥤','קולה','ספרייט','סודה','מוגז','cola','soda','sprite'],
  ['drinks','🧃','מיץ','juice','פטל'], ['drinks','🍷','יין','wine'], ['drinks','🍺','בירה','beer'], ['drinks','🥛','חלב שקדים','חלב סויה','חלב שיבולת','oat milk','almond milk','soy milk'],
  ['frozen','🧊','קפוא','frozen'], ['frozen','🍕','פיצה','pizza'], ['frozen','🫛','אפונה','peas'], ['frozen','🥟','בורקס','burekas','dumpling','כיסונים'],
  ['frozen','🍟','צ׳יפס קפוא','fries'],
  ['cleaning','🧻','נייר טואלט','טואלט','toilet paper'], ['cleaning','🧻','מגבות נייר','נייר סופג','paper towel'],
  ['cleaning','🧼','סבון כלים','נוזל כלים','dish soap'], ['cleaning','🧺','אבקת כביסה','ג׳ל כביסה','מרכך','detergent','laundry','softener'],
  ['cleaning','🧽','ספוג','sponge'], ['cleaning','🧴','אקונומיקה','בליץ','מנקה','סנו','bleach','cleaner'],
  ['cleaning','🗑️','שקיות זבל','שקית זבל','garbage bag','trash bag','bin bag'], ['cleaning','📦','נייר כסף','ניילון נצמד','שקיות','foil','cling','bags'],
  ['cleaning','🧽','מטליות','wipes'], ['cleaning','💊','טבליות למדיח','מדיח','dishwasher'],
  ['hygiene','🧴','שמפו','shampoo'], ['hygiene','🧴','מרכך שיער','conditioner'], ['hygiene','🧼','סבון','soap'],
  ['hygiene','🪥','משחת שיניים','מברשת שיניים','toothpaste','toothbrush'], ['hygiene','🧴','דאודורנט','deodorant'],
  ['hygiene','🧻','טישו','tissues'], ['hygiene','🪒','סכין גילוח','razor'], ['hygiene','🧴','קרם','cream','lotion'],
  ['hygiene','🩹','פלסטר','bandaid','plaster'], ['hygiene','💊','אקמול','נורופן','תרופ','vitamin','ויטמין','medicine'],
  ['hygiene','🧽','תחבושות','טמפונים','pads','tampon'],
  ['baby','🍼','חיתול','האגיס','טיטולים','diaper','nappies'], ['baby','🧻','מגבונים','baby wipes'], ['baby','🍼','מטרנה','סימילאק','formula'],
  ['pets','🐶','אוכל לכלב','כלב','dog'], ['pets','🐱','אוכל לחתול','חתול','חול לחתול','cat'],
  ['home','💡','נורה','נורות','bulb'], ['home','🔋','סוללות','בטריות','batter'], ['home','🕯️','נרות','candle'],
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

export function guess(name) {
  const n = ' ' + stripNorm(name) + ' ';
  for (const r of PREPARED) {
    const k = r.k;
    // match keyword as a word or word-prefix (handles plurals / ה prefix)
    if (n.includes(' ' + k) || n.includes(' ה' + k) || n.includes(' ו' + k)) return { category: r.cat, emoji: r.emoji };
  }
  return { category: 'other', emoji: null };
}

export function emojiFor(item) {
  return guess(item.name).emoji || CAT[item.category]?.emoji || '🛒';
}
