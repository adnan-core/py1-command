/* PY1 Command — Main Application Controller (Standalone Static SPA)
 * Zero external runtime dependencies. Strictly rectangular BBS UI.
 */
(function () {
  const Store = window.PY1Store;
  const Sync = window.PY1Sync;
  const Engine = window.PY1Engine;

  const ui = {
    tab: "dashboard",
    data: null,
    // Schedule filters
    schedMonth: "ALL",
    schedSubj: "ALL",
    schedType: "ALL",
    schedQuery: "",
    schedWindow: "UPCOMING", // UPCOMING | ALL | PAST
    schedExpandRaw: {},
    // CBME filters
    compSubj: "AN",
    compTopic: "ALL",
    compCore: "ALL",
    compMode: "ALL", // ALL | PRAC | HISTO
    compSched: "ALL",
    compStatus: "ALL",
    compQuery: "",
    compLimit: 60,
    // Exam & PYQs filters
    examSub: "PLANNER", // PLANNER | SPRINT | CALENDAR | PYQS | BLUEPRINT
    sprintWindow: "90", // 14 | 30 | 90
    sprintExam: "ALL",
    sprintHideEmpty: false,
    pyqSubj: "PY",
    pyqChap: "ALL",
    pyqTier: "ALL",
    pyqStatus: "ALL",
    pyqQuery: "",
    pyqOpen: {},
    pyqLimit: 50,
    // Marks filter
    marksSubj: "ALL",
    // Daily to-do UI
    todoSubj: "MIX", // MIX | AN | PY | BC
    todoQuery: "",
    todoLimit: 30,
    todoExtra: [],
    todoMatched: [],
    showDoneToday: true,
    showSnoozed: false,
    showCoach: false,
    lastBulkUndo: null, // { prev, label, count, subj, beforePct, afterPct }
    lastTodoBulkUndo: null, // { snap, label, count, subj }
  };

  function restoreSearchFocus(id, start, end) {
    const el = document.getElementById(id);
    if (!el) return;
    el.focus();
    try {
      const s = typeof start === "number" ? start : el.value.length;
      const e = typeof end === "number" ? end : s;
      el.setSelectionRange(s, e);
    } catch (_) {}
  }

  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function toast(msg, ms) {
    const host = document.getElementById("toastHost");
    if (!host) return;
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    host.appendChild(el);
    setTimeout(() => el.remove(), ms || 2200);
  }

  function formatTopicRange(subj, topicNums) {
    if (!topicNums || !topicNums.length) return "";
    const sorted = Array.from(new Set(topicNums)).sort((a, b) => a - b);
    if (sorted.length === 1) return `${subj}${sorted[0]}`;
    const isContig = sorted.every((n, i) => i === 0 || n === sorted[i - 1] + 1);
    if (isContig) return `${subj}${sorted[0]}–${subj}${sorted[sorted.length - 1]}`;
    return sorted.length <= 4 ? sorted.map((n) => `${subj}${n}`).join(", ") : `${subj}${sorted[0]}..${subj}${sorted[sorted.length - 1]}`;
  }

  function applyBulkMasteryWithFeedback(codes, targetLevel, mode, scopeLabel, subj, ev, opts) {
    const st = Store.get();
    const unique = Array.from(new Set((codes || []).filter(Boolean)));
    if (!unique.length) return null;

    const wouldChange = unique.filter((code) => {
      const cur = Number(st.mastery[code]?.level) || 0;
      const next = mode === "bump" ? Math.min(4, cur + 1) : Math.max(cur, Number(targetLevel) || 0);
      return next > cur;
    }).length;

    const actLabel = mode === "bump" ? "+1 level" : `L${targetLevel} (${Engine.MASTERY_LABELS[targetLevel]})`;
    if (wouldChange === 0) {
      toast(mode === "bump"
        ? `All ${unique.length} competencies in ${scopeLabel} are already L4 (Mastered)`
        : `All ${unique.length} competencies in ${scopeLabel} are already at L${targetLevel}+`);
      return null;
    }

    if (!(opts && opts.skipConfirm) && wouldChange > 25) {
      const ok = window.confirm(`Raise ${wouldChange} competencies in "${scopeLabel}" to ${actLabel}?\n\nHigher mastery levels are kept untouched, and you can undo right after.`);
      if (!ok) return null;
    }

    const beforeStats = ev.subjectStats[subj];
    const res = Store.bulkSetMastery(unique, targetLevel, { mode, date: ev.refDate || Store.getRefDate() });
    if (!res.changed) return null;

    const afterEv = Engine.evaluate(ui.data, Store.get());
    const afterStats = afterEv.subjectStats[subj];
    ui.lastBulkUndo = {
      prev: res.prev,
      label: scopeLabel,
      count: res.changed,
      subj,
      beforeReadiness: beforeStats?.readiness ?? 0,
      afterReadiness: afterStats?.readiness ?? 0,
      beforeComp: beforeStats?.compPct ?? 0,
      afterComp: afterStats?.compPct ?? 0,
    };

    const rDelta = `${beforeStats ? beforeStats.readiness.toFixed(1) : "—"}% → ${afterStats ? afterStats.readiness.toFixed(1) : "—"}%`;
    const cDelta = `${beforeStats ? beforeStats.compPct.toFixed(0) : "—"}% → ${afterStats ? afterStats.compPct.toFixed(0) : "—"}%`;
    toast(`Updated ${res.changed} comps · ${subj} Readiness ${rDelta} (CBME ${cDelta})`, 4200);
    return { res, afterEv, beforeStats, afterStats };
  }

  function fmtDateShort(iso) {
    if (!iso) return "";
    const d = new Date(iso + "T00:00:00");
    return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
  }

  function subjBadge(s) {
    if (s === "AN") return `<span class="badge badge-an">AN</span>`;
    if (s === "PY") return `<span class="badge badge-py">PY</span>`;
    if (s === "BC") return `<span class="badge badge-bc">BC</span>`;
    return `<span class="badge">${esc(s)}</span>`;
  }

  function barClsForPct(pct) {
    if (pct >= 70) return "ok";
    if (pct >= 50) return "";
    if (pct >= 40) return "warn";
    return "danger";
  }

  function setTab(tab) {
    ui.tab = tab;
    document.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-tab") === tab);
    });
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function openModal(title, bodyHtml, footHtml) {
    const host = document.getElementById("modalHost");
    host.innerHTML = `
      <div class="backdrop" id="modalBackdrop">
        <div class="modal" role="dialog" aria-modal="true">
          <div class="modal-head">
            <h3 class="modal-title">${esc(title)}</h3>
            <button class="btn btn-xs" id="modalCloseBtn" aria-label="Close" style="padding:3px 5px;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="square"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
          </div>
          <div class="modal-body">${bodyHtml}</div>
          ${footHtml ? `<div class="modal-foot">${footHtml}</div>` : ""}
        </div>
      </div>
    `;
    document.getElementById("modalCloseBtn").onclick = closeModal;
    document.getElementById("modalBackdrop").onclick = (e) => {
      if (e.target.id === "modalBackdrop") closeModal();
    };
  }

  let activeTimerId = null;

  function closeModal() {
    if (activeTimerId) { clearInterval(activeTimerId); activeTimerId = null; }
    document.getElementById("modalHost").innerHTML = "";
  }

  function downloadICS(classesOnly) {
    const st = Store.get();
    const batch = st.profile.batch || "B1";
    const res = Engine.buildICS(ui.data.calendar, st.exams, ui.data.schedule, batch, { classesOnly: !!classesOnly });
    const blob = new Blob([res.text], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = classesOnly
      ? `py1-classes-batch-${batch}-${Store.todayISO()}.ics`
      : `py1-full-calendar-batch-${batch}-${Store.todayISO()}.ics`;
    a.click();
    URL.revokeObjectURL(url);
    toast(`Exported ${res.classCount} Batch ${batch} classes (${res.eventCount} total events)`);
  }

  function openPyqTimerModal(subj, chapter, topicObj, key, defaultMins) {
    const totalSecInit = (defaultMins || 10) * 60;
    let remaining = totalSecInit;
    let running = false;

    const fmt = (sec) => `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
    const qText = topicObj.questions?.[0]?.text || `Write a structured exam answer on: ${topicObj.topic}`;

    const body = `
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
        ${subjBadge(subj)}
        <span class="badge ${topicObj.tier === "HOT" ? "badge-hot" : topicObj.tier === "WARM" ? "badge-warm" : "badge-cold"}">${esc(topicObj.tier)} ${topicObj.count}×</span>
        <span class="badge">${esc(topicObj.type)}</span>
        <span class="muted mono" style="font-size:10.5px;">${esc(chapter)}</span>
      </div>
      <div class="callout" style="font-size:12.5px;"><strong>${esc(topicObj.topic)}</strong><div class="text-2" style="margin-top:4px;">${esc(qText)}</div></div>
      <div class="timer-face" id="pyqTimerFace">${fmt(remaining)}</div>
      <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
        <button class="btn btn-primary btn-sm" id="pyqTimerStartBtn">Start</button>
        <button class="btn btn-sm" id="pyqTimerResetBtn">Reset</button>
        <button class="btn btn-xs" data-pt-mins="7">7m SAQ</button>
        <button class="btn btn-xs" data-pt-mins="15">15m LAQ</button>
      </div>
      <div>
        <div class="label">Self-Rubric Checklist (25% each)</div>
        <div class="list-stack" style="gap:6px;">
          <label class="check-row" style="font-size:12px;"><input type="checkbox" class="pt-rub"> Core definition / classification / structure covered</label>
          <label class="check-row" style="font-size:12px;"><input type="checkbox" class="pt-rub"> Neat labelled diagram / flowchart / graph drawn</label>
          <label class="check-row" style="font-size:12px;"><input type="checkbox" class="pt-rub"> Clinical / applied correlation included</label>
          <label class="check-row" style="font-size:12px;"><input type="checkbox" class="pt-rub"> Finished clearly within time limit</label>
        </div>
      </div>
      <label class="check-row" style="font-size:11.5px;color:var(--muted);">
        <input type="checkbox" id="ptAlsoMark"> Also record score as a Self-Quiz mark (optional)
      </label>
    `;
    openModal(`Timed Answer Practice · ${subj}`, body, `
      <button class="btn" id="ptCancelBtn">Close</button>
      <button class="btn btn-primary" id="ptFinishBtn">Finish &amp; Log</button>
    `);

    const face = document.getElementById("pyqTimerFace");
    const startBtn = document.getElementById("pyqTimerStartBtn");
    const updateFace = () => {
      face.textContent = fmt(remaining);
      face.classList.toggle("is-low", remaining <= 60);
    };
    startBtn.onclick = () => {
      if (running) {
        clearInterval(activeTimerId);
        activeTimerId = null;
        running = false;
        startBtn.textContent = "Resume";
      } else {
        running = true;
        startBtn.textContent = "Pause";
        activeTimerId = setInterval(() => {
          if (remaining > 0) { remaining--; updateFace(); }
          else {
            clearInterval(activeTimerId);
            activeTimerId = null;
            running = false;
            startBtn.textContent = "Done";
            toast("Time is up! Grade yourself below.");
          }
        }, 1000);
      }
    };
    document.getElementById("pyqTimerResetBtn").onclick = () => {
      if (activeTimerId) { clearInterval(activeTimerId); activeTimerId = null; }
      running = false;
      remaining = totalSecInit;
      startBtn.textContent = "Start";
      updateFace();
    };
    document.querySelectorAll("[data-pt-mins]").forEach((b) => {
      b.onclick = () => {
        if (activeTimerId) { clearInterval(activeTimerId); activeTimerId = null; }
        running = false;
        remaining = Number(b.getAttribute("data-pt-mins")) * 60;
        startBtn.textContent = "Start";
        updateFace();
      };
    });
    document.getElementById("ptCancelBtn").onclick = closeModal;
    document.getElementById("ptFinishBtn").onclick = () => {
      const checked = document.querySelectorAll(".pt-rub:checked").length;
      const pct = checked * 25;
      const elapsedMins = Math.max(5, Math.round((totalSecInit - remaining) / 60) || Math.round(totalSecInit / 60));
      Store.addStudyLog(elapsedMins, subj, `Timed PYQ: ${topicObj.topic} (${pct}%)`);
      const nextLv = pct >= 75 ? 3 : pct >= 50 ? 2 : 1;
      Store.setPyqStatus(key, nextLv);
      if (document.getElementById("ptAlsoMark").checked) {
        Store.upsertMark({
          subject: subj,
          type: "Self-Quiz",
          title: `PYQ Drill: ${topicObj.topic}`,
          obtained: checked,
          max: 4,
          topicTags: [chapter, topicObj.topic],
          notes: `Timed practice (${elapsedMins}m) — self-rubric ${pct}%`,
        });
      }
      toast(`Logged ${elapsedMins}m · PYQ → ${Engine.PYQ_LABELS[nextLv]} (${pct}%)`);
      closeModal();
      render();
    };
  }

  /* -----------------------------------------------------------------------
   * MODALS: Competency Drawer, Marks Logger, Settings/Backup, Study Timer
   * ----------------------------------------------------------------------- */
  function normMedText(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/[–—\-\/(),.;:]+/g, " ")
      .replace(/\bhaem/g, "hem")
      .replace(/\banaem/g, "anem")
      .replace(/\boedema/g, "edema")
      .replace(/\bfoet/g, "fet")
      .replace(/\boesophag/g, "esophag")
      .replace(/\bpaediat/g, "pediat")
      .replace(/\bdiarrhoe/g, "diarrhe")
      .replace(/\banaesthe/g, "anesthe")
      .replace(/\bglycaem/g, "glycem")
      .replace(/\blipidaem/g, "lipidem")
      .replace(/\bischaem/g, "ischem")
      .replace(/\bleuc/g, "leuk")
      .replace(/\btumour/g, "tumor")
      .replace(/\bfibre/g, "fiber")
      .replace(/\bcentre/g, "center")
      .replace(/\s+/g, " ")
      .trim();
  }

  // High-precision clinical-correlate & wording bridge for NMC CBME 2024
  const CBME_SYNONYMS = [
    { re: /\bgeneral histology\b/, codes: ["AN65.1", "AN66.1", "AN67.1", "AN68.1", "AN70.2", "AN71.1", "AN71.2"], phrases: ["epithelium", "connective tissue", "cartilage"] },
    { re: /\bupper limb\b/, codes: ["AN10.3", "AN10.6", "AN10.13", "AN11.4", "AN12.4", "AN12.8", "AN12.13"], phrases: ["brachial plexus", "carpal tunnel", "claw hand", "wrist drop"] },
    { re: /\bradial nerve\b/, codes: ["AN11.4", "AN12.13", "AN12.12"], phrases: ["saturday night paralysis", "wrist drop"] },
    { re: /\bulnar nerve\b/, codes: ["AN12.8", "AN12.7"], phrases: ["claw hand"] },
    { re: /\bmedian nerve\b|\bcarpal tunnel\b/, codes: ["AN12.4", "AN12.3"], phrases: ["carpal tunnel syndrome"] },
    { re: /\baxillary nerve\b|\bshoulder dislocation\b/, codes: ["AN10.13", "AN10.12"], phrases: ["injury to axillary nerve", "shoulder joint"] },
    { re: /\bbrachial plexus\b|\berb\b|\bklumpke\b/, codes: ["AN10.3", "AN10.5", "AN10.6"], phrases: ["brachial plexus", "erb", "klumpke"] },
    { re: /\bwinging of scapula\b|\blong thoracic\b/, codes: ["AN10.11"], phrases: ["serratus anterior"] },
    { re: /\bmastication\b|\btemporomandibular\b|\btmj\b/, codes: ["AN33.2", "AN33.3", "AN33.5"], phrases: ["temporomandibular joint", "muscles of mastication"] },
    { re: /\bfacial nerve\b|\bbell\b/, codes: ["AN28.4", "AN28.7"], phrases: ["facial nerve", "facial nerve palsy"] },
    { re: /\bparotid\b/, codes: ["AN28.9", "AN28.10"], phrases: ["parotid"] },
    { re: /\bthyroid\b/, codes: ["AN35.2"], phrases: ["thyroid gland"] },
    { re: /\bcavernous sinus\b/, codes: ["AN30.3"], phrases: ["cavernous sinus"] },
    { re: /\bkaryotyp|\bchromosomal abnormal|\bchromosomal aberr/, codes: ["AN73.2", "AN75.5", "AN75.1"], phrases: ["karyotyping", "chromosomal aberrations"] },
    { re: /\bdown syndrome\b|\bturner\b|\bklinefelter\b/, codes: ["AN75.3"], phrases: ["down syndrome", "turner", "klinefelter"] },
    { re: /\bgametogenes|\bspermatogenes|\boogenes/, codes: ["AN77.3"], phrases: ["gametogenesis", "spermatogenesis", "oogenesis"] },
    { re: /\bplacenta\b|\btrophoblast\b|\bdecidua\b/, codes: ["AN80.1", "AN80.3"], phrases: ["placenta"] },
    { re: /\berythropoies/, codes: ["PY2.4"], phrases: ["erythropoiesis"] },
    { re: /\bhemostas|\bcoagulation\b|\bclotting\b|\bfibrinolys/, codes: ["PY2.9"], phrases: ["hemostasis", "coagulation"] },
    { re: /\bblood group|\btransfusion\b|\berythroblastosis/, codes: ["PY2.10", "PY2.11"], phrases: ["blood group"] },
    { re: /\bresting membrane potential\b|\brmp\b/, codes: ["PY1.7"], phrases: ["resting membrane potential"] },
    { re: /\baction potential\b/, codes: ["PY1.7", "PY3.7"], phrases: ["action potential"] },
    { re: /\bexcitation contraction\b|\bsarcomere\b|\bsliding filament\b/, codes: ["PY3.7"], phrases: ["molecular basis of muscle contraction"] },
    { re: /\bmyasthenia\b|\bneuromuscular junction\b|\bnmj\b/, codes: ["PY3.5", "PY3.4"], phrases: ["myasthenia gravis", "neuromuscular junction"] },
    { re: /\bcardiac cycle\b|\bwiggers\b/, codes: ["PY5.4"], phrases: ["cardiac cycle"] },
    { re: /\bcardiac output\b|\bfrank starling\b/, codes: ["PY5.10"], phrases: ["cardiac output"] },
    { re: /\bparkinson|\bbasal ganglia\b/, codes: ["PY10.12"], phrases: ["basal ganglia"] },
    { re: /\baphasia\b/, codes: ["PY10.18"], phrases: ["clinical alterations in speech"] },
    { re: /\bcushing|\baddison|\badrenal cortex\b|\bcortisol\b/, codes: ["PY8.4"], phrases: ["adrenal"] },
    { re: /\bhypoparathyroid|\bhyperparathyroid|\bparathyroid\b/, codes: ["PY8.5"], phrases: ["parathyroid"] },
    { re: /\bplacenta\b/, codes: ["PY9.7"], phrases: ["pregnancy"] },
    { re: /\becg\b|\belectrocardiogra/, codes: ["PY5.5", "PY5.6"], phrases: ["ecg", "electrocardiogram"] },
    { re: /\bbaroreceptor|\bblood pressure regulation\b|\brenin angiotensin\b/, codes: ["PY5.11"], phrases: ["regulation of blood pressure", "factors affecting blood pressure"] },
    { re: /\bcoronary circulation\b|\bcerebral circulation\b|\bregional circulation\b/, codes: ["PY5.12"], phrases: ["regional circulation"] },
    { re: /\benzyme inhibition\b|\bcompetitive\b|\bnon competitive\b|\bmichaelis\b/, codes: ["BC2.3"], phrases: ["enzyme inhibition"] },
    { re: /\bisoenzym|\bldh\b|\bck mb\b|\bcardiac marker|\bserum enzyme/, codes: ["BC2.4", "BC2.5", "BC2.1"], phrases: ["isoenzyme", "serum enzymes"] },
    { re: /\bblood glucose\b|\bdiabetes mellitus\b|\bhba1c\b|\bglucose homeostasis\b|\bhyperglycemia\b/, codes: ["BC3.5"], phrases: ["blood glucose regulation", "glucose homeostasis"] },
    { re: /\bglycolysis\b|\bgluconeogenes|\bhmp shunt\b|\btca cycle\b|\bkrebs\b|\bcitri/, codes: ["BC3.3", "BC3.4"], phrases: ["glycolysis", "gluconeogenesis", "hmp", "tca"] },
    { re: /\bglycogen\b|\bglycogenos|\bglycogenolys|\bvon gierke\b/, codes: ["BC3.3"], phrases: ["glycogen"] },
    { re: /\bketone\b|\bketos|\bketoacidos|\bketogenes/, codes: ["BC4.3"], phrases: ["ketone bodies", "fatty acid oxidation"] },
    { re: /\bbeta oxidation\b|\bfatty acid oxidation\b|\bcarnitine\b/, codes: ["BC4.3"], phrases: ["fatty acid oxidation"] },
    { re: /\blipoprotein|\bldl\b|\bhdl\b|\bchylomicron|\batheroscleros/, codes: ["BC4.5", "BC4.4"], phrases: ["lipoprotein", "cholesterol"] },
    { re: /\bammonia\b|\burea cycle\b|\bhyperammonem/, codes: ["BC5.6"], phrases: ["detoxification of ammonia", "ammonia toxicity"] },
    { re: /\bcatecholamine|\bphenylalanine\b|\btyrosine\b|\btryptophan\b|\bserotonin\b|\bniacin\b/, codes: ["BC5.7"], phrases: ["specialized products", "phenylalanine", "tyrosine", "tryptophan"] },
    { re: /\bprostaglandin|\beicosanoid|\baspirin\b/, codes: ["BC4.6"], phrases: ["eicosanoids"] },
    { re: /\bphospholipid|\bsurfactant\b|\blecithin\b/, codes: ["BC4.1"], phrases: ["classes of lipids"] },
    { re: /\bporphyr|\bheme synthes|\bhem synthes|\bjaundice\b|\bbilirubin\b|\bvan den bergh\b/, codes: ["BC5.8", "BC14.13"], phrases: ["haem", "bilirubin", "jaundice"] },
    { re: /\belectron transport\b|\boxidative phosphorylat|\bchemiosmotic\b/, codes: ["BC7.2"], phrases: ["electron transport", "oxidative phosphorylation"] },
    { re: /\bacid base\b|\bmetabolic acidos|\bmetabolic alkalos|\brespiratory acidos|\banion gap\b/, codes: ["BC9.3"], phrases: ["normal ph", "acid base"] },
    { re: /\bvitamin d\b|\bvitamin a\b|\bvitamin b12\b|\bfolate\b|\bfolic acid\b|\bthiamine\b|\bvitamin c\b|\bvitamin k\b|\bvitamin\b/, codes: ["BC8.1"], phrases: ["vitamin"] },
    { re: /\bgout\b|\bpurine\b|\bhyperuricem|\bpyrimidine\b|\bsalvage\b/, codes: ["BC10.2", "BC10.3"], phrases: ["purines", "salvage pathway"] },
    { re: /\btranslation\b|\btranscription\b|\breplication\b|\blac operon\b|\brecombinant dna\b|\bpcr\b/, codes: ["BC10.4", "BC10.7"], phrases: ["replication", "transcription", "translation", "pcr"] },
  ];

  const _idfCache = {};
  function getSubjectIdf(subj) {
    if (_idfCache[subj]) return _idfCache[subj];
    const comps = (ui.data?.competencies?.competencies || []).filter((c) => !subj || c.subject === subj);
    const df = {};
    comps.forEach((c) => {
      const seen = new Set(normMedText(`${c.topicTitle} ${c.description}`).split(" ").filter((t) => t.length >= 3));
      seen.forEach((t) => { df[t] = (df[t] || 0) + 1; });
    });
    const N = Math.max(1, comps.length);
    const idf = {};
    Object.keys(df).forEach((t) => {
      idf[t] = Math.log((N + 1) / (df[t] + 1)) + 0.5;
    });
    _idfCache[subj] = idf;
    return idf;
  }

  function findCompetenciesForText(subj, text, limit) {
    const maxOut = limit || 4;
    const comps = (ui.data?.competencies?.competencies || []).filter((c) => !subj || c.subject === subj);
    const normQ = normMedText(text);
    if (!normQ) return [];

    const idf = getSubjectIdf(subj);
    const stop = new Set([
      "about", "above", "after", "again", "against", "among", "apply", "basic", "being", "below", "between",
      "causes", "clinical", "common", "compare", "concept", "define", "describe", "different", "discuss",
      "effect", "effects", "enumerate", "examples", "explain", "features", "function", "functions", "general",
      "given", "human", "identify", "important", "including", "level", "mechanism", "medical", "methods",
      "normal", "notes", "other", "overview", "parts", "patient", "physiological", "physiology", "anatomy",
      "biochemistry", "principles", "process", "properties", "regulation", "relation", "relations", "role",
      "short", "significance", "state", "structure", "synthesis", "system", "their", "these", "those",
      "types", "under", "using", "value", "values", "which", "while", "write", "factor", "factors",
      "disorder", "disorders", "disease", "diseases", "syndrome", "basis", "pathway", "pathways", "metabolism",
    ]);

    const exactCodes = new Set(Engine.parseCodesFromText(text || ""));
    const synCodes = new Set();
    const synPhrases = [];
    CBME_SYNONYMS.forEach((syn) => {
      if (syn.re.test(normQ)) {
        (syn.codes || []).forEach((cd) => { if (!subj || cd.startsWith(subj)) synCodes.add(cd); });
        (syn.phrases || []).forEach((ph) => synPhrases.push(normMedText(ph)));
      }
    });

    // Extract unique non-stop tokens + bigrams from topic text ONLY
    const qTokens = Array.from(new Set(normQ.split(" ").filter((t) => t.length >= 3 && !stop.has(t))));
    const rawWords = normQ.split(" ").filter((t) => t.length >= 3);
    const bigrams = [];
    for (let i = 0; i < rawWords.length - 1; i++) {
      if (stop.has(rawWords[i]) && stop.has(rawWords[i + 1])) continue;
      bigrams.push(`${rawWords[i]} ${rawWords[i + 1]}`);
    }

    const scored = [];
    comps.forEach((c) => {
      const descNorm = normMedText(c.description);
      const titleNorm = normMedText(c.topicTitle);
      const fullNorm = `${titleNorm} ${descNorm}`;
      let score = 0;

      if (exactCodes.has(c.code)) score += 100;
      if (synCodes.has(c.code)) score += 45;

      synPhrases.forEach((ph) => {
        if (ph && descNorm.includes(ph)) score += 20;
      });

      // Exact bigram match in description (very high precision!)
      bigrams.forEach((bg) => {
        if (descNorm.includes(bg)) score += 12;
      });

      // IDF-weighted token match (description first; ignore broad topicTitle padding!)
      let matchedTokens = 0;
      qTokens.forEach((tok) => {
        const w = idf[tok] || 0;
        if (w < 1.3) return; // skip overly common subject-wide words
        const stem = tok.length >= 6 ? tok.slice(0, tok.length - 2) : tok;
        const reHit = fullNorm.includes(tok) || (stem.length >= 5 && descNorm.includes(stem));
        if (reHit) {
          matchedTokens++;
          score += descNorm.includes(tok) || (stem.length >= 5 && descNorm.includes(stem)) ? w * 1.6 : w * 0.5;
        }
      });

      // Reject weak coincidental single-generic-word matches
      if (exactCodes.has(c.code) || synCodes.has(c.code) || score >= 6.0 || (matchedTokens >= 1 && score >= 4.2)) {
        scored.push({ comp: c, score: score + (c.core ? 0.25 : 0) });
      }
    });

    scored.sort((a, b) => b.score - a.score);
    if (!scored.length) return [];

    // Keep only genuinely relevant matches relative to the #1 hit (never pad with noise!)
    const topScore = scored[0].score;
    const minRel = topScore >= 40 ? Math.max(12, topScore * 0.35) : Math.max(4.5, topScore * 0.55);
    return scored
      .filter((s, idx) => idx === 0 || s.score >= minRel)
      .slice(0, maxOut)
      .map((s) => s.comp);
  }

  function openTodoDetailModal(task, ev) {
    if (!task) return;
    const st = Store.get();
    const comps = ui.data.competencies.competencies;
    const parts = [];

    // Header tags
    parts.push(`
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
        ${task.priority ? `<span class="prio-tag ${esc(task.gradeCls || "")}" title="${esc(task.gradeLabel || "")} (score ${task.priority})">${esc(task.grade || Engine.priorityGrade(task.priority).grade)}</span>` : ""}
        ${subjBadge(task.subject)}
        <span class="badge ${task.done ? "badge-ok" : (task.kindCls || "")}">${esc(task.done ? "DONE" : (task.kind || "TASK"))}</span>
        ${task.nextExamInfo ? `<span class="todo-exam-hint ${task.nextExamInfo.daysLeft <= 3 ? "is-urgent" : task.nextExamInfo.daysLeft <= 14 ? "is-soon" : ""}" title="${esc(task.nextExamInfo.name)} (${esc(task.nextExamInfo.date)})">↗ ${esc(task.nextExamInfo.shortName)} · ${task.nextExamInfo.daysLeft === 0 ? "TODAY" : `${task.nextExamInfo.daysLeft}d`}</span>` : ""}
      </div>
      <div>
        <div class="label">To-Do Item</div>
        <div style="font-size:14px;font-weight:700;line-height:1.35;">${esc(task.title)}</div>
        ${task.reason ? `<div class="muted" style="font-size:12px;margin-top:4px;">${esc(task.reason)}</div>` : ""}
      </div>
    `);

    const renderCompCard = (c, isPrimary) => {
      const m = st.mastery[c.code] || { level: 0, note: "" };
      const si = ev.schedIdx.map[c.code];
      return `
        <div class="card card-tight" style="${isPrimary ? "border-left:3px solid var(--" + c.subject.toLowerCase() + ");" : ""}">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:5px;">
            <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
              <span class="badge badge-accent">${esc(c.code)}</span>
              <span class="badge">${c.core ? "CORE" : "NON-CORE"}</span>
              ${c.domain ? `<span class="badge">${esc(c.domain)}</span>` : ""}
              ${c.level ? `<span class="badge">${esc(c.level)}</span>` : ""}
              <span class="badge ${m.level >= 3 ? "badge-ok" : m.level >= 1 ? "badge-warn" : "badge-cold"}">L${m.level} ${esc(Engine.MASTERY_LABELS[m.level])}</span>
            </div>
            <button class="btn btn-xs" data-tdm-open-comp="${esc(c.code)}">Open</button>
          </div>
          <div class="label" style="margin-bottom:3px;">Topic ${c.topicNum} · ${esc(c.topicTitle)}</div>
          <div style="font-size:13px;line-height:1.45;font-weight:500;">${esc(c.description)}</div>
          ${(c.tlm || c.assessment || si) ? `
            <div class="row-meta" style="margin-top:6px;">
              ${c.tlm ? `<span class="badge">TLM: ${esc(c.tlm)}</span>` : ""}
              ${c.assessment ? `<span class="badge">Assess: ${esc(c.assessment)}</span>` : ""}
              ${si?.lastDate ? `<span class="badge">Last class: ${esc(si.lastDate)}</span>` : ""}
            </div>
          ` : ""}
          ${m.note ? `<div class="muted" style="font-size:11.5px;margin-top:5px;">Note: ${esc(m.note)}</div>` : ""}
        </div>
      `;
    };

    // Case 1: Task directly references a CBME competency (and possibly additional codes in reason/session)
    let primaryComp = null;
    if (task.targetCode) {
      primaryComp = comps.find((c) => c.code === task.targetCode) || null;
      const extraCodes = [];
      const seenCodes = new Set(primaryComp ? [primaryComp.code] : []);
      if (task.id && task.id.startsWith("pre_")) {
        const matchSess = (ev.upcomingSessions || []).find((u) => `pre_${u.date}_${u.time}_${u.subject}` === task.id);
        const sessCodes = matchSess ? [...(matchSess.unprepped || []), ...(matchSess.codes || [])] : [];
        sessCodes.forEach((cd) => {
          if (!seenCodes.has(cd)) { seenCodes.add(cd); extraCodes.push(cd); }
        });
      }
      Engine.parseCodesFromText(`${task.title || ""} ${task.reason || ""}`).forEach((cd) => {
        if (!seenCodes.has(cd)) { seenCodes.add(cd); extraCodes.push(cd); }
      });

      if (primaryComp) {
        parts.push(`
          <div>
            <div class="label">Competency to Cover</div>
            ${renderCompCard(primaryComp, true)}
          </div>
        `);
      }
      const extraComps = extraCodes.map((cd) => comps.find((c) => c.code === cd)).filter(Boolean);
      if (extraComps.length) {
        parts.push(`
          <div>
            <div class="label">Other Linked Competencies (${extraComps.length})</div>
            <div class="list-stack" style="gap:7px;">
              ${extraComps.map((c) => renderCompCard(c, false)).join("")}
            </div>
          </div>
        `);
      }
    }

    // Case 2: Task references a PYQ topic
    if (task.pyqKey && task.pyqSubj) {
      let matchedChap = "";
      let matchedTopic = null;
      (ui.data.pyqs[task.pyqSubj]?.chapters || []).forEach((ch) => {
        ch.topics.forEach((t) => {
          if (Engine.makePyqKey(task.pyqSubj, ch.chapter, t.topic) === task.pyqKey) {
            matchedChap = ch.chapter;
            matchedTopic = t;
          }
        });
      });
      if (matchedTopic) {
        const pLv = st.pyqStatus[task.pyqKey]?.level || 0;
        parts.push(`
          <div class="card card-tight" style="border-left:3px solid var(--${task.pyqSubj.toLowerCase()});">
            <div class="row-meta" style="margin-bottom:5px;">
              <span class="badge ${matchedTopic.tier === "HOT" ? "badge-hot" : matchedTopic.tier === "WARM" ? "badge-warm" : "badge-cold"}">${esc(matchedTopic.tier)} ${matchedTopic.count}×</span>
              <span class="badge">${esc(matchedTopic.type)}</span>
              <span class="badge">${esc(matchedChap)}</span>
              <span class="badge ${pLv >= 2 ? "badge-ok" : "badge-cold"}">Status: ${esc(Engine.PYQ_LABELS[pLv])}</span>
            </div>
            <div class="label" style="margin-bottom:4px;">Past Year Questions (${matchedTopic.questions.length})</div>
            <div class="list-stack" style="gap:5px;">
              ${matchedTopic.questions.slice(0, 5).map((qn) => `
                <div style="font-size:12px;line-height:1.4;padding:5px 7px;background:var(--surface-2);border:1px solid var(--border);border-radius:var(--r-sm);">
                  ${esc(qn.text)}
                  ${qn.year ? `<span class="muted mono" style="font-size:10px;"> (${esc(qn.year)})</span>` : ""}
                </div>
              `).join("")}
            </div>
          </div>
        `);
      }
      // Match STRICTLY against the PYQ topic title (never pollute with broad chapter name or unrelated Q1!)
      const relComps = findCompetenciesForText(task.pyqSubj, task.pyqQuery || matchedTopic?.topic || task.title, 4);
      parts.push(`
        <div>
          <div class="label">Related CBME Competencies to Cover (${relComps.length})</div>
          ${relComps.length ? `
            <div class="list-stack" style="gap:7px;">
              ${relComps.map((c) => renderCompCard(c, false)).join("")}
            </div>
          ` : `<div class="muted" style="font-size:12px;">No close automatic competency match — check the ${esc(task.pyqSubj)} CBME tab for this topic.</div>`}
        </div>
      `);
    }

    // Case 3: Weak-marks tag task
    let weakChapMatch = null;
    let weakBulkComps = [];
    let weakBulkLabel = "";
    if (task.category === "WEAKNESS" && task.filterText) {
      const tagLower = task.filterText.toLowerCase();
      const hitMarks = (st.marks || []).filter((m) => m.subject === task.subject && (m.topicTags || []).some((tg) => tg.toLowerCase() === tagLower));
      if (hitMarks.length) {
        parts.push(`
          <div>
            <div class="label">Assessments Behind This Weak Tag (${hitMarks.length})</div>
            <div class="list-stack" style="gap:5px;">
              ${hitMarks.slice(0, 5).map((m) => {
                const pct = Math.round((m.obtained / m.max) * 100);
                return `
                  <div class="row-item" style="padding:6px 9px;">
                    <div class="row-main">
                      <div style="font-size:12px;font-weight:600;">${esc(m.title)}</div>
                      <div class="row-meta"><span class="badge">${esc(m.date)}</span><span class="badge">${esc(m.type)}</span></div>
                    </div>
                    <span class="mono fw-700" style="font-size:12px;color:${pct < 50 ? "var(--danger)" : "var(--warn)"};">${m.obtained}/${m.max} (${pct}%)</span>
                  </div>
                `;
              }).join("")}
            </div>
          </div>
        `);
      }

      weakChapMatch = Engine.findCompetenciesForChapter(task.subject, task.filterText, comps);
      const relComps = findCompetenciesForText(task.subject, task.filterText, 7);
      weakBulkComps = weakChapMatch ? weakChapMatch.comps : relComps;
      weakBulkLabel = weakChapMatch ? weakChapMatch.chapter : task.filterText;

      if (weakBulkComps.length) {
        const studiedCnt = weakBulkComps.filter((c) => (st.mastery[c.code]?.level || 0) >= 2).length;
        const mastCnt = weakBulkComps.filter((c) => (st.mastery[c.code]?.level || 0) === 4).length;
        const rangeTag = weakChapMatch ? formatTopicRange(task.subject, weakChapMatch.topicNums) : "";
        const subjStat = ev.subjectStats[task.subject];
        const showUndo = ui.lastBulkUndo && ui.lastBulkUndo.subj === task.subject && ui.lastBulkUndo.label === weakBulkLabel;
        parts.push(`
          <div class="card card-tight" style="border-left:3px solid var(--accent);background:var(--surface-2);">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:5px;">
              <div>
                <div class="label" style="margin-bottom:2px;">Update Readiness &amp; Syllabus Completion</div>
                <div style="font-size:12.5px;font-weight:700;">
                  ${weakChapMatch ? `Chapter match: ${esc(weakChapMatch.chapter)}` : `Matched competencies for "${esc(task.filterText)}"`}
                  ${rangeTag ? `<span class="badge badge-accent" style="margin-left:4px;">${esc(rangeTag)}</span>` : ""}
                  <span class="badge" style="margin-left:4px;">${weakBulkComps.length} comps</span>
                </div>
              </div>
              <button class="btn btn-xs" id="tdmOpenCbmeBtn">Open in CBME</button>
            </div>
            <div class="muted" style="font-size:11.5px;line-height:1.4;margin-bottom:8px;">
              Progress: <span class="mono fw-700">${studiedCnt}/${weakBulkComps.length}</span> studied+ (L2+) · <span class="mono">${mastCnt}</span> mastered · ${esc(task.subject)} Readiness: <span class="mono fw-700">${subjStat ? subjStat.readiness.toFixed(1) : "—"}%</span>.<br>
              Raises lower competencies only (never downgrades higher mastery).
            </div>
            ${showUndo ? `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:6px 8px;margin-bottom:8px;background:var(--ok-soft);border:1px solid var(--border);border-radius:var(--r-sm);font-size:11.5px;">
                <span>Updated <strong>${ui.lastBulkUndo.count}</strong> comps · Readiness <span class="mono fw-700">${ui.lastBulkUndo.beforeReadiness.toFixed(1)}% → ${ui.lastBulkUndo.afterReadiness.toFixed(1)}%</span> (CBME <span class="mono">${ui.lastBulkUndo.beforeComp.toFixed(0)}% → ${ui.lastBulkUndo.afterComp.toFixed(0)}%</span>)</span>
                <button class="btn btn-xs" id="tdmBulkUndoBtn">Undo</button>
              </div>
            ` : ""}
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button class="btn btn-xs" data-tdm-bulk-lvl="1">Mark All L1 (Skim)</button>
              <button class="btn btn-xs btn-primary" data-tdm-bulk-lvl="2">Mark All L2 (Studied)</button>
              <button class="btn btn-xs" data-tdm-bulk-mode="bump">Bump All +1</button>
            </div>
          </div>
        `);
      }

      const previewComps = relComps.length ? relComps : (weakChapMatch ? weakChapMatch.comps.slice(0, 7) : []);
      if (previewComps.length) {
        parts.push(`
          <div>
            <div class="label">${weakChapMatch && weakChapMatch.comps.length > previewComps.length ? `Top Related Competencies (showing ${previewComps.length} of ${weakChapMatch.comps.length})` : `Related CBME Competencies to Cover (${previewComps.length})`}</div>
            <div class="list-stack" style="gap:7px;">
              ${previewComps.map((c) => renderCompCard(c, false)).join("")}
            </div>
          </div>
        `);
      }
    }

    // Case 4: Custom task (auto-detect any mentioned CBME codes)
    if (task.isCustom) {
      const customObj = (st.customTodos || []).find((t) => t.id === task.id);
      const searchStr = `${task.title || ""} ${customObj?.note || task.reason || ""}`;
      const mentioned = Engine.parseCodesFromText(searchStr).map((cd) => comps.find((c) => c.code === cd)).filter(Boolean);
      if (customObj) {
        parts.push(`
          <div class="row-meta">
            <span class="badge">Due: ${esc(customObj.date)}</span>
            <span class="badge">Priority: ${esc(customObj.priority)}</span>
          </div>
        `);
      }
      if (mentioned.length) {
        parts.push(`
          <div>
            <div class="label">Mentioned Competencies (${mentioned.length})</div>
            <div class="list-stack" style="gap:7px;">
              ${mentioned.map((c) => renderCompCard(c, false)).join("")}
            </div>
          </div>
        `);
      }
    }

    // Footer buttons
    const footBtns = [];
    if (primaryComp) {
      footBtns.push(`<button class="btn btn-primary" id="tdmOpenPrimaryBtn">Open ${esc(primaryComp.code)} Details</button>`);
    } else if (task.pyqKey && task.pyqSubj) {
      footBtns.push(`<button class="btn btn-primary" id="tdmOpenPyqBtn">Open in Exam &amp; PYQs</button>`);
    } else if (task.category === "WEAKNESS") {
      footBtns.push(`<button class="btn btn-primary" id="tdmOpenMarksBtn">Open Marks &amp; Judge</button>`);
    }
    if (!task.done) {
      footBtns.push(`<button class="btn" id="tdmSnoozeBtn">Snooze</button>`);
    }
    footBtns.push(`<button class="btn" id="tdmCloseBtn">Close</button>`);

    openModal("To-Do Breakdown · What to Cover", parts.join(""), footBtns.join(""));

    document.getElementById("tdmCloseBtn").onclick = closeModal;
    const tdmSnz = document.getElementById("tdmSnoozeBtn");
    if (tdmSnz) tdmSnz.onclick = () => { closeModal(); openSnoozeModal(task, ev); };
    const op = document.getElementById("tdmOpenPrimaryBtn");
    if (op && primaryComp) op.onclick = () => { closeModal(); openCompModal(primaryComp.code); };
    const opy = document.getElementById("tdmOpenPyqBtn");
    if (opy) opy.onclick = () => {
      ui.examSub = "PYQS";
      ui.pyqSubj = task.pyqSubj;
      ui.pyqChap = "ALL";
      ui.pyqTier = "ALL";
      ui.pyqQuery = task.pyqQuery || "";
      closeModal();
      setTab("exam");
    };
    const om = document.getElementById("tdmOpenMarksBtn");
    if (om) om.onclick = () => { closeModal(); setTab("marks"); };
    const ocbme = document.getElementById("tdmOpenCbmeBtn");
    if (ocbme) ocbme.onclick = () => {
      ui.compSubj = task.subject;
      ui.compTopic = (weakChapMatch && weakChapMatch.isSingleTopic && weakChapMatch.topicNums.length === 1) ? String(weakChapMatch.topicNums[0]) : "ALL";
      ui.compQuery = (weakChapMatch && !weakChapMatch.isSingleTopic) ? "" : (task.filterText || "");
      ui.compLimit = 80;
      closeModal();
      setTab("cbme");
    };
    document.querySelectorAll("[data-tdm-bulk-lvl], [data-tdm-bulk-mode]").forEach((btn) => {
      btn.onclick = () => {
        const mode = btn.getAttribute("data-tdm-bulk-mode") || "raise";
        const lvl = Number(btn.getAttribute("data-tdm-bulk-lvl") || 2);
        const codes = weakBulkComps.map((c) => c.code);
        const out = applyBulkMasteryWithFeedback(codes, lvl, mode, weakBulkLabel, task.subject, ev);
        if (out) {
          render();
          openTodoDetailModal(task, out.afterEv);
        }
      };
    });
    const tdmUndo = document.getElementById("tdmBulkUndoBtn");
    if (tdmUndo) tdmUndo.onclick = () => {
      if (!ui.lastBulkUndo) return;
      Store.restoreMasterySnapshot(ui.lastBulkUndo.prev);
      ui.lastBulkUndo = null;
      const freshEv = Engine.evaluate(ui.data, Store.get());
      toast("Undid bulk update — previous mastery restored");
      render();
      openTodoDetailModal(task, freshEv);
    };
    document.querySelectorAll("[data-tdm-open-comp]").forEach((btn) => {
      btn.onclick = () => {
        const cd = btn.getAttribute("data-tdm-open-comp");
        closeModal();
        openCompModal(cd);
      };
    });
  }

  function openSnoozeModal(task, ev) {
    if (!task) return;
    const ref = ev?.refDate || Store.getRefDate();
    const presets = [1, 2, 3, 5, 7];
    const body = `
      <div class="callout" style="font-size:12px;">
        Snoozing hides this task until the return date (it is <strong>not</strong> marked done). It automatically comes back in priority order on that day.
      </div>
      <div>
        <div class="label">Task</div>
        <div style="font-size:13.5px;font-weight:700;">${esc(task.title)}</div>
        <div class="row-meta" style="margin-top:4px;">${subjBadge(task.subject)}<span class="badge">${esc(task.kind || "TASK")}</span></div>
      </div>
      <div>
        <div class="label">Snooze For</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;">
          ${presets.map((d) => {
            const target = Engine.addDaysISO(ref, d);
            return `<button class="btn btn-sm" data-snz-days="${d}">${d === 1 ? "1 day (Tomorrow)" : `${d} days`} · ${esc(fmtDateShort(target))}</button>`;
          }).join("")}
        </div>
      </div>
      <div>
        <label class="label" for="snzCustomDate">Or Pick a Return Date</label>
        <input class="input mono" type="date" id="snzCustomDate" min="${esc(Engine.addDaysISO(ref, 1))}" value="${esc(Engine.addDaysISO(ref, 2))}">
      </div>
    `;
    openModal("Snooze To-Do Task", body, `
      <button class="btn" id="snzCancel">Cancel</button>
      <button class="btn btn-primary" id="snzSave">Snooze Until Date</button>
    `);
    document.getElementById("snzCancel").onclick = closeModal;
    const applySnooze = (targetDate) => {
      if (!targetDate || targetDate <= ref) {
        toast("Pick a future date");
        return;
      }
      Store.setTodoSnooze(task, targetDate);
      const diff = Engine.daysBetween(ref, targetDate);
      toast(`Snoozed for ${diff}d (back ${fmtDateShort(targetDate)})`);
      closeModal();
      render();
    };
    document.querySelectorAll("[data-snz-days]").forEach((btn) => {
      btn.onclick = () => {
        const d = Number(btn.getAttribute("data-snz-days"));
        applySnooze(Engine.addDaysISO(ref, d));
      };
    });
    document.getElementById("snzSave").onclick = () => {
      applySnooze(document.getElementById("snzCustomDate").value);
    };
  }

  function openCompModal(code) {
    const comp = ui.data.competencies.competencies.find((c) => c.code === code);
    if (!comp) return;
    const st = Store.get();
    const m = st.mastery[code] || { level: 0, revisedAt: "", note: "" };
    const evalRes = Engine.evaluate(ui.data, st);
    const si = evalRes.schedIdx.map[code];
    const relPyqs = Engine.findRelatedPyqs(comp, ui.data.pyqs);

    const body = `
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
        ${subjBadge(comp.subject)}
        <span class="badge badge-accent">${esc(comp.code)}</span>
        <span class="badge">${comp.core ? "CORE" : "NON-CORE"}</span>
        ${comp.domain ? `<span class="badge">DOM: ${esc(comp.domain)}</span>` : ""}
        ${comp.level ? `<span class="badge">LVL: ${esc(comp.level)}</span>` : ""}
        ${comp.certify ? `<span class="badge badge-warn">CERT: ${esc(comp.certify)}</span>` : ""}
      </div>
      <div>
        <div class="label">Topic ${comp.topicNum} · ${esc(comp.topicTitle)}</div>
        <div style="font-size:13.5px;font-weight:500;">${esc(comp.description)}</div>
      </div>
      <div class="form-grid">
        <div class="card card-tight">
          <div class="label">Teaching Method</div>
          <div style="font-size:12px;">${esc(comp.tlm || "—")}</div>
        </div>
        <div class="card card-tight">
          <div class="label">Assessment Method</div>
          <div style="font-size:12px;">${esc(comp.assessment || "—")}</div>
        </div>
      </div>
      <div>
        <div class="label">Your Mastery Level ${m.revisedAt ? `· Last updated ${esc(m.revisedAt)}` : ""}${m.level >= 1 && m.revisedAt ? (() => {
          const isRisk = !!evalRes.subjectStats[comp.subject]?.passRisk;
          const iv = Engine.recallIntervalDays(m.level, isRisk);
          const dueIn = iv - Engine.daysBetween(m.revisedAt, evalRes.refDate);
          return ` · ${dueIn <= 0 ? `Recall overdue by ${Math.abs(dueIn)}d` : `Next recall in ${dueIn}d`} (${iv}d interval)`;
        })() : ""}</div>
        <div class="mastery-strip" id="modalMasteryStrip">
          ${Engine.MASTERY_LABELS.map((lbl, i) => `
            <button class="m-btn lvl-${i} ${m.level === i ? "active" : ""}" data-mlvl="${i}">${i} ${lbl}</button>
          `).join("")}
        </div>
      </div>
      <div>
        <label class="label" for="compNoteInput">Personal Note / Mistakes / Page Ref</label>
        <textarea class="textarea" id="compNoteInput" placeholder="e.g., BDC Vol 1 p.84 — keep forgetting branches of medial cord...">${esc(m.note || "")}</textarea>
      </div>
      <div>
        <div class="label">MTMC Schedule Appearance (Batch ${esc(st.profile.batch)})</div>
        ${si ? `
          <div class="list-stack">
            ${si.sessions.slice(0, 5).map((s) => `
              <div class="row-item" style="padding:7px 9px;">
                <div class="row-main">
                  <div style="font-size:12px;font-weight:600;">${esc(s.text)}</div>
                  <div class="row-meta"><span class="badge">${esc(s.date)}</span><span class="badge">${esc(s.time)}</span><span class="badge">${esc(s.type)}</span></div>
                </div>
              </div>
            `).join("")}
          </div>
        ` : `<div class="muted" style="font-size:12px;">Not in Oct–Dec 2026 timetable yet (future block or uncoded cell).</div>`}
      </div>
      <div>
        <div class="label">Auto-Linked KMC/MAHE Past Year Questions</div>
        ${relPyqs.length ? `
          <div class="list-stack">
            ${relPyqs.map((rp) => `
              <div class="row-item" style="padding:7px 9px;">
                <div class="row-main">
                  <div style="font-size:12px;font-weight:600;">${esc(rp.topic.topic)} <span class="muted">(${esc(rp.chapter)})</span></div>
                  <div class="row-meta">
                    <span class="badge ${rp.topic.tier === "HOT" ? "badge-hot" : rp.topic.tier === "WARM" ? "badge-warm" : "badge-cold"}">${rp.topic.tier} ${rp.topic.count}×</span>
                    <span class="badge">${esc(rp.topic.type)}</span>
                  </div>
                  ${rp.topic.questions[0] ? `<div class="text-2" style="font-size:11.5px;margin-top:4px;">${esc(rp.topic.questions[0].text)}</div>` : ""}
                </div>
                <button class="btn btn-xs" data-jump-pyq="${esc(rp.topic.topic)}" data-jump-subj="${comp.subject}">Open</button>
              </div>
            `).join("")}
          </div>
        ` : `<div class="muted" style="font-size:12px;">No close keyword match found in KMC PYQ topics — search manually in Exam &amp; PYQs.</div>`}
      </div>
    `;

    openModal(`${code} · Competency Detail`, body, `
      <button class="btn" id="compSaveCloseBtn">Save Note &amp; Close</button>
    `);

    let curLvl = m.level;
    document.querySelectorAll("#modalMasteryStrip .m-btn").forEach((btn) => {
      btn.onclick = () => {
        curLvl = Number(btn.getAttribute("data-mlvl"));
        document.querySelectorAll("#modalMasteryStrip .m-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        Store.setMastery(code, curLvl, document.getElementById("compNoteInput").value);
        toast(`${code} → ${Engine.MASTERY_LABELS[curLvl]}`);
      };
    });
    document.querySelectorAll("[data-jump-pyq]").forEach((btn) => {
      btn.onclick = () => {
        ui.tab = "exam";
        ui.examSub = "PYQS";
        ui.pyqSubj = btn.getAttribute("data-jump-subj");
        ui.pyqQuery = btn.getAttribute("data-jump-pyq");
        ui.pyqChap = "ALL";
        ui.pyqTier = "ALL";
        closeModal();
        setTab("exam");
      };
    });
    document.getElementById("compSaveCloseBtn").onclick = () => {
      Store.setMastery(code, curLvl, document.getElementById("compNoteInput").value);
      toast(`Saved ${code}`);
      closeModal();
      render();
    };
  }

  function openMarksModal(existing) {
    const m = existing || {
      date: Store.getRefDate(),
      subject: "PY",
      type: "FA",
      title: "",
      obtained: "",
      max: 25,
      topicTags: [],
      notes: "",
    };
    const types = Object.keys(Engine.ASSESS_WEIGHTS);
    const body = `
      <div class="form-grid">
        <div>
          <label class="label" for="mkSubj">Subject</label>
          <select class="select" id="mkSubj">
            <option value="AN" ${m.subject === "AN" ? "selected" : ""}>Anatomy (AN)</option>
            <option value="PY" ${m.subject === "PY" ? "selected" : ""}>Physiology (PY)</option>
            <option value="BC" ${m.subject === "BC" ? "selected" : ""}>Biochemistry (BC)</option>
          </select>
        </div>
        <div>
          <label class="label" for="mkType">Assessment Type</label>
          <select class="select" id="mkType">
            ${types.map((t) => `<option value="${esc(t)}" ${m.type === t ? "selected" : ""}>${esc(t)}</option>`).join("")}
          </select>
        </div>
        <div>
          <label class="label" for="mkDate">Date</label>
          <input class="input mono" type="date" id="mkDate" value="${esc(m.date)}">
        </div>
        <div>
          <label class="label" for="mkTitle">Test / Exam Name</label>
          <input class="input" id="mkTitle" placeholder="e.g., FA-1 Theory (Enzymology)" value="${esc(m.title)}">
        </div>
        <div>
          <label class="label" for="mkObt">Marks Obtained</label>
          <input class="input mono" type="number" step="0.5" min="0" id="mkObt" value="${esc(m.obtained)}">
        </div>
        <div>
          <label class="label" for="mkMax">Max Marks</label>
          <input class="input mono" type="number" step="0.5" min="1" id="mkMax" value="${esc(m.max)}">
        </div>
      </div>
      <div>
        <label class="label" for="mkTags">Topic / Chapter Tags (comma separated)</label>
        <input class="input" id="mkTags" placeholder="e.g., Enzymology, BC2.3, Upper Limb" value="${esc((m.topicTags || []).join(", "))}">
        <div class="muted" style="font-size:11px;margin-top:3px;">If your score is below 70%, these exact tags appear in your Weak-Area Action Queue.</div>
      </div>
      <div>
        <label class="label" for="mkNotes">Where you lost marks / mistake notes</label>
        <textarea class="textarea" id="mkNotes" placeholder="e.g., Forgot competitive inhibition graph, missed assertion-reasoning Q2...">${esc(m.notes || "")}</textarea>
      </div>
    `;
    openModal(existing ? "Edit Assessment Marks" : "Log Exam / Test Marks", body, `
      ${existing ? `<button class="btn btn-danger" id="mkDeleteBtn" style="margin-right:auto;">Delete</button>` : ""}
      <button class="btn" id="mkCancelBtn">Cancel</button>
      <button class="btn btn-primary" id="mkSaveBtn">Save Marks</button>
    `);
    document.getElementById("mkCancelBtn").onclick = closeModal;
    if (existing) {
      document.getElementById("mkDeleteBtn").onclick = () => {
        Store.deleteMark(existing.id);
        toast("Deleted entry");
        closeModal();
        render();
      };
    }
    document.getElementById("mkSaveBtn").onclick = () => {
      const obt = parseFloat(document.getElementById("mkObt").value);
      const max = parseFloat(document.getElementById("mkMax").value);
      if (isNaN(obt) || isNaN(max) || max <= 0) {
        toast("Enter valid marks");
        return;
      }
      if (obt > max) {
        toast("Obtained cannot exceed max marks");
        return;
      }
      const tags = document.getElementById("mkTags").value.split(",").map((s) => s.trim()).filter(Boolean);
      Store.upsertMark({
        id: existing?.id,
        date: document.getElementById("mkDate").value || Store.getRefDate(),
        subject: document.getElementById("mkSubj").value,
        type: document.getElementById("mkType").value,
        title: document.getElementById("mkTitle").value.trim() || `${document.getElementById("mkSubj").value} ${document.getElementById("mkType").value}`,
        obtained: obt,
        max,
        topicTags: tags,
        notes: document.getElementById("mkNotes").value,
      });
      toast(`Saved ${obt}/${max} (${Math.round((obt / max) * 100)}%)`);
      closeModal();
      render();
    };
  }

  function updateSyncBadge(s) {
    const dot = document.getElementById("syncDot");
    const txt = document.getElementById("syncText");
    if (!dot || !txt) return;
    const st = s || Sync.getStatus();
    dot.className = "dot " + (
      st.state === "synced" ? "dot-ok" :
      st.state === "syncing" ? "dot-warn dot-pulse" :
      st.state === "error" ? "dot-danger" :
      "dot-warn"
    );
    txt.textContent = (
      st.state === "synced" ? "SYNCED" :
      st.state === "syncing" ? "SYNC..." :
      st.state === "error" ? "ERR" :
      st.state === "offline" ? "OFFLINE" :
      "LOCAL"
    );
  }

  function openSyncModal() {
    const cfg = Sync.getConfig();
    const lastTxt = cfg.lastSync ? new Date(cfg.lastSync).toLocaleString("en-IN") : "Never";
    const body = `
      <div class="callout ${cfg.signedIn ? "callout-ok" : ""}">
        ${cfg.signedIn
          ? `Signed in as <strong class="mono">${esc(cfg.username)}</strong> · Last synced: <span class="mono">${esc(lastTxt)}</span>`
          : `Sign in with a simple <strong>username + password</strong> to auto-sync marks, mastery, notes &amp; attendance across phone and laptop.`}
      </div>

      <div class="form-grid" style="grid-template-columns:1fr;">
        <div>
          <label class="label" for="sbUrl">Supabase Project URL</label>
          <input class="input mono" id="sbUrl" placeholder="https://xxxxxxxxxxxx.supabase.co" value="${esc(cfg.url)}">
        </div>
        <div>
          <label class="label" for="sbKey">Supabase Anon / Publishable Key</label>
          <input class="input mono" id="sbKey" placeholder="eyJ... or sb_publishable_..." value="${esc(cfg.anonKey)}">
        </div>
      </div>

      ${!cfg.signedIn ? `
        <div class="card card-tight" style="background:var(--surface-2);">
          <div class="label" style="margin-bottom:8px;">Account (Username + Password)</div>
          <div class="form-grid">
            <div>
              <label class="label" for="sbEmail">Username</label>
              <input class="input mono" type="text" id="sbEmail" autocapitalize="none" autocomplete="username" placeholder="e.g. adnan">
            </div>
            <div>
              <label class="label" for="sbPass">Password</label>
              <input class="input" type="password" id="sbPass" autocomplete="current-password" placeholder="Min 6 characters">
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
            <button class="btn btn-primary btn-sm" id="sbSignInBtn">Sign In &amp; Sync</button>
            <button class="btn btn-sm" id="sbSignUpBtn">Create Account</button>
            <button class="btn btn-sm" id="sbSaveCredsBtn">Save Keys Only</button>
          </div>
        </div>
      ` : `
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-primary btn-sm" id="sbSyncNowBtn">Sync Now (Smart)</button>
          <button class="btn btn-sm" id="sbPushBtn">Push Local → Cloud</button>
          <button class="btn btn-sm" id="sbPullBtn">Pull Cloud → Local</button>
          <button class="btn btn-danger btn-sm" id="sbSignOutBtn" style="margin-left:auto;">Sign Out</button>
        </div>
      `}

      <div class="callout" style="font-size:11.5px;">
        <strong>One-time note for username login:</strong> In Supabase Dashboard → <strong>Authentication → Sign In / Providers → Email</strong>, turn <strong>OFF</strong> <em>Confirm email</em> and save. (Table <code>py1_state</code> from <a href="./supabase_setup.sql" target="_blank" rel="noopener">supabase_setup.sql</a> is already active.)
      </div>
    `;
    openModal("Supabase Cloud Sync", body, `<button class="btn" id="sbCloseBtn">Close</button>`);
    document.getElementById("sbCloseBtn").onclick = closeModal;

    const readCreds = () => {
      Sync.setCredentials(
        document.getElementById("sbUrl").value,
        document.getElementById("sbKey").value
      );
    };

    const saveBtn = document.getElementById("sbSaveCredsBtn");
    if (saveBtn) saveBtn.onclick = () => { readCreds(); updateSyncBadge(); toast("Supabase keys saved"); };

    const inBtn = document.getElementById("sbSignInBtn");
    if (inBtn) inBtn.onclick = async () => {
      try {
        readCreds();
        const email = document.getElementById("sbEmail").value;
        const pass = document.getElementById("sbPass").value;
        await Sync.signIn(email, pass);
        const res = await Sync.smartSync(Store);
        toast(res === "pulled" ? "Signed in & pulled cloud data" : res === "pushed" ? "Signed in & pushed local data" : "Signed in & up to date");
        updateSyncBadge();
        closeModal();
        render();
      } catch (e) { toast(e.message); }
    };

    const upBtn = document.getElementById("sbSignUpBtn");
    if (upBtn) upBtn.onclick = async () => {
      try {
        readCreds();
        const email = document.getElementById("sbEmail").value;
        const pass = document.getElementById("sbPass").value;
        const r = await Sync.signUp(email, pass);
        if (r.needsConfirm) {
          toast("Turn OFF 'Confirm email' in Supabase Auth → Email, then Sign In");
        } else {
          await Sync.smartSync(Store);
          toast(`Account '${r.username}' created & synced!`);
          closeModal();
          render();
        }
        updateSyncBadge();
      } catch (e) { toast(e.message); }
    };

    const syncNow = document.getElementById("sbSyncNowBtn");
    if (syncNow) syncNow.onclick = async () => {
      try {
        readCreds();
        const res = await Sync.smartSync(Store);
        toast(res === "pulled" ? "Pulled newer cloud data" : res === "pushed" ? "Pushed local data to cloud" : "Already in sync");
        render();
        openSyncModal();
      } catch (e) { toast(e.message); }
    };

    const pushBtn = document.getElementById("sbPushBtn");
    if (pushBtn) pushBtn.onclick = async () => {
      try {
        readCreds();
        await Sync.push(Store);
        toast("Pushed local → cloud");
        openSyncModal();
      } catch (e) { toast(e.message); }
    };

    const pullBtn = document.getElementById("sbPullBtn");
    if (pullBtn) pullBtn.onclick = async () => {
      try {
        readCreds();
        const row = await Sync.pull(Store);
        toast(row ? "Pulled cloud → local" : "Cloud has no saved data yet");
        render();
        openSyncModal();
      } catch (e) { toast(e.message); }
    };

    const outBtn = document.getElementById("sbSignOutBtn");
    if (outBtn) outBtn.onclick = () => {
      Sync.signOut();
      updateSyncBadge();
      toast("Signed out (local data kept)");
      openSyncModal();
    };
  }

  function openSettingsModal() {
    const st = Store.get();
    const body = `
      <div class="callout">
        All your marks, mastery ratings, notes, and attendance stay <strong>100% private in this browser</strong> (localStorage). Export a JSON backup periodically so you can move between phone &amp; laptop.
      </div>
      <div class="form-grid">
        <div>
          <label class="label" for="setName">Name</label>
          <input class="input" id="setName" value="${esc(st.profile.name)}">
        </div>
        <div>
          <label class="label" for="setBatch">Timetable Batch</label>
          <select class="select" id="setBatch">
            ${["B1", "B2", "A1", "A2", "ALL"].map((b) => `<option value="${b}" ${st.profile.batch === b ? "selected" : ""}>Batch ${b}</option>`).join("")}
          </select>
        </div>
        <div>
          <label class="label" for="setTarget">Target Score (%)</label>
          <input class="input mono" type="number" min="50" max="95" id="setTarget" value="${esc(st.profile.targetScore)}">
        </div>
        <div>
          <label class="label" for="setRefDate">Schedule Reference Date <span class="muted">(blank = today)</span></label>
          <input class="input mono" type="date" id="setRefDate" value="${esc(st.profile.refDate || "")}">
        </div>
        <div>
          <label class="label" for="setVacMode">Study Mode (Auto-Priority)</label>
          <select class="select" id="setVacMode">
            <option value="auto" ${(st.profile.vacationMode || "auto") === "auto" ? "selected" : ""}>Auto (detects vacation)</option>
            <option value="on" ${st.profile.vacationMode === "on" ? "selected" : ""}>Vacation Catch-Up (ON)</option>
            <option value="off" ${st.profile.vacationMode === "off" ? "selected" : ""}>Regular Class Mode</option>
          </select>
        </div>
        <div>
          <label class="label" for="setAheadDays">Ahead-of-Class Goal (days)</label>
          <input class="input mono" type="number" min="1" max="21" id="setAheadDays" value="${esc(st.profile.aheadDays ?? 7)}">
        </div>
        <div>
          <label class="label" for="setDailyCap">Daily To-Do Limit (tasks/day)</label>
          <input class="input mono" type="number" min="4" max="25" id="setDailyCap" value="${esc(st.profile.dailyCap ?? 10)}">
        </div>
        <div style="grid-column:1 / -1;">
          <label class="check-row" style="font-size:12px;font-weight:600;">
            <input type="checkbox" id="setTaughtScope" ${st.profile.taughtScopeOnly !== false ? "checked" : ""}>
            Class-Covered Scope Only (hide untaught chapters like Lower Limb / Abdomen / Renal from PYQ &amp; Sprint suggestions)
          </label>
        </div>
      </div>

      <div>
        <div class="label">Attendance Tracker (NMC: ≥75% Theory, ≥80% Practical)</div>
        <div class="table-wrap">
          <table class="bbs">
            <thead><tr><th>Subject</th><th>Th Attended</th><th>Th Total</th><th>Pr Attended</th><th>Pr Total</th></tr></thead>
            <tbody>
              ${Engine.SUBJECTS.map((s) => {
                const a = st.attendance[s] || { thAtt: 0, thTot: 0, prAtt: 0, prTot: 0 };
                return `
                  <tr>
                    <td>${subjBadge(s)}</td>
                    <td><input class="input mono" style="padding:4px 6px;" type="number" min="0" data-att="${s}:thAtt" value="${a.thAtt}"></td>
                    <td><input class="input mono" style="padding:4px 6px;" type="number" min="0" data-att="${s}:thTot" value="${a.thTot}"></td>
                    <td><input class="input mono" style="padding:4px 6px;" type="number" min="0" data-att="${s}:prAtt" value="${a.prAtt}"></td>
                    <td><input class="input mono" style="padding:4px 6px;" type="number" min="0" data-att="${s}:prTot" value="${a.prTot}"></td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>

      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-primary btn-sm" id="btnOpenSyncFromSet">Cloud Sync (Supabase)</button>
        <button class="btn btn-sm" id="btnSaveSnapNow">Save Snapshot Now</button>
        <button class="btn btn-sm" id="btnExportIcsSet">Export .ics Calendar</button>
        <button class="btn" id="btnExportJson">Export Backup JSON</button>
        <label class="btn" style="cursor:pointer;">
          Import Backup JSON
          <input type="file" accept="application/json" id="inpImportJson" class="hidden">
        </label>
        <button class="btn btn-danger" id="btnResetAll" style="margin-left:auto;">Reset All Data</button>
      </div>

      <div>
        <div class="label">Rollback Snapshots (Auto-saved before cloud pull / import / reset · last 3)</div>
        ${(() => {
          const best = Store.getBestBackup ? Store.getBestBackup() : null;
          const curW = Store.stateWeight ? Store.stateWeight(Store.get()) : 0;
          const showBest = best && best.data && best.weight > curW;
          const bestHtml = showBest ? `
            <div class="callout callout-warn" style="margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <span style="font-size:12px;"><strong>Protected Backup Found:</strong> ${best.summary.masteryCount}C · ${best.summary.marksCount}M · ${best.summary.examsCount}E (saved ${esc(new Date(best.at).toLocaleString("en-IN"))})</span>
              <button class="btn btn-primary btn-xs" id="btnRestoreBestBackup">Recover Data</button>
            </div>
          ` : "";
          const snaps = Store.getSnapshots();
          if (!snaps.length) return bestHtml + `<div class="muted" style="font-size:12px;">No snapshots yet. Click <strong>Save Snapshot Now</strong> or one is saved automatically before any cloud pull/import.</div>`;
          return bestHtml + `
            <div class="table-wrap">
              <table class="bbs">
                <thead><tr><th>Saved</th><th>Reason</th><th>Data</th><th></th></tr></thead>
                <tbody>
                  ${snaps.map((sn) => `
                    <tr>
                      <td class="mono" style="white-space:nowrap;font-size:11px;">${esc(new Date(sn.at).toLocaleString("en-IN"))}</td>
                      <td style="font-size:11.5px;">${esc(sn.reason)}</td>
                      <td class="mono muted" style="font-size:10.5px;white-space:nowrap;">${sn.summary.masteryCount}C · ${sn.summary.marksCount}M · ${sn.summary.examsCount}E</td>
                      <td><button class="btn btn-xs" data-restore-snap="${esc(sn.id)}">Restore</button></td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          `;
        })()}
      </div>
    `;
    openModal("Settings, Attendance & Backup", body, `
      <button class="btn" id="setCancelBtn">Close</button>
      <button class="btn btn-primary" id="setSaveBtn">Save Settings</button>
    `);
    document.getElementById("btnOpenSyncFromSet").onclick = openSyncModal;
    document.getElementById("setCancelBtn").onclick = closeModal;
    document.getElementById("setSaveBtn").onclick = () => {
      Store.updateProfile({
        name: document.getElementById("setName").value.trim() || "Adnan",
        batch: document.getElementById("setBatch").value,
        targetScore: Math.max(50, Math.min(95, Number(document.getElementById("setTarget").value) || 70)),
        refDate: document.getElementById("setRefDate").value || "",
        vacationMode: document.getElementById("setVacMode").value || "auto",
        aheadDays: Math.max(1, Math.min(21, Number(document.getElementById("setAheadDays").value) || 7)),
        dailyCap: Math.max(4, Math.min(25, Number(document.getElementById("setDailyCap").value) || 10)),
        taughtScopeOnly: !!document.getElementById("setTaughtScope").checked,
      });
      document.querySelectorAll("[data-att]").forEach((inp) => {
        const [s, field] = inp.getAttribute("data-att").split(":");
        Store.setAttendance(s, { [field]: Math.max(0, Number(inp.value) || 0) });
      });
      document.getElementById("topBatchBadge").textContent = Store.get().profile.batch;
      toast("Settings saved");
      closeModal();
      render();
    };
    document.getElementById("btnExportJson").onclick = () => {
      const blob = new Blob([Store.exportJSON()], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `py1-command-backup-${Store.todayISO()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast("Backup downloaded");
    };
    document.getElementById("inpImportJson").onchange = (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          Store.importJSON(reader.result);
          toast("Backup restored");
          closeModal();
          render();
        } catch (err) {
          toast("Invalid JSON file");
        }
      };
      reader.readAsText(file);
    };
    document.getElementById("btnResetAll").onclick = () => {
      if (confirm("Erase all local marks, mastery ratings, attendance, and notes? (An automatic rollback snapshot will be saved first.)")) {
        Store.resetAll();
        toast("All local data reset (rollback snapshot saved)");
        closeModal();
        render();
      }
    };
    const snapNowBtn = document.getElementById("btnSaveSnapNow");
    if (snapNowBtn) snapNowBtn.onclick = () => {
      Store.saveSnapshot("Manual snapshot");
      toast("Rollback snapshot saved");
      openSettingsModal();
    };
    const icsSetBtn = document.getElementById("btnExportIcsSet");
    if (icsSetBtn) icsSetBtn.onclick = () => downloadICS(false);
    document.querySelectorAll("[data-restore-snap]").forEach((btn) => {
      btn.onclick = () => {
        if (confirm("Restore this snapshot? Your current state will also be saved as a rollback snapshot first.")) {
          Store.restoreSnapshot(btn.getAttribute("data-restore-snap"));
          toast("Snapshot restored");
          closeModal();
          render();
        }
      };
    });
    const recBestBtn = document.getElementById("btnRestoreBestBackup");
    if (recBestBtn) recBestBtn.onclick = () => {
      const best = Store.getBestBackup();
      if (best && best.data) {
        Store.importJSON(JSON.stringify(best.data));
        toast("Recovered protected backup!");
        closeModal();
        render();
      }
    };
  }

  function openExamModal(existing) {
    const st = Store.get();
    const ev = Engine.evaluate(ui.data, st);
    const ex = existing || {
      name: "",
      subject: "AN",
      type: "Sessional",
      date: "",
      topicNums: [],
      codesText: "",
      pyqChapters: [],
      notes: "",
    };

    function renderScopeCheckboxes(subj, chosenTopics, chosenChaps) {
      const topics = ui.data.competencies.topics[subj] || [];
      const chaps = ui.data.pyqs[subj]?.chapters || [];
      return `
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
            <label class="label" style="margin:0;">CBME Topics in Syllabus (${topics.length})</label>
            <button type="button" class="btn btn-xs" id="exAutoTaughtBtn">Select Taught So Far</button>
          </div>
          <div style="max-height:150px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--r-sm);padding:7px;background:var(--surface-2);display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:4px;">
            ${topics.map((t) => `
              <label class="check-row" style="font-weight:500;">
                <input type="checkbox" data-ex-topic="${t.num}" ${chosenTopics.has(t.num) ? "checked" : ""}>
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">T${t.num}: ${esc(t.title)}</span>
              </label>
            `).join("")}
          </div>
        </div>
        <div>
          <label class="label">KMC/MAHE PYQ Chapters (optional — auto-matched if empty)</label>
          <div style="max-height:120px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--r-sm);padding:7px;background:var(--surface-2);display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:4px;">
            ${chaps.map((ch) => `
              <label class="check-row" style="font-weight:500;">
                <input type="checkbox" data-ex-chap="${esc(ch.chapter)}" ${chosenChaps.has(ch.chapter) ? "checked" : ""}>
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(ch.chapter)} (${ch.totalQuestions})</span>
              </label>
            `).join("")}
          </div>
        </div>
      `;
    }

    const body = `
      <div class="form-grid">
        <div>
          <label class="label" for="exName">Exam Name</label>
          <input class="input" id="exName" placeholder="e.g., First Sessional Physiology" value="${esc(ex.name)}">
        </div>
        <div>
          <label class="label" for="exDate">Exam Date</label>
          <input class="input mono" type="date" id="exDate" value="${esc(ex.date || Store.getRefDate())}">
        </div>
        <div>
          <label class="label" for="exSubj">Subject</label>
          <select class="select" id="exSubj">
            <option value="AN" ${ex.subject === "AN" ? "selected" : ""}>Anatomy (AN)</option>
            <option value="PY" ${ex.subject === "PY" ? "selected" : ""}>Physiology (PY)</option>
            <option value="BC" ${ex.subject === "BC" ? "selected" : ""}>Biochemistry (BC)</option>
          </select>
        </div>
        <div>
          <label class="label" for="exType">Exam Type</label>
          <select class="select" id="exType">
            ${["Sessional", "FA", "PCT", "Viva", "OSPE", "Practical", "University Mock"].map((t) => `<option value="${t}" ${ex.type === t ? "selected" : ""}>${t}</option>`).join("")}
          </select>
        </div>
      </div>
      <div>
        <label class="label" for="exCodes">Codes and/or Topic Names (optional)</label>
        <input class="input" id="exCodes" placeholder="e.g., BC 3.5, PY1.1-PY2.11, Brachial plexus, Enzymology" value="${esc(ex.codesText || "")}">
        <div class="muted" style="font-size:11px;margin-top:3px;">Accepts spaced or tight codes (<code>BC 3.5</code> = <code>BC3.5</code>), ranges (<code>PY 5.10 to 5.12</code>), or plain topic names.</div>
      </div>
      <div id="exScopeWrap" style="display:flex;flex-direction:column;gap:10px;">
        ${renderScopeCheckboxes(ex.subject, new Set((ex.topicNums || []).map(Number)), new Set(ex.pyqChapters || []))}
      </div>
      <div>
        <label class="label" for="exNotes">Syllabus / Pattern Notes</label>
        <textarea class="textarea" id="exNotes" placeholder="e.g., E-Pad 25m MCQs + 3x5m SAQs, focus on clinical cases...">${esc(ex.notes || "")}</textarea>
      </div>
    `;

    openModal(existing ? "Edit Upcoming Exam" : "Add Upcoming Exam for Analysis", body, `
      ${existing ? `<button class="btn btn-danger" id="exDeleteBtn" style="margin-right:auto;">Delete</button>` : ""}
      <button class="btn" id="exCancelBtn">Cancel</button>
      <button class="btn btn-primary" id="exSaveBtn">Analyze &amp; Save</button>
    `);

    function bindTaughtBtn() {
      const btn = document.getElementById("exAutoTaughtBtn");
      if (!btn) return;
      btn.onclick = () => {
        const subj = document.getElementById("exSubj").value;
        const taughtTopics = new Set();
        ui.data.competencies.competencies.forEach((c) => {
          if (c.subject !== subj) return;
          const si = ev.schedIdx.map[c.code];
          if (si && (si.status === "taught" || si.status === "today")) taughtTopics.add(c.topicNum);
        });
        document.querySelectorAll("[data-ex-topic]").forEach((cb) => {
          cb.checked = taughtTopics.has(Number(cb.getAttribute("data-ex-topic")));
        });
        toast(`Selected ${taughtTopics.size} taught topic(s)`);
      };
    }
    bindTaughtBtn();

    document.getElementById("exSubj").onchange = (e) => {
      document.getElementById("exScopeWrap").innerHTML = renderScopeCheckboxes(e.target.value, new Set(), new Set());
      bindTaughtBtn();
    };
    document.getElementById("exCancelBtn").onclick = closeModal;
    if (existing) {
      document.getElementById("exDeleteBtn").onclick = () => {
        Store.deleteExam(existing.id);
        toast("Exam removed");
        closeModal();
        render();
      };
    }
    document.getElementById("exSaveBtn").onclick = () => {
      const name = document.getElementById("exName").value.trim();
      const date = document.getElementById("exDate").value;
      if (!name || !date) { toast("Enter exam name and date"); return; }
      const topicNums = Array.from(document.querySelectorAll("[data-ex-topic]:checked")).map((cb) => Number(cb.getAttribute("data-ex-topic")));
      const pyqChapters = Array.from(document.querySelectorAll("[data-ex-chap]:checked")).map((cb) => cb.getAttribute("data-ex-chap"));
      Store.upsertExam({
        id: existing?.id,
        name,
        subject: document.getElementById("exSubj").value,
        type: document.getElementById("exType").value,
        date,
        topicNums,
        codesText: document.getElementById("exCodes").value,
        pyqChapters,
        notes: document.getElementById("exNotes").value,
      });
      toast(`Saved & analyzed: ${name}`);
      closeModal();
      ui.examSub = "PLANNER";
      setTab("exam");
    };
  }

  function openQuickLogStudiedModal(defaultSubj, ev) {
    const subjInit = ["AN", "PY", "BC"].includes(defaultSubj) ? defaultSubj : "AN";
    const refDate = ev?.refDate || Store.getRefDate();
    let selectedComp = null;

    openModal("Log Studied Topic (Any Competency / Extra Read)", `
      <div class="callout" style="font-size:12px;">
        Studied something <strong>not shown in your to-do list</strong>? Log it here with the date — it records in <strong>Completed Today</strong>, counts toward your streak &amp; heatmap, auto-advances mastery (<code>L0→L1→L2→L3→L4</code>), and joins the <strong>3d→7d→14d→30d</strong> revision cycle.
      </div>
      <div class="form-grid">
        <div>
          <label class="label" for="qlSubj">Subject</label>
          <select class="select" id="qlSubj">
            <option value="AN" ${subjInit === "AN" ? "selected" : ""}>Anatomy (AN)</option>
            <option value="PY" ${subjInit === "PY" ? "selected" : ""}>Physiology (PY)</option>
            <option value="BC" ${subjInit === "BC" ? "selected" : ""}>Biochemistry (BC)</option>
          </select>
        </div>
        <div>
          <label class="label" for="qlDate">Date Studied</label>
          <input class="input mono" type="date" id="qlDate" value="${esc(refDate)}">
        </div>
      </div>
      <div>
        <label class="label" for="qlSearch">Find CBME Competency <span class="muted">(optional — type code or topic)</span></label>
        <input class="input" id="qlSearch" placeholder="e.g., AN12.4, brachial plexus, erythropoiesis, urea...">
        <div id="qlPicked" style="margin-top:6px;"></div>
        <div id="qlResults" class="list-stack" style="gap:5px;margin-top:6px;max-height:190px;overflow-y:auto;"></div>
      </div>
      <div>
        <label class="label" for="qlTitle">Or Free-Text Topic Title <span class="muted">(if not a single CBME code)</span></label>
        <input class="input" id="qlTitle" placeholder="e.g., Read BDC Ch. 4 Brachial Plexus diagrams">
      </div>
    `, `
      <button class="btn" id="qlCancel">Cancel</button>
      <button class="btn btn-primary" id="qlSave">Log as Done (L+1)</button>
    `);

    const subjEl = document.getElementById("qlSubj");
    const searchEl = document.getElementById("qlSearch");
    const resultsEl = document.getElementById("qlResults");
    const pickedEl = document.getElementById("qlPicked");
    const titleEl = document.getElementById("qlTitle");

    const renderPicked = () => {
      if (!selectedComp) { pickedEl.innerHTML = ""; return; }
      const st = Store.get();
      const curLv = st.mastery[selectedComp.code]?.level || 0;
      const nextLv = Math.min(4, curLv + 1);
      pickedEl.innerHTML = `
        <div class="todo-row" style="border-left:3px solid var(--${selectedComp.subject.toLowerCase()});padding:7px 9px;">
          <div class="todo-main">
            <div style="font-size:12.5px;font-weight:700;">${esc(selectedComp.code)} · ${esc(selectedComp.topicTitle)} <span class="badge badge-accent">L${curLv}→L${nextLv}</span></div>
            <div class="muted" style="font-size:11px;margin-top:2px;">${esc(selectedComp.description.slice(0, 120))}${selectedComp.description.length > 120 ? "…" : ""}</div>
          </div>
          <button class="btn btn-xs" id="qlClearPick">Clear</button>
        </div>
      `;
      document.getElementById("qlClearPick").onclick = () => { selectedComp = null; renderPicked(); renderMatches(); };
    };

    const renderMatches = () => {
      const q = searchEl.value.trim().toLowerCase();
      if (!q) { resultsEl.innerHTML = ""; return; }
      const subj = subjEl.value;
      const st = Store.get();
      const hits = ui.data.competencies.competencies
        .filter((c) => c.subject === subj && (`${c.code} ${c.topicTitle} ${c.description}`).toLowerCase().includes(q))
        .slice(0, 8);
      if (!hits.length) {
        resultsEl.innerHTML = `<div class="muted" style="font-size:11.5px;padding:4px 2px;">No matching ${esc(subj)} competency — type a title below to log it freely.</div>`;
        return;
      }
      resultsEl.innerHTML = hits.map((c) => {
        const lv = st.mastery[c.code]?.level || 0;
        return `
          <button type="button" class="row-item" data-ql-pick="${esc(c.code)}" style="width:100%;text-align:left;padding:6px 8px;cursor:pointer;">
            <div class="row-main">
              <div style="font-size:12px;font-weight:600;">${esc(c.code)} · ${esc(c.topicTitle)} <span class="badge ${lv > 0 ? "badge-accent" : "badge-cold"}">L${lv}</span></div>
              <div class="muted" style="font-size:11px;">${esc(c.description.slice(0, 95))}${c.description.length > 95 ? "…" : ""}</div>
            </div>
          </button>
        `;
      }).join("");
      resultsEl.querySelectorAll("[data-ql-pick]").forEach((btn) => {
        btn.onclick = () => {
          const code = btn.getAttribute("data-ql-pick");
          selectedComp = ui.data.competencies.competencies.find((c) => c.code === code) || null;
          if (selectedComp) titleEl.value = "";
          resultsEl.innerHTML = "";
          renderPicked();
        };
      });
    };

    searchEl.oninput = renderMatches;
    subjEl.onchange = () => {
      if (selectedComp && selectedComp.subject !== subjEl.value) { selectedComp = null; renderPicked(); }
      renderMatches();
    };
    document.getElementById("qlCancel").onclick = closeModal;
    document.getElementById("qlSave").onclick = () => {
      const date = document.getElementById("qlDate").value || Store.getRefDate();
      const subj = subjEl.value;
      const st = Store.get();
      let taskMeta = null;

      if (selectedComp) {
        const taskId = `log_${selectedComp.code}`;
        const existingDone = st.todoDone?.[date]?.[taskId]?.done || st.todoDone?.[date]?.[`bl_${selectedComp.code}`]?.done || st.todoDone?.[date]?.[`rev_${selectedComp.code}`]?.done;
        if (existingDone) {
          toast(`${selectedComp.code} is already logged done on ${date}`);
          return;
        }
        taskMeta = {
          id: taskId,
          title: `${selectedComp.code} · ${selectedComp.topicTitle}`,
          kind: "EXTRA STUDY LOG",
          subject: selectedComp.subject,
          targetCode: selectedComp.code,
        };
      } else {
        const customTitle = titleEl.value.trim();
        if (!customTitle) { toast("Pick a competency or enter a topic title"); return; }
        const slug = customTitle.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 28);
        taskMeta = {
          id: `log_${subj}_${slug}_${Date.now().toString(36).slice(-4)}`,
          title: customTitle,
          kind: "EXTRA STUDY LOG",
          subject: subj,
        };
      }

      const res = Store.toggleTodoDone(date, taskMeta);
      const ar = res && res.autoRev;
      const isRisk = !!ev?.subjectStats?.[taskMeta.subject]?.passRisk;
      const iv = ar ? Engine.recallIntervalDays(ar.nextLevel, isRisk) : 3;
      toast(selectedComp
        ? `Logged ${selectedComp.code} → L${ar?.nextLevel || 1} on ${fmtDateShort(date)} · review in ${iv}d`
        : `Logged "${taskMeta.title.slice(0, 32)}" on ${fmtDateShort(date)} · L1, review in ${iv}d`);
      closeModal();
      render();
    };
  }

  function openAddTodoModal() {
    openModal("Add Priority Task to Today's To-Do", `
      <div class="callout">Custom tasks are ranked alongside your auto-calculated exam, backlog, weakness, and 1-week-ahead items. Incomplete tasks carry over automatically until you check them off.</div>
      <div>
        <label class="label" for="tdTitle">Task Title</label>
        <input class="input" id="tdTitle" placeholder="e.g., Revise brachial plexus diagram + 2 SAQs">
      </div>
      <div class="form-grid">
        <div>
          <label class="label" for="tdSubj">Subject</label>
          <select class="select" id="tdSubj">
            <option value="AN">Anatomy (AN)</option>
            <option value="PY">Physiology (PY)</option>
            <option value="BC">Biochemistry (BC)</option>
          </select>
        </div>
        <div>
          <label class="label" for="tdPrio">Priority</label>
          <select class="select" id="tdPrio">
            <option value="CRITICAL">SS — Urgent / Critical</option>
            <option value="HIGH" selected>A — High Priority</option>
            <option value="NORMAL">D — Normal</option>
          </select>
        </div>
        <div>
          <label class="label" for="tdDate">Due Date</label>
          <input class="input mono" type="date" id="tdDate" value="${esc(Store.getRefDate())}">
        </div>
      </div>
      <div>
        <label class="label" for="tdNote">Optional Note</label>
        <input class="input" id="tdNote" placeholder="e.g., BDC Vol 1 p.84–88">
      </div>
    `, `
      <button class="btn" id="tdCancel">Cancel</button>
      <button class="btn btn-primary" id="tdSave">Add to Checklist</button>
    `);
    document.getElementById("tdCancel").onclick = closeModal;
    document.getElementById("tdSave").onclick = () => {
      const title = document.getElementById("tdTitle").value.trim();
      if (!title) { toast("Enter a task title"); return; }
      Store.addCustomTodo({
        title,
        subject: document.getElementById("tdSubj").value,
        priority: document.getElementById("tdPrio").value,
        date: document.getElementById("tdDate").value || Store.getRefDate(),
        note: document.getElementById("tdNote").value,
      });
      toast("Added to today's priority list");
      closeModal();
      render();
    };
  }

  function openStudyLogModal() {
    openModal("Log Study Session", `
      <div class="form-grid">
        <div>
          <label class="label" for="slSubj">Subject</label>
          <select class="select" id="slSubj">
            <option value="AN">Anatomy (AN)</option>
            <option value="PY">Physiology (PY)</option>
            <option value="BC">Biochemistry (BC)</option>
          </select>
        </div>
        <div>
          <label class="label" for="slMins">Minutes</label>
          <input class="input mono" type="number" min="5" max="600" step="5" id="slMins" value="45">
        </div>
      </div>
      <div>
        <label class="label" for="slNote">What did you cover?</label>
        <input class="input" id="slNote" placeholder="e.g., Pre-read PY5.12 Regional Circulation + 2 SAQs">
      </div>
    `, `
      <button class="btn" id="slCancel">Cancel</button>
      <button class="btn btn-primary" id="slSave">Log Session</button>
    `);
    document.getElementById("slCancel").onclick = closeModal;
    document.getElementById("slSave").onclick = () => {
      Store.addStudyLog(
        document.getElementById("slMins").value,
        document.getElementById("slSubj").value,
        document.getElementById("slNote").value
      );
      toast("Study session logged");
      closeModal();
      render();
    };
  }

  /* -----------------------------------------------------------------------
   * VIEW 1: COMMAND DASHBOARD
   * ----------------------------------------------------------------------- */
  function renderDashboard(ev, st) {
    const totalComps = ui.data.competencies.competencies.length;
    const totalStudied = Engine.SUBJECTS.reduce((a, s) => a + ev.subjectStats[s].studiedPlus, 0);
    const totalTaught = Engine.SUBJECTS.reduce((a, s) => a + (ev.subjectStats[s].taughtCount || 0), 0);
    const totalTaughtStudied = Engine.SUBJECTS.reduce((a, s) => a + (ev.subjectStats[s].taughtStudiedPlus || 0), 0);
    const totalHot = Engine.SUBJECTS.reduce((a, s) => a + ev.subjectStats[s].hotTotal, 0);
    const totalHotDone = Engine.SUBJECTS.reduce((a, s) => a + ev.subjectStats[s].hotDone, 0);
    const totalTaughtHot = Engine.SUBJECTS.reduce((a, s) => a + (ev.subjectStats[s].taughtHotTotal || 0), 0);
    const totalTaughtHotDone = Engine.SUBJECTS.reduce((a, s) => a + (ev.subjectStats[s].taughtHotDone || 0), 0);

    const hr = new Date().getHours();
    const greet = hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
    const pctDone = ev.todoSummary.pct;
    const paceLine = ev.todoSummary.total === 0
      ? "Add a task or exam to start your day"
      : pctDone === 100
        ? "All done for today — great work!"
        : pctDone >= 50
          ? "Over halfway — keep going!"
          : ev.todoSummary.doneCount > 0
            ? "Solid start — next one up!"
            : "Start from #1 and check off as you finish";
    const phaseNote = ev.calendarStatus?.active
      ? `${ev.calendarStatus.active.label}${ev.calendarStatus.next ? ` · ${ev.calendarStatus.next.label} in ${ev.calendarStatus.next.daysUntil}d` : ""}`
      : `Batch ${ev.batch} · Goal: 1 week ahead`;

    return `
      <div class="page-head">
        <div>
          <span class="desk-greeting">${greet}, ${esc(st.profile.name)} · ${ev.isVacation ? "Vacation Mode" : "Class Mode"}</span>
          <h1 class="page-title">${esc(phaseNote)}</h1>
          <p class="page-sub">MTMC Jamshedpur · <span class="mono">Batch ${esc(ev.batch)}</span> · Ref <span class="mono">${esc(ev.refDate)}</span> · Target <span class="mono">${st.profile.targetScore}%</span> · <span class="mono">v23</span></p>
          <div class="row-meta" style="margin-top:7px;">
            <button class="btn btn-xs btn-active" id="dashOpenSprintBtn">90D Sprint${ev.sprintPlan?.examPlans?.length ? ` (${ev.sprintPlan.examPlans.length})` : ""}</button>
            <button class="btn btn-xs" id="dashOpenPracBtn">Practical Drill</button>
            <button class="btn btn-xs" id="dashOpenCalBtn">Calendar</button>
          </div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="btn btn-sm" id="dashLogStudy">+ Study Log</button>
          <button class="btn btn-primary btn-sm" id="dashLogMarks">+ Log Marks</button>
        </div>
      </div>

      <div class="hero-grid">
        <div class="level-box">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <span class="label" style="margin:0;">Readiness (Taught So Far)</span>
            <span class="dot ${ev.overallScore >= 60 ? "dot-ok" : ev.overallScore >= 40 ? "dot-warn" : "dot-danger"} dot-pulse"></span>
          </div>
          <div style="display:flex;align-items:baseline;gap:8px;">
            <span class="level-score">${ev.overallScore.toFixed(0)}</span>
            <span class="mono muted" style="font-size:14px;">/ 100</span>
          </div>
          <div class="bar bar-lg"><div class="bar-fill ${barClsForPct(ev.overallScore)}" style="width:${ev.overallScore}%"></div></div>
          <div><span class="badge ${ev.overallTier.cls}" style="font-size:11px;padding:3px 7px;">${esc(ev.overallTier.label)}</span></div>
          <div class="text-2" style="font-size:12px;">${esc(ev.overallTier.verdict)}</div>
          <div class="mono muted" style="font-size:10px;">Full year: ${totalStudied}/${totalComps} CBME · ${totalHotDone}/${totalHot} HOT PYQ</div>
        </div>

        <div class="card" style="display:flex;flex-direction:column;justify-content:space-between;gap:12px;">
          <div class="kpi-mini">
            <div class="kpi-cell">
              <div class="kpi-val">${ev.overallMarks.pct !== null ? Math.round(ev.overallMarks.pct) + "%" : "—"}</div>
              <div class="kpi-lbl">Weighted Marks (${ev.overallMarks.count})</div>
            </div>
            <div class="kpi-cell">
              <div class="kpi-val">${totalTaught > 0 ? totalTaughtStudied : totalStudied}<span class="muted" style="font-size:12px;">/${totalTaught > 0 ? totalTaught : totalComps}</span></div>
              <div class="kpi-lbl">Taught CBME (Yr: ${totalStudied}/${totalComps})</div>
            </div>
            <div class="kpi-cell">
              <div class="kpi-val">${totalTaughtHot > 0 ? totalTaughtHotDone : totalHotDone}<span class="muted" style="font-size:12px;">/${totalTaughtHot > 0 ? totalTaughtHot : totalHot}</span></div>
              <div class="kpi-lbl">Taught HOT (Yr: ${totalHotDone}/${totalHot})</div>
            </div>
            <div class="kpi-cell">
              <div class="kpi-val" style="color:${ev.backlogCount > 10 ? "var(--danger)" : ev.backlogCount > 0 ? "var(--warn)" : "var(--ok)"}">${ev.backlogCount}</div>
              <div class="kpi-lbl">Class Backlog</div>
            </div>
          </div>

          <div class="grid grid-3" style="gap:10px;">
            ${Engine.SUBJECTS.map((s) => {
              const ss = ev.subjectStats[s];
              const dispDone = ss.taughtCount > 0 ? ss.taughtStudiedPlus : ss.studiedPlus;
              const dispTot = ss.taughtCount > 0 ? ss.taughtCount : ss.compTotal;
              const dispHotDone = ss.taughtHotTotal > 0 ? ss.taughtHotDone : ss.hotDone;
              const dispHotTot = ss.taughtHotTotal > 0 ? ss.taughtHotTotal : ss.hotTotal;
              return `
                <div class="subj-card ${s.toLowerCase()}" data-jump-subj-cbme="${s}" title="Open ${ss.name} competencies">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px;">
                    <div style="display:flex;align-items:center;gap:6px;">
                      <span class="subj-sq ${s.toLowerCase()}">${s}</span>
                      <div>
                        <div class="fw-700" style="font-size:12.5px;">${ss.name}</div>
                        <div class="mono muted" style="font-size:10px;">${ss.marks.pct !== null ? `Marks ${Math.round(ss.marks.pct)}%` : "Tap to track"}</div>
                      </div>
                    </div>
                    <span class="mono fw-700" style="font-size:16px;">${Math.round(ss.readiness)}</span>
                  </div>
                  <div class="bar"><div class="bar-fill ${s.toLowerCase()}" style="width:${ss.readiness}%"></div></div>
                  <div class="mono muted" style="font-size:10px;margin-top:6px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px;">
                    <span>${dispDone}/${dispTot} taught</span>
                    <span>${dispHotDone}/${dispHotTot} HOT</span>
                    <span>${ss.backlogCount} gap</span>
                  </div>
                  <div class="mono muted" style="font-size:9px;margin-top:2px;opacity:.8;">Yr: ${ss.studiedPlus}/${ss.compTotal} CBME · ${ss.hotDone}/${ss.hotTotal} HOT</div>
                </div>
              `;
            }).join("")}
          </div>
        </div>
      </div>

      ${ev.advice.length ? `
        <div style="margin-bottom:12px;">
          <button class="coach-toggle" id="toggleCoachBtn">
            <span><span class="dot ${ev.advice.some((a) => a.cls === "callout-danger") ? "dot-danger" : "dot-warn"}" style="margin-right:6px;"></span>Study Insights &amp; Alerts (${ev.advice.length})</span>
            <span class="mono muted" style="font-size:10.5px;">${ui.showCoach ? "HIDE" : "SHOW"}</span>
          </button>
          ${ui.showCoach ? `
            <div class="list-stack" style="margin-top:6px;">
              ${ev.advice.map((a) => `<div class="callout ${a.cls}">${esc(a.text)}</div>`).join("")}
            </div>
          ` : ""}
        </div>
      ` : ""}

      ${ev.nextExam ? `
        <div class="card" style="margin-bottom:12px;border-left:3px solid var(--${ev.nextExam.exam.subject.toLowerCase()});">
          <div class="card-head">
            <div>
              <h2 class="card-title">Next Exam Radar · ${esc(ev.nextExam.exam.name)}</h2>
              <div class="row-meta">
                ${subjBadge(ev.nextExam.exam.subject)}
                <span class="badge ${ev.nextExam.risk.cls}">${esc(ev.nextExam.risk.label)}</span>
                <span class="badge">${ev.nextExam.daysLeft === 0 ? "TODAY" : `${ev.nextExam.daysLeft} DAYS LEFT`}</span>
                <span class="badge">${esc(ev.nextExam.exam.date)}</span>
              </div>
            </div>
            <div style="text-align:right;">
              <div class="mono fw-700" style="font-size:20px;">${Math.round(ev.nextExam.readiness)}%</div>
              <div class="mono muted" style="font-size:10px;">EST ${esc(ev.nextExam.estBand)}</div>
            </div>
          </div>
          <div class="bar" style="margin-bottom:8px;"><div class="bar-fill ${barClsForPct(ev.nextExam.readiness)}" style="width:${ev.nextExam.readiness}%"></div></div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;font-size:12px;">
            <span class="text-2">Daily pace: <strong>${ev.nextExam.compsPerDay} CBME</strong> + <strong>${ev.nextExam.hotPerDay} HOT PYQ</strong> / day (${ev.nextExam.remainingComps} gaps · ${ev.nextExam.remainingHotCount} HOT left)</span>
            <button class="btn btn-sm" id="dashOpenPlanner">Open Study Plan</button>
          </div>
        </div>
      ` : `
        <div class="callout" style="margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
          <span>Have an upcoming exam (First Sessional, FA-2, Viva)? Add it to get a syllabus readiness breakdown, score estimate &amp; daily <strong>what-to-read</strong> plan.</span>
          <button class="btn btn-sm btn-primary" id="dashAddExam">+ Add Upcoming Exam</button>
        </div>
      `}

      <div class="grid grid-asym">
        <div class="card todo-card">
          <div class="card-head" style="align-items:flex-start;">
            <div>
              <h2 class="card-title"><span class="dot ${ev.nextExam && ev.nextExam.daysLeft <= 3 ? "dot-danger" : ev.isVacation ? "dot-warn" : "dot-ok"} dot-pulse"></span> Today's Study Desk (${esc(fmtDateShort(ev.refDate))})</h2>
              <div class="row-meta" style="margin-top:4px;">
                <span class="badge ${ev.isVacation ? "badge-warn" : "badge-accent"}">${ev.isVacation ? "Vacation" : "Class Pace"}</span>
                ${ev.taughtOnly ? `<span class="badge badge-ok" title="Recommendations restricted to chapters taught in class">Class Scope</span>` : ""}
                <span class="badge badge-ok">${ev.todoSummary.doneCount}/${ev.todoSummary.total} done</span>
                ${ev.todoSummary.streakDays > 0 ? `<span class="badge">${ev.todoSummary.streakDays}d streak</span>` : ""}
                <span class="muted" style="font-size:11px;">${esc(paceLine)}</span>
              </div>
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;justify-content:flex-end;">
              <div class="seg-group">
                <button class="seg-btn ${ev.vmPref === "auto" ? "active" : ""}" data-vm="auto" title="Auto-detect vacation from timetable">Auto</button>
                <button class="seg-btn ${ev.vmPref === "on" ? "active" : ""}" data-vm="on" title="Force Vacation Catch-Up (boost backlog + weakness + 1w ahead)">Vac</button>
                <button class="seg-btn ${ev.vmPref === "off" ? "active" : ""}" data-vm="off" title="Regular class pacing">Reg</button>
              </div>
              <button class="btn btn-sm" id="dashAddTodo">+ Task</button>
              <button class="btn btn-sm" id="dashAddExamBtn">+ Exam</button>
            </div>
          </div>

          <div class="bar" style="margin-bottom:8px;"><div class="bar-fill ${ev.todoSummary.pct >= 80 ? "ok" : ""}" style="width:${ev.todoSummary.pct}%"></div></div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            <div class="seg-group" role="tablist" aria-label="Filter to-do by subject">
              <button class="seg-btn ${ui.todoSubj === "MIX" ? "active" : ""}" data-todo-subj="MIX" title="Balanced AN/PY/BC daily mix">Mix</button>
              <button class="seg-btn ${ui.todoSubj === "AN" ? "active" : ""}" data-todo-subj="AN" title="Full Anatomy list in priority order">AN (${ev.subjectQueues.AN.length})</button>
              <button class="seg-btn ${ui.todoSubj === "PY" ? "active" : ""}" data-todo-subj="PY" title="Full Physiology list in priority order">PY (${ev.subjectQueues.PY.length})</button>
              <button class="seg-btn ${ui.todoSubj === "BC" ? "active" : ""}" data-todo-subj="BC" title="Full Biochemistry list in priority order">BC (${ev.subjectQueues.BC.length})</button>
            </div>
            <button class="btn btn-xs btn-primary" id="dashLogAnyBtn" title="Log any topic or competency you studied (even if not in this list)">+ Log Studied</button>
          </div>
          ${ui.todoSubj !== "MIX" ? `
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
              <input class="input" id="todoSubjSearch" placeholder="Filter ${esc(ui.todoSubj)} topics, weeks, or codes..." value="${esc(ui.todoQuery)}" style="flex:1;min-width:160px;padding:6px 9px;font-size:12px;">
              <span class="mono muted" style="font-size:10.5px;">All ${esc(ui.todoSubj)} + syllabus search</span>
            </div>
          ` : ""}
          <div class="grade-legend">
            <span class="muted">Priority:</span>
            <span class="prio-tag grade-sss" title="Exam today/tomorrow">SSS</span>
            <span class="prio-tag grade-ss" title="Exam 2–3d / Critical custom">SS</span>
            <span class="prio-tag grade-s" title="Exam ≤7d / Pass-risk weak area">S</span>
            <span class="prio-tag grade-a" title="Weak area / High custom / Exam ≤14d">A</span>
            <span class="prio-tag grade-b" title="Core backlog / 1W ahead">B</span>
            <span class="prio-tag grade-c" title="Taught backlog / HOT PYQ">C</span>
            <span class="prio-tag grade-d" title="Spaced revision / Normal task">D</span>
            <span class="prio-tag grade-e" title="Optional practice">E</span>
            <span class="muted" style="margin-left:auto;">${ui.todoSubj === "MIX" ? "Mixed AN/PY/BC" : `${esc(ui.todoSubj)} Only`}</span>
          </div>
          ${ev.priorityReason ? `<div class="callout ${ev.nextExam && ev.nextExam.daysLeft <= 1 ? "callout-danger" : ev.isVacation ? "callout-warn" : ""}" style="margin-bottom:10px;font-size:11.5px;">${esc(ev.priorityReason)}</div>` : ""}

          ${(() => {
            const isMix = ui.todoSubj === "MIX";
            const rawList = isMix ? ev.dailyTodos : (ev.subjectQueues[ui.todoSubj] || []);
            const qLow = ui.todoQuery.trim();
            const compMap = {};
            (ui.data?.competencies?.competencies || []).forEach((c) => { compMap[c.code] = c; });
            const queueMatches = (!isMix && qLow)
              ? rawList.filter((t) => Engine.matchTodoQuery(t, qLow, compMap))
              : rawList;
            let syllabusMatches = [];
            if (!isMix && qLow.length >= 2) {
              const seenCodes = new Set(queueMatches.map((t) => t.targetCode).filter(Boolean));
              syllabusMatches = Engine.searchSyllabusTodos(ui.data, st, ui.todoSubj, qLow, seenCodes, ev.schedIdx, ev.examAnalyses);
            }
            ui.todoExtra = syllabusMatches;
            const allMatched = [...queueMatches, ...syllabusMatches];
            ui.todoMatched = (!isMix && qLow) ? allMatched : [];
            const matchedCompCodes = Array.from(new Set(allMatched.map((t) => t.targetCode).filter(Boolean)));
            const matchedPyqCount = allMatched.filter((t) => t.pyqKey).length;
            const visibleQueue = isMix ? queueMatches : queueMatches.slice(0, ui.todoLimit);
            const hasMore = !isMix && queueMatches.length > visibleQueue.length;
            const showTodoBulkBar = !isMix && ((qLow && allMatched.length > 0) || ui.lastTodoBulkUndo || (ui.lastBulkUndo && ui.lastBulkUndo.fromTodo));
            const renderTodoRow = (q) => {
              const rowAccent = q.category === "EXAM" ? "is-exam" : q.category === "WEAKNESS" ? "is-weak" : q.category === "AHEAD" ? "is-ahead" : "";
              const gr = q.grade ? q : { ...q, ...Engine.priorityGrade(q.priority) };
              const exInfo = q.category !== "EXAM" ? q.nextExamInfo : null;
              const exHint = exInfo
                ? `<span class="todo-exam-hint ${exInfo.daysLeft <= 3 ? "is-urgent" : exInfo.daysLeft <= 14 ? "is-soon" : ""}" title="Next test: ${esc(exInfo.name)} (${esc(exInfo.date)})${exInfo.isAutoScoped ? " · taught Block scope" : " · matched topic"}">↗ ${esc(exInfo.shortName)} · ${exInfo.daysLeft === 0 ? "TODAY" : `${exInfo.daysLeft}d`}</span>`
                : "";
              return `
                <div class="todo-row todo-clickable ${rowAccent}" data-todo-open="${esc(q.id)}" title="Click to see competency details to cover">
                  <input class="todo-check" type="checkbox" data-todo-toggle="${esc(q.id)}" ${q.done ? "checked" : ""} aria-label="Mark done">
                  <div class="todo-main">
                    <div class="todo-title">${esc(q.title)}</div>
                    <div class="muted" style="font-size:11.5px;margin-top:2px;">${esc(q.reason)}</div>
                    <div class="row-meta">
                      <span class="prio-tag ${esc(gr.gradeCls)}" title="${esc(gr.gradeLabel)} (score ${q.priority})">${esc(gr.grade)}</span>
                      ${subjBadge(q.subject)}
                      <span class="badge ${q.kindCls}">${esc(q.kind)}</span>
                      ${exHint}
                    </div>
                  </div>
                  <div class="todo-actions">
                    <button class="btn btn-xs" data-todo-snooze="${esc(q.id)}" title="Snooze for a few days">Snooze</button>
                    ${!q.isCustom ? `<button class="btn btn-xs" data-q-action="${esc(q.id)}">${esc(q.actionLabel)}</button>` : `<button class="btn btn-xs btn-danger" data-todo-del="${esc(q.id)}" title="Delete custom task">Del</button>`}
                  </div>
                </div>
              `;
            };
            return `
              ${showTodoBulkBar ? `
                <div class="todo-bulk-bar">
                  <span class="mono muted" style="font-size:10.5px;">${qLow && allMatched.length ? `${allMatched.length} match${allMatched.length > 1 ? "es" : ""}${matchedCompCodes.length ? ` · ${matchedCompCodes.length} CBME` : ""}${matchedPyqCount ? ` · ${matchedPyqCount} PYQ` : ""}` : "Last bulk action:"}</span>
                  <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                    ${qLow && allMatched.length ? `
                      <button class="btn btn-xs btn-primary" id="todoBulkStudiedBtn" title="Mark all matching tasks Done today, raise matching CBME to L2 Studied & PYQs to Read (never downgrades)">Bulk Studied (${allMatched.length})</button>
                      ${matchedCompCodes.length ? `<button class="btn btn-xs" id="todoBulkL3Btn" title="Raise all ${matchedCompCodes.length} matching CBME competencies to L3 Confident (never downgrades)">L3 Confident</button>` : ""}
                    ` : ""}
                    ${ui.lastTodoBulkUndo ? `<button class="btn btn-xs" id="todoBulkUndoBtn" title="Undo last bulk Studied update">Undo (${ui.lastTodoBulkUndo.count})</button>` : (ui.lastBulkUndo && ui.lastBulkUndo.fromTodo ? `<button class="btn btn-xs" id="todoBulkL3UndoBtn" title="Undo last bulk L3 update">Undo (${ui.lastBulkUndo.count})</button>` : "")}
                  </div>
                </div>
              ` : ""}
              <div class="list-stack">
                ${visibleQueue.length ? visibleQueue.map(renderTodoRow).join("") : ""}
                ${syllabusMatches.length ? `
                  ${visibleQueue.length ? `<div class="todo-syl-divider"><span class="label" style="margin:0;">Also in ${esc(ui.todoSubj)} CBME 2024 Syllabus (${syllabusMatches.length})</span></div>` : `<div class="mono muted" style="font-size:10.5px;margin-bottom:2px;">No pending queue item matched directly — showing ${syllabusMatches.length} CBME 2024 syllabus match${syllabusMatches.length > 1 ? "es" : ""}:</div>`}
                  ${syllabusMatches.map(renderTodoRow).join("")}
                ` : ""}
                ${(!visibleQueue.length && !syllabusMatches.length) ? `
                  <div class="callout callout-ok">${!isMix && qLow ? `No ${esc(ui.todoSubj)} task or competency matches "${esc(ui.todoQuery)}". Click <strong>+ Log Studied</strong> above to log it directly!` : isMix ? "All prioritized tasks for today are checked off! Add a custom task or raise your Daily Limit in <strong>Data</strong> if you want extra stretch targets." : `All ${esc(ui.todoSubj)} tasks in scope are done or snoozed! Click <strong>+ Log Studied</strong> to log extra study.`}</div>
                ` : ""}
              </div>
              ${hasMore ? `<button class="btn btn-sm" id="todoLoadMoreBtn" style="width:100%;margin-top:8px;">Show More (${queueMatches.length - visibleQueue.length} remaining in ${esc(ui.todoSubj)})</button>` : ""}
            `;
          })()}

          ${ev.completedToday.length ? `
            <div class="todo-done-head">
              <span class="label" style="margin:0;">Completed Today (${ev.completedToday.length})</span>
              <button class="btn btn-xs" id="toggleDoneTodayBtn">${ui.showDoneToday ? "Hide" : "Show"}</button>
            </div>
            ${ui.showDoneToday ? `
              <div class="list-stack" style="margin-top:8px;">
                ${ev.completedToday.map((q) => {
                  const curCompLv = q.targetCode ? (st.mastery[q.targetCode]?.level || 0) : null;
                  const curPyqLv = q.pyqKey ? (st.pyqStatus[q.pyqKey]?.level || 0) : null;
                  return `
                  <div class="todo-row todo-clickable is-done" data-todo-open="${esc(q.id)}" title="Click to see competency details">
                    <input class="todo-check" type="checkbox" data-todo-toggle="${esc(q.id)}" checked aria-label="Unmark done">
                    <div class="todo-main">
                      <div class="todo-title">${esc(q.title)}</div>
                      <div class="row-meta">
                        ${subjBadge(q.subject)}
                        <span class="badge badge-ok">DONE</span>
                        ${(() => {
                          const ar = q.autoRev || st.todoDone?.[ev.refDate]?.[q.id]?.autoRev;
                          if (!ar) return "";
                          const isRisk = !!ev.subjectStats[q.subject]?.passRisk;
                          const iv = ar.type === "pyq"
                            ? Engine.pyqRecallIntervalDays(ar.nextLevel, isRisk)
                            : Engine.recallIntervalDays(ar.nextLevel, isRisk);
                          return `<span class="badge badge-accent">L${ar.prevLevel}→L${ar.nextLevel} · Next ${iv}d</span>`;
                        })()}
                        <span class="badge">${esc(q.kind)}</span>
                      </div>
                      ${q.targetCode ? `
                        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:6px;">
                          <span class="muted mono" style="font-size:10px;">${curCompLv === 0 ? "Rate mastery:" : `Mastery L${curCompLv}:`}</span>
                          <div class="mastery-strip">
                            ${[1, 2, 3, 4].map((lv) => `<button class="m-btn lvl-${lv} ${curCompLv === lv ? "active" : ""}" data-bump-comp="${esc(q.targetCode)}" data-blvl="${lv}" title="${Engine.MASTERY_LABELS[lv]}">L${lv}</button>`).join("")}
                          </div>
                        </div>
                      ` : q.pyqKey ? `
                        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:6px;">
                          <span class="muted mono" style="font-size:10px;">${curPyqLv === 0 ? "Update PYQ:" : `PYQ: ${Engine.PYQ_LABELS[curPyqLv]}`}</span>
                          <div class="mastery-strip">
                            ${[[1, "R", "Read"], [2, "W", "Written"], [3, "✓", "Ready"]].map(([lv, ch, lbl]) => `<button class="m-btn lvl-${lv === 1 ? 2 : lv === 2 ? 3 : 4} ${curPyqLv === lv ? "active" : ""}" data-bump-pyq="${esc(q.pyqKey)}" data-bplvl="${lv}" title="${lbl}">${ch}</button>`).join("")}
                          </div>
                        </div>
                      ` : ""}
                    </div>
                    ${q.isCustom ? `<button class="btn btn-xs" data-todo-del="${esc(q.id)}" title="Remove custom task">Del</button>` : ""}
                  </div>
                `;
                }).join("")}
              </div>
            ` : ""}
          ` : ""}

          ${ev.snoozedTodos && ev.snoozedTodos.length ? `
            <div class="todo-done-head">
              <span class="label" style="margin:0;">Snoozed (${ev.snoozedTodos.length})</span>
              <button class="btn btn-xs" id="toggleSnoozedBtn">${ui.showSnoozed ? "Hide" : "Show"}</button>
            </div>
            ${ui.showSnoozed ? `
              <div class="list-stack" style="margin-top:8px;">
                ${ev.snoozedTodos.map((s) => `
                  <div class="todo-row" style="opacity:0.86;">
                    <div class="todo-main">
                      <div class="todo-title" style="font-size:12.5px;">${esc(s.title)}</div>
                      <div class="row-meta">
                        ${subjBadge(s.subject)}
                        <span class="badge badge-cold">Back ${esc(fmtDateShort(s.until))} (${s.daysUntil}d)</span>
                        <span class="badge">${esc(s.kind)}</span>
                      </div>
                    </div>
                    <div class="todo-actions">
                      <button class="btn btn-xs" data-todo-wake="${esc(s.id)}" data-wake-custom="${s.isCustom ? "1" : "0"}" title="Bring back to today's list">Wake</button>
                    </div>
                  </div>
                `).join("")}
              </div>
            ` : ""}
          ` : ""}
        </div>

        <div class="list-stack" style="gap:12px;">
          <div class="card">
            <div class="card-head">
              <h2 class="card-title">1-Week Ahead Target (+${ev.aheadRadar.aheadDays}D)</h2>
              <span class="badge ${ev.aheadRadar.statusCls}">${esc(ev.aheadRadar.status)}</span>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:5px;">
              <span class="text-2">${ev.aheadRadar.source === "schedule" ? "Pre-read upcoming classes" : "Projected next-week syllabus (vacation)"}</span>
              <span class="mono fw-700">${ev.aheadRadar.prepped}/${ev.aheadRadar.total} (${ev.aheadRadar.pct}%)</span>
            </div>
            <div class="bar" style="margin-bottom:8px;"><div class="bar-fill ${ev.aheadRadar.pct >= 85 ? "ok" : ""}" style="width:${ev.aheadRadar.pct}%"></div></div>
            ${ev.aheadRadar.items.length ? `
              <div style="display:flex;flex-wrap:wrap;gap:5px;">
                ${ev.aheadRadar.items.map((x) => `
                  <span class="chip-code" data-open-comp="${esc(x.comp.code)}" style="${x.level >= 2 ? "border-color:var(--ok);color:var(--ok);" : x.level === 1 ? "border-color:var(--accent);color:var(--accent);" : ""}">${esc(x.comp.code)} · L${x.level}</span>
                `).join("")}
              </div>
              <div class="muted" style="font-size:11px;margin-top:6px;">Studied+ (L2+): <span class="mono">${ev.aheadRadar.studied}/${ev.aheadRadar.total}</span> · Click any code chip to pre-read &amp; rate it.</div>
            ` : `<div class="muted" style="font-size:12px;">All competencies in this window are covered!</div>`}
          </div>

          <div class="card">
            <div class="card-head">
              <h2 class="card-title">Upcoming Classes (${ev.aheadRadar.aheadDays}D · ${esc(ev.batch)})</h2>
              <button class="btn btn-xs" data-go-tab="schedule">Full Timetable</button>
            </div>
            ${ev.upcomingSessions.length ? `
              <div class="list-stack">
                ${ev.upcomingSessions.slice(0, 6).map((u) => `
                  <div class="row-item" style="padding:7px 9px;">
                    <div class="row-main">
                      <div style="font-size:12px;font-weight:600;">${esc(u.text.slice(0, 90))}${u.text.length > 90 ? "…" : ""}</div>
                      <div class="row-meta">
                        ${subjBadge(u.subject)}
                        <span class="badge">${u.delta === 0 ? "TODAY" : u.delta === 1 ? "TOMORROW" : fmtDateShort(u.date)}</span>
                        <span class="badge">${esc(u.time)}</span>
                        ${u.unprepped.slice(0, 3).map((c) => `<span class="chip-code" data-open-comp="${esc(c)}">${esc(c)}</span>`).join("")}
                      </div>
                    </div>
                  </div>
                `).join("")}
              </div>
            ` : `<div class="muted" style="font-size:12px;">No scheduled classes in the next 7 days from <span class="mono">${esc(ev.refDate)}</span> (vacation / holiday window or past Dec 2026 PDF). Change Reference Date in <strong>Data</strong> to simulate any week.</div>`}
          </div>

          <div class="card">
            <div class="card-head">
              <h2 class="card-title">Recently Taught (Last 7 Days)</h2>
              <span class="badge">7D LOG: ${ev.totalStudyMins7d}m</span>
            </div>
            ${ev.recentTaught.length ? `
              <div class="list-stack">
                ${ev.recentTaught.slice(0, 5).map((r) => `
                  <div class="row-item" style="padding:7px 9px;">
                    <div class="row-main">
                      <div style="font-size:12px;">${esc(r.text.slice(0, 88))}${r.text.length > 88 ? "…" : ""}</div>
                      <div class="row-meta">
                        ${subjBadge(r.subject)}
                        <span class="badge">${fmtDateShort(r.date)}</span>
                        ${r.codes.slice(0, 3).map((c) => {
                          const lv = st.mastery[c]?.level || 0;
                          return `<span class="chip-code" data-open-comp="${esc(c)}" style="${lv >= 3 ? "border-color:var(--ok);color:var(--ok);" : lv === 0 ? "border-color:var(--warn);color:var(--warn);" : ""}">${esc(c)} [${lv}]</span>`;
                        }).join("")}
                      </div>
                    </div>
                  </div>
                `).join("")}
              </div>
            ` : `<div class="muted" style="font-size:12px;">No classes in the prior 7 days from <span class="mono">${esc(ev.refDate)}</span>.</div>`}
          </div>

          ${(ev.dueRevisions.length || (ev.duePyqRevisions && ev.duePyqRevisions.length) || (ev.dueLadderRevisions && ev.dueLadderRevisions.length)) ? `
            <div class="card">
              <div class="card-head">
                <h2 class="card-title">Smart Spaced Revision Due (3-7-14-30d)</h2>
                ${ev.dueRevisionsDeferred > 0 ? `<span class="badge badge-cold" title="Daily stagger cap active so bulk-rated topics don't pile up on one day">+${ev.dueRevisionsDeferred} staggered</span>` : ""}
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:5px;">
                ${ev.dueRevisions.map((r) => `<span class="chip-code" data-open-comp="${esc(r.code)}" style="${r.ratio >= 2 ? "border-color:var(--warn);color:var(--warn);" : ""}">${esc(r.code)} · L${r.level} (${r.age}d/${r.interval}d)</span>`).join("")}
                ${(ev.duePyqRevisions || []).map((r) => `<span class="chip-code" data-ex-open-pyq="${esc(r.topName)}" data-ex-pyq-subj="${esc(r.subj)}" style="border-color:var(--danger);color:var(--danger);">PYQ: ${esc(r.topName.slice(0, 22))} · L${r.level} (${r.age}d/${r.interval}d)</span>`).join("")}
                ${(ev.dueLadderRevisions || []).map((r) => `<span class="badge badge-accent">${esc(r.title.slice(0, 22))} · L${r.level} (${r.age}d/${r.interval}d)</span>`).join("")}
              </div>
            </div>
          ` : ""}
        </div>
      </div>

      <div class="card" style="margin-top:12px;">
        <div class="card-head">
          <div>
            <h2 class="card-title">12-Week Study Consistency Heatmap &amp; Subject Balance</h2>
            <div class="muted mono" style="font-size:10.5px;">${ev.heatmap.activeDays}/${ev.heatmap.totalDays} active days · ${ev.heatmap.totalDone} task(s) checked · ${ev.heatmap.totalMins}m logged</div>
          </div>
          <span class="badge">30D BALANCE</span>
        </div>
        <div class="grid grid-asym" style="gap:14px;align-items:center;">
          <div class="hm-wrap">
            <div class="hm-grid">
              ${ev.heatmap.cells.map((c) => `<div class="hm-cell lv-${c.level} ${c.isRef ? "is-ref" : ""}" title="${esc(c.date)} · ${c.doneCnt} task(s) · ${c.mins}m"></div>`).join("")}
            </div>
          </div>
          <div class="list-stack" style="gap:6px;">
            ${ev.heatmap.balance.map((b) => `
              <div>
                <div style="display:flex;justify-content:space-between;font-size:11.5px;margin-bottom:2px;">
                  <span class="fw-600">${subjBadge(b.subject)} ${esc(b.name)}</span>
                  <span class="mono muted">${ev.heatmap.balTotal > 0 ? b.pct + "%" : "—"}</span>
                </div>
                <div class="bar"><div class="bar-fill ${b.subject.toLowerCase()}" style="width:${b.pct}%"></div></div>
              </div>
            `).join("")}
          </div>
        </div>
      </div>
    `;
  }

  /* -----------------------------------------------------------------------
   * VIEW 2: SCHEDULE (Batch B1 Smart Filtered)
   * ----------------------------------------------------------------------- */
  function renderSchedule(ev, st) {
    const batch = st.profile.batch || "B1";
    const months = ["ALL", ...Array.from(new Set(ui.data.schedule.map((d) => d.month)))];
    const q = ui.schedQuery.trim().toLowerCase();

    const filteredDays = ui.data.schedule
      .filter((day) => {
        if (ui.schedMonth !== "ALL" && day.month !== ui.schedMonth) return false;
        const delta = Engine.daysBetween(ev.refDate, day.date);
        if (ui.schedWindow === "UPCOMING" && delta < 0) return false;
        if (ui.schedWindow === "PAST" && delta >= 0) return false;
        return true;
      })
      .map((day) => {
        const sessions = day.sessions
          .map((s, idx) => {
            const bt = Engine.extractBatchText(s.raw, batch);
            return { s, idx, bt, key: Engine.makeSessionKey(day.date, s.time, idx) };
          })
          .filter(({ s, bt }) => {
            if (ui.schedSubj !== "ALL" && s.subject !== ui.schedSubj) return false;
            if (ui.schedType !== "ALL" && s.type !== ui.schedType) return false;
            if (batch !== "ALL" && bt.isMerged && !bt.filtered) return false;
            if (q && !bt.text.toLowerCase().includes(q) && !s.raw.toLowerCase().includes(q)) return false;
            return true;
          });
        return { ...day, sessions };
      })
      .filter((d) => d.sessions.length > 0);

    return `
      <div class="page-head">
        <div>
          <h1 class="page-title">MTMC Class Schedule (Oct – Dec 2026)</h1>
          <p class="page-sub">Auto-filtered for <span class="badge badge-accent">Batch ${esc(batch)}</span> · Click any CBME code chip to study/rate it before class.</p>
        </div>
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
          <button class="btn btn-sm btn-primary" id="schedExportIcsBtn">Export Classes .ics</button>
          <div class="seg-group">
            <button class="seg-btn ${ui.schedWindow === "UPCOMING" ? "active" : ""}" data-sw="UPCOMING">Today &amp; Upcoming</button>
            <button class="seg-btn ${ui.schedWindow === "PAST" ? "active" : ""}" data-sw="PAST">Past Classes</button>
            <button class="seg-btn ${ui.schedWindow === "ALL" ? "active" : ""}" data-sw="ALL">All</button>
          </div>
        </div>
      </div>

      <div class="toolbar">
        <div class="search-wrap">
          <input class="input" id="schedSearch" placeholder="Search topic, faculty, PY2.6, DOAP..." value="${esc(ui.schedQuery)}">
        </div>
        <select class="select" id="schedMonthSel">
          ${months.map((m) => `<option value="${esc(m)}" ${ui.schedMonth === m ? "selected" : ""}>${m === "ALL" ? "All Months" : esc(m)}</option>`).join("")}
        </select>
        <select class="select" id="schedSubjSel">
          <option value="ALL" ${ui.schedSubj === "ALL" ? "selected" : ""}>All Subjects</option>
          <option value="AN" ${ui.schedSubj === "AN" ? "selected" : ""}>Anatomy</option>
          <option value="PY" ${ui.schedSubj === "PY" ? "selected" : ""}>Physiology</option>
          <option value="BC" ${ui.schedSubj === "BC" ? "selected" : ""}>Biochemistry</option>
          <option value="OTHER" ${ui.schedSubj === "OTHER" ? "selected" : ""}>Other / Holiday</option>
        </select>
        <select class="select" id="schedTypeSel">
          ${["ALL", "LECTURE", "LECTURE+DH", "PRACTICAL", "SGT", "SDL", "ECE", "EXAM", "HOLIDAY"].map((t) => `<option value="${t}" ${ui.schedType === t ? "selected" : ""}>${t === "ALL" ? "All Types" : t}</option>`).join("")}
        </select>
      </div>

      <div class="muted mono" style="font-size:11px;margin-bottom:8px;">Showing ${filteredDays.length} day(s) · Ref date ${esc(ev.refDate)} · Change Batch or Ref date in <strong>Data</strong></div>

      ${filteredDays.length ? filteredDays.map((day) => {
        const isToday = day.date === ev.refDate;
        return `
          <div class="day-card ${isToday ? "is-today" : ""}">
            <div class="day-head">
              <div>
                <span class="day-date">${esc(day.date)} · ${esc(day.day)}</span>
                ${isToday ? `<span class="badge badge-accent" style="margin-left:6px;">TODAY</span>` : ""}
              </div>
              <span class="badge">${esc(day.month)}</span>
            </div>
            ${day.sessions.map(({ s, bt, key }) => {
              const chk = st.classChecks[key] || { pre: false, done: false };
              const showFull = ui.schedExpandRaw[key];
              const codes = bt.filtered ? Engine.parseCodesFromText(bt.text) : (s.codes || []);
              return `
                <div class="session-row ${chk.done ? "done" : ""}">
                  <div class="session-time">${esc(s.time)}</div>
                  <div class="session-subj" style="display:flex;gap:4px;flex-wrap:wrap;">
                    ${subjBadge(s.subject)}
                    <span class="badge ${s.type === "EXAM" ? "badge-danger" : s.type === "HOLIDAY" ? "badge-cold" : ""}">${esc(s.type)}</span>
                  </div>
                  <div class="session-body">
                    <div style="font-size:12.5px;font-weight:500;">${esc(showFull ? s.raw : bt.text)}</div>
                    <div class="row-meta">
                      ${codes.map((c) => {
                        const lv = st.mastery[c]?.level || 0;
                        return `<span class="chip-code" data-open-comp="${esc(c)}" style="${lv >= 3 ? "border-color:var(--ok);color:var(--ok);" : ""}">${esc(c)} · L${lv}</span>`;
                      }).join("")}
                      ${bt.isMerged && bt.filtered ? `<button class="btn btn-xs" data-expand-raw="${esc(key)}">${showFull ? "Only " + batch : "All Batches"}</button>` : ""}
                    </div>
                  </div>
                  <div class="session-act" style="display:flex;gap:10px;align-items:center;">
                    ${s.type !== "HOLIDAY" ? `
                      <label class="check-row"><input type="checkbox" data-chk-key="${esc(key)}" data-chk-field="pre" ${chk.pre ? "checked" : ""}>Pre</label>
                      <label class="check-row"><input type="checkbox" data-chk-key="${esc(key)}" data-chk-field="done" ${chk.done ? "checked" : ""}>Done</label>
                    ` : ""}
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        `;
      }).join("") : `
        <div class="card" style="text-align:center;padding:24px;">
          <div class="muted">No classes match these filters. Try switching to <strong>Past Classes</strong> or <strong>All</strong>.</div>
        </div>
      `}
    `;
  }

  /* -----------------------------------------------------------------------
   * VIEW 3: CBME 2024 COMPETENCIES (All 632)
   * ----------------------------------------------------------------------- */
  function renderCompetencies(ev, st) {
    const topics = ui.data.competencies.topics[ui.compSubj] || [];
    const q = ui.compQuery.trim().toLowerCase();

    const filtered = ui.data.competencies.competencies.filter((c) => {
      if (c.subject !== ui.compSubj) return false;
      if (ui.compTopic !== "ALL" && String(c.topicNum) !== ui.compTopic) return false;
      if (ui.compCore === "CORE" && !c.core) return false;
      if (ui.compCore === "NON" && c.core) return false;
      if (ui.compMode === "PRAC" && !Engine.isPracticalCompetency(c)) return false;
      if (ui.compMode === "HISTO" && !Engine.isHistologyCompetency(c)) return false;
      const lv = st.mastery[c.code]?.level || 0;
      if (ui.compStatus === "UNSEEN" && lv !== 0) return false;
      if (ui.compStatus === "LEARNING" && (lv < 1 || lv > 2)) return false;
      if (ui.compStatus === "STRONG" && lv < 3) return false;
      const si = ev.schedIdx.map[c.code];
      const sStat = si ? si.status : "unscheduled";
      if (ui.compSched === "TAUGHT" && sStat !== "taught" && sStat !== "today") return false;
      if (ui.compSched === "UPCOMING" && sStat !== "upcoming") return false;
      if (ui.compSched === "BACKLOG" && !((sStat === "taught" || sStat === "today") && lv <= 1)) return false;
      if (q && !`${c.code} ${c.topicTitle} ${c.description}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const ss = ev.subjectStats[ui.compSubj];
    const shown = filtered.slice(0, ui.compLimit);

    return `
      <div class="page-head">
        <div>
          <h1 class="page-title">NMC CBME 2024 Competencies</h1>
          <p class="page-sub">${ss.name}: <span class="mono">${ss.mastered}</span> mastered · <span class="mono">${ss.studiedPlus}/${ss.compTotal}</span> studied+ · <span class="mono">${ss.backlogCount}</span> taught backlog</p>
        </div>
        <div class="seg-group">
          ${Engine.SUBJECTS.map((s) => `<button class="seg-btn ${ui.compSubj === s ? "active" : ""}" data-cs="${s}">${s} (${ev.subjectStats[s].compTotal})</button>`).join("")}
        </div>
      </div>

      <div class="toolbar">
        <div class="search-wrap">
          <input class="input" id="compSearch" placeholder="Search AN1.1, brachial plexus, glycolysis, enzyme..." value="${esc(ui.compQuery)}">
        </div>
        <select class="select" id="compTopicSel" style="max-width:220px;">
          <option value="ALL">All Topics (${topics.length})</option>
          ${topics.map((t) => `<option value="${t.num}" ${ui.compTopic === String(t.num) ? "selected" : ""}>${t.num}. ${esc(t.title.slice(0, 32))}</option>`).join("")}
        </select>
        <select class="select" id="compCoreSel">
          <option value="ALL" ${ui.compCore === "ALL" ? "selected" : ""}>Core + Non</option>
          <option value="CORE" ${ui.compCore === "CORE" ? "selected" : ""}>Core Only</option>
          <option value="NON" ${ui.compCore === "NON" ? "selected" : ""}>Non-Core</option>
        </select>
        <select class="select" id="compModeSel">
          <option value="ALL" ${ui.compMode === "ALL" ? "selected" : ""}>All Types</option>
          <option value="PRAC" ${ui.compMode === "PRAC" ? "selected" : ""}>Practical / DOAP / OSPE</option>
          <option value="HISTO" ${ui.compMode === "HISTO" ? "selected" : ""}>Histology / Spots</option>
        </select>
        <select class="select" id="compSchedSel">
          <option value="ALL" ${ui.compSched === "ALL" ? "selected" : ""}>Any Schedule</option>
          <option value="TAUGHT" ${ui.compSched === "TAUGHT" ? "selected" : ""}>Taught in Class</option>
          <option value="BACKLOG" ${ui.compSched === "BACKLOG" ? "selected" : ""}>Taught Backlog (L0-1)</option>
          <option value="UPCOMING" ${ui.compSched === "UPCOMING" ? "selected" : ""}>Upcoming</option>
        </select>
        <select class="select" id="compStatusSel">
          <option value="ALL" ${ui.compStatus === "ALL" ? "selected" : ""}>Any Mastery</option>
          <option value="UNSEEN" ${ui.compStatus === "UNSEEN" ? "selected" : ""}>0 · Unseen</option>
          <option value="LEARNING" ${ui.compStatus === "LEARNING" ? "selected" : ""}>1–2 · Skim/Studied</option>
          <option value="STRONG" ${ui.compStatus === "STRONG" ? "selected" : ""}>3–4 · Confident/Mastered</option>
        </select>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
        <div class="muted mono" style="font-size:11px;">Showing ${shown.length} of ${filtered.length} matching competencies · 0=Unseen 1=Skim 2=Studied 3=Confident 4=Mastered</div>
        ${(filtered.length > 0 || ui.lastBulkUndo) ? `
          <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
            ${filtered.length > 0 ? `
              <span class="muted" style="font-size:11px;">Bulk mark ${filtered.length} filtered (raises only):</span>
              <button class="btn btn-xs" data-comp-bulk-lvl="1" title="Raise L0 competencies to L1 Skim">L1 Skim</button>
              <button class="btn btn-xs btn-primary" data-comp-bulk-lvl="2" title="Raise L0–L1 competencies to L2 Studied">L2 Studied</button>
              <button class="btn btn-xs" data-comp-bulk-lvl="3" title="Raise L0–L2 competencies to L3 Confident">L3 Confident</button>
              <button class="btn btn-xs" data-comp-bulk-mode="bump" title="Bump each filtered competency by +1 (max L4)">L+1</button>
            ` : ""}
            ${ui.lastBulkUndo ? `<button class="btn btn-xs" id="compBulkUndoBtn" title="Undo last bulk mastery update">Undo (${ui.lastBulkUndo.count})</button>` : ""}
          </div>
        ` : ""}
      </div>

      <div class="table-wrap">
        <table class="bbs">
          <thead>
            <tr>
              <th>Code</th>
              <th>Competency &amp; Topic</th>
              <th>Class</th>
              <th>Mastery (0→4)</th>
            </tr>
          </thead>
          <tbody>
            ${shown.map((c) => {
              const lv = st.mastery[c.code]?.level || 0;
              const si = ev.schedIdx.map[c.code];
              return `
                <tr>
                  <td style="white-space:nowrap;">
                    <span class="chip-code" data-open-comp="${esc(c.code)}">${esc(c.code)}</span>
                    <div style="margin-top:4px;display:flex;gap:3px;flex-wrap:wrap;">
                      <span class="badge ${c.core ? "" : "badge-cold"}">${c.core ? "C" : "NC"}</span>
                      ${c.level ? `<span class="badge">${esc(c.level)}</span>` : ""}
                    </div>
                  </td>
                  <td>
                    <div style="font-size:12.5px;cursor:pointer;" data-open-comp="${esc(c.code)}">${esc(c.description)}</div>
                    <div class="muted mono" style="font-size:10px;margin-top:3px;">T${c.topicNum}: ${esc(c.topicTitle)} ${c.domain ? `· ${esc(c.domain)}` : ""}</div>
                  </td>
                  <td style="white-space:nowrap;">
                    ${si ? `<span class="badge ${si.status === "today" ? "badge-accent" : si.status === "taught" ? (lv <= 1 ? "badge-warn" : "badge-ok") : "badge-accent"}">${si.status.toUpperCase()}</span><div class="mono muted" style="font-size:10px;margin-top:2px;">${fmtDateShort(si.lastDate)}</div>` : `<span class="muted" style="font-size:11px;">—</span>`}
                  </td>
                  <td>
                    <div class="mastery-strip">
                      ${[0, 1, 2, 3, 4].map((i) => `<button class="m-btn lvl-${i} ${lv === i ? "active" : ""}" data-comp-rate="${esc(c.code)}" data-rlvl="${i}" title="${Engine.MASTERY_LABELS[i]}">${i}</button>`).join("")}
                    </div>
                  </td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>

      ${filtered.length > shown.length ? `
        <div style="text-align:center;margin-top:12px;">
          <button class="btn" id="compLoadMore">Load More (${filtered.length - shown.length} remaining)</button>
        </div>
      ` : ""}
    `;
  }

  /* -----------------------------------------------------------------------
   * VIEW 4: EXAM INTEL & KMC/MAHE PYQ BANK
   * ----------------------------------------------------------------------- */
  function renderExam(ev, st) {
    const ep = ui.data.examPattern;
    const header = `
      <div class="page-head">
        <div>
          <h1 class="page-title">Exam Analyzer, Blueprint &amp; PYQ Bank</h1>
          <p class="page-sub">Upcoming exam planner + KMC Manipal papers (2020–2024) + official NMC CBME 2024 rules.</p>
        </div>
        <div class="seg-group">
          <button class="seg-btn ${ui.examSub === "PLANNER" ? "active" : ""}" data-exsub="PLANNER">Upcoming (${ev.examAnalyses.length})</button>
          <button class="seg-btn ${ui.examSub === "SPRINT" ? "active" : ""}" data-exsub="SPRINT">Sprint${ev.sprintPlan?.examPlans?.length ? ` (${ev.sprintPlan.examPlans.length})` : ""}</button>
          <button class="seg-btn ${ui.examSub === "CALENDAR" ? "active" : ""}" data-exsub="CALENDAR">Calendar</button>
          <button class="seg-btn ${ui.examSub === "PYQS" ? "active" : ""}" data-exsub="PYQS">PYQs (1,240)</button>
          <button class="seg-btn ${ui.examSub === "BLUEPRINT" ? "active" : ""}" data-exsub="BLUEPRINT">Blueprint</button>
        </div>
      </div>
    `;

    if (ui.examSub === "PLANNER") {
      return header + `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
          <span class="muted" style="font-size:12px;">Add your upcoming Sessional, FA, PCT, Viva or University paper — the engine analyzes your syllabus, matches KMC HOT PYQs, estimates your band &amp; tells you exactly what to read each day.</span>
          <button class="btn btn-primary btn-sm" id="exAddBtn">+ Add Upcoming Exam</button>
        </div>

        ${ev.examAnalyses.length ? ev.examAnalyses.map((ea) => `
          <div class="card" style="margin-bottom:12px;border-left:3px solid var(--${ea.exam.subject.toLowerCase()});">
            <div class="card-head">
              <div>
                <div style="font-size:15px;font-weight:700;">${esc(ea.exam.name)}</div>
                <div class="row-meta">
                  ${subjBadge(ea.exam.subject)}
                  <span class="badge">${esc(ea.exam.type)}</span>
                  <span class="badge">${esc(ea.exam.date)}</span>
                  <span class="badge ${ea.daysLeft < 0 ? "badge-cold" : ea.daysLeft <= 5 ? "badge-danger" : "badge-accent"}">${ea.daysLeft < 0 ? `${Math.abs(ea.daysLeft)}d ago` : ea.daysLeft === 0 ? "TODAY" : `${ea.daysLeft}d left`}</span>
                  <span class="badge ${ea.risk.cls}">${esc(ea.risk.label)}</span>
                </div>
                ${ea.matchSummary || ea.scopeNote ? `<div class="muted mono" style="font-size:10px;margin-top:3px;">${esc(ea.matchSummary || ea.scopeNote)}</div>` : ""}
                ${ea.unmatchedCodes && ea.unmatchedCodes.length ? `<div class="row-meta" style="margin-top:4px;"><span class="badge badge-warn">Not in CBME 2024: ${esc(ea.unmatchedCodes.join(", "))}</span></div>` : ""}
              </div>
              <div style="display:flex;gap:8px;align-items:center;">
                <div style="text-align:right;">
                  <div class="mono fw-700" style="font-size:22px;line-height:1;">${Math.round(ea.readiness)}%</div>
                  <div class="mono muted" style="font-size:10px;">EST ${esc(ea.estBand)}</div>
                </div>
                <button class="btn btn-xs" data-edit-exam="${esc(ea.exam.id)}">Edit</button>
              </div>
            </div>

            <div class="kpi-mini" style="margin-bottom:10px;">
              <div class="kpi-cell" style="padding:8px;">
                <div class="kpi-val" style="font-size:16px;">${ea.studiedPlus}/${ea.totalComps}</div>
                <div class="kpi-lbl">CBME Studied+ (${ea.compPct}%)</div>
              </div>
              <div class="kpi-cell" style="padding:8px;">
                <div class="kpi-val" style="font-size:16px;">${ea.hotDone}/${ea.hotTotal}</div>
                <div class="kpi-lbl">HOT PYQs Done (${ea.pyqPct}%)</div>
              </div>
              <div class="kpi-cell" style="padding:8px;">
                <div class="kpi-val" style="font-size:16px;">${ea.compsPerDay}/d</div>
                <div class="kpi-lbl">CBME Pace (${ea.prepDays}d)</div>
              </div>
              <div class="kpi-cell" style="padding:8px;">
                <div class="kpi-val" style="font-size:16px;">${ea.hotPerDay}/d</div>
                <div class="kpi-lbl">HOT PYQ Pace</div>
              </div>
            </div>

            ${ea.exam.notes ? `<div class="callout" style="margin-bottom:10px;">${esc(ea.exam.notes)}</div>` : ""}

            <div class="grid grid-2" style="gap:12px;">
              <div>
                <div class="label" style="margin-bottom:6px;">Must Read First · High-Yield PYQs (${ea.mustReadPyqs.length})</div>
                ${ea.mustReadPyqs.length ? `
                  <div class="list-stack">
                    ${ea.mustReadPyqs.slice(0, 6).map((p) => `
                      <div class="row-item" style="padding:7px 9px;">
                        <div class="row-main">
                          <div style="font-size:12px;font-weight:600;">${esc(p.topic.topic)}</div>
                          <div class="row-meta">
                            <span class="badge ${p.topic.tier === "HOT" ? "badge-hot" : p.topic.tier === "WARM" ? "badge-warm" : "badge-cold"}">${p.topic.tier} ${p.topic.count}×</span>
                            <span class="badge">${esc(p.topic.type)}</span>
                            <span class="muted mono" style="font-size:10px;">${esc(Engine.PYQ_LABELS[p.level])}</span>
                          </div>
                        </div>
                        <button class="btn btn-xs" data-ex-open-pyq="${esc(p.topic.topic)}" data-ex-pyq-subj="${ea.exam.subject}">Read</button>
                      </div>
                    `).join("")}
                  </div>
                ` : `<div class="muted" style="font-size:12px;">All matched PYQs marked Ready, or pick PYQ chapters in Edit.</div>`}
              </div>

              <div>
                <div class="label" style="margin-bottom:6px;">Core CBME Gaps To Clear (${ea.coreGaps.length})</div>
                ${ea.coreGaps.length ? `
                  <div class="list-stack">
                    ${ea.coreGaps.slice(0, 6).map(({ comp, level }) => `
                      <div class="row-item" style="padding:7px 9px;">
                        <div class="row-main">
                          <div style="font-size:12px;font-weight:600;"><span class="mono">${esc(comp.code)}</span> · ${esc(comp.topicTitle)}</div>
                          <div class="muted" style="font-size:11.5px;">${esc(comp.description.slice(0, 95))}${comp.description.length > 95 ? "…" : ""}</div>
                          <div class="row-meta">
                            <span class="badge ${comp.core ? "" : "badge-cold"}">${comp.core ? "CORE" : "NON-CORE"}</span>
                            <span class="badge ${level === 0 ? "badge-danger" : "badge-warn"}">L${level} ${Engine.MASTERY_LABELS[level]}</span>
                          </div>
                        </div>
                        <button class="btn btn-xs" data-open-comp="${esc(comp.code)}">Open</button>
                      </div>
                    `).join("")}
                  </div>
                ` : `<div class="callout callout-ok">All scoped competencies are Confident or Mastered (L3+)! Focus on timed LAQs.</div>`}
              </div>
            </div>
          </div>
        `).join("") : `
          <div class="card" style="text-align:center;padding:30px;">
            <div class="fw-700" style="margin-bottom:6px;">No upcoming exams added yet</div>
            <div class="muted" style="font-size:12.5px;margin-bottom:14px;">Click below to add your next Sessional, FA, PCT, or Viva — use <strong>Select Taught So Far</strong> inside the form to build a syllabus instantly from your Oct–Dec 2026 class schedule!</div>
            <button class="btn btn-primary" id="exEmptyAddBtn">+ Add First Upcoming Exam</button>
          </div>
        `}
      `;
    }

    if (ui.examSub === "SPRINT") {
      const sp = ev.sprintPlan;
      const winDays = Number(ui.sprintWindow) || 90;
      const selExam = ui.sprintExam && ui.sprintExam !== "ALL" && sp.examPlans.some((p) => p.id === ui.sprintExam)
        ? ui.sprintExam
        : "ALL";
      const filteredDays = sp.days.filter((d) => {
        if (d.index >= winDays) return false;
        if (selExam !== "ALL") {
          const hasExam = d.exams.some((ex) => ex.id === selExam);
          const hasComp = d.comps.some((c) => c.examIds.includes(selExam));
          const hasPyq = d.pyqs.some((p) => p.examIds.includes(selExam));
          const hasRev = d.revs.some((r) => (r.examIds || []).includes(selExam));
          const isPivotFor = d.pivotExamId === selExam;
          const isMockWave = d.dayKind === "MOCK" && sp.examPlans.find((p) => p.id === selExam)?.waveId === d.waveId;
          return hasExam || hasComp || hasPyq || hasRev || isPivotFor || isMockWave;
        }
        if (ui.sprintHideEmpty && d.dayKind !== "EXAM" && d.dayKind !== "MOCK" && d.dayKind !== "PIVOT" && !d.isToday && d.comps.length === 0 && d.pyqs.length === 0 && d.revs.length === 0) {
          return false;
        }
        return true;
      });
      const paceOpts = [
        { k: "auto", label: `Auto (${sp.autoBaseCap})` },
        { k: "light", label: "Light (5)" },
        { k: "balanced", label: "Balanced (7)" },
        { k: "intense", label: "Intense (10)" },
        { k: "max", label: "Max (14)" },
      ];
      const td = sp.todayDoneSummary || { comps: 0, pyqs: 0, tasks: 0, remaining: 0 };

      return header + `
        <div class="card" style="margin-bottom:12px;">
          <div class="card-head">
            <div>
              <h2 class="card-title">Ever-Calculating 90-Day Multi-Exam Sprint</h2>
              <div class="muted mono" style="font-size:10.5px;">
                ${esc(sp.startDate)} → ${esc(sp.endDate)} (${sp.horizonDays}d) · ${sp.examPlans.length} exam(s) · ${sp.waves.length} wave(s) · Auto-recalculates on every mark, study log &amp; exam edit
              </div>
            </div>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
              <span class="badge ${sp.overallStatusCls}">${esc(sp.overallStatus)}</span>
              <button class="btn btn-sm btn-primary" id="spAddExamBtn">+ Add Exam</button>
            </div>
          </div>

          <div class="kpi-mini" style="margin-bottom:10px;">
            <div class="kpi-cell" style="padding:8px;">
              <div class="kpi-val" style="font-size:16px;">${sp.examPlans.length}<span class="muted" style="font-size:11px;"> / ${sp.waves.length}w</span></div>
              <div class="kpi-lbl">Exams in Next 90d</div>
            </div>
            <div class="kpi-cell" style="padding:8px;">
              <div class="kpi-val" style="font-size:16px;">${sp.totalCoreQueued}<span class="muted" style="font-size:11px;">/${sp.totalBacklogQueued}</span></div>
              <div class="kpi-lbl">Core / Total CBME · ${sp.totalHotQueued} HOT</div>
            </div>
            <div class="kpi-cell" style="padding:8px;">
              <div class="kpi-val" style="font-size:16px;">${sp.baseDailyCap}<span class="muted" style="font-size:11px;"> / ${sp.vacDailyCap}v</span></div>
              <div class="kpi-lbl">Daily Units (Class / Vac 1.5×)</div>
            </div>
            <div class="kpi-cell" style="padding:8px;">
              <div class="kpi-val" style="font-size:16px;">${sp.examPlans.length ? `${sp.avgReadinessNow}% → ${sp.avgReadinessProjected}%` : "—"}</div>
              <div class="kpi-lbl">Avg Exam Readiness Projection</div>
            </div>
          </div>

          <div class="sprint-controls">
            <div class="sprint-ctrl-group">
              <span class="mono muted" style="font-size:10px;">WINDOW</span>
              <div class="seg-group">
                <button class="seg-btn ${winDays === 14 ? "active" : ""}" data-sp-win="14">14d</button>
                <button class="seg-btn ${winDays === 30 ? "active" : ""}" data-sp-win="30">30d</button>
                <button class="seg-btn ${winDays === 90 ? "active" : ""}" data-sp-win="90">All ${sp.horizonDays}d</button>
              </div>
            </div>
            <div class="sprint-ctrl-group">
              <span class="mono muted" style="font-size:10px;">PACE</span>
              <select class="select" id="spPaceSelect" style="width:auto;padding:4px 8px;font-size:12px;">
                ${paceOpts.map((o) => `<option value="${o.k}" ${sp.paceMode === o.k ? "selected" : ""}>${esc(o.label)}</option>`).join("")}
              </select>
            </div>
            <div class="sprint-ctrl-group">
              <span class="mono muted" style="font-size:10px;">SCOPE</span>
              <div class="seg-group">
                <button class="seg-btn ${sp.scopeMode === "all" ? "active" : ""}" data-sp-scope="all">All Matched</button>
                <button class="seg-btn ${sp.scopeMode === "core_hot" ? "active" : ""}" data-sp-scope="core_hot">Core + HOT</button>
              </div>
            </div>
            <div class="sprint-ctrl-group">
              <button class="btn btn-xs ${ui.sprintHideEmpty ? "btn-active" : ""}" id="spToggleEmptyBtn">${ui.sprintHideEmpty ? "Showing Busy Days" : "Hide Rest Days"}</button>
              ${selExam !== "ALL" ? `<button class="btn btn-xs" id="spClearExamFilterBtn">Show All Exams</button>` : ""}
            </div>
          </div>

          <div class="sprint-insights">
            ${sp.insights.map((ins) => `<div class="callout ${ins.cls}" style="font-size:11.5px;margin:0;">${esc(ins.text)}</div>`).join("")}
            <div class="callout" style="font-size:11.5px;margin:0;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
              <span><strong>Today (${esc(ev.refDate)}):</strong> <span class="mono">${td.comps}</span> CBME raised to L2+ · <span class="mono">${td.pyqs}</span> PYQ practiced · <span class="mono">${td.tasks}</span> task(s) checked · <span class="mono">${td.remaining}</span> remaining in today's slot.</span>
              <span class="mono muted" style="font-size:10.5px;">${sp.totalSharedItems} shared ×2+ · ${sp.secondPassCount} 2nd-pass revs · ${sp.totalRevsQueued} total revs</span>
            </div>
          </div>

          ${sp.examPlans.length ? `
            <div class="label" style="margin-bottom:6px;">3-Month Exam Feasibility Board (${sp.examPlans.length})</div>
            <div class="table-wrap" style="margin-bottom:14px;">
              <table class="bbs">
                <thead>
                  <tr><th>Date</th><th>Exam</th><th>Status</th><th>Queued Plan</th><th>Now → Projected</th><th>Actions</th></tr>
                </thead>
                <tbody>
                  ${sp.examPlans.map((ep) => {
                    const isActiveFilter = selExam === ep.id;
                    return `
                      <tr style="${isActiveFilter ? "background:var(--accent-soft);" : ""}">
                        <td class="mono" style="white-space:nowrap;">
                          ${esc(ep.date)}
                          <div class="muted" style="font-size:10px;">${ep.daysLeft === 0 ? "TODAY" : `${ep.daysLeft}d left`}</div>
                        </td>
                        <td>
                          <div class="fw-600" style="font-size:12px;">${subjBadge(ep.subject)} ${esc(ep.name)}</div>
                          <div class="muted mono" style="font-size:10px;margin-top:2px;">
                            ${esc(ep.type)}${ep.isPracticalExam ? " · PRAC FOCUS" : ""} · ${esc(ep.waveLabel)}${ep.sharedCount > 0 ? ` · ${ep.sharedCount} shared` : ""}
                          </div>
                        </td>
                        <td style="white-space:nowrap;">
                          <span class="badge ${ep.statusCls}">${esc(ep.status)}</span>
                          ${ep.overflowCount > 0 ? `<div class="mono" style="font-size:10px;color:var(--danger);margin-top:2px;">${ep.overflowCount} deferred${ep.overflowCoreHot ? ` (${ep.overflowCoreHot} Core/HOT)` : ""}</div>` : ""}
                        </td>
                        <td class="mono" style="font-size:11px;white-space:nowrap;">
                          ${ep.schedComps} CBME (${ep.schedCore}C) · ${ep.schedPyqs} PYQ (${ep.schedHot}H)
                          <div class="muted" style="font-size:10px;">${ep.requiredUnits} units req</div>
                        </td>
                        <td>
                          <div class="sprint-proj-track">
                            <div class="sprint-proj-bar" title="Current ${ep.currentReadiness}% → Projected ${ep.projectedReadiness}%">
                              <div class="sprint-proj-fill" style="width:${ep.projectedReadiness}%"></div>
                              <div class="sprint-proj-now" style="width:${ep.currentReadiness}%"></div>
                            </div>
                            <span class="mono" style="font-size:10.5px;white-space:nowrap;">${ep.currentReadiness}%→<strong>${ep.projectedReadiness}%</strong></span>
                          </div>
                        </td>
                        <td style="white-space:nowrap;">
                          <button class="btn btn-xs ${isActiveFilter ? "btn-active" : ""}" data-sp-exam="${esc(ep.id)}">${isActiveFilter ? "Focused" : "Focus"}</button>
                          <button class="btn btn-xs" data-edit-exam="${esc(ep.id)}">Edit</button>
                        </td>
                      </tr>
                    `;
                  }).join("")}
                </tbody>
              </table>
            </div>
          ` : ""}

          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
            <span class="label" style="margin:0;">Day-by-Day Adaptive Schedule (${filteredDays.length} day${filteredDays.length === 1 ? "" : "s"}${selExam !== "ALL" ? " · filtered" : ""})</span>
            <span class="muted mono" style="font-size:10px;">Click any CBME code to update mastery · Click ✓ on a PYQ to advance Todo→Read→Written→Ready</span>
          </div>
          <div class="table-wrap">
            <table class="bbs">
              <thead><tr><th>Date &amp; Load</th><th>Phase</th><th>Assigned Exams, CBME, PYQs &amp; Spaced Revisions</th></tr></thead>
              <tbody>
                ${filteredDays.length ? filteredDays.map((d) => {
                  const rowCls = d.dayKind === "EXAM"
                    ? "sprint-row-exam"
                    : d.isToday
                      ? "sprint-row-today"
                      : d.dayKind === "PIVOT"
                        ? "sprint-row-pivot"
                        : d.dayKind === "MOCK"
                          ? "sprint-row-mock"
                          : (d.comps.length === 0 && d.pyqs.length === 0 && d.revs.length === 0 ? "sprint-empty-row" : "");
                  const loadCls = d.loadPct >= 96 ? "is-full" : d.loadPct >= 78 ? "is-high" : "";
                  const showComps = selExam === "ALL" ? d.comps : d.comps.filter((c) => c.examIds.includes(selExam));
                  const showPyqs = selExam === "ALL" ? d.pyqs : d.pyqs.filter((p) => p.examIds.includes(selExam));
                  const showRevs = selExam === "ALL" ? d.revs : d.revs.filter((r) => (r.examIds || []).includes(selExam));
                  return `
                    <tr class="${rowCls}">
                      <td class="mono" style="white-space:nowrap;">
                        <div>${esc(d.date)} <span class="muted">${esc(d.weekday)}</span>${d.isToday ? ` <span class="badge badge-accent">TODAY</span>` : ""}</div>
                        ${d.capacity > 0 ? `
                          <div class="sprint-load">
                            <div class="sprint-load-bar"><div class="sprint-load-fill ${loadCls}" style="width:${d.loadPct}%"></div></div>
                            <div class="muted" style="font-size:9.5px;margin-top:2px;">${d.loadUnits.toFixed(1)}/${d.capacity}u (${d.loadPct}%)</div>
                          </div>
                        ` : `<div class="muted" style="font-size:9.5px;margin-top:2px;">Exam day</div>`}
                      </td>
                      <td style="white-space:nowrap;"><span class="badge ${d.phaseCls}">${esc(d.phase)}</span></td>
                      <td>
                        ${d.dayKind === "EXAM" ? `
                          <div style="display:flex;flex-direction:column;gap:4px;">
                            ${d.exams.map((ex) => `
                              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                                ${subjBadge(ex.subject)}
                                <span class="fw-700" style="font-size:12.5px;">${esc(ex.name)}</span>
                                <span class="badge">${esc(ex.type)}</span>
                                <span class="badge ${ex.readiness >= 60 ? "badge-ok" : ex.readiness >= 40 ? "badge-warn" : "badge-danger"}">Readiness ${ex.readiness}%</span>
                              </div>
                            `).join("")}
                            ${d.nextAfterExamNote ? `<div class="muted" style="font-size:11px;">${esc(d.nextAfterExamNote)}</div>` : ""}
                          </div>
                        ` : `
                          ${d.mockNote ? `<div class="fw-600" style="font-size:12px;margin-bottom:${showComps.length || showPyqs.length || showRevs.length ? "5px" : "0"};">${esc(d.mockNote)}</div>` : ""}
                          ${showComps.length ? `
                            <div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:${showPyqs.length ? "4px" : "0"};">
                              ${showComps.map((c) => {
                                const lv = st.mastery[c.code]?.level || 0;
                                const tip = `${c.code} · ${c.topicTitle} (${c.core ? "CORE" : "Non-Core"}, L${lv})${c.examLabels.length ? " · For: " + c.examLabels.join(", ") : ""}`;
                                return `<span class="chip-code" data-open-comp="${esc(c.code)}" title="${esc(tip)}" style="${lv >= 2 ? "border-color:var(--ok);color:var(--ok);" : c.isPracticalMatch ? "border-color:var(--py);" : ""}">${esc(c.code)}${c.isTrueCrossExam ? `<span class="sprint-chip-shared">×${c.sharedCount}</span>` : ""}</span>`;
                              }).join("")}
                            </div>
                          ` : ""}
                          ${showPyqs.map((p) => {
                            const lv = st.pyqStatus[p.pyqKey]?.level || 0;
                            const nextLv = Math.min(3, lv + 1);
                            return `
                              <div class="sprint-pyq-line">
                                ${subjBadge(p.subject)}
                                <span class="badge ${p.topic.tier === "HOT" ? "badge-hot" : p.topic.tier === "WARM" ? "badge-warm" : "badge-cold"}">${p.topic.tier} ${p.topic.count}×</span>
                                ${p.isTrueCrossExam ? `<span class="badge badge-warn">×${p.sharedCount} exams</span>` : ""}
                                <button class="btn btn-xs" data-ex-open-pyq="${esc(p.topic.topic)}" data-ex-pyq-subj="${p.subject}" title="${esc("For: " + (p.examLabels || []).join(", "))}">${esc(p.topic.topic.slice(0, 52))}${p.topic.topic.length > 52 ? "…" : ""}</button>
                                <button class="btn btn-xs ${lv >= 2 ? "btn-active" : ""}" data-sp-bump-pyq="${esc(p.pyqKey)}" data-sp-plvl="${nextLv}" title="Advance PYQ status to ${esc(Engine.PYQ_LABELS[nextLv])}">${lv >= 3 ? "Ready" : `✓ ${Engine.PYQ_LABELS[nextLv]}`}</button>
                              </div>
                            `;
                          }).join("")}
                          ${showRevs.length ? `
                            <div class="sprint-rev-line">
                              ${showRevs.map((r) => `
                                <span class="sprint-chip-rev" ${r.refType === "comp" ? `data-open-comp="${esc(r.code)}"` : `data-ex-open-pyq="${esc(r.topicTitle)}" data-ex-pyq-subj="${esc(r.subject)}"`} title="${esc((r.isReinforce ? "2nd-pass recall: " : "Due spaced rev: ") + r.topicTitle)}">
                                  REV ${esc(r.refType === "comp" ? r.code : r.topicTitle.slice(0, 20))}
                                </span>
                              `).join("")}
                            </div>
                          ` : ""}
                          ${!d.mockNote && !showComps.length && !showPyqs.length && !showRevs.length ? `<span class="muted" style="font-size:11.5px;">Light buffer / active recall / catch-up rest day</span>` : ""}
                        `}
                      </td>
                    </tr>
                  `;
                }).join("") : `<tr><td colspan="3" class="muted" style="text-align:center;padding:18px;">No days match the current Sprint filters.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    if (ui.examSub === "CALENDAR") {
      const cal = ui.data.calendar || { blocks: [] };
      const blocks = cal.blocks || [];
      return header + `
        <div class="card" style="margin-bottom:12px;">
          <div class="card-head">
            <div>
              <h2 class="card-title">Official MTMC Academic Calendar · PY I (2026–2027)</h2>
              <div class="muted mono" style="font-size:10.5px;">${esc(cal.source || "MTMC Jamshedpur")}</div>
            </div>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
              <button class="btn btn-sm btn-primary" id="calExportIcsBtn">Export Full .ics</button>
              <span class="badge badge-accent">REF ${esc(ev.refDate)}</span>
            </div>
          </div>
          <div class="table-wrap">
            <table class="bbs">
              <thead><tr><th>Block / Activity</th><th>From</th><th>To</th><th>Duration</th><th>Status</th></tr></thead>
              <tbody>
                ${blocks.map((b) => {
                  const isNow = ev.refDate >= b.from && ev.refDate <= b.to;
                  const daysTo = Engine.daysBetween(ev.refDate, b.from);
                  const isPast = ev.refDate > b.to;
                  const kindCls = b.kind === "EXAM" ? "badge-danger" : b.kind === "VACATION" || b.kind === "STUDY_HOLIDAY" ? "badge-warn" : b.kind === "TEACHING" ? "badge-accent" : "badge-cold";
                  return `
                    <tr style="${isNow ? "background:var(--accent-soft);" : ""}">
                      <td>
                        <div class="fw-600">${esc(b.label)}</div>
                        ${b.note ? `<div class="muted mono" style="font-size:10.5px;margin-top:2px;">${esc(b.note)}</div>` : ""}
                      </td>
                      <td class="mono" style="white-space:nowrap;">${esc(b.from)}</td>
                      <td class="mono" style="white-space:nowrap;">${esc(b.to)}</td>
                      <td class="mono" style="white-space:nowrap;">${esc(b.duration || "")}</td>
                      <td style="white-space:nowrap;">
                        ${isNow ? `<span class="badge badge-ok">ACTIVE NOW</span>` : isPast ? `<span class="badge badge-cold">DONE</span>` : `<span class="badge ${kindCls}">IN ${daysTo}D</span>`}
                      </td>
                    </tr>
                  `;
                }).join("")}
              </tbody>
            </table>
          </div>
        </div>
        <div class="callout" style="font-size:12px;">
          All official 1st, 2nd &amp; 3rd Sessional exams and the Phase I University Exam are automatically synced into <strong>Upcoming</strong> and factored into your <strong>Daily Priority To-Do</strong>. You can edit any exam's topics anytime without losing your changes.
        </div>
      `;
    }

    if (ui.examSub === "BLUEPRINT") {
      return header + `
        <div class="grid grid-2" style="margin-bottom:12px;">
          <div class="card">
            <div class="card-head"><h2 class="card-title">Official NMC CBME 2024 Passing Rules</h2></div>
            <div class="grid grid-3" style="gap:8px;margin-bottom:10px;">
              <div class="kpi-cell"><div class="kpi-val">${ep.passingCriteria.theoryMinPct}%</div><div class="kpi-lbl">Min Theory</div></div>
              <div class="kpi-cell"><div class="kpi-val">${ep.passingCriteria.practicalMinPct}%</div><div class="kpi-lbl">Min Practical</div></div>
              <div class="kpi-cell"><div class="kpi-val">${ep.passingCriteria.aggregateMinPct}%</div><div class="kpi-lbl">Aggregate Pass</div></div>
            </div>
            <div class="callout callout-warn" style="margin-bottom:8px;">
              <strong>Internal Assessment Eligibility:</strong> Minimum <strong>${ep.passingCriteria.iaEligibilityPct}%</strong> combined aggregate in each subject to sit for University Exams.
            </div>
            <div class="callout callout-danger">
              <strong>Attendance Mandate:</strong> Minimum <strong>${ep.passingCriteria.theoryAttendanceMinPct}% Theory</strong> &amp; <strong>${ep.passingCriteria.practicalAttendanceMinPct}% Practicals</strong>. Below ${ep.passingCriteria.disqualifyAttendancePct}% risks disqualification.
            </div>
          </div>

          <div class="card">
            <div class="card-head"><h2 class="card-title">MTMC FA-1 Verified Format (Biochemistry)</h2><span class="badge badge-accent">E-PAD</span></div>
            <div class="list-stack">
              <div class="row-item"><div class="row-main"><div class="row-title">Theory · ${ep.mtmcFA1Biochem.theoryMarks} Marks (${esc(ep.mtmcFA1Biochem.theoryDuration)})</div><div class="muted" style="font-size:12px;">${esc(ep.mtmcFA1Biochem.theoryBreakdown)}</div><div class="row-meta"><span class="badge">${esc(ep.mtmcFA1Biochem.theoryDate)}</span><span class="badge">${esc(ep.mtmcFA1Biochem.theorySyllabus)}</span></div></div></div>
              <div class="row-item"><div class="row-main"><div class="row-title">Viva Voce · ${ep.mtmcFA1Biochem.vivaMarks} Marks (${esc(ep.mtmcFA1Biochem.vivaDuration)})</div><div class="muted" style="font-size:12px;">${esc(ep.mtmcFA1Biochem.vivaWindow)}</div><div class="row-meta"><span class="badge">${esc(ep.mtmcFA1Biochem.vivaSyllabus)}</span></div></div></div>
            </div>
          </div>
        </div>

        <div class="card" style="margin-bottom:12px;">
          <div class="card-head"><h2 class="card-title">NMC Annexure 9 Theory Paper Blueprint (${esc(ep.paperBlueprint.duration)} · ${ep.paperBlueprint.totalMarks} Marks)</h2></div>
          <div class="table-wrap">
            <table class="bbs">
              <thead><tr><th>Part</th><th>Question Type</th><th>Count</th><th>Marks</th><th>Focus</th></tr></thead>
              <tbody>
                ${ep.paperBlueprint.sections.map((sec) => `
                  <tr>
                    <td class="mono fw-700">${esc(sec.part)}</td>
                    <td class="fw-600">${esc(sec.type)}</td>
                    <td class="mono">${esc(sec.count)}</td>
                    <td class="mono">${esc(sec.marks)}</td>
                    <td class="text-2">${esc(sec.note)}</td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>

        <div class="grid grid-3">
          ${Engine.SUBJECTS.map((s) => `
            <div class="card">
              <div class="card-head"><h2 class="card-title">${subjBadge(s)} ${Engine.SUBJ_NAMES[s]} (300 Marks)</h2></div>
              <div class="muted mono" style="font-size:11px;margin-bottom:8px;">Paper 1: 100 · Paper 2: 100 · Practical+Viva: 100</div>
              <div class="list-stack">
                <div class="callout" style="border-left-color:var(--${s.toLowerCase()});"><strong>Paper 1:</strong> ${esc(ep.paperSplitNotes[s].paper1)}</div>
                <div class="callout" style="border-left-color:var(--${s.toLowerCase()});"><strong>Paper 2:</strong> ${esc(ep.paperSplitNotes[s].paper2)}</div>
              </div>
            </div>
          `).join("")}
        </div>
      `;
    }

    // PYQS tab
    const pd = ui.data.pyqs[ui.pyqSubj];
    const chapters = pd.chapters;
    const maxChQ = Math.max(1, ...chapters.map((c) => c.totalQuestions));
    const q = ui.pyqQuery.trim().toLowerCase();

    const rows = [];
    chapters.forEach((ch) => {
      if (ui.pyqChap !== "ALL" && ch.chapter !== ui.pyqChap) return;
      ch.topics.forEach((t) => {
        if (ui.pyqTier !== "ALL" && t.tier !== ui.pyqTier) return;
        const key = Engine.makePyqKey(ui.pyqSubj, ch.chapter, t.topic);
        const lv = st.pyqStatus[key]?.level || 0;
        if (ui.pyqStatus === "TODO" && lv !== 0) return;
        if (ui.pyqStatus === "DONE" && lv < 2) return;
        if (q) {
          const blob = `${ch.chapter} ${t.topic} ${t.questions.map((x) => x.text + " " + x.paper).join(" ")}`.toLowerCase();
          if (!blob.includes(q)) return;
        }
        rows.push({ ch, t, key, lv });
      });
    });
    rows.sort((a, b) => b.t.count - a.t.count);
    const shown = rows.slice(0, ui.pyqLimit);

    return header + `
      <div class="card" style="margin-bottom:12px;">
        <div class="card-head">
          <h2 class="card-title">Chapter Weightage · ${esc(Engine.SUBJ_NAMES[ui.pyqSubj])}</h2>
          <span class="badge">${esc(pd.papersNote)}</span>
        </div>
        <div class="grid grid-2" style="gap:8px;">
          ${chapters.slice().sort((a, b) => b.totalQuestions - a.totalQuestions).map((ch) => `
            <div style="cursor:pointer;" data-pick-chap="${esc(ch.chapter)}">
              <div style="display:flex;justify-content:space-between;font-size:11.5px;margin-bottom:3px;">
                <span class="fw-600">${esc(ch.chapter)}</span>
                <span class="mono muted">${ch.totalQuestions} Qs${ch.paperPct ? ` · ${ch.paperPct}%` : ""}</span>
              </div>
              <div class="bar"><div class="bar-fill ${ui.pyqSubj.toLowerCase()}" style="width:${(ch.totalQuestions / maxChQ) * 100}%"></div></div>
            </div>
          `).join("")}
        </div>
      </div>

      <div class="toolbar">
        <div class="seg-group">
          ${Engine.SUBJECTS.map((s) => `<button class="seg-btn ${ui.pyqSubj === s ? "active" : ""}" data-ps="${s}">${s}</button>`).join("")}
        </div>
        <div class="search-wrap">
          <input class="input" id="pyqSearch" placeholder="Search topic or past question text..." value="${esc(ui.pyqQuery)}">
        </div>
        <select class="select" id="pyqChapSel">
          <option value="ALL">All Chapters</option>
          ${chapters.map((ch) => `<option value="${esc(ch.chapter)}" ${ui.pyqChap === ch.chapter ? "selected" : ""}>${esc(ch.chapter)}</option>`).join("")}
        </select>
        <select class="select" id="pyqTierSel">
          <option value="ALL" ${ui.pyqTier === "ALL" ? "selected" : ""}>All Tiers</option>
          <option value="HOT" ${ui.pyqTier === "HOT" ? "selected" : ""}>HOT (3×+)</option>
          <option value="WARM" ${ui.pyqTier === "WARM" ? "selected" : ""}>WARM (2×)</option>
          <option value="COLD" ${ui.pyqTier === "COLD" ? "selected" : ""}>COLD (1×)</option>
        </select>
        <select class="select" id="pyqStatusSel">
          <option value="ALL" ${ui.pyqStatus === "ALL" ? "selected" : ""}>All Status</option>
          <option value="TODO" ${ui.pyqStatus === "TODO" ? "selected" : ""}>Todo</option>
          <option value="DONE" ${ui.pyqStatus === "DONE" ? "selected" : ""}>Written / Ready</option>
        </select>
      </div>

      <div class="muted mono" style="font-size:11px;margin-bottom:8px;">Showing ${shown.length} of ${rows.length} topics (sorted most repeated first) · Click a topic to view actual past exam questions</div>

      ${shown.map(({ ch, t, key, lv }) => {
        const isOpen = !!ui.pyqOpen[key];
        return `
          <div class="pyq-topic">
            <div class="pyq-topic-head" data-toggle-pyq="${esc(key)}">
              <div style="min-width:0;flex:1;">
                <div style="font-weight:600;font-size:13px;">${esc(t.topic)}</div>
                <div class="row-meta">
                  <span class="badge ${t.tier === "HOT" ? "badge-hot" : t.tier === "WARM" ? "badge-warm" : "badge-cold"}">${t.tier} ${t.count}×</span>
                  <span class="badge">${esc(t.type)}</span>
                  <span class="muted mono" style="font-size:10px;">${esc(ch.chapter)}</span>
                </div>
              </div>
              <div class="mastery-strip" data-stop-prop="1">
                ${Engine.PYQ_LABELS.map((lbl, i) => `<button class="m-btn lvl-${i === 0 ? 0 : i === 1 ? 2 : i === 2 ? 3 : 4} ${lv === i ? "active" : ""}" data-pyq-rate="${esc(key)}" data-plvl="${i}" title="${lbl}">${lbl[0]}</button>`).join("")}
              </div>
            </div>
            ${isOpen ? `
              <div class="pyq-body">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                  ${t.papers ? `<div class="muted mono" style="font-size:10.5px;">Papers: ${esc(t.papers)}</div>` : `<span></span>`}
                  <button class="btn btn-xs btn-primary" data-pyq-timer="${esc(key)}" data-pt-subj="${esc(ui.pyqSubj)}" data-pt-chap="${esc(ch.chapter)}" data-pt-topic="${esc(t.topic)}" data-pt-mins="${String(t.type || "").includes("LAQ") ? "15" : "7"}">Write Timer (${String(t.type || "").includes("LAQ") ? "15m LAQ" : "7m SAQ"})</button>
                </div>
                ${t.questions.length ? t.questions.map((qn) => `
                  <div class="q-item">
                    <span class="badge ${qn.kind === "LAQ" ? "badge-hot" : "badge-accent"}" style="margin-right:6px;">${esc(qn.kind)}</span>
                    ${qn.paper ? `<span class="mono muted" style="font-size:11px;margin-right:6px;">[${esc(qn.paper)}]</span>` : ""}
                    <span>${esc(qn.text)}</span>
                  </div>
                `).join("") : `<div class="muted" style="font-size:12px;">No extracted prompt text.</div>`}
              </div>
            ` : ""}
          </div>
        `;
      }).join("")}

      ${rows.length > shown.length ? `
        <div style="text-align:center;margin-top:12px;">
          <button class="btn" id="pyqLoadMore">Load More (${rows.length - shown.length} remaining)</button>
        </div>
      ` : ""}
    `;
  }

  /* -----------------------------------------------------------------------
   * VIEW 5: MARKS & STANDALONE JUDGE
   * ----------------------------------------------------------------------- */
  function buildTrendSVG(marks) {
    if (!marks.length) {
      return `<div class="muted" style="text-align:center;padding:24px;font-size:12px;">Log at least 1 assessment mark to generate your live trend chart vs 40% / 50% / 75% cutoffs.</div>`;
    }
    const pts = marks.slice().reverse(); // oldest -> newest
    const W = 680, H = 200, padL = 36, padR = 16, padT = 16, padB = 28;
    const iw = W - padL - padR, ih = H - padT - padB;
    const xAt = (i) => pts.length === 1 ? padL + iw / 2 : padL + (i / (pts.length - 1)) * iw;
    const yAt = (pct) => padT + ih - (Math.max(0, Math.min(100, pct)) / 100) * ih;

    const colorOf = (s) => s === "AN" ? "var(--an)" : s === "PY" ? "var(--py)" : "var(--bc)";
    const linePath = pts.map((m, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yAt((m.obtained / m.max) * 100).toFixed(1)}`).join(" ");

    return `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;">
        ${[0, 40, 50, 75, 100].map((v) => `
          <line x1="${padL}" x2="${W - padR}" y1="${yAt(v)}" y2="${yAt(v)}"
            stroke="${v === 40 ? "var(--danger)" : v === 50 ? "var(--warn)" : v === 75 ? "var(--ok)" : "var(--border)"}"
            stroke-width="1" ${v === 40 || v === 50 || v === 75 ? 'stroke-dasharray="4 3"' : ""}/>
          <text x="${padL - 5}" y="${yAt(v) + 3}" text-anchor="end" fill="var(--muted)" font-size="9" font-family="monospace">${v}%</text>
        `).join("")}
        ${pts.length > 1 ? `<path d="${linePath}" fill="none" stroke="var(--accent)" stroke-width="2"/>` : ""}
        ${pts.map((m, i) => {
          const pct = Math.round((m.obtained / m.max) * 100);
          return `
            <rect x="${xAt(i) - 4}" y="${yAt(pct) - 4}" width="8" height="8" rx="1" fill="${colorOf(m.subject)}" stroke="var(--surface)" stroke-width="1.5">
              <title>${esc(m.date)} · ${esc(m.title)} (${m.obtained}/${m.max} = ${pct}%)</title>
            </rect>
            <text x="${xAt(i)}" y="${H - 8}" text-anchor="middle" fill="var(--muted)" font-size="8.5" font-family="monospace">${esc(fmtDateShort(m.date))}</text>
          `;
        }).join("")}
      </svg>
    `;
  }

  function renderMarks(ev, st) {
    const filtered = st.marks.filter((m) => ui.marksSubj === "ALL" || m.subject === ui.marksSubj);

    return `
      <div class="page-head">
        <div>
          <h1 class="page-title">Marks Logger &amp; Standalone Judge</h1>
          <p class="page-sub">Tracks FA, PCT, Sessional, Viva, OSPE &amp; self-quizzes against NMC 40% / 50% / Target ${st.profile.targetScore}% cutoffs.</p>
        </div>
        <button class="btn btn-primary btn-sm" id="marksAddBtn">+ Log Assessment</button>
      </div>

      <div class="grid grid-3" style="margin-bottom:12px;">
        ${Engine.SUBJECTS.map((s) => {
          const ss = ev.subjectStats[s];
          const th = ss.marks.theoryPct, pr = ss.marks.practicalPct, tot = ss.marks.pct;
          return `
            <div class="card">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                <span class="card-title">${subjBadge(s)} ${ss.name}</span>
                <span class="badge ${ss.passRisk ? "badge-danger" : tot !== null ? "badge-ok" : "badge-cold"}">${ss.passRisk ? "PASS RISK" : tot !== null ? "ON TRACK" : "NO MARKS"}</span>
              </div>
              <div class="grid grid-3" style="gap:6px;margin-bottom:8px;">
                <div class="kpi-cell" style="padding:7px;"><div class="kpi-val" style="font-size:15px;">${th !== null ? Math.round(th) + "%" : "—"}</div><div class="kpi-lbl">Theory ≥40</div></div>
                <div class="kpi-cell" style="padding:7px;"><div class="kpi-val" style="font-size:15px;">${pr !== null ? Math.round(pr) + "%" : "—"}</div><div class="kpi-lbl">Pract ≥40</div></div>
                <div class="kpi-cell" style="padding:7px;"><div class="kpi-val" style="font-size:15px;">${tot !== null ? Math.round(tot) + "%" : "—"}</div><div class="kpi-lbl">Agg ≥50</div></div>
              </div>
              <div class="mono muted" style="font-size:10.5px;">
                ${ss.marks.count} test(s) · Attendance: Th ${ss.thAttPct !== null ? ss.thAttPct.toFixed(0) + "%" : "—"} / Pr ${ss.prAttPct !== null ? ss.prAttPct.toFixed(0) + "%" : "—"}
              </div>
            </div>
          `;
        }).join("")}
      </div>

      <div class="grid grid-asym" style="margin-bottom:12px;">
        <div class="card">
          <div class="card-head">
            <h2 class="card-title">Score Trend vs NMC Cutoffs</h2>
            <div class="seg-group">
              ${["ALL", "AN", "PY", "BC"].map((s) => `<button class="seg-btn ${ui.marksSubj === s ? "active" : ""}" data-ms="${s}">${s}</button>`).join("")}
            </div>
          </div>
          <div class="chart-box">${buildTrendSVG(filtered)}</div>
        </div>

        <div class="card">
          <div class="card-head"><h2 class="card-title">Weak Tags Detected (&lt;70%)</h2></div>
          ${ev.weakTags.length ? `
            <div class="list-stack">
              ${ev.weakTags.map((wt) => `
                <div class="row-item" style="padding:8px 10px;">
                  <div class="row-main">
                    <div class="row-title">${esc(wt.tag)}</div>
                    <div class="row-meta">${subjBadge(wt.subject)}<span class="badge ${wt.avg < 50 ? "badge-danger" : "badge-warn"}">AVG ${wt.avg}%</span><span class="badge">${wt.count} test(s)</span></div>
                  </div>
                </div>
              `).join("")}
            </div>
          ` : `<div class="muted" style="font-size:12px;">No weak tags flagged yet. When you log marks below 70% with chapter/topic tags, the engine pinpoints them here automatically.</div>`}
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h2 class="card-title">Assessment History (${filtered.length})</h2></div>
        ${filtered.length ? `
          <div class="table-wrap">
            <table class="bbs">
              <thead><tr><th>Date</th><th>Subj</th><th>Type</th><th>Title &amp; Tags</th><th>Score</th><th>%</th><th></th></tr></thead>
              <tbody>
                ${filtered.map((m) => {
                  const pct = Math.round((m.obtained / Math.max(1, m.max)) * 100);
                  return `
                    <tr>
                      <td class="mono" style="white-space:nowrap;">${esc(m.date)}</td>
                      <td>${subjBadge(m.subject)}</td>
                      <td><span class="badge">${esc(m.type)}</span></td>
                      <td>
                        <div class="fw-600">${esc(m.title)}</div>
                        ${m.topicTags?.length ? `<div class="row-meta">${m.topicTags.map((t) => `<span class="badge">${esc(t)}</span>`).join("")}</div>` : ""}
                        ${m.notes ? `<div class="muted" style="font-size:11.5px;margin-top:3px;">${esc(m.notes)}</div>` : ""}
                      </td>
                      <td class="mono tnum" style="white-space:nowrap;">${m.obtained}/${m.max}</td>
                      <td><span class="badge ${pct >= 75 ? "badge-ok" : pct >= 50 ? "badge-accent" : pct >= 40 ? "badge-warn" : "badge-danger"}">${pct}%</span></td>
                      <td><button class="btn btn-xs" data-edit-mark="${esc(m.id)}">Edit</button></td>
                    </tr>
                  `;
                }).join("")}
              </tbody>
            </table>
          </div>
        ` : `<div class="muted" style="text-align:center;padding:20px;font-size:12.5px;">No marks logged yet. Click <strong>+ Log Assessment</strong> to enter your FA-1, Viva, PCT, or self-quiz scores.</div>`}
      </div>
    `;
  }

  /* -----------------------------------------------------------------------
   * RENDER & EVENT BINDING
   * ----------------------------------------------------------------------- */
  function render() {
    if (!ui.data) return;
    const st = Store.get();
    const ev = Engine.evaluate(ui.data, st);
    document.getElementById("topBatchBadge").textContent = st.profile.batch;

    const root = document.getElementById("appRoot");
    if (ui.tab === "dashboard") root.innerHTML = renderDashboard(ev, st);
    else if (ui.tab === "schedule") root.innerHTML = renderSchedule(ev, st);
    else if (ui.tab === "competencies") root.innerHTML = renderCompetencies(ev, st);
    else if (ui.tab === "exam") root.innerHTML = renderExam(ev, st);
    else if (ui.tab === "marks") root.innerHTML = renderMarks(ev, st);

    bindViewEvents(ev, st);
  }

  function bindViewEvents(ev, st) {
    document.querySelectorAll("[data-go-tab]").forEach((el) => {
      el.onclick = () => setTab(el.getAttribute("data-go-tab"));
    });
    document.querySelectorAll("[data-open-comp]").forEach((el) => {
      el.onclick = (e) => {
        e.stopPropagation();
        openCompModal(el.getAttribute("data-open-comp"));
      };
    });

    // Dashboard buttons
    const dStudy = document.getElementById("dashLogStudy");
    if (dStudy) dStudy.onclick = openStudyLogModal;
    const dMarks = document.getElementById("dashLogMarks");
    if (dMarks) dMarks.onclick = () => openMarksModal();
    const dAddEx = document.getElementById("dashAddExam");
    if (dAddEx) dAddEx.onclick = () => openExamModal();
    const dAddEx2 = document.getElementById("dashAddExamBtn");
    if (dAddEx2) dAddEx2.onclick = () => openExamModal();
    const dAddTodo = document.getElementById("dashAddTodo");
    if (dAddTodo) dAddTodo.onclick = openAddTodoModal;
    const dOpenPl = document.getElementById("dashOpenPlanner");
    if (dOpenPl) dOpenPl.onclick = () => { ui.examSub = "PLANNER"; setTab("exam"); };
    const dOpenSp = document.getElementById("dashOpenSprintBtn");
    if (dOpenSp) dOpenSp.onclick = () => { ui.examSub = "SPRINT"; setTab("exam"); };
    const dOpenPr = document.getElementById("dashOpenPracBtn");
    if (dOpenPr) dOpenPr.onclick = () => { ui.compMode = "PRAC"; setTab("competencies"); };
    const dOpenCal = document.getElementById("dashOpenCalBtn");
    if (dOpenCal) dOpenCal.onclick = () => { ui.examSub = "CALENDAR"; setTab("exam"); };
    const calIcsBtn = document.getElementById("calExportIcsBtn");
    if (calIcsBtn) calIcsBtn.onclick = () => downloadICS(false);
    const schedIcsBtn = document.getElementById("schedExportIcsBtn");
    if (schedIcsBtn) schedIcsBtn.onclick = () => downloadICS(true);

    document.querySelectorAll("[data-bump-comp]").forEach((btn) => {
      btn.onclick = () => {
        const code = btn.getAttribute("data-bump-comp");
        const lv = Number(btn.getAttribute("data-blvl"));
        Store.setMastery(code, lv);
        toast(`${code} → L${lv} ${Engine.MASTERY_LABELS[lv]}`);
        render();
      };
    });
    document.querySelectorAll("[data-bump-pyq]").forEach((btn) => {
      btn.onclick = () => {
        const key = btn.getAttribute("data-bump-pyq");
        const lv = Number(btn.getAttribute("data-bplvl"));
        Store.setPyqStatus(key, lv);
        toast(`PYQ → ${Engine.PYQ_LABELS[lv]}`);
        render();
      };
    });
    const tDoneBtn = document.getElementById("toggleDoneTodayBtn");
    if (tDoneBtn) tDoneBtn.onclick = () => { ui.showDoneToday = !ui.showDoneToday; render(); };
    const tSnzBtn = document.getElementById("toggleSnoozedBtn");
    if (tSnzBtn) tSnzBtn.onclick = () => { ui.showSnoozed = !ui.showSnoozed; render(); };
    const tCoachBtn = document.getElementById("toggleCoachBtn");
    if (tCoachBtn) tCoachBtn.onclick = () => { ui.showCoach = !ui.showCoach; render(); };
    document.querySelectorAll("[data-jump-subj-cbme]").forEach((card) => {
      card.onclick = () => {
        ui.compSubj = card.getAttribute("data-jump-subj-cbme");
        ui.compTopic = "ALL";
        ui.compMode = "ALL";
        ui.compLimit = 60;
        setTab("competencies");
      };
    });

    document.querySelectorAll("[data-vm]").forEach((btn) => {
      btn.onclick = () => {
        const mode = btn.getAttribute("data-vm");
        Store.updateProfile({ vacationMode: mode });
        toast(mode === "on" ? "Vacation Catch-Up ON" : mode === "off" ? "Regular Class Mode" : "Auto Mode (detects vacation)");
        render();
      };
    });

    const findTodoById = (id) =>
      ev.dailyTodos.find((x) => x.id === id) ||
      ev.completedToday.find((x) => x.id === id) ||
      (ev.subjectQueues?.AN || []).find((x) => x.id === id) ||
      (ev.subjectQueues?.PY || []).find((x) => x.id === id) ||
      (ev.subjectQueues?.BC || []).find((x) => x.id === id) ||
      (ui.todoExtra || []).find((x) => x.id === id) ||
      ev.queue.find((x) => x.id === id);

    document.querySelectorAll("[data-todo-subj]").forEach((btn) => {
      btn.onclick = () => {
        ui.todoSubj = btn.getAttribute("data-todo-subj");
        ui.todoQuery = "";
        ui.todoLimit = 30;
        render();
      };
    });
    const tdSearch = document.getElementById("todoSubjSearch");
    if (tdSearch) tdSearch.oninput = (e) => {
      const s = e.target.selectionStart, en = e.target.selectionEnd;
      ui.todoQuery = e.target.value;
      ui.todoLimit = 30;
      render();
      restoreSearchFocus("todoSubjSearch", s, en);
    };
    const tdMore = document.getElementById("todoLoadMoreBtn");
    if (tdMore) tdMore.onclick = () => { ui.todoLimit += 40; render(); };
    const logAnyBtn = document.getElementById("dashLogAnyBtn");
    if (logAnyBtn) logAnyBtn.onclick = () => openQuickLogStudiedModal(ui.todoSubj === "MIX" ? "AN" : ui.todoSubj, ev);

    const todoBulkStudiedBtn = document.getElementById("todoBulkStudiedBtn");
    if (todoBulkStudiedBtn) todoBulkStudiedBtn.onclick = () => {
      const matched = ui.todoMatched || [];
      if (!matched.length) return;
      const subj = ui.todoSubj === "MIX" ? "AN" : ui.todoSubj;
      const label = `"${ui.todoQuery.trim()}"`;
      if (matched.length > 25) {
        const ok = window.confirm(`Mark ${matched.length} matching tasks in ${label} as Studied & Done?\n\nCBME competencies are raised to at least L2 (Studied), PYQs to at least Read, and you can Undo right after.`);
        if (!ok) return;
      }
      const beforeStats = ev.subjectStats[subj];
      const res = Store.bulkMarkTodosStudied(ev.refDate, matched, { compLevel: 2, pyqLevel: 1 });
      if (!res.count) return;
      const afterEv = Engine.evaluate(ui.data, Store.get());
      const afterStats = afterEv.subjectStats[subj];
      ui.lastTodoBulkUndo = { snap: res.snap, label, count: res.count, subj };
      const rDelta = beforeStats && afterStats ? ` · ${subj} Readiness ${beforeStats.readiness.toFixed(1)}% → ${afterStats.readiness.toFixed(1)}%` : "";
      toast(`Marked ${res.count} studied${res.compsChanged ? ` (${res.compsChanged} CBME → L2+)` : ""}${res.pyqsChanged ? ` (${res.pyqsChanged} PYQ → Read+)` : ""}${rDelta}`, 4400);
      render();
    };
    const todoBulkL3Btn = document.getElementById("todoBulkL3Btn");
    if (todoBulkL3Btn) todoBulkL3Btn.onclick = () => {
      const matched = ui.todoMatched || [];
      const codes = Array.from(new Set(matched.map((t) => t.targetCode).filter(Boolean)));
      if (!codes.length) return;
      const subj = ui.todoSubj === "MIX" ? "AN" : ui.todoSubj;
      const out = applyBulkMasteryWithFeedback(codes, 3, "raise", `"${ui.todoQuery.trim()}"`, subj, ev);
      if (out) {
        ui.lastTodoBulkUndo = null;
        if (ui.lastBulkUndo) ui.lastBulkUndo.fromTodo = true;
        render();
      }
    };
    const todoBulkL3UndoBtn = document.getElementById("todoBulkL3UndoBtn");
    if (todoBulkL3UndoBtn) todoBulkL3UndoBtn.onclick = () => {
      if (!ui.lastBulkUndo?.prev) return;
      Store.restoreMasterySnapshot(ui.lastBulkUndo.prev);
      ui.lastBulkUndo = null;
      toast("Undid bulk L3 update — previous mastery restored");
      render();
    };
    const todoBulkUndoBtn = document.getElementById("todoBulkUndoBtn");
    if (todoBulkUndoBtn) todoBulkUndoBtn.onclick = () => {
      if (!ui.lastTodoBulkUndo?.snap) return;
      Store.restoreBulkTodoSnapshot(ui.lastTodoBulkUndo.snap);
      ui.lastTodoBulkUndo = null;
      toast("Undid bulk Studied — previous tasks & levels restored");
      render();
    };

    document.querySelectorAll("[data-todo-toggle]").forEach((cb) => {
      cb.onchange = () => {
        const id = cb.getAttribute("data-todo-toggle");
        const task = findTodoById(id);
        if (!task) return;
        const res = (task.isCustom && !task.isRevItem)
          ? Store.toggleCustomTodo(id)
          : Store.toggleTodoDone(ev.refDate, task);
        if (res && res.done && res.autoRev) {
          const ar = res.autoRev;
          const isRisk = !!ev.subjectStats[task.subject]?.passRisk;
          const iv = ar.type === "pyq"
            ? Engine.pyqRecallIntervalDays(ar.nextLevel, isRisk)
            : Engine.recallIntervalDays(ar.nextLevel, isRisk);
          const lbl = ar.type === "pyq"
            ? `PYQ → ${Engine.PYQ_LABELS[ar.nextLevel]}`
            : ar.type === "comp"
              ? `${ar.key} → L${ar.nextLevel}`
              : `Done → L${ar.nextLevel}`;
          const hint = ar.type === "ladder" && task.category === "WEAKNESS"
            ? " · click task to bulk-update CBME mastery"
            : "";
          toast(`${lbl} · next review in ${iv}d${hint}`, hint ? 3600 : 2200);
        } else {
          toast(cb.checked ? "Marked done for today!" : "Undone — previous level restored");
        }
        render();
      };
    });

    document.querySelectorAll("[data-todo-open]").forEach((row) => {
      row.onclick = (e) => {
        if (e.target.closest("input, button, a, label, .mastery-strip")) return;
        const id = row.getAttribute("data-todo-open");
        const task = findTodoById(id);
        if (task) openTodoDetailModal(task, ev);
      };
    });

    document.querySelectorAll("[data-todo-snooze]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const id = btn.getAttribute("data-todo-snooze");
        const task = findTodoById(id);
        if (task) openSnoozeModal(task, ev);
      };
    });

    document.querySelectorAll("[data-todo-wake]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const id = btn.getAttribute("data-todo-wake");
        const isCustom = btn.getAttribute("data-wake-custom") === "1";
        Store.wakeTodo(id, isCustom);
        toast("Task brought back to today's list");
        render();
      };
    });

    document.querySelectorAll("[data-todo-del]").forEach((btn) => {
      btn.onclick = () => {
        const id = btn.getAttribute("data-todo-del");
        Store.deleteCustomTodo(id);
        toast("Removed custom task");
        render();
      };
    });

    // Exam planner controls
    const exAdd = document.getElementById("exAddBtn");
    if (exAdd) exAdd.onclick = () => openExamModal();
    const exEmptyAdd = document.getElementById("exEmptyAddBtn");
    if (exEmptyAdd) exEmptyAdd.onclick = () => openExamModal();
    const spAddExam = document.getElementById("spAddExamBtn");
    if (spAddExam) spAddExam.onclick = () => openExamModal();
    document.querySelectorAll("[data-sp-win]").forEach((btn) => {
      btn.onclick = () => { ui.sprintWindow = btn.getAttribute("data-sp-win"); render(); };
    });
    const spPace = document.getElementById("spPaceSelect");
    if (spPace) spPace.onchange = () => {
      Store.updateProfile({ sprintPace: spPace.value });
      toast(`Sprint pace → ${spPace.value.toUpperCase()} (recalculated)`);
      render();
    };
    document.querySelectorAll("[data-sp-scope]").forEach((btn) => {
      btn.onclick = () => {
        const sc = btn.getAttribute("data-sp-scope");
        Store.updateProfile({ sprintScope: sc });
        toast(sc === "core_hot" ? "Sprint scope: Core + HOT triage" : "Sprint scope: All matched syllabus");
        render();
      };
    });
    const spHide = document.getElementById("spToggleEmptyBtn");
    if (spHide) spHide.onclick = () => { ui.sprintHideEmpty = !ui.sprintHideEmpty; render(); };
    const spClearEx = document.getElementById("spClearExamFilterBtn");
    if (spClearEx) spClearEx.onclick = () => { ui.sprintExam = "ALL"; render(); };
    document.querySelectorAll("[data-sp-exam]").forEach((btn) => {
      btn.onclick = () => {
        const id = btn.getAttribute("data-sp-exam");
        ui.sprintExam = ui.sprintExam === id ? "ALL" : id;
        render();
      };
    });
    document.querySelectorAll("[data-sp-bump-pyq]").forEach((btn) => {
      btn.onclick = () => {
        const key = btn.getAttribute("data-sp-bump-pyq");
        const lv = Number(btn.getAttribute("data-sp-plvl"));
        Store.setPyqStatus(key, lv);
        toast(`PYQ → ${Engine.PYQ_LABELS[lv]} · Sprint recalculated`);
        render();
      };
    });
    document.querySelectorAll("[data-edit-exam]").forEach((btn) => {
      btn.onclick = () => {
        const entry = st.exams.find((x) => x.id === btn.getAttribute("data-edit-exam"));
        if (entry) openExamModal(entry);
      };
    });
    document.querySelectorAll("[data-ex-open-pyq]").forEach((btn) => {
      btn.onclick = () => {
        ui.examSub = "PYQS";
        ui.pyqSubj = btn.getAttribute("data-ex-pyq-subj");
        ui.pyqChap = "ALL";
        ui.pyqTier = "ALL";
        ui.pyqQuery = btn.getAttribute("data-ex-open-pyq");
        setTab("exam");
      };
    });

    document.querySelectorAll("[data-q-action]").forEach((btn) => {
      btn.onclick = () => {
        const id = btn.getAttribute("data-q-action");
        const q = findTodoById(id);
        if (!q) return;
        if (q.targetCode) {
          openCompModal(q.targetCode);
        } else if (q.actionTab === "exam") {
          ui.examSub = "PYQS";
          ui.pyqSubj = q.pyqSubj;
          ui.pyqChap = "ALL";
          ui.pyqTier = "ALL";
          ui.pyqQuery = q.pyqQuery;
          setTab("exam");
        } else {
          setTab(q.actionTab);
        }
      };
    });

    // Schedule controls
    document.querySelectorAll("[data-sw]").forEach((b) => {
      b.onclick = () => { ui.schedWindow = b.getAttribute("data-sw"); render(); };
    });
    const sSearch = document.getElementById("schedSearch");
    if (sSearch) sSearch.oninput = (e) => { const s = e.target.selectionStart, en = e.target.selectionEnd; ui.schedQuery = e.target.value; render(); restoreSearchFocus("schedSearch", s, en); };
    const sMonth = document.getElementById("schedMonthSel");
    if (sMonth) sMonth.onchange = (e) => { ui.schedMonth = e.target.value; render(); };
    const sSubj = document.getElementById("schedSubjSel");
    if (sSubj) sSubj.onchange = (e) => { ui.schedSubj = e.target.value; render(); };
    const sType = document.getElementById("schedTypeSel");
    if (sType) sType.onchange = (e) => { ui.schedType = e.target.value; render(); };
    document.querySelectorAll("[data-chk-key]").forEach((inp) => {
      inp.onchange = () => {
        Store.toggleClassCheck(inp.getAttribute("data-chk-key"), inp.getAttribute("data-chk-field"));
        render();
      };
    });
    document.querySelectorAll("[data-expand-raw]").forEach((btn) => {
      btn.onclick = () => {
        const k = btn.getAttribute("data-expand-raw");
        ui.schedExpandRaw[k] = !ui.schedExpandRaw[k];
        render();
      };
    });

    // CBME controls
    document.querySelectorAll("[data-cs]").forEach((b) => {
      b.onclick = () => { ui.compSubj = b.getAttribute("data-cs"); ui.compTopic = "ALL"; ui.compLimit = 60; render(); };
    });
    const cSearch = document.getElementById("compSearch");
    if (cSearch) cSearch.oninput = (e) => { const s = e.target.selectionStart, en = e.target.selectionEnd; ui.compQuery = e.target.value; ui.compLimit = 60; render(); restoreSearchFocus("compSearch", s, en); };
    const cTopic = document.getElementById("compTopicSel");
    if (cTopic) cTopic.onchange = (e) => { ui.compTopic = e.target.value; render(); };
    const cCore = document.getElementById("compCoreSel");
    if (cCore) cCore.onchange = (e) => { ui.compCore = e.target.value; render(); };
    const cMode = document.getElementById("compModeSel");
    if (cMode) cMode.onchange = (e) => { ui.compMode = e.target.value; ui.compLimit = 60; render(); };
    const cSched = document.getElementById("compSchedSel");
    if (cSched) cSched.onchange = (e) => { ui.compSched = e.target.value; render(); };
    const cStatus = document.getElementById("compStatusSel");
    if (cStatus) cStatus.onchange = (e) => { ui.compStatus = e.target.value; render(); };
    const cMore = document.getElementById("compLoadMore");
    if (cMore) cMore.onclick = () => { ui.compLimit += 80; render(); };
    document.querySelectorAll("[data-comp-rate]").forEach((btn) => {
      btn.onclick = () => {
        const code = btn.getAttribute("data-comp-rate");
        const lvl = Number(btn.getAttribute("data-rlvl"));
        Store.setMastery(code, lvl);
        toast(`${code} → ${Engine.MASTERY_LABELS[lvl]}`);
        render();
      };
    });
    const getFilteredCbmeCodes = () => {
      const qLower = ui.compQuery.trim().toLowerCase();
      return ui.data.competencies.competencies.filter((c) => {
        if (c.subject !== ui.compSubj) return false;
        if (ui.compTopic !== "ALL" && String(c.topicNum) !== ui.compTopic) return false;
        if (ui.compCore === "CORE" && !c.core) return false;
        if (ui.compCore === "NON" && c.core) return false;
        if (ui.compMode === "PRAC" && !Engine.isPracticalCompetency(c)) return false;
        if (ui.compMode === "HISTO" && !Engine.isHistologyCompetency(c)) return false;
        const lv = st.mastery[c.code]?.level || 0;
        if (ui.compStatus === "UNSEEN" && lv !== 0) return false;
        if (ui.compStatus === "LEARNING" && (lv < 1 || lv > 2)) return false;
        if (ui.compStatus === "STRONG" && lv < 3) return false;
        const si = ev.schedIdx.map[c.code];
        const sStat = si ? si.status : "unscheduled";
        if (ui.compSched === "TAUGHT" && sStat !== "taught" && sStat !== "today") return false;
        if (ui.compSched === "UPCOMING" && sStat !== "upcoming") return false;
        if (ui.compSched === "BACKLOG" && !((sStat === "taught" || sStat === "today") && lv <= 1)) return false;
        if (qLower && !`${c.code} ${c.topicTitle} ${c.description}`.toLowerCase().includes(qLower)) return false;
        return true;
      }).map((c) => c.code);
    };
    document.querySelectorAll("[data-comp-bulk-lvl], [data-comp-bulk-mode]").forEach((btn) => {
      btn.onclick = () => {
        const mode = btn.getAttribute("data-comp-bulk-mode") || "raise";
        const lvl = Number(btn.getAttribute("data-comp-bulk-lvl") || 2);
        const codes = getFilteredCbmeCodes();
        const topicObj = ui.compTopic !== "ALL"
          ? (ui.data.competencies.topics[ui.compSubj] || []).find((t) => String(t.num) === ui.compTopic)
          : null;
        const scopeLabel = topicObj
          ? `${ui.compSubj}${topicObj.num} ${topicObj.title}`
          : (ui.compQuery.trim() ? `"${ui.compQuery.trim()}"` : `${ui.compSubj} filtered`);
        const out = applyBulkMasteryWithFeedback(codes, lvl, mode, scopeLabel, ui.compSubj, ev);
        if (out) render();
      };
    });
    const cbUndo = document.getElementById("compBulkUndoBtn");
    if (cbUndo) cbUndo.onclick = () => {
      if (!ui.lastBulkUndo) return;
      Store.restoreMasterySnapshot(ui.lastBulkUndo.prev);
      ui.lastBulkUndo = null;
      toast("Undid bulk update — previous mastery restored");
      render();
    };

    // Exam & PYQs controls
    document.querySelectorAll("[data-exsub]").forEach((b) => {
      b.onclick = () => { ui.examSub = b.getAttribute("data-exsub"); render(); };
    });
    document.querySelectorAll("[data-ps]").forEach((b) => {
      b.onclick = () => { ui.pyqSubj = b.getAttribute("data-ps"); ui.pyqChap = "ALL"; ui.pyqLimit = 50; render(); };
    });
    document.querySelectorAll("[data-pick-chap]").forEach((el) => {
      el.onclick = () => {
        const ch = el.getAttribute("data-pick-chap");
        ui.pyqChap = ui.pyqChap === ch ? "ALL" : ch;
        render();
      };
    });
    const pSearch = document.getElementById("pyqSearch");
    if (pSearch) pSearch.oninput = (e) => { const s = e.target.selectionStart, en = e.target.selectionEnd; ui.pyqQuery = e.target.value; ui.pyqLimit = 50; render(); restoreSearchFocus("pyqSearch", s, en); };
    const pChap = document.getElementById("pyqChapSel");
    if (pChap) pChap.onchange = (e) => { ui.pyqChap = e.target.value; render(); };
    const pTier = document.getElementById("pyqTierSel");
    if (pTier) pTier.onchange = (e) => { ui.pyqTier = e.target.value; render(); };
    const pStatus = document.getElementById("pyqStatusSel");
    if (pStatus) pStatus.onchange = (e) => { ui.pyqStatus = e.target.value; render(); };
    const pMore = document.getElementById("pyqLoadMore");
    if (pMore) pMore.onclick = () => { ui.pyqLimit += 60; render(); };

    document.querySelectorAll("[data-toggle-pyq]").forEach((el) => {
      el.onclick = (e) => {
        if (e.target.closest("[data-stop-prop]")) return;
        const k = el.getAttribute("data-toggle-pyq");
        ui.pyqOpen[k] = !ui.pyqOpen[k];
        render();
      };
    });
    document.querySelectorAll("[data-pyq-rate]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const k = btn.getAttribute("data-pyq-rate");
        const lv = Number(btn.getAttribute("data-plvl"));
        Store.setPyqStatus(k, lv);
        toast(`PYQ → ${Engine.PYQ_LABELS[lv]}`);
        render();
      };
    });
    document.querySelectorAll("[data-pyq-timer]").forEach((btn) => {
      btn.onclick = () => {
        const key = btn.getAttribute("data-pyq-timer");
        const subj = btn.getAttribute("data-pt-subj");
        const chap = btn.getAttribute("data-pt-chap");
        const topName = btn.getAttribute("data-pt-topic");
        const mins = Number(btn.getAttribute("data-pt-mins")) || 10;
        const ch = ui.data.pyqs[subj]?.chapters?.find((x) => x.chapter === chap);
        const topObj = ch?.topics?.find((x) => x.topic === topName);
        if (topObj) openPyqTimerModal(subj, chap, topObj, key, mins);
      };
    });

    // Marks controls
    const mAdd = document.getElementById("marksAddBtn");
    if (mAdd) mAdd.onclick = () => openMarksModal();
    document.querySelectorAll("[data-ms]").forEach((b) => {
      b.onclick = () => { ui.marksSubj = b.getAttribute("data-ms"); render(); };
    });
    document.querySelectorAll("[data-edit-mark]").forEach((btn) => {
      btn.onclick = () => {
        const entry = st.marks.find((x) => x.id === btn.getAttribute("data-edit-mark"));
        if (entry) openMarksModal(entry);
      };
    });
  }

  /* -----------------------------------------------------------------------
   * BOOTSTRAP
   * ----------------------------------------------------------------------- */
  async function init() {
    // Theme init
    const st = Store.get();
    document.documentElement.setAttribute("data-theme", st.theme || "light");
    const themeBtn = document.getElementById("btnTheme");
    const syncThemeLabel = () => {
      themeBtn.textContent = Store.get().theme === "dark" ? "Light" : "Dark";
    };
    syncThemeLabel();
    themeBtn.onclick = () => {
      Store.setTheme(Store.get().theme === "dark" ? "light" : "dark");
      syncThemeLabel();
    };

    document.getElementById("brandHome").onclick = () => setTab("dashboard");
    document.getElementById("btnSyncBadge").onclick = openSyncModal;
    document.getElementById("btnQuickMarks").onclick = () => openMarksModal();
    document.getElementById("btnSettings").onclick = openSettingsModal;
    Sync.onStatus(updateSyncBadge);
    updateSyncBadge();
    document.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.onclick = () => setTab(btn.getAttribute("data-tab"));
    });

    try {
      const [competencies, schedule, pyqs, examPattern, calendar] = await Promise.all([
        fetch("./data/competencies.json").then((r) => r.json()),
        fetch("./data/schedule.json").then((r) => r.json()),
        fetch("./data/pyqs.json").then((r) => r.json()),
        fetch("./data/exam_pattern.json").then((r) => r.json()),
        fetch("./data/academic_calendar.json").then((r) => r.json()).catch(() => ({ blocks: [], exams: [] })),
      ]);
      ui.data = { competencies, schedule, pyqs, examPattern, calendar };
      // Seed official calendar exams SILENTLY (never bumps updatedAt or triggers auto-push!)
      if (calendar && Array.isArray(calendar.exams)) {
        Store.ensureCalendarExams(calendar.exams);
      }
      render();
      // Smart-sync safely in background (ignores cal_* exams, never overwrites richer cloud data!)
      if (Sync.getConfig().signedIn) {
        Sync.smartSync(Store)
          .then((res) => {
            if (calendar && Array.isArray(calendar.exams)) {
              Store.ensureCalendarExams(calendar.exams);
            }
            if (res === "pulled") {
              render();
              toast("Synced latest data from cloud");
            }
          })
          .catch((err) => {
            if (err && /Sync paused/i.test(err.message)) toast(err.message);
          });
      }
    } catch (err) {
      document.getElementById("appRoot").innerHTML = `
        <div class="callout callout-danger">
          <strong>Failed to load study data JSON.</strong> If opening locally, serve via HTTP (e.g., <code>python3 -m http.server</code>) or deploy to GitHub Pages.
          <div class="mono muted" style="margin-top:6px;">${esc(err.message)}</div>
        </div>
      `;
    }
  }

  function setupPWA() {
    const installBtn = document.getElementById("btnInstallApp");
    let deferredPrompt = null;

    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredPrompt = e;
      if (installBtn) installBtn.classList.remove("hidden");
    });

    if (installBtn) {
      installBtn.onclick = async () => {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice.catch(() => ({ outcome: "dismissed" }));
        deferredPrompt = null;
        installBtn.classList.add("hidden");
        if (choice.outcome === "accepted") toast("Installing PY1 Command...");
      };
    }

    window.addEventListener("appinstalled", () => {
      deferredPrompt = null;
      if (installBtn) installBtn.classList.add("hidden");
      toast("PY1 Command installed!");
    });

    if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
      navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => {});
    }
  }

  init();
  setupPWA();
})();
