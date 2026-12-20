// Exports for AI agents: a Markdown brief (paste into any chat assistant) and a JSON document.
// Both are built from computeWeeklyPlan() so agents see what the student sees.

import { formatDate, formatTimeRange, relativeDays } from './dates.js';
import { MEETING_TYPES } from './schema.js';

export const AGENT_JSON_SCHEMA = 'https://klempor.github.io/academic-dashboard/docs/SCHEMA.md#weekly-plan';

const KIND_LABEL = { assignment: 'מטלה', unit: 'יחידת לימוד', exam: 'בחינה', task: 'משימה', meeting: 'מפגש' };

function courseTag(i) {
    return i.courseName ? `${i.emoji ? i.emoji + ' ' : ''}${i.courseName}` : 'כללי';
}

function line(i) {
    const parts = [`**${courseTag(i)}** — ${i.title}`];
    if (i.kind === 'assignment') {
        parts.push(`הגשה ${formatDate(i.dueDate, 'numeric')} (${relativeDays(i.daysLeft)})`);
        if (i.points) parts.push(`${i.points} נק׳`);
    } else if (i.kind === 'unit') {
        parts.push(i.weeks[0] === i.weeks[1] ? `שבוע ${i.weeks[0]}` : `שבועות ${i.weeks[0]}–${i.weeks[1]}`);
        if (i.lagWeeks) parts.push(`פיגור של ${i.lagWeeks} שב׳`);
        else parts.push(`לסיים עד ${formatDate(i.dueDate, 'numeric')}`);
    } else if (i.kind === 'exam') {
        parts.push(`${i.moed ? `מועד ${i.moed}, ` : ''}${formatDate(i.dueDate, 'numeric')}${i.dueTime ? ' ' + i.dueTime : ''} (${relativeDays(i.daysLeft)})`);
        if (i.location) parts.push(i.location);
    } else if (i.kind === 'task' && i.dueDate) {
        parts.push(`${formatDate(i.dueDate, 'numeric')} (${relativeDays(i.daysLeft)})`);
    }
    return `- [${KIND_LABEL[i.kind]}] ${parts.join(' · ')}`;
}

function section(title, list) {
    return list.length ? `\n## ${title}\n${list.map(line).join('\n')}\n` : '';
}

export function buildAgentMarkdown(plan, { includePrompt = true } = {}) {
    const s = plan.semester;
    const semLine = s.phase === 'during'
        ? `שבוע ${s.week} מתוך ${s.totalWeeks} (${s.progressPct}%) · נותרו ${s.daysLeft} ימים לסוף הסמסטר`
        : s.phase === 'before' ? 'הסמסטר עוד לא התחיל' : 'הסמסטר הסתיים';
    const by = b => plan.items.filter(i => i.bucket === b);

    let md = `# תמונת מצב לימודית — Academic Dashboard\n\n`;
    md += `- **היום:** ${formatDate(plan.today, 'weekday')} ${plan.today.slice(0, 4)} (${plan.today})\n`;
    md += `- **סמסטר:** ${formatDate(s.startDate, 'numeric')}–${formatDate(s.endDate, 'numeric')} · ${semLine}\n`;
    md += `- **טווח התכנון:** ${plan.today} עד ${plan.horizonEnd}\n`;

    if (plan.courses.length) {
        md += `\n## קורסים\n| קורס | קצב | יחידות | נקודות מטלה | בחינה קרובה | ציון נוכחי |\n|---|---|---|---|---|---|\n`;
        for (const c of plan.courses) {
            const exam = c.nextExam ? `${c.nextExam.moed ? 'מועד ' + c.nextExam.moed + ' ' : ''}${formatDate(c.nextExam.date, 'numeric')}` : '—';
            const points = c.pointsRequired ? `${c.pointsDone}/${c.pointsRequired}` : (c.pointsDone ? String(c.pointsDone) : '—');
            md += `| ${courseTag(c)}${c.courseCode ? ` (${c.courseCode})` : ''} | ${c.paceLabel} | ${c.unitsDone}/${c.unitsTotal} | ${points} | ${exam} | ${c.grade ?? '—'} |\n`;
        }
    }

    md += section('🔴 באיחור', by('overdue'));
    md += section('🎓 בחינות קרובות', by('exam'));
    md += section('📝 להגשה בימים הקרובים', by('dueSoon'));
    md += section('⚠️ יחידות לימוד בפיגור', by('lagging'));
    md += section('📘 יחידות לסיום השבוע', by('thisWeek'));
    md += section('📗 יחידות בתהליך', by('inProgress'));
    md += section('✅ משימות אישיות', by('task'));

    if (plan.meetings.length) {
        md += `\n## 🗓️ מפגשים ושיעורים\n`;
        md += plan.meetings.map(m => `- ${formatDate(m.date, 'weekdayShort')} ${formatTimeRange(m.time, m.endTime)} · **${courseTag(m)}** — ${m.title}${m.type && m.type !== 'meeting' ? ` (${MEETING_TYPES[m.type]})` : ''}${m.location ? ` · ${m.location}` : ''}`).join('\n') + '\n';
    }

    if (!plan.items.length && !plan.meetings.length) md += `\nאין משימות פתוחות בטווח הזה. 🎉\n`;

    if (includePrompt) {
        md += `\n---\n## הנחיה לעוזר ה-AI\n`;
        md += `אתה עוזר לימודים אישי. על סמך תמונת המצב שלמעלה:\n`;
        md += `1. בנה לי תוכנית עבודה יומית ל-7 הימים הקרובים (${plan.today} עד ${plan.horizonEnd}), יום אחרי יום, עם הערכת זמן לכל משימה.\n`;
        md += `2. סדר עדיפויות: קודם דברים שבאיחור ובחינות קרובות, אחר כך הגשות לפי מועד, ואז השלמת פערים ביחידות לימוד.\n`;
        md += `3. קח בחשבון את המפגשים והשיעורים הקבועים, ואל תשבץ עבודה כבדה בזמן שלהם.\n`;
        md += `4. אם יש עומס לא סביר, אמור לי מה כדאי לדחות או לוותר עליו.\n`;
        md += `5. סיים ב-3 משימות קונקרטיות שאני יכול להתחיל בהן כבר היום.\n`;
    }
    return md;
}

export function buildAgentJSON(plan, state) {
    return {
        $schema: AGENT_JSON_SCHEMA,
        kind: 'academic-dashboard/weekly-plan',
        version: 1,
        app: 'Academic Dashboard',
        ...plan,
        notes: {
            buckets: {
                overdue: 'Past-due assignments/tasks not marked done',
                exam: 'Exams within the next 30 days',
                dueSoon: 'Assignments due within the horizon',
                lagging: 'Study units whose recommended week already passed',
                thisWeek: 'Study units whose recommended window ends this week',
                inProgress: 'Study units in their recommended window',
                task: 'Personal tasks',
            },
            priority: 'Higher = more urgent (0–100). Items are pre-sorted.',
        },
        courseDetails: state ? state.courses.map(c => ({
            id: c.id, name: c.name, code: c.code || '', instructor: c.instructor || '', time: c.time || '',
            links: c.links.map(l => ({ title: l.title, url: l.url })),
        })) : undefined,
    };
}
