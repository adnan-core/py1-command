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
    // Only count USER-added / edited exams (exclude untouched auto-seeded cal_* exams!)
    const userExams = (st.exams || []).filter((e) => e && e.source !== "calendar" && !String(e.id || "").startsWith("cal_")).length;
    const att = st.attendance || {};
    const hasAtt = ["AN", "PY", "BC"].some((s) => {
      const a = att[s] || {};
      return (Number(a.thAtt) || 0) > 0 || (Number(a.thTot) || 0) > 0 || (Number(a.prAtt) || 0) > 0 || (Number(a.prTot) || 0) > 0;
    }) ? 1 : 0;
    return mastery + pyq + marks + checks + logs + customTodos + todoDone + userExams + hasAtt;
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
    const id = taskMeta.id;
    const prev = state.todoDone[day][id];
    if (prev && prev.done) {
      delete state.todoDone[day][id];
      if (!Object.keys(state.todoDone[day]).length) delete state.todoDone[day];
    } else {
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
      };
    }
    save();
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
    if (!item) return;
    item.done = !item.done;
    item.doneAt = item.done ? new Date().toISOString() : "";
    // Also mirror completion in todoDone for streak tracking on the reference day
    const day = getRefDate();
    if (item.done) {
      if (!state.todoDone[day] || typeof state.todoDone[day] !== "object") state.todoDone[day] = {};
      state.todoDone[day][item.id] = {
        done: true,
        doneAt: item.doneAt,
        title: item.title,
        kind: `CUSTOM · ${item.priority}`,
        subject: item.subject,
        isCustom: true,
      };
    } else if (state.todoDone[day]?.[item.id]) {
      delete state.todoDone[day][item.id];
      if (!Object.keys(state.todoDone[day]).length) delete state.todoDone[day];
    }
    save();
  }

  function deleteCustomTodo(id) {
    state.customTodos = state.customTodos.filter((t) => t.id !== id);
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
