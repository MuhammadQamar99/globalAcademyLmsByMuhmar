/* ==================================================================
   Global Academy — Admin authentication (Supabase Auth)
   • Real email/password login checked by Supabase itself
   • Session persisted in localStorage, auto-refreshed before expiry
   • Demo mode (no database configured): any credentials work, because
     demo data only lives in this browser anyway
   ================================================================== */

const Auth = (() => {
  const cfg = window.APP_CONFIG || {};
  const KEY = "ga_auth_session_v1";
  const hasCloud = !!(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);
  let session = null;   // { access_token, refresh_token, expires_at, email, demo? }

  const baseUrl = () => String(cfg.SUPABASE_URL || "").replace(/\/$/, "");

  function load() {
    try { session = JSON.parse(localStorage.getItem(KEY)); }
    catch (e) { session = null; }
  }

  function save(s) {
    session = s;
    try {
      if (s) localStorage.setItem(KEY, JSON.stringify(s));
      else localStorage.removeItem(KEY);
    } catch (e) { /* quota */ }
  }

  function extractError(data, fallback) {
    if (!data) return fallback;
    return data.msg || data.error_description || data.message || data.error || fallback;
  }

  async function authPost(path, body) {
    const res = await fetch(baseUrl() + path, {
      method: "POST",
      headers: {
        "apikey": cfg.SUPABASE_ANON_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body)
    });
    let data = null;
    try { data = await res.json(); } catch (e) { /* non-JSON */ }
    if (!res.ok) {
      throw new Error(extractError(data, "Sign-in failed (" + res.status + ")"));
    }
    return data;
  }

  function adopt(data, email) {
    save({
      access_token: data.access_token,
      refresh_token: data.refresh_token || null,
      expires_at: data.expires_at ||
        (Math.floor(Date.now() / 1000) + (data.expires_in || 3600)),
      email: (data.user && data.user.email) || email
    });
    return session;
  }

  /* Demo mode: accept anything, keep a local fake session */
  function demoSignIn(email) {
    save({
      access_token: "demo",
      refresh_token: null,
      expires_at: Math.floor(Date.now() / 1000) + 10 * 365 * 24 * 3600,
      email: email || "demo@local",
      demo: true
    });
    return session;
  }

  async function signIn(email, password) {
    if (!hasCloud) return demoSignIn(email);
    const data = await authPost("/auth/v1/token?grant_type=password",
      { email: email, password: password });
    return adopt(data, email);
  }

  async function refresh() {
    if (!session || !session.refresh_token) return false;
    try {
      const data = await authPost("/auth/v1/token?grant_type=refresh_token",
        { refresh_token: session.refresh_token });
      adopt(data, session.email);
      return true;
    } catch (e) {
      save(null);
      return false;
    }
  }

  /* Returns a valid access token, refreshing silently when expired.
     null = not signed in (or session could not be refreshed). */
  async function getToken() {
    if (!session) return null;
    if (session.demo) return session.access_token;
    if (session.expires_at && Date.now() / 1000 > session.expires_at - 60) {
      const ok = await refresh();
      if (!ok) return null;
    }
    return session.access_token;
  }

  /* Called once at boot: restore session, refresh if stale */
  async function init() {
    load();
    if (session && !session.demo && session.expires_at &&
        Date.now() / 1000 > session.expires_at - 60) {
      await refresh();
    }
    return session;
  }

  async function signOut() {
    const had = !!session;
    const token = session && session.access_token;
    save(null);
    // best-effort server-side revocation of the refresh token
    if (had && hasCloud && token && !session?.demo) {
      try {
        await fetch(baseUrl() + "/auth/v1/logout", {
          method: "POST",
          headers: { "apikey": cfg.SUPABASE_ANON_KEY, "Authorization": "Bearer " + token }
        });
      } catch (e) { /* ignore */ }
    }
  }

  function isSignedIn() { return !!session; }
  function email() { return session ? session.email : ""; }

  /* Demo = no cloud configured, or cloud configured but unreachable */
  function isDemo() {
    return !hasCloud || (typeof DB !== "undefined" && DB.cloudBroken);
  }

  return { init, signIn, demoSignIn, getToken, signOut, isSignedIn, email, isDemo };
})();
