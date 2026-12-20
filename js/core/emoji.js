// Fun by default: every course gets an emoji. A course without an explicit one gets one
// guessed from its name (Hebrew and English keywords), otherwise a stable pick from a set.

import { hashString } from './util.js';

const RULES = [
    [/כימי|chem/i, '🧪'],
    [/ביולוג|תא\b|גנטיק|מיקרוביו|bio|genet/i, '🧬'],
    [/פיסיק|פיזיק|physic/i, '⚛️'],
    [/מעבדה|lab/i, '🥽'],
    [/הסתברות|סטטיסטיק|probab|statist/i, '🎲'],
    [/חדו|חשבון דיפרנציאלי|אינפיניטסימלי|calculus/i, '📐'],
    [/אלגברה|גאומטרי|גיאומטרי|מתמטיק|לוגיקה|בדידה|math|algebra/i, '🧮'],
    [/פסיכולוג|psych/i, '🧠'],
    [/תזונה|nutrition|מזון/i, '🥗'],
    [/בינה מלאכותית|למידת מכונה|למידה עמוקה|\bAI\b|machine learning/i, '🤖'],
    [/רובוטיק|robot/i, '🦾'],
    [/רשתות|תקשורת מחשבים|network/i, '🌐'],
    [/בסיסי נתונים|מסדי נתונים|database|SQL/i, '🗄️'],
    [/אלגוריתמ|מבני נתונים|algorithm/i, '🧩'],
    [/אבטחה|סייבר|security|crypto/i, '🔐'],
    [/תכנות|תוכנה|מחשב|program|software|comput/i, '💻'],
    [/כלכל|מימון|econom|financ/i, '📈'],
    [/חשבונאות|ראיית חשבון|accounting/i, '🧾'],
    [/שיווק|marketing/i, '📣'],
    [/ניהול|מנהל|management/i, '💼'],
    [/משפט|חוק|law/i, '⚖️'],
    [/היסטורי|history/i, '🏛️'],
    [/פילוסופי|philosoph/i, '🤔'],
    [/סוציולוג|חברה|sociolog/i, '👥'],
    [/אנגלית|english|ספרות|שפה|לשון|literat/i, '📖'],
    [/אמנות|עיצוב|art|design/i, '🎨'],
    [/מוזיק|music/i, '🎵'],
    [/גאוגרפ|גיאוגרפ|סביבה|אקולוג|geograph|ecolog/i, '🌍'],
    [/רפואה|אנטומי|פיזיולוג|סיעוד|medic|anatom|physiolog/i, '🩺'],
    [/אסטרונומ|astro/i, '🔭'],
    [/חינוך|הוראה|educat/i, '🍎'],
    [/סמינר|seminar/i, '🗣️'],
];

const FALLBACK = ['📘', '📗', '📙', '📕', '📓', '✏️', '🎒', '💡', '🌟', '🪐'];

export function guessEmoji(name = '') {
    for (const [re, emoji] of RULES) if (re.test(name)) return emoji;
    return FALLBACK[parseInt(hashString(name || '?'), 36) % FALLBACK.length];
}

export function courseEmoji(course) {
    return course?.emoji || guessEmoji(course?.name || '');
}
