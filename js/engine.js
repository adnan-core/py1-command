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

  /** Strict practical / DOAP / OSPE / Histology / Dissection competency matcher. */
  function isPracticalCompetency(c) {
    const tlm = String(c?.tlm || "").toLowerCase();
    const ass = String(c?.assessment || "").toLowerCase();
    const txt = `${c?.topicTitle || ""} ${c?.description || ""}`.toLowerCase();
    return (
      /\b(doap|practical|dissect|skill lab)\b/.test(tlm) ||
      /\b(ospe|osce|practical|skill assessment|logbook)\b/.test(ass) ||
      /\b(histolog|microscop|spotter|slide)\b/.test(txt)
    );
  }

  function isHistologyCompetency(c) {
    const txt = `${c?.topicTitle || ""} ${c?.description || ""}`.toLowerCase();
    return /histolog|microscop|slide|spotter|stain/.test(txt);
  }

  /** Build 12-week (84-day) activity heatmap & 30-day subject balance from existing data. */
  function buildHeatmapData(state, refDate, weeks) {
    const w = weeks || 12;
    const totalDays = w * 7;
    const doneMap = state.todoDone || {};
    const minsByDay = {};
    const subjScore30 = { AN: 0, PY: 0, BC: 0 };

    (state.studyLog || []).forEach((l) => {
      if (!l.date) return;
      minsByDay[l.date] = (minsByDay[l.date] || 0) + (Number(l.minutes) || 0);
      const age = daysBetween(l.date, refDate);
      if (age >= 0 && age < 30 && subjScore30[l.subject] !== undefined) {
        subjScore30[l.subject] += Math.max(1, Math.round((Number(l.minutes) || 0) / 15));
      }
    });

    Object.entries(doneMap).forEach(([date, entries]) => {
      if (!entries || typeof entries !== "object") return;
      const age = daysBetween(date, refDate);
      if (age >= 0 && age < 30) {
        Object.values(entries).forEach((rec) => {
          if (rec?.done && subjScore30[rec.subject] !== undefined) subjScore30[rec.subject] += 1;
        });
      }
    });

    const cells = [];
    let activeDays = 0;
    let totalDone = 0;
    let totalMins = 0;
    for (let i = totalDays - 1; i >= 0; i--) {
      const date = addDaysISO(refDate, -i);
      const doneCnt = doneMap[date] ? Object.keys(doneMap[date]).length : 0;
      const mins = minsByDay[date] || 0;
      const score = doneCnt + Math.floor(mins / 20);
      const level = score === 0 ? 0 : score <= 1 ? 1 : score <= 3 ? 2 : score <= 6 ? 3 : 4;
      if (score > 0) activeDays++;
      totalDone += doneCnt;
      totalMins += mins;
      cells.push({ date, doneCnt, mins, score, level, isRef: date === refDate });
    }

    const balTotal = subjScore30.AN + subjScore30.PY + subjScore30.BC;
    const balance = SUBJECTS.map((s) => ({
      subject: s,
      name: SUBJ_NAMES[s],
      score: subjScore30[s],
      pct: balTotal > 0 ? Math.round((subjScore30[s] / balTotal) * 100) : 0,
    }));

    return { weeks: w, totalDays, activeDays, totalDone, totalMins, cells, balance, balTotal };
  }

  /** Parse timetable strings like "08:00-09:00 AM", "11:00-12:00 PM", "02:00-03:00 PM" into HHMMSS. */
  function parseTimeSlot(timeStr) {
    const m = String(timeStr || "").trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?\s*[-–—]\s*(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
    if (!m) return null;
    let h1 = Number(m[1]), m1 = Number(m[2]);
    const ap1 = (m[3] || "").toUpperCase();
    let h2 = Number(m[4]), m2 = Number(m[5]);
    const ap2 = (m[6] || "").toUpperCase();

    const to24 = (h, ap) => {
      if (ap === "PM" && h < 12) return h + 12;
      if (ap === "AM" && h === 12) return 0;
      return h;
    };

    if (ap1) {
      h1 = to24(h1, ap1);
      h2 = to24(h2, ap2 || ap1);
    } else if (ap2 === "PM") {
      // Handle "11:00-12:00 PM" (noon) and cross-noon slots like "11:00-01:00 PM"
      if (h2 === 12 && h1 < 12) {
        h2 = 12;
      } else if (h1 >= 8 && h1 <= 11 && h2 >= 1 && h2 <= 6 && h1 > h2) {
        h2 = to24(h2, "PM");
      } else {
        h1 = to24(h1, "PM");
        h2 = to24(h2, "PM");
      }
    } else if (ap2 === "AM") {
      h1 = to24(h1, "AM");
      h2 = to24(h2, "AM");
    }

    const pad = (n) => String(n).padStart(2, "0");
    return { start: `${pad(h1)}${pad(m1)}00`, end: `${pad(h2)}${pad(m2)}00` };
  }

  /** Export Batch-filtered timed classes + official calendar blocks + all manual FA/Viva/Sessional exams as RFC 5545 .ics. */
  function buildICS(calendar, exams, schedule, batch, opts) {
    const pad = (n) => String(n).padStart(2, "0");
    const compactDate = (iso) => String(iso || "").replace(/-/g, "");
    const nextDayCompact = (iso) => compactDate(addDaysISO(iso, 1));
    const escICS = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
    const now = new Date();
    const dtStamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
    const bTag = batch || "B1";
    const includeCal = !(opts && opts.classesOnly);

    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      `PRODID:-//PY1 Command//MTMC Batch ${bTag}//EN`,
      "CALSCALE:GREGORIAN",
      `X-WR-CALNAME:PY1 Classes & Exams (Batch ${bTag})`,
      "X-WR-TIMEZONE:Asia/Kolkata",
      "BEGIN:VTIMEZONE",
      "TZID:Asia/Kolkata",
      "BEGIN:STANDARD",
      "TZOFFSETFROM:+0530",
      "TZOFFSETTO:+0530",
      "TZNAME:IST",
      "DTSTART:19700101T000000",
      "END:STANDARD",
      "END:VTIMEZONE",
    ];

    const seen = new Set();
    const addAllDay = (uid, summary, dtStart, dtEndExclusive, desc, withAlarm) => {
      if (!dtStart || seen.has(uid)) return;
      seen.add(uid);
      lines.push("BEGIN:VEVENT");
      lines.push(`UID:${uid}@py1-command`);
      lines.push(`DTSTAMP:${dtStamp}`);
      lines.push(`DTSTART;VALUE=DATE:${dtStart}`);
      lines.push(`DTEND;VALUE=DATE:${dtEndExclusive}`);
      lines.push(`SUMMARY:${escICS(summary)}`);
      if (desc) lines.push(`DESCRIPTION:${escICS(desc)}`);
      if (withAlarm) {
        lines.push("BEGIN:VALARM");
        lines.push("TRIGGER:-P1D");
        lines.push("ACTION:DISPLAY");
        lines.push(`DESCRIPTION:${escICS("Tomorrow: " + summary)}`);
        lines.push("END:VALARM");
      }
      lines.push("END:VEVENT");
    };

    const addTimed = (uid, summary, isoDate, slot, desc, alarmMins) => {
      if (!isoDate || !slot || seen.has(uid)) return;
      seen.add(uid);
      const d = compactDate(isoDate);
      lines.push("BEGIN:VEVENT");
      lines.push(`UID:${uid}@py1-command`);
      lines.push(`DTSTAMP:${dtStamp}`);
      lines.push(`DTSTART;TZID=Asia/Kolkata:${d}T${slot.start}`);
      lines.push(`DTEND;TZID=Asia/Kolkata:${d}T${slot.end}`);
      lines.push(`SUMMARY:${escICS(summary)}`);
      if (desc) lines.push(`DESCRIPTION:${escICS(desc)}`);
      if (alarmMins > 0) {
        lines.push("BEGIN:VALARM");
        lines.push(`TRIGGER:-PT${alarmMins}M`);
        lines.push("ACTION:DISPLAY");
        lines.push(`DESCRIPTION:${escICS(summary)}`);
        lines.push("END:VALARM");
      }
      lines.push("END:VEVENT");
    };

    // 1. Timed daily classes filtered for the user's Batch (B1)
    let classCount = 0;
    (schedule || []).forEach((day) => {
      if (!day || !Array.isArray(day.sessions)) return;
      day.sessions.forEach((s, idx) => {
        if (!s || s.type === "HOLIDAY") return;
        const rawTxt = String(s.raw || "").trim();
        if (!rawTxt || /^(HOLIDAY|VACATION|THIRD SATURDAY|SECOND SATURDAY|SUNDAY)$/i.test(rawTxt)) return;
        const bt = extractBatchText(rawTxt, bTag);
        if (bTag !== "ALL" && bt.isMerged && !bt.filtered) return;
        const slot = parseTimeSlot(s.time);
        if (!slot) return;
        const codes = bt.filtered ? parseCodesFromText(bt.text) : (s.codes || []);
        const shortText = bt.text.length > 72 ? bt.text.slice(0, 69) + "..." : bt.text;
        const subjPrefix = s.subject && s.subject !== "OTHER" ? `[${s.subject} ${s.type}] ` : "";
        const descParts = [bt.text];
        if (codes.length) descParts.push(`CBME: ${codes.join(", ")}`);
        descParts.push(`MTMC Batch ${bTag}`);
        addTimed(
          `cls_${day.date}_${idx}_${slot.start}`,
          `${subjPrefix}${shortText}`,
          day.date,
          slot,
          descParts.join("\n"),
          s.type === "EXAM" ? 30 : 10
        );
        classCount++;
      });
    });

    // 2. Official Academic Calendar blocks (vacations, blocks, study holidays)
    if (includeCal) {
      ((calendar && calendar.blocks) || []).forEach((b) => {
        if (!b.from || !b.to) return;
        addAllDay(
          `cal_${b.id || b.from}`,
          `[MTMC] ${b.label}`,
          compactDate(b.from),
          nextDayCompact(b.to),
          b.note || b.duration || "",
          b.kind === "EXAM" || b.kind === "VACATION"
        );
      });
    }

    // 3. All exams (official Sessionals + manual FA/Viva/PCTs) with 1-day-before reminder
    (exams || []).forEach((ex) => {
      if (!ex.date) return;
      addAllDay(
        `ex_${ex.id || ex.date}`,
        `[${ex.subject || "PY1"} ${ex.type || "Exam"}] ${ex.name}`,
        compactDate(ex.date),
        nextDayCompact(ex.date),
        [ex.codesText, ex.notes].filter(Boolean).join(" — "),
        true
      );
    });

    lines.push("END:VCALENDAR");
    return { text: lines.join("\r\n"), classCount, eventCount: seen.size };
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

  function compareCompCode(a, b) {
    const ma = String(a).match(/^([A-Z]+)(\d+)\.(\d+)$/);
    const mb = String(b).match(/^([A-Z]+)(\d+)\.(\d+)$/);
    if (!ma || !mb) return String(a).localeCompare(String(b));
    if (ma[1] !== mb[1]) return ma[1].localeCompare(mb[1]);
    if (Number(ma[2]) !== Number(mb[2])) return Number(ma[2]) - Number(mb[2]);
    return Number(ma[3]) - Number(mb[3]);
  }

  /** Parse CBME codes flexibly (BC 15.1 == BC15.1 == BC-15.1, "to" ranges, cross-major ranges). */
  function parseCodesFromText(text, validCodesList) {
    const found = new Set();
    const t = String(text || "")
      .replace(/[–—]/g, "-")
      .replace(/\bto\b/gi, "-")
      .replace(/\b(AN|PY|BC)\s*[:\-_]+\s*(\d)/gi, "$1 $2");
    const validSet = Array.isArray(validCodesList) && validCodesList.length ? new Set(validCodesList) : null;
    const re = /\b(AN|PY|BC)\s*(\d+)\.(\d+)(?:\s*(?:[-,&/]|and)\s*(?:(?:\1\s*)?(\d+)\.)?(\d+))*/gi;
    let m;
    while ((m = re.exec(t)) !== null) {
      const subj = m[1].toUpperCase();
      let curMajor = Number(m[2]);
      const body = m[0].replace(new RegExp(`^${subj}\\s*`, "i"), "");
      body.split(/\s*(?:,|&|\/|and)\s*/i).forEach((part) => {
        let p = part.trim().replace(new RegExp(`^${subj}\\s*`, "i"), "");
        if (!p) return;
        const rm = p.match(new RegExp(`^(\\d+)\\.(\\d+)\\s*-\\s*(?:${subj}\\s*)?(?:(\\d+)\\.)?(\\d+)$`, "i"));
        if (rm) {
          const m1 = Number(rm[1]), n1 = Number(rm[2]);
          const m2 = rm[3] ? Number(rm[3]) : m1;
          const n2 = Number(rm[4]);
          const startCode = `${subj}${m1}.${n1}`;
          const endCode = `${subj}${m2}.${n2}`;
          curMajor = m2;
          if (m1 === m2 && n2 >= n1 && n2 - n1 <= 25) {
            for (let n = n1; n <= n2; n++) found.add(`${subj}${m1}.${n}`);
          } else if (validCodesList && validCodesList.length) {
            const expanded = validCodesList.filter(
              (c) => c.startsWith(subj) && compareCompCode(c, startCode) >= 0 && compareCompCode(c, endCode) <= 0
            );
            if (expanded.length) expanded.forEach((c) => found.add(c));
            else { found.add(startCode); found.add(endCode); }
          } else {
            found.add(startCode);
            found.add(endCode);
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

  /** Extract meaningful medical topic keywords from free text after stripping codes & exam boilerplate. */
  function extractTopicKeywords(text) {
    const cleaned = String(text || "")
      .replace(/[–—]/g, "-")
      .replace(/\b(AN|PY|BC)\s*[:\-_]?\s*\d+\.\d+(?:\s*(?:[-,&/]|and|to)\s*(?:(?:AN|PY|BC)\s*)?(?:\d+\.)?\d+)*/gi, " ")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ");
    const stop = new Set([
      "exam", "test", "sessional", "first", "second", "third", "final", "mock", "internal",
      "theory", "practical", "practicals", "viva", "voce", "ospe", "doap", "epad", "paper",
      "part", "block", "batch", "unit", "chapter", "topic", "topics", "syllabus", "notes",
      "focus", "based", "questions", "question", "mcqs", "mcq", "saqs", "saq", "laqs", "laq",
      "marks", "mark", "clinical", "cases", "case", "official", "mtmc", "academic", "calendar",
      "auto", "scoped", "taught", "competencies", "until", "refine", "general", "basic",
      "introduction", "applied", "features", "concepts", "principles", "anatomy", "physiology",
      "biochemistry", "medicine", "community", "with", "from", "into", "about", "that", "this",
      "your", "only", "days", "mins", "hour", "hours", "week", "date", "time", "revision",
      "and", "the", "for", "are", "all", "not", "but", "has", "have", "will", "you", "can",
      "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec",
      "january", "february", "march", "april", "june", "july", "august", "september",
      "october", "november", "december", "2026", "2027", "mbbs", "cbme", "phase", "year",
    ]);
    const words = cleaned.split(/\s+/).filter((w) => w.length >= 4 && !/^\d+$/.test(w) && !stop.has(w));
    const SYN = {
      enzymology: ["enzyme", "enzymes"],
      enzyme: ["enzyme", "enzymes"],
      cardiology: ["cardiac", "cardiovascular", "heart"],
      cardiac: ["cardiac", "heart"],
      hematology: ["blood", "hemat", "haem", "heme"],
      haematology: ["blood", "hemat", "haem", "heme"],
      osteology: ["bone", "bones", "clavicle", "humerus", "femur", "vertebra"],
      myology: ["muscle", "muscles"],
      embryology: ["development", "embryo", "fetal", "foetal"],
      histology: ["microscop", "tissue", "epithel"],
      metabolism: ["metabol"],
      metabolic: ["metabol"],
      vitamins: ["vitamin"],
      enzymes: ["enzyme"],
      lipids: ["lipid"],
      proteins: ["protein"],
      carbohydrates: ["carbohydrate", "glucose", "glyco"],
      neurology: ["nerve", "nervous", "neural", "brain", "spinal"],
      respiratory: ["respirat", "lung", "pulmon"],
      renal: ["renal", "kidney", "nephron", "urine"],
      endocrine: ["endocrin", "hormon", "thyroid", "pituitar", "adrenal"],
      genetics: ["gene", "genetic", "dna", "rna", "nucleic"],
    };
    const expanded = new Set();
    words.forEach((w) => {
      expanded.add(w);
      if (SYN[w]) SYN[w].forEach((s) => expanded.add(s));
      // Light stem for common suffixes (plural / -ology / -tion)
      if (w.length >= 6 && w.endsWith("ology")) expanded.add(w.slice(0, -5));
      else if (w.length >= 5 && w.endsWith("ies")) expanded.add(w.slice(0, -3) + "y");
      else if (w.length >= 5 && w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("us") && !w.endsWith("is")) expanded.add(w.slice(0, -1));
    });
    return Array.from(expanded);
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

  /** Verified CBME 2024 topic-major -> KMC PYQ chapter mapping so untaught regions never leak in. */
  const CBME_TO_PYQ_CHAPTERS = {
    AN: {
      "Upper Limb": [8, 9, 10, 11, 12, 13],
      "Lower Limb": [14, 15, 16, 17, 18, 19, 20],
      "Thorax": [21, 22, 23, 24, 25],
      "Head & Neck": [26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 42, 43],
      "Special Senses": [40, 41],
      "Abdomen": [44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55],
      "Pelvis & Perineum": [56, 57],
      "Neuroanatomy": [58, 59, 60, 61, 62, 63, 64],
      "Histology / Microanatomy": [65, 66, 67, 68, 69, 70, 71, 72],
      "Embryology": [76, 77, 78, 79, 80, 81],
      "Professional Attitudes": [82],
    },
    PY: {
      "General Physiology": [1],
      "Hematology": [2],
      "Nerve-Muscle": [3],
      "GIT": [4],
      "CVS": [5],
      "Respiratory": [6],
      "Renal": [7],
      "Endocrine": [8],
      "Reproduction": [9],
      "CNS": [10],
    },
    BC: {
      "Enzymology": [2],
      "Carbohydrate Metabolism": [3],
      "Lipid Metabolism": [4],
      "Protein & Amino Acid Metabolism": [5],
      "Bioenergetics / ETC / Oxidative Phosphorylation": [7],
      "Heme Metabolism & Jaundice": [5],
      "Vitamins & Minerals": [8, 9],
      "Molecular Biology": [10],
      "Acid-Base Balance": [9],
      "Clinical Biochemistry / Special Topics": [11, 12, 13, 14],
    },
  };

  function chapterForCompetency(comp) {
    const map = CBME_TO_PYQ_CHAPTERS[comp?.subject];
    if (!map) return null;
    if (comp.subject === "BC") {
      if (comp.code === "BC5.8" || comp.code === "BC5.9") return "Heme Metabolism & Jaundice";
      if (comp.code === "BC9.3") return "Acid-Base Balance";
    }
    const major = Number(comp.topicNum);
    for (const [chName, majors] of Object.entries(map)) {
      if (majors.includes(major)) return chName;
    }
    return null;
  }

  /** Match a free-text chapter/topic label (e.g. "Upper Limb") to all CBME competencies in that chapter or topic. */
  function findCompetenciesForChapter(subj, text, allComps) {
    const norm = (s) => String(s || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
    const q = norm(text);
    if (!q || !Array.isArray(allComps)) return null;
    const sComps = allComps.filter((c) => !subj || c.subject === subj);
    if (!sComps.length) return null;

    const map = CBME_TO_PYQ_CHAPTERS[subj];
    if (map) {
      const entries = Object.entries(map).map(([chName, majors]) => {
        const segs = chName.split("/").map(norm).filter(Boolean);
        return { chName, majors, full: norm(chName), segs };
      });
      // 1) Exact match on chapter name or slash-separated alias
      let hit = entries.find((e) => e.full === q || e.segs.includes(q));
      // 2) Query contains full chapter name / alias (e.g. "Upper Limb viva")
      if (!hit) {
        const containsHits = entries.filter((e) => e.segs.some((seg) => seg.length >= 4 && (` ${q} `).includes(` ${seg} `)));
        if (containsHits.length === 1) hit = containsHits[0];
      }
      // 3) Unique chapter contains query (e.g. "enzymology", "hematology", "carbohydrates")
      if (!hit && q.length >= 5) {
        const subHits = entries.filter((e) => e.full.includes(q) || e.segs.some((seg) => seg.includes(q)));
        if (subHits.length === 1) hit = subHits[0];
      }
      if (hit) {
        const matched = sComps.filter((c) => chapterForCompetency(c) === hit.chName).sort((a, b) => compareCompCode(a.code, b.code));
        if (matched.length) {
          const topicNums = Array.from(new Set(matched.map((c) => Number(c.topicNum)))).sort((a, b) => a - b);
          return { chapter: hit.chName, topicNums, comps: matched, isSingleTopic: false };
        }
      }
    }

    // 4) Fallback: unique CBME topicTitle match (e.g. "Pectoral region", "Cubital fossa")
    if (q.length >= 4) {
      const topicMap = new Map();
      sComps.forEach((c) => {
        const tn = Number(c.topicNum);
        if (!topicMap.has(tn)) topicMap.set(tn, { num: tn, title: c.topicTitle, norm: norm(c.topicTitle) });
      });
      const topics = Array.from(topicMap.values());
      const exactT = topics.filter((t) => t.norm === q);
      const tHit = exactT.length === 1
        ? exactT[0]
        : (q.length >= 5 ? (() => { const m = topics.filter((t) => t.norm.includes(q)); return m.length === 1 ? m[0] : null; })() : null);
      if (tHit) {
        const matched = sComps.filter((c) => Number(c.topicNum) === tHit.num).sort((a, b) => compareCompCode(a.code, b.code));
        if (matched.length) {
          return { chapter: tHit.title, topicNums: [tHit.num], comps: matched, isSingleTopic: true };
        }
      }
    }
    return null;
  }

  /** Determine which PYQ chapters have actually been taught in class (>=5 taught codes for large AN regions, >=1 for PY/BC & small chapters). */
  function getTaughtPyqChapterSet(subj, schedIdx) {
    const map = CBME_TO_PYQ_CHAPTERS[subj];
    if (!map) return new Set();
    const majorCounts = {};
    const taughtCodes = new Set();
    Object.entries(schedIdx?.map || {}).forEach(([code, info]) => {
      if (!code.startsWith(subj)) return;
      if (info.status !== "taught" && info.status !== "today") return;
      taughtCodes.add(code);
      const m = code.match(/^[A-Z]+(\d+)\./);
      if (!m) return;
      const maj = Number(m[1]);
      majorCounts[maj] = (majorCounts[maj] || 0) + 1;
    });
    const taught = new Set();
    Object.entries(map).forEach(([chName, majors]) => {
      if (subj === "BC" && chName === "Heme Metabolism & Jaundice") {
        if (taughtCodes.has("BC5.8") || taughtCodes.has("BC5.9")) taught.add(chName);
        return;
      }
      if (subj === "BC" && chName === "Acid-Base Balance") {
        if (taughtCodes.has("BC9.3")) taught.add(chName);
        return;
      }
      const totalHits = majors.reduce((a, m) => a + (majorCounts[m] || 0), 0);
      if (subj === "AN") {
        // Need >= 5 taught codes in large AN regions (prevents 1 Diaphragm cross-ref AN47.13/14, 52.5 from unlocking all Abdomen!)
        if (chName === "Professional Attitudes" ? totalHits >= 1 : totalHits >= 5) taught.add(chName);
      } else {
        if (totalHits >= 1) taught.add(chName);
      }
    });
    return taught;
  }

  /** Match PYQ topics strictly within the competency's own chapter region first (never leaks Lower Limb into Skin Histology!). */
  function findRelatedPyqs(comp, pyqsBySubj) {
    const data = pyqsBySubj[comp.subject];
    if (!data) return [];
    const ownChap = chapterForCompetency(comp);
    const stop = new Set(["describe", "discuss", "explain", "enumerate", "identify", "demonstrate", "define", "classify", "list", "state", "various", "structure", "function", "functions", "clinical", "applied", "anatomical", "physiological", "biochemical", "with", "their", "from", "into", "between", "about", "under", "basis", "note", "notes", "role", "types", "parts", "human", "body", "normal", "mechanism", "process"]);
    const raw = `${comp.topicTitle} ${comp.description}`.toLowerCase();
    const tokens = Array.from(new Set(raw.replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length >= 4 && !stop.has(w))));
    if (!tokens.length) return [];

    const scoreChapters = (chapters) => {
      const out = [];
      chapters.forEach((ch) => {
        ch.topics.forEach((t) => {
          const hay = `${ch.chapter} ${t.topic}`.toLowerCase();
          let hits = 0;
          tokens.forEach((tok) => {
            if (hay.includes(tok)) hits += tok.length >= 7 ? 2 : 1;
          });
          if (hits >= 2 || (ownChap && ch.chapter === ownChap && hits >= 1)) {
            out.push({ chapter: ch.chapter, topic: t, hits, key: makePyqKey(comp.subject, ch.chapter, t.topic) });
          }
        });
      });
      out.sort((a, b) => (b.hits !== a.hits ? b.hits - a.hits : b.topic.count - a.topic.count));
      return out.slice(0, 6);
    };

    if (ownChap) {
      const scoped = data.chapters.filter((ch) => ch.chapter === ownChap);
      const res = scoreChapters(scoped);
      if (res.length) return res;
    }
    return scoreChapters(data.chapters);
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

  /** Level-based spaced-repetition interval in days (3d → 7d → 14d → 30d; tightened on PASS RISK). */
  function recallIntervalDays(level, isUrgentSubj) {
    if (level <= 0) return 0;
    if (level === 1) return 3;
    if (level === 2) return isUrgentSubj ? 5 : 7;
    if (level === 3) return isUrgentSubj ? 10 : 14;
    return isUrgentSubj ? 21 : 30;
  }

  function pyqRecallIntervalDays(level, isUrgentSubj) {
    if (level <= 0) return 0;
    if (level === 1) return 3;
    if (level === 2) return isUrgentSubj ? 5 : 7;
    return isUrgentSubj ? 10 : 14;
  }

  function priorityGrade(score) {
    const s = Math.round(Number(score) || 0);
    if (s >= 150) return { grade: "SSS", gradeLabel: "Do first · Exam today/tomorrow", gradeCls: "grade-sss" };
    if (s >= 130) return { grade: "SS", gradeLabel: "Urgent · Exam 2–3d or Critical task", gradeCls: "grade-ss" };
    if (s >= 112) return { grade: "S", gradeLabel: "High risk · Exam ≤7d or Pass-risk weak area", gradeCls: "grade-s" };
    if (s >= 98) return { grade: "A", gradeLabel: "High · Weak area, High custom, or Exam ≤14d", gradeCls: "grade-a" };
    if (s >= 88) return { grade: "B", gradeLabel: "Important · Core backlog or 1W ahead", gradeCls: "grade-b" };
    if (s >= 80) return { grade: "C", gradeLabel: "Standard · Taught backlog or HOT PYQ", gradeCls: "grade-c" };
    if (s >= 73) return { grade: "D", gradeLabel: "Routine · Spaced revision or Normal task", gradeCls: "grade-d" };
    return { grade: "E", gradeLabel: "Optional · Extra practice", gradeCls: "grade-e" };
  }

  /** Build a balanced daily checklist: keep SSS/SS emergencies at top,
   *  then diversify across subjects (AN/PY/BC) and task categories so you always have options. */
  function diversifyDailyTodos(activeTodos, cap) {
    const limit = Math.max(1, Number(cap) || 10);
    if (activeTodos.length <= 1) return activeTodos.slice(0, limit);

    const pinned = activeTodos.filter((t) => t.priority >= 130);
    const pool = activeTodos.filter((t) => t.priority < 130).slice();

    const picked = pinned.slice(0, limit);
    if (picked.length >= limit || !pool.length) return picked;

    const subjCounts = {};
    const catCounts = {};
    picked.forEach((t) => {
      subjCounts[t.subject] = (subjCounts[t.subject] || 0) + 1;
      catCounts[t.category] = (catCounts[t.category] || 0) + 1;
    });

    // Pass 1: guarantee at least 1 task from each available subject (highest-ranked per subject)
    const availSubjs = SUBJECTS.filter((s) => pool.some((t) => t.subject === s) && !subjCounts[s]);
    // Order missing subjects by their highest-priority available item
    availSubjs.sort((a, b) => {
      const pa = pool.find((t) => t.subject === a)?.priority || 0;
      const pb = pool.find((t) => t.subject === b)?.priority || 0;
      return pb - pa;
    });
    for (const s of availSubjs) {
      if (picked.length >= limit) break;
      const idx = pool.findIndex((t) => t.subject === s);
      if (idx >= 0) {
        const [item] = pool.splice(idx, 1);
        picked.push(item);
        subjCounts[item.subject] = (subjCounts[item.subject] || 0) + 1;
        catCounts[item.category] = (catCounts[item.category] || 0) + 1;
      }
    }

    // Pass 2: greedily pick next best item with diversity bonus across subjects & categories
    while (picked.length < limit && pool.length) {
      const last = picked[picked.length - 1];
      let bestIdx = 0;
      let bestEff = -Infinity;
      for (let i = 0; i < pool.length; i++) {
        const cand = pool[i];
        const sCnt = subjCounts[cand.subject] || 0;
        const cCnt = catCounts[cand.category] || 0;
        let eff = cand.priority;
        eff -= sCnt * 9; // spread across AN / PY / BC
        eff -= cCnt * 7; // spread across WEAKNESS / PYQ / BACKLOG / REVISION / AHEAD
        if (last && cand.subject === last.subject) eff -= 12; // avoid consecutive same subject
        if (last && cand.category === last.category) eff -= 10; // avoid consecutive same kind
        if (eff > bestEff) {
          bestEff = eff;
          bestIdx = i;
        }
      }
      const [chosen] = pool.splice(bestIdx, 1);
      picked.push(chosen);
      subjCounts[chosen.subject] = (subjCounts[chosen.subject] || 0) + 1;
      catCounts[chosen.category] = (catCounts[chosen.category] || 0) + 1;
    }

    // Keep pinned SSS/SS strictly first; show diverse mix in descending grade order (interleaved smoothly)
    const head = picked.filter((t) => t.priority >= 130);
    const tail = picked.filter((t) => t.priority < 130);
    return [...head, ...tail];
  }

  function addDaysISO(iso, deltaDays) {
    const dt = new Date(iso + "T00:00:00");
    dt.setDate(dt.getDate() + deltaDays);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
  }

  /** Build a day-by-day Vacation -> Next Sessional Sprint Plan ending 1 day before the target exam. */
  function buildSprintPlan(data, state, refDate, schedIdx, subjectStats, aheadRadar) {
    const calBlocks = (data.calendar && Array.isArray(data.calendar.blocks)) ? data.calendar.blocks : [];
    const exams = (state.exams || [])
      .filter((e) => e.date > refDate)
      .sort((a, b) => a.date.localeCompare(b.date));
    const targetExam =
      exams.find((e) => e.type === "Sessional" && daysBetween(refDate, e.date) <= 90) ||
      exams.find((e) => daysBetween(refDate, e.date) <= 90) ||
      null;
    const endDate = targetExam ? addDaysISO(targetExam.date, -1) : addDaysISO(refDate, 13);
    const totalDays = Math.max(1, Math.min(35, daysBetween(refDate, endDate) + 1));

    // Pool: unfinished Block 1 taught backlog (Core first) + weak HOT PYQs + 1W ahead projected items
    const comps = data.competencies.competencies;
    const backlogPool = comps
      .filter((c) => {
        const si = schedIdx.map[c.code];
        return si && (si.status === "taught" || si.status === "today") && ((state.mastery[c.code]?.level) || 0) <= 1;
      })
      .sort((a, b) => {
        const ra = subjectStats[a.subject]?.readiness ?? 50;
        const rb = subjectStats[b.subject]?.readiness ?? 50;
        if (a.core !== b.core) return a.core ? -1 : 1;
        return ra - rb;
      });

    const aheadPool = (aheadRadar?.items || [])
      .filter((x) => x.level < 2 && !backlogPool.some((b) => b.code === x.comp.code))
      .map((x) => x.comp);

    const taughtOnly = state.profile.taughtScopeOnly !== false;
    const hotPool = [];
    SUBJECTS.forEach((subj) => {
      const taughtChaps = taughtOnly ? getTaughtPyqChapterSet(subj, schedIdx) : null;
      (data.pyqs[subj]?.chapters || []).forEach((ch) => {
        if (taughtChaps && taughtChaps.size > 0 && !taughtChaps.has(ch.chapter)) return;
        ch.topics.forEach((t) => {
          if (t.tier !== "HOT") return;
          const key = makePyqKey(subj, ch.chapter, t.topic);
          if (((state.pyqStatus[key]?.level) || 0) >= 2) return;
          hotPool.push({ subj, chapter: ch.chapter, topic: t, key });
        });
      });
    });
    hotPool.sort((a, b) => b.topic.count - a.topic.count);

    // Build day slots & reserve the final 3 days (when >= 6 days left) for Revision & Mocks
    const mockDays = totalDays >= 6 ? 3 : totalDays >= 3 ? 1 : 0;
    const prepDays = Math.max(1, totalDays - mockDays);
    const days = [];
    for (let i = 0; i < totalDays; i++) {
      const date = addDaysISO(refDate, i);
      const isVac = calBlocks.some((b) => (b.kind === "VACATION" || b.kind === "STUDY_HOLIDAY") && date >= b.from && date <= b.to);
      const isMock = i >= prepDays;
      days.push({
        date,
        phase: isMock ? "MOCK / REV" : isVac ? "VACATION" : "CLASS + PREP",
        phaseCls: isMock ? "badge-danger" : isVac ? "badge-warn" : "badge-accent",
        weight: isMock ? 0 : isVac ? 1.5 : 1.0,
        comps: [],
        pyqs: [],
        mockNote: isMock
          ? (i === totalDays - 3 ? "AN Mock + Diagrams / Relations" : i === totalDays - 2 ? "PY Mock + Flowcharts / Curves" : "BC Mock + Pathways & Final Pass")
          : "",
      });
    }

    // Distribute backlog + ahead competencies weighted across vacation (1.5x) vs class days (1.0x)
    const studyComps = [...backlogPool.slice(0, 60), ...aheadPool.slice(0, 12)];
    const wSum = days.reduce((a, d) => a + d.weight, 0) || 1;
    let cIdx = 0;
    let pIdx = 0;
    days.forEach((d, i) => {
      if (d.weight === 0) return;
      const share = Math.round((d.weight / wSum) * studyComps.length);
      const count = i === prepDays - 1 ? Math.max(0, studyComps.length - cIdx) : Math.max(0, Math.min(8, share));
      d.comps = studyComps.slice(cIdx, cIdx + count);
      cIdx += d.comps.length;
      const pqCount = d.phase === "VACATION" ? 2 : 1;
      if (pIdx < hotPool.length) {
        d.pyqs = hotPool.slice(pIdx, pIdx + pqCount);
        pIdx += d.pyqs.length;
      }
    });

    return {
      targetName: targetExam ? targetExam.name : "Upcoming Revision Sprint",
      targetDate: targetExam ? targetExam.date : endDate,
      daysUntil: targetExam ? daysBetween(refDate, targetExam.date) : totalDays,
      totalDays,
      prepDays,
      mockDays,
      totalBacklogQueued: studyComps.length,
      totalHotQueued: Math.min(hotPool.length, pIdx),
      overflowBacklog: Math.max(0, backlogPool.length - 60),
      days,
    };
  }

  /** Analyze a single upcoming exam: smart hybrid matching (topics, codes, ranges & keywords). */
  function analyzeExam(exam, data, state, refDate, schedIdx, subjectStats) {
    const subj = exam.subject || "AN";
    const daysLeft = daysBetween(refDate, exam.date);
    const sComps = data.competencies.competencies.filter((c) => c.subject === subj);
    const allValidCodes = sComps.map((c) => c.code);
    const validCodeSet = new Set(allValidCodes);
    const anyValidSet = new Set(data.competencies.competencies.map((c) => c.code));

    // Combine codes from codesText, name, and notes (normalizes BC 15.1 == BC15.1, expands ranges)
    const combinedCodeInput = [exam.codesText || "", exam.name || "", exam.notes || ""].join(" , ");
    const parsedCodesList = parseCodesFromText(combinedCodeInput, allValidCodes);
    const parsedCodes = new Set(parsedCodesList.filter((c) => validCodeSet.has(c)));
    const unmatchedCodes = parsedCodesList.filter((c) => !anyValidSet.has(c));

    // Explicit CBME topic checkboxes
    const topicSet = new Set((exam.topicNums || []).map(Number));

    // Plain-text topic keywords from codesText (highest signal), name, and notes
    const directKw = extractTopicKeywords(exam.codesText || "");
    const titleKw = extractTopicKeywords(exam.name || "");
    const noteKw = extractTopicKeywords(exam.notes || "");
    const userKeywords = Array.from(new Set([...directKw, ...titleKw, ...noteKw]));

    // Match CBME competencies via ALL signals combined
    const matchedMap = new Map();
    const matchReasons = [];
    if (topicSet.size > 0) matchReasons.push(`${topicSet.size} topic(s)`);
    if (parsedCodes.size > 0) matchReasons.push(`${parsedCodes.size} code(s)`);

    sComps.forEach((c) => {
      if (topicSet.has(c.topicNum) || parsedCodes.has(c.code)) {
        matchedMap.set(c.code, c);
      }
    });

    // Keyword match against CBME topicTitle & description when user typed topic names
    let kwCompHits = 0;
    if (userKeywords.length > 0) {
      // Score matches: require >= 1 hit on topicTitle OR >= 2 hits across topicTitle + description
      sComps.forEach((c) => {
        if (matchedMap.has(c.code)) return;
        const titleHay = c.topicTitle.toLowerCase();
        const descHay = c.description.toLowerCase();
        let titleHits = 0;
        let descHits = 0;
        directKw.forEach((k) => {
          if (titleHay.includes(k)) titleHits += 2;
          else if (descHay.includes(k)) descHits += 1;
        });
        [...titleKw, ...noteKw].forEach((k) => {
          if (titleHay.includes(k)) titleHits += 1;
          else if (descHay.includes(k)) descHits += 1;
        });
        if (titleHits >= 1 || descHits >= 2 || (directKw.length > 0 && descHits >= 1)) {
          matchedMap.set(c.code, c);
          kwCompHits++;
        }
      });
      if (kwCompHits > 0) {
        const preview = (directKw.length ? directKw : userKeywords).slice(0, 3).join(", ");
        matchReasons.push(`keywords: "${preview}"`);
      }
    }

    let matchedComps = Array.from(matchedMap.values());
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

    // Match PYQ topics: explicit chapters + direct user keywords + competency topic keywords
    const pyqData = data.pyqs[subj];
    const chosenChaps = new Set(exam.pyqChapters || []);
    if (chosenChaps.size > 0) matchReasons.push(`${chosenChaps.size} PYQ chapter(s)`);
    const mustReadPyqs = [];
    const seenPyqKey = new Set();

    if (pyqData) {
      if (chosenChaps.size > 0) {
        pyqData.chapters.forEach((ch) => {
          if (!chosenChaps.has(ch.chapter)) return;
          ch.topics.forEach((t) => {
            const key = makePyqKey(subj, ch.chapter, t.topic);
            seenPyqKey.add(key);
            const lv = state.pyqStatus[key]?.level || 0;
            mustReadPyqs.push({ chapter: ch.chapter, topic: t, key, level: lv, score: (t.tier === "HOT" ? 30 : t.tier === "WARM" ? 15 : 5) + t.count * 4 + (3 - lv) * 5 + (t.type.includes("LAQ") ? 4 : 0) });
          });
        });
      }
      // Also match PYQs using direct typed keywords (even if chapters aren't checked)
      if (userKeywords.length > 0 && chosenChaps.size === 0) {
        pyqData.chapters.forEach((ch) => {
          ch.topics.forEach((t) => {
            const hay = `${ch.chapter} ${t.topic}`.toLowerCase();
            let hits = 0;
            userKeywords.forEach((k) => { if (hay.includes(k)) hits += directKw.includes(k) ? 2 : 1; });
            if (hits >= 2 || (hits >= 1 && (directKw.length > 0 || t.tier === "HOT"))) {
              const key = makePyqKey(subj, ch.chapter, t.topic);
              if (!seenPyqKey.has(key)) {
                seenPyqKey.add(key);
                const lv = state.pyqStatus[key]?.level || 0;
                mustReadPyqs.push({ chapter: ch.chapter, topic: t, key, level: lv, score: (t.tier === "HOT" ? 32 : t.tier === "WARM" ? 17 : 6) + t.count * 4 + (3 - lv) * 5 + hits * 4 });
              }
            }
          });
        });
      }
      // Fill with matched-competency topic titles if still empty or no explicit chapters chosen
      const taughtOnlyEx = state.profile.taughtScopeOnly !== false;
      const taughtChapsEx = taughtOnlyEx ? getTaughtPyqChapterSet(subj, schedIdx) : null;
      if (chosenChaps.size === 0 && matchedComps.length > 0 && mustReadPyqs.length < 4) {
        const kwSet = new Set();
        const stop = new Set(["general", "anatomy", "physiology", "biochemistry", "upper", "lower", "human", "system", "tract", "basic", "introduction", "applied", "clinical", "features", "concepts", "principles", "topic"]);
        matchedComps.forEach((c) => {
          c.topicTitle.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).forEach((w) => {
            if (w.length >= 4 && !stop.has(w)) kwSet.add(w);
          });
        });
        const kws = Array.from(kwSet);
        pyqData.chapters.forEach((ch) => {
          if (taughtChapsEx && taughtChapsEx.size > 0 && !taughtChapsEx.has(ch.chapter)) return;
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

    const matchSummary = matchReasons.length
      ? `Matched via ${matchReasons.join(" + ")} · ${matchedComps.length} CBME · ${mustReadPyqs.length} PYQ topic(s)`
      : scopeNote;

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

    const isAutoScoped = matchReasons.length === 0;
    const matchedCodeSet = new Set(matchedComps.map((c) => c.code));
    const matchedPyqKeySet = new Set(mustReadPyqs.map((p) => p.key));

    return {
      exam,
      daysLeft,
      scopeNote,
      matchSummary,
      isAutoScoped,
      matchedCodeSet,
      matchedPyqKeySet,
      unmatchedCodes,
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

  /** Compact human-friendly test label for subtle To-Do chips (e.g. "1st Sessional · 25d"). */
  function shortExamLabel(name) {
    let s = String(name || "").trim();
    if (!s) return "Test";
    // Trim redundant subject suffix on official calendar exams since the subject badge sits beside it
    if (/^University Exam\b/i.test(s)) return "Univ Exam";
    const mSess = s.match(/^(\d+(?:st|nd|rd|th)\s+Sessional)\s*[—–\-:]\s*(.+)$/i);
    if (mSess) {
      if (/practical/i.test(mSess[2])) return `${mSess[1]} Prac`;
      return mSess[1];
    }
    s = s.replace(/\s*[—–\-]\s*(Anatomy|Physiology|Biochemistry)\s*(Theory)?\s*(\(.*\))?$/i, "").trim();
    if (s.length > 22) s = s.slice(0, 21).trimEnd() + "…";
    return s;
  }

  /** Find the soonest upcoming exam/test that covers this task (explicit exam matches win over auto-scoped). */
  function findNextExamForTask(task, examAnalyses, compMap) {
    if (!task || !Array.isArray(examAnalyses) || !examAnalyses.length) return null;
    const upcoming = examAnalyses.filter((ea) => ea && ea.daysLeft >= 0);
    if (!upcoming.length) return null;

    const toInfo = (ea) => ({
      id: ea.exam.id,
      name: ea.exam.name,
      shortName: shortExamLabel(ea.exam.name),
      date: ea.exam.date,
      daysLeft: ea.daysLeft,
      type: ea.exam.type || "Test",
      isAutoScoped: !!ea.isAutoScoped,
    });

    // Direct match when task was emitted by an exam
    if (task.examId) {
      const exact = upcoming.find((ea) => ea.exam.id === task.examId);
      if (exact) return toInfo(exact);
    }

    const subj = task.subject || (task.targetCode ? task.targetCode.slice(0, 2) : "");
    const targetComp = task.targetCode && compMap ? compMap[task.targetCode] : null;
    const isTaskPrac = !!(targetComp && isPracticalCompetency(targetComp)) || /practical|ospe|osce|viva|doap|histolog/i.test(`${task.kind || ""} ${task.title || ""}`);

    const matchesExam = (ea, allowFallbackText) => {
      const exSubj = ea.exam.subject || "AN";
      const isPracCombo = isPracticalType(ea.exam.type) && /\b(AN\s*\/\s*PY\s*\/\s*BC|practicals?)\b/i.test(ea.exam.name || "");
      // Avoid labeling pure theory items as coming in a Practical-only exam
      if (ea.isAutoScoped && isPracticalType(ea.exam.type) && !isTaskPrac) return false;
      if (exSubj !== subj && !(isPracCombo && isTaskPrac)) return false;

      if (task.targetCode && ea.matchedCodeSet && ea.matchedCodeSet.has(task.targetCode)) return true;
      if (task.pyqKey && ea.matchedPyqKeySet && ea.matchedPyqKeySet.has(task.pyqKey)) return true;

      // For PYQs in an auto-scoped exam (e.g. Block 1 Sessional), also check if the PYQ's chapter maps to a matched competency topic
      if (task.pyqKey && ea.isAutoScoped && ea.matchedCodeSet && compMap) {
        const pyqChap = String(task.pyqKey).split("::")[1] || "";
        const topicNums = CBME_TO_PYQ_CHAPTERS[subj]?.[pyqChap] || [];
        if (topicNums.length) {
          for (const cd of ea.matchedCodeSet) {
            const cc = compMap[cd];
            if (cc && topicNums.includes(cc.topicNum)) return true;
          }
        }
      }

      if (allowFallbackText && !task.targetCode && !task.pyqKey) {
        const txt = `${task.title || ""} ${task.filterText || ""}`.trim();
        const kws = extractTopicKeywords(txt);
        if (kws.length > 0) {
          const exHay = `${ea.exam.name || ""} ${ea.exam.codesText || ""} ${ea.exam.notes || ""}`.toLowerCase();
          if (kws.some((k) => exHay.includes(k))) return true;
          if (ea.matchedCodeSet && compMap) {
            for (const cd of ea.matchedCodeSet) {
              const cc = compMap[cd];
              if (cc && kws.some((k) => `${cc.topicTitle} ${cc.description}`.toLowerCase().includes(k))) {
                return true;
              }
            }
          }
        }
      }
      return false;
    };

    // Pass 1: soonest explicitly-scoped exam matching this task
    for (const ea of upcoming) {
      if (!ea.isAutoScoped && matchesExam(ea, true)) return toInfo(ea);
    }
    // Pass 2: soonest auto-scoped exam (e.g. official Block 1 Sessional) covering this task
    for (const ea of upcoming) {
      if (ea.isAutoScoped && matchesExam(ea, true)) return toInfo(ea);
    }
    return null;
  }

  /** Normalize text for forgiving search (ordinals, punctuation, extra spaces). */
  function normalizeSearchText(str) {
    return String(str || "")
      .toLowerCase()
      .replace(/[–—\-\/,;:()[\]{}]+/g, " ")
      .replace(/\b1st\b/g, "first")
      .replace(/\b2nd\b/g, "second")
      .replace(/\b3rd\b/g, "third")
      .replace(/\b4th\b/g, "fourth")
      .replace(/\b5th\b/g, "fifth")
      .replace(/\b6th\b/g, "sixth")
      .replace(/\b7th\b/g, "seventh")
      .replace(/\b8th\b/g, "eighth")
      .replace(/\bfertilisation\b/g, "fertilization")
      .replace(/\bhaem/g, "hem")
      .replace(/\bfoet/g, "fet")
      .replace(/\s+/g, " ")
      .trim();
  }

  // CBME 2024 vs standard textbook Embryology week aliases so "1st/2nd/3rd week of development" all work!
  const TODO_SEARCH_ALIASES = [
    {
      pattern: /\bfirst week\b/,
      exclusive: true,
      terms: ["cleavage", "blastocyst", "morula", "implantation", "fertilization", "gametogenesis", "spermatogenesis", "oogenesis", "trophoblast", "an77.3", "an77.4", "an78.1", "an78.2", "an78.3"],
    },
    {
      pattern: /\bsecond week\b/,
      exclusive: true,
      terms: ["second week", "bilaminar", "prochordal", "extra embryonic", "decidual", "trophoblast", "implantation", "abortion", "an78"],
    },
    {
      pattern: /\b(third|fourth|fifth|sixth|seventh|eighth) week\b/,
      exclusive: true,
      terms: ["third to eighth", "primitive streak", "gastrulation", "notochord", "neurulation", "neural tube", "somite", "somites", "intra embryonic", "trilaminar", "teratogen", "an79"],
    },
    {
      pattern: /\bweek of development\b/,
      terms: ["second week", "third to eighth", "an78", "an79"],
    },
  ];

  const TODO_SEARCH_STOP = new Set(["of", "the", "in", "on", "to", "for", "and", "or", "a", "an", "with", "from", "by", "at"]);

  /** Build a normalized haystack string for a To-Do task or competency item. */
  function buildTodoHaystack(task, compMap) {
    const comp = task.targetCode && compMap ? compMap[task.targetCode] : null;
    const raw = [
      task.title || "",
      task.reason || "",
      task.kind || "",
      task.targetCode || "",
      task.pyqQuery || "",
      task.pyqKey || "",
      comp ? `${comp.topicTitle} ${comp.description}` : "",
    ].join(" ");
    const norm = normalizeSearchText(raw);
    const compactCode = raw.toLowerCase().replace(/\b(an|py|bc)\s+(\d)/g, "$1$2");
    return { norm, compactCode };
  }

  /** Smart search matcher for To-Do lists (supports ordinals, CBME codes, and embryology week aliases). */
  function matchTodoQuery(task, query, compMap) {
    const rawQ = String(query || "").trim().toLowerCase();
    if (!rawQ) return true;
    const { norm, compactCode } = buildTodoHaystack(task, compMap);
    const normQ = normalizeSearchText(rawQ);
    const compactQ = rawQ.replace(/\b(an|py|bc)\s+(\d)/g, "$1$2");

    // 1) Direct normalized or compact code substring match
    if (norm.includes(normQ) || compactCode.includes(compactQ)) return true;

    // 2) Embryology week alias expansion (e.g. "1st week of development" -> AN77.4, AN78.1-3, Blastocyst, etc.)
    // When a specific ordinal week matches (exclusive: true), return immediately so it never pulls in the wrong week!
    for (const alias of TODO_SEARCH_ALIASES) {
      if (alias.pattern.test(normQ)) {
        const hit = alias.terms.some((term) => norm.includes(term) || compactCode.includes(term));
        if (alias.exclusive) return hit;
        if (hit) return true;
      }
    }

    // 3) Check if query contains a specific week/ordinal plus non-filler words (handled by alias above);
    // otherwise require all meaningful tokens to match (prefix-friendly for plurals/stems).
    const tokens = normQ.split(" ").filter((t) => t.length >= 2 && !TODO_SEARCH_STOP.has(t));
    if (!tokens.length) return false;
    return tokens.every((tok) => norm.includes(tok) || compactCode.includes(tok));
  }

  /** Search full CBME 2024 syllabus for competencies not already in the active subject queue (e.g. unscheduled AN79). */
  function searchSyllabusTodos(data, state, subj, query, excludeTargetCodes, schedIdx, examAnalyses) {
    const q = String(query || "").trim();
    if (q.length < 2 || !data?.competencies?.competencies) return [];
    const exclude = excludeTargetCodes instanceof Set ? excludeTargetCodes : new Set(excludeTargetCodes || []);
    const comps = data.competencies.competencies;
    const compMap = {};
    comps.forEach((c) => { compMap[c.code] = c; });

    const out = [];
    comps.forEach((c) => {
      if (subj && subj !== "MIX" && c.subject !== subj) return;
      if (exclude.has(c.code)) return;
      const si = schedIdx?.map?.[c.code];
      const lv = (state.mastery?.[c.code]?.level) || 0;
      const kind = si
        ? (si.status === "upcoming" ? "UPCOMING CLASS" : lv >= 2 ? `MASTERED L${lv}` : "TAUGHT")
        : "CBME SYLLABUS · UNSCHED";
      const item = {
        id: `syl_${c.code}`,
        priority: 40 + (c.core ? 5 : 0) + (si ? 4 : 0),
        ...priorityGrade(40 + (c.core ? 5 : 0) + (si ? 4 : 0)),
        category: "SYLLABUS",
        isSyllabusMatch: true,
        kind,
        kindCls: si?.status === "upcoming" ? "badge-accent" : lv >= 2 ? "badge-ok" : "badge-cold",
        subject: c.subject,
        title: `${c.code} · ${c.topicTitle}`,
        reason: `${c.description.slice(0, 125)}${c.description.length > 125 ? "…" : ""}${si?.lastDate ? ` (Last class ${si.lastDate})` : " (Not tagged in class schedule PDF)"}`,
        actionTab: "competencies",
        actionLabel: "Study",
        targetCode: c.code,
        done: false,
      };
      if (matchTodoQuery(item, q, compMap)) {
        item.nextExamInfo = findNextExamForTask(item, examAnalyses, compMap);
        out.push(item);
      }
    });

    out.sort((a, b) => {
      const ca = a.targetCode || "", cb = b.targetCode || "";
      const na = ca.match(/\d+/g) || [0, 0], nb = cb.match(/\d+/g) || [0, 0];
      return (Number(na[0]) - Number(nb[0])) || (Number(na[1] || 0) - Number(nb[1] || 0));
    });
    return out;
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

    const taughtOnly = state.profile.taughtScopeOnly !== false;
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
      // Vacation projection: stay STRICTLY inside active taught topic majors (never jump into untaught Lower Limb/Sole/Abdomen!)
      aheadSource = "projected";
      SUBJECTS.forEach((subj) => {
        const sComps = comps.filter((c) => c.subject === subj);
        const activeMajors = new Set();
        sComps.forEach((c) => {
          const si = schedIdx.map[c.code];
          if (si && (si.status === "taught" || si.status === "today")) activeMajors.add(c.topicNum);
        });
        const quota = subj === "AN" ? 5 : subj === "PY" ? 4 : 3;
        // Pick remaining un-mastered (L0-L1) competencies inside already-started majors first (Core prioritized)
        const inActive = sComps.filter((c) => activeMajors.has(c.topicNum) && ((state.mastery[c.code]?.level) || 0) < 2);
        inActive.sort((a, b) => (a.core === b.core ? b.topicNum - a.topicNum : a.core ? -1 : 1));
        const finalPicks = inActive.length ? inActive.slice(0, quota) : [];
        // Only step to next sequential code if all started majors are done AND user turned off taughtScopeOnly
        if (!finalPicks.length && !taughtOnly) {
          let maxIdx = -1;
          sComps.forEach((c, i) => {
            const si = schedIdx.map[c.code];
            if (si && (si.status === "taught" || si.status === "today") && i > maxIdx) maxIdx = i;
          });
          sComps.slice(maxIdx + 1, maxIdx + 1 + quota).forEach((c) => finalPicks.push(c));
        }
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

    // Always include EVERY urgent exam due within <= 14 days (no 3-exam cap!),
    // plus up to 3 soonest exams in the 15-45 day window.
    const examsWithWork = examAnalyses.filter((ea) => ea.daysLeft >= 0 && ea.daysLeft <= 45 && (ea.coreGaps.length || ea.mustReadPyqs.length));
    const urgentExams = examsWithWork.filter((ea) => ea.daysLeft <= 14);
    const laterExams = examsWithWork.filter((ea) => ea.daysLeft > 14).slice(0, 3);
    [...urgentExams, ...laterExams].forEach((ea) => {
        const base = examUrgencyBase(ea.daysLeft);
        const dayTag = ea.daysLeft === 0 ? "TODAY" : ea.daysLeft === 1 ? "TOMORROW" : `IN ${ea.daysLeft}D`;
        const pyqTake = ea.daysLeft <= 3 ? 2 : 1;
        ea.mustReadPyqs.slice(0, pyqTake).forEach((top, idx) => {
          queue.push({
            id: `ex_pyq_${ea.exam.id}_${top.key}`,
            priority: base + 8 - idx * 3 + (top.topic.tier === "HOT" ? 6 : 0),
            category: "EXAM",
            examId: ea.exam.id,
            kind: `EXAM ${dayTag} · ${top.topic.tier} ${top.topic.count}×`,
            kindCls: ea.daysLeft <= 3 ? "badge-danger" : "badge-hot",
            subject: ea.exam.subject,
            title: `${ea.exam.name}: ${top.topic.topic}`,
            reason: `Readiness ${Math.round(ea.readiness)}% (est. ${ea.estBand}). Pace: ${ea.compsPerDay} CBME + ${ea.hotPerDay} HOT PYQ/day.`,
            actionTab: "exam",
            actionLabel: "PYQ",
            pyqKey: top.key,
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
            examId: ea.exam.id,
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
    // Break the infinite loop: once checked off into revLadder, let 3d->7d->14d->30d control when it returns!
    // Cap at P128 (Grade S) so actual exams in 0-3d (SSS/SS) always stay above past FA tags.
    weakTags.slice(0, 4).forEach((wt) => {
      const wtId = `wt_${wt.subject}_${wt.tag}`;
      if (state.revLadder && state.revLadder[wtId] && state.revLadder[wtId].level >= 1) {
        return; // already studied & tracked in 3d->7d->14d->30d revision ladder (or graduated at L4)
      }
      const riskBoost = subjectStats[wt.subject]?.passRisk ? 14 : 0;
      const rawPrio = 95 + (70 - wt.avg) + riskBoost + (isVacation ? 6 : 0);
      queue.push({
        id: wtId,
        priority: Math.min(128, rawPrio),
        category: "WEAKNESS",
        kind: subjectStats[wt.subject]?.passRisk ? "WEAK · PASS RISK" : "WEAK MARKS",
        kindCls: "badge-danger",
        subject: wt.subject,
        title: `Fix weak area: ${wt.tag}`,
        reason: `Averaged ${wt.avg}% across ${wt.count} logged assessment${wt.count > 1 ? "s" : ""}. Check off after studying — it will return automatically on the 3d→7d→14d→30d schedule (no new FA needed).`,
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

    // 3d. High-yield HOT PYQ blind spots (strictly scoped to chapters actually taught in class!)
    const hotCandidates = [];
    const taughtChaptersBySubj = {};
    SUBJECTS.forEach((subj) => {
      const taughtChaps = taughtOnly ? getTaughtPyqChapterSet(subj, schedIdx) : null;
      taughtChaptersBySubj[subj] = taughtChaps ? Array.from(taughtChaps) : null;
      const subjWeakBoost = Math.max(0, 75 - subjectStats[subj].readiness) * 0.25;
      (pyqs[subj]?.chapters || []).forEach((ch) => {
        if (taughtChaps && taughtChaps.size > 0 && !taughtChaps.has(ch.chapter)) return;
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
        pyqKey: h.key,
        pyqSubj: h.subj,
        pyqQuery: h.topic.topic,
      });
    });

    // 4. Smart spaced-repetition revisions (3d → 7d → 14d → 30d across CBME, PYQs & weak/custom items)
    const dueRevisions = Object.entries(state.mastery)
      .filter(([_, v]) => v.level >= 1 && v.revisedAt)
      .map(([code, v]) => {
        const subj = code.slice(0, 2);
        const urgentSubj = !!(subjectStats[subj]?.passRisk);
        const interval = recallIntervalDays(v.level, urgentSubj);
        const age = daysBetween(v.revisedAt, refDate);
        return { code, age, level: v.level, interval, overdue: age - interval, ratio: age / Math.max(1, interval) };
      })
      .filter((r) => r.age >= r.interval)
      .sort((a, b) => b.ratio - a.ratio || b.overdue - a.overdue)
      .slice(0, 8);

    dueRevisions.slice(0, 3).forEach((r) => {
      const comp = comps.find((c) => c.code === r.code);
      if (!comp) return;
      const nextLv = Math.min(4, r.level + 1);
      queue.push({
        id: `rev_${r.code}`,
        priority: 82 + Math.min(20, Math.round(r.ratio * 6)) + (isVacation ? 4 : 0),
        category: "REVISION",
        kind: `REV DUE · L${r.level}→L${nextLv} (${r.age}D/${r.interval}D)`,
        kindCls: r.ratio >= 2 ? "badge-warn" : "badge-accent",
        subject: comp.subject,
        title: `Revise ${r.code} · ${comp.topicTitle}`,
        reason: `Due after ${r.interval}d (${MASTERY_LABELS[r.level]}). Mark done to advance automatically to L${nextLv}.`,
        actionTab: "competencies",
        actionLabel: "Revise",
        targetCode: r.code,
      });
    });

    // 4b. Due PYQ revisions (Read -> 3d -> Written -> 7d -> Ready -> 14d)
    const duePyqRevisions = Object.entries(state.pyqStatus || {})
      .filter(([_, v]) => v && v.level >= 1 && v.practicedAt)
      .map(([key, v]) => {
        const parts = key.split("::");
        const subj = parts[0] || "PY";
        const chap = parts[1] || "";
        const topName = parts.slice(2).join("::") || key;
        const urgentSubj = !!(subjectStats[subj]?.passRisk);
        const interval = pyqRecallIntervalDays(v.level, urgentSubj);
        const age = daysBetween(v.practicedAt, refDate);
        return { key, subj, chap, topName, age, level: v.level, interval, overdue: age - interval, ratio: age / Math.max(1, interval) };
      })
      .filter((r) => r.age >= r.interval)
      .sort((a, b) => b.ratio - a.ratio || b.overdue - a.overdue)
      .slice(0, 6);

    duePyqRevisions.slice(0, 2).forEach((r) => {
      const nextLv = Math.min(3, r.level + 1);
      queue.push({
        id: `rev_pyq_${r.key}`,
        priority: 81 + Math.min(18, Math.round(r.ratio * 6)) + (isVacation ? 4 : 0),
        category: "REVISION",
        kind: `REV PYQ · L${r.level}→L${nextLv} (${r.age}D/${r.interval}D)`,
        kindCls: r.ratio >= 2 ? "badge-warn" : "badge-hot",
        subject: r.subj,
        title: `Revise PYQ: ${r.topName} (${r.chap})`,
        reason: `Due after ${r.interval}d (${PYQ_LABELS[r.level]}). Mark done to advance automatically to ${PYQ_LABELS[nextLv]}.`,
        actionTab: "exam",
        actionLabel: "PYQ",
        pyqKey: r.key,
        pyqSubj: r.subj,
        pyqQuery: r.topName,
      });
    });

    // 4c. Due weak-area & custom-task revisions (revLadder: L1=3d -> L2=7d -> L3=14d -> L4=30d)
    const dueLadderRevisions = Object.entries(state.revLadder || {})
      .filter(([_, v]) => v && v.level >= 1 && v.level < 4 && v.revisedAt)
      .map(([lid, v]) => {
        const subj = v.subject || "PY";
        const urgentSubj = !!(subjectStats[subj]?.passRisk);
        const interval = recallIntervalDays(v.level, urgentSubj);
        const age = daysBetween(v.revisedAt, refDate);
        return { lid, ...v, age, interval, overdue: age - interval, ratio: age / Math.max(1, interval) };
      })
      .filter((r) => r.age >= r.interval)
      .sort((a, b) => b.ratio - a.ratio || b.overdue - a.overdue)
      .slice(0, 6);

    dueLadderRevisions.slice(0, 2).forEach((r) => {
      const nextLv = Math.min(4, r.level + 1);
      const isWeakRisk = !!(r.filterText && subjectStats[r.subject]?.passRisk);
      queue.push({
        id: `rev_item_${r.lid}`,
        ladderId: r.lid,
        isRevItem: true,
        priority: Math.min(125, 80 + Math.min(18, Math.round(r.ratio * 6)) + (isVacation ? 4 : 0) + (isWeakRisk ? 22 : 0)),
        category: r.filterText ? "WEAKNESS" : "REVISION",
        kind: `REV DUE · L${r.level}→L${nextLv} (${r.age}D/${r.interval}D)`,
        kindCls: r.ratio >= 2 ? "badge-warn" : "badge-accent",
        subject: r.subject || "PY",
        title: `Revise: ${r.title}`,
        reason: `Due after ${r.interval}d (${MASTERY_LABELS[r.level]}). Mark done to advance automatically to L${nextLv}.`,
        actionTab: r.filterText ? "marks" : "dashboard",
        actionLabel: r.filterText ? "Marks" : "Task",
        filterText: r.filterText || "",
        baseKind: r.kind || "TASK",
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

    // Daily check-offs & snooze integration (keeps completed items visible even after mastery updates!)
    const dayDoneMap = (state.todoDone && state.todoDone[refDate]) || {};
    const snoozeMap = (state.todoSnooze && typeof state.todoSnooze === "object") ? state.todoSnooze : {};
    const activeTodos = [];
    const completedToday = [];
    const snoozedTodos = [];
    const matchedDoneIds = new Set();
    const matchedSnoozeIds = new Set();

    const getSnoozeUntil = (rec) => (typeof rec === "string" ? rec : (rec?.until || ""));

    dedupQueue.forEach((item) => {
      const pScore = Math.round(item.priority);
      const gr = priorityGrade(pScore);
      const enriched = { ...item, priority: pScore, ...gr };
      const rec = dayDoneMap[item.id];
      const snzRec = snoozeMap[item.id];
      const snzUntil = getSnoozeUntil(snzRec);
      if (rec && rec.done) {
        matchedDoneIds.add(item.id);
        completedToday.push({ ...enriched, done: true, doneAt: rec.doneAt || "" });
      } else if (!item.isCustom && snzUntil && snzUntil > refDate) {
        matchedSnoozeIds.add(item.id);
        snoozedTodos.push({
          ...enriched,
          until: snzUntil,
          daysUntil: daysBetween(refDate, snzUntil),
          snoozed: true,
        });
      } else {
        activeTodos.push({ ...enriched, done: false });
      }
    });

    // Include any snoozed auto-task not currently in dedupQueue (still waiting to return)
    Object.entries(snoozeMap).forEach(([id, snzRec]) => {
      if (matchedSnoozeIds.has(id)) return;
      const until = getSnoozeUntil(snzRec);
      if (!until || until <= refDate) return;
      snoozedTodos.push({
        id,
        isCustom: false,
        title: (typeof snzRec === "object" && snzRec?.title) ? snzRec.title : id,
        subject: (typeof snzRec === "object" && snzRec?.subject) ? snzRec.subject : "PY",
        kind: (typeof snzRec === "object" && snzRec?.kind) ? snzRec.kind : "SNOOZED",
        until,
        daysUntil: daysBetween(refDate, until),
        snoozed: true,
      });
    });

    // Include custom tasks pushed to a future date (e.g., snoozed custom tasks)
    (state.customTodos || [])
      .filter((t) => !t.done && t.date > refDate)
      .forEach((t) => {
        snoozedTodos.push({
          id: t.id,
          isCustom: true,
          title: t.title,
          subject: t.subject || "PY",
          kind: `CUSTOM · ${t.priority}`,
          until: t.date,
          daysUntil: daysBetween(refDate, t.date),
          snoozed: true,
        });
      });

    snoozedTodos.sort((a, b) => a.until.localeCompare(b.until));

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
        targetCode: rec.targetCode || "",
        pyqKey: rec.pyqKey || "",
        pyqSubj: rec.pyqSubj || "",
        pyqQuery: rec.pyqQuery || "",
        filterText: rec.filterText || "",
        ladderId: rec.ladderId || "",
        autoRev: rec.autoRev || null,
        done: true,
        doneAt: rec.doneAt || "",
        priority: 0,
      });
    });

    const dailyTodos = diversifyDailyTodos(activeTodos, dailyCap);
    const totalToday = dailyTodos.length + completedToday.length;
    const doneToday = completedToday.length;

    // Full per-subject priority queues (AN / PY / BC) — includes ALL taught backlog & HOT PYQs
    // so the user can focus on one subject and see every pending task in priority order.
    const subjectQueues = { AN: [], PY: [], BC: [] };
    SUBJECTS.forEach((subj) => {
      const seenSubjIds = new Set();
      const seenSubjTargets = new Set();
      const pushUnique = (item) => {
        if (!item || seenSubjIds.has(item.id)) return;
        const tk = item.targetCode ? `comp:${item.targetCode}` : item.pyqKey ? `pyq:${item.pyqKey}` : "";
        if (tk && seenSubjTargets.has(tk)) return;
        const rec = dayDoneMap[item.id];
        if (rec && rec.done) return;
        const snzUntil = getSnoozeUntil(snoozeMap[item.id]);
        if (!item.isCustom && snzUntil && snzUntil > refDate) return;
        seenSubjIds.add(item.id);
        if (tk) seenSubjTargets.add(tk);
        const pScore = Math.round(item.priority);
        subjectQueues[subj].push({ ...item, priority: pScore, ...priorityGrade(pScore), done: false });
      };

      // 1) Everything already ranked in activeTodos for this subject
      activeTodos.filter((t) => t.subject === subj).forEach(pushUnique);

      // 2) ALL remaining taught backlog for this subject (Core first, most recent first)
      backlog.filter((c) => c.subject === subj).forEach((c) => {
        const si = schedIdx.map[c.code];
        const lv = (state.mastery[c.code]?.level) || 0;
        const isLowSubj = subjectStats[c.subject].marks.pct !== null && subjectStats[c.subject].marks.pct < 55;
        pushUnique({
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

      // 3) ALL remaining unmastered HOT PYQs (scoped to class-covered chapters if enabled)
      hotCandidates.filter((h) => h.subj === subj).forEach((h) => {
        pushUnique({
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
          pyqKey: h.key,
          pyqSubj: h.subj,
          pyqQuery: h.topic.topic,
        });
      });

      // 4) ALL remaining due CBME / PYQ / ladder revisions for this subject
      dueRevisions.filter((r) => r.code.startsWith(subj)).forEach((r) => {
        const comp = comps.find((c) => c.code === r.code);
        if (!comp) return;
        const nextLv = Math.min(4, r.level + 1);
        pushUnique({
          id: `rev_${r.code}`,
          priority: 82 + Math.min(20, Math.round(r.ratio * 6)) + (isVacation ? 4 : 0),
          category: "REVISION",
          kind: `REV DUE · L${r.level}→L${nextLv} (${r.age}D/${r.interval}D)`,
          kindCls: r.ratio >= 2 ? "badge-warn" : "badge-accent",
          subject: comp.subject,
          title: `Revise ${r.code} · ${comp.topicTitle}`,
          reason: `Due after ${r.interval}d (${MASTERY_LABELS[r.level]}). Mark done to advance automatically to L${nextLv}.`,
          actionTab: "competencies",
          actionLabel: "Revise",
          targetCode: r.code,
        });
      });

      subjectQueues[subj].sort((a, b) => b.priority - a.priority);
    });

    // Annotate all To-Do items with the soonest upcoming test covering them
    const compMap = {};
    comps.forEach((c) => { compMap[c.code] = c; });
    const attachNextExam = (item) => {
      if (item && !item.nextExamInfo) {
        item.nextExamInfo = findNextExamForTask(item, examAnalyses, compMap);
      }
      return item;
    };
    dedupQueue.forEach(attachNextExam);
    dailyTodos.forEach(attachNextExam);
    completedToday.forEach(attachNextExam);
    snoozedTodos.forEach(attachNextExam);
    SUBJECTS.forEach((subj) => subjectQueues[subj].forEach(attachNextExam));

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
      snoozedCount: snoozedTodos.length,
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

    const sprintPlan = buildSprintPlan(data, state, refDate, schedIdx, subjectStats, aheadRadar);
    const heatmap = buildHeatmapData(state, refDate, 12);

    return {
      refDate,
      batch,
      isVacation,
      vmPref,
      calendarStatus,
      taughtOnly,
      taughtChaptersBySubj,
      aheadRadar,
      sprintPlan,
      heatmap,
      priorityReason,
      overallScore,
      overallTier,
      overallMarks,
      subjectStats,
      schedIdx,
      weakTags,
      queue: dedupQueue.slice(0, 12),
      dailyTodos,
      subjectQueues,
      completedToday,
      snoozedTodos,
      todoSummary,
      backlogCount: backlog.length,
      upcomingSessions: upcomingSessions.slice(0, 12),
      recentTaught: recentTaught.slice(0, 10),
      dueRevisions,
      duePyqRevisions,
      dueLadderRevisions,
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
    isPracticalCompetency,
    isHistologyCompetency,
    buildHeatmapData,
    buildICS,
    daysBetween,
    addDaysISO,
    priorityGrade,
    recallIntervalDays,
    pyqRecallIntervalDays,
    extractBatchText,
    parseCodesFromText,
    makePyqKey,
    makeSessionKey,
    findRelatedPyqs,
    getTaughtPyqChapterSet,
    chapterForCompetency,
    findCompetenciesForChapter,
    shortExamLabel,
    findNextExamForTask,
    matchTodoQuery,
    searchSyllabusTodos,
    CBME_TO_PYQ_CHAPTERS,
    analyzeExam,
    evaluate,
  };
})(window);
