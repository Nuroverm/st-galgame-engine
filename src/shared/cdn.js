/**
 * Shared CDN Mirror, Sticky Fastest Node, and Timeout Circuit-Breaker Utilities
 * Used by both engine-core.js and wand-settings.js (zero runtime deps).
 */

export const JSDELIVR_HOSTS = [
  'testingcf.jsdelivr.net',
  'fastly.jsdelivr.net',
  'gcore.jsdelivr.net',
  'cdn.jsdelivr.net',
];

export const DEFAULT_FETCH_TIMEOUT_MS = 4500;

export function getStickyMirror(hw) {
  try {
    const h = hw && hw.__ST_GALGAME_FAST_MIRROR__;
    return typeof h === 'string' && h ? h : '';
  } catch (_) {
    return '';
  }
}

export function rememberStickyMirror(hw, url) {
  try {
    const m = String(url || '').match(/^https:\/\/((?:testingcf|fastly|gcore|cdn)\.jsdelivr\.net)\//i);
    if (m && hw) {
      hw.__ST_GALGAME_FAST_MIRROR__ = m[1].toLowerCase();
    }
  } catch (_) {}
}

export function rewriteUrlHostIfSticky(url, hw) {
  const sticky = getStickyMirror(hw);
  if (!sticky) return String(url || '');
  return String(url || '').replace(
    /^https:\/\/(?:testingcf|fastly|gcore|cdn)\.jsdelivr\.net(\/gh\/)/i,
    (_, rest) => 'https://' + sticky + rest
  );
}

export function expandMirrorUrls(urlOrList, hw) {
  const rawList = Array.isArray(urlOrList) ? urlOrList : (urlOrList ? [urlOrList] : []);
  const out = [];
  const seen = new Set();
  const pushUrl = (u) => {
    const s = String(u || '').trim();
    if (!s || seen.has(s)) return;
    seen.add(s);
    out.push(s);
  };
  const sticky = getStickyMirror(hw);
  const orderedHosts = sticky
    ? [sticky, ...JSDELIVR_HOSTS.filter(h => h !== sticky)]
    : JSDELIVR_HOSTS;

  for (const item of rawList) {
    const s = String(item || '').trim();
    if (!s) continue;
    const m = s.match(/^https:\/\/((?:testingcf|fastly|gcore|cdn)\.jsdelivr\.net)(\/gh\/.+)$/i);
    if (m) {
      const origHost = m[1].toLowerCase();
      const rest = m[2];
      // Sticky fastest mirror goes first; then original host; then remaining mirrors
      if (sticky) pushUrl('https://' + sticky + rest);
      pushUrl('https://' + origHost + rest);
      for (const h of orderedHosts) pushUrl('https://' + h + rest);
    } else {
      pushUrl(s);
    }
  }
  return out;
}

export async function fetchWithTimeout(url, options, timeoutMs) {
  const ms = Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0
    ? Number(timeoutMs)
    : DEFAULT_FETCH_TIMEOUT_MS;
  const opts = Object.assign({}, options || {});
  if (typeof AbortController !== 'function') {
    return fetch(url, opts);
  }
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(function () {
    timedOut = true;
    try { ctrl.abort(); } catch (_) {}
  }, ms);
  opts.signal = ctrl.signal;
  try {
    return await fetch(url, opts);
  } catch (err) {
    if (timedOut) {
      const te = new Error('timeout-' + ms + 'ms');
      te.name = 'TimeoutError';
      throw te;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function isStaleSameGithubRepoUrl(savedBase, defaultBase) {
  const def = String(defaultBase || '').trim();
  const sav = String(savedBase || '').trim();
  if (!/^https?:\/\//i.test(def) || !sav) return false;
  const mDef = def.match(/\/gh\/([^/@]+\/[^/@]+)@/i);
  const mSav = sav.match(/\/gh\/([^/@]+\/[^/@]+)@/i);
  return Boolean(
    mDef &&
    mSav &&
    mDef[1].toLowerCase() === mSav[1].toLowerCase() &&
    sav.replace(/\/+$/, '') !== def.replace(/\/+$/, '')
  );
}
