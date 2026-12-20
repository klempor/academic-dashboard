// Grade calculations: weighted assignment average, exam weighting, "what do I need in the exam?".

/**
 * @param course  v3 course
 * @param progress progress map for this course ({ itemId: { done, grade } })
 */
export function computeGrade(course, progress = {}) {
    const graded = course.assignments
        .map(a => ({ a, grade: progress[a.id]?.grade }))
        .filter(x => typeof x.grade === 'number');
    const anyPoints = graded.some(x => x.a.points > 0);
    const weightOf = x => (anyPoints ? x.a.points || 0 : 1);
    const totalWeight = graded.reduce((s, x) => s + weightOf(x), 0);
    const assignmentsAvg = totalWeight > 0 ? graded.reduce((s, x) => s + x.grade * weightOf(x), 0) / totalWeight : null;

    const gradedExams = course.exams
        .map(e => ({ e, grade: progress[e.id]?.grade }))
        .filter(x => typeof x.grade === 'number')
        .sort((x, y) => (x.e.date || '').localeCompare(y.e.date || ''));
    const examGrade = gradedExams.length ? gradedExams[gradedExams.length - 1].grade : null;

    const w = typeof course.grading?.examWeight === 'number' ? course.grading.examWeight / 100 : null;

    let current = null;
    let isFinal = false;
    if (w !== null && examGrade !== null) {
        current = assignmentsAvg === null || w === 1 ? examGrade : assignmentsAvg * (1 - w) + examGrade * w;
        isFinal = true;
    } else if (examGrade !== null && w === null) {
        current = examGrade;
    } else if (assignmentsAvg !== null) {
        current = assignmentsAvg;
    }

    return {
        assignmentsAvg: round1(assignmentsAvg),
        gradedCount: graded.length,
        examGrade,
        examWeight: w === null ? null : Math.round(w * 100),
        current: round1(current),
        isFinal,
    };
}

/**
 * Exam grade needed to reach `target` given the current assignment average.
 * Returns null when not computable, or { needed, feasible }.
 */
export function neededExamGrade(gradeInfo, target) {
    if (gradeInfo.examWeight === null || gradeInfo.examWeight === 0) return null;
    const w = gradeInfo.examWeight / 100;
    const assignments = gradeInfo.assignmentsAvg ?? 0;
    const needed = w === 1 ? target : (target - assignments * (1 - w)) / w;
    return { needed: Math.max(0, Math.ceil(needed)), feasible: needed <= 100 };
}

/** Credit-weighted average over courses that have a grade and credits. */
export function weightedAverage(entries) {
    const usable = entries.filter(e => typeof e.grade === 'number' && e.credits > 0);
    const total = usable.reduce((s, e) => s + e.credits, 0);
    return total > 0 ? round1(usable.reduce((s, e) => s + e.grade * e.credits, 0) / total) : null;
}

function round1(n) {
    return n === null || n === undefined ? null : Math.round(n * 10) / 10;
}
