// "היום" — the home screen: what needs doing now, upcoming classes, semester pulse.
import { html, colorVar } from '../ui/html.js';
import { icon } from '../ui/icons.js';
import { navbar, pageHead, planItemRow, sectionHead, empty, ring, courseTag, check } from '../ui/components.js';
import { computeWeeklyPlan, weeklyLoad } from '../core/planner.js';
import { formatDate, formatTimeRange, greeting, diffDays, relativeDays, todayISO, dateTimeOf } from '../core/dates.js';
import { buildWeeks, weekIndexAt } from '../core/semester.js';
import { MEETING_TYPES } from '../core/schema.js';
import { ui } from '../ui/uistate.js';

const key = i => (i.kind === 'task' ? `t:${i.id}` : `${i.courseId}:${i.id}`);

function groups(items) {
    const urgent = [], week = [], lag = [], progress = [];
    for (const i of items) {
        if (i.bucket === 'overdue' || (i.kind === 'exam' && i.daysLeft <= 7) || (i.bucket === 'dueSoon' && i.daysLeft <= 1) || (i.kind === 'task' && i.daysLeft !== null && i.daysLeft <= 0)) urgent.push(i);
        else if (i.bucket === 'lagging') lag.push(i);
        else if (i.bucket === 'inProgress' || (i.kind === 'exam')) progress.push(i);
        else week.push(i);
    }
    return { urgent, week, lag, progress };
}

function statTile({ label, value, unit = '', sub = '', iconName, color, action = '' }) {
    return html`<div class="card stat ${action ? 'tappable' : ''}" style="--c: ${color}" ${action}>
        <div class="card-title">${icon(iconName, 'icon-sm')}${label}</div>
        <div class="card-value">${value}${unit ? html`<small>${unit}</small>` : ''}</div>
        ${sub ? html`<div class="card-sub truncate">${sub}</div>` : ''}
    </div>`;
}

export function render(app) {
    const state = app.state;
    const now = app.now();
    const today = todayISO(now);
    const plan = computeWeeklyPlan(state, now);

    // Items checked on this screen stay visible (struck through) until you leave it.
    const live = new Set(plan.items.map(key));
    const pinned = [...ui.recentlyDone.values()].filter(i => !live.has(key(i)));
    const all = [...plan.items, ...pinned].sort((a, b) => b.priority - a.priority || (a.dueDate || '9').localeCompare(b.dueDate || '9'));
    const g = groups(all);
    const rows = list => list.map(i => planItemRow(i, { recentlyDone: ui.recentlyDone.has(key(i)) }));

    const s = plan.semester;
    const semSub = s.phase === 'during'
        ? `שבוע ${s.week} מתוך ${s.totalWeeks} · נותרו ${s.daysLeft} ימים לסמסטר`
        : s.phase === 'before' ? `הסמסטר מתחיל ב-${formatDate(state.semester.startDate, 'month')}` : 'הסמסטר הסתיים — בהצלחה במבחנים!';

    const nextExam = plan.courses.filter(c => c.nextExam).map(c => ({ ...c.nextExam, courseName: c.courseName, color: c.color, emoji: c.emoji }))
        .sort((a, b) => a.date.localeCompare(b.date))[0];
    const examDays = nextExam ? diffDays(today, nextExam.date) : null;
    const lagCourses = plan.courses.filter(c => c.pace === 'LAG').length;

    const weeks = buildWeeks(state.semester.startDate, state.semester.endDate);
    const load = weeklyLoad(state, weeks);
    const curIdx = weekIndexAt(weeks, today);
    const maxLoad = Math.max(4, ...load.map(w => w.score));

    const meetingsByDay = new Map();
    for (const m of plan.meetings.slice(0, 12)) {
        if (!meetingsByDay.has(m.date)) meetingsByDay.set(m.date, []);
        meetingsByDay.get(m.date).push(m);
    }

    const addMenuBtn = html`<button class="btn-icon" data-action="add-menu" aria-label="הוספה">${icon('plus')}</button>`;

    return html`
        ${navbar({ title: 'היום', end: addMenuBtn })}
        ${pageHead({ eyebrow: `${greeting(now)} 👋`, title: formatDate(today, 'weekday'), sub: semSub, trailing: html`<span class="desktop-only">${addMenuBtn}</span>` })}

        <div class="grid grid-4 keep">
            ${statTile({ label: 'באיחור', value: plan.counts.overdue, sub: plan.counts.overdue ? 'מטלות שעבר מועדן' : 'אין — כל הכבוד', iconName: 'alert', color: plan.counts.overdue ? 'var(--red)' : 'var(--green)' })}
            ${statTile({ label: 'להגשה השבוע', value: plan.counts.dueSoon, sub: plan.counts.dueSoon ? 'ב-7 הימים הקרובים' : 'שבוע רגוע', iconName: 'assignment', color: 'var(--orange)' })}
            ${statTile({ label: 'בחינה קרובה', value: examDays === null ? '—' : examDays, unit: examDays === null ? '' : examDays === 1 ? 'יום' : 'ימים', sub: nextExam ? `${nextExam.emoji ? nextExam.emoji + ' ' : ''}${nextExam.courseName}` : 'לא הוגדרו בחינות', iconName: 'exam', color: 'var(--purple)' })}
            ${statTile({ label: 'קצב למידה', value: lagCourses ? lagCourses : '✓', unit: lagCourses ? (lagCourses === 1 ? 'קורס בפיגור' : 'קורסים בפיגור') : '', sub: lagCourses ? `${plan.counts.lagging} יחידות להשלמה` : 'בקצב בכל הקורסים', iconName: 'target', color: lagCourses ? 'var(--red)' : 'var(--teal)' })}
        </div>

        <div class="split mt-24">
            <div>
                ${g.urgent.length ? html`<section class="section">
                    ${sectionHead('דחוף', { count: g.urgent.length })}
                    <div class="list with-checks">${rows(g.urgent)}</div>
                </section>` : ''}

                <section class="section">
                    ${sectionHead('השבוע', { count: g.week.length || null })}
                    <div class="list with-checks">
                        ${g.week.length ? rows(g.week) : html`<div class="empty">${icon('sparkles', 'icon-lg', 1.5)}<div class="empty-title">${g.urgent.length ? 'אין עוד משימות השבוע' : 'הכול מעודכן 🎉'}</div><p>אין הגשות או יחידות שמסתיימות ב-7 הימים הקרובים.</p></div>`}
                        <form class="row" data-submit="quick-task" autocomplete="off">
                            <span class="check" style="border-style:dashed" aria-hidden="true"></span>
                            <input class="row-main" name="title" placeholder="משימה חדשה…" aria-label="הוספת משימה אישית" style="border:0;background:transparent;outline:none;font-size:15px;min-height:26px">
                            <input type="date" name="date" class="input" style="width:auto;min-height:32px;padding:4px 8px;font-size:13px" value="${today}" aria-label="תאריך">
                            <button class="btn btn-tinted btn-sm" type="submit">הוסף</button>
                        </form>
                    </div>
                    <div class="section-foot">סמנו ✓ כדי לעדכן. לחיצה על שורה פותחת את הקורס.</div>
                </section>

                ${g.lag.length ? html`<section class="section">
                    ${sectionHead('השלמת פערים', { count: g.lag.length })}
                    <div class="list with-checks">${rows(g.lag)}</div>
                    <div class="section-foot">יחידות שזמן הלימוד המומלץ שלהן כבר עבר. כדאי לשבץ אותן בימים הקרובים.</div>
                </section>` : ''}

                ${g.progress.length ? html`<section class="section">
                    ${sectionHead('בהמשך', { count: g.progress.length })}
                    <div class="list with-checks">${rows(g.progress)}</div>
                </section>` : ''}
            </div>

            <aside>
                <section class="section">
                    <div class="hero">
                        <div class="hstack" style="justify-content:space-between;align-items:flex-start">
                            <div>
                                <div class="muted" style="font-size:13px;font-weight:600">${state.semester.name || 'הסמסטר שלי'}</div>
                                <div style="font-size:26px;font-weight:800;margin-top:2px" class="rounded-nums">${s.phase === 'during' ? `שבוע ${s.week}` : s.phase === 'before' ? 'עוד לא התחיל' : 'הסתיים'}</div>
                                <div class="muted" style="font-size:13px">${formatDate(state.semester.startDate, 'month')} – ${formatDate(state.semester.endDate, 'month')}</div>
                            </div>
                            ${ring(s.progressPct, { size: 64, stroke: 7, color: '#ffffff', label: html`<span style="color:#fff">${s.progressPct}%</span>` })}
                        </div>
                        <div class="load-bars mt-16" aria-label="עומס הגשות ובחינות לפי שבוע">
                            ${load.map((w, i) => html`<div class="bar" title="שבוע ${w.num}: ${w.score / 2 | 0} אירועים" style="height:${Math.max(8, (w.score / maxLoad) * 100)}%; background:${i === curIdx ? '#fff' : w.score >= 8 ? 'rgba(255,214,10,.95)' : 'rgba(255,255,255,.35)'}"></div>`)}
                        </div>
                        <div class="hstack mt-8" style="justify-content:space-between;font-size:11px"><span class="muted">שבוע 1</span><span class="muted">עומס הגשות ובחינות</span><span class="muted">שבוע ${weeks.length}</span></div>
                    </div>
                </section>

                <section class="section">
                    ${sectionHead('שיעורים קרובים', { trailing: html`<a class="link-btn" href="#/week">לוח שבועי</a>` })}
                    <div class="list with-checks">
                        ${meetingsByDay.size ? [...meetingsByDay.entries()].map(([date, ms]) => html`
                            <div class="section-label" style="padding-top:10px">${date === today ? 'היום' : relativeDays(diffDays(today, date)) === 'מחר' ? 'מחר' : formatDate(date, 'weekday')}</div>
                            ${ms.map(m => {
                                const started = dateTimeOf(m.date, m.time) <= now;
                                return html`<div class="row">
                                    ${started || m.attended ? check({ done: m.attended, action: 'item-toggle', data: { course: m.courseId, item: m.id }, color: m.color, label: 'סמן נוכחות' }) : html`<span class="dot" style="${colorVar(m.color)};width:10px;height:10px;margin-inline:7px"></span>`}
                                    <div class="row-main">
                                        <div class="row-title">${m.title}${m.type !== 'meeting' ? html` <span class="chip gray" style="height:18px;font-size:11px">${MEETING_TYPES[m.type]}</span>` : ''}</div>
                                        <div class="row-sub">${courseTag(m)}${m.location ? html`<span>${m.location}</span>` : ''}</div>
                                    </div>
                                    <div class="row-trailing tabular" style="flex-direction:column;align-items:flex-end;gap:0">
                                        <span style="color:var(--label);font-weight:600">${m.time || ''}</span>
                                        ${m.url ? html`<a href="${m.url}" target="_blank" rel="noopener" class="link-btn" style="font-size:12px">קישור</a>` : ''}
                                    </div>
                                </div>`;
                            })}`) : empty({ iconName: 'calendar', title: 'אין שיעורים בשבוע הקרוב' })}
                    </div>
                </section>

                <section class="section">
                    <div class="card">
                        <div class="hstack" style="align-items:flex-start;gap:12px">
                            <div class="icon-badge" style="--c: var(--indigo)">${icon('sparkles')}</div>
                            <div style="flex:1">
                                <div style="font-weight:700">תכנן את השבוע עם AI</div>
                                <p class="muted" style="font-size:13px;margin-top:2px">מעתיק תמונת מצב מלאה והנחיה מוכנה. מדביקים ב-ChatGPT, Claude או Gemini ומקבלים תוכנית יומית.</p>
                                <div class="hstack wrap mt-12">
                                    <button class="btn btn-filled btn-sm" data-action="ai-copy">${icon('copy', 'icon-sm')}העתק לסוכן AI</button>
                                    <button class="btn btn-gray btn-sm" data-action="ai-preview">תצוגה מקדימה</button>
                                </div>
                            </div>
                        </div>
                    </div>
                </section>
            </aside>
        </div>
    `;
}
