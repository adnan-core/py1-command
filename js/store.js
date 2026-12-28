/* PY1 Command — LocalStorage State Manager
 * 100% standalone client-side persistence. Zero server required.
 */
(function (global) {
  const STORAGE_KEY = "py1_command_state_v1";
  const BACKUPS_KEY = "py1_command_backups_v1";
  const BEST_BACKUP_KEY = "py1_command_best_backup_v1";
  const MAX_SNAPSHOTS = 3;

  function stateWeight(st) {
    if (!st || typeof st !== "object") return 0;
    const mastery = Object.keys(st.mastery || {}).length;
    const pyq = Object.keys(st.pyqStatus || {}).length;
    const marks = (st.marks || []).length;
    const checks = Object.keys(st.classChecks || {}).length;
    const logs = (st.studyLog || []).length;
    const customTodos = (st.customTodos || []).length;
    const todoDone = Object.values(st.todoDone || {}).reduce((a, d) => a + (d && typeof d === "object" ? Object.keys(d).length : 0), 0);
    const revLadder = Object.keys(st.revLadder || {}).length;
    const snoozed = Object.keys(st.todoSnooze || {}).length;
    // Only count USER-added / edited exams (exclude untouched auto-seeded cal_* exams!)
    const userExams = (st.exams || []).filter((e) => e && e.source !== "calendar" && !String(e.id || "").startsWith("cal_")).length;
    const att = st.attendance || {};
    const hasAtt = ["AN", "PY", "BC"].some((s) => {
      const a = att[s] || {};
      return (Number(a.thAtt) || 0) > 0 || (Number(a.thTot) || 0) > 0 || (Number(a.prAtt) || 0) > 0 || (Number(a.prTot) || 0) > 0;
    }) ? 1 : 0;
    return mastery + pyq + marks + checks + logs + customTodos + todoDone + revLadder + snoozed + userExams + hasAtt;
  }

  function updateBestBackup(st) {
    try {
      const w = stateWeight(st);
      if (w <= 0) return;
      const curRaw = localStorage.getItem(BEST_BACKUP_KEY);
      const cur = curRaw ? JSON.parse(curRaw) : null;
      const curW = cur ? stateWeight(cur.data) : 0;
      if (w >= curW) {
        localStorage.setItem(BEST_BACKUP_KEY, JSON.stringify({
          at: new Date().toISOString(),
          weight: w,
          summary: summarizeState(st),
          data: JSON.parse(JSON.stringify(st)),
        }));
      }
    } catch (_) {}
  }

  function getBestBackup() {
    try {
      const raw = localStorage.getItem(BEST_BACKUP_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function summarizeState(st) {
    return {
      masteryCount: Object.keys(st?.mastery || {}).length,
      pyqCount: Object.keys(st?.pyqStatus || {}).length,
      marksCount: (st?.marks || []).length,
      examsCount: (st?.exams || []).length,
      todoDoneDays: Object.keys(st?.todoDone || {}).length,
    };
  }

  function saveSnapshot(reason, srcState) {
    try {
      const target = srcState || state;
      const w = stateWeight(target);
      updateBestBackup(target);
      // Never let an empty state push real snapshots out of the 3-slot ring!
      const list = getSnapshots();
      if (w === 0 && list.some((s) => stateWeight(s.data) > 0)) {
        return null;
      }
      list.unshift({
        id: "snap_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 5),
        at: new Date().toISOString(),
        reason: String(reason || "Manual backup"),
        summary: summarizeState(target),
        data: JSON.parse(JSON.stringify(target)),
      });
      if (list.length > MAX_SNAPSHOTS) list.length = MAX_SNAPSHOTS;
      localStorage.setItem(BACKUPS_KEY, JSON.stringify(list));
      return list[0];
    } catch (e) {
      console.warn("Failed to save snapshot:", e);
      return null;
    }
  }

  function getSnapshots() {
    try {
      const raw = localStorage.getItem(BACKUPS_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function restoreSnapshot(id) {
    const snap = getSnapshots().find((s) => s.id === id);
    if (!snap || !snap.data) return false;
    saveSnapshot("Before rollback restore");
    state = mergeDefaults(snap.data);
    document.documentElement.setAttribute("data-theme", state.theme);
    save();
    return true;
  }

  function todayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function defaultState() {
    return {
      version: 1,
      updatedAt: "",
      theme: "light",
      profile: {
        name: "Adnan",
        batch: "B1",
        targetScore: 70,
        refDate: "", // empty = live today; user can override to browse/simulate any date
        aheadDays: 7, // goal: stay 1 week ahead of class
        vacationMode: "auto", // "auto" | "on" | "off"
        dailyCap: 10, // prioritized auto-tasks shown per day
        taughtScopeOnly: true, // keep recommendations strictly inside topics actually taught in class!
        sprintPace: "auto", // "auto" | "light" | "balanced" | "intense" | "max"
        sprintScope: "all", // "all" | "core_hot"
      },
      // mastery[code] = { level: 0..4, revisedAt: 'YYYY-MM-DD', note: '' }
      mastery: {},
      // pyqStatus[key] = { level: 0..3, practicedAt: 'YYYY-MM-DD' }
      pyqStatus: {},
      // marks = [{ id, date, subject, type, title, obtained, max, topicTags: [], notes: '' }]
      marks: [],
      // classChecks[sessionKey] = { pre: bool, done: bool }
      classChecks: {},
      // attendance = { AN: { thAtt, thTot, prAtt, prTot }, ... }
      attendance: {
        AN: { thAtt: 0, thTot: 0, prAtt: 0, prTot: 0 },
        PY: { thAtt: 0, thTot: 0, prAtt: 0, prTot: 0 },
        BC: { thAtt: 0, thTot: 0, prAtt: 0, prTot: 0 },
      },
      // studyLog = [{ id, date, minutes, subject, note }]
      studyLog: [],
      // exams = [{ id, name, subject, type, date, topicNums: [], codesText: '', pyqChapters: [], notes: '' }]
      exams: [],
      // todoDone[isoDate][taskId] = { done: true, doneAt, title, kind, subject }
      todoDone: {},
      // customTodos = [{ id, date, subject, priority: 'CRITICAL'|'HIGH'|'NORMAL', title, note, done, createdAt, doneAt }]
      customTodos: [],
      // todoSnooze[taskId] = { until: 'YYYY-MM-DD', title, subject, kind }
      todoSnooze: {},
      // revLadder[itemId] = { level: 1..4, revisedAt: 'YYYY-MM-DD', title, subject, kind, isCustom, filterText }
      revLadder: {},
      // seededCalendarIds tracks official calendar exams already imported (so user deletions stay deleted!)
      seededCalendarIds: [],
    };
  }

  function mergeDefaults(raw) {
    const def = defaultState();
    if (!raw || typeof raw !== "object") return def;
    const out = {
      ...def,
      ...raw,
      profile: { ...def.profile, ...(raw.profile || {}) },
      mastery: raw.mastery && typeof raw.mastery === "object" ? raw.mastery : {},
      pyqStatus: raw.pyqStatus && typeof raw.pyqStatus === "object" ? raw.pyqStatus : {},
      marks: Array.isArray(raw.marks) ? raw.marks : [],
      classChecks: raw.classChecks && typeof raw.classChecks === "object" ? raw.classChecks : {},
      studyLog: Array.isArray(raw.studyLog) ? raw.studyLog : [],
      exams: Array.isArray(raw.exams) ? raw.exams : [],
      todoDone: raw.todoDone && typeof raw.todoDone === "object" ? raw.todoDone : {},
      customTodos: Array.isArray(raw.customTodos) ? raw.customTodos : [],
      todoSnooze: raw.todoSnooze && typeof raw.todoSnooze === "object" ? raw.todoSnooze : {},
      revLadder: raw.revLadder && typeof raw.revLadder === "object" ? raw.revLadder : {},
      seededCalendarIds: Array.isArray(raw.seededCalendarIds) ? raw.seededCalendarIds : [],
      attendance: {
        AN: { ...def.attendance.AN, ...(raw.attendance?.AN || {}) },
        PY: { ...def.attendance.PY, ...(raw.attendance?.PY || {}) },
        BC: { ...def.attendance.BC, ...(raw.attendance?.BC || {}) },
      },
    };
    return out;
  }

  let state = load();
  const listeners = new Set();

  function load() {
    try {
      const s = localStorage.getItem(STORAGE_KEY);
      if (!s) return defaultState();
      return mergeDefaults(JSON.parse(s));
    } catch (e) {
      return defaultState();
    }
  }

  function save(opts) {
    const isCloudApply = opts && opts.fromCloud;
    const isSilent = opts && opts.silent;
    if (!isCloudApply && !isSilent) {
      state.updatedAt = new Date().toISOString();
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      updateBestBackup(state);
    } catch (e) {
      console.warn("Failed to persist state:", e);
    }
    listeners.forEach((fn) => {
      try { fn(state, { fromCloud: !!isCloudApply }); } catch (_) {}
    });
    if (!isCloudApply && !isSilent && global.PY1Sync) {
      global.PY1Sync.schedulePush(global.PY1Store);
    }
  }

  function applyCloudState(cloudData, cloudUpdatedAt) {
    saveSnapshot("Before cloud pull");
    const theme = state.theme;
    state = mergeDefaults(cloudData);
    state.updatedAt = cloudUpdatedAt || cloudData.updatedAt || new Date().toISOString();
    if (!cloudData.theme) state.theme = theme;
    document.documentElement.setAttribute("data-theme", state.theme);
    save({ fromCloud: true });
  }

  function get() {
    return state;
  }

  function getRefDate() {
    return state.profile.refDate || todayISO();
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function setTheme(theme) {
    state.theme = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", state.theme);
    save();
  }

  function updateProfile(patch) {
    state.profile = { ...state.profile, ...patch };
    save();
  }

  function setMastery(code, level, note) {
    const prev = state.mastery[code] || { level: 0, revisedAt: "", note: "" };
    const nextLevel = level === undefined ? prev.level : Math.max(0, Math.min(4, Number(level)));
    const nextNote = note === undefined ? prev.note : note;
    if (nextLevel === 0 && !nextNote) {
      delete state.mastery[code];
    } else {
      state.mastery[code] = {
        level: nextLevel,
        revisedAt: level !== undefined && nextLevel > 0 ? todayISO() : prev.revisedAt,
        note: nextNote,
      };
    }
    save();
  }

  /** Batch-update CBME mastery in a single save() call. Never downgrades higher levels in "raise" mode. */
  function bulkSetMastery(codes, targetLevel, opts) {
    const list = Array.from(new Set((Array.isArray(codes) ? codes : []).filter(Boolean)));
    const mode = (opts && opts.mode) || "raise";
    const day = (opts && opts.date) || todayISO();
    const tgt = Math.max(0, Math.min(4, Number(targetLevel) || 0));
    const prev = {};
    const changedCodes = [];

    list.forEach((code) => {
      const existing = state.mastery[code];
      const curLv = existing ? (Number(existing.level) || 0) : 0;
      const nextLv = mode === "bump" ? Math.min(4, curLv + 1) : Math.max(curLv, tgt);
      if (nextLv === curLv) return;
      prev[code] = existing ? { ...existing } : null;
      state.mastery[code] = {
        level: nextLv,
        revisedAt: day,
        note: existing ? (existing.note || "") : "",
      };
      changedCodes.push(code);
    });

    if (changedCodes.length > 0) save();
    return { changed: changedCodes.length, codes: changedCodes, prev };
  }

  /** Restore a mastery snapshot returned by bulkSetMastery() in a single save() call. */
  function restoreMasterySnapshot(prevMap) {
    if (!prevMap || typeof prevMap !== "object") return 0;
    const keys = Object.keys(prevMap);
    if (!keys.length) return 0;
    keys.forEach((code) => {
      const snap = prevMap[code];
      const curNote = state.mastery[code]?.note || "";
      if (!snap) {
        if (curNote) state.mastery[code] = { level: 0, revisedAt: "", note: curNote };
        else delete state.mastery[code];
      } else {
        state.mastery[code] = {
          level: Math.max(0, Math.min(4, Number(snap.level) || 0)),
          revisedAt: snap.revisedAt || "",
          note: snap.note !== undefined ? snap.note : curNote,
        };
      }
    });
    save();
    return keys.length;
  }

  function setPyqStatus(key, level) {
    const lv = Math.max(0, Math.min(3, Number(level)));
    if (lv === 0) {
      delete state.pyqStatus[key];
    } else {
      state.pyqStatus[key] = { level: lv, practicedAt: todayISO() };
    }
    save();
  }

  function toggleClassCheck(sessionKey, field) {
    const prev = state.classChecks[sessionKey] || { pre: false, done: false };
    const next = { ...prev, [field]: !prev[field] };
    if (!next.pre && !next.done) delete state.classChecks[sessionKey];
    else state.classChecks[sessionKey] = next;
    save();
  }

  function upsertMark(entry) {
    const item = {
      id: entry.id || "m_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6),
      date: entry.date || todayISO(),
      subject: entry.subject || "PY",
      type: entry.type || "FA",
      title: String(entry.title || "").trim() || "Untitled Test",
      obtained: Number(entry.obtained) || 0,
      max: Math.max(1, Number(entry.max) || 100),
      topicTags: Array.isArray(entry.topicTags) ? entry.topicTags.filter(Boolean) : [],
      notes: String(entry.notes || "").trim(),
    };
    const idx = state.marks.findIndex((m) => m.id === item.id);
    if (idx >= 0) state.marks[idx] = item;
    else state.marks.push(item);
    state.marks.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    save();
    return item;
  }

  function deleteMark(id) {
    state.marks = state.marks.filter((m) => m.id !== id);
    save();
  }

  function setAttendance(subj, patch) {
    if (!state.attendance[subj]) return;
    state.attendance[subj] = { ...state.attendance[subj], ...patch };
    save();
  }

  function addStudyLog(minutes, subject, note) {
    state.studyLog.unshift({
      id: "s_" + Date.now().toString(36),
      date: todayISO(),
      minutes: Math.max(5, Number(minutes) || 30),
      subject: subject || "PY",
      note: String(note || "").trim(),
    });
    if (state.studyLog.length > 200) state.studyLog.length = 200;
    save();
  }

  function upsertExam(entry) {
    const item = {
      id: entry.id || "ex_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6),
      name: String(entry.name || "").trim() || "Upcoming Exam",
      subject: entry.subject || "AN",
      type: entry.type || "Sessional",
      date: entry.date || todayISO(),
      topicNums: Array.isArray(entry.topicNums) ? Array.from(new Set(entry.topicNums.map(Number))).sort((a, b) => a - b) : [],
      codesText: String(entry.codesText || "").trim(),
      pyqChapters: Array.isArray(entry.pyqChapters) ? Array.from(new Set(entry.pyqChapters.filter(Boolean))) : [],
      notes: String(entry.notes || "").trim(),
    };
    const idx = state.exams.findIndex((e) => e.id === item.id);
    if (idx >= 0) state.exams[idx] = item;
    else state.exams.push(item);
    state.exams.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    save();
    return item;
  }

  function deleteExam(id) {
    state.exams = state.exams.filter((e) => e.id !== id);
    save();
  }

  /** Non-destructively import official Academic Calendar exams once (never overwrites user edits or deletions). */
  function ensureCalendarExams(calExams) {
    if (!Array.isArray(calExams) || !calExams.length) return 0;
    const seeded = new Set(state.seededCalendarIds || []);
    const existingIds = new Set((state.exams || []).map((e) => e.id));
    let added = 0;
    calExams.forEach((ce) => {
      if (!ce.id || seeded.has(ce.id)) return;
      seeded.add(ce.id);
      if (!existingIds.has(ce.id)) {
        state.exams.push({
          id: ce.id,
          name: ce.name,
          subject: ce.subject || "AN",
          type: ce.type || "Sessional",
          date: ce.date,
          topicNums: [],
          codesText: "",
          pyqChapters: [],
          notes: ce.notes || "",
          source: "calendar",
        });
        added++;
      }
    });
    if (added > 0 || seeded.size !== (state.seededCalendarIds || []).length) {
      state.seededCalendarIds = Array.from(seeded);
      state.exams.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      // CRITICAL: save SILENTLY so auto-seeding calendar exams on a fresh device
      // NEVER bumps updatedAt or triggers auto-push that could overwrite real cloud data!
      save({ silent: true });
    }
    return added;
  }

  function toggleTodoDone(dateISO, taskMeta) {
    const day = dateISO || getRefDate();
    if (!state.todoDone[day] || typeof state.todoDone[day] !== "object") {
      state.todoDone[day] = {};
    }
    if (!state.revLadder || typeof state.revLadder !== "object") state.revLadder = {};
    const id = taskMeta.id;
    const prev = state.todoDone[day][id];
    let result = { done: false, autoRev: null };

    if (prev && prev.done) {
      // Undo check-off cleanly: restore exact prior mastery / PYQ / revision ladder state!
      const ar = prev.autoRev;
      if (ar && ar.type === "comp" && ar.key) {
        const cur = state.mastery[ar.key];
        const note = cur ? cur.note : "";
        if (ar.prevLevel === 0 && !note) delete state.mastery[ar.key];
        else state.mastery[ar.key] = { level: ar.prevLevel, revisedAt: ar.prevDate || "", note };
      } else if (ar && ar.type === "pyq" && ar.key) {
        if (ar.prevLevel === 0) delete state.pyqStatus[ar.key];
        else state.pyqStatus[ar.key] = { level: ar.prevLevel, practicedAt: ar.prevDate || "" };
      } else if (ar && ar.type === "ladder" && ar.key) {
        if (!ar.prevRec) delete state.revLadder[ar.key];
        else state.revLadder[ar.key] = ar.prevRec;
      }
      delete state.todoDone[day][id];
      if (!Object.keys(state.todoDone[day]).length) delete state.todoDone[day];
      result = { done: false, autoRev: ar || null };
    } else {
      // Auto-promote L0->L1->L2->L3->L4 and log today's date for spaced revision (3d->7d->14d->30d)
      let autoRev = null;
      if (taskMeta.targetCode) {
        const code = taskMeta.targetCode;
        const pRec = state.mastery[code] || { level: 0, revisedAt: "", note: "" };
        const nextLevel = Math.min(4, (Number(pRec.level) || 0) + 1);
        state.mastery[code] = { level: nextLevel, revisedAt: day, note: pRec.note || "" };
        autoRev = { type: "comp", key: code, prevLevel: Number(pRec.level) || 0, prevDate: pRec.revisedAt || "", nextLevel };
      } else if (taskMeta.pyqKey) {
        const pk = taskMeta.pyqKey;
        const pRec = state.pyqStatus[pk] || { level: 0, practicedAt: "" };
        const nextLevel = Math.min(3, (Number(pRec.level) || 0) + 1);
        state.pyqStatus[pk] = { level: nextLevel, practicedAt: day };
        autoRev = { type: "pyq", key: pk, prevLevel: Number(pRec.level) || 0, prevDate: pRec.practicedAt || "", nextLevel };
      } else {
        const baseId = taskMeta.ladderId || id;
        const pRec = state.revLadder[baseId] ? JSON.parse(JSON.stringify(state.revLadder[baseId])) : null;
        const nextLevel = Math.min(4, (Number(pRec?.level) || 0) + 1);
        state.revLadder[baseId] = {
          level: nextLevel,
          revisedAt: day,
          title: String(taskMeta.title || pRec?.title || "").replace(/^Revise:\s*/i, "").trim(),
          subject: taskMeta.subject || pRec?.subject || "PY",
          kind: String(taskMeta.baseKind || taskMeta.kind || pRec?.kind || "TASK").trim(),
          isCustom: !!(taskMeta.isCustom || pRec?.isCustom),
          filterText: taskMeta.filterText || pRec?.filterText || "",
        };
        autoRev = { type: "ladder", key: baseId, prevLevel: Number(pRec?.level) || 0, prevRec: pRec, nextLevel };
      }

      if (state.todoSnooze && state.todoSnooze[id]) delete state.todoSnooze[id];
      state.todoDone[day][id] = {
        done: true,
        doneAt: new Date().toISOString(),
        title: String(taskMeta.title || "").trim(),
        kind: String(taskMeta.kind || "").trim(),
        subject: taskMeta.subject || "PY",
        targetCode: taskMeta.targetCode || "",
        pyqKey: taskMeta.pyqKey || "",
        pyqSubj: taskMeta.pyqSubj || "",
        pyqQuery: taskMeta.pyqQuery || "",
        filterText: taskMeta.filterText || "",
        ladderId: taskMeta.ladderId || "",
        autoRev,
      };
      result = { done: true, autoRev };
    }
    save();
    return result;
  }

  function addCustomTodo(entry) {
    const item = {
      id: "td_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6),
      date: entry.date || getRefDate(),
      subject: entry.subject || "PY",
      priority: ["CRITICAL", "HIGH", "NORMAL"].includes(entry.priority) ? entry.priority : "HIGH",
      title: String(entry.title || "").trim() || "Study Task",
      note: String(entry.note || "").trim(),
      done: false,
      createdAt: new Date().toISOString(),
      doneAt: "",
    };
    state.customTodos.unshift(item);
    save();
    return item;
  }

  function toggleCustomTodo(id) {
    const item = state.customTodos.find((t) => t.id === id);
    if (!item) return { done: false, autoRev: null };
    if (!state.revLadder || typeof state.revLadder !== "object") state.revLadder = {};
    item.done = !item.done;
    item.doneAt = item.done ? new Date().toISOString() : "";
    // Also mirror completion in todoDone + revision ladder (L0->L1, 3d->7d->14d->30d)
    const day = getRefDate();
    let autoRev = null;
    if (item.done) {
      const pRec = state.revLadder[item.id] ? JSON.parse(JSON.stringify(state.revLadder[item.id])) : null;
      const nextLevel = Math.min(4, (Number(pRec?.level) || 0) + 1);
      state.revLadder[item.id] = {
        level: nextLevel,
        revisedAt: day,
        title: item.title,
        subject: item.subject || "PY",
        kind: `CUSTOM · ${item.priority}`,
        isCustom: true,
        filterText: "",
      };
      autoRev = { type: "ladder", key: item.id, prevLevel: Number(pRec?.level) || 0, prevRec: pRec, nextLevel };
      if (!state.todoDone[day] || typeof state.todoDone[day] !== "object") state.todoDone[day] = {};
      state.todoDone[day][item.id] = {
        done: true,
        doneAt: item.doneAt,
        title: item.title,
        kind: `CUSTOM · ${item.priority}`,
        subject: item.subject,
        isCustom: true,
        autoRev,
      };
    } else if (state.todoDone[day]?.[item.id]) {
      autoRev = state.todoDone[day][item.id].autoRev || null;
      if (autoRev && autoRev.type === "ladder") {
        if (!autoRev.prevRec) delete state.revLadder[item.id];
        else state.revLadder[item.id] = autoRev.prevRec;
      }
      delete state.todoDone[day][item.id];
      if (!Object.keys(state.todoDone[day]).length) delete state.todoDone[day];
    }
    save();
    return { done: item.done, autoRev };
  }

  function deleteCustomTodo(id) {
    state.customTodos = state.customTodos.filter((t) => t.id !== id);
    if (state.revLadder && state.revLadder[id]) delete state.revLadder[id];
    Object.keys(state.todoDone || {}).forEach((d) => {
      if (state.todoDone[d]?.[id]?.isCustom) {
        delete state.todoDone[d][id];
        if (!Object.keys(state.todoDone[d]).length) delete state.todoDone[d];
      }
    });
    save();
  }

  function setTodoSnooze(taskMeta, untilDate) {
    if (!taskMeta || !taskMeta.id) return;
    if (!state.todoSnooze || typeof state.todoSnooze !== "object") state.todoSnooze = {};
    if (!untilDate) {
      delete state.todoSnooze[taskMeta.id];
    } else if (taskMeta.isCustom) {
      const item = (state.customTodos || []).find((t) => t.id === taskMeta.id);
      if (item) item.date = untilDate;
      delete state.todoSnooze[taskMeta.id];
    } else {
      state.todoSnooze[taskMeta.id] = {
        until: untilDate,
        title: String(taskMeta.title || "").trim(),
        subject: taskMeta.subject || "PY",
        kind: String(taskMeta.kind || "").trim(),
      };
    }
    save();
  }

  /** Batch-mark To-Do tasks as Studied & Done in a single save() call, with full rollback snapshot.
   *  - CBME targetCode: raised to at least targetCompLevel (default 2 = Studied), never downgraded.
   *  - PYQ pyqKey: raised to at least targetPyqLevel (default 1 = Read), never downgraded.
   *  - Ladder/weak-tag item: raised to at least targetCompLevel in revLadder.
   *  - Custom task: marked done.
   */
  function bulkMarkTodosStudied(dateISO, tasks, opts) {
    const day = dateISO || getRefDate();
    const list = Array.isArray(tasks) ? tasks.filter((t) => t && t.id) : [];
    if (!list.length) return { count: 0, compsChanged: 0, pyqsChanged: 0, snap: null };

    const targetCompLv = Math.max(1, Math.min(4, Number(opts?.compLevel) || 2));
    const targetPyqLv = Math.max(1, Math.min(3, Number(opts?.pyqLevel) || 1));

    const snap = {
      date: day,
      mastery: {},
      pyqStatus: {},
      revLadder: {},
      todoDone: {},
      todoSnooze: {},
      customTodos: {},
    };
    const seenMastery = new Set();
    const seenPyq = new Set();
    const seenLadder = new Set();
    const seenCustom = new Set();

    if (!state.todoDone[day] || typeof state.todoDone[day] !== "object") state.todoDone[day] = {};
    if (!state.revLadder || typeof state.revLadder !== "object") state.revLadder = {};

    let count = 0;
    let compsChanged = 0;
    let pyqsChanged = 0;
    const nowIso = new Date().toISOString();

    list.forEach((task) => {
      const id = task.id;
      if (task.isCustom && !task.isRevItem) {
        const ct = (state.customTodos || []).find((x) => x.id === id);
        if (!ct) return;
        if (!seenCustom.has(id)) {
          seenCustom.add(id);
          snap.customTodos[id] = { done: !!ct.done, doneAt: ct.doneAt || "" };
        }
        if (!ct.done) {
          ct.done = true;
          ct.doneAt = nowIso;
        }
        if (!(id in snap.todoDone)) {
          snap.todoDone[id] = state.todoDone[day][id] ? JSON.parse(JSON.stringify(state.todoDone[day][id])) : null;
        }
        state.todoDone[day][id] = {
          done: true,
          doneAt: nowIso,
          isCustom: true,
          title: String(ct.title || task.title || "").trim(),
          kind: `CUSTOM · ${ct.priority}`,
          subject: ct.subject || task.subject || "PY",
        };
        count++;
        return;
      }

      let autoRev = null;
      if (task.targetCode) {
        const code = task.targetCode;
        if (!seenMastery.has(code)) {
          seenMastery.add(code);
          snap.mastery[code] = state.mastery[code] ? { ...state.mastery[code] } : null;
        }
        const cur = state.mastery[code] || { level: 0, revisedAt: "", note: "" };
        const curLv = Number(cur.level) || 0;
        const nextLv = Math.max(curLv, targetCompLv);
        if (nextLv > curLv) compsChanged++;
        state.mastery[code] = {
          level: nextLv,
          revisedAt: nextLv > curLv ? day : (cur.revisedAt || day),
          note: cur.note || "",
        };
        autoRev = { type: "comp", key: code, prevLevel: curLv, prevDate: cur.revisedAt || "", nextLevel: nextLv };
      } else if (task.pyqKey) {
        const pk = task.pyqKey;
        if (!seenPyq.has(pk)) {
          seenPyq.add(pk);
          snap.pyqStatus[pk] = state.pyqStatus[pk] ? { ...state.pyqStatus[pk] } : null;
        }
        const cur = state.pyqStatus[pk] || { level: 0, practicedAt: "" };
        const curLv = Number(cur.level) || 0;
        const nextLv = Math.max(curLv, targetPyqLv);
        if (nextLv > curLv) pyqsChanged++;
        state.pyqStatus[pk] = {
          level: nextLv,
          practicedAt: nextLv > curLv ? day : (cur.practicedAt || day),
        };
        autoRev = { type: "pyq", key: pk, prevLevel: curLv, prevDate: cur.practicedAt || "", nextLevel: nextLv };
      } else {
        const baseId = task.ladderId || id;
        if (!seenLadder.has(baseId)) {
          seenLadder.add(baseId);
          snap.revLadder[baseId] = state.revLadder[baseId] ? JSON.parse(JSON.stringify(state.revLadder[baseId])) : null;
        }
        const cur = state.revLadder[baseId];
        const curLv = Number(cur?.level) || 0;
        const nextLv = Math.max(curLv, targetCompLv);
        state.revLadder[baseId] = {
          level: nextLv,
          revisedAt: day,
          title: String(task.title || cur?.title || "").replace(/^Revise:\s*/i, "").trim(),
          subject: task.subject || cur?.subject || "PY",
          kind: String(task.baseKind || task.kind || cur?.kind || "TASK").trim(),
          isCustom: !!(task.isCustom || cur?.isCustom),
          filterText: task.filterText || cur?.filterText || "",
        };
        autoRev = { type: "ladder", key: baseId, prevLevel: curLv, prevRec: cur || null, nextLevel: nextLv };
      }

      if (state.todoSnooze && state.todoSnooze[id]) {
        if (!(id in snap.todoSnooze)) snap.todoSnooze[id] = JSON.parse(JSON.stringify(state.todoSnooze[id]));
        delete state.todoSnooze[id];
      }
      if (!(id in snap.todoDone)) {
        snap.todoDone[id] = state.todoDone[day][id] ? JSON.parse(JSON.stringify(state.todoDone[day][id])) : null;
      }
      state.todoDone[day][id] = {
        done: true,
        doneAt: nowIso,
        title: String(task.title || "").trim(),
        kind: String(task.kind || "").trim(),
        subject: task.subject || "PY",
        targetCode: task.targetCode || "",
        pyqKey: task.pyqKey || "",
        pyqSubj: task.pyqSubj || "",
        pyqQuery: task.pyqQuery || "",
        filterText: task.filterText || "",
        ladderId: task.ladderId || "",
        autoRev,
      };
      count++;
    });

    if (count > 0) save();
    return { count, compsChanged, pyqsChanged, snap };
  }

  /** Restore a snapshot returned by bulkMarkTodosStudied() in a single save() call. */
  function restoreBulkTodoSnapshot(snap) {
    if (!snap || typeof snap !== "object") return false;
    const day = snap.date;
    Object.entries(snap.mastery || {}).forEach(([code, rec]) => {
      const curNote = state.mastery[code]?.note || "";
      if (!rec) {
        if (curNote) state.mastery[code] = { level: 0, revisedAt: "", note: curNote };
        else delete state.mastery[code];
      } else {
        state.mastery[code] = { ...rec, note: rec.note !== undefined ? rec.note : curNote };
      }
    });
    Object.entries(snap.pyqStatus || {}).forEach(([pk, rec]) => {
      if (!rec) delete state.pyqStatus[pk];
      else state.pyqStatus[pk] = { ...rec };
    });
    Object.entries(snap.revLadder || {}).forEach(([lid, rec]) => {
      if (!rec) delete state.revLadder[lid];
      else state.revLadder[lid] = rec;
    });
    Object.entries(snap.customTodos || {}).forEach(([id, rec]) => {
      const ct = (state.customTodos || []).find((x) => x.id === id);
      if (ct && rec) {
        ct.done = !!rec.done;
        ct.doneAt = rec.doneAt || "";
      }
    });
    Object.entries(snap.todoSnooze || {}).forEach(([id, rec]) => {
      if (!state.todoSnooze) state.todoSnooze = {};
      if (rec) state.todoSnooze[id] = rec;
    });
    if (day && state.todoDone && state.todoDone[day]) {
      Object.entries(snap.todoDone || {}).forEach(([id, rec]) => {
        if (!rec) delete state.todoDone[day][id];
        else state.todoDone[day][id] = rec;
      });
      if (!Object.keys(state.todoDone[day]).length) delete state.todoDone[day];
    }
    save();
    return true;
  }

  function wakeTodo(taskId, isCustom) {
    if (!taskId) return;
    if (isCustom) {
      const item = (state.customTodos || []).find((t) => t.id === taskId);
      if (item) item.date = getRefDate();
    }
    if (state.todoSnooze && state.todoSnooze[taskId]) {
      delete state.todoSnooze[taskId];
    }
    save();
  }

  function exportJSON() {
    return JSON.stringify(state, null, 2);
  }

  function importJSON(rawText) {
    const parsed = JSON.parse(rawText);
    saveSnapshot("Before JSON import");
    state = mergeDefaults(parsed);
    document.documentElement.setAttribute("data-theme", state.theme);
    save();
  }

  function resetAll() {
    saveSnapshot("Before reset all");
    const theme = state.theme;
    state = defaultState();
    state.theme = theme;
    save();
  }

  global.PY1Store = {
    todayISO,
    get,
    getRefDate,
    subscribe,
    setTheme,
    updateProfile,
    setMastery,
    bulkSetMastery,
    restoreMasterySnapshot,
    setPyqStatus,
    toggleClassCheck,
    upsertMark,
    deleteMark,
    setAttendance,
    addStudyLog,
    upsertExam,
    deleteExam,
    ensureCalendarExams,
    toggleTodoDone,
    bulkMarkTodosStudied,
    restoreBulkTodoSnapshot,
    addCustomTodo,
    toggleCustomTodo,
    deleteCustomTodo,
    setTodoSnooze,
    wakeTodo,
    exportJSON,
    importJSON,
    saveSnapshot,
    getSnapshots,
    restoreSnapshot,
    getBestBackup,
    stateWeight,
    applyCloudState,
    resetAll,
  };
})(window);
