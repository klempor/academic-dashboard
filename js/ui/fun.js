// A little joy: confetti, praise, greetings and daily encouragement.
import { hashString } from '../core/util.js';

const pick = (list, seed) => list[seed === undefined ? Math.floor(Math.random() * list.length) : parseInt(hashString(String(seed)), 36) % list.length];

export function greetingEmoji(now = new Date()) {
    const h = now.getHours();
    if (h < 5) return '🌙';
    if (h < 12) return '☀️';
    if (h < 17) return '🌤️';
    if (h < 21) return '🌇';
    return '🌙';
}

const MOTTOS = [
    'צעד קטן כל יום = סמסטר מנצח 💪',
    'מה שמתחילים היום, לא צריך לרדוף אחריו מחר 🏃',
    'קפה ביד, יעד אחד, יאללה ☕',
    'אף אחד לא נולד יודע את החומר. גם לא המרצה 😉',
    'עשרים דקות ממוקדות שוות שעתיים של דחיינות ⏱️',
    'כל ✓ קטן מקרב לחופש 🏖️',
    'ללמוד חכם, לא קשה. וגם לנוח מותר 🛋️',
    'מי שמתחיל עכשיו, מודה לעצמו בשבוע הבא 🙏',
    'לא חייב מושלם. חייב מוגש ✅',
    'אפשר הרבה יותר ממה שנדמה 🌟',
    'הטלפון יחכה. התואר לא 📵',
    'ממ״ן אחד בכל פעם. ככה בונים תואר 🧱',
    'הגרסה הכי טובה שלך כבר בדרך 🚀',
    'גם אלברט איינשטיין התחיל מתרגיל 1 🧠',
    'פומודורו אחד ואז שוקולד. זו עסקה הוגנת 🍫',
    'קשה עכשיו = קל בבחינה 🎯',
    'מי שהגיע עד שבוע הזה, יגיע עד הסוף 🏁',
    'מותר לא להבין. אסור לוותר 💡',
    'כל פרק שסוגרים הוא פרק שלא צריך לפתוח בלילה שלפני 🌙',
    'הבחינה לא יודעת כמה פחדת, רק כמה תרגלת 📝',
    'שתייה, אוויר, וחזרה לסיכום 💧',
    'לסיים משימה אחת זה יותר טוב מלתכנן עשר 📋',
    'הסילבוס לא כזה מפחיד כשמחלקים אותו לשבועות 🗓️',
    'מומחים הם פשוט מתחילים שלא הפסיקו 🌱',
    'היום הוא יום מצוין להיות קצת יותר טובים מאתמול 📈',
    'תנו לעצמכם קרדיט: אתם כבר באמצע הדרך 🙌',
    'חמש דקות התחלה, והשאר מתגלגל לבד 🎢',
    'הדחיינות לוקחת הלוואה בריבית מהעתיד 💸',
    'תרגיל לא יוצא? גם זה חלק מהלמידה 🧩',
    'שאלה טובה בפורום שווה שעה של תקיעות 🙋',
    'לנשום. לפתוח את הקובץ. לכתוב שורה אחת ✍️',
    'יש סיבה שהתחלתם. תזכרו אותה 💙',
    'מוזיקה בלי מילים, מצב טיסה, ויאללה 🎧',
    'מה שעושים בעקביות מנצח את מה שעושים בעוצמה 🐢',
    'המוח זוכר טוב יותר אחרי שינה טובה. מדע! 😴',
    'אתם לא לבד בזה. כל המחזור מרגיש ככה 🤝',
    'עוד ✓ אחד ומגיע לכם צ׳ייסר של נטפליקס 📺',
    'הנקודות הקטנות מצטברות לציון גדול 💯',
    'ההבדל בין חלום לתואר הוא לוח זמנים 📅',
    'גאווה על מה שעשיתם היום, גם אם זה קטן ✨',
    'אם זה היה קל, כולם היו עושים את זה. אבל אתם כן 😎',
    'אחרי הסמסטר הזה יש חופש. רק לזכור 🌴',
    'כל שאלה שעניתם היום היא שאלה פחות בבחינה 🎓',
    'סדר בראש מתחיל בסדר ברשימה 🧘',
    'אל תספרו את השעות, תגרמו לשעות להיחשב ⏳',
    'אתם יכולים לעשות דברים קשים. כבר עשיתם 💪',
];

/** One encouragement per day (stable through the day). */
export function dailyMotto(todayISO) {
    return pick(MOTTOS, todayISO);
}

/** Another encouragement, never the same as the current one. */
export function anotherBoost(current = '') {
    const pool = MOTTOS.filter(m => m !== current);
    return pick(pool);
}

const PRAISE = {
    assignment: ['יש! עוד מטלה מאחוריך 💪', 'הוגש! אלופים 🎯', 'עוד אחת ירדה מהרשימה ✨', 'כל הכבוד! 🎉'],
    unit: ['יחידה הושלמה 📚 ממשיכים!', 'עוד פרק בכיס 🧠', 'הידע נצבר, כל הכבוד 🌱'],
    exam: ['בהצלחה! 🍀'],
    task: ['בוצע ✅', 'סגור! 👌', 'וי גדול ✔️'],
    meeting: ['נוכחות נרשמה 🙋'],
};

export function praise(kind = 'task') {
    return pick(PRAISE[kind] || PRAISE.task);
}

export function semesterMood(phase, pct) {
    if (phase === 'before') return '🌱 עוד רגע מתחילים';
    if (phase === 'after') return '🏁 הסמסטר הסתיים, בהצלחה במבחנים!';
    if (phase !== 'during') return '';
    if (pct < 20) return '🌱 רק התחלנו, זה הזמן לבנות הרגלים';
    if (pct < 45) return '🌿 תופסים תאוצה';
    if (pct < 60) return '⛰️ חצי הדרך מאחוריך';
    if (pct < 85) return '🌳 בדרך לפסגה';
    return '🏁 ישורת אחרונה, אפשר לראות את הסוף!';
}

// ---------------------------------------------------------------- confetti

const COLORS = ['#ff375f', '#ff9f0a', '#ffd60a', '#30d158', '#40c8e0', '#0a84ff', '#5e5ce6', '#bf5af2'];
let enabled = true;

export function setCelebrations(on) {
    enabled = on !== false;
}

function reducedMotion() {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Burst of confetti from an element (or a point). `big` rains from the top of the screen.
 * Pure DOM + Web Animations: no canvas, cleans itself up.
 */
export function confetti(origin, { count = 18, big = false, emoji = null } = {}) {
    if (!enabled || reducedMotion() || typeof document === 'undefined') return;
    const layer = document.createElement('div');
    layer.className = 'confetti-layer';
    layer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(layer);

    let x = innerWidth / 2;
    let y = innerHeight / 3;
    if (origin instanceof Element) {
        const r = origin.getBoundingClientRect();
        x = r.left + r.width / 2;
        y = r.top + r.height / 2;
    } else if (origin && typeof origin.x === 'number') {
        ({ x, y } = origin);
    }

    const n = big ? Math.max(count, 90) : count;
    let longest = 0;
    for (let i = 0; i < n; i++) {
        const p = document.createElement('span');
        const isEmoji = emoji && i % 6 === 0;
        p.className = isEmoji ? 'confetti emoji' : 'confetti';
        if (isEmoji) p.textContent = Array.isArray(emoji) ? emoji[i % emoji.length] : emoji;
        else {
            p.style.background = COLORS[i % COLORS.length];
            if (i % 3 === 0) p.style.borderRadius = '50%';
        }
        const sx = big ? Math.random() * innerWidth : x;
        const sy = big ? -20 : y;
        p.style.left = `${sx}px`;
        p.style.top = `${sy}px`;
        layer.appendChild(p);

        const angle = big ? Math.PI / 2 + (Math.random() - 0.5) * 0.8 : -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1;
        const speed = big ? 300 + Math.random() * 500 : 90 + Math.random() * 140;
        const dx = Math.cos(angle) * speed * (big ? 0.4 : 1);
        const dy = big ? innerHeight * (0.7 + Math.random() * 0.5) : Math.sin(angle) * speed;
        const gravity = big ? 0 : 160 + Math.random() * 120;
        const rot = (Math.random() - 0.5) * 900;
        const duration = big ? 1800 + Math.random() * 1400 : 750 + Math.random() * 450;
        longest = Math.max(longest, duration);
        p.animate([
            { transform: 'translate(-50%, -50%) rotate(0deg) scale(1)', opacity: 1 },
            { transform: `translate(calc(-50% + ${dx * 0.6}px), calc(-50% + ${dy * 0.6}px)) rotate(${rot * 0.6}deg) scale(1)`, opacity: 1, offset: 0.55 },
            { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy + gravity}px)) rotate(${rot}deg) scale(.7)`, opacity: 0 },
        ], { duration, easing: 'cubic-bezier(.15,.6,.35,1)', delay: big ? Math.random() * 500 : 0, fill: 'forwards' });
    }
    setTimeout(() => layer.remove(), longest + 700);
}
