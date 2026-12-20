// Merging two copies of the state (sync between devices, sync links, imports)
// and updating a course from a newer catalog version without losing progress.
//
// Rules (last-writer-wins at the finest grain we track):
//  - courses: newer `updatedAt` wins; a newer tombstone deletes.
//  - progress: per item, newer `at` wins; entries for items that no longer exist are dropped.
//  - tasks: newer `updatedAt` wins; tombstones delete.
//  - semester / settings: newer `updatedAt` wins.

import { clone } from './util.js';
import { TRACKED, sortCourseItems } from './schema.js';

const newer = (x, y) => (x || '') > (y || '');

export function mergeStates(local, remote) {
    const tombstones = { ...local.tombstones };
    for (const [k, v] of Object.entries(remote.tombstones || {})) {
        if (newer(v, tombstones[k])) tombstones[k] = v;
    }

    const courseIds = [...new Set([...local.courses.map(c => c.id), ...remote.courses.map(c => c.id)])];
    const courses = [];
    const progress = {};
    for (const id of courseIds) {
        const l = local.courses.find(c => c.id === id);
        const r = remote.courses.find(c => c.id === id);
        const pick = !l ? r : !r ? l : newer(r.updatedAt, l.updatedAt) ? r : l;
        const dead = tombstones[`c:${id}`];
        if (dead && !newer(pick.updatedAt, dead)) continue;
        courses.push(clone(pick));

        const itemIds = new Set(TRACKED.flatMap(k => pick[k].map(i => i.id)));
        const lp = local.progress[id] || {};
        const rp = remote.progress?.[id] || {};
        const merged = {};
        for (const itemId of new Set([...Object.keys(lp), ...Object.keys(rp)])) {
            if (!itemIds.has(itemId)) continue;
            const a = lp[itemId], b = rp[itemId];
            const entry = !a ? b : !b ? a : newer(b.at, a.at) ? b : a;
            const deadItem = tombstones[`i:${id}:${itemId}`];
            if (deadItem && !newer(entry.at, deadItem)) continue;
            merged[itemId] = { ...entry };
        }
        if (Object.keys(merged).length) progress[id] = merged;
    }

    // Keep local course order, then append courses only the remote has.
    const order = [...local.courses.map(c => c.id), ...remote.courses.map(c => c.id)];
    courses.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

    const taskIds = [...new Set([...local.tasks.map(t => t.id), ...(remote.tasks || []).map(t => t.id)])];
    const tasks = [];
    for (const id of taskIds) {
        const l = local.tasks.find(t => t.id === id);
        const r = (remote.tasks || []).find(t => t.id === id);
        const pick = !l ? r : !r ? l : newer(r.updatedAt, l.updatedAt) ? r : l;
        const dead = tombstones[`t:${id}`];
        if (dead && !newer(pick.updatedAt, dead)) continue;
        tasks.push({ ...pick });
    }

    return {
        ...local,
        semester: newer(remote.semester?.updatedAt, local.semester.updatedAt) ? { ...remote.semester } : { ...local.semester },
        settings: newer(remote.settings?.updatedAt, local.settings.updatedAt) ? { ...remote.settings } : { ...local.settings },
        courses,
        progress,
        tasks,
        tombstones,
        meta: {
            ...local.meta,
            createdAt: [local.meta.createdAt, remote.meta?.createdAt].filter(Boolean).sort()[0],
            updatedAt: [local.meta.updatedAt, remote.meta?.updatedAt].filter(Boolean).sort().pop(),
        },
    };
}

/**
 * Replace a catalog-sourced course's content with a newer catalog version.
 * Keeps: the local id, the student's colour, and items the student added (`local: true`).
 * Returns { course, removedItemIds } — the caller drops progress for removed items.
 */
export function applyCatalogUpdate(localCourse, catalogCourse, stamp) {
    const updated = clone(catalogCourse);
    updated.id = localCourse.id;
    updated.color = localCourse.color;
    if (localCourse.emoji && !updated.emoji) updated.emoji = localCourse.emoji;
    if (localCourse.grading?.examWeight !== undefined && updated.grading?.examWeight === undefined) {
        updated.grading = { ...updated.grading, examWeight: localCourse.grading.examWeight };
    }
    if (localCourse.credits !== undefined && updated.credits === undefined) updated.credits = localCourse.credits;
    for (const kind of ['units', 'meetings', 'assignments', 'exams', 'links']) {
        const ids = new Set(updated[kind].map(i => i.id));
        for (const item of localCourse[kind]) {
            if (item.local && !ids.has(item.id)) updated[kind].push(clone(item));
        }
    }
    sortCourseItems(updated);
    updated.updatedAt = stamp;
    const kept = new Set(TRACKED.flatMap(k => updated[k].map(i => i.id)));
    const removedItemIds = TRACKED.flatMap(k => localCourse[k].map(i => i.id)).filter(id => !kept.has(id));
    return { course: updated, removedItemIds };
}
