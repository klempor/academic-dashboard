// "מאגר" — browse and add community courses and degree programs.
import { html, setHTML, colorVar } from '../ui/html.js';
import { icon } from '../ui/icons.js';
import { navbar, pageHead, sectionHead, empty, avatar } from '../ui/components.js';
import { searchCatalog, institutionOf } from '../services/catalog.js';
import { ui } from '../ui/uistate.js';
import { courseEmoji } from '../core/emoji.js';

export function resultsHTML(app) {
    const index = app.catalog.index;
    if (!index) return '';
    const results = searchCatalog(index, { query: ui.catalogQuery, institution: ui.catalogInstitution });
    const added = new Set(app.state.courses.map(c => c.source?.catalogId).filter(Boolean));
    if (!results.length) return empty({ emoji: '🔍', title: 'לא נמצאו קורסים', text: 'נסו חיפוש אחר, או הוסיפו את הקורס בעצמכם ושתפו אותו עם הקהילה.' });
    const byInst = new Map();
    for (const r of results) {
        if (!byInst.has(r.institution)) byInst.set(r.institution, []);
        byInst.get(r.institution).push(r);
    }
    return html`${[...byInst.entries()].map(([instId, list]) => {
        const inst = institutionOf(index, instId);
        return html`<div class="section-label" style="padding-top:14px">${inst?.name || instId} · ${list.length}</div>
        <div class="list">${list.map(e => {
            const isAdded = added.has(e.id);
            return html`<div class="row tappable" data-action="catalog-preview" data-id="${e.id}" role="button" tabindex="0">
                ${avatar({ emoji: e.emoji, name: e.name, color: e.color }, 'sm')}
                <div class="row-main">
                    <div class="row-title strong">${e.name}</div>
                    <div class="row-sub"><span class="tabular">${e.code}</span>${e.group ? html`<span>${e.group}</span>` : ''}${e.instructor ? html`<span class="truncate">${e.instructor}</span>` : ''}</div>
                </div>
                <div class="row-trailing">
                    <span class="faint desktop-only" style="font-size:12px">${e.counts.units} יח׳ · ${e.counts.assignments} מטלות · ${e.counts.meetings} מפגשים</span>
                    ${isAdded ? html`<span class="chip green">${icon('check', 'icon-xs', 3)}נוסף</span>`
                        : html`<button class="btn btn-tinted btn-sm btn-pill" data-action="catalog-add" data-id="${e.id}" aria-label="הוסף את ${e.name}">${icon('plus', 'icon-sm')}הוסף</button>`}
                </div>
            </div>`;
        })}</div>`;
    })}`;
}

export function render(app) {
    const { status, index, error } = app.catalog;
    const head = html`${navbar({ title: 'מאגר' })}
        ${pageHead({ eyebrow: 'מאגר הקהילה 🤝', title: 'מאגר הקורסים', sub: index ? `${index.courses.length} קורסים ו-${index.programs.length} תוכניות לימוד, שסטודנטים הזינו ושיתפו` : 'קורסים מוכנים שסטודנטים הזינו ושיתפו' })}`;

    if (!index) {
        return html`${head}
            ${status === 'error'
                ? empty({ emoji: '📡', title: 'לא ניתן לטעון את המאגר', text: error || 'בדקו את החיבור לאינטרנט.', action: html`<button class="btn btn-filled" data-action="catalog-reload">נסו שוב</button>` })
                : html`<div class="list">${[1, 2, 3, 4].map(() => html`<div class="row"><div class="skeleton" style="width:32px;height:32px"></div><div class="row-main"><div class="skeleton" style="height:14px;width:40%"></div><div class="skeleton" style="height:11px;width:25%;margin-top:6px"></div></div></div>`)}</div>`}`;
    }

    const programs = index.programs.filter(p => !ui.catalogInstitution || p.institution === ui.catalogInstitution);

    return html`${head}
        <div class="list with-icons" style="margin-bottom:16px">
            <div class="row tappable" data-action="course-import" data-tab="uni" role="button" tabindex="0">
                <div class="icon-badge" style="--c: var(--accent)">${icon('search')}</div>
                <div class="row-main"><div class="row-title strong">כל קורס, ישר מהאוניברסיטה 🪄</div><div class="row-sub">העברית, תל אביב, הטכניון והפתוחה</div></div>${icon('chevron-forward', 'chevron')}
            </div>
            <div class="row tappable" data-action="course-import" data-tab="file" role="button" tabindex="0">
                <div class="icon-badge" style="--c: var(--purple)">${icon('sparkles')}</div>
                <div class="row-main"><div class="row-title strong">מסילבוס או צילום 📄</div><div class="row-sub">מכל מוסד, בכמה שניות</div></div>${icon('chevron-forward', 'chevron')}
            </div>
        </div>
        <div class="search" style="margin-bottom:12px">
            ${icon('search', 'icon-sm')}
            <input type="search" id="catalog-search" placeholder="חיפוש לפי שם, קוד קורס או מרצה" value="${ui.catalogQuery}" data-input="catalog-search" aria-label="חיפוש במאגר" autocomplete="off">
        </div>
        <div class="inst-chips" role="group" aria-label="סינון לפי מוסד">
            <button class="inst-chip" aria-pressed="${!ui.catalogInstitution ? 'true' : 'false'}" data-action="catalog-inst" data-id="">הכול</button>
            ${index.institutions.filter(i => index.courses.some(c => c.institution === i.id)).map(i => html`<button class="inst-chip" aria-pressed="${ui.catalogInstitution === i.id ? 'true' : 'false'}" data-action="catalog-inst" data-id="${i.id}">${i.name}</button>`)}
        </div>

        ${programs.length ? html`<section class="section mt-24">
            ${sectionHead('🎓 תוכניות לימוד', { count: programs.length })}
            <div class="grid grid-auto">${programs.map(p => {
                const inst = institutionOf(index, p.institution);
                const sem = inst?.semesters?.find(s => s.id === p.semester);
                const courses = p.courses.map(id => index.courses.find(c => c.id === id)).filter(Boolean);
                return html`<article class="card program-card tappable" data-action="program-open" data-id="${p.id}" role="button" tabindex="0">
                    <div class="hstack">
                        <div class="emoji-badge" aria-hidden="true">🎓</div>
                        <div style="flex:1;min-width:0">
                            <div style="font-weight:700">${p.name}</div>
                            <div class="muted" style="font-size:13px">${inst?.name || ''}${sem ? ` · ${sem.name}` : ''}</div>
                        </div>
                    </div>
                    ${p.description ? html`<p class="muted" style="font-size:13px">${p.description}</p>` : ''}
                    <div class="course-dots">${courses.map(c => html`<span class="chip" style="${colorVar(c.color)}">${courseEmoji(c) + ' '}${c.name}</span>`)}</div>
                    <div class="hstack" style="justify-content:space-between">
                        <span class="muted" style="font-size:13px">${courses.length} קורסים</span>
                        <span class="btn btn-filled btn-sm btn-pill">התחל עם התוכנית</span>
                    </div>
                </article>`;
            })}</div>
        </section>` : ''}

        <section class="section mt-24">
            ${sectionHead('📚 קורסים')}
            <div id="catalog-results">${resultsHTML(app)}</div>
        </section>

        <section class="section">
            <div class="card hstack" style="gap:14px;align-items:flex-start">
                <div class="emoji-badge" aria-hidden="true">🙌</div>
                <div style="flex:1">
                    <div style="font-weight:700">הקורס שלכם לא כאן?</div>
                    <p class="muted" style="font-size:13px;margin-top:2px">צרו אותו פעם אחת ושתפו עם המחזור. כל הסטודנטים אחריכם יקבלו אותו מוכן בלחיצה. בדף הקורס בוחרים ⋯ ואז "שיתוף עם הקהילה".</p>
                    <div class="hstack wrap mt-12">
                        <button class="btn btn-tinted btn-sm" data-action="course-new">${icon('plus', 'icon-sm')}צור קורס</button>
                        <a class="btn btn-gray btn-sm" href="https://github.com/klempor/academic-dashboard/blob/main/CONTRIBUTING.md" target="_blank" rel="noopener">מדריך תרומה</a>
                    </div>
                </div>
            </div>
        </section>
    `;
}

/** Live search without re-rendering the input (keeps focus and caret). */
export function updateResults(app) {
    const el = document.getElementById('catalog-results');
    if (el) setHTML(el, resultsHTML(app));
}
