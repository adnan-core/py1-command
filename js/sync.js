/* PY1 Command — Zero-Dependency Supabase Cloud Sync (Auth + PostgREST)
 * Offline-first: localStorage is always the immediate source of truth.
 * Uses strict per-user Row Level Security (public.py1_state).
 */
(function (global) {
  const CFG_KEY = "py1_supabase_cfg_v1";
  const TABLE = "py1_state";
  const DEFAULT_URL = "https://ugpmrwxhcpeyciqfcipp.supabase.co";
  const DEFAULT_ANON_KEY = "sb_publishable_5RzwDyl_9Ig2xibSeQy7zg_NhQ9MFup";

  let status = { state: "local", msg: "Local only", lastSync: "" };
  let pushTimer = null;
  const statusListeners = new Set();

  function loadCfg() {
    try {
      const raw = localStorage.getItem(CFG_KEY);
      if (!raw) return { url: DEFAULT_URL, anonKey: DEFAULT_ANON_KEY, customCreds: false, session: null, lastSync: "" };
      const c = JSON.parse(raw);
      const custom = !!c.customCreds;
      return {
        url: String(custom ? (c.url ?? "") : (c.url || DEFAULT_URL || "")).trim().replace(/\/+$/, ""),
        anonKey: String(custom ? (c.anonKey ?? "") : (c.anonKey || DEFAULT_ANON_KEY || "")).trim(),
        customCreds: custom,
        session: c.session || null,
        lastSync: c.lastSync || "",
      };
    } catch (_) {
      return { url: DEFAULT_URL, anonKey: DEFAULT_ANON_KEY, customCreds: false, session: null, lastSync: "" };
    }
  }

  let cfg = loadCfg();
  if (cfg.lastSync) status.lastSync = cfg.lastSync;

  function saveCfg() {
    try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch (_) {}
  }

  function setStatus(state, msg) {
    status = { ...status, state, msg };
    statusListeners.forEach((fn) => {
      try { fn(status); } catch (_) {}
    });
  }

  function onStatus(fn) {
    statusListeners.add(fn);
    return () => statusListeners.delete(fn);
  }

  const SYNTH_DOMAIN = "@py1.local";

  function toAuthEmail(usernameOrEmail) {
    const raw = String(usernameOrEmail || "").trim().toLowerCase();
    if (!raw) throw new Error("Enter a username");
    if (raw.includes("@")) return raw;
    if (!/^[a-z0-9._-]{3,32}$/.test(raw)) {
      throw new Error("Username: 3–32 chars (letters, numbers, . _ -)");
    }
    return raw + SYNTH_DOMAIN;
  }

  function displayUser(email) {
    const s = String(email || "");
    return s.endsWith(SYNTH_DOMAIN) ? s.slice(0, -SYNTH_DOMAIN.length) : s;
  }

  function getConfig() {
    const rawEmail = cfg.session?.user?.email || "";
    return {
      url: cfg.url,
      anonKey: cfg.anonKey,
      username: displayUser(rawEmail),
      email: rawEmail,
      signedIn: !!(cfg.url && cfg.anonKey && cfg.session?.access_token),
      lastSync: cfg.lastSync || "",
    };
  }

  function getStatus() {
    return status;
  }

  function setCredentials(url, anonKey) {
    cfg.url = String(url || "").trim().replace(/\/+$/, "");
    cfg.anonKey = String(anonKey || "").trim();
    cfg.customCreds = true;
    saveCfg();
    if (!cfg.url || !cfg.anonKey) {
      cfg.session = null;
      saveCfg();
      setStatus("local", "Local only");
    } else if (!cfg.session?.access_token) {
      setStatus("offline", "Not signed in");
    }
  }

  function baseHeaders(bearer) {
    const h = {
      "Content-Type": "application/json",
      "apikey": cfg.anonKey,
    };
    // Only attach Authorization header for real JWTs (not sb_publishable_ keys)
    if (bearer && bearer.split(".").length === 3) {
      h["Authorization"] = `Bearer ${bearer}`;
    }
    return h;
  }

  async function ensureToken() {
    if (!cfg.url || !cfg.anonKey || !cfg.session?.access_token) {
      throw new Error("Not signed in to Supabase");
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (cfg.session.expires_at && cfg.session.expires_at - 60 > nowSec) {
      return cfg.session.access_token;
    }
    if (!cfg.session.refresh_token) return cfg.session.access_token;

    const resp = await fetch(`${cfg.url}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: baseHeaders(null),
      body: JSON.stringify({ refresh_token: cfg.session.refresh_token }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.access_token) {
      cfg.session = null;
      saveCfg();
      setStatus("error", "Session expired");
      throw new Error(data.error_description || data.msg || "Session expired — please sign in again");
    }
    cfg.session = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: data.expires_at || (nowSec + (data.expires_in || 3600)),
      user: data.user || cfg.session.user,
    };
    saveCfg();
    return cfg.session.access_token;
  }

  async function signUp(username, password) {
    if (!cfg.url || !cfg.anonKey) throw new Error("Enter Supabase Project URL and Anon Key first");
    const email = toAuthEmail(username);
    if (!password || password.length < 6) throw new Error("Password must be at least 6 characters");
    const resp = await fetch(`${cfg.url}/auth/v1/signup`, {
      method: "POST",
      headers: baseHeaders(null),
      body: JSON.stringify({ email, password, data: { username: displayUser(email) } }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error_description || data.msg || data.message || `Sign up failed (${resp.status})`);
    if (data.access_token) {
      const nowSec = Math.floor(Date.now() / 1000);
      cfg.session = {
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        expires_at: data.expires_at || (nowSec + (data.expires_in || 3600)),
        user: data.user || { email },
      };
      saveCfg();
      setStatus("synced", "Signed in");
      return { needsConfirm: false, username: displayUser(cfg.session.user.email) };
    }
    return { needsConfirm: true, username: displayUser(email) };
  }

  async function signIn(username, password) {
    if (!cfg.url || !cfg.anonKey) throw new Error("Enter Supabase Project URL and Anon Key first");
    const email = toAuthEmail(username);
    if (!password) throw new Error("Enter your password");
    const resp = await fetch(`${cfg.url}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: baseHeaders(null),
      body: JSON.stringify({ email, password }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.access_token) {
      const msg = data.error_description || data.msg || data.message || `Sign in failed (${resp.status})`;
      if (/email not confirmed/i.test(msg)) {
        throw new Error("Turn OFF 'Confirm email' in Supabase -> Auth -> Providers -> Email");
      }
      throw new Error(msg);
    }
    const nowSec = Math.floor(Date.now() / 1000);
    cfg.session = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: data.expires_at || (nowSec + (data.expires_in || 3600)),
      user: data.user || { email },
    };
    saveCfg();
    setStatus("synced", "Signed in");
    return cfg.session.user;
  }

  function signOut() {
    cfg.session = null;
    cfg.lastSync = "";
    saveCfg();
    setStatus(cfg.url && cfg.anonKey ? "offline" : "local", cfg.url && cfg.anonKey ? "Signed out" : "Local only");
  }

  async function push(store) {
    const token = await ensureToken();
    const userId = cfg.session?.user?.id;
    if (!userId) throw new Error("Missing user ID — please sign in again");

    setStatus("syncing", "Pushing...");
    const payload = store.get();
    const updatedAt = payload.updatedAt || new Date().toISOString();

    const resp = await fetch(`${cfg.url}/rest/v1/${TABLE}?on_conflict=user_id`, {
      method: "POST",
      headers: {
        ...baseHeaders(token),
        "Prefer": "resolution=merge-duplicates,return=representation",
      },
      body: JSON.stringify({
        user_id: userId,
        data: payload,
        updated_at: updatedAt,
      }),
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      setStatus("error", "Push failed");
      throw new Error(`Push failed (${resp.status}): ${txt.slice(0, 140)}`);
    }
    cfg.lastSync = new Date().toISOString();
    saveCfg();
    status.lastSync = cfg.lastSync;
    setStatus("synced", "Synced");
    return updatedAt;
  }

  async function pull(store) {
    const token = await ensureToken();
    const userId = cfg.session?.user?.id;
    if (!userId) throw new Error("Missing user ID — please sign in again");

    setStatus("syncing", "Pulling...");
    const resp = await fetch(
      `${cfg.url}/rest/v1/${TABLE}?select=data,updated_at&user_id=eq.${encodeURIComponent(userId)}`,
      { headers: baseHeaders(token) }
    );
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      setStatus("error", "Pull failed");
      throw new Error(`Pull failed (${resp.status}): ${txt.slice(0, 140)}`);
    }
    const rows = await resp.json();
    cfg.lastSync = new Date().toISOString();
    saveCfg();
    status.lastSync = cfg.lastSync;
    if (!rows || !rows.length) {
      setStatus("synced", "Cloud empty");
      return null;
    }
    const row = rows[0];
    if (row.data && typeof row.data === "object") {
      store.applyCloudState(row.data, row.updated_at);
    }
    setStatus("synced", "Synced");
    return row;
  }

  /** Count REAL user-created items (ignores untouched auto-seeded cal_* exams!). */
  function dataWeight(st) {
    if (!st || typeof st !== "object") return 0;
    const mastery = Object.keys(st.mastery || {}).length;
    const pyq = Object.keys(st.pyqStatus || {}).length;
    const marks = (st.marks || []).length;
    const checks = Object.keys(st.classChecks || {}).length;
    const logs = (st.studyLog || []).length;
    const customTodos = (st.customTodos || []).length;
    const todoDone = Object.values(st.todoDone || {}).reduce((a, d) => a + (d && typeof d === "object" ? Object.keys(d).length : 0), 0);
    const userExams = (st.exams || []).filter((e) => e && e.source !== "calendar" && !String(e.id || "").startsWith("cal_")).length;
    const att = st.attendance || {};
    const hasAtt = ["AN", "PY", "BC"].some((s) => {
      const a = att[s] || {};
      return (Number(a.thAtt) || 0) > 0 || (Number(a.thTot) || 0) > 0 || (Number(a.prAtt) || 0) > 0 || (Number(a.prTot) || 0) > 0;
    }) ? 1 : 0;
    return mastery + pyq + marks + checks + logs + customTodos + todoDone + userExams + hasAtt;
  }

  /** Timestamp- & data-safety-aware smart sync: NEVER wipes rich data with blank/seeded state. */
  async function smartSync(store) {
    const token = await ensureToken();
    const userId = cfg.session?.user?.id;
    if (!userId) throw new Error("Missing user ID — please sign in again");

    setStatus("syncing", "Syncing...");
    const resp = await fetch(
      `${cfg.url}/rest/v1/${TABLE}?select=data,updated_at&user_id=eq.${encodeURIComponent(userId)}`,
      { headers: baseHeaders(token) }
    );
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      setStatus("error", "Sync error");
      throw new Error(`Sync failed (${resp.status}): ${txt.slice(0, 140)}`);
    }
    const rows = await resp.json();
    const localState = store.get();
    const localTime = Date.parse(localState.updatedAt || "") || 0;
    const localWeight = dataWeight(localState);

    if (!rows || !rows.length) {
      if (localWeight > 0) {
        await push(store);
        return "pushed";
      }
      setStatus("synced", "Cloud empty");
      return "noop";
    }

    const row = rows[0];
    const cloudData = row.data || {};
    const cloudTime = Date.parse(row.updated_at || cloudData.updatedAt || "") || 0;
    const cloudWeight = dataWeight(cloudData);

    // SAFETY RULE 1: Fresh/blank local device MUST ALWAYS pull non-empty cloud data (never overwrite it!)
    if (localWeight === 0 && cloudWeight > 0) {
      store.applyCloudState(cloudData, row.updated_at);
      cfg.lastSync = new Date().toISOString();
      saveCfg();
      status.lastSync = cfg.lastSync;
      setStatus("synced", "Synced (pulled)");
      return "pulled";
    }

    // SAFETY RULE 2: NEVER let a blank/empty cloud row wipe real local data!
    if (cloudWeight === 0 && localWeight > 0) {
      await push(store);
      return "pushed";
    }

    // SAFETY RULE 3: Block suspicious automatic overwrites when one side lost >50% of data
    if (cloudWeight >= 5 && localWeight < Math.floor(cloudWeight * 0.5) && localTime > cloudTime) {
      setStatus("error", "Review needed");
      throw new Error(`Sync paused to protect your data: cloud has ${cloudWeight} items vs ${localWeight} local. Open Cloud Sync to Pull or Push manually.`);
    }
    if (localWeight >= 5 && cloudWeight < Math.floor(localWeight * 0.5) && cloudTime > localTime) {
      setStatus("error", "Review needed");
      throw new Error(`Sync paused to protect your data: local has ${localWeight} items vs ${cloudWeight} in cloud. Open Cloud Sync to Push or Pull manually.`);
    }

    if (localTime > cloudTime) {
      await push(store);
      return "pushed";
    } else if (cloudTime > localTime) {
      store.applyCloudState(cloudData, row.updated_at);
      cfg.lastSync = new Date().toISOString();
      saveCfg();
      status.lastSync = cfg.lastSync;
      setStatus("synced", "Synced (pulled)");
      return "pulled";
    } else {
      cfg.lastSync = new Date().toISOString();
      saveCfg();
      status.lastSync = cfg.lastSync;
      setStatus("synced", "Up to date");
      return "noop";
    }
  }

  function schedulePush(store) {
    if (!getConfig().signedIn) return;
    // Never auto-push a completely blank state from a fresh device!
    if (dataWeight(store.get()) === 0) return;
    clearTimeout(pushTimer);
    setStatus("syncing", "Pending...");
    pushTimer = setTimeout(() => {
      push(store).catch((e) => {
        console.warn("Auto-sync push failed:", e.message);
        setStatus("error", "Offline / Retry");
      });
    }, 1500);
  }

  // Initialize status immediately
  if (getConfig().signedIn) status = { state: "offline", msg: "Ready to sync", lastSync: cfg.lastSync };
  else if (cfg.url && cfg.anonKey) status = { state: "offline", msg: "Not signed in", lastSync: "" };

  global.PY1Sync = {
    getConfig,
    getStatus,
    onStatus,
    setCredentials,
    signUp,
    signIn,
    signOut,
    push,
    pull,
    smartSync,
    schedulePush,
    dataWeight,
  };
})(window);
