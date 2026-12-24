/* PY1 Command — Standalone Readiness, Schedule Radar & Weak-Area Engine
 * Combines:
 *   1. Official NMC CBME 2024 Competencies (AN 413, PY 136, BC 83)
 *   2. MTMC Oct–Dec 2026 Class Schedule (Batch B1 aware)
 *   3. KMC/MAHE Past Year Questions (HOT/WARM/COLD weighted)
 *   4. User's Logged Assessment Marks & Mastery Ratings
 */
(function (global) {
  const SUBJECTS = ["AN", "PY", "BC"];
  const SUBJ_NAMES = { AN: "Anatomy", PY: "Physiology", BC: "Biochemistry" };
  const MASTERY_LABELS = ["Unseen", "Skimmed", "Studied", "Confident", "Mastered"];
  const PYQ_LABELS = ["Todo", "Read", "Written", "Ready"];

  const ASSESS_WEIGHTS = {
    "Sessional": 1.6,
    "University Mock": 1.8,
    "FA": 1.3,
    "PCT": 1.2,
    "Practical": 1.3,
    "OSPE": 1.2,
    "Viva": 1.0,
    "Self-Quiz": 0.7,
    "Other": 0.9,
  };

  function isPracticalType(type) {
    return type === "Practical" || type === "OSPE" || type === "Viva";
  }

  function daysBetween(isoA, isoB) {
    const a = new Date(isoA + "T00:00:00");
    const b = new Date(isoB + "T00:00:00");
    return Math.round((b - a) / 86400000);
  }

  /** Split a merged afternoon timetable cell into batch-specific slice when available. */
  function extractBatchText(raw, batch) {
    if (!raw || !batch || batch === "ALL") return { text: raw, isMerged: false, filtered: false };
    // Detect "Batch A1: ... Batch A2: ... Batch B1: ... Batch B2: ..."
    const parts = raw.split(/(?=Batch\s+(?:A1|A2|B1|B2)\s*[:\-–])/i);
    if (parts.length <= 1) return { text: raw, isMerged: false, filtered: false };
    const re = new RegExp(`^Batch\\s+${batch}\\b`, "i");
    const matches = parts.filter((p) => re.test(p.trim()));
    if (matches.length > 0) {
      return { text: matches.map((m) => m.trim()).join(" · "), isMerged: true, filtered: true };
    }
    return { text: raw, isMerged: true, filtered: false };
  }

  function parseCodesFromText(text) {
    const found = new Set();
    const t = String(text || "").replace(/[–—]/g, "-");
    const re = /\b(AN|PY|BC)\s*(\d+)\.(\d+)(?:\s*(?:[-,&/]|and)\s*(?:(?:\1\s*)?(\d+)\.)?(\d+))*/gi;
    let m;
    while ((m = re.exec(t)) !== null) {
      const subj = m[1].toUpperCase();
      let curMajor = Number(m[2]);
      const body = m[0].replace(new RegExp(`^${subj}\\s*`, "i"), "");
      body.split(/\s*(?:,|&|\/|and)\s*/i).forEach((part) => {
        let p = part.trim().replace(new RegExp(`^${subj}\\s*`, "i"), "");
        if (!p) return;
        const rm = p.match(/^(\d+)\.(\d+)\s*-\s*(?:(\d+)\.)?(\d+)$/);
        if (rm) {
          const m1 = Number(rm[1]), n1 = Number(rm[2]);
          const m2 = rm[3] ? Number(rm[3]) : m1;
          const n2 = Number(rm[4]);
          curMajor = m2;
          if (m1 === m2 && n2 >= n1 && n2 - n1 <= 15) {
            for (let n = n1; n <= n2; n++) found.add(`${subj}${m1}.${n}`);
          } else {
            found.add(`${subj}${m1}.${n1}`);
            found.add(`${subj}${m2}.${n2}`);
          }
          return;
        }
        const sm = p.match(/^(\d+)\.(\d+)$/);
        if (sm) {
          curMajor = Number(sm[1]);
          found.add(`${subj}${curMajor}.${Number(sm[2])}`);
          return;
        }
        const sm2 = p.match(/^(\d+)$/);
        if (sm2) found.add(`${subj}${curMajor}.${Number(sm2[1])}`);
      });
    }
    return Array.from(found);
  }

  function makePyqKey(subj, chapter, topic) {
    return `${subj}::${chapter}::${topic}`;
  }

  function makeSessionKey(date, time, idx) {
    return `${date}|${time}|${idx}`;
  }

  /** Build fast lookup maps for schedule status of every CBME competency. */
  function buildScheduleIndex(schedule, batch, refDate) {
    // code -> { firstDate, lastDate, status: 'taught'|'today'|'upcoming'|'unscheduled', sessions: [] }
    const map = {};
    const taughtCodes = new Set();
    const upcomingCodes = new Set();

    schedule.forEach((day) => {
      day.sessions.forEach((s, idx) => {
        if (s.type === "HOLIDAY") return;
        const bt = extractBatchText(s.raw, batch);
        // Only apply batch filter if cell explicitly restricts to other batches
        if (bt.isMerged && !bt.filtered) return;
        const codes = bt.filtered ? parseCodesFromText(bt.text) : (s.codes || []);
        const delta = daysBetween(refDate, day.date);
        const phase = delta < 0 ? "taught" : delta === 0 ? "today" : "upcoming";

        codes.forEach((code) => {
          if (!map[code]) {
            map[code] = { firstDate: day.date, lastDate: day.date, phases: new Set(), sessions: [] };
          }
          if (day.date < map[code].firstDate) map[code].firstDate = day.date;
          if (day.date > map[code].lastDate) map[code].lastDate = day.date;
          map[code].phases.add(phase);
          map[code].sessions.push({ date: day.date, time: s.time, text: bt.text, type: s.type, key: makeSessionKey(day.date, s.time, idx) });
          if (delta <= 0) taughtCodes.add(code);
          else upcomingCodes.add(code);
        });
      });
    });

    Object.keys(map).forEach((k) => {
      const p = map[k].phases;
      if (p.has("today")) map[k].status = "today";
      else if (p.has("taught")) map[k].status = "taught";
      else map[k].status = "upcoming";
    });

    return { map, taughtCodes, upcomingCodes };
  }

  /** Match PYQ topics loosely against a competency description/topicTitle via keywords. */
  function findRelatedPyqs(comp, pyqsBySubj) {
    const data = pyqsBySubj[comp.subject];
    if (!data) return [];
    const stop = new Set(["describe", "discuss", "explain", "enumerate", "identify", "demonstrate", "define", "classify", "list", "state", "various", "structure", "function", "functions", "clinical", "applied", "anatomical", "physiological", "biochemical", "with", "their", "from", "into", "between", "about", "under", "basis", "note", "notes", "role", "types", "parts", "human", "body", "normal", "mechanism", "process"]);
    const raw = `${comp.topicTitle} ${comp.description}`.toLowerCase();
    const tokens = Array.from(new Set(raw.replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length >= 4 && !stop.has(w))));
    if (!tokens.length) return [];

    const scored = [];
    data.chapters.forEach((ch) => {
      ch.topics.forEach((t) => {
        const hay = `${ch.chapter} ${t.topic}`.toLowerCase();
        let hits = 0;
        tokens.forEach((tok) => {
          if (hay.includes(tok)) hits += tok.length >= 7 ? 2 : 1;
        });
        if (hits >= 2) {
          scored.push({ chapter: ch.chapter, topic: t, hits, key: makePyqKey(comp.subject, ch.chapter, t.topic) });
        }
      });
    });
    scored.sort((a, b) => (b.hits !== a.hits ? b.hits - a.hits : b.topic.count - a.topic.count));
    return scored.slice(0, 6);
  }

  /** Compute weighted average marks for a filtered list of mark entries. */
  function computeWeightedMarks(marksList, refDate) {
    if (!marksList.length) return { pct: null, count: 0, theoryPct: null, practicalPct: null, recentPct: null };
    let wSum = 0, wTot = 0;
    let thSum = 0, thW = 0;
    let prSum = 0, prW = 0;

    marksList.forEach((m) => {
      const pct = Math.max(0, Math.min(100, (m.obtained / Math.max(1, m.max)) * 100));
      const baseW = ASSESS_WEIGHTS[m.type] || 1;
      const age = Math.max(0, daysBetween(m.date, refDate));
      const recency = Math.max(0.45, Math.exp(-age / 120));
      const w = baseW * recency;
      wSum += pct * w;
      wTot += w;
      if (isPracticalType(m.type)) { prSum += pct * w; prW += w; }
      else { thSum += pct * w; thW += w; }
    });

    const recent = marksList.slice(0, 3);
    const recentPct = recent.reduce((a, m) => a + (m.obtained / Math.max(1, m.max)) * 100, 0) / recent.length;

    return {
      pct: wTot > 0 ? wSum / wTot : null,
      count: marksList.length,
      theoryPct: thW > 0 ? thSum / thW : null,
      practicalPct: prW > 0 ? prSum / prW : null,
      recentPct,
    };
  }

  /** Assign a transparent level tier from 0..100 readiness score. */
  function tierForScore(score, hasMarks) {
    if (score >= 82) return { lvl: 5, label: "LVL 5 · Ahead of Class", cls: "badge-ok", verdict: "Strong command across curriculum, marks, and high-yield PYQs. Shift focus to timed LAQs & distinction polish." };
    if (score >= 68) return { lvl: 4, label: "LVL 4 · Distinction Track", cls: "badge-ok", verdict: "Solid preparation. Target remaining HOT PYQ blind spots and convert Confident items into Exam-Ready." };
    if (score >= 52) return { lvl: 3, label: "LVL 3 · Passing Track", cls: "badge-accent", verdict: "On pace to clear the 50% aggregate rule, but needs sharper revision on taught backlog and weak test tags." };
    if (score >= 30) return { lvl: 2, label: "LVL 2 · Catching Up", cls: "badge-warn", verdict: "Gaps building between class pace and mastery. Focus strictly on Core CBME + HOT (3x+) PYQ topics first." };
    if (!hasMarks && score < 5) return { lvl: 1, label: "LVL 1 · Uncalibrated", cls: "badge-cold", verdict: "Start rating competencies and logging your test/FA marks so the engine can judge your true standing." };
    return { lvl: 1, label: "LVL 1 · Foundation Needed", cls: "badge-danger", verdict: "Early stage or high-risk gap. Pick the top 3 high-priority items below and knock them out daily." };
  }

  /** Analyze a single upcoming exam: syllabus readiness, HOT/weak buckets & daily pacing. */
  function analyzeExam(exam, data, state, refDate, schedIdx, subjectStats) {
    const subj = exam.subject || "AN";
    const daysLeft = daysBetween(refDate, exam.date);
    const sComps = data.competencies.competencies.filter((c) => c.subject === subj);
    const parsedCodes = new Set(parseCodesFromText(exam.codesText || ""));
    const topicSet = new Set((exam.topicNums || []).map(Number));

    // Match syllabus competencies (topic checkboxes + pasted code ranges)
    let matchedComps = sComps.filter((c) => topicSet.has(c.topicNum) || parsedCodes.has(c.code));
    // If user didn't restrict scope, default to all taught competencies so far in that subject (or all subject)
    let scopeNote = "";
    if (!matchedComps.length && !(exam.pyqChapters || []).length) {
      const taught = sComps.filter((c) => {
        const si = schedIdx?.map?.[c.code];
        return si && (si.status === "taught" || si.status === "today");
      });
      matchedComps = taught.length ? taught : sComps;
      scopeNote = taught.length ? `Auto-scoped to ${taught.length} taught competencies` : "Full subject syllabus";
    }

    // Mastery breakdown
    let earned = 0, totalW = 0, mastered = 0, confidentPlus = 0, studiedPlus = 0, unseen = 0;
    const coreGaps = [];
    matchedComps.forEach((c) => {
      const lv = state.mastery[c.code]?.level || 0;
      const w = c.core ? 1.4 : 1.0;
      earned += (lv / 4) * w;
      totalW += w;
      if (lv === 4) mastered++;
      if (lv >= 3) confidentPlus++;
      if (lv >= 2) studiedPlus++;
      if (lv === 0) unseen++;
      if (lv <= 2) coreGaps.push({ comp: c, level: lv });
    });
    coreGaps.sort((a, b) => {
      if (a.comp.core !== b.comp.core) return a.comp.core ? -1 : 1;
      if (a.level !== b.level) return a.level - b.level;
      return a.comp.topicNum - b.comp.topicNum;
    });
    const compPct = totalW > 0 ? (earned / totalW) * 100 : 0;

    // Match PYQ topics: explicit chapters if chosen, else keyword match from matched competencies
    const pyqData = data.pyqs[subj];
    const chosenChaps = new Set(exam.pyqChapters || []);
    const mustReadPyqs = [];
    const seenPyqKey = new Set();

    if (pyqData) {
      if (chosenChaps.size > 0) {
        pyqData.chapters.forEach((ch) => {
          if (!chosenChaps.has(ch.chapter)) return;
          ch.topics.forEach((t) => {
            const key = makePyqKey(subj, ch.chapter, t.topic);
            const lv = state.pyqStatus[key]?.level || 0;
            mustReadPyqs.push({ chapter: ch.chapter, topic: t, key, level: lv, score: (t.tier === "HOT" ? 30 : t.tier === "WARM" ? 15 : 5) + t.count * 4 + (3 - lv) * 5 + (t.type.includes("LAQ") ? 4 : 0) });
          });
        });
      } else {
        // Match via topic titles of scoped competencies
        const kwSet = new Set();
        const stop = new Set(["general", "anatomy", "physiology", "biochemistry", "upper", "lower", "human", "system", "tract", "basic", "introduction", "applied", "clinical", "features", "concepts", "principles", "topic"]);
        matchedComps.forEach((c) => {
          c.topicTitle.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).forEach((w) => {
            if (w.length >= 4 && !stop.has(w)) kwSet.add(w);
          });
        });
        const kws = Array.from(kwSet);
        pyqData.chapters.forEach((ch) => {
          ch.topics.forEach((t) => {
            const hay = `${ch.chapter} ${t.topic}`.toLowerCase();
            let hits = 0;
            kws.forEach((k) => { if (hay.includes(k)) hits++; });
            if (hits >= 1 && (t.tier === "HOT" || t.tier === "WARM" || hits >= 2)) {
              const key = makePyqKey(subj, ch.chapter, t.topic);
              if (!seenPyqKey.has(key)) {
                seenPyqKey.add(key);
                const lv = state.pyqStatus[key]?.level || 0;
                mustReadPyqs.push({ chapter: ch.chapter, topic: t, key, level: lv, score: (t.tier === "HOT" ? 30 : t.tier === "WARM" ? 15 : 5) + t.count * 4 + (3 - lv) * 5 + hits * 2 });
              }
            }
          });
        });
      }
    }

    mustReadPyqs.sort((a, b) => b.score - a.score);
    const hotTotal = mustReadPyqs.filter((p) => p.topic.tier === "HOT").length;
    const hotDone = mustReadPyqs.filter((p) => p.topic.tier === "HOT" && p.level >= 2).length;
    const pyqEarned = mustReadPyqs.reduce((a, p) => a + (p.level / 3) * (p.topic.tier === "HOT" ? 3 : p.topic.tier === "WARM" ? 2 : 1), 0);
    const pyqTotW = mustReadPyqs.reduce((a, p) => a + (p.topic.tier === "HOT" ? 3 : p.topic.tier === "WARM" ? 2 : 1), 0);
    const pyqPct = pyqTotW > 0 ? (pyqEarned / pyqTotW) * 100 : compPct;

    // Historical marks factor for this subject
    const pastMarksPct = subjectStats?.[subj]?.marks?.pct ?? null;
    const readiness = Math.round((
      pastMarksPct !== null
        ? 0.45 * compPct + 0.30 * pyqPct + 0.25 * pastMarksPct
        : 0.58 * compPct + 0.42 * pyqPct
    ) * 10) / 10;

    // Estimate realistic score band from current readiness
    const estLow = Math.max(0, Math.min(95, Math.round(readiness - 6)));
    const estHigh = Math.max(estLow + 5, Math.min(100, Math.round(readiness + 7)));

    // Pacing math (aim to finish 2 days before exam when >= 4 days left)
    const remainingComps = coreGaps.length;
    const remainingHot = mustReadPyqs.filter((p) => p.topic.tier === "HOT" && p.level < 2);
    const prepDays = daysLeft > 3 ? daysLeft - 2 : Math.max(1, daysLeft);
    const compsPerDay = daysLeft >= 0 ? Math.ceil(remainingComps / prepDays) : remainingComps;
    const hotPerDay = daysLeft >= 0 ? Math.ceil(remainingHot.length / prepDays) : remainingHot.length;

    let risk = { label: "ON TRACK", cls: "badge-ok" };
    if (daysLeft < 0) risk = { label: "PAST", cls: "badge-cold" };
    else if (readiness < 45 && daysLeft <= 10) risk = { label: "CRITICAL", cls: "badge-danger" };
    else if (readiness < 60 && daysLeft <= 14) risk = { label: "TIGHT", cls: "badge-warn" };
    else if (compsPerDay > 8) risk = { label: "HEAVY LOAD", cls: "badge-warn" };

    return {
      exam,
      daysLeft,
      scopeNote,
      totalComps: matchedComps.length,
      mastered,
      confidentPlus,
      studiedPlus,
      unseen,
      compPct: Math.round(compPct),
      pyqPct: Math.round(pyqPct),
      hotTotal,
      hotDone,
      readiness,
      estBand: `${estLow}–${estHigh}%`,
      risk,
      compsPerDay,
      hotPerDay,
      prepDays,
      mustReadPyqs: mustReadPyqs.filter((p) => p.level < 3).slice(0, 10),
      coreGaps: coreGaps.slice(0, 12),
      remainingComps,
      remainingHotCount: remainingHot.length,
    };
  }

  /** Full diagnostic evaluation for dashboard, subjects, weak-areas & action queue. */
  function evaluate(data, state) {
    const refDate = state.profile.refDate || global.PY1Store.todayISO();
    const batch = state.profile.batch || "B1";
    const schedIdx = buildScheduleIndex(data.schedule, batch, refDate);
    const comps = data.competencies.competencies;
    const pyqs = data.pyqs;

    const subjectStats = {};
    let overallWeightedSum = 0;

    // 1. Per-subject calculations
    SUBJECTS.forEach((subj) => {
      const sComps = comps.filter((c) => c.subject === subj);
      const sMarks = state.marks.filter((m) => m.subject === subj);
      const mInfo = computeWeightedMarks(sMarks, refDate);

      // Competency mastery (core weighted 1.4x)
      let cEarned = 0, cTotal = 0;
      let mastered = 0, studiedPlus = 0, unseen = 0;
      let taughtCount = 0, taughtMastered = 0, backlogCount = 0;
      let upcomingCount = 0, upcomingPrepped = 0;

      sComps.forEach((c) => {
        const lv = (state.mastery[c.code]?.level) || 0;
        const w = c.core ? 1.4 : 1.0;
        cEarned += (lv / 4) * w;
        cTotal += w;
        if (lv === 4) mastered++;
        if (lv >= 2) studiedPlus++;
        if (lv === 0) unseen++;

        const si = schedIdx.map[c.code];
        if (si) {
          if (si.status === "taught" || si.status === "today") {
            taughtCount++;
            if (lv >= 3) taughtMastered++;
            if (lv <= 1) backlogCount++;
          } else if (si.status === "upcoming") {
            upcomingCount++;
            if (lv >= 1) upcomingPrepped++;
          }
        }
      });

      const compPct = cTotal > 0 ? (cEarned / cTotal) * 100 : 0;

      // PYQ coverage (HOT=3, WARM=2, COLD=1)
      let pEarned = 0, pTotal = 0, hotTotal = 0, hotDone = 0, topicTotal = 0;
      (pyqs[subj]?.chapters || []).forEach((ch) => {
        ch.topics.forEach((t) => {
          topicTotal++;
          const key = makePyqKey(subj, ch.chapter, t.topic);
          const lv = (state.pyqStatus[key]?.level) || 0;
          const w = t.tier === "HOT" ? 3 : t.tier === "WARM" ? 2 : 1;
          pEarned += (lv / 3) * w;
          pTotal += w;
          if (t.tier === "HOT") {
            hotTotal++;
            if (lv >= 2) hotDone++;
          }
        });
      });
      const pyqPct = pTotal > 0 ? (pEarned / pTotal) * 100 : 0;

      // Class sync score: based on taught competencies studied (>=2) + ahead bonus
      const taughtSyncPct = taughtCount > 0 ? (sComps.filter((c) => {
        const si = schedIdx.map[c.code];
        return si && (si.status === "taught" || si.status === "today") && ((state.mastery[c.code]?.level) || 0) >= 2;
      }).length / taughtCount) * 100 : compPct;

      // Combined Readiness Score (transparent formula)
      let readiness;
      if (mInfo.pct !== null) {
        readiness = 0.42 * mInfo.pct + 0.28 * compPct + 0.20 * pyqPct + 0.10 * taughtSyncPct;
      } else {
        // Without marks yet, reweight cleanly over curriculum/PYQ/sync
        readiness = 0.48 * compPct + 0.34 * pyqPct + 0.18 * taughtSyncPct;
      }

      // Attendance
      const att = state.attendance[subj] || { thAtt: 0, thTot: 0, prAtt: 0, prTot: 0 };
      const thAttPct = att.thTot > 0 ? (att.thAtt / att.thTot) * 100 : null;
      const prAttPct = att.prTot > 0 ? (att.prAtt / att.prTot) * 100 : null;

      subjectStats[subj] = {
        subject: subj,
        name: SUBJ_NAMES[subj],
        readiness: Math.round(readiness * 10) / 10,
        tier: tierForScore(readiness, mInfo.pct !== null),
        marks: mInfo,
        compTotal: sComps.length,
        compPct: Math.round(compPct * 10) / 10,
        mastered,
        studiedPlus,
        unseen,
        taughtCount,
        taughtMastered,
        backlogCount,
        upcomingCount,
        upcomingPrepped,
        taughtSyncPct: Math.round(taughtSyncPct * 10) / 10,
        pyqPct: Math.round(pyqPct * 10) / 10,
        topicTotal,
        hotTotal,
        hotDone,
        thAttPct,
        prAttPct,
        passRisk: (mInfo.theoryPct !== null && mInfo.theoryPct < 40) || (mInfo.practicalPct !== null && mInfo.practicalPct < 40) || (mInfo.pct !== null && mInfo.pct < 50),
      };
      overallWeightedSum += readiness;
    });

    const overallMarks = computeWeightedMarks(state.marks, refDate);
    const overallScore = Math.round((overallWeightedSum / 3) * 10) / 10;
    const overallTier = tierForScore(overallScore, overallMarks.pct !== null);

    // 2. Weak topic tags derived from logged marks (< 65%)
    const tagStats = {};
    state.marks.forEach((m) => {
      const pct = (m.obtained / Math.max(1, m.max)) * 100;
      (m.topicTags || []).forEach((tag) => {
        const k = `${m.subject}::${tag}`;
        if (!tagStats[k]) tagStats[k] = { subject: m.subject, tag, sum: 0, count: 0, min: pct };
        tagStats[k].sum += pct;
        tagStats[k].count++;
        if (pct < tagStats[k].min) tagStats[k].min = pct;
      });
    });
    const weakTags = Object.values(tagStats)
      .map((t) => ({ ...t, avg: Math.round(t.sum / t.count) }))
      .filter((t) => t.avg < 70)
      .sort((a, b) => a.avg - b.avg);

    // 3. Build Ever-Recalculating Priority To-Do Engine
    const aheadDays = Math.max(1, Math.min(21, Number(state.profile.aheadDays) || 7));
    const dailyCap = Math.max(4, Math.min(25, Number(state.profile.dailyCap) || 10));

    // Gather upcoming classes within aheadDays (1 week ahead by default)
    const upcomingSessions = [];
    const classesNext3d = [];
    data.schedule.forEach((day) => {
      const d = daysBetween(refDate, day.date);
      if (d >= 0 && d <= aheadDays) {
        day.sessions.forEach((s) => {
          if (s.type === "HOLIDAY" || s.subject === "OTHER") return;
          const bt = extractBatchText(s.raw, batch);
          if (bt.isMerged && !bt.filtered) return;
          const codes = bt.filtered ? parseCodesFromText(bt.text) : (s.codes || []);
          const unprepped = codes.filter((c) => ((state.mastery[c]?.level) || 0) === 0);
          const item = { date: day.date, delta: d, time: s.time, subject: s.subject, type: s.type, text: bt.text, codes, unprepped };
          upcomingSessions.push(item);
          if (d <= 3) classesNext3d.push(item);
        });
      }
    });

    // Calendar awareness (official MTMC 2026-2027 Academic Calendar)
    const calBlocks = (data.calendar && Array.isArray(data.calendar.blocks)) ? data.calendar.blocks : [];
    const activeBlocks = calBlocks.filter((b) => refDate >= b.from && refDate <= b.to);
    const activeSpecial = activeBlocks.find((b) => b.kind === "VACATION" || b.kind === "STUDY_HOLIDAY" || b.kind === "EXAM") || activeBlocks[0] || null;
    const inCalVacation = activeBlocks.some((b) => b.kind === "VACATION" || b.kind === "STUDY_HOLIDAY");
    const nextBlock = calBlocks
      .filter((b) => b.from > refDate && (b.kind === "EXAM" || b.kind === "VACATION" || b.kind === "STUDY_HOLIDAY" || b.kind === "MILESTONE"))
      .sort((a, b) => a.from.localeCompare(b.from))[0] || null;
    const calendarStatus = {
      active: activeSpecial,
      teachingBlock: activeBlocks.find((b) => b.kind === "TEACHING") || null,
      inVacation: inCalVacation,
      next: nextBlock ? { ...nextBlock, daysUntil: daysBetween(refDate, nextBlock.from) } : null,
    };

    // Vacation catch-up mode: manual "on" / "off" or auto from Academic Calendar or 0 classes in next 3 days
    const vmPref = state.profile.vacationMode || "auto";
    const isVacation = vmPref === "on" || (vmPref === "auto" && (inCalVacation || classesNext3d.length === 0));
    const vacBoost = isVacation ? 10 : 0;

    // 1-Week Ahead Target Radar (real scheduled classes if available, else projected next syllabus per subject)
    const aheadCodeSet = new Set();
    let aheadSource = "schedule";
    upcomingSessions.forEach((u) => (u.codes || []).forEach((c) => aheadCodeSet.add(c)));

    const aheadItems = [];
    if (aheadCodeSet.size > 0) {
      aheadCodeSet.forEach((code) => {
        const comp = comps.find((c) => c.code === code);
        if (!comp) return;
        const lv = (state.mastery[code]?.level) || 0;
        const sess = upcomingSessions.find((u) => (u.codes || []).includes(code));
        aheadItems.push({ comp, level: lv, date: sess?.date || "", delta: sess?.delta ?? 7, source: "schedule" });
      });
      aheadItems.sort((a, b) => a.delta - b.delta || (b.comp.core ? 1 : 0) - (a.comp.core ? 1 : 0));
    } else {
      // Vacation / end-of-PDF projection: next sequential competencies after the latest taught item per subject
      aheadSource = "projected";
      SUBJECTS.forEach((subj) => {
        const sComps = comps.filter((c) => c.subject === subj);
        let maxTaughtIdx = -1;
        sComps.forEach((c, i) => {
          const si = schedIdx.map[c.code];
          if (si && (si.status === "taught" || si.status === "today") && i > maxTaughtIdx) {
            maxTaughtIdx = i;
          }
        });
        const quota = subj === "AN" ? 5 : subj === "PY" ? 4 : 3; // ~1 week of lectures
        const after = sComps.slice(maxTaughtIdx + 1);
        const picks = after.filter((c) => ((state.mastery[c.code]?.level) || 0) < 2).slice(0, quota);
        const finalPicks = picks.length ? picks : after.slice(0, quota);
        finalPicks.forEach((comp) => {
          aheadItems.push({ comp, level: (state.mastery[comp.code]?.level) || 0, date: "", delta: 7, source: "projected" });
        });
      });
    }

    const aheadTotal = aheadItems.length;
    const aheadPrepped = aheadItems.filter((x) => x.level >= 1).length;
    const aheadStudied = aheadItems.filter((x) => x.level >= 2).length;
    const aheadPct = aheadTotal > 0 ? Math.round((aheadPrepped / aheadTotal) * 100) : 0;
    const aheadRadar = {
      aheadDays,
      source: aheadSource,
      total: aheadTotal,
      prepped: aheadPrepped,
      studied: aheadStudied,
      pct: aheadPct,
      status: aheadTotal === 0 ? "CLEAR" : aheadPct >= 85 ? "AHEAD 1W" : aheadPct >= 45 ? "BUILDING" : "BEHIND",
      statusCls: aheadTotal === 0 || aheadPct >= 85 ? "badge-ok" : aheadPct >= 45 ? "badge-accent" : "badge-warn",
      items: aheadItems.slice(0, 12),
    };

    const queue = [];

    // 3.0 Upcoming exam analyses (exponential urgency so an exam tomorrow jumps to #1 immediately!)
    const examAnalyses = (state.exams || [])
      .map((ex) => analyzeExam(ex, data, state, refDate, schedIdx, subjectStats))
      .sort((a, b) => a.daysLeft - b.daysLeft);
    const nextExam = examAnalyses.find((ea) => ea.daysLeft >= 0) || null;

    function examUrgencyBase(daysLeft) {
      if (daysLeft <= 1) return 162; // Today or tomorrow -> overrides everything!
      if (daysLeft <= 3) return 138;
      if (daysLeft <= 7) return 118;
      if (daysLeft <= 14) return 99;
      if (daysLeft <= 21) return 85;
      return 70;
    }

    examAnalyses
      .filter((ea) => ea.daysLeft >= 0 && ea.daysLeft <= 45 && (ea.coreGaps.length || ea.mustReadPyqs.length))
      .slice(0, 3)
      .forEach((ea) => {
        const base = examUrgencyBase(ea.daysLeft);
        const dayTag = ea.daysLeft === 0 ? "TODAY" : ea.daysLeft === 1 ? "TOMORROW" : `IN ${ea.daysLeft}D`;
        const pyqTake = ea.daysLeft <= 3 ? 2 : 1;
        ea.mustReadPyqs.slice(0, pyqTake).forEach((top, idx) => {
          queue.push({
            id: `ex_pyq_${ea.exam.id}_${top.key}`,
            priority: base + 8 - idx * 3 + (top.topic.tier === "HOT" ? 6 : 0),
            category: "EXAM",
            kind: `EXAM ${dayTag} · ${top.topic.tier} ${top.topic.count}×`,
            kindCls: ea.daysLeft <= 3 ? "badge-danger" : "badge-hot",
            subject: ea.exam.subject,
            title: `${ea.exam.name}: ${top.topic.topic}`,
            reason: `Readiness ${Math.round(ea.readiness)}% (est. ${ea.estBand}). Pace: ${ea.compsPerDay} CBME + ${ea.hotPerDay} HOT PYQ/day.`,
            actionTab: "exam",
            actionLabel: "PYQ",
            pyqSubj: ea.exam.subject,
            pyqQuery: top.topic.topic,
          });
        });
        const cgTake = ea.daysLeft <= 3 ? 2 : 1;
        ea.coreGaps.slice(0, cgTake).forEach((gap, idx) => {
          const cg = gap.comp;
          queue.push({
            id: `ex_comp_${ea.exam.id}_${cg.code}`,
            priority: base + 4 - idx * 3 + (cg.core ? 4 : 0),
            category: "EXAM",
            kind: `EXAM ${dayTag} · ${cg.core ? "CORE" : "GAP"}`,
            kindCls: ea.daysLeft <= 3 ? "badge-danger" : "badge-warn",
            subject: ea.exam.subject,
            title: `${ea.exam.name}: ${cg.code} · ${cg.topicTitle}`,
            reason: `${cg.description.slice(0, 105)}${cg.description.length > 105 ? "…" : ""}`,
            actionTab: "competencies",
            actionLabel: "Study",
            targetCode: cg.code,
          });
        });
      });

    // 3.1 Custom user to-do items (woven right into priority order!)
    (state.customTodos || [])
      .filter((t) => !t.done && t.date <= refDate)
      .forEach((t) => {
        const p = t.priority === "CRITICAL" ? 148 : t.priority === "HIGH" ? 108 : 78;
        const carry = t.date < refDate ? ` · CARRIED` : "";
        queue.push({
          id: t.id,
          isCustom: true,
          priority: p + (t.date < refDate ? 4 : 0),
          category: "CUSTOM",
          kind: `CUSTOM · ${t.priority}${carry}`,
          kindCls: t.priority === "CRITICAL" ? "badge-danger" : t.priority === "HIGH" ? "badge-accent" : "badge-cold",
          subject: t.subject || "PY",
          title: t.title,
          reason: t.note || `Added for ${t.date}. Check off when finished.`,
          actionTab: "dashboard",
          actionLabel: "Task",
        });
      });

    // 3a. Weak tags from actual logged marks (< 70%)
    weakTags.slice(0, 4).forEach((wt) => {
      const riskBoost = subjectStats[wt.subject]?.passRisk ? 14 : 0;
      queue.push({
        id: `wt_${wt.subject}_${wt.tag}`,
        priority: 95 + (70 - wt.avg) + riskBoost + (isVacation ? 6 : 0),
        category: "WEAKNESS",
        kind: subjectStats[wt.subject]?.passRisk ? "WEAK · PASS RISK" : "WEAK MARKS",
        kindCls: "badge-danger",
        subject: wt.subject,
        title: `Fix weak area: ${wt.tag}`,
        reason: `Averaged ${wt.avg}% across ${wt.count} logged assessment${wt.count > 1 ? "s" : ""}. Review Core CBME + practice related LAQ/SAQs.`,
        actionTab: "marks",
        actionLabel: "Marks",
        filterText: wt.tag,
      });
    });

    // 3b. 1-Week Ahead of Class pre-read items (real timetable OR vacation projected syllabus!)
    if (aheadSource === "schedule") {
      upcomingSessions
        .filter((u) => u.codes.length > 0 && u.unprepped.length > 0)
        .slice(0, 4)
        .forEach((u) => {
          const when = u.delta === 0 ? "TODAY" : u.delta === 1 ? "TOMORROW" : `IN ${u.delta}D`;
          queue.push({
            id: `pre_${u.date}_${u.time}_${u.subject}`,
            priority: 90 - u.delta * 2 + (isVacation ? 6 : 0),
            category: "AHEAD",
            kind: `AHEAD +${aheadDays}D · ${when}`,
            kindCls: "badge-accent",
            subject: u.subject,
            title: u.text.slice(0, 88),
            reason: `Upcoming ${u.type} on ${u.date} (${u.time}). Pre-read ${u.unprepped.slice(0, 4).join(", ")} to stay 1 week ahead.`,
            actionTab: "competencies",
            actionLabel: "Pre-Read",
            targetCode: u.unprepped[0],
          });
        });
    } else {
      aheadItems
        .filter((x) => x.level < 2)
        .slice(0, 3)
        .forEach((x, idx) => {
          queue.push({
            id: `ahead_proj_${x.comp.code}`,
            priority: 86 - idx * 2 + vacBoost,
            category: "AHEAD",
            kind: `1W AHEAD · ${x.comp.core ? "CORE" : "NEXT"}`,
            kindCls: "badge-accent",
            subject: x.comp.subject,
            title: `Pre-read ${x.comp.code} · ${x.comp.topicTitle}`,
            reason: `Vacation projection — get 1 week ahead of class before Jan resumes. ${x.comp.description.slice(0, 95)}${x.comp.description.length > 95 ? "…" : ""}`,
            actionTab: "competencies",
            actionLabel: "Pre-Read",
            targetCode: x.comp.code,
          });
        });
    }

    // 3c. Taught backlog (most recent taught competencies still level 0–1, Core prioritized)
    const backlog = comps
      .filter((c) => {
        const si = schedIdx.map[c.code];
        return si && (si.status === "taught" || si.status === "today") && ((state.mastery[c.code]?.level) || 0) <= 1;
      })
      .sort((a, b) => {
        if (a.core !== b.core) return a.core ? -1 : 1;
        return schedIdx.map[b.code].lastDate.localeCompare(schedIdx.map[a.code].lastDate);
      });
    backlog.slice(0, isVacation ? 6 : 4).forEach((c) => {
      const si = schedIdx.map[c.code];
      const lv = (state.mastery[c.code]?.level) || 0;
      const isLowSubj = subjectStats[c.subject].marks.pct !== null && subjectStats[c.subject].marks.pct < 55;
      queue.push({
        id: `bl_${c.code}`,
        priority: 76 + vacBoost + (c.core ? 8 : 0) + (isLowSubj ? 10 : 0) + (lv === 0 ? 4 : 0),
        category: "BACKLOG",
        kind: isVacation ? "VACATION BACKLOG" : "TAUGHT BACKLOG",
        kindCls: "badge-warn",
        subject: c.subject,
        title: `${c.code} · ${c.topicTitle}`,
        reason: `${c.description.slice(0, 115)}${c.description.length > 115 ? "…" : ""} (Last taught ${si.lastDate})`,
        actionTab: "competencies",
        actionLabel: "Study",
        targetCode: c.code,
      });
    });

    // 3d. High-yield HOT PYQ blind spots (prioritize subjects with weaker readiness!)
    const hotCandidates = [];
    SUBJECTS.forEach((subj) => {
      const subjWeakBoost = Math.max(0, 75 - subjectStats[subj].readiness) * 0.25;
      (pyqs[subj]?.chapters || []).forEach((ch) => {
        ch.topics.forEach((t) => {
          if (t.tier !== "HOT") return;
          const key = makePyqKey(subj, ch.chapter, t.topic);
          const lv = (state.pyqStatus[key]?.level) || 0;
          if (lv >= 2) return;
          hotCandidates.push({
            subj,
            chapter: ch.chapter,
            topic: t,
            key,
            score: t.count * 6 + subjWeakBoost + (lv === 0 ? 5 : 0) + (t.type.includes("LAQ") ? 4 : 0),
          });
        });
      });
    });
    hotCandidates.sort((a, b) => b.score - a.score);
    hotCandidates.slice(0, 4).forEach((h) => {
      queue.push({
        id: `hot_${h.key}`,
        priority: 68 + Math.min(25, h.score * 0.5) + (isVacation ? 4 : 0),
        category: "PYQ",
        kind: `HOT PYQ · ${h.topic.count}×`,
        kindCls: "badge-hot",
        subject: h.subj,
        title: `${h.topic.topic} (${h.chapter})`,
        reason: `Asked ${h.topic.count} times in KMC/MAHE exams (${h.topic.type}). ${h.topic.questions[0]?.text?.slice(0, 95) || "Practice structured answer."}…`,
        actionTab: "exam",
        actionLabel: "PYQ",
        pyqSubj: h.subj,
        pyqQuery: h.topic.topic,
      });
    });

    // 4. Stale revisions (studied >= 10 days ago and level 1..3)
    const dueRevisions = Object.entries(state.mastery)
      .filter(([_, v]) => v.level >= 1 && v.level <= 3 && v.revisedAt && daysBetween(v.revisedAt, refDate) >= 10)
      .map(([code, v]) => ({ code, age: daysBetween(v.revisedAt, refDate), level: v.level }))
      .sort((a, b) => b.age - a.age)
      .slice(0, 6);

    dueRevisions.slice(0, 2).forEach((r) => {
      const comp = comps.find((c) => c.code === r.code);
      if (!comp) return;
      queue.push({
        id: `rev_${r.code}`,
        priority: 72 + Math.min(18, Math.floor((r.age - 10) / 2)) + (isVacation ? 4 : 0),
        category: "REVISION",
        kind: `REV DUE · ${r.age}D AGO`,
        kindCls: "badge-cold",
        subject: comp.subject,
        title: `Revise ${r.code} · ${comp.topicTitle}`,
        reason: `Last revised ${r.age} days ago (currently L${r.level} ${MASTERY_LABELS[r.level]}). Quick recall locks it into long-term memory.`,
        actionTab: "competencies",
        actionLabel: "Revise",
        targetCode: r.code,
      });
    });

    queue.sort((a, b) => b.priority - a.priority);

    // Deduplicate any task IDs (e.g. if an exam gap also appears as backlog)
    const seenIds = new Set();
    const dedupQueue = [];
    queue.forEach((item) => {
      if (seenIds.has(item.id)) return;
      seenIds.add(item.id);
      dedupQueue.push({ ...item, priority: Math.round(item.priority) });
    });

    // Daily check-offs integration (keeps completed items visible even after mastery updates!)
    const dayDoneMap = (state.todoDone && state.todoDone[refDate]) || {};
    const activeTodos = [];
    const completedToday = [];
    const matchedDoneIds = new Set();

    dedupQueue.forEach((item) => {
      const rec = dayDoneMap[item.id];
      if (rec && rec.done) {
        matchedDoneIds.add(item.id);
        completedToday.push({ ...item, done: true, doneAt: rec.doneAt || "" });
      } else {
        activeTodos.push({ ...item, done: false });
      }
    });

    // Include tasks checked off earlier today that dropped out after reprioritization / mastery upgrade
    Object.entries(dayDoneMap).forEach(([id, rec]) => {
      if (!rec || !rec.done || matchedDoneIds.has(id)) return;
      const custom = (state.customTodos || []).find((t) => t.id === id);
      completedToday.push({
        id,
        isCustom: !!rec.isCustom || !!custom,
        category: "DONE",
        subject: rec.subject || custom?.subject || "PY",
        kind: rec.kind || "DONE",
        kindCls: "badge-ok",
        title: rec.title || custom?.title || id,
        reason: "Completed earlier today.",
        done: true,
        doneAt: rec.doneAt || "",
        priority: 0,
      });
    });

    const dailyTodos = activeTodos.slice(0, dailyCap);
    const totalToday = dailyTodos.length + completedToday.length;
    const doneToday = completedToday.length;

    // Streak: consecutive days up to refDate with >= 1 task completed
    let streakDays = 0;
    const doneDates = state.todoDone || {};
    let cursor = refDate;
    for (let i = 0; i < 60; i++) {
      const entry = doneDates[cursor];
      if (entry && Object.keys(entry).length > 0) {
        streakDays++;
        const dt = new Date(cursor + "T00:00:00");
        dt.setDate(dt.getDate() - 1);
        cursor = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
      } else if (i === 0) {
        // Allow streak from yesterday if today hasn't checked one off yet
        const dt = new Date(cursor + "T00:00:00");
        dt.setDate(dt.getDate() - 1);
        cursor = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
      } else {
        break;
      }
    }

    const todoSummary = {
      total: totalToday,
      activeCount: dailyTodos.length,
      doneCount: doneToday,
      overflowCount: Math.max(0, activeTodos.length - dailyCap),
      pct: totalToday > 0 ? Math.round((doneToday / totalToday) * 100) : 0,
      streakDays,
      dailyCap,
    };

    // Plain-English explanation of why the priority list looks the way it does right now
    let priorityReason = "";
    if (nextExam && nextExam.daysLeft <= 1) {
      priorityReason = `Auto-reprioritized: "${nextExam.exam.name}" is ${nextExam.daysLeft === 0 ? "TODAY" : "TOMORROW"} — exam gaps & HOT PYQs jumped straight to the top.`;
    } else if (nextExam && nextExam.daysLeft <= 7) {
      priorityReason = `Exam crunch active: "${nextExam.exam.name}" in ${nextExam.daysLeft} days is boosted above regular backlog & pre-read.`;
    } else if (isVacation) {
      priorityReason = `Vacation Catch-Up active: prioritizing taught backlog (${backlog.length}) + weak areas (${weakTags.length}) + getting 1 week ahead (${aheadRadar.prepped}/${aheadRadar.total}).`;
    } else if (weakTags.length > 0) {
      priorityReason = `Weak-area focus active: ${weakTags.length} low-scoring tag(s) ranked above routine reading.`;
    }

    // 5. Recent 7 days taught vs next 7 days upcoming snapshot
    const recentTaught = [];
    data.schedule.forEach((day) => {
      const d = daysBetween(refDate, day.date);
      if (d < 0 && d >= -7) {
        day.sessions.forEach((s) => {
          if (s.type === "HOLIDAY" || s.subject === "OTHER") return;
          const bt = extractBatchText(s.raw, batch);
          if (bt.isMerged && !bt.filtered) return;
          recentTaught.push({ date: day.date, day: day.day, time: s.time, subject: s.subject, type: s.type, text: bt.text, codes: bt.filtered ? parseCodesFromText(bt.text) : (s.codes || []) });
        });
      }
    });
    recentTaught.reverse();

    // 6. Plain-English improvement recommendations
    const advice = [];
    const sortedSubj = SUBJECTS.map((s) => subjectStats[s]).sort((a, b) => a.readiness - b.readiness);
    if (sortedSubj[0].readiness < 60) {
      advice.push({
        cls: sortedSubj[0].passRisk ? "callout-danger" : "callout-warn",
        text: `Lowest subject right now: ${sortedSubj[0].name} (${sortedSubj[0].readiness}/100). Prioritise its Core competencies and HOT PYQs before adding extra reading.`,
      });
    }
    SUBJECTS.forEach((s) => {
      const st = subjectStats[s];
      if (st.marks.theoryPct !== null && st.marks.theoryPct < 40) {
        advice.push({ cls: "callout-danger", text: `${st.name} theory average is ${Math.round(st.marks.theoryPct)}% — BELOW the NMC 40% separate theory pass cutoff.` });
      }
      if (st.marks.practicalPct !== null && st.marks.practicalPct < 40) {
        advice.push({ cls: "callout-danger", text: `${st.name} practical/viva average is ${Math.round(st.marks.practicalPct)}% — BELOW the NMC 40% separate practical pass cutoff.` });
      }
      if (st.thAttPct !== null && st.thAttPct < 75) {
        advice.push({ cls: "callout-danger", text: `${st.name} theory attendance is ${st.thAttPct.toFixed(1)}% (below 75% mandatory minimum).` });
      }
      if (st.prAttPct !== null && st.prAttPct < 80) {
        advice.push({ cls: "callout-danger", text: `${st.name} practical attendance is ${st.prAttPct.toFixed(1)}% (below 80% mandatory minimum).` });
      }
    });
    if (backlog.length > 0) {
      advice.push({ cls: "callout-warn", text: `${backlog.length} scheduled & taught competencies are still marked Unseen or Skimmed. Clear the top ${Math.min(isVacation ? 5 : 3, backlog.length)} today to eliminate backlog.` });
    }
    if (aheadRadar.source === "schedule" && upcomingSessions.filter((u) => u.unprepped.length > 0).length > 0) {
      advice.push({ cls: "callout", text: `${upcomingSessions.filter((u) => u.unprepped.length > 0).length} upcoming class(es) in the next ${aheadDays} days have un-prepped CBME codes. A 15-min skim keeps you 1 week ahead.` });
    } else if (aheadRadar.source === "projected" && aheadRadar.total > aheadRadar.studied) {
      advice.push({ cls: "callout", text: `Vacation window detected: ${aheadRadar.total - aheadRadar.studied} projected next-week competencies queued so you return 1 week ahead of class.` });
    }
    if (!state.marks.length) {
      advice.push({ cls: "callout", text: `No marks logged yet. Add your FA-1, viva, PCT, or self-quiz scores under "Marks & Judge" to activate score-calibrated readiness judging.` });
    }

    return {
      refDate,
      batch,
      isVacation,
      vmPref,
      calendarStatus,
      aheadRadar,
      priorityReason,
      overallScore,
      overallTier,
      overallMarks,
      subjectStats,
      schedIdx,
      weakTags,
      queue: dedupQueue.slice(0, 12),
      dailyTodos,
      completedToday,
      todoSummary,
      backlogCount: backlog.length,
      upcomingSessions: upcomingSessions.slice(0, 12),
      recentTaught: recentTaught.slice(0, 10),
      dueRevisions,
      advice,
      examAnalyses,
      nextExam,
      totalStudyMins7d: state.studyLog
        .filter((l) => daysBetween(l.date, refDate) >= 0 && daysBetween(l.date, refDate) < 7)
        .reduce((a, l) => a + l.minutes, 0),
    };
  }

  global.PY1Engine = {
    SUBJECTS,
    SUBJ_NAMES,
    MASTERY_LABELS,
    PYQ_LABELS,
    ASSESS_WEIGHTS,
    isPracticalType,
    daysBetween,
    extractBatchText,
    parseCodesFromText,
    makePyqKey,
    makeSessionKey,
    findRelatedPyqs,
    analyzeExam,
    evaluate,
  };
})(window);
