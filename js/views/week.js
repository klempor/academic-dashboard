// "השבוע" — calendar week (desktop) / agenda (mobile) of all courses.
import { html, cls, colorVar } from '../ui/html.js';
import { icon } from '../ui/icons.js';
import { navbar, pageHead, empty, check } from '../ui/components.js';
import { itemsOnDate, unitsInWeek } from '../core/planner.js';
import { addDays, formatDate, todayISO, startOfWeek, HEBREW_DAYS, formatTimeRange } from '../core/dates.js';
import { weekNumberAt } from '../core/semester.js';
import { MEETING_TYPES } from '../core/schema.js';
import { ui } from '../ui/uistate.js';

function eventChip(e) {
    const it = e.item;
    const data = e.kind === 'task'
        ? html`data-action="task-toggle" data-task="${it.id}"`
        : e.kind === 'exam'
            ? html`data-action="open-course" data-course="${e.courseId}" data-tab="exams"`
            : html`data-action="item-toggle" data-course="${e.courseId}" data-item="${it.id}"`;
    let stateIcon = '';
    let stateCls = '';
    if (e.kind === 'meeting') {
        if (e.done) { stateIcon = icon('user-check', 'state-icon'); stateCls = 'attended'; }
        else if (e.past) { stateIcon = icon('user-x', 'state-icon'); stateCls = 'missed'; }
    }
    const time = e.kind === 'meeting' ? formatTimeRange(it.time, it.endTime)
        : e.kind === 'assignment' ? `הגשה${it.time ? ' ' + it.time : ''}`
        : e.kind === 'exam' ? `בחינה${it.moed ? ' · מועד ' + it.moed : ''}${it.time ? ' · ' + it.time : ''}`
        : 'משימה';
    const label = e.kind === 'meeting' ? (e.done ? 'בטל סימון נוכחות' : 'סמן נוכחות') : e.kind === 'exam' ? 'פתח בחינה' : (e.done ? 'בטל סימון' : 'סמן כבוצע');
    return html`<button type="button" class="${cls('event', e.kind === 'assignment' && 'deadline', e.kind === 'exam' && 'exam', e.kind !== 'meeting' && e.done && 'done', stateCls)}"
        style="${colorVar(e.color || '#8e8e93')}" ${data} aria-label="${label}: ${it.title}">
        ${stateIcon}
        <div class="event-time">${time}</div>
        <div class="event-title">${it.title}</div>
        ${e.courseName ? html`<div class="event-course">${e.emoji ? e.emoji + ' ' : ''}${e.courseName}${e.kind === 'meeting' && it.type && it.type !== 'meeting' ? ` · ${MEETING_TYPES[it.type]}` : ''}</div>` : ''}
    </button>`;
}

function agendaRow(e) {
    const it = e.item;
    const isCheckable = e.kind !== 'exam';
    const action = e.kind === 'task' ? 'task-toggle' : 'item-toggle';
    const data = e.kind === 'task' ? { task: it.id } : { course: e.courseId, item: it.id };
    const sub = e.kind === 'meeting' ? formatTimeRange(it.time, it.endTime) : e.kind === 'assignment' ? 'הגשה' : e.kind === 'exam' ? `בחינה${it.moed ? ' · מועד ' + it.moed : ''}` : 'משימה';
    return html`<div class="${cls('row', e.kind !== 'meeting' && e.done && 'done')}">
        ${isCheckable ? check({ done: e.done, action, data, color: e.color }) : html`<div class="icon-badge" style="--c: var(--red)">${icon('exam')}</div>`}
        <div class="row-main">
            <div class="row-title">${it.title}</div>
            <div class="row-sub"><span style="${colorVar(e.color)};color:var(--c);font-weight:600">${e.emoji ? e.emoji + ' ' : ''}${e.courseName}</span><span>${sub}</span>${e.kind === 'meeting' && it.type !== 'meeting' ? html`<span>${MEETING_TYPES[it.type] || ''}</span>` : ''}</div>
        </div>
        ${e.kind === 'meeting' && e.past && !e.done ? html`<span class="chip red">לא סומנה נוכחות</span>` : ''}
    </div>`;
}

// Weekly study goals: units whose recommended window covers this week.
function goalsHead(units) {
    const done = units.filter(u => u.done).length;
    const all = done === units.length;
    return html`<div class="goals-head">
        <span class="goals-title">${all ? '🏆' : '🎯'} יעדי הלימוד של השבוע</span>
        <span class="goals-count">${all ? 'הכול הושלם! 🎉' : `${done}/${units.length}`}</span>
        <span class="goals-bar"><span style="width:${Math.round((done / units.length) * 100)}%"></span></span>
    </div>`;
}

function goalPill(u) {
    return html`<div class="${cls('goal', u.done && 'done')}" style="${colorVar(u.color)}">
        ${check({ done: u.done, action: 'item-toggle', data: { course: u.courseId, item: u.unit.id }, color: u.color })}
        <span class="goal-emoji" aria-hidden="true">${u.emoji || '📘'}</span>
        <div class="goal-text">
            <div class="goal-title">${u.unit.title}</div>
            <div class="goal-course">${u.courseName}</div>
            ${u.ending && !u.done ? html`<div class="goal-due">⏳ עד סוף השבוע</div>` : ''}
        </div>
    </div>`;
}

function goalRow(u) {
    return html`<div class="${cls('row', u.done && 'done')}">
        ${check({ done: u.done, action: 'item-toggle', data: { course: u.courseId, item: u.unit.id }, color: u.color })}
        <div class="row-main">
            <div class="row-title">${u.unit.title}</div>
            <div class="row-sub"><span style="${colorVar(u.color)};color:var(--c);font-weight:600">${u.emoji || '📘'} ${u.courseName}</span></div>
        </div>
        ${u.ending && !u.done ? html`<span class="chip orange">⏳ השבוע</span>` : ''}
    </div>`;
}

export function render(app) {
    const state = app.state;
    const now = app.now();
    const today = todayISO(now);
    const weekStart = addDays(startOfWeek(today), ui.weekOffset * 7);
    const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
    const weekNum = weekNumberAt(weekStart, state.semester.startDate);
    const inSemester = weekStart <= state.semester.endDate && addDays(weekStart, 6) >= state.semester.startDate;
    const units = unitsInWeek(state, weekStart);
    const dayItems = days.map(d => itemsOnDate(state, d, now));
    const total = dayItems.reduce((s, l) => s + l.length, 0);

    const title = inSemester && weekNum >= 1 ? `שבוע ${weekNum}` : 'שבוע';
    const range = `${formatDate(days[0], 'short')} – ${formatDate(days[6], 'short')}`;

    const nav = html`<div class="week-nav">
        <button class="btn-icon filled" data-action="week-shift" data-delta="-1" aria-label="השבוע הקודם">${icon('chevron-back')}</button>
        <button class="btn btn-gray btn-sm" data-action="week-today" ${ui.weekOffset === 0 ? 'disabled' : ''}>היום</button>
        <button class="btn-icon filled" data-action="week-shift" data-delta="1" aria-label="השבוע הבא">${icon('chevron-forward')}</button>
    </div>`;

    return html`
        ${navbar({ title: `${title} · ${range}`, end: html`<span class="mobile-only">${nav}</span>` })}
        ${pageHead({ eyebrow: range, title, sub: inSemester ? `${state.semester.name || 'סמסטר'} · ${total ? `${total} אירועים השבוע` : 'שבוע ריק'}` : 'מחוץ לתאריכי הסמסטר', trailing: html`<span class="desktop-only">${nav}</span>` })}

        <section class="section desktop-only">
            <div class="cal">
                ${days.map((d, i) => html`<div class="${cls('cal-head', i === 0 && 'first', d === today && 'today', i >= 5 && 'weekend')}">
                    <div class="cal-dow">${HEBREW_DAYS[i]}</div>
                    <div class="cal-num">${Number(d.slice(8))}</div>
                </div>`)}
                ${units.length ? html`<div class="cal-band">
                    ${goalsHead(units)}
                    <div class="goals">${units.map(goalPill)}</div>
                </div>` : ''}
                ${days.map((d, i) => html`<div class="${cls('cal-body', i === 0 && 'first', d === today && 'today', i >= 5 && 'weekend')}">
                    ${dayItems[i].length ? dayItems[i].map(eventChip) : html`<div class="cal-empty">${i >= 5 ? '😴' : '—'}</div>`}
                </div>`)}
            </div>
            <div class="section-foot">לחיצה על מפגש מסמנת נוכחות, לחיצה על הגשה מסמנת שהוגשה.</div>
        </section>

        ${units.length ? html`<section class="section mobile-only">
            <div class="goals-card">
                ${goalsHead(units)}
                <div class="list with-checks">${units.map(goalRow)}</div>
            </div>
        </section>` : ''}

        <section class="section mobile-only">
            ${days.map((d, i) => html`<div class="agenda-day">
                <div class="${cls('agenda-day-head', d === today && 'today')}">
                    <span class="dnum">${Number(d.slice(8))}</span><span class="dname">יום ${HEBREW_DAYS[i]}</span>
                </div>
                <div class="list with-checks">
                    ${dayItems[i].length ? dayItems[i].map(agendaRow) : html`<div class="row"><span class="muted" style="font-size:14px">אין אירועים</span></div>`}
                </div>
            </div>`)}
        </section>
        ${!state.courses.length ? empty({ iconName: 'calendar', title: 'אין עדיין קורסים' }) : ''}
    `;
}
