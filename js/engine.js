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

  /** CBME-PDF-grounded histology / microanatomy detector (checks description first to avoid mixed umbrella titles like AN43). */
  function isHistologyCompetency(c) {
    const desc = String(c?.description || "").toLowerCase();
    const title = String(c?.topicTitle || "").toLowerCase();
    if (/\b(histolog\w*|microscop\w*|microanatom\w*|slide|slides|spotter\w*|stain\w*|ultrastructur\w*)\b/.test(desc)) return true;
    const isMixedUmbrella = /\b(joints|radiography|surface marking|embryology)\b/.test(title);
    if (!isMixedUmbrella && /\b(histolog\w*|integumentary|blood vessels|glands & lymphoid|epithelium|connective tissue|muscle histology|nervous tissue histology)\b/.test(title)) {
      return true;
    }
    return false;
  }

  /** CBME-PDF-grounded embryology / development detector (checks description first to avoid mixed umbrella titles like AN43). */
  function isEmbryologyCompetency(c) {
    const desc = String(c?.description || "").toLowerCase();
    const title = String(c?.topicTitle || "").toLowerCase();
    if (/\b(embryolog\w*|develop\w*|fetal|foetal|placenta\w*|zygote|blastocyst|gastrul\w*|somite\w*|teratogen\w*|pharyngeal\s+arch\w*|branchial\w*|primitive\s+streak|congenital|anomal\w*|twinning|twins|prenatal|amniocentesis|chorion\w*|umbilical|notochord|neural\s+tube|bilaminar|trilaminar|fertiliz\w*|fertilis\w*|gametogen\w*|spermatogen\w*|oogen\w*|atrial\s+septal|ventricular\s+septal)\b/.test(desc)) {
      return true;
    }
    const isMixedUmbrella = /\b(joints|radiography|surface marking|histology)\b/.test(title);
    if (!isMixedUmbrella && /\b(introduction to embryology|gametogenesis|second week|3rd to 8th week|fetal membranes|prenatal diagnosis)\b/.test(title)) {
      return true;
    }
    return false;
  }

  /** Standard medical/English word-boundary term variants (no topic hardcoding). */
  function expandMedTokenVariants(word) {
    const w = String(word || "").toLowerCase().trim();
    if (!w) return [];
    const out = new Set([w]);
    // Plurals: -ies <-> -y
    if (w.length >= 5 && w.endsWith("ies")) out.add(w.slice(0, -3) + "y");
    else if (w.length >= 4 && w.endsWith("y") && !/[aeiou]y$/.test(w)) out.add(w.slice(0, -1) + "ies");
    // Plurals: -ches/-shes/-xes/-sses/-zes -> strip -es (fixes "arches" -> "arch", NOT "arche"!)
    if (w.length >= 5 && /(ch|sh|x|ss|z)es$/.test(w)) out.add(w.slice(0, -2));
    else if (w.length >= 4 && /(ch|sh|x|ss|z)$/.test(w)) out.add(w + "es");
    // Generic trailing -s plural
    if (w.length >= 4 && w.endsWith("s") && !/(ss|us|is|es)$/.test(w)) out.add(w.slice(0, -1));
    else if (w.length >= 4 && !/(s|x|z|ch|sh|y)$/.test(w)) out.add(w + "s");
    // Latin neuter -on <-> -a (e.g. ganglion <-> ganglia, mitochondrion <-> mitochondria)
    if (w.length >= 6 && w.endsWith("on")) out.add(w.slice(0, -2) + "a");
    else if (w.length >= 5 && w.endsWith("ia") && w !== "fascia" && w !== "media" && w !== "tibia" && w !== "hernia") {
      out.add(w.slice(0, -1) + "on");
    }
    // Standard derivational suffixes: -tic <-> -sis (diagnostic <-> diagnosis), -um <-> -al (septum <-> septal)
    if (w.length >= 7 && w.endsWith("stic")) out.add(w.slice(0, -3) + "is");
    else if (w.length >= 7 && w.endsWith("tic")) out.add(w.slice(0, -3) + "sis");
    else if (w.length >= 7 && w.endsWith("sis")) out.add(w.slice(0, -2) + "tic");
    if (w.length >= 6 && w.endsWith("um")) out.add(w.slice(0, -2) + "al");
    else if (w.length >= 6 && w.endsWith("al") && !/(normal|general|internal|external|cranial|clinical|canal|portal|renal|spinal|branchial)$/.test(w)) {
      out.add(w.slice(0, -2) + "um");
    }
    // Common British/American spellings in CBME PDF
    if (w.includes("foet")) out.add(w.replace(/foet/g, "fet"));
    else if (w.includes("fet")) out.add(w.replace(/fet/g, "foet"));
    if (w.includes("haem")) out.add(w.replace(/haem/g, "hem"));
    if (w.includes("fertilis")) out.add(w.replace(/fertilis/g, "fertiliz"));
    return Array.from(out);
  }

  function hasWordMatch(hayLower, word) {
    const vars = expandMedTokenVariants(word);
    for (const v of vars) {
      const esc = v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp(`\\b${esc}\\b`, "i").test(hayLower)) return true;
    }
    return false;
  }

  function hasPhraseMatch(hayLower, tokens) {
    if (!tokens.length) return false;
    const pat = tokens
      .map((t) => {
        const alts = expandMedTokenVariants(t).map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
        return `(?:${alts.join("|")})`;
      })
      .join("\\s+");
    return new RegExp(`\\b${pat}\\b`, "i").test(hayLower);
  }

  const SYLLABUS_FILLER_STOP = new Set([
    "exam", "test", "tests", "sessional", "first", "second", "third", "fourth", "final", "mock", "internal",
    "theory", "practical", "practicals", "viva", "voce", "ospe", "doap", "epad", "paper", "part", "block",
    "batch", "unit", "chapter", "topic", "topics", "syllabus", "notes", "focus", "based", "questions",
    "question", "mcqs", "mcq", "saqs", "saq", "laqs", "laq", "marks", "mark", "clinical", "cases", "case",
    "official", "mtmc", "academic", "calendar", "auto", "scoped", "taught", "competencies", "until", "refine",
    "general", "basic", "introduction", "applied", "features", "feature", "concepts", "principles", "anatomy",
    "physiology", "biochemistry", "medicine", "community", "with", "from", "into", "about", "that", "this",
    "your", "only", "days", "mins", "hour", "hours", "week", "date", "time", "revision", "and", "the", "for",
    "are", "all", "not", "but", "has", "have", "will", "you", "can", "of", "in", "on", "to", "or", "by", "as",
    "micro", "macro", "gross", "stage", "stages", "thick", "thin", "large", "small", "major", "minor",
    "function", "functions", "type", "types", "derivative", "derivatives", "anomaly", "anomalies",
    "development", "structure", "structures", "system", "part", "region", "slide", "slides", "spotter",
    "spotters", "basis", "normal", "overview", "process", "regulation", "disorder", "disorders", "disease",
    "diseases", "metabolism", "metabolic", "chemistry", "histology", "microanatomy", "embryology",
    "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec",
    "january", "february", "march", "april", "june", "july", "august", "september", "october", "november", "december",
    "2026", "2027", "mbbs", "cbme", "phase", "year",
  ]);

  function detectModalityCue(rawClause) {
    const t = String(rawClause || "").toLowerCase();
    if (/\b(micro\s*anatomy|microanatom\w*|histolog\w*|slides?|spotters?|microscop\w*)\b/.test(t)) return "HISTO";
    if (/\b(embryolog\w*|development\w*|derivatives?|fetal|foetal|placenta\w*|prenatal|twinning|twins|primitive\s+streak|congenital|anomal\w*|septal|septum|branchial|pharyngeal\s+arch\w*)\b/.test(t)) return "EMBRYO";
    if (/\b(gross\s*anatomy|dissection|surface\s+marking|osteology|radiograph\w*)\b/.test(t)) return "GROSS";
    return null;
  }

  /** Split free-text syllabus into modality-tagged clauses (carrying section header modality across comma lists). */
  function parseSyllabusClauses(text) {
    const cleaned = String(text || "")
      .replace(/[–—]/g, "-")
      .replace(/\b(AN|PY|BC)\s*[:\-_]?\s*\d+\.\d+(?:\s*(?:[-,&/]|and|to)\s*(?:(?:AN|PY|BC)\s*)?(?:\d+\.)?\d+)*/gi, " ");
    const rawParts = cleaned.split(/[,;\n]+|\.(?=\s|$)|(?=\b\d+\.\s+[A-Za-z])/).map((s) => s.trim()).filter(Boolean);
    const clauses = [];
    let activeModality = null;

    rawParts.forEach((raw) => {
      const stripped = raw.replace(/^\d+\.\s*/, "").trim();
      if (!stripped) return;
      const cue = detectModalityCue(stripped);
      if (cue) activeModality = cue;
      const modality = cue || activeModality;

      // Strip leading modality heading prefixes like "Micro anatomy of -", "Stages of development of", "Derivative of"
      const body = stripped
        .replace(/^\s*(micro\s*anatomy|microanatomy|histology|embryology|gross\s*anatomy|stages?\s+of\s+development|development|derivatives?)\s*(of\s*)?[-:]?\s*/i, "")
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .trim();

      const allWords = body.split(/\s+/).filter((w) => w.length >= 3 && !/^\d+$/.test(w));
      const tokens = allWords.filter((w) => !SYLLABUS_FILLER_STOP.has(w));
      if (!tokens.length) return;
      // Head noun is usually the last meaningful token (e.g. "thick skin" -> "skin", "pharyngeal arches" -> "arches")
      clauses.push({
        raw: stripped,
        modality,
        tokens,
        head: tokens[tokens.length - 1],
      });
    });
    return clauses;
  }

  /** Match free-text syllabus clauses against CBME PDF competencies with modality gates, word boundaries & IDF weighting. */
  function matchSyllabusTextToComps(rawText, sComps) {
    const clauses = parseSyllabusClauses(rawText);
    if (!clauses.length || !Array.isArray(sComps) || !sComps.length) return { matched: [], clauses };

    // Build live IDF table across the subject's CBME competencies (no hardcoded weights!)
    const N = sComps.length;
    const compTexts = sComps.map((c) => {
      const desc = String(c.description || "").toLowerCase();
      const title = String(c.topicTitle || "").toLowerCase();
      return {
        c,
        desc,
        title,
        full: `${title} ${desc}`,
        isHisto: isHistologyCompetency(c),
        isEmbryo: isEmbryologyCompetency(c),
      };
    });

    const idfCache = new Map();
    const getIdf = (tok) => {
      if (idfCache.has(tok)) return idfCache.get(tok);
      let df = 0;
      for (const ct of compTexts) {
        if (hasWordMatch(ct.full, tok)) df++;
      }
      const idf = Math.log((N + 1) / (df + 1));
      idfCache.set(tok, idf);
      return idf;
    };

    const matchedMap = new Map();
    clauses.forEach((cl) => {
      // Strictly gate pool by official CBME PDF modality when clause carries one
      const pool = compTexts.filter((ct) => {
        if (cl.modality === "HISTO") return ct.isHisto;
        if (cl.modality === "EMBRYO") return ct.isEmbryo;
        if (cl.modality === "GROSS") return !ct.isHisto && !ct.isEmbryo;
        return true;
      });
      if (!pool.length) return;

      const isSingle = cl.tokens.length === 1;
      const scored = [];
      pool.forEach((ct) => {
        // When modality is strict (HISTO/EMBRYO), skip mixed umbrella titles (e.g. AN43) while keeping pure section titles (e.g. Prenatal Diagnosis)
        const isMixedTitle = /\b(joints|radiography|surface marking)\b/.test(ct.title);
        const hay = (cl.modality === "HISTO" || cl.modality === "EMBRYO")
          ? (isMixedTitle ? ct.desc : ct.full)
          : ct.full;
        const phraseHit = !isSingle && hasPhraseMatch(hay, cl.tokens);
        const matchedToks = cl.tokens.filter((t) => hasWordMatch(hay, t));
        if (!matchedToks.length) return;

        const headHit = hasWordMatch(hay, cl.head);
        const idfSum = matchedToks.reduce((a, t) => a + getIdf(t), 0);
        const maxIdf = Math.max(...matchedToks.map(getIdf));

        let accept = false;
        if (phraseHit) {
          accept = true;
        } else if (isSingle) {
          // Single-term clause: require word-boundary match (already modality-gated if HISTO/EMBRYO/GROSS)
          accept = true;
        } else if (matchedToks.length >= 2) {
          accept = true;
        } else if (cl.modality && headHit && maxIdf >= 2.2) {
          // Modality-gated clause where modifier was generic/implicit (e.g. "large artery" -> "artery", "sympathetic ganglion" -> "ganglia")
          accept = true;
        } else if (!cl.modality && headHit && maxIdf >= 4.0) {
          // Unqualified rare medical noun (prevents generic "arch" from pulling "arches of the foot"!)
          accept = true;
        }

        if (accept) {
          scored.push({
            c: ct.c,
            score: (phraseHit ? 10 : 0) + matchedToks.length * 3 + idfSum + (headHit ? 1.5 : 0),
          });
        }
      });

      // If exact phrase hits exist for this clause, prefer them (avoid adding weaker partial noise)
      if (scored.length) {
        const topScore = Math.max(...scored.map((x) => x.score));
        scored
          .filter((x) => x.score >= topScore * 0.55 || x.score >= 8)
          .forEach((x) => matchedMap.set(x.c.code, x.c));
      }
    });

    return { matched: Array.from(matchedMap.values()), clauses };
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
      "metabolism", "metabolic", "chemistry", "structure", "structures", "function", "functions",
      "regulation", "disorder", "disorders", "disease", "diseases", "overview", "normal", "process",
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
      // Light stem for common suffixes (plural / -ology / -ches -> -ch)
      if (w.length >= 6 && w.endsWith("ology")) expanded.add(w.slice(0, -5));
      else if (w.length >= 5 && w.endsWith("ies")) expanded.add(w.slice(0, -3) + "y");
      else if (w.length >= 5 && /(ch|sh|x|ss|z)es$/.test(w)) expanded.add(w.slice(0, -2));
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

  /** Level-based spaced-repetition interval in days (3d → 7d → 14d → 30d; steady, no pass-risk tightening). */
  function recallIntervalDays(level) {
    if (level <= 0) return 0;
    if (level === 1) return 3;
    if (level === 2) return 7;
    if (level === 3) return 14;
    return 30;
  }

  function pyqRecallIntervalDays(level) {
    if (level <= 0) return 0;
    if (level === 1) return 3;
    if (level === 2) return 7;
    return 14;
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

  /** Build an ever-calculating, deadline-aware 90-day multi-exam Sprint Plan covering ALL upcoming exams in the next 3 months. */
  function buildSprintPlan(data, state, refDate, schedIdx, subjectStats, aheadRadar, examAnalyses, backlog, hotCandidates, dueRevisions, duePyqRevisions) {
    const HORIZON_MAX = 90;
    const calBlocks = (data.calendar && Array.isArray(data.calendar.blocks)) ? data.calendar.blocks : [];
    const paceMode = state.profile.sprintPace || "auto";
    const scopeMode = state.profile.sprintScope || "all";
    const coreHotOnly = scopeMode === "core_hot";
    const comps = data.competencies.competencies;
    const compMap = {};
    comps.forEach((c) => { compMap[c.code] = c; });

    // Schedule map by date for Sunday / holiday / teaching-day capacity detection
    const schedByDate = {};
    (data.schedule || []).forEach((d) => { schedByDate[d.date] = d; });

    const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const weekdayOf = (iso) => WEEKDAYS[new Date(iso + "T00:00:00").getDay()];
    const isSundayISO = (iso) => new Date(iso + "T00:00:00").getDay() === 0;
    const isVacDate = (iso) => calBlocks.some((b) => (b.kind === "VACATION" || b.kind === "STUDY_HOLIDAY") && iso >= b.from && iso <= b.to);
    const isSchedHoliday = (iso) => {
      const sd = schedByDate[iso];
      if (!sd || !sd.sessions || !sd.sessions.length) return false;
      return sd.sessions.every((s) => s.type === "HOLIDAY" || s.subject === "OTHER");
    };

    // 1. Collect ALL upcoming exams in the next 90 days (including today = daysLeft 0)
    const sprintExamLabel = (ex) => {
      const base = shortExamLabel(ex.name);
      if (/\b(AN|PY|BC|CM|Prac)\b/i.test(base)) return base;
      return `${base} ${ex.subject || ""}`.trim();
    };

    const isAutoPracMatch = (ea) => !!(ea.isPracticalExam && ea.isAutoScoped);

    const activeExamAnalyses = (Array.isArray(examAnalyses) ? examAnalyses : [])
      .filter((ea) => ea && ea.daysLeft >= 0 && ea.daysLeft < HORIZON_MAX)
      .sort((a, b) => a.exam.date.localeCompare(b.exam.date) || (a.exam.subject || "").localeCompare(b.exam.subject || ""));

    const hasExams = activeExamAnalyses.length > 0;
    const lastExamDate = hasExams ? activeExamAnalyses[activeExamAnalyses.length - 1].exam.date : addDaysISO(refDate, 29);
    const horizonDays = hasExams
      ? Math.min(HORIZON_MAX, Math.max(14, daysBetween(refDate, lastExamDate) + 1))
      : 30;

    // 2. Group nearby exams into waves (gap <= 3 days between consecutive exam dates)
    const waves = [];
    activeExamAnalyses.forEach((ea) => {
      const prevWave = waves[waves.length - 1];
      if (prevWave && daysBetween(prevWave.endDate, ea.exam.date) <= 3) {
        prevWave.exams.push(ea);
        if (ea.exam.date > prevWave.endDate) prevWave.endDate = ea.exam.date;
        if (!prevWave.subjects.includes(ea.exam.subject)) prevWave.subjects.push(ea.exam.subject);
      } else {
        waves.push({
          id: `wave_${waves.length + 1}`,
          index: waves.length + 1,
          startDate: ea.exam.date,
          endDate: ea.exam.date,
          subjects: [ea.exam.subject],
          exams: [ea],
          hasMajor: false,
          mockDays: 0,
          mockStartDate: ea.exam.date,
          label: "",
        });
      }
    });
    const examWaveMap = {};
    waves.forEach((w) => {
      w.hasMajor = w.exams.some((ea) => /sessional|university|model|final|prelim/i.test(`${ea.exam.type || ""} ${ea.exam.name || ""}`));
      const daysUntilWave = daysBetween(refDate, w.startDate);
      if (daysUntilWave <= 1) w.mockDays = 0;
      else if (w.hasMajor) w.mockDays = daysUntilWave >= 10 ? 3 : daysUntilWave >= 6 ? 2 : 1;
      else w.mockDays = daysUntilWave >= 4 ? 1 : 0;

      // Ensure wave mock buffer never collides backward into an earlier wave's exam date
      const prevWave = waves[w.index - 2];
      if (prevWave && w.mockDays > 0) {
        const gapAfterPrev = Math.max(0, daysBetween(prevWave.endDate, w.startDate) - 1);
        w.mockDays = Math.min(w.mockDays, gapAfterPrev);
      }
      w.mockStartDate = w.mockDays > 0 ? addDaysISO(w.startDate, -w.mockDays) : w.startDate;
      w.label = w.exams.length === 1
        ? sprintExamLabel(w.exams[0].exam)
        : (() => {
            const m = String(w.exams[0].exam.name || "").match(/^(\d+(?:st|nd|rd|th)\s+Sessional)/i);
            return m ? `${m[1]} Wave (${w.exams.length})` : `Exam Wave ${w.index} (${w.exams.length})`;
          })();
      w.exams.forEach((ea) => { examWaveMap[ea.exam.id] = w; });
    });

    // 3. Build calendar day slots across the full horizon
    const examsByDate = {};
    activeExamAnalyses.forEach((ea) => {
      if (!examsByDate[ea.exam.date]) examsByDate[ea.exam.date] = [];
      examsByDate[ea.exam.date].push(ea);
    });
    const mockDateInfo = {};
    const pivotDateInfo = {};
    waves.forEach((w) => {
      // Reserve mock/eve days strictly before wave.startDate
      for (let m = w.mockDays; m >= 1; m--) {
        const md = addDaysISO(w.startDate, -m);
        if (md < refDate || examsByDate[md]) continue;
        const revIdx = w.mockDays - m; // 0..mockDays-1
        let note = "";
        if (w.exams.length === 1) {
          const ex = w.exams[0];
          const sName = SUBJ_NAMES[ex.exam.subject] || ex.exam.subject;
          note = ex.isPracticalExam
            ? `${sName} Spotters, Viva & OSPE Drill (${sprintExamLabel(ex.exam)})`
            : `${sName} Mock + High-Yield Diagrams / Flowcharts (${sprintExamLabel(ex.exam)})`;
        } else {
          const subjOrder = w.subjects.filter((s) => SUBJECTS.includes(s));
          const focusSubj = subjOrder.length ? subjOrder[revIdx % subjOrder.length] : "AN";
          const focusHint = focusSubj === "AN" ? "Diagrams, Relations & Spotters" : focusSubj === "PY" ? "Flowcharts, Graphs & Mechanisms" : "Pathways, Cycles & Clinicals";
          note = revIdx === w.mockDays - 1 && w.mockDays >= 2
            ? `${w.label} Final Rapid Pass (${w.subjects.join("/")}) + ${SUBJ_NAMES[focusSubj]} ${focusHint}`
            : `${SUBJ_NAMES[focusSubj]} Mock + ${focusHint} (${w.label})`;
        }
        mockDateInfo[md] = { wave: w, note, subjects: w.subjects.slice() };
      }
      // Mark gap days *inside* a wave (between consecutive exams) as INTER-EXAM PIVOT
      const span = daysBetween(w.startDate, w.endDate);
      for (let o = 1; o < span; o++) {
        const gd = addDaysISO(w.startDate, o);
        if (gd < refDate || examsByDate[gd]) continue;
        const nextEx = w.exams.find((ea) => ea.exam.date > gd);
        if (nextEx) {
          const nextName = String(nextEx.exam.name || "");
          const multiSubjs = SUBJECTS.filter((s) => new RegExp(`(?:^|[^A-Za-z])${s}(?:[^A-Za-z]|$)`, "i").test(nextName));
          const pivotSubjLabel = nextEx.isPracticalExam && multiSubjs.length >= 2 ? multiSubjs.join("/") : nextEx.exam.subject;
          pivotDateInfo[gd] = {
            wave: w,
            nextExam: nextEx,
            subjects: nextEx.isPracticalExam && multiSubjs.length >= 2 ? multiSubjs : [nextEx.exam.subject],
            note: `Pivot → ${sprintExamLabel(nextEx.exam)} (${pivotSubjLabel} ${nextEx.isPracticalExam ? "Spotters / Viva / OSPE" : "HOT PYQs + Quick Diagrams"})`,
          };
        }
      }
    });

    const days = [];
    for (let i = 0; i < horizonDays; i++) {
      const date = addDaysISO(refDate, i);
      const dayExams = examsByDate[date] || [];
      const isExamDay = dayExams.length > 0;
      const mockInfo = !isExamDay ? mockDateInfo[date] : null;
      const pivotInfo = !isExamDay && !mockInfo ? pivotDateInfo[date] : null;
      const isVac = isVacDate(date);
      const isSun = isSundayISO(date);
      const isHol = isSchedHoliday(date);

      let phase = "CLASS + PREP";
      let phaseCls = "badge-accent";
      let dayKind = "CLASS";
      let mult = 1.0;

      if (isExamDay) {
        phase = "EXAM DAY";
        phaseCls = "badge-danger";
        dayKind = "EXAM";
        mult = 0;
      } else if (pivotInfo) {
        phase = "PIVOT";
        phaseCls = "badge-hot";
        dayKind = "PIVOT";
        mult = 0.65;
      } else if (mockInfo) {
        phase = "MOCK / REV";
        phaseCls = "badge-danger";
        dayKind = "MOCK";
        mult = 0.25;
      } else if (isVac) {
        phase = "VACATION";
        phaseCls = "badge-warn";
        dayKind = "VACATION";
        mult = 1.5;
      } else if (isSun || isHol) {
        phase = isHol ? "HOLIDAY" : "SUNDAY";
        phaseCls = "badge-ok";
        dayKind = isHol ? "HOLIDAY" : "SUNDAY";
        mult = 1.25;
      }

      days.push({
        index: i,
        date,
        weekday: weekdayOf(date),
        isToday: date === refDate,
        isVac,
        isSunday: isSun,
        dayKind,
        phase,
        phaseCls,
        mult,
        capacity: 0,
        loadUnits: 0,
        loadPct: 0,
        exams: dayExams.map((ea) => ({
          id: ea.exam.id,
          name: ea.exam.name,
          shortName: shortExamLabel(ea.exam.name),
          subject: ea.exam.subject,
          type: ea.exam.type,
          isPracticalExam: !!ea.isPracticalExam,
          readiness: Math.round(ea.readiness),
        })),
        waveId: isExamDay ? (examWaveMap[dayExams[0].exam.id]?.id || "") : (mockInfo?.wave?.id || pivotInfo?.wave?.id || ""),
        mockNote: mockInfo ? mockInfo.note : (pivotInfo ? pivotInfo.note : ""),
        pivotExamId: pivotInfo ? pivotInfo.nextExam.exam.id : "",
        nextAfterExamNote: isExamDay ? (() => {
          const nextEx = activeExamAnalyses.find((ea) => ea.exam.date > date);
          return nextEx ? `After exam: rest & glance at ${sprintExamLabel(nextEx.exam)} (${nextEx.exam.subject}, in ${daysBetween(date, nextEx.exam.date)}d).` : "";
        })() : "",
        comps: [],
        pyqs: [],
        revs: [],
      });
    }

    // 4. Collect unique work items across ALL upcoming exams in the 90-day horizon
    //    Deduplicate across exams so shared topics get studied ONCE & boost multiple papers!
    const workMap = new Map();
    const addWorkItem = (key, payload, ea, effDeadline) => {
      let existing = workMap.get(key);
      if (!existing) {
        existing = {
          key,
          ...payload,
          examIds: [],
          examLabels: [],
          deadline: ea.exam.date,
          effDeadline,
          isPracticalMatch: !!ea.isPracticalExam && !!payload.isPractical,
        };
        workMap.set(key, existing);
      } else {
        if (effDeadline < existing.effDeadline) existing.effDeadline = effDeadline;
        if (ea.exam.date < existing.deadline) existing.deadline = ea.exam.date;
        if (ea.isPracticalExam && payload.isPractical) existing.isPracticalMatch = true;
        if ((payload.priorityBoost || 0) > (existing.priorityBoost || 0)) existing.priorityBoost = payload.priorityBoost;
      }
      if (!existing.examIds.includes(ea.exam.id)) {
        existing.examIds.push(ea.exam.id);
        existing.examLabels.push(sprintExamLabel(ea.exam));
        // Only count cross-exam leverage when it's NOT a redundant auto-scoped practical mirroring its own theory exam
        if (!isAutoPracMatch(ea)) {
          existing.nonAutoPracExamCount = (existing.nonAutoPracExamCount || 0) + 1;
        }
      }
    };

    if (hasExams) {
      activeExamAnalyses.forEach((ea) => {
        const wave = examWaveMap[ea.exam.id];
        // New learning targets finish strictly before the wave's mock buffer (or before exam day for post-wave pivot practicals)
        let effDeadline = wave ? wave.mockStartDate : ea.exam.date;
        if (ea.isPracticalExam && wave && ea.exam.date > wave.startDate) {
          effDeadline = ea.exam.date;
        }
        if (effDeadline <= refDate) effDeadline = ea.exam.date;

        const sReadiness = subjectStats[ea.exam.subject]?.readiness ?? 50;
        const passRiskBoost = subjectStats[ea.exam.subject]?.passRisk ? 20 : sReadiness < 50 ? 10 : 0;
        let gaps = Array.isArray(ea.sprintGaps) ? ea.sprintGaps : (ea.coreGaps || []);
        let pyqList = Array.isArray(ea.sprintPyqs) ? ea.sprintPyqs : (ea.mustReadPyqs || []);

        // For auto-scoped Practical/Viva exams, focus specifically on Practical/Histology/DOAP competencies.
        // If the exam title explicitly lists multiple subjects (e.g. "Practicals (AN/PY/BC)"), include ALL of them!
        if (isAutoPracMatch(ea)) {
          const exTitle = String(ea.exam.name || "");
          const listedSubjs = SUBJECTS.filter((s) => new RegExp(`(?:^|[^A-Za-z])${s}(?:[^A-Za-z]|$)`, "i").test(exTitle));
          if (listedSubjs.length >= 2) {
            const multiPrac = comps
              .filter((c) => {
                if (!listedSubjs.includes(c.subject)) return false;
                const si = schedIdx?.map?.[c.code];
                if (!si || (si.status !== "taught" && si.status !== "today")) return false;
                const lv = state.mastery[c.code]?.level || 0;
                return lv <= 2 && (isPracticalCompetency(c) || isHistologyCompetency(c));
              })
              .map((c) => ({ comp: c, level: state.mastery[c.code]?.level || 0 }));
            if (multiPrac.length >= 4) {
              gaps = multiPrac;
              pyqList = [];
            }
          } else {
            const pracOnly = gaps.filter((g) => isPracticalCompetency(g.comp) || isHistologyCompetency(g.comp));
            if (pracOnly.length >= 4) {
              gaps = pracOnly;
              pyqList = []; // practicals drill spotters/histology/DOAP, not written theory LAQs
            }
          }
        }
        const hasManyUnstudied = gaps.filter((x) => x.level <= 1).length >= 18;

        gaps.forEach((g) => {
          const c = g.comp;
          const lv = g.level;
          const isPrac = isPracticalCompetency(c) || isHistologyCompetency(c);
          if (coreHotOnly) {
            if (ea.isPracticalExam ? !(isPrac || c.core) : !c.core) return;
            if (lv >= 2) return;
          }
          if (lv >= 2 && hasManyUnstudied) return;
          const units = lv >= 2 ? 0.5 : c.core ? (lv === 0 ? 1.0 : 0.85) : 0.7;
          const roiTier = (c.core && lv <= 1) || (ea.isPracticalExam && isPrac && lv <= 1) ? 0 : lv <= 1 ? 1 : 2;
          const priority = (c.core ? 40 : 16) + (lv === 0 ? 12 : lv === 1 ? 7 : 2) + passRiskBoost + (ea.isPracticalExam && isPrac ? 18 : 0);
          addWorkItem(`comp:${c.code}`, {
            kind: "comp",
            code: c.code,
            subject: c.subject,
            topicTitle: c.topicTitle,
            description: c.description,
            core: !!c.core,
            level: lv,
            isPractical: isPrac,
            roiTier,
            units,
            priority,
            priorityBoost: 0,
            nonAutoPracExamCount: 0,
          }, ea, effDeadline);
        });

        pyqList.forEach((p) => {
          const t = p.topic;
          if (coreHotOnly && t.tier !== "HOT") return;
          if (t.tier === "COLD" && p.level >= 1) return;
          const units = t.tier === "HOT" ? 1.15 : t.tier === "WARM" ? 0.85 : 0.6;
          const roiTier = t.tier === "HOT" ? 0 : t.tier === "WARM" ? 1 : 2;
          const priority = (t.tier === "HOT" ? 48 : t.tier === "WARM" ? 26 : 12) + Math.min(18, t.count * 2.5) + (3 - p.level) * 5 + passRiskBoost + (t.type.includes("LAQ") ? 5 : 0);
          addWorkItem(`pyq:${p.key}`, {
            kind: "pyq",
            pyqKey: p.key,
            subject: ea.exam.subject,
            chapter: p.chapter,
            topic: t,
            level: p.level,
            isPractical: false,
            roiTier,
            units,
            priority,
            priorityBoost: 0,
            nonAutoPracExamCount: 0,
          }, ea, effDeadline);
        });
      });
    } else {
      // Fallback when no exams entered: 30-day catch-up & retention sprint on taught backlog + HOT PYQs
      const fallbackDeadline = addDaysISO(refDate, 29);
      const fakeEa = { exam: { id: "catchup", name: "Revision & Backlog Sprint", date: fallbackDeadline, subject: "AN" }, isPracticalExam: false };
      (backlog || []).slice(0, 60).forEach((c) => {
        if (coreHotOnly && !c.core) return;
        const lv = state.mastery[c.code]?.level || 0;
        addWorkItem(`comp:${c.code}`, {
          kind: "comp",
          code: c.code,
          subject: c.subject,
          topicTitle: c.topicTitle,
          description: c.description,
          core: !!c.core,
          level: lv,
          isPractical: isPracticalCompetency(c) || isHistologyCompetency(c),
          units: c.core ? 1.0 : 0.7,
          priority: (c.core ? 35 : 15) + (lv === 0 ? 10 : 5),
        }, fakeEa, fallbackDeadline);
      });
      (hotCandidates || []).slice(0, 24).forEach((h) => {
        addWorkItem(`pyq:${h.key}`, {
          kind: "pyq",
          pyqKey: h.key,
          subject: h.subj,
          chapter: h.chapter,
          topic: h.topic,
          level: state.pyqStatus[h.key]?.level || 0,
          isPractical: false,
          units: 1.1,
          priority: 44 + Math.min(18, h.topic.count * 2.5),
        }, fakeEa, fallbackDeadline);
      });
    }

    // Add due spaced-repetition items so retention stays locked in
    (dueRevisions || []).slice(0, 12).forEach((r) => {
      if (workMap.has(`comp:${r.code}`)) {
        const it = workMap.get(`comp:${r.code}`);
        it.priority += 16;
        it.isDueRev = true;
        return;
      }
      const c = compMap[r.code];
      if (!c) return;
      if (coreHotOnly && !c.core) return;
      const soonestEx = activeExamAnalyses.find((ea) => ea.exam.subject === c.subject) || activeExamAnalyses[0];
      const deadline = soonestEx ? soonestEx.exam.date : addDaysISO(refDate, 14);
      workMap.set(`rev_comp:${r.code}`, {
        key: `rev_comp:${r.code}`,
        kind: "rev",
        refType: "comp",
        code: c.code,
        subject: c.subject,
        topicTitle: c.topicTitle,
        level: r.level,
        nextLevel: Math.min(4, r.level + 1),
        age: r.age,
        interval: r.interval,
        units: 0.5,
        priority: 36 + Math.min(18, Math.round(r.ratio * 6)),
        examIds: soonestEx ? [soonestEx.exam.id] : [],
        examLabels: soonestEx ? [shortExamLabel(soonestEx.exam.name)] : [],
        deadline,
        effDeadline: addDaysISO(refDate, Math.min(6, Math.max(1, daysBetween(refDate, deadline)))),
      });
    });

    (duePyqRevisions || []).slice(0, 8).forEach((r) => {
      if (workMap.has(`pyq:${r.key}`)) {
        const it = workMap.get(`pyq:${r.key}`);
        it.priority += 14;
        it.isDueRev = true;
        return;
      }
      if (coreHotOnly && r.tier !== "HOT") return;
      const soonestEx = activeExamAnalyses.find((ea) => ea.exam.subject === r.subj) || activeExamAnalyses[0];
      const deadline = soonestEx ? soonestEx.exam.date : addDaysISO(refDate, 14);
      workMap.set(`rev_pyq:${r.key}`, {
        key: `rev_pyq:${r.key}`,
        kind: "rev",
        refType: "pyq",
        pyqKey: r.key,
        subject: r.subj,
        topicTitle: r.topic,
        tier: r.tier,
        count: r.count,
        level: r.level,
        nextLevel: Math.min(3, r.level + 1),
        age: r.age,
        interval: r.interval,
        units: 0.55,
        priority: 34 + Math.min(16, Math.round(r.ratio * 6)),
        examIds: soonestEx ? [soonestEx.exam.id] : [],
        examLabels: soonestEx ? [shortExamLabel(soonestEx.exam.name)] : [],
        deadline,
        effDeadline: addDaysISO(refDate, Math.min(6, Math.max(1, daysBetween(refDate, deadline)))),
      });
    });

    // Multi-exam leverage bonus (shared across 2+ distinct exams -> HUGE ROI!)
    const workItems = Array.from(workMap.values()).map((it) => {
      const trueShared = Math.max(it.nonAutoPracExamCount || 0, it.examIds.length > 1 ? 1 : 0);
      const isCrossExam = (it.nonAutoPracExamCount || 0) > 1;
      return {
        ...it,
        roiTier: typeof it.roiTier === "number" ? it.roiTier : (it.kind === "rev" ? 0 : 1),
        sharedCount: isCrossExam ? it.nonAutoPracExamCount : (it.examIds.length > 1 ? it.examIds.length : trueShared),
        isTrueCrossExam: isCrossExam,
        priority: it.priority + (isCrossExam ? (it.nonAutoPracExamCount - 1) * 20 : 0),
      };
    });

    // 5. Compute sustainable base daily capacity (auto via EDF prefix-max math, or manual pace preset)
    const manualBase = { light: 5.0, balanced: 7.0, intense: 10.0, max: 14.0 };
    let peakRequiredRate = 0;
    let peakRateExamName = "";
    if (hasExams) {
      const uniqueDeadlines = Array.from(new Set(workItems.map((it) => it.effDeadline))).sort();
      uniqueDeadlines.forEach((dl) => {
        const cumUnits = workItems.filter((it) => it.effDeadline <= dl).reduce((a, it) => a + it.units, 0);
        const availMult = days.filter((d) => d.date < dl).reduce((a, d) => a + d.mult, 0);
        const rate = availMult > 0 ? cumUnits / availMult : cumUnits;
        if (rate > peakRequiredRate) {
          peakRequiredRate = rate;
          const ex = activeExamAnalyses.find((ea) => ea.exam.date >= dl) || activeExamAnalyses[0];
          peakRateExamName = ex ? sprintExamLabel(ex.exam) : dl;
        }
      });
    } else {
      const totUnits = workItems.reduce((a, it) => a + it.units, 0);
      const totMult = days.reduce((a, d) => a + d.mult, 0) || 1;
      peakRequiredRate = totUnits / totMult;
    }

    const autoBaseCap = Math.max(5.0, Math.min(12.0, Math.round(peakRequiredRate * 1.08 * 2) / 2));
    const baseDailyCap = manualBase[paceMode] || autoBaseCap;
    days.forEach((d) => {
      d.capacity = d.mult > 0 ? Math.max(d.dayKind === "PIVOT" ? 3.0 : d.dayKind === "MOCK" ? 1.5 : 1.0, Math.round(baseDailyCap * d.mult * 2) / 2) : 0;
    });

    // 6. EDF + ROI Tier + Proportional Multi-Subject & Comp/PYQ Round-Robin Interleaving
    //    Ensures AN, PY, and BC (both competencies and PYQs!) appear steadily across EVERY week
    //    instead of one subject/type hogging Week 1 and starving Biochemistry for days.
    const bucketMap = new Map();
    workItems.forEach((it) => {
      const bk = `${it.effDeadline}::${it.roiTier}`;
      if (!bucketMap.has(bk)) bucketMap.set(bk, []);
      bucketMap.get(bk).push(it);
    });
    const unscheduled = [];
    Array.from(bucketMap.keys()).sort().forEach((bk) => {
      const bucket = bucketMap.get(bk);
      // Group by (subject, kindGroup) where kindGroup is "comp" | "pyq" | "rev"
      const lanes = {};
      bucket.forEach((it) => {
        const kg = it.kind === "pyq" ? "pyq" : it.kind === "rev" ? "rev" : "comp";
        const lk = `${it.subject}::${kg}`;
        if (!lanes[lk]) lanes[lk] = { subject: it.subject, kg, items: [], idx: 0, total: 0 };
        lanes[lk].items.push(it);
      });
      Object.values(lanes).forEach((ln) => {
        ln.items.sort((a, b) => b.priority - a.priority);
        ln.total = ln.items.length;
      });
      const laneList = Object.values(lanes);
      const subjTotals = {};
      laneList.forEach((ln) => { subjTotals[ln.subject] = (subjTotals[ln.subject] || 0) + ln.total; });
      const subjPicked = {};
      let lastSubj = "";
      let lastKg = "";

      while (true) {
        const avail = laneList.filter((ln) => ln.idx < ln.total);
        if (!avail.length) break;
        avail.sort((a, b) => {
          // Pick lane whose subject has the lowest completion fraction so AN/PY/BC pace together proportionally
          const ra = (subjPicked[a.subject] || 0) / Math.max(1, subjTotals[a.subject]);
          const rb = (subjPicked[b.subject] || 0) / Math.max(1, subjTotals[b.subject]);
          const penA = (a.subject === lastSubj ? 0.14 : 0) + (a.kg === lastKg ? 0.08 : 0);
          const penB = (b.subject === lastSubj ? 0.14 : 0) + (b.kg === lastKg ? 0.08 : 0);
          // Slightly balance comp vs pyq inside same subject
          const lra = a.idx / Math.max(1, a.total);
          const lrb = b.idx / Math.max(1, b.total);
          const sa = ra * 0.75 + lra * 0.25 + penA;
          const sb = rb * 0.75 + lrb * 0.25 + penB;
          if (Math.abs(sa - sb) > 1e-6) return sa - sb;
          return (b.items[b.idx].priority || 0) - (a.items[a.idx].priority || 0);
        });
        const chosen = avail[0];
        const nextItem = chosen.items[chosen.idx++];
        unscheduled.push(nextItem);
        subjPicked[chosen.subject] = (subjPicked[chosen.subject] || 0) + 1;
        lastSubj = chosen.subject;
        lastKg = chosen.kg;
      }
    });

    const scheduledItems = [];
    const overflowItems = [];
    const placedDateByKey = {};

    function assignItemToDay(d, it) {
      d.loadUnits = Math.round((d.loadUnits + it.units) * 100) / 100;
      d.loadPct = d.capacity > 0 ? Math.min(100, Math.round((d.loadUnits / d.capacity) * 100)) : 0;
      if (it.kind === "comp") d.comps.push(it);
      else if (it.kind === "pyq") d.pyqs.push(it);
      else d.revs.push(it);
      placedDateByKey[it.key] = d.date;
      scheduledItems.push(it);
    }

    unscheduled.forEach((it) => {
      const allowedDays = days.filter((d) => {
        if (d.mult <= 0 || d.capacity <= 0) return false;
        if (d.date >= it.effDeadline) return false;
        if (d.dayKind === "MOCK" && it.kind === "comp" && it.level === 0) return false;
        if (d.dayKind === "PIVOT" && it.subject && d.pivotExamId && !it.examIds.includes(d.pivotExamId)) return false;
        return (d.loadUnits + it.units) <= (d.capacity + 0.35);
      });

      if (!allowedDays.length) {
        // Fallback: allow tight packing onto any non-exam day strictly before exam.date for high-yield Core/HOT/Rev
        const emergencyDays = days.filter((d) => d.dayKind !== "EXAM" && d.date < it.deadline && (d.dayKind !== "PIVOT" || !d.pivotExamId || it.examIds.includes(d.pivotExamId)) && (d.loadUnits + it.units) <= (d.capacity + 0.8));
        if (emergencyDays.length && (it.core || (it.topic && it.topic.tier === "HOT") || it.kind === "rev")) {
          const target = emergencyDays[emergencyDays.length - 1];
          assignItemToDay(target, it);
          return;
        }
        overflowItems.push(it);
        return;
      }

      // Interleave gently among the earliest 4 feasible days so subjects rotate naturally without delaying deadlines
      const candidates = allowedDays.slice(0, Math.min(4, allowedDays.length));
      let bestDay = candidates[0];
      let bestScore = -Infinity;
      candidates.forEach((d, rankIdx) => {
        const sameSubjCount = [...d.comps, ...d.pyqs, ...d.revs].filter((x) => x.subject === it.subject).length;
        const fillRatio = d.capacity > 0 ? d.loadUnits / d.capacity : 1;
        let score = -rankIdx * 2.2 - sameSubjCount * 2.6 - fillRatio * 3.0;
        if (d.dayKind === "PIVOT" && it.examIds.includes(d.pivotExamId)) score += 6;
        if (d.dayKind === "VACATION" && it.kind !== "rev") score += 1.4;
        if (it.kind === "rev" && d.isToday) score += 2.0;
        if (score > bestScore) {
          bestScore = score;
          bestDay = d;
        }
      });
      assignItemToDay(bestDay, it);
    });

    // 7. Spaced Second-Pass Reinforcement (REV pass 2-7 days before exam for high-yield Core/HOT placed early)
    let secondPassCount = 0;
    scheduledItems.forEach((it) => {
      if (it.kind === "rev") return;
      if (!(it.core || (it.topic && it.topic.tier === "HOT"))) return;
      const placedDate = placedDateByKey[it.key];
      if (!placedDate) return;
      const gapToExam = daysBetween(placedDate, it.deadline);
      if (gapToExam < 9) return;
      const idealRevStart = addDaysISO(it.deadline, -7);
      const idealRevEnd = addDaysISO(it.deadline, -2);
      const revDay = days.find((d) =>
        d.dayKind !== "EXAM" &&
        d.date >= idealRevStart &&
        d.date <= idealRevEnd &&
        d.date > placedDate &&
        (d.loadUnits + 0.45) <= d.capacity
      );
      if (revDay && revDay.revs.length < 4) {
        const revItem = {
          key: `reinforce:${it.key}`,
          kind: "rev",
          refType: it.kind,
          code: it.code || "",
          pyqKey: it.pyqKey || "",
          subject: it.subject,
          topicTitle: it.kind === "comp" ? it.topicTitle : it.topic?.topic || "",
          isReinforce: true,
          units: 0.45,
          examIds: it.examIds,
          examLabels: it.examLabels,
        };
        revDay.revs.push(revItem);
        revDay.loadUnits = Math.round((revDay.loadUnits + 0.45) * 100) / 100;
        revDay.loadPct = revDay.capacity > 0 ? Math.min(100, Math.round((revDay.loadUnits / revDay.capacity) * 100)) : 0;
        secondPassCount++;
      }
    });

    // 8. Per-Exam Feasibility & Readiness Projection Table
    const examPlans = activeExamAnalyses.map((ea) => {
      const wave = examWaveMap[ea.exam.id];
      const relScheduled = scheduledItems.filter((it) => it.examIds.includes(ea.exam.id));
      const relOverflow = overflowItems.filter((it) => it.examIds.includes(ea.exam.id));
      const schedComps = relScheduled.filter((it) => it.kind === "comp").length;
      const schedPyqs = relScheduled.filter((it) => it.kind === "pyq").length;
      const schedCore = relScheduled.filter((it) => it.kind === "comp" && it.core).length;
      const schedHot = relScheduled.filter((it) => it.kind === "pyq" && it.topic?.tier === "HOT").length;
      const overCore = relOverflow.filter((it) => it.kind === "comp" && it.core).length;
      const overHot = relOverflow.filter((it) => it.kind === "pyq" && it.topic?.tier === "HOT").length;
      const sharedCount = relScheduled.filter((it) => it.sharedCount > 1).length;
      const reqUnits = [...relScheduled, ...relOverflow].reduce((a, it) => a + it.units, 0);
      const availCap = days.filter((d) => d.date < (wave ? wave.mockStartDate : ea.exam.date)).reduce((a, d) => a + d.capacity, 0);

      const totalC = Math.max(1, ea.totalComps);
      const compLiftPct = (schedComps / totalC) * 58; // lifting L0/L1 -> L2/L3 (average +58% of L4 per cleared comp)
      const hotTotal = Math.max(1, ea.hotTotal || schedHot || 1);
      const pyqLiftPct = ea.hotTotal > 0 ? (schedHot / hotTotal) * 67 : compLiftPct * 0.5;
      const pastMarks = subjectStats[ea.exam.subject]?.marks?.pct ?? null;
      const rawLift = pastMarks !== null ? (0.45 * compLiftPct + 0.30 * pyqLiftPct) : (0.58 * compLiftPct + 0.42 * pyqLiftPct);
      const projectedReadiness = Math.min(96, Math.round(Math.max(ea.readiness, ea.readiness + rawLift)));

      let status = "ON TRACK";
      let statusCls = "badge-ok";
      if (relScheduled.length === 0 && relOverflow.length === 0) {
        status = ea.readiness >= 75 ? "READY" : "CLEAR";
        statusCls = "badge-ok";
      } else if (overCore > 0 || overHot > 0) {
        status = "OVERFLOW";
        statusCls = "badge-danger";
      } else if (relOverflow.length > 0 || (availCap > 0 && reqUnits / availCap > 0.88)) {
        status = "TIGHT";
        statusCls = "badge-warn";
      }

      return {
        id: ea.exam.id,
        name: ea.exam.name,
        shortName: sprintExamLabel(ea.exam),
        subject: ea.exam.subject,
        type: ea.exam.type,
        date: ea.exam.date,
        daysLeft: ea.daysLeft,
        isPracticalExam: !!ea.isPracticalExam,
        waveId: wave?.id || "",
        waveLabel: wave?.label || "",
        currentReadiness: Math.round(ea.readiness),
        projectedReadiness,
        totalComps: ea.totalComps,
        schedComps,
        schedPyqs,
        schedCore,
        schedHot,
        sharedCount: relScheduled.filter((it) => it.isTrueCrossExam).length,
        overflowCount: relOverflow.length,
        overflowCoreHot: overCore + overHot,
        requiredUnits: Math.round(reqUnits * 10) / 10,
        status,
        statusCls,
        estBand: ea.estBand,
      };
    });

    // 9. Today's live activity tracking
    const todayCompsDone = Object.values(state.mastery || {}).filter((m) => m && m.revisedAt === refDate && (m.level || 0) >= 2).length;
    const todayPyqsDone = Object.values(state.pyqStatus || {}).filter((p) => p && p.practicedAt === refDate && (p.level || 0) >= 1).length;
    const todayTasksDone = Object.keys((state.todoDone && state.todoDone[refDate]) || {}).length;
    const todaySlot = days[0] || null;
    const todayRemainingCount = todaySlot ? (todaySlot.comps.length + todaySlot.pyqs.length + todaySlot.revs.length) : 0;

    // 10. Overall status + Optimizer Insights (ever-recalculating diagnostics)
    const totalScheduledComps = scheduledItems.filter((it) => it.kind === "comp").length;
    const totalScheduledPyqs = scheduledItems.filter((it) => it.kind === "pyq").length;
    const totalScheduledRevs = scheduledItems.filter((it) => it.kind === "rev").length;
    const totalCoreQueued = scheduledItems.filter((it) => it.kind === "comp" && it.core).length;
    const totalHotQueued = scheduledItems.filter((it) => it.kind === "pyq" && it.topic?.tier === "HOT").length;
    const totalSharedItems = scheduledItems.filter((it) => it.isTrueCrossExam).length;
    const vacDaysLeft = days.filter((d) => d.dayKind === "VACATION").length;
    const overflowCoreHot = overflowItems.filter((it) => it.core || it.topic?.tier === "HOT").length;
    const avgNow = examPlans.length ? Math.round(examPlans.reduce((a, p) => a + p.currentReadiness, 0) / examPlans.length) : 0;
    const avgProj = examPlans.length ? Math.round(examPlans.reduce((a, p) => a + p.projectedReadiness, 0) / examPlans.length) : 0;

    let overallStatus = "OPTIMAL";
    let overallStatusCls = "badge-ok";
    if (overflowCoreHot > 0) {
      overallStatus = "OVERLOADED";
      overallStatusCls = "badge-danger";
    } else if (overflowItems.length > 0 || peakRequiredRate > baseDailyCap * 0.92) {
      overallStatus = "TIGHT";
      overallStatusCls = "badge-warn";
    } else if (scheduledItems.length === 0) {
      overallStatus = "CLEAR";
      overallStatusCls = "badge-ok";
    }

    const insights = [];
    if (hasExams) {
      const waveCount = waves.length;
      if (overflowCoreHot > 0) {
        insights.push({
          cls: "callout-danger",
          text: `${overflowCoreHot} Core/HOT item(s) cannot fit before their exam deadline at ${baseDailyCap} units/day (${paceMode}). Bump Pace to Intense/Max or switch Scope to "Core + HOT" to protect passing marks first.`,
        });
      } else if (overflowItems.length > 0) {
        insights.push({
          cls: "callout-warn",
          text: `All Core & HOT items fit! ${overflowItems.length} lower-priority Non-Core/WARM item(s) deferred past deadline at ${baseDailyCap} units/day. Raise Pace if you want full coverage.`,
        });
      } else {
        insights.push({
          cls: "callout-ok",
          text: `Optimal schedule locked: all ${examPlans.length} exam(s) across ${waveCount} wave(s) fit before their mock buffers at ${baseDailyCap} units/class day (${(baseDailyCap * 1.5).toFixed(1)} on vacation).`,
        });
      }
      if (peakRateExamName && peakRequiredRate > 0) {
        insights.push({
          cls: "callout",
          text: `Peak bottleneck: ${peakRateExamName} drives the required rate (${peakRequiredRate.toFixed(1)} units/class day).${vacDaysLeft > 0 ? ` Front-loading ${vacDaysLeft} vacation day(s) at 1.5× keeps normal class days lighter.` : ""}`,
        });
      }
      if (totalSharedItems > 0) {
        insights.push({
          cls: "callout",
          text: `Cross-exam synergy: ${totalSharedItems} high-ROI item(s) cover 2+ upcoming exams — deduplicated & prioritized so you study them once for multiple papers.`,
        });
      }
      const bigWave = waves.find((w) => w.exams.length >= 2);
      if (bigWave) {
        insights.push({
          cls: "callout-warn",
          text: `Clustered wave detected: ${bigWave.label} (${bigWave.startDate} → ${bigWave.endDate}). Pre-wave mock buffer (${bigWave.mockDays}d) + inter-exam pivot days are auto-reserved.`,
        });
      }
    } else {
      insights.push({
        cls: "callout",
        text: `No exams scheduled in the next 90 days — running a 30-day adaptive catch-up & retention sprint. Add any exam date to switch instantly to deadline-optimized scheduling.`,
      });
    }

    const firstExam = activeExamAnalyses[0] || null;
    return {
      mode: hasExams ? "multi-exam" : "catchup",
      paceMode,
      scopeMode,
      horizonDays,
      startDate: refDate,
      endDate: days[days.length - 1]?.date || refDate,
      baseDailyCap,
      vacDailyCap: Math.round(baseDailyCap * 1.5 * 2) / 2,
      peakRequiredRate: Math.round(peakRequiredRate * 10) / 10,
      peakRateExamName,
      autoBaseCap,
      overallStatus,
      overallStatusCls,
      targetName: firstExam ? (waves[0]?.exams.length > 1 ? waves[0].label : firstExam.exam.name) : "Upcoming Revision Sprint",
      targetDate: firstExam ? firstExam.exam.date : (days[days.length - 1]?.date || refDate),
      daysUntil: firstExam ? firstExam.daysLeft : horizonDays,
      totalDays: horizonDays,
      prepDays: days.filter((d) => d.dayKind !== "EXAM" && d.dayKind !== "MOCK").length,
      mockDays: days.filter((d) => d.dayKind === "MOCK" || d.dayKind === "PIVOT").length,
      examDaysCount: days.filter((d) => d.dayKind === "EXAM").length,
      vacDaysLeft,
      totalBacklogQueued: totalScheduledComps,
      totalHotQueued,
      totalPyqsQueued: totalScheduledPyqs,
      totalRevsQueued: totalScheduledRevs,
      totalCoreQueued,
      totalSharedItems,
      secondPassCount,
      overflowBacklog: overflowItems.length,
      overflowCoreHot,
      avgReadinessNow: avgNow,
      avgReadinessProjected: avgProj,
      todayDoneSummary: { comps: todayCompsDone, pyqs: todayPyqsDone, tasks: todayTasksDone, remaining: todayRemainingCount },
      waves,
      examPlans,
      insights,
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

    // Explicit codes entered in codesText take strict precedence over topic checkboxes (prevents OR-expansion!)
    const explicitCodesList = parseCodesFromText(exam.codesText || "", allValidCodes);
    const explicitCodes = new Set(explicitCodesList.filter((c) => validCodeSet.has(c)));
    const useExplicitCodesOnly = explicitCodes.size > 0;

    // Combine codes from codesText, name, and notes (normalizes BC 15.1 == BC15.1, expands ranges)
    const combinedCodeInput = [exam.codesText || "", exam.name || "", exam.notes || ""].join(" , ");
    const parsedCodesList = parseCodesFromText(combinedCodeInput, allValidCodes);
    const parsedCodes = new Set(parsedCodesList.filter((c) => validCodeSet.has(c)));
    const unmatchedCodes = (useExplicitCodesOnly ? explicitCodesList : parsedCodesList).filter((c) => !anyValidSet.has(c));

    // Explicit CBME topic checkboxes
    const topicSet = new Set((exam.topicNums || []).map(Number));

    // Plain-text topic keywords from codesText (highest signal), name, and notes
    const directKw = extractTopicKeywords(exam.codesText || "");
    const titleKw = extractTopicKeywords(exam.name || "");
    const noteKw = extractTopicKeywords(exam.notes || "");
    const userKeywords = Array.from(new Set([...directKw, ...titleKw, ...noteKw]));

    // Match CBME competencies: strict explicit codes if provided, otherwise combine signals
    const matchedMap = new Map();
    const matchReasons = [];
    if (useExplicitCodesOnly) {
      matchReasons.push(`${explicitCodes.size} exact code(s)`);
      sComps.forEach((c) => {
        if (explicitCodes.has(c.code)) matchedMap.set(c.code, c);
      });
    } else {
      if (topicSet.size > 0) matchReasons.push(`${topicSet.size} topic(s)`);
      if (parsedCodes.size > 0) matchReasons.push(`${parsedCodes.size} code(s)`);

      sComps.forEach((c) => {
        if (topicSet.has(c.topicNum) || parsedCodes.has(c.code)) {
          matchedMap.set(c.code, c);
        }
      });
    }

    // Clause-aware, CBME-PDF-modality-gated & word-boundary-safe keyword matching (no substring collisions or sole/surface leakage!)
    let kwCompHits = 0;
    const directClauseText = String(exam.codesText || "").trim();
    const titleClauseText = String(exam.name || "").trim();
    const noteClauseText = String(exam.notes || "").trim();
    if (!useExplicitCodesOnly && (directClauseText || userKeywords.length > 0)) {
      const targetText = directClauseText || [titleClauseText, noteClauseText].filter(Boolean).join(", ");
      const res = matchSyllabusTextToComps(targetText, sComps);
      res.matched.forEach((c) => {
        if (matchedMap.has(c.code)) return;
        matchedMap.set(c.code, c);
        kwCompHits++;
      });
      if (kwCompHits > 0) {
        const preview = res.clauses.slice(0, 3).map((cl) => `${cl.modality ? cl.modality + ":" : ""}${cl.tokens.join(" ")}`).join(", ");
        matchReasons.push(`filtered "${preview}"`);
      }
    }

    const chosenChaps = new Set(exam.pyqChapters || []);
    let matchedComps = Array.from(matchedMap.values());
    let scopeNote = "";

    // If user selected PYQ chapters without explicitly picking CBME topics/codes,
    // derive matching CBME competencies dynamically from those exact selected chapters
    // so competencies are NEVER dropped from the exam or Sprint plan!
    if (!matchedComps.length && chosenChaps.size > 0) {
      chosenChaps.forEach((chName) => {
        const mapped = findCompetenciesForChapter(subj, chName, sComps);
        if (mapped && Array.isArray(mapped.comps)) {
          mapped.comps.forEach((c) => matchedMap.set(c.code, c));
        }
      });
      matchedComps = Array.from(matchedMap.values());
      if (matchedComps.length > 0) {
        matchReasons.push(`derived ${matchedComps.length} CBME from PYQ chapter(s)`);
      }
    }

    // Fallback: auto-scope dynamically to whatever has been taught in class up to now
    if (!matchedComps.length) {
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
    if (chosenChaps.size > 0) matchReasons.push(`${chosenChaps.size} PYQ chapter(s)`);
    const mustReadPyqs = [];
    const seenPyqKey = new Set();
    const hasExplicitUserSyllabus = topicSet.size > 0 || parsedCodes.size > 0 || directKw.length > 0 || chosenChaps.size > 0;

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
      const taughtOnlyEx = state.profile.taughtScopeOnly !== false && !hasExplicitUserSyllabus;
      const taughtChapsEx = taughtOnlyEx ? getTaughtPyqChapterSet(subj, schedIdx) : null;
      if (chosenChaps.size === 0 && matchedComps.length > 0 && mustReadPyqs.length < 4) {
        // Prefer exact PYQ chapters mapped from matchedComps via CBME_TO_PYQ_CHAPTERS so e.g. BC4.x -> Lipid Metabolism ONLY
        const mappedChaps = new Set(matchedComps.map((c) => chapterForCompetency(c)).filter(Boolean));
        if (mappedChaps.size > 0 && hasExplicitUserSyllabus) {
          pyqData.chapters.forEach((ch) => {
            if (!mappedChaps.has(ch.chapter)) return;
            ch.topics.forEach((t) => {
              const key = makePyqKey(subj, ch.chapter, t.topic);
              if (!seenPyqKey.has(key)) {
                seenPyqKey.add(key);
                const lv = state.pyqStatus[key]?.level || 0;
                mustReadPyqs.push({ chapter: ch.chapter, topic: t, key, level: lv, score: (t.tier === "HOT" ? 30 : t.tier === "WARM" ? 15 : 5) + t.count * 4 + (3 - lv) * 5 + (t.type.includes("LAQ") ? 4 : 0) });
              }
            });
          });
        }
        // Fallback keyword pass (strict stop words + chapter scoping)
        if (mustReadPyqs.length === 0) {
          const kwSet = new Set();
          const stop = new Set([
            "general", "anatomy", "physiology", "biochemistry", "upper", "lower", "human", "system", "tract",
            "basic", "introduction", "applied", "clinical", "features", "concepts", "principles", "topic",
            "metabolism", "metabolic", "chemistry", "chemical", "structure", "structures", "function", "functions",
            "regulation", "disorder", "disorders", "disease", "diseases", "overview", "normal", "process",
            "role", "types", "with", "from", "into", "their", "region", "body", "organ", "organs", "special", "other",
          ]);
          matchedComps.forEach((c) => {
            c.topicTitle.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).forEach((w) => {
              if (w.length >= 4 && !stop.has(w)) kwSet.add(w);
            });
          });
          const kws = Array.from(kwSet);
          if (kws.length > 0) {
            pyqData.chapters.forEach((ch) => {
              if (mappedChaps.size > 0 && !mappedChaps.has(ch.chapter)) return;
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
      sprintPyqs: mustReadPyqs.filter((p) => p.level < 3),
      sprintGaps: coreGaps,
      isPracticalExam: /practical|viva|ospe|osce|doap/i.test(`${exam.type || ""} ${exam.name || ""}`),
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

    // 3) Modality-gated check: if query asks for histology/microanatomy/embryology, enforce matching CBME PDF section
    const qMod = detectModalityCue(normQ);
    if (qMod && comp) {
      if (qMod === "HISTO" && !isHistologyCompetency(comp)) return false;
      if (qMod === "EMBRYO" && !isEmbryologyCompetency(comp)) return false;
      if (qMod === "GROSS" && (isHistologyCompetency(comp) || isEmbryologyCompetency(comp))) return false;
    }

    // 4) Otherwise require all meaningful tokens to match on WORD BOUNDARIES (prevents "face" hitting "surface", etc.)
    const tokens = normQ.split(" ").filter((t) => t.length >= 2 && !TODO_SEARCH_STOP.has(t) && !SYLLABUS_FILLER_STOP.has(t));
    if (!tokens.length) return !!qMod;
    return tokens.every((tok) => hasWordMatch(norm, tok) || compactCode.includes(tok));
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

      // Competency mastery (core weighted 1.4x) — tracked for both FULL YEAR and TAUGHT-SO-FAR
      let cEarned = 0, cTotal = 0;
      let tcEarned = 0, tcTotal = 0;
      let mastered = 0, studiedPlus = 0, unseen = 0;
      let taughtCount = 0, taughtMastered = 0, taughtStudiedPlus = 0, taughtUnseen = 0, backlogCount = 0;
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
            tcEarned += (lv / 4) * w;
            tcTotal += w;
            if (lv >= 3) taughtMastered++;
            if (lv >= 2) taughtStudiedPlus++;
            if (lv === 0) taughtUnseen++;
            if (lv <= 1) backlogCount++;
          } else if (si.status === "upcoming") {
            upcomingCount++;
            if (lv >= 1) upcomingPrepped++;
          }
        }
      });

      const compPct = cTotal > 0 ? (cEarned / cTotal) * 100 : 0;
      const taughtCompPct = tcTotal > 0 ? (tcEarned / tcTotal) * 100 : compPct;

      // PYQ coverage (HOT=3, WARM=2, COLD=1) — tracked for both FULL YEAR and TAUGHT CHAPTERS
      const taughtPyqChaps = getTaughtPyqChapterSet(subj, schedIdx);
      let pEarned = 0, pTotal = 0, hotTotal = 0, hotDone = 0, topicTotal = 0;
      let tpEarned = 0, tpTotal = 0, taughtHotTotal = 0, taughtHotDone = 0, taughtTopicTotal = 0;
      (pyqs[subj]?.chapters || []).forEach((ch) => {
        const isTaughtChap = taughtPyqChaps && taughtPyqChaps.size > 0 && taughtPyqChaps.has(ch.chapter);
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
          if (isTaughtChap) {
            taughtTopicTotal++;
            tpEarned += (lv / 3) * w;
            tpTotal += w;
            if (t.tier === "HOT") {
              taughtHotTotal++;
              if (lv >= 2) taughtHotDone++;
            }
          }
        });
      });
      const pyqPct = pTotal > 0 ? (pEarned / pTotal) * 100 : 0;
      const taughtPyqPct = tpTotal > 0 ? (tpEarned / tpTotal) * 100 : pyqPct;

      // Class sync score: taught competencies studied (>=2) / taughtCount
      const taughtSyncPct = taughtCount > 0 ? (taughtStudiedPlus / taughtCount) * 100 : compPct;

      // Combined Readiness Score — scoped to TAUGHT-SO-FAR progress with balanced Marks weight
      const activeCompPct = taughtCount > 0 ? taughtCompPct : compPct;
      const activePyqPct = taughtTopicTotal > 0 ? taughtPyqPct : pyqPct;
      let readiness;
      if (mInfo.pct !== null) {
        readiness = 0.25 * mInfo.pct + 0.40 * activeCompPct + 0.25 * activePyqPct + 0.10 * taughtSyncPct;
      } else {
        // Without marks yet, reweight cleanly over taught curriculum / PYQ / sync
        readiness = 0.53 * activeCompPct + 0.33 * activePyqPct + 0.14 * taughtSyncPct;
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
        taughtCompPct: Math.round(taughtCompPct * 10) / 10,
        mastered,
        studiedPlus,
        unseen,
        taughtCount,
        taughtMastered,
        taughtStudiedPlus,
        taughtUnseen,
        backlogCount,
        upcomingCount,
        upcomingPrepped,
        taughtSyncPct: Math.round(taughtSyncPct * 10) / 10,
        pyqPct: Math.round(pyqPct * 10) / 10,
        taughtPyqPct: Math.round(taughtPyqPct * 10) / 10,
        topicTotal,
        hotTotal,
        hotDone,
        taughtTopicTotal,
        taughtHotTotal,
        taughtHotDone,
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

    // 4. Smart spaced-repetition revisions (steady 3d → 7d → 14d → 30d; daily stagger cap prevents revision bombs!)
    const DAILY_DUE_REV_CAP = 5;
    const DAILY_DUE_PYQ_CAP = 3;
    const DAILY_DUE_LADDER_CAP = 2;
    const compByCode = {};
    comps.forEach((c) => { compByCode[c.code] = c; });

    const allDueRevisions = Object.entries(state.mastery)
      .filter(([_, v]) => v.level >= 1 && v.revisedAt)
      .map(([code, v]) => {
        const comp = compByCode[code];
        const interval = recallIntervalDays(v.level);
        const age = daysBetween(v.revisedAt, refDate);
        return { code, age, level: v.level, interval, core: !!(comp && comp.core), overdue: age - interval, ratio: age / Math.max(1, interval) };
      })
      .filter((r) => r.age >= r.interval)
      .sort((a, b) => {
        if (Math.abs(b.ratio - a.ratio) > 1e-6) return b.ratio - a.ratio;
        if (a.core !== b.core) return a.core ? -1 : 1;
        if (a.level !== b.level) return a.level - b.level;
        return compareCompCode(a.code, b.code);
      });
    const dueRevisionsTotal = allDueRevisions.length;
    const dueRevisions = allDueRevisions.slice(0, DAILY_DUE_REV_CAP);
    const dueRevisionsDeferred = Math.max(0, dueRevisionsTotal - dueRevisions.length);

    dueRevisions.slice(0, 3).forEach((r) => {
      const comp = compByCode[r.code];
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

    // 4b. Due PYQ revisions (Read -> 3d -> Written -> 7d -> Ready -> 14d; staggered daily cap)
    const allDuePyqRevisions = Object.entries(state.pyqStatus || {})
      .filter(([_, v]) => v && v.level >= 1 && v.practicedAt)
      .map(([key, v]) => {
        const parts = key.split("::");
        const subj = parts[0] || "PY";
        const chap = parts[1] || "";
        const topName = parts.slice(2).join("::") || key;
        const interval = pyqRecallIntervalDays(v.level);
        const age = daysBetween(v.practicedAt, refDate);
        return { key, subj, chap, topName, age, level: v.level, interval, overdue: age - interval, ratio: age / Math.max(1, interval) };
      })
      .filter((r) => r.age >= r.interval)
      .sort((a, b) => b.ratio - a.ratio || b.overdue - a.overdue || a.key.localeCompare(b.key));
    const duePyqRevisionsTotal = allDuePyqRevisions.length;
    const duePyqRevisions = allDuePyqRevisions.slice(0, DAILY_DUE_PYQ_CAP);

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

    // 4c. Due weak-area & custom-task revisions (revLadder: L1=3d -> L2=7d -> L3=14d -> L4=30d; staggered daily cap)
    const allDueLadderRevisions = Object.entries(state.revLadder || {})
      .filter(([_, v]) => v && v.level >= 1 && v.level < 4 && v.revisedAt)
      .map(([lid, v]) => {
        const interval = recallIntervalDays(v.level);
        const age = daysBetween(v.revisedAt, refDate);
        return { lid, ...v, age, interval, overdue: age - interval, ratio: age / Math.max(1, interval) };
      })
      .filter((r) => r.age >= r.interval)
      .sort((a, b) => b.ratio - a.ratio || b.overdue - a.overdue || a.lid.localeCompare(b.lid));
    const dueLadderRevisionsTotal = allDueLadderRevisions.length;
    const dueLadderRevisions = allDueLadderRevisions.slice(0, DAILY_DUE_LADDER_CAP);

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

    const sprintPlan = buildSprintPlan(data, state, refDate, schedIdx, subjectStats, aheadRadar, examAnalyses, backlog, hotCandidates, dueRevisions, duePyqRevisions);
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
      dueRevisionsTotal,
      dueRevisionsDeferred,
      duePyqRevisions,
      duePyqRevisionsTotal,
      dueLadderRevisions,
      dueLadderRevisionsTotal,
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
    isEmbryologyCompetency,
    parseSyllabusClauses,
    matchSyllabusTextToComps,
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
