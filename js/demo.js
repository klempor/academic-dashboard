// Demo semester, generated relative to today so it always looks "live".
import { addDays, startOfWeek, toISODate } from './core/dates.js';

function semesterFor(today) {
    const start = addDays(startOfWeek(toISODate(today)), -5 * 7);
    return { startDate: start, endDate: addDays(start, 14 * 7 - 1), name: 'סמסטר לדוגמה', institution: '' };
}

export function DEMO_COURSES(today = new Date()) {
    const s = semesterFor(today).startDate;
    const w = (week, day = 0) => addDays(s, (week - 1) * 7 + day);

    const weekly = (prefix, day, time, endTime, type, from, to, doneUntil) =>
        Array.from({ length: to - from + 1 }, (_, i) => ({
            id: `${prefix}${i + 1}`,
            title: `${type === 'tutorial' ? 'תרגול' : type === 'lecture' ? 'הרצאה' : 'מפגש'} ${i + 1}`,
            date: w(from + i, day), time, endTime, type,
            completed: from + i < doneUntil,
        }));

    return {
        schemaVersion: 3,
        courses: [
            {
                id: 'demo-ds', name: 'מבני נתונים ומבוא לאלגוריתמים', code: '20407', emoji: '🌳',
                instructor: 'ד"ר רונית כהן', time: "א' 16:45–18:45", color: '#007aff',
                minRequiredPoints: 18, credits: 6, grading: { examWeight: 80 },
                links: [
                    { id: 'l1', title: 'אתר הקורס', url: 'https://opal.openu.ac.il', icon: 'globe' },
                    { id: 'l2', title: 'מפגשי זום', url: 'https://zoom.us', icon: 'video' },
                ],
                units: [
                    { id: 'u1', title: 'יחידה 1: סיבוכיות וניתוח אסימפטוטי', startWeek: 1, endWeek: 2, completed: true },
                    { id: 'u2', title: 'יחידה 2: ערימות ומיון מהיר', startWeek: 3, endWeek: 4, completed: false },
                    { id: 'u3', title: 'יחידה 3: עצי חיפוש ועצי AVL', startWeek: 5, endWeek: 6, completed: false },
                    { id: 'u4', title: 'יחידה 4: טבלאות גיבוב', startWeek: 7, endWeek: 8, completed: false },
                    { id: 'u5', title: 'יחידה 5: גרפים ו-BFS/DFS', startWeek: 9, endWeek: 11, completed: false },
                    { id: 'u6', title: 'יחידה 6: מסלולים קצרים ביותר', startWeek: 12, endWeek: 13, completed: false },
                ],
                meetings: weekly('m', 0, '16:45', '18:45', 'meeting', 1, 13, 6).filter((_, i) => i % 2 === 0),
                assignments: [
                    { id: 'a1', title: 'ממ"ן 11 — ניתוח סיבוכיות', date: w(3, 4), points: 3, completed: true, grade: 92 },
                    { id: 'a2', title: 'ממ"ן 12 — ערימות ומיונים', date: w(6, 1), points: 5, completed: false },
                    { id: 'a3', title: 'ממ"ן 13 — עצים מאוזנים', date: w(6, 5), points: 5, completed: false },
                    { id: 'a4', title: 'ממ"ן 14 — גיבוב', date: w(9, 4), points: 5, completed: false },
                ],
                exams: [
                    { id: 'e1', title: 'בחינת גמר', moed: 'א', date: w(16, 3), time: '09:00', endTime: '12:00' },
                    { id: 'e2', title: 'בחינת גמר', moed: 'ב', date: w(20, 3), time: '09:00', endTime: '12:00' },
                ],
            },
            {
                id: 'demo-calc', name: 'חדו"א 1', code: '80131', emoji: '📐',
                instructor: "פרופ' אבי לוי", time: "ב' 10:15–12:00 · ד' 14:15–15:00", color: '#34c759',
                credits: 5, grading: { examWeight: 90 },
                links: [{ id: 'l1', title: 'מודל', url: 'https://moodle.example.ac.il', icon: 'globe' }],
                units: [
                    { id: 'u1', title: 'סדרות וגבולות', startWeek: 1, endWeek: 2, completed: true },
                    { id: 'u2', title: 'רציפות', startWeek: 3, endWeek: 4, completed: true },
                    { id: 'u3', title: 'נגזרות', startWeek: 5, endWeek: 7, completed: false },
                    { id: 'u4', title: 'חקירת פונקציות', startWeek: 8, endWeek: 9, completed: false },
                    { id: 'u5', title: 'אינטגרלים', startWeek: 10, endWeek: 13, completed: false },
                ],
                meetings: [
                    ...weekly('lec', 1, '10:15', '12:00', 'lecture', 1, 13, 6),
                    ...weekly('tut', 3, '14:15', '15:00', 'tutorial', 1, 13, 5),
                ],
                assignments: Array.from({ length: 10 }, (_, i) => ({
                    id: `hw${i + 1}`, title: `תרגיל בית ${i + 1}`, date: w(i + 2, 4), points: 1,
                    completed: i + 2 < 6, ...(i + 2 < 6 ? { grade: [85, 100, 90, 78][i] } : {}),
                })),
                exams: [{ id: 'e1', title: 'בחינה', moed: 'א', date: w(15, 1), time: '09:00', endTime: '12:00', location: 'בניין 5, אולם 2' }],
            },
            {
                id: 'demo-prob', name: 'הסתברות ומבוא לסטטיסטיקה', code: '20425', emoji: '🎲',
                instructor: 'ד"ר ענת קופזון', time: "ג' 18:00–20:30", color: '#af52de',
                minRequiredPoints: 10, credits: 4,
                links: [{ id: 'l1', title: 'פורום הקורס', url: 'https://opal.openu.ac.il', icon: 'chat' }],
                units: [
                    { id: 'u1', title: 'פרק 1: מרחבי מדגם', startWeek: 1, endWeek: 2, completed: true },
                    { id: 'u2', title: 'פרק 2: הסתברות מותנית', startWeek: 3, endWeek: 4, completed: true },
                    { id: 'u3', title: 'פרק 3: משתנים מקריים בדידים', startWeek: 5, endWeek: 6, completed: true },
                    { id: 'u4', title: 'פרק 4: משתנים רציפים', startWeek: 7, endWeek: 9, completed: false },
                ],
                meetings: weekly('m', 2, '18:00', '20:30', 'meeting', 1, 12, 6).filter((_, i) => i % 2 === 1),
                assignments: [
                    { id: 'a1', title: 'ממ"ן 11', date: w(4, 2), points: 5, completed: true, grade: 88 },
                    { id: 'a2', title: 'ממ"ן 12', date: w(6, 6), points: 5, completed: false },
                ],
                exams: [{ id: 'e1', title: 'בחינת גמר', moed: 'א', date: w(17, 4), time: '17:00', endTime: '20:00' }],
            },
        ],
    };
}

DEMO_COURSES.semester = semesterFor;
