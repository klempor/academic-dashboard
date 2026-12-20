// "קורסים" — all courses at a glance.
import { html, colorVar } from '../ui/html.js';
import { icon } from '../ui/icons.js';
import { navbar, pageHead, ring, progressBar, paceChip, avatar, empty } from '../ui/components.js';
import { courseSummary } from '../core/planner.js';
import { formatDate, relativeDays, diffDays, todayISO } from '../core/dates.js';
import { weightedAverage } from '../core/grades.js';

function courseCard(sum, today) {
    const c = sum.course;
    const nextLine = (iconName, label, value) => html`<div class="line">${icon(iconName, 'icon-xs')}<span>${label}</span><strong class="truncate">${value}</strong></div>`;
    return html`<article class="card tappable course-card" style="${colorVar(c.color)}" data-action="open-course" data-course="${c.id}" role="button" tabindex="0" aria-label="${c.name}">
        <div class="course-card-head">
            ${avatar(c)}
            <div style="flex:1;min-width:0">
                <h3 class="course-card-name">${c.name}</h3>
                <div class="course-card-meta truncate">${[c.code, c.instructor].filter(Boolean).join(' · ') || 'ללא פרטים'}</div>
            </div>
            ${paceChip(sum.pace)}
        </div>
        <div class="course-card-body">
            ${ring(sum.units.pct, { size: 58, stroke: 6, color: c.color, label: `${sum.units.pct}%`, title: 'יחידות לימוד שהושלמו' })}
            <div class="course-card-stats">
                <div>
                    <div class="mini-stat-label"><span>יחידות לימוד</span><span>${sum.units.done}/${sum.units.total}</span></div>
                    ${progressBar(sum.units.pct, c.color, true)}
                </div>
                ${sum.points.required ? html`<div>
                    <div class="mini-stat-label"><span>נקודות מטלה</span><span>${sum.points.done}/${sum.points.required}</span></div>
                    ${progressBar(sum.points.pct, 'var(--orange)', true)}
                </div>` : html`<div>
                    <div class="mini-stat-label"><span>מטלות שהוגשו</span><span>${sum.assignments.submitted}/${sum.assignments.total}</span></div>
                    ${progressBar(sum.assignments.pct, 'var(--orange)', true)}
                </div>`}
            </div>
        </div>
        <div class="course-card-foot">
            ${nextLine('unit', 'עכשיו:', sum.currentUnit ? sum.currentUnit.title : sum.units.total ? 'הושלמו כל היחידות' : '—')}
            ${nextLine('assignment', 'הגשה:', sum.nextAssignment ? `${sum.nextAssignment.title} · ${relativeDays(diffDays(today, sum.nextAssignment.date))}` : 'אין')}
            ${sum.nextExam ? nextLine('exam', 'בחינה:', `${formatDate(sum.nextExam.date, 'short')} · ${relativeDays(sum.daysToExam)}`) : nextLine('meeting', 'מפגש:', sum.nextMeeting ? `${formatDate(sum.nextMeeting.date, 'weekdayShort')} ${sum.nextMeeting.time || ''}` : 'אין')}
        </div>
    </article>`;
}

export function render(app) {
    const state = app.state;
    const now = app.now();
    const today = todayISO(now);
    const sums = state.courses.map(c => courseSummary(c, state, now));
    const credits = state.courses.reduce((s, c) => s + (c.credits || 0), 0);
    const avg = weightedAverage(sums.map(s => ({ grade: s.grade.current, credits: s.course.credits || 0 })));
    const updates = app.catalogUpdates();

    const addBtn = html`<button class="btn btn-filled btn-sm" data-action="add-course-menu">${icon('plus', 'icon-sm')}קורס</button>`;
    const sub = [`${state.courses.length} קורסים`, credits ? `${credits} נ״ז` : '', avg !== null ? `ממוצע נוכחי ${avg}` : ''].filter(Boolean).join(' · ');

    return html`
        ${navbar({ title: 'קורסים', end: html`<button class="btn-icon" data-action="add-course-menu" aria-label="הוספת קורס">${icon('plus')}</button>` })}
        ${pageHead({ title: 'הקורסים שלי', sub, trailing: html`<span class="desktop-only">${addBtn}</span>` })}

        ${updates.length ? html`<div class="banner" style="margin-bottom:18px">
            ${icon('sync')}
            <div style="flex:1"><strong>יש עדכונים במאגר</strong> · ${updates.map(u => u.course.name).join(', ')}</div>
            <button class="btn btn-tinted btn-sm" data-action="catalog-update-all">עדכן</button>
        </div>` : ''}

        ${state.courses.length ? html`<div class="grid grid-auto">${sums.map(s => courseCard(s, today))}</div>`
            : empty({ iconName: 'courses', title: 'אין עדיין קורסים', text: 'הוסיפו קורס מהמאגר או צרו אחד בעצמכם.', action: addBtn })}
    `;
}
