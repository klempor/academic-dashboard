// Fun by default: every course gets an emoji that fits its subject, guessed on the fly from its
// name (Hebrew and English) and, when the name says nothing, from its study units. An emoji the
// student chose always wins, and nothing is stored, so better rules reach existing courses too.

import { hashString } from './util.js';

// [emoji, Hebrew word beginnings, English word beginnings]; first match wins, so narrow subjects
// come before broad ones. "!" ends a word: "תא!" is not "תאוריה".
const SUBJECTS = [
    // phrases that would otherwise be read as something else
    ['🗣️', 'אנגלית מתקדמ|אנגלית טרום|אנגלית בסיס|אנגלית לצרכים|אנגלית אקדמית|אנגלית למתקדמ', 'english for|academic english'],
    ['🎵', 'סולפ|פיתוח שמיעה', 'solf|ear training'],
    ['🌍', 'אמריקה הלטינית', 'latin america'],
    ['🤝', 'ביטחון סוציאלי|בטחון סוציאלי', 'social security'],
    // computing
    ['🤖', 'בינה מלאכותית|למידת מכונה|למידה עמוקה|למידה חישובית|לומדות|רשתות נוירונים|רשתות עצביות|מודלי שפה|עיבוד שפ', 'AI!|artificial intel|machine learn|deep learn|neural net|NLP!|reinforcement'],
    ['🦾', 'רובוט', 'robot'],
    ['👁️', 'ראייה ממוחשבת|ראיה ממוחשבת|עיבוד תמונ|ראייה חישובית', 'computer vision|image process'],
    ['🔐', 'אבטחת מידע|אבטחת מערכ|אבטחת תוכנ|אבטחת רשת|אבטחה|סייבר|קריפטו|הצפנ', 'security|cyber|crypto'],
    ['🗄️', 'בסיסי נתונים|מסדי נתונים|בסיס נתונים', 'database|SQL!'],
    ['🧩', 'אלגוריתמ|מבני נתונים|מבנה נתונים', 'algorithm|data struct'],
    ['⚙️', 'אוטומטים|מודלים חישוביים|תורת החישוביות|חישוביות!|סיבוכיות|קומפיל|מהדר|מערכות הפעלה|מערכת הפעלה', 'automata|computability|complexity|compiler|operating system'],
    ['🌐', 'רשתות תקשורת|רשתות מחשבים|תקשורת מחשבים|אינטרנט|פיתוח ווב', 'computer network|internet|web!'],
    ['🎮', 'משחקי מחשב|משחקים דיגיטליים|פיתוח משחקים|גרפיקה ממוחשבת', 'game dev|computer graphics|video game'],
    ['📊', 'מדע הנתונים|מדעי הנתונים|ניתוח נתונים|כריית נתונים|כריית מידע|נתוני עתק|עיבוד נתונים|אקונומטרי', 'data scien|data anal|data min|big data|econometric'],
    // mathematics
    ['🎲', 'הסתברות|סטטיסטי|סטוכסטי|אקראי', 'probab|statist|stochast'],
    ['♟️', 'תורת המשחקים', 'game theory'],
    ['🎯', 'אופטימיזצי|חקר ביצועים|תכנון ליניארי|תכנון לינארי|קבלת החלטות|תורת ההחלטות', 'optimi[sz]|operations research|decision'],
    ['📐', 'חדו|חשבון דיפרנציאלי|חשבון אינפיניטסימלי|אינפיניטסימלי|אינפי!|אנליזה|פונקציות|משוואות|גאומטרי|גיאומטרי|טופולוגי|טריגונומטרי|טורי פוריה|תורת המידה', 'calculus|geometr|topolog|differential eq|real analysis|complex analysis|functional analysis'],
    ['🔢', 'אלגברה|אלגברת|תורת המספרים|תורת החבורות|תורת גלואה|חבורות', 'algebra|number theory|group theory'],
    ['🧮', 'מתמטי|לוגיק|בדידה|דיסקרטית|קומבינטורי|תורת הקבוצות|תורת הגרפים|גרפים|חשבון!|נומרי', 'math|logic!|discrete|combinator|graph theory|numerical'],
    // physical sciences
    ['🔭', 'אסטרו|קוסמולוגי|גלקסי|כוכבים', 'astro|cosmolog'],
    ['🛰️', 'חלל!|לוויינ|לוויני', 'aerospace|space eng|space sci|outer space|satellite'],
    ['✈️', 'תעופ|אווירו|אוירו|טיס!|מטוס', 'aero|flight|aviation'],
    ['🔥', 'תרמודינמי|מעבר חום|שריפה|בעירה', 'thermodynam|heat transfer|combustion'],
    ['🌊', 'זורמים|זרימה|הידרו|אוקיינוס|אוקיאנו|מדעי הים|ביולוגיה ימית|לימנולוגי|מים!|המים!', 'fluid|hydro|ocean|marine|water'],
    ['💡', 'אופטי|פוטוני|לייזר|אלקטרו-אופטיק', 'optic|photonic|laser'],
    ['⚡', 'חשמל|אלקטרוני|אלקטרומגנט|מעגלים|מוליכים למחצה|מוליכים|הספק!|אנרגי|אותות|מיקרוגל|אנטנ', 'electric|electron|circuit|semiconductor|signal|energy|power system'],
    ['⚛️', 'פיסיק|פיזיק|קוונט|קוונטי|גרעין|גרעיני|חלקיקים|יחסות|מכניקה אנליטית|מכניקה סטטיסטית|פלסמה', 'physic|quantum|nuclear|relativity|plasma'],
    ['🧪', 'כימי|ביוכימי|פולימר|קטליז|ספקטרוסקופי|אלקטרוכימי', 'chem|biochem|polymer|spectroscop'],
    ['💎', 'חומרים|קריסטלוגרפי|מתכות|מטלורגי|ננו', 'material|crystal|metallurg|nano'],
    ['🌋', 'גאולוגי|גיאולוגי|גאופיסי|גיאופיסי|גאופיזי|סיסמו|רעידות אדמה|סלעים|מדעי כדור הארץ|מדעי כדור-הארץ', 'geolog|geophys|seismo|earth scien'],
    ['🌦️', 'אקלים|מטאורולוגי|מטאורולוגיה|אטמוספ', 'climat|meteorolog|atmospher'],
    // life and medicine
    ['🧠', 'מוח!|מדעי המח!|נוירו|קוגניט|פסיכו|עצבים|פסיכיאטרי|תודעה', 'neuro|cognit|psych|brain'],
    ['🦷', 'שיניים|השן!|חניכיים|אורתודונטי|דנטלי|רפואת הפה|הפה!', 'dental|dentist|orthodon|oral med'],
    ['🐾', 'וטרינרי|בעלי חיים|בעלי-חיים|זואולוגי', 'veterinar|animal|zoolog'],
    ['🦠', 'מיקרוביולוגי|וירולוגי|חיידק|נגיפ|וירוס|אימונולוגי|חיסון|זיהומי|אפידמיולוגי|מגפות|פרזיט', 'microbio|virolog|bacteri|immun|epidemi|infect'],
    ['💊', 'פרמקו|רוקח|תרופ|תרופות|רעלים|טוקסיקולוגי', 'pharm|drug|toxicolog'],
    ['🦴', 'אנטומי|פיזיותרפי|אורתופדי|ביומכניק|שלד', 'anatom|physiotherap|orthop|biomechan'],
    ['❤️', 'קרדיולוגי|מחזור הדם|לב וכלי דם', 'cardio'],
    ['👂', 'שמיעה|קלינאות תקשורת|אודיולוגי|הפרעות בתקשורת', 'audiolog|hearing|speech therap'],
    ['🧬', 'ביולוגי|ביולוגיה|גנטי|גנום|גנומי|תא!|התא!|תאים|אבולוצי|ביוטכנולוגי|ביואינפורמטי|ביו-|ביופיס|ביופיזי|מולקולרי|עוברי|אמבריולוגי|חלבונים', 'bio|genet|genom|cell!|evolution|molecul'],
    ['🥗', 'תזונ|מזון|דיאטנ|בישול', 'nutri|food|diet'],
    ['🩺', 'רפוא|סיעוד|פיזיולוגי|פתולוגי|כירורגי|קליני|מחלות|מחלה|בריאות|חולי|חולים|סרטן|אונקולוגי|רנטגן|דימות|אנדוקרי|הורמונ|טראומה|החייאה|מיילדות|ריפוי בעיסוק|שיקום|עיסוק!', 'medic|nurs|physiolog|patholog|surg|clinic|disease|health|cancer|rehab'],
    ['🌱', 'חקלא|צמח|צמחים|בוטני|גידולי שדה|גידולים חקלאיים|קרקע!|קרקעות|יערנ|השקי', 'agricult|plant|botan|soil|crop'],
    ['♻️', 'סביבה|סביבתי|אקולוגי|קיימות|זיהום|שמירת טבע|מגוון ביולוגי', 'environment|ecolog|sustainab'],
    // engineering and design
    ['🏗️', 'הנדסה אזרחית|הנדסת בניין|בניין!|בנייה|בניה!|בטון|גשרים|קונסטרוקצי|מבנים|סטטיקה|חוזק חומרים', 'civil eng|construction|concrete|structur'],
    ['🚗', 'תחבור|תעבור|כלי רכב|הנדסת רכב|מכוניות', 'transport|traffic|vehicle|automotive'],
    ['🏙️', 'אדריכל|ארכיטקטורה של|עירוני|ערים|עיר!|העיר!|נוף!|תכנון ערים', 'architect|urban|city|landscape'],
    ['🔧', 'מכונות|מכני|מכניק|מכאני|מכאניק|דינמיקה|תיב"מ|שרטוט|ייצור|בקרה|מערכות דינמיות', 'mechanic|manufactur|dynamics|control sys|CAD!'],
    ['💻', 'תכנות|תוכנה|מחשב!|מחשבים|ממוחשב|מחשוב|מיחשוב|חישובי|פייתון|קוד!|מערכות מידע|מערכות ספרתיות|מידע דיגיטלי', 'program|software|comput|python|java|coding|information sys'],
    // society, business, law
    ['🕊️', 'שלום!|יישוב סכסוכים|גישור|סכסוך|סכסוכים', 'peace|conflict|mediation'],
    ['🎖️', 'צבא|צבאי|מלחמ|ביטחון|בטחון|טרור|מודיעין|שואה', 'milit|war!|defen[cs]e|terror|intelligence stud|holocaust'],
    ['🧾', 'חשבונא|ראיית חשבון|דוחות כספיים|מיסים|מסים|מיסוי|מסוי|מס!|תמחיר|ביקורת חשבונות', 'accounting|tax|audit'],
    ['📈', 'כלכל|מימון|השקעות|שוק ההון|בנקא|פיננס|ניירות ערך|אקטואר|ביטוח|מסחר|נדל"ן', 'econom|financ|invest|bank|actuar|insurance|trade'],
    ['📣', 'שיווק|פרסום|מותג|יחסי ציבור|התנהגות צרכנ', 'marketing|advertis|brand|consumer'],
    ['🚀', 'יזמות|יזמ|חדשנות|סטארט', 'entrepreneur|innovat|startup'],
    ['⚖️', 'משפט|משפטי|חוק|דיני!|דין!|עונשין|חוזים|נזיקין|קניין|חוקתי|זכויות|פשיעה|קרימינולוגי|עבריינ', 'law|legal|constitution|rights|crimin|contract|tort'],
    ['💼', 'ניהול|מנהל|מינהל|עסקי|עסקים|ארגונ|משאבי אנוש|מנהיגות|אסטרטגי|לוגיסטי|שרשרת אספקה|תפעול|משא ומתן', 'manag|business|organi[sz]ation|leader|strateg|logistic|supply chain|negotiat|MBA!'],
    ['🗳️', 'מדינה|המדינה|פוליטי|פוליטיק|ממשל|ממשלה|דמוקרטי|יחסים בינלאומיים|יחסים בין-לאומיים|יחסים בין לאומיים|בינלאומי|דיפלומטי|מדיניות|בחירות!|ציונות|לאומיות', 'politic|govern|democra|international|diplom|polic|zionis'],
    ['♀️', 'מגדר|פמיניז|נשים', 'gender|feminis|women'],
    ['🤝', 'עבודה סוציאלית|סוציאלי|רווחה|התנדבות|קהילה|קהילתי', 'social work|welfare|communit'],
    // humanities and arts
    ['🎬', 'קולנוע|סרט!|לסרט!|סרטים|טלוויזי|תסריט|בימוי|וידאו|אנימצי|דוקומנטרי', 'film|cinema|screenwrit|televis|video|animation'],
    ['🎭', 'תיאטרון|תאטרון|משחק!|דרמה|במה!|בובות', 'theat|drama|acting'],
    ['💃', 'מחול|ריקוד|בלט!', 'dance|choreogr'],
    ['🎵', 'מוזיק|מוסיק|מוסיקולוגי|תזמור|מקהל|נגינה|פסנתר|קומפוזיצי|הרמוניה|סולפג|אופרה|ג\'ז|תווים', 'music|orchestr|choir|piano|jazz|opera'],
    ['📷', 'צילום', 'photograph'],
    ['🎨', 'אמנות|אומנות|עיצוב|ציור|פיסול|אסתטיק|צבע|אוצרות', 'art!|arts!|design|paint|drawing|sculpt|aesthetic'],
    ['🏺', 'ארכאולוגי|ארכיאולוגי|פרהיסטורי|יוון|רומא|רומי|קלאסי|מצרים העתיקה|המזרח הקדום|מסופוטמי|קדומים', 'archaeolog|archeolog|prehistor|ancient|classic|greek|roman|egypt'],
    ['🕍', 'יהדות|יהודי|יהודית|תלמוד|מקרא|תנ"ך|תנך|מדרש|הלכה|קבלה!|חסידות|רבני|משנה!|בית שני', 'jew|talmud|bibl|hebrew bible|judais'],
    ['🕌', 'אסלאם|איסלאם|אסלאמי|מוסלמי|קוראן|קראן|המזרח התיכון|מזרח תיכון|ערבים|עות\'מאני', 'islam|middle east|arab|quran|ottoman'],
    ['⛪', 'נצרות|נוצרי|כנסיי|אפיפיור', 'christian|church'],
    ['🛐', 'דתות|דת!|תאולוגי|תיאולוגי|מיסטיק', 'relig|theolog|mystic'],
    ['🏯', 'סין!|סיני|יפן|יפני|קוריא|אסיה|מזרח אסיה|הודו!|הודי|בודהי', 'chin|japan|korea|asia|india|buddh'],
    ['🗣️', 'אנגלית|ערבית|צרפתית|גרמנית|ספרדית|איטלקית|רוסית|יידיש|לטינית|סינית|יוונית|פורטוגזית|ארמית|אמהרית|טורקית|פרסית|שפה זרה|שפת הסימנים|רטוריק|נאום', 'english|arabic|french|german|spanish|italian|russian|yiddish|latin|portug|persian|turkish|rhetoric|public speak'],
    ['🔤', 'בלשנות|לשון|עברית|תחביר|פונולוגי|דקדוק|תרגום|סמנטיק', 'linguist|hebrew|syntax|phonolog|grammar|translat|semantic'],
    ['✍️', 'כתיבה יוצרת|כתיבה אקדמית|כתיבה מדעית|כתיבה|כתיבת', 'writing'],
    ['📖', 'ספרות|שירה|רומן!|סיפור|סיפורת|שייקספיר|שקספיר|פרוזה|קריאה', 'literat|poet|novel|shakespeare|fiction|reading'],
    ['🤔', 'פילוסופי|אתיק|אתי!|מוסר|מטאפיסי|אפיסטמולוגי|אקזיסטנציאל|הגות', 'philosoph|ethic|moral|metaphys|epistem'],
    ['📰', 'עיתונא|תקשורת|מדיה|חדשות|רשתות חברתיות', 'journalis|media|communicat|news'],
    ['🏛️', 'היסטורי|תולדות|ימי הביניים|העת החדשה|העת העתיקה|רנסנס|אימפרי|המאה|המהפכה', 'histor|medieval|renaissance|empire|century|revolution'],
    ['🌍', 'גאוגרפי|גיאוגרפי|קרטוגרפי|ממ"ג|מיפוי|אפריקה|אפריקני|אמריק|אירופ|גלובל|הגירה', 'geograph|cartograph|GIS!|africa|america|europe|global|migration'],
    ['🗿', 'אנתרופולוגי|פולקלור|אתנוגרפי|מיתולוגי', 'anthropolog|folklor|ethnograph|mytholog'],
    ['🧸', 'הגיל הרך|גיל הרך|גן ילדים|גננ|ילדים|ילדות|התפתחות הילד|הורים|הורות|משפחה', 'early child|kindergarten|child|parent|family'],
    ['🍎', 'חינוכ|חינוך|הורא|הוראה|מורים|פדגוגי|דידקטי|לקויות|למידה!|יועצ|ייעוץ', 'educat|teach|pedagog|didactic|learning|counsel'],
    ['👥', 'סוציולוגי|חברה!|החברה!|חברתי|תרבות|קבוצות', 'sociolog|society|social|cultur'],
    ['🏃', 'ספורט|חינוך גופני|כושר|אימון גופני|שחייה|כדורגל|כדורסל|יוגה|פילאטיס|פילטיס|טניס|ריצה|התעמלות|אירובי', 'sport|fitness|swim|yoga|pilates|tennis|football|basketball|physical ed'],
];

// What kind of course it is, when neither the name nor the units reveal a subject.
const KINDS = [
    ['🥽', 'מעבד', 'lab!|laborator'],
    ['🏭', 'הנדס|תעשי|תהליכ|תכן!|טכנולוגי', 'engineer|industr|process|technolog'],
    ['🔬', 'מדע|מדעי|ניסוי|ניסויי', 'scien|experiment'],
    ['🔎', 'מחקר|סמינר|תזה|תיזה|דוקטורט|חקר|קולוקוויום|רפרט', 'research|seminar|thesis|colloqui'],
    ['🛠️', 'פרויקט|פרוייקט|סדנ|סדנה|סטודיו|פרקטי|התנסות|התמחות|תרגיל', 'project|workshop|studio|practic|intern'],
    ['🧭', 'מבוא|יסוד|יסודות|עקרונות|מיומנויות|הכנה|שיטות', 'intro|foundation|principle|basic|skill|method'],
];

const NEUTRAL = ['📘', '📗', '📙', '📕', '📓'];

/** Hebrew words may carry prefixes, in this order: "ולסטטיסטיקה", "שבמערכות", "מהמחשב". */
const PREFIX = 'ו?(?:כש|מש|ש)?(?:[בלכמ]ה?|ה)?';
const compile = rules => rules.map(([emoji, he, en]) => [emoji, new RegExp(
    `(?<![א-ת])${PREFIX}(?:${he.replace(/!/g, '(?![א-ת])')})|(?<![A-Za-z])(?:${en.replace(/!/g, '(?![A-Za-z])')})`, 'i')]);
const subjects = compile(SUBJECTS), kinds = compile(KINDS);
const match = (rules, text) => rules.find(([, re]) => re.test(text))?.[0] || '';

const clean = s => String(s ?? '').slice(0, 300).replace(/[״“”„]/g, '"').replace(/[׳’‘]/g, "'");
/** "פיסיקה למדעי החקלאות" is about physics; whom the course is for counts only if nothing else does. */
const withoutAudience = s => s.replace(/\([^)]*\)/g, ' ')
    .replace(/(?<![א-ת])ל(?:מדעי|תלמידי|סטודנטי|סטודנטים|הנדסת|מהנדסי|מהנדסים|מדענים|חוגי|חוג)(?![א-ת]).*$/, ' ');

/** The subject's emoji, or '' when the text doesn't reveal one. */
export function subjectEmoji(text) {
    const s = clean(text);
    return match(subjects, withoutAudience(s)) || match(subjects, s);
}

/** What most study units are about, if at least two agree. */
function unitsEmoji(units) {
    const votes = new Map();
    for (const u of (units || []).slice(0, 60)) {
        const e = subjectEmoji(u?.title);
        if (e) votes.set(e, (votes.get(e) || 0) + 1);
    }
    const [best, n] = [...votes].sort((a, b) => b[1] - a[1])[0] || [];
    return n >= 2 ? best : '';
}

const memo = new Map();
export function guessEmoji(name = '', units = []) {
    const key = `${name}\n${(units || []).map(u => u?.title).join('\n')}`;
    if (!memo.has(key)) {
        if (memo.size > 500) memo.clear();
        memo.set(key, subjectEmoji(name) || unitsEmoji(units) || match(kinds, clean(name))
            || NEUTRAL[parseInt(hashString(name || '?'), 36) % NEUTRAL.length]);
    }
    return memo.get(key);
}

/** The first emoji in what was typed, whole (flags, skin tones, families), or ''. */
export function firstEmoji(text) {
    const parts = typeof Intl.Segmenter === 'function' ? [...new Intl.Segmenter().segment(String(text ?? '').slice(0, 200))].map(s => s.segment) : [...String(text ?? '')];
    return parts.find(p => p.length <= 16 && /\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|\u20e3/u.test(p)) || '';
}

export function courseEmoji(course) {
    return course?.emoji || guessEmoji(course?.name || '', course?.units);
}
