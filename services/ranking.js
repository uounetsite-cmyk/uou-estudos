(function (global) {
  "use strict";

  function subjectsFor(school) {
    const areas = school.ranking?.areas;
    if (Array.isArray(areas)) {
      return areas.flatMap(area => Array.isArray(area.subjects) ? area.subjects : []);
    }
    return school.ranking?.evaluations || [];
  }

  function positionRows(rows) {
    const sorted = rows.filter(row => row.user).sort((left, right) =>
      (right.rankValue ?? -Infinity) - (left.rankValue ?? -Infinity)
    );
    let position = 0;
    let previousRankValue = null;
    return sorted.map((row, index) => {
      if (row.rankValue !== null && row.rankValue !== previousRankValue) position = index + 1;
      previousRankValue = row.rankValue;
      return { user: row.user, score: row.score, position: row.score === null ? null : position };
    });
  }

  function isRankingSuppressed(school, userId) {
    if ((school.rankingHiddenIds || []).includes(userId)) return true;
    const activeSubjectIds = new Set(subjectsFor(school).map(subject => subject.id));
    const statuses = school.gradeStatuses?.[userId] || {};
    return Object.entries(statuses).some(([subjectId, status]) =>
      activeSubjectIds.has(subjectId) && ["absent", "missed", "no-grade"].includes(status)
    );
  }

  function calculate(school, users) {
    const scaleMax = Number(school.ranking?.scaleMax) || 10;
    const subjects = subjectsFor(school).filter(subject => Number(subject.max) > 0);
    const rows = (school.memberIds || []).filter(userId => !isRankingSuppressed(school, userId)).map(userId => {
      const user = users.find(item => item.id === userId);
      const grades = school.grades?.[userId] || {};
      const scores = subjects
        .map(subject => {
          const score = grades[subject.id];
          return Number.isFinite(score) ? score / Number(subject.max) : null;
        })
        .filter(score => score !== null);
      const score = scores.length
        ? scores.reduce((total, value) => total + value, 0) / scores.length * scaleMax
        : null;
      return { user, score, rankValue: score };
    });
    return positionRows(rows);
  }

  function calculateSubject(school, users, subject) {
    const max = Number(subject.max);
    const rows = (school.memberIds || []).filter(userId => !isRankingSuppressed(school, userId)).map(userId => {
      const user = users.find(item => item.id === userId);
      const score = school.grades?.[userId]?.[subject.id];
      const validScore = Number.isFinite(score) && max > 0 ? score : null;
      return {
        user,
        score: validScore,
        rankValue: validScore === null ? null : validScore / max
      };
    });
    return positionRows(rows);
  }

  global.UOURanking = Object.freeze({ calculate, calculateSubject });
})(window);
