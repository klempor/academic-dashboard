// Reusable view fragments.
import { html, cls, colorVar } from './html.js';
import { icon } from './icons.js';
import { relativeDays, formatDate, pluralWeeks } from '../core/dates.js';
import { ui } from './uistate.js';
import { courseEmoji } from '../core/emoji.js';

export function ring(pct, { size = 46, stroke = 5, color = '', label = null, title = '' } = {}) {
    const r = (size - stroke) / 2;
    const c = 2 * Math.PI * r;
    const p = Math.max(0, Math.min(100, pct || 0));
    return html`<div class="ring" style="${colorVar(color)}; width:${size}px; height:${size}px" ${title ? html`title="${title}"` : ''}>
        <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
            <circle class="track" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}"/>
            <circle class="value" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}" stroke-linecap="round"
                stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${(c * (1 - p / 100)).toFixed(2)}"/>
        </svg>
        ${label !== null ? html`<span class="ring-label">${label}</span>` : ''}
    </div>`;
}

export function progressBar(pct, color = '', thin = false) {
    return html`<div class="${cls('progress', thin && 'thin')}" style="${colorVar(color)}"><span style="width:${Math.max(0, Math.min(100, pct || 0))}%"></span></div>`;
}

/** Round check button. `attrs` are data-* attributes for the action. */
export function check({ done, action, data = {}, color = '', label = '' }) {
    const key = Object.values(data).join(':');
    const pop = ui.popKey === key;
    return html`<button type="button" role="checkbox" aria-checked="${done ? 'true' : 'false'}" aria-label="${label || (done ? 'בטל סימון' : 'סמן כבוצע')}"
        class="${cls('check', done && 'is-done', pop && 'pop')}" style="${colorVar(color)}"
        data-action="${action}" ${Object.entries(data).map(([k, v]) => html` data-${k}="${v}"`)}>${icon('check', '', 3)}</button>`;
}

const PACE_CHIP = { LAG: 'red', ON_TRACK: 'green', AHEAD: 'indigo', DONE: 'teal', EMPTY: 'gray' };
const PACE_EMOJI = { LAG: '🐢', ON_TRACK: '✅', AHEAD: '🚀', DONE: '🏆', EMPTY: '📭' };
export function paceChip(pace) {
    return html`<span class="${cls('chip', PACE_CHIP[pace.key])}">${PACE_EMOJI[pace.key] || ''} ${pace.label}</span>`;
}

export function avatar(course, size = '') {
    const text = courseEmoji(course);
    return html`<div class="${cls('avatar', size)}" style="${colorVar(course.color)}" aria-hidden="true">${text}</div>`;
}

export function navbar({ title = '', start = '', end = '' } = {}) {
    return html`<div class="navbar" data-navbar>
        <div class="navbar-side">${start}</div>
        <div class="navbar-title">${title}</div>
        <div class="navbar-side end">${end}</div>
    </div>`;
}

export function pageHead({ eyebrow = '', title, sub = '', trailing = '' }) {
    return html`<header class="page-head">
        <div class="page-head-text">
            ${eyebrow ? html`<div class="eyebrow">${eyebrow}</div>` : ''}
            <h1 class="large-title" data-large-title>${title}</h1>
            ${sub ? html`<p class="page-sub">${sub}</p>` : ''}
        </div>
        ${trailing ? html`<div class="hstack wrap">${trailing}</div>` : ''}
    </header>`;
}

export function sectionHead(title, { count = null, trailing = '' } = {}) {
    return html`<div class="section-head">
        <h2 class="section-title">${title}${count !== null ? html`<span class="count-pill">${count}</span>` : ''}</h2>
        ${trailing}
    </div>`;
}

export function empty({ iconName = 'inbox', emoji = '', title, text = '', action = '' }) {
    return html`<div class="empty">
        ${emoji ? html`<div class="empty-emoji" aria-hidden="true">${emoji}</div>` : icon(iconName, 'icon-lg', 1.5)}
        <div class="empty-title">${title}</div>
        ${text ? html`<p>${text}</p>` : ''}
        ${action ? html`<div class="mt-12">${action}</div>` : ''}
    </div>`;
}

export function courseTag(item) {
    if (!item.courseName) return '';
    return html`<span class="hstack gap-4" style="${colorVar(item.color)}"><span class="dot"></span><span class="course-tag" style="color: var(--c)">${item.emoji ? item.emoji + ' ' : ''}${item.courseName}</span></span>`;
}

export function dueChip(daysLeft, { overdueWord = 'באיחור' } = {}) {
    if (daysLeft === null || daysLeft === undefined) return '';
    if (daysLeft < 0) return html`<span class="chip red">${overdueWord} ${-daysLeft === 1 ? 'יום' : -daysLeft === 2 ? 'יומיים' : -daysLeft + ' ימים'}</span>`;
    if (daysLeft === 0) return html`<span class="chip orange">🔥 היום</span>`;
    if (daysLeft === 1) return html`<span class="chip yellow">⚡ מחר</span>`;
    return html`<span class="chip gray">${relativeDays(daysLeft)}</span>`;
}

const KIND_LABEL = { unit: 'יחידה', assignment: 'מטלה', exam: 'בחינה', task: 'משימה' };

/** One row of the Today agenda (an item from computeWeeklyPlan). */
export function planItemRow(item, { recentlyDone = false } = {}) {
    const isTask = item.kind === 'task';
    const done = recentlyDone;
    let leading;
    if (item.kind === 'exam') {
        leading = html`<div class="emoji-badge sm" style="--c: var(--red)" aria-hidden="true">🎓</div>`;
    } else if (isTask) {
        leading = check({ done, action: 'task-toggle', data: { task: item.id }, color: item.color || '' });
    } else {
        leading = check({ done, action: 'item-toggle', data: { course: item.courseId, item: item.id }, color: item.color });
    }

    const sub = [];
    if (item.courseName) sub.push(courseTag(item));
    if (item.kind === 'unit') {
        sub.push(html`<span>${item.weeks[0] === item.weeks[1] ? `שבוע ${item.weeks[0]}` : `שבועות ${item.weeks[0]}–${item.weeks[1]}`}</span>`);
    } else if (item.dueDate) {
        sub.push(html`<span>${formatDate(item.dueDate, 'weekdayShort')}${item.dueTime ? ` · ${item.dueTime}` : ''}</span>`);
    }
    if (item.kind === 'assignment' && item.points) sub.push(html`<span>${item.points} נק׳</span>`);
    if (item.kind === 'exam' && item.moed) sub.push(html`<span>מועד ${item.moed}</span>`);
    if (item.kind === 'exam' && item.location) sub.push(html`<span>${item.location}</span>`);
    if (item.byAgent) sub.push(html`<span class="chip purple" title="נוסף על ידי סוכן AI">🤖 מהסוכן</span>`);

    let trailing;
    if (item.kind === 'unit' && item.lagWeeks) trailing = html`<span class="chip red">🐢 פיגור ${pluralWeeks(item.lagWeeks)}</span>`;
    else if (item.kind === 'unit') trailing = html`<span class="chip ${item.bucket === 'thisWeek' ? 'blue' : 'gray'}">${item.bucket === 'thisWeek' ? '🎯 לסיים השבוע' : '⏳ בתהליך'}</span>`;
    else trailing = dueChip(item.daysLeft);

    const tab = { unit: 'units', assignment: 'assignments', exam: 'exams' }[item.kind];
    return html`<div class="${cls('row', done && 'done')}">
        ${leading}
        <div class="row-main ${tab ? 'tappable' : ''}" ${tab ? html`data-action="open-course" data-course="${item.courseId}" data-tab="${tab}" role="button" tabindex="0"` : ''} style="cursor:${tab ? 'pointer' : 'default'}">
            <div class="row-title">${item.title}<span class="sr-only"> (${KIND_LABEL[item.kind]})</span></div>
            <div class="row-sub">${sub}</div>
        </div>
        <div class="row-trailing">${trailing}</div>
    </div>`;
}

export function segmented(options, value, action, extra = {}) {
    return html`<div class="segmented ${extra.block ? 'block' : ''}" role="group">
        ${options.map(o => html`<button type="button" aria-pressed="${o.value === value ? 'true' : 'false'}" data-action="${action}" data-value="${o.value}" ${Object.entries(extra.data || {}).map(([k, v]) => html` data-${k}="${v}"`)}>${o.label}</button>`)}
    </div>`;
}
