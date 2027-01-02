// Application bootstrap: store, routing, shell (sidebar / tab bar), event wiring,
// incoming links (#sync, #template, ?p=, ?c=), agent exposure, service worker.
import { createStore } from './store.js';
import { createActions } from './actions.js';
import { createFlows } from './flows.js';
import { createSync } from './services/sync.js';
import { loadCatalog, cachedCatalog, findUpdates, institutionOf } from './services/catalog.js';
import { html, setHTML, cls, colorVar } from './ui/html.js';
import { icon, appMark } from './ui/icons.js';
import { installEvents, registerActions, formData } from './ui/events.js';
import { toast, openSheet } from './ui/overlay.js';
import { courseSheet, itemSheet, taskSheet } from './ui/forms.js';
import { emojiSheet } from './ui/emoji.js';
import { institutionSheet, setInstitution } from './ui/institution.js';
import { ui, persistUI } from './ui/uistate.js';
import { confetti, praise, setCelebrations, anotherBoost } from './ui/fun.js';
import { computeStreak } from './core/streak.js';
import { accountSheet, agentSheet, calendarFeedSheet } from './ui/account.js';
import { importSheet } from './ui/import.js';
import { ACCENTS } from './core/schema.js';
import { computeWeeklyPlan, isDone } from './core/planner.js';
import { buildAgentJSON, buildAgentMarkdown } from './core/agent.js';
import { decodeHash } from './core/share.js';
import { isValidISODate, todayISO, formatDateRange } from './core/dates.js';
import { runningSemester } from './core/semester.js';
import { debounce, toNumber } from './core/util.js';
import { APP_VERSION } from './config.js';

import * as todayView from './views/today.js';
import * as weekView from './views/week.js';
import * as coursesView from './views/courses.js';
import * as courseView from './views/course.js';
import * as catalogView from './views/catalog.js';
import * as settingsView from './views/settings.js';
import * as welcomeView from './views/welcome.js';
import { courseEmoji } from './core/emoji.js';

const VIEWS = { today: todayView, week: weekView, courses: coursesView, course: courseView, catalog: catalogView, settings: settingsView, welcome: welcomeView };
const TITLES = { today: 'היום', week: 'השבוע', courses: 'קורסים', course: 'קורס', catalog: 'מאגר', settings: 'הגדרות', welcome: 'ברוכים הבאים' };
const NAV = [
    { route: 'today', label: 'היום', icon: 'today' },
    { route: 'week', label: 'השבוע', icon: 'calendar' },
    { route: 'courses', label: 'קורסים', icon: 'courses' },
    { route: 'catalog', label: 'מאגר', icon: 'catalog' },
    { route: 'settings', label: 'הגדרות', icon: 'settings' },
];

// ------------------------------------------------------------------ app object

const store = createStore();
store.load();

const app = {
    store,
    actions: createActions(store),
    get state() { return store.state; },
    now: () => new Date(),
    catalog: { status: 'loading', index: cachedCatalog(), error: '' },
    navigate(path) {
        const target = `#/${path}`;
        if (location.hash === target) render({ navigated: true });
        else location.hash = target;
    },
    undo() {
        const label = store.undo();
        if (label) toast(`בוטל: ${label}`, { icon: 'undo', color: 'var(--blue)' });
    },
    catalogUpdates() {
        return findUpdates(store.state, app.catalog.index);
    },
    /** Semester dates that don't match the institution's calendar are corrected, and the student is told. */
    alignSemester({ quiet = false } = {}) {
        const r = app.actions.alignSemester(app.catalog.index);
        if (!r || quiet || (r.from.startDate === r.to.startDate && r.from.endDate === r.to.endDate)) return;
        toast(`תאריכי הסמסטר עודכנו לפי ${institutionOf(app.catalog.index, r.to.institution).name}: ${formatDateRange(r.to.startDate, r.to.endDate)}`, {
            icon: 'check', duration: 9000,
            action: { label: 'בטל', onClick: () => app.actions.setSemester({ ...r.from, custom: true }) },
        });
    },
    async refreshCatalog(force = true) {
        app.catalog = { ...app.catalog, status: 'loading' };
        try {
            app.catalog = { status: 'ready', index: await loadCatalog({ force }), error: '' };
            app.alignSemester();
            const fixed = app.actions.restoreCourseStarts(app.catalog.index);
            if (fixed.length) toast(`תיקנתי את שבועות הלימוד של ${fixed.length === 1 ? `"${fixed[0].name}"` : `${fixed.length} קורסים`}`, { icon: 'check', duration: 6000 });
        } catch (e) {
            app.catalog = { status: app.catalog.index ? 'ready' : 'error', index: app.catalog.index, error: e.message };
        }
        render();
    },
};
app.flows = createFlows(app);
app.sync = createSync(store, { onChange: () => render() });

// ------------------------------------------------------------------ theme

const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
    const { appearance, accent, celebrations } = store.state.settings;
    setCelebrations(celebrations);
    const dark = appearance === 'dark' || (appearance === 'system' && darkQuery.matches);
    const root = document.documentElement;
    root.dataset.theme = dark ? 'dark' : 'light';
    const a = ACCENTS[accent] || ACCENTS.blue;
    root.style.setProperty('--accent', dark ? a.dark : a.light);
    const meta = document.querySelector('meta[name="theme-color"]');
    const color = dark ? '#000000' : '#f2f2f7';
    if (meta && meta.content !== color) meta.content = color;
}
darkQuery.addEventListener?.('change', () => { applyTheme(); });

// ------------------------------------------------------------------ routing

function parseRoute() {
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    const name = VIEWS[parts[0]] && parts[0] !== 'welcome' ? parts[0] : 'today';
    return { name, params: parts.slice(1) };
}

// ------------------------------------------------------------------ shell

function renderSidebar(route) {
    const s = store.state;
    const plan = s.courses.length ? computeWeeklyPlan(s, app.now()) : null;
    const urgent = plan ? plan.counts.overdue + plan.items.filter(i => i.bucket === 'dueSoon' && i.daysLeft <= 1).length : 0;
    const sync = app.sync.status();
    setHTML(document.getElementById('sidebar'), html`
        <div class="brand">
            ${appMark()}
            <div style="min-width:0">
                <div class="brand-name">סמי</div>
                <div class="brand-sub truncate">${s.semester.name || 'הסמסטר שלי'}</div>
            </div>
        </div>
        <nav class="side-group" aria-label="ניווט ראשי">
            ${NAV.map(n => html`<a class="side-item" href="#/${n.route}" aria-current="${route.name === n.route || (n.route === 'courses' && route.name === 'course') ? 'page' : 'false'}">
                ${icon(n.icon)}<span>${n.label}</span>
                ${n.route === 'today' && urgent ? html`<span class="count" style="color:var(--red);font-weight:600">${urgent}</span>` : ''}
                ${n.route === 'courses' && s.courses.length ? html`<span class="count">${s.courses.length}</span>` : ''}
                ${n.route === 'catalog' && app.catalogUpdates().length ? html`<span class="count" style="color:var(--accent)">●</span>` : ''}
            </a>`)}
        </nav>
        ${s.courses.length ? html`<div class="side-group">
            <div class="side-label"><span>הקורסים שלי</span><button class="btn-icon sm" data-action="add-course-menu" aria-label="הוספת קורס">${icon('plus', 'icon-sm')}</button></div>
            ${s.courses.map(c => html`<a class="side-item" href="#/course/${c.id}" aria-current="${route.name === 'course' && route.params[0] === c.id ? 'page' : 'false'}">
                <span class="dot" style="${colorVar(c.color)}"></span><span class="truncate">${courseEmoji(c)} ${c.name}</span>
            </a>`)}
        </div>` : ''}
        <div class="side-footer">
            <div class="hstack gap-4">${icon(sync.signedIn ? 'cloud' : 'database', 'icon-xs')}<span>${sync.signedIn ? `מסונכרן${sync.lastSync ? ' · ' + sync.lastSync : ''}` : 'שמור במכשיר הזה'}</span></div>
            <div style="margin-top:4px">גרסה ${APP_VERSION}</div>
        </div>
    `);
}

function renderTabbar(route) {
    setHTML(document.getElementById('tabbar'), html`${NAV.map(n => html`
        <a class="tab" href="#/${n.route}" aria-current="${route.name === n.route || (n.route === 'courses' && route.name === 'course') ? 'page' : 'false'}">
            ${icon(n.icon)}<span>${n.label}</span>
        </a>`)}`);
}

let navObserver = null;
function observeLargeTitle(viewEl) {
    navObserver?.disconnect();
    const title = viewEl.querySelector('[data-large-title]');
    const bar = viewEl.querySelector('[data-navbar]');
    if (!title || !bar) return;
    // Right from the first frame: a screen redrawn while scrolled (every sync does it) must not blink its bar.
    bar.classList.add('still');
    bar.classList.toggle('scrolled', title.getBoundingClientRect().bottom <= 56);
    void bar.offsetHeight;
    bar.classList.remove('still');
    navObserver = new IntersectionObserver(([entry]) => {
        bar.classList.toggle('scrolled', !entry.isIntersecting);
    }, { rootMargin: '-56px 0px 0px 0px', threshold: 0 });
    navObserver.observe(title);
}

// ------------------------------------------------------------------ render

let lastRouteKey = '';
function render({ navigated = false } = {}) {
    applyTheme();
    const route = parseRoute();
    const routeKey = `${route.name}/${route.params.join('/')}`;
    const isNav = navigated || routeKey !== lastRouteKey;
    if (isNav && routeKey !== lastRouteKey) {
        ui.recentlyDone.clear();
        window.scrollTo({ top: 0, behavior: 'instant' });
        document.getElementById('view').closest('.main').scrollTop = 0; // phones scroll inside the app
    }
    lastRouteKey = routeKey;

    let name = route.name;
    if (!store.state.courses.length && ['today', 'week', 'courses'].includes(name)) name = 'welcome';
    const view = VIEWS[name];

    renderSidebar(route);
    renderTabbar(route);
    const el = document.getElementById('view');
    const focusedId = document.activeElement?.id;
    setHTML(el, view.render(app, route));
    view.mount?.(el, app, route, { navigated: isNav });
    if (isNav) {
        el.style.animation = 'none';
        void el.offsetHeight;
        el.style.animation = '';
    }
    if (ui.refocus) {
        el.querySelector(ui.refocus)?.focus();
        ui.refocus = null;
    } else if (focusedId && !isNav) {
        document.getElementById(focusedId)?.focus({ preventScroll: true });
    }
    observeLargeTitle(el);
    ui.popKey = null;

    const course = name === 'course' ? store.state.courses.find(c => c.id === route.params[0]) : null;
    document.title = `${course ? course.name : TITLES[name]} · סמי`;
    publishAgentState();
}

// ------------------------------------------------------------------ agents

const publishAgentState = debounce(() => {
    let el = document.getElementById('dashboard-state');
    if (!el) {
        el = document.createElement('script');
        el.type = 'application/json';
        el.id = 'dashboard-state';
        document.body.appendChild(el);
    }
    el.textContent = JSON.stringify(buildAgentJSON(computeWeeklyPlan(store.state, app.now()), store.state)).replace(/</g, '\\u003c');
}, 400);

window.academicDashboard = Object.freeze({
    version: APP_VERSION,
    docs: 'https://klempor.github.io/academic-dashboard/llms.txt',
    getWeeklyPlan: (opts) => computeWeeklyPlan(store.state, new Date(), opts),
    getAgentBrief: () => buildAgentMarkdown(computeWeeklyPlan(store.state, new Date())),
    getState: () => JSON.parse(JSON.stringify(store.state)),
    markDone: (courseId, itemId, done = true) => { app.actions.setDone(courseId, itemId, !!done); return true; },
    addTask: (title, date = '', courseId = '') => { app.actions.addTask({ title, date, courseId }); return true; },
});

// ------------------------------------------------------------------ actions

// ------------------------------------------------------------------ celebrations

function pointOf(el) {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function kindOf(courseId, itemId) {
    const c = store.state.courses.find(x => x.id === courseId);
    if (!c) return 'task';
    if (c.units.some(i => i.id === itemId)) return 'unit';
    if (c.assignments.some(i => i.id === itemId)) return 'assignment';
    if (c.meetings.some(i => i.id === itemId)) return 'meeting';
    return 'exam';
}

/** Things still to do this week: what "clearing the week" means. */
function openWork() {
    const plan = computeWeeklyPlan(store.state, app.now());
    return plan.items.filter(i => ['overdue', 'dueSoon', 'thisWeek', 'lagging'].includes(i.bucket) || (i.kind === 'task' && i.daysLeft !== null && i.daysLeft <= 7)).length;
}

/** What we compare before/after a check to find milestones. */
function snapshotFor(courseId) {
    const c = store.state.courses.find(x => x.id === courseId);
    const done = id => !!store.state.progress[courseId]?.[id]?.done;
    return {
        open: openWork(),
        streak: computeStreak(store.state, app.now()),
        unitsLeft: c ? c.units.filter(u => !done(u.id)).length : null,
        points: c ? c.assignments.filter(a => done(a.id)).reduce((s, a) => s + (a.points || 0), 0) : 0,
    };
}

function bigWin(message, emoji, icon = 'trophy') {
    confetti(null, { big: true, emoji });
    toast(message, { icon, color: 'var(--orange)', duration: 5000 });
}

function celebrate(kind, origin, before, courseId) {
    if (store.state.settings.celebrations === false || !before) return;
    const after = snapshotFor(courseId);
    const c = store.state.courses.find(x => x.id === courseId);

    // Milestones, biggest first.
    if (before.open > 0 && after.open === 0) {
        return bigWin('ניקית את כל השבוע! סמי גאה בך 🏆', ['🎉', '🏆', '⭐', '🥳']);
    }
    if (c && kind === 'unit' && before.unitsLeft > 0 && after.unitsLeft === 0) {
        return bigWin(`סיימת את כל היחידות ב"${c.name}"! 🎓`, [courseEmoji(c), '🎓', '🏆']);
    }
    if (c && kind === 'assignment' && c.minRequiredPoints && before.points < c.minRequiredPoints && after.points >= c.minRequiredPoints) {
        return bigWin(`צברת ${after.points} נקודות: יש זכאות לבחינה ב"${c.name}"! 🎯`, ['🎯', '✅', '🥳']);
    }
    if (!before.streak.activeToday && after.streak.activeToday && after.streak.days >= 2) {
        confetti(origin, { count: 22, emoji: ['🔥'] });
        toast(`🔥 ${after.streak.days} ימים ברצף! ממשיכים ככה`, { icon: 'bolt', color: 'var(--orange)', duration: 3500 });
        return;
    }
    if (kind === 'meeting') {
        confetti(origin, { count: 8 });
        return;
    }
    confetti(origin, { count: kind === 'assignment' ? 26 : 16, emoji: kind === 'assignment' ? ['⭐', '✨'] : null });
    toast(praise(kind), { icon: 'check', color: 'var(--green)', duration: 2200, action: { label: 'בטל', onClick: () => app.undo() } });
}

function rememberDone(key, item) {
    if (item) ui.recentlyDone.set(key, item);
}

registerActions({
    'item-toggle'(el) {
        const { course, item } = el.dataset;
        const key = `${course}:${item}`;
        const wasDone = isDone(store.state, course, item);
        if (!wasDone && parseRoute().name === 'today') {
            rememberDone(key, computeWeeklyPlan(store.state, app.now()).items.find(i => i.courseId === course && i.id === item));
        } else if (wasDone) {
            ui.recentlyDone.delete(key);
        }
        ui.popKey = key;
        const before = wasDone ? null : snapshotFor(course);
        const origin = pointOf(el);
        app.actions.toggleDone(course, item);
        if (!wasDone) celebrate(kindOf(course, item), origin, before, course);
    },
    'task-toggle'(el) {
        const id = el.dataset.task;
        const t = store.state.tasks.find(x => x.id === id);
        if (!t) return;
        const key = `t:${id}`;
        if (!t.done && parseRoute().name === 'today') rememberDone(key, computeWeeklyPlan(store.state, app.now()).items.find(i => i.kind === 'task' && i.id === id));
        else ui.recentlyDone.delete(key);
        ui.popKey = id;
        const before = t.done ? null : snapshotFor(t.courseId);
        const origin = pointOf(el);
        const wasDone = t.done;
        app.actions.toggleTask(id);
        if (!wasDone) celebrate('task', origin, before, t.courseId);
    },
    'boost'(el) {
        const motto = document.getElementById('motto');
        if (!motto) return;
        ui.motto = anotherBoost(motto.textContent);
        motto.textContent = ui.motto;
        motto.classList.remove('fresh');
        void motto.offsetWidth;
        motto.classList.add('fresh');
        el.classList.remove('wiggle');
        void el.offsetWidth;
        el.classList.add('wiggle');
        confetti(el, { count: 14, emoji: ['💖', '✨', '💪', '🌟', '🥳'] });
    },
    'toggle-celebrations'() {
        const on = store.state.settings.celebrations === false;
        app.actions.setSettings({ celebrations: on });
        if (on) confetti(null, { big: true, emoji: ['🎉', '✨', '🥳'] });
    },
    'open-course'(el) { app.navigate(`course/${el.dataset.course}${el.dataset.tab ? '/' + el.dataset.tab : ''}`); },
    'course-tab'(el) { app.navigate(`course/${el.dataset.course}/${el.dataset.value}`); },
    'add-menu'(el) { app.flows.addMenu(el); },
    'add-course-menu'(el) { app.flows.addCourseMenu(el); },
    'course-new'() { courseSheet(app); },
    'course-import'(el) { importSheet(app, { tab: el.dataset.tab || 'uni', courseId: el.dataset.course || '' }); },
    'course-emoji'(el) {
        const c = app.state.courses.find(x => x.id === el.dataset.course);
        emojiSheet(c, emoji => {
            if (emoji === (c.emoji || '')) return;
            app.actions.updateCourse(c.id, { emoji });
            toast(emoji ? `${emoji} בחירה מעולה` : 'חזרנו לבחירה של סמי', { icon: 'check', action: { label: 'בטל', onClick: () => app.undo() } });
        });
    },
    'course-edit'(el) { courseSheet(app, el.dataset.course); },
    'course-menu'(el) { app.flows.courseMenu(el, el.dataset.course); },
    'item-add'(el) { itemSheet(app, el.dataset.course, el.dataset.kind); },
    'item-edit'(el) { itemSheet(app, el.dataset.course, el.dataset.kind, el.dataset.item); },
    'item-delete'(el) {
        app.actions.deleteItem(el.dataset.course, el.dataset.kind, el.dataset.item);
        toast('נמחק', { icon: 'trash', color: 'var(--red)', action: { label: 'בטל', onClick: () => app.undo() } });
    },
    'meeting-filter'(el) { ui.meetingFilter = el.dataset.value; render(); },
    'week-shift'(el) { ui.weekOffset += Number(el.dataset.delta); render(); },
    'week-today'() { ui.weekOffset = 0; render(); },
    'catalog-inst'(el) { ui.catalogInstitution = el.dataset.id; persistUI(); render(); },
    'catalog-preview'(el) { app.flows.catalogPreview(el.dataset.id); },
    'catalog-add'(el) { app.flows.catalogAdd(el.dataset.id); },
    'catalog-reload'() { app.refreshCatalog(true); },
    'catalog-update'(el) { app.flows.catalogUpdate(el.dataset.course); },
    'catalog-update-all'() { app.flows.catalogUpdateAll(); },
    'program-open'(el) { app.flows.openProgram(el.dataset.id); },
    'welcome-inst'(el) { setInstitution(app, el.dataset.id); },
    'institution-open'() { institutionSheet(app); },
    'institution-later'() { ui.institutionAsked = true; persistUI(); render(); },
    'semester-pick'(el) {
        const r = setInstitution(app, store.state.semester.institution, el.dataset.id);
        if (r) toast(`${r.sem.name}: ${formatDateRange(r.sem.startDate, r.sem.endDate)}`, { icon: 'check', action: { label: 'בטל', onClick: () => app.undo() } });
    },
    'load-demo'() {
        app.actions.loadDemo();
        toast('נטען סמסטר לדוגמה. אפשר למחוק אותו בהגדרות', { icon: 'sparkles', duration: 4500, action: { label: 'בטל', onClick: () => app.undo() } });
    },
    'import-file'() { app.flows.importFile(); },
    'ai-copy'() { app.flows.aiCopy(); },
    'ai-preview'() { app.flows.aiPreview(); },
    'ai-json'() { app.flows.aiJSON(); },
    'export-ics'() { app.flows.exportICS(); },
    'export-backup'() { app.flows.exportBackup(); },
    'sync-link'() { app.flows.syncLink(); },
    'share-template'() { app.flows.shareTemplate(); },
    'snapshots'() { app.flows.snapshots(); },
    'edit-json'() { app.flows.editStateJSON(); },
    'reset-all'() { app.flows.resetAll(); },
    'set-appearance'(el) { app.actions.setSettings({ appearance: el.dataset.value }); },
    'set-accent'(el) { app.actions.setSettings({ accent: el.dataset.value }); },
    'sync-account'() { accountSheet(app); },
    'agent-token'() { agentSheet(app); },
    'calendar-feed'() { calendarFeedSheet(app); },
    'task-new'() { taskSheet(app); },

    // change
    'grade'(el) {
        const v = el.value.trim();
        const grade = v === '' ? null : toNumber(v, null);
        const origin = pointOf(el);
        app.actions.setGrade(el.dataset.course, el.dataset.item, grade);
        if (store.state.settings.celebrations !== false && grade !== null) {
            if (grade >= 100) bigWin('💯 מאה! אין מילים', ['💯', '🤩', '🏆']);
            else if (grade >= 90) { confetti(origin, { count: 24, emoji: ['💯', '⭐'] }); toast('איזה ציון! 🤩', { icon: 'star', color: 'var(--orange)' }); }
        }
    },
    'exam-weight'(el) {
        app.actions.updateCourse(el.dataset.course, { grading: { examWeight: toNumber(el.value, null) } });
    },
    'target-grade'(el) {
        ui.targetGrade = Math.max(0, Math.min(100, toNumber(el.value, 85)));
        persistUI();
        render();
    },
    'semester-field'(el) {
        const d = formData(el.form);
        if (!isValidISODate(d.startDate) || !isValidISODate(d.endDate)) return;
        if (d.endDate < d.startDate) { toast('תאריך הסיום חייב להיות אחרי תאריך ההתחלה', { icon: 'alert', color: 'var(--red)' }); return; }
        app.actions.setSemester({ startDate: d.startDate, endDate: d.endDate, name: d.name.trim(), custom: true });
        toast('הסמסטר עודכן');
    },
    'semester-save'(el) { registeredSemesterSave(el); },
    'semester-running'() {
        const sem = runningSemester(store.state, app.catalog.index, todayISO(app.now()));
        if (!sem) return;
        app.actions.setSemester(sem);
        toast(`חזרנו ל${sem.name}`, { icon: 'check', action: { label: 'בטל', onClick: () => app.undo() } });
    },
    // input
    'catalog-search'(el) {
        ui.catalogQuery = el.value;
        catalogView.updateResults(app);
    },

    // submit
    'quick-task'(form) {
        const d = formData(form);
        if (!d.title.trim()) return;
        app.actions.addTask({ title: d.title.trim(), date: d.date || '' });
        ui.refocus = 'form[data-submit="quick-task"] input[name="title"]';
        render();
    },
});

function registeredSemesterSave(form) {
    const input = form.querySelector('[data-change="semester-field"]');
    if (input) input.dispatchEvent(new Event('change', { bubbles: true }));
}

// ------------------------------------------------------------------ boot

function boot() {
    installEvents(document);
    setHTML(document.getElementById('app'), html`
        <aside class="sidebar" id="sidebar" aria-label="סרגל צד"></aside>
        <main class="main" id="main"><div class="view" id="view"></div></main>
        <nav class="tabbar" id="tabbar" aria-label="ניווט"></nav>`);

    // Incoming data links. Read them before routing, then clean the URL.
    const incoming = decodeHash(location.hash);
    const params = new URLSearchParams(location.search);
    const programId = params.get('p');
    const catalogCourseId = params.get('c');
    if (incoming) history.replaceState(null, '', location.pathname + location.search + '#/today');
    if (programId || catalogCourseId) {
        params.delete('p');
        params.delete('c');
        const q = params.toString();
        history.replaceState(null, '', location.pathname + (q ? `?${q}` : '') + location.hash);
    }

    store.subscribe((_, ev) => {
        if (ev.type === 'error') toast('האחסון במכשיר מלא. כדאי להוריד גיבוי ולמחוק גיבויים ישנים', { icon: 'alert', color: 'var(--red)', duration: 6000 });
        else render();
    });
    window.addEventListener('hashchange', () => {
        const d = decodeHash(location.hash);
        if (d) {
            history.replaceState(null, '', location.pathname + location.search + '#/today');
            app.flows.handleIncoming(d);
        }
        render();
    });
    document.addEventListener('keydown', e => {
        const inField = e.target.closest?.('input, textarea, select, [contenteditable]');
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey && !inField && !document.querySelector('.sheet-layer')) {
            e.preventDefault();
            app.undo();
        } else if (e.key === '/' && !inField && parseRoute().name === 'catalog') {
            e.preventDefault();
            document.getElementById('catalog-search')?.focus();
        }
    });

    render({ navigated: true });
    window.__appBooted = true;

    app.refreshCatalog(false).then(() => {
        const updates = app.catalogUpdates();
        if (updates.length && !incoming && !programId) {
            toast(`יש עדכון במאגר ל-${updates.length === 1 ? `"${updates[0].course.name}"` : `${updates.length} קורסים`}`, {
                icon: 'sync', color: 'var(--blue)', duration: 6000,
                action: { label: 'עדכן', onClick: () => app.flows.catalogUpdateAll() },
            });
        }
    });

    if (incoming) app.flows.handleIncoming(incoming);
    else if (programId) app.flows.openProgram(programId);
    else if (catalogCourseId) app.flows.catalogPreview(catalogCourseId);
    else if (store.migratedFromV2) {
        toast('ברוכים הבאים לגרסה 3 ✨ כל הנתונים הועברו, וגיבוי נשמר', { icon: 'sparkles', duration: 6000 });
    }

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
        navigator.serviceWorker.register('sw.js').catch(() => { /* optional */ });
    }
}

boot();

// Exposed for debugging in the console.
window.__app = app;
void openSheet; void cls;
