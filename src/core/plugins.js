/**
 * Modular Plugin & Custom Cue Extension Registry (BGM / CG / VOICE / SFX / FX / custom tags)
 * Zero external dependencies; isolated error handling per plugin.
 */

const BUILTIN_PLUGIN_TAGS = new Set(['BGM', 'CG', 'VOICE', 'SFX', 'FX']);

export function createPluginRegistry() {
  const cueHandlers = new Map();
  const beforeStepHooks = new Set();

  function normalizeTag(tag) {
    return String(tag || '').trim().toUpperCase();
  }

  function registerCueHandler(tag, handler) {
    const key = normalizeTag(tag);
    if (!key || key === 'L2D' || typeof handler !== 'function') return () => {};
    if (!cueHandlers.has(key)) cueHandlers.set(key, new Set());
    cueHandlers.get(key).add(handler);
    return function unregister() {
      unregisterCueHandler(key, handler);
    };
  }

  function unregisterCueHandler(tag, handler) {
    const key = normalizeTag(tag);
    const set = cueHandlers.get(key);
    if (!set) return;
    if (handler) set.delete(handler);
    else set.clear();
    if (!set.size) cueHandlers.delete(key);
  }

  function listCueHandlers() {
    return Array.from(cueHandlers.keys()).sort();
  }

  function useBeforeStep(fn) {
    if (typeof fn !== 'function') return () => {};
    beforeStepHooks.add(fn);
    return function removeHook() {
      beforeStepHooks.delete(fn);
    };
  }

  function isKnownPluginTag(tag) {
    const key = normalizeTag(tag);
    return Boolean(key && key !== 'L2D' && (BUILTIN_PLUGIN_TAGS.has(key) || cueHandlers.has(key)));
  }

  function parsePluginCueLine(rawLine) {
    const trimmed = String(rawLine || '').trim();
    const m = trimmed.match(/^\[([A-Za-z][A-Za-z0-9_-]{1,23})\s*[:：]\s*([^\]]+)\]$/);
    if (!m) return null;
    const tag = normalizeTag(m[1]);
    if (!isKnownPluginTag(tag)) return null;
    const body = String(m[2] || '').trim();
    const parts = body.split(/[|｜]/).map(s => s.trim()).filter(Boolean);
    const args = [];
    const params = {};
    for (const token of parts) {
      const eq = token.match(/^([^=:：]+)\s*[=:：]\s*(.+)$/);
      if (eq) {
        params[eq[1].trim()] = eq[2].trim();
      } else {
        args.push(token);
      }
    }
    return { tag, raw: body, args, params };
  }

  function runBeforeStep(ctx) {
    for (const fn of beforeStepHooks) {
      try {
        fn(ctx);
      } catch (_) {}
    }
  }

  function dispatchPluginCues(cues, ctx, emitEvent) {
    if (!Array.isArray(cues) || !cues.length) return;
    for (const cue of cues) {
      if (!cue || !cue.tag) continue;
      const handlers = cueHandlers.get(cue.tag);
      if (handlers) {
        for (const fn of handlers) {
          try {
            fn(cue, ctx);
          } catch (_) {}
        }
      }
      if (typeof emitEvent === 'function') {
        emitEvent('pluginCue', { cue, context: ctx });
        emitEvent(cue.tag.toLowerCase(), { cue, context: ctx });
      }
    }
  }

  return {
    registerCueHandler,
    unregisterCueHandler,
    listCueHandlers,
    useBeforeStep,
    isKnownPluginTag,
    parsePluginCueLine,
    runBeforeStep,
    dispatchPluginCues,
  };
}
