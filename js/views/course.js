// Course page: overview, units, assignments, meetings, exams, links.
import { html, cls, colorVar } from '../ui/html.js';
import { icon } from '../ui/icons.js';
import { navbar, ring, progressBar, paceChip, empty, check, segmented, dueChip, sectionHead } from '../ui/components.js';
import { emojiButton } from '../ui/emoji.js';
import { courseSummary, isDone, gradeOf } from '../core/planner.js';
import { neededExamGrade } from '../core/grades.js';
import { formatDate, formatTimeRange, diffDays, todayISO, dateTimeOf, relativeDays } from '../core/dates.js';
import { courseStartDate, courseWeekNumber, unitDateRange } from '../core/semester.js';
import { MEETING_TYPES, LINK_ICONS } from '../core/schema.js';
import { ui } from '../ui/uistate.js';

export const TABS = [
    { value: 'overview', label: 'סקירה' },
    { value: 'units', label: 'יחידות' },
    { value: 'assignments', label: 'מטלות' },
    { value: 'meetings', label: 'מפגשים' },
    { value: 'exams', label: 'בחינות' },
    { value: 'links', label: 'קישורים' },
];

const KIND_OF_TAB = { units: 'units', assignments: 'assignments', meetings: 'meetings', exams: 'exams', links: 'links' };
const ADD_LABEL = { units: 'יחידה', assignments: 'מטלה', meetings: 'מפגש', exams: 'בחינה', links: 'קישור' };

function rowActions(courseId, kind, itemId) {
    return html`<div class="row-actions">
        <button class="btn-icon sm muted-icon" data-action="item-edit" data-course="${courseId}" data-kind="${kind}" data-item="${itemId}" aria-label="עריכה">${icon('pencil', 'icon-sm')}</button>
        <button class="btn-icon sm muted-icon" data-action="item-delete" data-course="${courseId}" data-kind="${kind}" data-item="${itemId}" aria-label="מחיקה">${icon('trash', 'icon-sm')}</button>
    </div>`;
}

function gradeInput(courseId, itemId, value, label) {
    return html`<input class="input inline-num" type="number" inputmode="decimal" min="0" max="120" step="any" placeholder="ציון"
        value="${value ?? ''}" data-change="grade" data-course="${courseId}" data-item="${itemId}" aria-label="${label}">`;
}

function overview(app, c, sum, today) {
    const g = sum.grade;
    const need = neededExamGrade(g, ui.targetGrade);
    const nextUp = [
        sum.nextAssignment && { iconName: 'assignment', color: 'var(--orange)', title: sum.nextAssignment.title, sub: `הגשה ${formatDate(sum.nextAssignment.date, 'weekday')}`, chip: dueChip(diffDays(today, sum.nextAssignment.date)), tab: 'assignments' },
        sum.nextMeeting && { iconName: 'meeting', color: 'var(--blue)', title: sum.nextMeeting.title, sub: `${formatDate(sum.nextMeeting.date, 'weekday')} · ${formatTimeRange(sum.nextMeeting.time, sum.nextMeeting.endTime)}`, chip: dueChip(diffDays(today, sum.nextMeeting.date)), tab: 'meetings' },
        sum.nextExam && { iconName: 'exam', color: 'var(--red)', title: `${sum.nextExam.title}${sum.nextExam.moed ? ` · מועד ${sum.nextExam.moed}` : ''}`, sub: `${formatDate(sum.nextExam.date, 'weekday')}${sum.nextExam.time ? ' · ' + sum.nextExam.time : ''}`, chip: html`<span class="chip red">${relativeDays(sum.daysToExam)}</span>`, tab: 'exams' },
    ].filter(Boolean);

    return html`
        <div class="grid grid-4 keep">
            ${[
                { label: 'יחידות לימוד', pct: sum.units.pct, value: `${sum.units.done}/${sum.units.total}`, color: c.color },
                { label: 'מטלות שהוגשו', pct: sum.assignments.pct, value: `${sum.assignments.submitted}/${sum.assignments.total}`, color: 'var(--orange)' },
                { label: 'נוכחות', pct: sum.attendance.pct, value: `${sum.attendance.attended}/${sum.attendance.attended + sum.attendance.missed}`, color: 'var(--teal)' },
                sum.points.required
                    ? { label: 'נקודות חובה', pct: sum.points.pct, value: `${sum.points.done}/${sum.points.required}`, color: 'var(--green)' }
                    : { label: 'מפגשים שנותרו', pct: sum.attendance.total ? Math.round((sum.attendance.upcoming / sum.attendance.total) * 100) : 0, value: `${sum.attendance.upcoming}`, color: 'var(--indigo)' },
            ].map(r => html`<div class="card ring-stat">
                ${ring(r.pct, { size: 52, stroke: 6, color: r.color, label: `${r.pct}%` })}
                <div><div class="label">${r.label}</div><div class="value">${r.value}</div></div>
            </div>`)}
        </div>

        <div class="split mt-24">
            <div>
                <section class="section">
                    ${sectionHead('🏃 קצב למידה', { trailing: paceChip(sum.pace) })}
                    <div class="list">
                        <div class="row">
                            <div class="icon-badge" style="--c: ${c.color}">${icon('unit')}</div>
                            <div class="row-main">
                                <div class="row-sub">היחידה הפתוחה הבאה</div>
                                <div class="row-title strong">${sum.currentUnit ? sum.currentUnit.title : sum.units.total ? 'סיימת את כל היחידות 🎉' : 'לא הוגדרו יחידות'}</div>
                            </div>
                            ${sum.currentUnit ? check({ done: false, action: 'item-toggle', data: { course: c.id, item: sum.currentUnit.id }, color: c.color }) : ''}
                        </div>
                        ${sum.pace.weekNum < 1 && c.units.length ? html`<div class="row">
                            <div class="icon-badge" style="--c: var(--indigo)">${icon('target')}</div>
                            <div class="row-main">
                                <div class="row-sub">הקורס עוד לא התחיל</div>
                                <div class="row-title strong">שבוע 1 מתחיל ב${formatDate(courseStartDate(c, app.state.semester), 'weekday')}</div>
                            </div>
                        </div>` : ''}
                        ${sum.recommendedUnit && !isDone(app.state, c.id, sum.recommendedUnit.id) && c.units.some(u => u.endWeek >= sum.pace.weekNum) ? html`<div class="row">
                            <div class="icon-badge" style="--c: var(--indigo)">${icon('target')}</div>
                            <div class="row-main">
                                <div class="row-sub">לפי הסילבוס, בשבוע ${sum.pace.weekNum} כדאי ללמוד את</div>
                                <div class="row-title strong">${sum.recommendedUnit.title}</div>
                            </div>
                        </div>` : ''}
                    </div>
                </section>

                <section class="section">
                    ${sectionHead('⏭️ הבא בתור')}
                    <div class="list with-icons">
                        ${nextUp.length ? nextUp.map(n => html`<div class="row tappable" data-action="course-tab" data-course="${c.id}" data-value="${n.tab}" role="button" tabindex="0">
                            <div class="icon-badge" style="--c: ${n.color}">${icon(n.iconName)}</div>
                            <div class="row-main"><div class="row-title strong">${n.title}</div><div class="row-sub">${n.sub}</div></div>
                            <div class="row-trailing">${n.chip}${icon('chevron-forward', 'chevron')}</div>
                        </div>`) : html`<div class="row"><span class="muted">אין אירועים קרובים</span></div>`}
                    </div>
                </section>
            </div>

            <aside>
                <section class="section">
                    ${sectionHead('💯 ציון')}
                    <div class="card">
                        <div class="hstack" style="justify-content:space-between;align-items:flex-end">
                            <div>
                                <div class="card-title">${g.isFinal ? 'ציון סופי משוקלל' : 'ציון נוכחי'}</div>
                                <div class="grade-big" style="margin-top:6px">${g.current ?? '—'}</div>
                            </div>
                            <div style="text-align:end;font-size:13px" class="muted">
                                <div>ממוצע מטלות: <strong style="color:var(--label)">${g.assignmentsAvg ?? '—'}</strong>${g.gradedCount ? ` (${g.gradedCount})` : ''}</div>
                                <div>בחינה: <strong style="color:var(--label)">${g.examGrade ?? '—'}</strong></div>
                            </div>
                        </div>
                        <hr class="mt-16">
                        <div class="form-grid keep mt-16">
                            <div class="field">
                                <label for="exw">משקל הבחינה (%)</label>
                                <input id="exw" class="input" type="number" min="0" max="100" inputmode="numeric" placeholder="לדוגמה 70" value="${g.examWeight ?? ''}" data-change="exam-weight" data-course="${c.id}">
                            </div>
                            <div class="field">
                                <label for="tgt">ציון יעד</label>
                                <input id="tgt" class="input" type="number" min="0" max="100" inputmode="numeric" value="${ui.targetGrade}" data-change="target-grade">
                            </div>
                        </div>
                        <div class="banner mt-12" style="--c: ${need ? (need.feasible ? 'var(--green)' : 'var(--red)') : 'var(--gray)'}">
                            ${icon('calc')}
                            <div style="flex:1;font-size:14px">${need
                                ? need.feasible
                                    ? html`כדי להגיע ל-<strong>${ui.targetGrade}</strong> צריך לקבל בבחינה לפחות <strong>${need.needed}</strong>.`
                                    : html`עם ממוצע המטלות הנוכחי, ${ui.targetGrade} כבר לא בהישג יד (נדרש ${need.needed}).`
                                : 'הגדירו את משקל הבחינה כדי לחשב כמה צריך לקבל בה.'}</div>
                        </div>
                    </div>
                </section>
                ${c.time || c.instructor ? html`<section class="section">
                    ${sectionHead('📋 פרטים')}
                    <div class="list">
                        ${c.instructor ? html`<div class="row"><span class="muted" style="width:80px">מרצה</span><span class="row-main">${c.instructor}</span></div>` : ''}
                        ${c.time ? html`<div class="row"><span class="muted" style="width:80px">זמנים</span><span class="row-main">${c.time}</span></div>` : ''}
                        ${c.code ? html`<div class="row"><span class="muted" style="width:80px">קוד</span><span class="row-main tabular">${c.code}</span></div>` : ''}
                        ${c.credits ? html`<div class="row"><span class="muted" style="width:80px">נ״ז</span><span class="row-main">${c.credits}</span></div>` : ''}
                    </div>
                </section>` : ''}
            </aside>
        </div>`;
}

function unitsTab(app, c, today) {
    const state = app.state;
    const week = courseWeekNumber(c, state.semester, today);
    const firstOpen = c.units.find(u => !isDone(state, c.id, u.id));
    if (!c.units.length) return empty({ emoji: '📚', title: 'אין יחידות לימוד', text: 'הוסיפו את יחידות הסילבוס עם טווח השבועות שלהן, והמערכת תעקוב אחרי הקצב.' });
    return html`<div class="list with-checks">${c.units.map(u => {
        const done = isDone(state, c.id, u.id);
        const range = unitDateRange(u, c, state.semester);
        let status = '';
        if (!done && u.endWeek < week) status = html`<span class="chip red">פיגור</span>`;
        else if (!done && u.startWeek <= week && u.endWeek >= week) status = html`<span class="chip blue">השבוע</span>`;
        else if (!done && firstOpen?.id === u.id) status = html`<span class="chip indigo">הבאה</span>`;
        return html`<div class="${cls('row', done && 'done')}">
            ${check({ done, action: 'item-toggle', data: { course: c.id, item: u.id }, color: c.color })}
            <div class="row-main">
                <div class="row-title">${u.title}</div>
                <div class="row-sub"><span>${u.startWeek === u.endWeek ? `שבוע ${u.startWeek}` : `שבועות ${u.startWeek}–${u.endWeek}`}</span><span>${formatDate(range.start, 'short')}–${formatDate(range.end, 'short')}</span>${u.hours ? html`<span>${u.hours} שע׳</span>` : ''}</div>
            </div>
            <div class="row-trailing">${status}${rowActions(c.id, 'units', u.id)}</div>
        </div>`;
    })}</div>`;
}

function assignmentsTab(app, c, today) {
    const state = app.state;
    if (!c.assignments.length) return empty({ emoji: '📝', title: 'אין מטלות', text: 'הוסיפו מטלות עם מועד הגשה ומשקל, והן יופיעו בלו״ז ובמשימות.' });
    return html`<div class="list with-checks">${c.assignments.map(a => {
        const done = isDone(state, c.id, a.id);
        const days = a.date ? diffDays(today, a.date) : null;
        return html`<div class="${cls('row', done && 'done')}">
            ${check({ done, action: 'item-toggle', data: { course: c.id, item: a.id }, color: c.color, label: done ? 'בטל הגשה' : 'סמן כהוגשה' })}
            <div class="row-main">
                <div class="row-title">${a.title}${a.mandatory ? html` <span class="chip orange" style="height:18px;font-size:11px">חובה</span>` : ''}</div>
                <div class="row-sub"><span>${a.date ? formatDate(a.date, 'weekday') : 'ללא תאריך'}${a.time ? ` · ${a.time}` : ''}</span>${a.points ? html`<span>${a.points} נק׳</span>` : ''}</div>
            </div>
            <div class="row-trailing">
                ${!done && days !== null && days <= 14 ? dueChip(days) : ''}
                ${gradeInput(c.id, a.id, gradeOf(state, c.id, a.id), `ציון ב${a.title}`)}
                ${rowActions(c.id, 'assignments', a.id)}
            </div>
        </div>`;
    })}</div>`;
}

function meetingsTab(app, c, today) {
    const state = app.state;
    const now = app.now();
    if (!c.meetings.length) return empty({ emoji: '🎒', title: 'אין מפגשים', text: 'הוסיפו הרצאות, תרגולים ומפגשים כדי לראות אותם בלו״ז ולעקוב אחרי נוכחות.' });
    const types = [...new Set(c.meetings.map(m => m.type || 'meeting'))];
    const filter = ui.meetingFilter && types.includes(ui.meetingFilter) ? ui.meetingFilter : 'all';
    const list = c.meetings.filter(m => filter === 'all' || m.type === filter);
    const firstUpcoming = list.findIndex(m => m.date >= today);
    return html`
        ${types.length > 1 ? html`<div style="margin-bottom:12px">${segmented([{ value: 'all', label: 'הכול' }, ...types.map(t => ({ value: t, label: MEETING_TYPES[t] }))], filter, 'meeting-filter')}</div>` : ''}
        <div class="list with-checks">${list.map((m, idx) => {
            const done = isDone(state, c.id, m.id);
            const start = dateTimeOf(m.date, m.time);
            const past = start && start <= now;
            return html`<div class="row" ${idx === firstUpcoming ? html`id="first-upcoming"` : ''}>
                ${past || done ? check({ done, action: 'item-toggle', data: { course: c.id, item: m.id }, color: c.color, label: done ? 'בטל נוכחות' : 'סמן נוכחות' }) : html`<div class="check" style="border-style:dotted" aria-hidden="true"></div>`}
                <div class="row-main">
                    <div class="row-title">${m.title}${m.type && m.type !== 'meeting' ? html` <span class="chip ${m.type === 'lecture' ? 'blue' : m.type === 'tutorial' ? 'purple' : 'teal'}" style="height:18px;font-size:11px">${MEETING_TYPES[m.type]}</span>` : ''}</div>
                    <div class="row-sub"><span>${m.date ? formatDate(m.date, 'weekday') : 'ללא תאריך'}</span>${m.time ? html`<span class="tabular">${formatTimeRange(m.time, m.endTime)}</span>` : ''}${m.location ? html`<span>${icon('pin', 'icon-xs')}${m.location}</span>` : ''}</div>
                </div>
                <div class="row-trailing">
                    ${past && !done ? html`<span class="chip red">לא נכחתי</span>` : ''}
                    ${m.date === today ? html`<span class="chip orange">היום</span>` : ''}
                    ${m.url ? html`<a class="btn-icon sm" href="${m.url}" target="_blank" rel="noopener" aria-label="קישור למפגש">${icon(past ? 'play' : 'video', 'icon-sm')}</a>` : ''}
                    ${rowActions(c.id, 'meetings', m.id)}
                </div>
            </div>`;
        })}</div>`;
}

function examsTab(app, c, today) {
    const state = app.state;
    if (!c.exams.length) return empty({ emoji: '🎓', title: 'לא הוגדרו בחינות', text: 'הוסיפו את מועדי א׳ ו-ב׳ כדי לקבל ספירה לאחור, תזכורות ביומן וחישוב ציון.' });
    return html`<div class="list with-icons">${c.exams.map(e => {
        const days = e.date ? diffDays(today, e.date) : null;
        return html`<div class="${cls('row', days !== null && days < 0 && 'dim')}">
            <div class="icon-badge" style="--c: ${days !== null && days >= 0 ? 'var(--red)' : 'var(--gray)'}">${icon('exam')}</div>
            <div class="row-main">
                <div class="row-title strong">${e.title}${e.moed ? ` · מועד ${e.moed}` : ''}</div>
                <div class="row-sub"><span>${e.date ? formatDate(e.date, 'weekday') : 'ללא תאריך'}</span>${e.time ? html`<span class="tabular">${formatTimeRange(e.time, e.endTime)}</span>` : ''}${e.location ? html`<span>${e.location}</span>` : ''}</div>
            </div>
            <div class="row-trailing">
                ${days !== null && days >= 0 ? html`<span class="chip red">${relativeDays(days)}</span>` : ''}
                ${gradeInput(c.id, e.id, gradeOf(state, c.id, e.id), `ציון ב${e.title}`)}
                ${rowActions(c.id, 'exams', e.id)}
            </div>
        </div>`;
    })}</div>`;
}

function linksTab(app, c) {
    if (!c.links.length) return empty({ emoji: '🔗', title: 'אין קישורים', text: 'אתר הקורס, זום, דרייב, פורום — הכול במקום אחד.' });
    const color = { globe: 'var(--blue)', video: 'var(--green)', folder: 'var(--orange)', chat: 'var(--purple)', book: 'var(--indigo)', doc: 'var(--gray)', link: 'var(--teal)' };
    return html`<div class="list with-icons">${c.links.map(l => html`<div class="row">
        <div class="icon-badge" style="--c: ${color[l.icon] || 'var(--blue)'}">${icon(LINK_ICONS[l.icon] ? l.icon : 'globe')}</div>
        <a class="row-main" href="${l.url || '#'}" target="_blank" rel="noopener noreferrer" style="color:inherit">
            <div class="row-title strong">${l.title}</div>
            <div class="row-sub ltr truncate" style="display:block">${l.url}</div>
        </a>
        <div class="row-trailing">${rowActions(c.id, 'links', l.id)}${icon('external', 'icon-sm')}</div>
    </div>`)}</div>`;
}

export function render(app, route) {
    const state = app.state;
    const c = state.courses.find(x => x.id === route.params[0]);
    if (!c) {
        return html`${navbar({ start: html`<a class="btn btn-plain" href="#/courses">${icon('chevron-back', 'icon-sm')}קורסים</a>` })}
            ${empty({ emoji: '🕵️', title: 'הקורס לא נמצא', text: 'ייתכן שהוא נמחק.', action: html`<a class="btn btn-filled" href="#/courses">לכל הקורסים</a>` })}`;
    }
    const now = app.now();
    const today = todayISO(now);
    const tab = TABS.some(t => t.value === route.params[1]) ? route.params[1] : (ui.courseTab[c.id] || 'overview');
    ui.courseTab[c.id] = tab;
    const sum = courseSummary(c, state, now);
    const update = app.catalogUpdates().find(u => u.course.id === c.id);
    const counts = { units: c.units.length, assignments: c.assignments.length, meetings: c.meetings.length, exams: c.exams.length, links: c.links.length };
    const kind = KIND_OF_TAB[tab];

    const body = {
        overview: () => overview(app, c, sum, today),
        units: () => unitsTab(app, c, today),
        assignments: () => assignmentsTab(app, c, today),
        meetings: () => meetingsTab(app, c, today),
        exams: () => examsTab(app, c, today),
        links: () => linksTab(app, c),
    }[tab]();

    return html`
        ${navbar({
            title: c.name,
            start: html`<a class="btn btn-plain" href="#/courses">${icon('chevron-back', 'icon-sm')}קורסים</a>`,
            end: html`<button class="btn-icon" data-action="course-menu" data-course="${c.id}" aria-label="אפשרויות נוספות">${icon('more')}</button>`,
        })}
        <header class="page-head course-hero" style="${colorVar(c.color)}">
            ${emojiButton(c, html`data-action="course-emoji" data-course="${c.id}"`, { size: 'lg', style: colorVar(c.color) })}
            <div class="page-head-text">
                <h1 class="large-title" data-large-title>${c.name}</h1>
                <div class="meta-line">
                    ${c.code ? html`<span class="tabular">${c.code}</span>` : ''}
                    ${c.instructor ? html`<span>${icon('users', 'icon-xs')}${c.instructor}</span>` : ''}
                    ${c.time ? html`<span>${icon('clock', 'icon-xs')}${c.time}</span>` : ''}
                    ${c.source ? html`<span>${icon('catalog', 'icon-xs')}מהמאגר</span>` : ''}
                </div>
            </div>
            <div class="hstack">
                <button class="btn btn-gray btn-sm" data-action="course-edit" data-course="${c.id}">${icon('pencil', 'icon-sm')}עריכה</button>
                <button class="btn btn-gray btn-sm desktop-only" data-action="course-menu" data-course="${c.id}">${icon('more', 'icon-sm')}</button>
            </div>
        </header>

        ${c.institution === 'openu' && !c.assignments.length ? html`<div class="banner" style="margin-bottom:16px;--c: var(--accent)">
            <span aria-hidden="true" style="font-size:22px">📘</span><div style="flex:1"><strong>חסר כאן לוח הזמנים.</strong> צרפו חוברת קורס או קובץ לו״ז, או הדביקו הודעה מהפורום, וסמי ימלא שבועות, ממ״נים ומועדי הגשה.</div>
            <button class="btn btn-tinted btn-sm" data-action="course-import" data-tab="file" data-course="${c.id}">השלמה</button>
        </div>` : ''}
        ${update ? html`<div class="banner" style="margin-bottom:16px">
            ${icon('sync')}<div style="flex:1"><strong>גרסה חדשה של הקורס במאגר.</strong> העדכון שומר על הסימונים והציונים שלך.</div>
            <button class="btn btn-tinted btn-sm" data-action="catalog-update" data-course="${c.id}">עדכן</button>
        </div>` : ''}

        <div class="hstack wrap" style="justify-content:space-between;margin-bottom:18px">
            ${segmented(TABS.map(t => ({ value: t.value, label: counts[t.value] !== undefined ? html`${t.label} <span class="faint tabular">${counts[t.value]}</span>` : t.label })), tab, 'course-tab', { data: { course: c.id } })}
            ${kind ? html`<button class="btn btn-tinted btn-sm" data-action="item-add" data-course="${c.id}" data-kind="${kind}">${icon('plus', 'icon-sm')}${ADD_LABEL[kind]}</button>` : ''}
        </div>

        ${body}
    `;
}

export function mount(el, app, route, { navigated }) {
    // Meetings tab: bring the next upcoming meeting into view when the tab opens.
    if (!navigated) return;
    const next = el.querySelector('#first-upcoming');
    if (next && next.getBoundingClientRect().top > window.innerHeight * 0.8) {
        next.scrollIntoView({ block: 'center', behavior: 'instant' });
    }
}
