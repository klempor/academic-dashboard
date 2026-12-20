// Study streak: consecutive days on which something was marked done.
// Derived from existing data (progress `at` stamps and done tasks), nothing extra is stored.

import { toISODate, addDays } from './dates.js';

export function activeDays(state) {
    const days = new Set();
    for (const items of Object.values(state.progress || {})) {
        for (const p of Object.values(items)) if (p?.done && p.at) days.add(toISODate(new Date(p.at)));
    }
    for (const t of state.tasks || []) if (t.done && t.updatedAt) days.add(toISODate(new Date(t.updatedAt)));
    return days;
}

/**
 * { days, activeToday }. A streak stays alive through today even before
 * anything is done today (it counts up to yesterday).
 */
export function computeStreak(state, now = new Date()) {
    const days = activeDays(state);
    const today = toISODate(now);
    const activeToday = days.has(today);
    let cursor = activeToday ? today : addDays(today, -1);
    let n = 0;
    while (days.has(cursor)) {
        n++;
        cursor = addDays(cursor, -1);
    }
    return { days: n, activeToday };
}
