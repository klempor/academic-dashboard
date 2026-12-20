// Ephemeral UI state (not synced, not part of the data model).
const KEY = 'academic_dashboard_ui';

const persisted = (() => {
    try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; }
})();

export const ui = {
    weekOffset: 0,                // week view: weeks relative to the current one
    courseTab: {},                // courseId → last tab
    catalogQuery: '',
    catalogInstitution: persisted.catalogInstitution || '',
    recentlyDone: new Map(),      // key → plan item checked on this screen; stays visible until navigation
    meetingFilter: 'all',
    refocus: null,
    motto: '',                    // encouragement shown on Today (after asking for another)                // selector to focus after the next render
    popKey: null,                 // check that should animate on next render
    coursesView: persisted.coursesView || 'grid',
    targetGrade: persisted.targetGrade || 85,
};

export function persistUI() {
    try {
        localStorage.setItem(KEY, JSON.stringify({
            catalogInstitution: ui.catalogInstitution,
            coursesView: ui.coursesView,
            targetGrade: ui.targetGrade,
        }));
    } catch { /* ignore */ }
}
