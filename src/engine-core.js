import {
  expandMirrorUrls,
  fetchWithTimeout,
  isStaleSameGithubRepoUrl,
  rememberStickyMirror,
  rewriteUrlHostIfSticky,
} from './shared/cdn.js';
import {
  buildExportableManifest,
  fetchRemoteManifest,
  mergeManifestIntoState,
} from './shared/manifest.js';
import { createPluginRegistry } from './core/plugins.js';

(function () {
  'use strict';

  const pluginRegistry = createPluginRegistry();

  try {
    const _curSrc = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) ? String(document.currentScript.src) : '';
    if (_curSrc && !window.__ST_ENGINE_RESOLVED_CORE_URL__) {
      window.__ST_ENGINE_RESOLVED_CORE_URL__ = _curSrc;
    }
  } catch (_) {}

  const ADAPTER = window.__THEATER_ADAPTER__ || {};
  const STORAGE_KEY = ADAPTER.storageKey || 'st_theater_gal_config_v1';
  const GLOBAL_VAR_KEY = ADAPTER.globalVarKey || 'st_theater_media_config_v1';
  const SYNC_EVENT = ADAPTER.syncEvent || 'st:theater-media-updated';
  const AVATAR_COLORS = ADAPTER.avatarColors || {};
  const CIRCLE_TAGS = ADAPTER.circleTags || {};
  const RUNTIME_CFG = window.__ST_GALGAME_CONFIG__ || {};
  const MODULES = Object.assign({
    autoMount: true,
    dialogueStream: true,
    stage: true,
    dialogueBox: true,
    wandSettings: true,
    audio: true
  }, (ADAPTER.modules && typeof ADAPTER.modules === 'object') ? ADAPTER.modules : {},
     (RUNTIME_CFG.modules && typeof RUNTIME_CFG.modules === 'object') ? RUNTIME_CFG.modules : {});

  // 模块化事件总线（前端可随时订阅 step / stageOpen / stageClose / mediaModeChange / drv3ModeChange / configSync）
  const _eventListeners = new Map();
  function emitEngineEvent(name, detail) {
    const set = _eventListeners.get(name);
    if (!set) return;
    set.forEach(fn => { try { fn(detail); } catch (_) {} });
  }
  function onEngineEvent(name, fn) {
    if (typeof fn !== 'function') return () => {};
    if (!_eventListeners.has(name)) _eventListeners.set(name, new Set());
    _eventListeners.get(name).add(fn);
    return () => offEngineEvent(name, fn);
  }
  function offEngineEvent(name, fn) {
    const set = _eventListeners.get(name);
    if (set) set.delete(fn);
  }
  const DEMO_L2D_URL = 'https://cdn.jsdelivr.net/gh/guansss/pixi-live2d-display/test/assets/haru/haru_greeter_t03.model3.json';
  const IS_IOS_WEBKIT = (function () {
    try {
      const ua = navigator.userAgent || '';
      const plat = navigator.platform || '';
      return /iP(ad|hone|od)/i.test(ua) || (plat === 'MacIntel' && navigator.maxTouchPoints > 1);
    } catch (_) {
      return false;
    }
  })();

  function getEmbeddedAvatar(name, emotion, outfitKey) {
    const map = window.__WS_EMBEDDED_AVATARS__;
    if (!map || !name) return '';
    const emoInfo = (typeof resolveEmoEntry === 'function' ? resolveEmoEntry(emotion) : null) ||
      (typeof EMO_CONFIG !== 'undefined' && EMO_CONFIG && (EMO_CONFIG[emotion] || EMO_CONFIG['默认'])) || null;
    const vKey = (emoInfo && emoInfo.videoKey) || 'breath';
    const rawOutfit = outfitKey ? String(outfitKey).trim() : '';
    const normOutfit = (!rawOutfit || /^(默认|默认服装|原装|default|reset)$/i.test(rawOutfit)) ? '默认服装' : rawOutfit;
    if (map[name + '|' + normOutfit + '|' + vKey]) return map[name + '|' + normOutfit + '|' + vKey];
    if (map[name + '|' + normOutfit + '|breath']) return map[name + '|' + normOutfit + '|breath'];
    if (map[name + '|默认服装|' + vKey]) return map[name + '|默认服装|' + vKey];
    if (map[name + '|默认服装|breath']) return map[name + '|默认服装|breath'];
    return map[name] || '';
  }
  function getEmbeddedSprite(spriteUrl, name) {
    const map = window.__WS_EMBEDDED_SPRITES__;
    if (!map) return '';
    if (spriteUrl) {
      const clean = String(spriteUrl).split('?')[0].replace(/\\/g, '/');
      if (map[clean]) return map[clean];
      for (const [rel, uri] of Object.entries(map)) {
        if (clean.endsWith('/' + rel) || clean.endsWith(rel)) return uri;
      }
    }
    const preset = ADAPTER.presetCharacters && ADAPTER.presetCharacters[name];
    if (preset && preset.sprite && map[preset.sprite]) return map[preset.sprite];
    return '';
  }
  function getEmbeddedBg(bgId) {
    return (window.__WS_EMBEDDED_BGS__ && window.__WS_EMBEDDED_BGS__[bgId]) || '';
  }

  // ==================== 剧场 Web Audio 合成音效与环境白噪音 ====================
  const WsTheaterAudio = (function () {
    const SOUND_KEY = ADAPTER.soundKey || 'st_galgame_sound_muted_v1';
    let ctx = null;
    let muted = false;
    let ambientStop = null;
    let currentAmbientKey = '';
    let lastTickAt = 0;

    try {
      muted = localStorage.getItem(SOUND_KEY) === '1';
    } catch (_) {}

    function ensureCtx() {
    if (MODULES.audio === false) return null;
      if (muted) return null;
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
      }
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      return ctx;
    }

    function hashPitch(name) {
      const s = String(name || '旁白');
      let h = 0;
      for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 97;
      return 340 + (h % 140);
    }

    function playTypeTick(speaker) {
      if (muted) return;
      const nowMs = Date.now();
      if (nowMs - lastTickAt < 65) return;
      lastTickAt = nowMs;
      const c = ensureCtx();
      if (!c) return;
      try {
        const t = c.currentTime;
        const osc = c.createOscillator();
        const gain = c.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(speaker ? hashPitch(speaker) : 300, t);
        gain.gain.setValueAtTime(0.016, t);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.032);
        osc.connect(gain);
        gain.connect(c.destination);
        osc.start(t);
        osc.stop(t + 0.036);
      } catch (_) {}
    }

    function playCameraSfx(kind) {
      if (muted) return;
      const c = ensureCtx();
      if (!c) return;
      try {
        const t = c.currentTime;
        const osc = c.createOscillator();
        const gain = c.createGain();
        if (kind === 'shake') {
          osc.type = 'sine';
          osc.frequency.setValueAtTime(115, t);
          osc.frequency.exponentialRampToValueAtTime(42, t + 0.22);
          gain.gain.setValueAtTime(0.08, t);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
          osc.connect(gain);
          gain.connect(c.destination);
          osc.start(t);
          osc.stop(t + 0.25);
        } else if (kind === 'flash') {
          osc.type = 'sine';
          osc.frequency.setValueAtTime(760, t);
          osc.frequency.exponentialRampToValueAtTime(1120, t + 0.14);
          gain.gain.setValueAtTime(0.035, t);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
          osc.connect(gain);
          gain.connect(c.destination);
          osc.start(t);
          osc.stop(t + 0.18);
        }
      } catch (_) {}
    }

    function playPaperSnap(kind) {
      if (muted) return;
      const c = ensureCtx();
      if (!c) return;
      try {
        const t = c.currentTime;
        const osc = c.createOscillator();
        const gain = c.createGain();
        if (kind === 'popup') {
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(190, t);
          osc.frequency.exponentialRampToValueAtTime(520, t + 0.085);
          gain.gain.setValueAtTime(0.055, t);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
          osc.connect(gain);
          gain.connect(c.destination);
          osc.start(t);
          osc.stop(t + 0.12);
        } else if (kind === 'popdown') {
          osc.type = 'sine';
          osc.frequency.setValueAtTime(260, t);
          osc.frequency.exponentialRampToValueAtTime(95, t + 0.13);
          gain.gain.setValueAtTime(0.05, t);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
          osc.connect(gain);
          gain.connect(c.destination);
          osc.start(t);
          osc.stop(t + 0.16);
        } else if (kind === 'flip') {
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(320, t);
          osc.frequency.exponentialRampToValueAtTime(680, t + 0.06);
          osc.frequency.exponentialRampToValueAtTime(420, t + 0.13);
          gain.gain.setValueAtTime(0.048, t);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
          osc.connect(gain);
          gain.connect(c.destination);
          osc.start(t);
          osc.stop(t + 0.16);
        } else if (kind === 'cutin') {
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(220, t);
          osc.frequency.exponentialRampToValueAtTime(860, t + 0.09);
          gain.gain.setValueAtTime(0.045, t);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
          osc.connect(gain);
          gain.connect(c.destination);
          osc.start(t);
          osc.stop(t + 0.15);
        } else {
          // 轻弹 pop：台词/表情切换时的清脆微弹声
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(280, t);
          osc.frequency.exponentialRampToValueAtTime(460, t + 0.045);
          gain.gain.setValueAtTime(0.024, t);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
          osc.connect(gain);
          gain.connect(c.destination);
          osc.start(t);
          osc.stop(t + 0.065);
        }
      } catch (_) {}
    }

    function playCameraPan() {
      if (muted) return;
      const c = ensureCtx();
      if (!c) return;
      try {
        const t = c.currentTime;
        const len = Math.floor(c.sampleRate * 0.16);
        const buf = c.createBuffer(1, len, c.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          const env = Math.sin((i / len) * Math.PI);
          data[i] = (Math.random() * 2 - 1) * env * 0.65;
        }
        const src = c.createBufferSource();
        src.buffer = buf;
        const filter = c.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(340, t);
        filter.frequency.exponentialRampToValueAtTime(1150, t + 0.08);
        filter.frequency.exponentialRampToValueAtTime(420, t + 0.16);
        filter.Q.value = 1.6;
        const gain = c.createGain();
        gain.gain.setValueAtTime(0.038, t);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(c.destination);
        src.start(t);
      } catch (_) {}
    }

    function stopAmbient() {
      currentAmbientKey = '';
      if (typeof ambientStop === 'function') {
        try { ambientStop(); } catch (_) {}
        ambientStop = null;
      }
    }

    function startAmbient(bgId, isRain) {
      const key = String(bgId || '') + '|' + (isRain ? 'rain' : 'dry');
      if (muted) {
        stopAmbient();
        return;
      }
      if (currentAmbientKey === key && ambientStop) return;
      stopAmbient();
      const c = ensureCtx();
      if (!c) return;
      currentAmbientKey = key;
      try {
        const bufferSize = c.sampleRate * 2;
        const buffer = c.createBuffer(1, bufferSize, c.sampleRate);
        const data = buffer.getChannelData(0);
        let lastOut = 0;
        for (let i = 0; i < bufferSize; i++) {
          const white = Math.random() * 2 - 1;
          lastOut = (lastOut + 0.035 * white) / 1.035;
          data[i] = lastOut * 2.2;
        }
        const src = c.createBufferSource();
        src.buffer = buffer;
        src.loop = true;

        const filter = c.createBiquadFilter();
        const bgMeta = (Array.isArray(ADAPTER.backdrops) ? ADAPTER.backdrops : []).find(b => b && b.id === bgId);
        const atmoHint = String((bgMeta && bgMeta.atmosphere) || '').toLowerCase();
        if (atmoHint === 'none') return;
        const effectiveRain = Boolean(isRain || atmoHint === 'rain');
        const isSea = atmoHint === 'sea' || (!atmoHint && (bgId === 'seaside' || bgId === 'harbor' || bgId === 'bay'));
        const isIndoor = atmoHint === 'indoor' || (!atmoHint && (bgId === 'bedroom_home' || bgId === 'onsen' || bgId === 'brewery' || bgId === 'school'));
        filter.type = effectiveRain ? 'bandpass' : 'lowpass';
        filter.frequency.value = effectiveRain ? 1350 : (isSea ? 420 : (isIndoor ? 240 : 320));
        if (effectiveRain) filter.Q.value = 0.7;

        const master = c.createGain();
        const targetGain = effectiveRain ? 0.026 : (isSea ? 0.024 : 0.015);
        master.gain.setValueAtTime(0.0001, c.currentTime);
        master.gain.linearRampToValueAtTime(targetGain, c.currentTime + 0.8);

        src.connect(filter);
        filter.connect(master);
        master.connect(c.destination);
        src.start();

        ambientStop = function () {
          try {
            const t = c.currentTime;
            master.gain.cancelScheduledValues(t);
            master.gain.setValueAtTime(master.gain.value, t);
            master.gain.linearRampToValueAtTime(0.0001, t + 0.25);
            setTimeout(() => { try { src.stop(); src.disconnect(); } catch (_) {} }, 280);
          } catch (_) {}
        };
      } catch (_) {}
    }

    function broadcastCrossFloor(type, payload) {
      try {
        if (window.__ST_GALGAME_BC__) window.__ST_GALGAME_BC__.postMessage({ type, payload });
      } catch (_) {}
    }

    function syncMuted() {
      let next = muted;
      try { next = localStorage.getItem(SOUND_KEY) === '1'; } catch (_) {}
      muted = Boolean(next);
      if (muted) stopAmbient();
      return muted;
    }

    function toggleMute(bgId, isRain) {
      muted = !muted;
      try { localStorage.setItem(SOUND_KEY, muted ? '1' : '0'); } catch (_) {}
      if (muted) stopAmbient();
      else if (bgId) startAmbient(bgId, isRain);
      broadcastCrossFloor('configSync', { muted });
      return muted;
    }

    function suspend() {
      try { if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {}); } catch (_) {}
    }

    function resume() {
      try { if (ctx && ctx.state === 'suspended' && !muted) ctx.resume().catch(() => {}); } catch (_) {}
    }

    return {
      isMuted: () => muted,
      syncMuted,
      toggleMute,
      playTypeTick,
      playCameraSfx,
      playPaperSnap,
      playCameraPan,
      startAmbient,
      stopAmbient,
      suspend,
      resume,
      wake: ensureCtx
    };
  })();

  if (ADAPTER.themeTokens && typeof ADAPTER.themeTokens === 'object') {
    const rootStyle = document.documentElement.style;
    for (const [k, v] of Object.entries(ADAPTER.themeTokens)) {
      rootStyle.setProperty(k, String(v));
    }
  }

  // 全量可控表情参数基线（切换表情时彻底归零复位，杜绝上一表情残留）
  const NEUTRAL_PARAMS = Object.freeze({
    EyeLOpen: 1,
    EyeROpen: 1,
    EyeLSmile: 0,
    EyeRSmile: 0,
    BrowLY: 0,
    BrowRY: 0,
    BrowLAngle: 0,
    BrowRAngle: 0,
    MouthForm: 0,
    BaseMouthOpen: 0,
    Cheek: 0,
    AngleX: 0,
    AngleY: 0,
    AngleZ: 0,
    BodyAngleX: 0
  });

  const EMO_CONFIG = {
    '默认': {
      bg: '#f3ebda', fg: '#721f12', border: '#d8cdb8',
      stSprite: 'neutral', videoKey: 'breath', l2dNames: [],
      params: { ...NEUTRAL_PARAMS }
    },
    '说话': {
      bg: '#f3ebda', fg: '#721f12', border: '#d8cdb8',
      stSprite: 'neutral', videoKey: 'breath', l2dNames: [],
      params: { ...NEUTRAL_PARAMS }
    },
    '微笑': {
      bg: '#e3f7ee', fg: '#1f7a53', border: '#b5e6cf',
      stSprite: 'joy', videoKey: 'happy', l2dNames: ['smile', 'happy', 'joy', '微笑', '开心'],
      params: { ...NEUTRAL_PARAMS, EyeLOpen: 0.90, EyeROpen: 0.90, EyeLSmile: 0.75, EyeRSmile: 0.75, BrowLY: 0.25, BrowRY: 0.25, BrowLAngle: 0.14, BrowRAngle: 0.14, MouthForm: 0.80, BaseMouthOpen: 0.16, Cheek: 0.35, AngleZ: 3, AngleY: 2 }
    },
    '开心': {
      bg: '#e3f7ee', fg: '#1f7a53', border: '#b5e6cf',
      stSprite: 'joy', videoKey: 'happy', l2dNames: ['smile', 'happy', 'joy', '微笑', '开心'],
      params: { ...NEUTRAL_PARAMS, EyeLOpen: 0.90, EyeROpen: 0.90, EyeLSmile: 0.75, EyeRSmile: 0.75, BrowLY: 0.25, BrowRY: 0.25, BrowLAngle: 0.14, BrowRAngle: 0.14, MouthForm: 0.80, BaseMouthOpen: 0.16, Cheek: 0.35, AngleZ: 3, AngleY: 2 }
    },
    '大笑': {
      bg: '#fff3e0', fg: '#c76a15', border: '#f5cfa0',
      stSprite: 'amusement', videoKey: 'happy', l2dNames: ['laugh', 'haha', '大笑'],
      params: { ...NEUTRAL_PARAMS, EyeLOpen: 0.20, EyeROpen: 0.20, EyeLSmile: 1.0, EyeRSmile: 1.0, BrowLY: 0.42, BrowRY: 0.42, BrowLAngle: 0.18, BrowRAngle: 0.18, MouthForm: 1.0, BaseMouthOpen: 0.68, Cheek: 0.55, AngleZ: 5, AngleY: 4 }
    },
    '害羞': {
      bg: '#fdebf1', fg: '#be3460', border: '#f7c6d8',
      stSprite: 'embarrassment', videoKey: 'shy', l2dNames: ['shy', 'blush', 'embarrassed', '害羞', '脸红'],
      params: { ...NEUTRAL_PARAMS, EyeLOpen: 0.74, EyeROpen: 0.74, EyeLSmile: 0.45, EyeRSmile: 0.45, BrowLY: 0.18, BrowRY: 0.18, BrowLAngle: 0.35, BrowRAngle: 0.35, MouthForm: 0.30, BaseMouthOpen: 0.08, Cheek: 1.0, AngleZ: -7, AngleY: -5 }
    },
    '惊讶': {
      bg: '#f0edff', fg: '#5b4ad1', border: '#d3caff',
      stSprite: 'surprise', videoKey: 'surprised', l2dNames: ['surprise', 'surprised', 'shock', '惊讶', '吃惊'],
      params: { ...NEUTRAL_PARAMS, EyeLOpen: 1.0, EyeROpen: 1.0, BrowLY: 0.85, BrowRY: 0.85, BrowLAngle: 0.25, BrowRAngle: 0.25, MouthForm: 0.0, BaseMouthOpen: 0.78, AngleY: 5 }
    },
    '思考': {
      bg: '#eaf1f8', fg: '#4e647a', border: '#d2dfec',
      stSprite: 'curiosity', videoKey: 'serious', l2dNames: ['think', 'thinking', 'ponder', '思考'],
      params: { ...NEUTRAL_PARAMS, EyeLOpen: 0.86, EyeROpen: 0.86, BrowLY: 0.34, BrowRY: -0.18, BrowLAngle: 0.15, BrowRAngle: -0.18, MouthForm: -0.15, AngleZ: -6, AngleY: -4 }
    },
    '认真': {
      bg: '#e6f0fb', fg: '#1d4ed8', border: '#bfd7f6',
      stSprite: 'approval', videoKey: 'serious', l2dNames: ['serious', '认真'],
      params: { ...NEUTRAL_PARAMS, EyeLOpen: 0.96, EyeROpen: 0.96, BrowLY: -0.22, BrowRY: -0.22, BrowLAngle: -0.45, BrowRAngle: -0.45, MouthForm: -0.20, BaseMouthOpen: 0.04, AngleY: -2 }
    },
    '得意': {
      bg: '#fef3c7', fg: '#b45309', border: '#fde68a',
      stSprite: 'pride', videoKey: 'smug', l2dNames: ['smirk', 'proud', 'smug', 'playful', '得意'],
      params: { ...NEUTRAL_PARAMS, EyeLOpen: 0.88, EyeROpen: 0.72, EyeLSmile: 0.48, EyeRSmile: 0.20, BrowLY: 0.30, BrowRY: 0.04, BrowLAngle: 0.14, BrowRAngle: -0.20, MouthForm: 0.68, BaseMouthOpen: 0.14, Cheek: 0.25, AngleZ: 7, AngleY: 3 }
    },
    '生气': {
      bg: '#fee2e2', fg: '#b91c1c', border: '#fecaca',
      stSprite: 'anger', videoKey: 'angry', l2dNames: ['angry', 'anger', 'mad', '生气', '愤怒'],
      params: { ...NEUTRAL_PARAMS, EyeLOpen: 0.92, EyeROpen: 0.92, BrowLY: -0.55, BrowRY: -0.55, BrowLAngle: -0.95, BrowRAngle: -0.95, MouthForm: -0.90, BaseMouthOpen: 0.28, AngleZ: 4, AngleY: -3 }
    },
    '愤怒': {
      bg: '#fee2e2', fg: '#b91c1c', border: '#fecaca',
      stSprite: 'anger', videoKey: 'angry', l2dNames: ['angry', 'anger', 'mad', '生气', '愤怒'],
      params: { ...NEUTRAL_PARAMS, EyeLOpen: 0.96, EyeROpen: 0.96, BrowLY: -0.65, BrowRY: -0.65, BrowLAngle: -1.0, BrowRAngle: -1.0, MouthForm: -1.0, BaseMouthOpen: 0.38, AngleZ: 5, AngleY: -3 }
    },
    '悲伤': {
      bg: '#e0f2fe', fg: '#0369a1', border: '#bae6fd',
      stSprite: 'sadness', videoKey: 'sad', l2dNames: ['sad', 'sadness', 'cry', '悲伤', '难过'],
      params: { ...NEUTRAL_PARAMS, EyeLOpen: 0.68, EyeROpen: 0.68, BrowLY: -0.22, BrowRY: -0.22, BrowLAngle: 0.65, BrowRAngle: 0.65, MouthForm: -0.62, BaseMouthOpen: 0.06, AngleZ: -5, AngleY: -7 }
    },
    '郁闷': {
      bg: '#ede9fe', fg: '#5b21b6', border: '#ddd6fe',
      stSprite: 'annoyance', videoKey: 'sweat', l2dNames: ['gloomy', 'annoyed', '郁闷'],
      params: { ...NEUTRAL_PARAMS, EyeLOpen: 0.74, EyeROpen: 0.74, BrowLY: -0.18, BrowRY: -0.18, BrowLAngle: 0.42, BrowRAngle: 0.42, MouthForm: -0.45, BaseMouthOpen: 0.04, AngleZ: -3, AngleY: -5 }
    },
    '汗颜': {
      bg: '#ede9fe', fg: '#5b21b6', border: '#ddd6fe',
      stSprite: 'annoyance', videoKey: 'sweat', l2dNames: ['sweat', 'awkward', '汗颜', '尴尬'],
      params: { ...NEUTRAL_PARAMS, EyeLOpen: 0.78, EyeROpen: 0.78, BrowLY: -0.12, BrowRY: -0.12, BrowLAngle: 0.35, BrowRAngle: 0.35, MouthForm: -0.30, BaseMouthOpen: 0.04, AngleZ: -3, AngleY: -3 }
    },
    '闭眼': {
      bg: '#f3ebda', fg: '#5b4a3a', border: '#d8cdb8',
      stSprite: 'relief', videoKey: 'closed', l2dNames: ['closed', 'sleep', 'relief', '闭眼', '瞑目', '安心'],
      params: { ...NEUTRAL_PARAMS, EyeLOpen: 0.0, EyeROpen: 0.0, EyeLSmile: 0.35, EyeRSmile: 0.35, MouthForm: 0.18 }
    },
    '瞑目': {
      bg: '#f3ebda', fg: '#5b4a3a', border: '#d8cdb8',
      stSprite: 'relief', videoKey: 'closed', l2dNames: ['closed', 'sleep', 'relief', '闭眼', '瞑目', '安心'],
      params: { ...NEUTRAL_PARAMS, EyeLOpen: 0.0, EyeROpen: 0.0, EyeLSmile: 0.35, EyeRSmile: 0.35, MouthForm: 0.18 }
    }
  };

  /** 标准 10 套表情差分键与常用中文/英文情绪别名 → EMO_CONFIG 键 */
  const EMO_ALIAS_MAP = {
    breath: '默认', calm: '默认', neutral: '默认', 平静: '默认', 自然: '默认', 常态: '默认', 温和: '默认',
    happy: '开心', smile: '微笑', joy: '开心', amusement: '大笑', 喜悦: '开心', 高兴: '开心', 兴奋: '大笑', 愉快: '开心', 欢喜: '开心', 笑: '微笑', 轻笑: '微笑',
    shy: '害羞', blush: '害羞', embarrassed: '害羞', embarrassment: '害羞', 羞涩: '害羞', 脸红: '害羞', 腼腆: '害羞', 窘迫: '害羞', 不好意思: '害羞',
    serious: '认真', approval: '认真', think: '思考', thinking: '思考', curiosity: '思考', 冷静: '认真', 沉思: '思考', 严肃: '认真', 专注: '认真', 笃定: '认真', 审视: '思考',
    surprised: '惊讶', surprise: '惊讶', shock: '惊讶', 震惊: '惊讶', 吃惊: '惊讶', 错愕: '惊讶', 呆住: '惊讶', 惊愕: '惊讶', 惊慌: '惊讶',
    sweat: '汗颜', awkward: '汗颜', annoyance: '郁闷', gloomy: '郁闷', annoyed: '郁闷', 尴尬: '汗颜', 无奈: '汗颜', 苦笑: '汗颜', 慌张: '汗颜', 紧张: '汗颜', 烦躁: '郁闷', 烦闷: '郁闷',
    angry: '生气', anger: '愤怒', mad: '愤怒', 恼火: '生气', 怒: '愤怒', 暴怒: '愤怒', 凶: '生气', 不满: '生气', 不爽: '生气', 怒容: '愤怒',
    sad: '悲伤', sadness: '悲伤', cry: '悲伤', 难过: '悲伤', 失落: '悲伤', 委屈: '悲伤', 哭泣: '悲伤', 沮丧: '悲伤', 落泪: '悲伤', 伤心: '悲伤',
    smug: '得意', pride: '得意', smirk: '得意', proud: '得意', playful: '得意', 坏笑: '得意', 调皮: '得意', 狡黠: '得意', 挑衅: '得意', 自得: '得意', 傲娇: '得意', 嚣张: '得意',
    closed: '闭眼', relief: '瞑目', sleep: '闭眼', 安心: '瞑目', 释然: '瞑目', 平和: '闭眼', 沉默: '闭眼', 睡觉: '闭眼'
  };

  /** 精确情绪词判定（不做子串模糊，避免误吃变换指令）；返回 EMO_CONFIG 标准键或 null */
  function resolveEmoKeyExact(emotion) {
    const raw = String(emotion || '').trim();
    if (!raw) return null;
    if (Object.prototype.hasOwnProperty.call(EMO_CONFIG, raw)) return raw;
    const lower = raw.toLowerCase();
    const mapped = EMO_ALIAS_MAP[raw] || EMO_ALIAS_MAP[lower];
    return (mapped && EMO_CONFIG[mapped]) ? mapped : null;
  }

  function resolveEmoEntry(emotion, strict) {
    const key = resolveEmoKey(emotion, strict);
    return key ? EMO_CONFIG[key] : null;
  }

  /** 情绪词 → EMO_CONFIG 的标准键（严格模式下无法识别则返回 null） */
  function resolveEmoKey(emotion, strict) {
    const raw = String(emotion || '').trim();
    if (!raw) return strict ? null : '默认';
    if (Object.prototype.hasOwnProperty.call(EMO_CONFIG, raw)) return raw;
    const lower = raw.toLowerCase();
    const mapped = EMO_ALIAS_MAP[raw] || EMO_ALIAS_MAP[lower];
    if (mapped && EMO_CONFIG[mapped]) return mapped;
    for (const [alias, canon] of Object.entries(EMO_ALIAS_MAP)) {
      if (alias.length >= 2 && (raw.includes(alias) || lower.includes(alias))) {
        return EMO_CONFIG[canon] ? canon : null;
      }
    }
    return strict ? null : '默认';
  }

  const disposers = [];

  function hostWindow() {
    let cur = window;
    try {
      while (cur.parent && cur.parent !== cur) {
        if (cur.parent.document) cur = cur.parent;
        else break;
      }
    } catch (_) {}
    return cur;
  }

  function hostDocument() {
    try {
      const hw = hostWindow();
      if (hw && hw.document) return hw.document;
    } catch (_) {}
    return document;
  }

  function getCharPreset(name) {
    return (userCfg && userCfg.characters && userCfg.characters[name]) ||
           (ADAPTER.presetCharacters && ADAPTER.presetCharacters[name]) ||
           null;
  }

  const _HTML_AMP = String.fromCharCode(38);
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, _HTML_AMP + 'amp;')
      .replace(/</g, _HTML_AMP + 'lt;')
      .replace(/>/g, _HTML_AMP + 'gt;')
      .replace(/"/g, _HTML_AMP + 'quot;');
  }

  function hashColor(name) {
    if (AVATAR_COLORS[name]) return AVATAR_COLORS[name];
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    return 'hsl(' + (h % 360) + ', 55%, 45%)';
  }

  function resolveMacros(text) {
    let out = String(text == null ? '' : text);
    try {
      if (typeof substitudeMacros === 'function') {
        out = substitudeMacros(out);
      } else {
        const ctx = window.SillyTavern?.getContext?.() || hostWindow().SillyTavern?.getContext?.();
        if (ctx && typeof ctx.substituteParams === 'function') {
          out = ctx.substituteParams(out);
        } else if (ctx && ctx.name1) {
          out = out.replace(/\{\{user\}\}/gi, ctx.name1);
        }
      }
    } catch (_) {}
    return out;
  }

  // ==================== 判断运行模式：宿主大屏 Portal 模式 vs 楼层卡片模式 ====================
  const portalBootEl = document.getElementById('wsPortalBootJson');
  const isPortalMode = Boolean(portalBootEl);
  let portalBootData = null;
  if (isPortalMode) {
    try { portalBootData = JSON.parse(portalBootEl.textContent || '{}'); } catch (_) { portalBootData = {}; }
    document.body.classList.add('is-portal-mode');
  }

  // ==================== 纯前端角色资源配置持久化 ====================
  function loadSharedConfig() {
    // Versioned, packaged media bindings must not regress to old faces from saved settings.
    // Keep user sizing, positioning, colors and asset host; refresh only managed media fields.
    const normalizeManagedMedia = (cfg) => {
      cfg.characters = cfg.characters || {};
      const adapterMediaVer = ADAPTER.mediaBindingVersion || '';
      // 若已通过远程 assets-manifest.json 热更新到独立清单版本，不得被卡内静态旧预设回滚覆盖
      const hasHotManifest = Boolean(cfg.manifestVersion && (cfg.assetManifestUrl || ADAPTER.assetManifestUrl));
      if (hasHotManifest && cfg.manifestVersion !== adapterMediaVer) {
        return cfg;
      }
      for (const [name, preset] of Object.entries(ADAPTER.presetCharacters || {})) {
        if (!preset || !(preset.mediaBindingVersion || adapterMediaVer)) continue;
        const character = cfg.characters[name] || {};
        for (const field of ['avatar', 'sprite', 'dynamicVideo', 'emotionAvatars', 'emotionSprites', 'emotionVideos', 'outfits', 'defaultOutfitOnly', 'mediaBindingVersion']) {
          if (Object.prototype.hasOwnProperty.call(preset, field)) {
            character[field] = JSON.parse(JSON.stringify(preset[field]));
          } else {
            delete character[field];
          }
        }
        cfg.characters[name] = character;
      }
      return cfg;
    };
    if (isPortalMode && portalBootData && portalBootData.userCfg) {
      return normalizeManagedMedia(JSON.parse(JSON.stringify(portalBootData.userCfg)));
    }
    const defaultBase = typeof ADAPTER.defaultAssetBaseUrl === 'string' ? ADAPTER.defaultAssetBaseUrl.trim() : '';
    const merged = {
      assetBaseUrl: defaultBase,
      characters: {}
    };
    if (ADAPTER.presetCharacters && typeof ADAPTER.presetCharacters === 'object') {
      for (const [k, v] of Object.entries(ADAPTER.presetCharacters)) {
        merged.characters[k] = {
          ...(v || {}),
          emotionAvatars: { ...((v && v.emotionAvatars) || {}) },
          emotionSprites: { ...((v && v.emotionSprites) || {}) },
          emotionVideos: { ...((v && v.emotionVideos) || {}) },
          outfits: { ...((v && v.outfits) || {}) }
        };
      }
    }
    const applyPatch = (p) => {
      if (!p || typeof p !== 'object') return;
      if (typeof p.assetManifestUrl === 'string' && p.assetManifestUrl.trim()) {
        merged.assetManifestUrl = p.assetManifestUrl.trim();
      }
      if (typeof p.manifestEtag === 'string' && p.manifestEtag.trim()) {
        merged.manifestEtag = p.manifestEtag.trim();
      }
      if (typeof p.manifestVersion === 'string' && p.manifestVersion.trim()) {
        merged.manifestVersion = p.manifestVersion.trim();
      }
      if (typeof p.mediaBindingVersion === 'string' && p.mediaBindingVersion.trim()) {
        merged.mediaBindingVersion = p.mediaBindingVersion.trim();
      }
      if (typeof p.assetBaseUrl === 'string' && p.assetBaseUrl.trim()) {
        const savedBase = p.assetBaseUrl.trim();
        // 同一个 GitHub 仓库的旧 commit/tag/@main 缓存地址不得覆盖新版角色卡声明的 defaultAssetBaseUrl（除非已走远程热更新清单版本）
        const isHotUpdatedBase = Boolean(merged.manifestVersion && (merged.assetManifestUrl || ADAPTER.assetManifestUrl));
        if (isHotUpdatedBase || !isStaleSameGithubRepoUrl(savedBase, defaultBase)) {
          merged.assetBaseUrl = savedBase;
        }
      }
      const keepScaleVersion = !ADAPTER.scaleVersion || p.scaleVersion === ADAPTER.scaleVersion;
      for (const [k, v] of Object.entries(p.characters || {})) {
        const base = merged.characters[k] || {};
        const mergedOutfits = { ...(base.outfits || {}) };
        if (keepScaleVersion && v && v.outfits && typeof v.outfits === 'object') {
          for (const [ok, ov] of Object.entries(v.outfits)) {
            const baseO = mergedOutfits[ok];
            if (baseO && typeof baseO === 'object' && ov && typeof ov === 'object') {
              mergedOutfits[ok] = {
                ...baseO,
                ...ov,
                emotionAvatars: { ...(baseO.emotionAvatars || {}), ...(ov.emotionAvatars || {}) },
                emotionVideos: { ...(baseO.emotionVideos || {}), ...(ov.emotionVideos || {}) }
              };
            } else {
              mergedOutfits[ok] = ov;
            }
          }
        }
        const patchedAvatar = (v && v.avatar) || base.avatar || '';
        const nextChar = {
          ...base,
          ...(v || {}),
          avatar: patchedAvatar,
          emotionAvatars: { ...(base.emotionAvatars || {}), ...((v && v.emotionAvatars) || {}) },
          emotionSprites: { ...(base.emotionSprites || {}), ...((v && v.emotionSprites) || {}) },
          emotionVideos: { ...(base.emotionVideos || {}), ...((v && v.emotionVideos) || {}) },
          outfits: mergedOutfits
        };
        if (!keepScaleVersion && base && base.scale) {
          nextChar.scale = base.scale;
          if (base.spriteScale) nextChar.spriteScale = base.spriteScale;
          if (base.videoScale) nextChar.videoScale = base.videoScale;
          if (base.heightCm) nextChar.heightCm = base.heightCm;
        }
        merged.characters[k] = nextChar;
      }
    };
    // 全局变量作为跨标签共享基线，localStorage 作为设置面板本地最新设置覆盖在后
    try {
      const getVarsFn = typeof getVariables === 'function' ? getVariables : hostWindow().getVariables;
      if (typeof getVarsFn === 'function') {
        const gVars = getVarsFn({ type: 'global' });
        applyPatch(gVars && gVars[GLOBAL_VAR_KEY]);
      }
    } catch (_) {}
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) applyPatch(JSON.parse(raw));
    } catch (_) {}
    if (ADAPTER.scaleVersion) merged.scaleVersion = ADAPTER.scaleVersion;
    return normalizeManagedMedia(merged);
  }

  function saveSharedConfig(cfg, opts) {
    const o = opts || {};
    const cleanCfg = {
      scaleVersion: ADAPTER.scaleVersion || '',
      assetBaseUrl: typeof cfg.assetBaseUrl === 'string' ? cfg.assetBaseUrl.trim() : '',
      characters: cfg.characters || {}
    };
    if (typeof cfg.assetManifestUrl === 'string' && cfg.assetManifestUrl.trim()) {
      cleanCfg.assetManifestUrl = cfg.assetManifestUrl.trim();
    }
    if (typeof cfg.manifestEtag === 'string' && cfg.manifestEtag.trim()) {
      cleanCfg.manifestEtag = cfg.manifestEtag.trim();
    }
    if (typeof cfg.manifestVersion === 'string' && cfg.manifestVersion.trim()) {
      cleanCfg.manifestVersion = cfg.manifestVersion.trim();
    }
    if (typeof cfg.mediaBindingVersion === 'string' && cfg.mediaBindingVersion.trim()) {
      cleanCfg.mediaBindingVersion = cfg.mediaBindingVersion.trim();
    }
    if (isPortalMode) {
      try {
        window.parent.postMessage({ type: 'st-gal-portal-save-cfg', portalId: portalBootData.portalId, cfg: cleanCfg }, '*');
      } catch (_) {}
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(cleanCfg)); } catch (_) {}
      if (o.broadcast !== false) broadcastCrossFloor('configSync', { assetBaseUrl: cleanCfg.assetBaseUrl });
      return;
    }
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(cleanCfg)); } catch (_) {}
    try {
      const assignFn = typeof insertOrAssignVariables === 'function'
        ? insertOrAssignVariables
        : hostWindow().insertOrAssignVariables;
      if (typeof assignFn === 'function') {
        assignFn({ [GLOBAL_VAR_KEY]: cleanCfg }, { type: 'global' });
      }
    } catch (_) {}
    try {
      const emitFn = typeof eventEmit === 'function' ? eventEmit : hostWindow().eventEmit;
      if (typeof emitFn === 'function') emitFn(SYNC_EVENT, cleanCfg);
    } catch (_) {}
    try {
      hostWindow().dispatchEvent(new CustomEvent(SYNC_EVENT, { detail: cleanCfg }));
    } catch (_) {}
    if (o.broadcast !== false) broadcastCrossFloor('configSync', { assetBaseUrl: cleanCfg.assetBaseUrl });
  }

  let userCfg = loadSharedConfig();

  // ==================== 纯正则剧本 + L2D 变换指令解析 ====================
  const SLOT_RATIOS = Object.freeze({
    farleft: 0.14,
    left: 0.30,
    nearleft: 0.40,
    center: 0.50,
    nearright: 0.60,
    right: 0.70,
    farright: 0.86
  });

  const SLOT_LABELS = Object.freeze({
    farleft: '最左',
    left: '左移',
    nearleft: '靠左中',
    center: '居中',
    nearright: '靠右中',
    right: '右移',
    farright: '最右'
  });

  const ANIM_LABELS = Object.freeze({
    jump: '跳一下',
    shake: '颤抖',
    nod: '点头',
    shakehead: '摇头',
    lean: '前倾',
    recoil: '后仰',
    sway: '轻晃',
    flash: '闪烁',
    enter: '进场',
    exit: '退场'
  });

  function clampNum(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function isCameraTarget(name) {
    return /^(镜头|舞台|画面|camera|stage|cam)$/i.test(String(name || '').trim());
  }

  function isAllTarget(name) {
    return /^(全员|所有人|全部|全体|all|\*)$/i.test(String(name || '').trim());
  }

  function parseTransformTokens(tokens) {
    const persist = {};
    const oneshot = {};
    const labels = [];
    let matched = false;

    for (const rawTok of tokens) {
      const tok = String(rawTok || '').trim();
      if (!tok) continue;
      const lower = tok.toLowerCase();

      // key=value / key:value 形式
      const kv = tok.match(/^([a-zA-Z\u4e00-\u9fa5_]+)\s*[:=：]\s*(.+)$/);
      if (kv) {
        const k = kv[1].trim().toLowerCase();
        const vRaw = kv[2].trim();
        const vLow = vRaw.toLowerCase();

        if (/^(站位|位置|槽位|移位|pos|position|slot)$/.test(k)) {
          const map = {
            '最左': 'farleft', farleft: 'farleft', '左': 'left', '左侧': 'left', '左边': 'left', left: 'left',
            '中': 'center', '中间': 'center', '居中': 'center', '正中': 'center', center: 'center', mid: 'center',
            '右': 'right', '右侧': 'right', '右边': 'right', right: 'right', '最右': 'farright', farright: 'farright'
          };
          if (map[vLow] || map[vRaw]) {
            persist.slot = map[vLow] || map[vRaw];
            labels.push(SLOT_LABELS[persist.slot]);
            matched = true;
            continue;
          }
        }
        if (/^(缩放|倍数|大小|远近|scale|zoom|size)$/.test(k)) {
          if (/^(in|near|closer|靠近|拉近|放大)$/.test(vLow)) {
            persist.scaleMul = 1.07; labels.push('靠近'); matched = true; continue;
          }
          if (/^(closeup|特写|大特写)$/.test(vLow)) {
            persist.scaleMul = 1.15; labels.push('特写'); matched = true; continue;
          }
          if (/^(out|far|拉远|缩小|退后)$/.test(vLow)) {
            persist.scaleMul = 0.90; labels.push('拉远'); matched = true; continue;
          }
          const num = parseFloat(vRaw);
          if (Number.isFinite(num)) {
            persist.scaleMul = clampNum(num, 0.5, 1.35);
            labels.push('缩放' + persist.scaleMul.toFixed(2) + 'x');
            matched = true;
            continue;
          }
        }
        if (/^(x|dx|横移|偏移x)$/.test(k)) {
          const num = parseFloat(vRaw);
          if (Number.isFinite(num)) {
            persist.dx = clampNum(num, -600, 600);
            if (Math.abs(persist.dx) > 0) persist.allowOverlap = true;
            labels.push('X' + (persist.dx >= 0 ? '+' : '') + Math.round(persist.dx));
            matched = true;
            continue;
          }
        }
        if (/^(y|dy|纵移|偏移y)$/.test(k)) {
          const num = parseFloat(vRaw);
          if (Number.isFinite(num)) {
            persist.dy = clampNum(num, -480, 480);
            labels.push('Y' + (persist.dy >= 0 ? '+' : '') + Math.round(persist.dy));
            matched = true;
            continue;
          }
        }
        if (/^(旋转|角度|倾斜|rot|rotate|rotation|angle)$/.test(k)) {
          const num = parseFloat(vRaw);
          if (Number.isFinite(num)) {
            persist.rotDeg = clampNum(num, -45, 45);
            labels.push('旋转' + Math.round(persist.rotDeg) + '°');
            matched = true;
            continue;
          }
        }
        if (/^(翻转|镜像|转身|flip|mirror)$/.test(k)) {
          const isTrue = /^(1|true|yes|on|是|开|翻转|镜像)$/.test(vLow);
          persist.flipX = isTrue;
          labels.push(isTrue ? '翻转' : '取消翻转');
          matched = true;
          continue;
        }
        if (/^(透明度|透明|alpha|opacity)$/.test(k)) {
          const num = parseFloat(vRaw);
          if (Number.isFinite(num)) {
            persist.alpha = clampNum(num > 1 ? num / 100 : num, 0, 1);
            labels.push('透明' + Math.round(persist.alpha * 100) + '%');
            matched = true;
            continue;
          }
        }
        if (/^(动画|特效|演出|anim|effect|fx)$/.test(k)) {
          const sub = parseTransformTokens([vRaw]);
          if (sub.matched) {
            Object.assign(persist, sub.persist);
            Object.assign(oneshot, sub.oneshot);
            labels.push(...sub.labels);
            matched = true;
            continue;
          }
        }
        if (/^(动作|motion)$/.test(k)) {
          oneshot.motion = vRaw;
          labels.push('动作:' + vRaw);
          matched = true;
          continue;
        }
        if (/^(表情|exp|expression)$/.test(k)) {
          persist.customExp = vRaw;
          labels.push('表情:' + vRaw);
          matched = true;
          continue;
        }
        if (/^(换装|服装|衣服|outfit|costume)$/.test(k)) {
          persist.outfit = vRaw;
          labels.push('换装:' + vRaw);
          matched = true;
          continue;
        }
        if (/^(模型|立绘|model|l2d|url)$/.test(k)) {
          persist.modelUrl = vRaw;
          labels.push('切换模型');
          matched = true;
          continue;
        }
        if (/^(退场|离场|exit|leave|hide)$/.test(k)) {
          if (/^(1|true|yes|是)$/.test(vLow)) {
            persist.hidden = true;
            oneshot.anim = 'exit';
            labels.push('退场');
            matched = true;
            continue;
          }
        }
        if (/^(进场|登场|enter|show)$/.test(k)) {
          if (/^(1|true|yes|是)$/.test(vLow)) {
            persist.hidden = false;
            oneshot.anim = 'enter';
            labels.push('进场');
            matched = true;
            continue;
          }
        }
        if (/^(复位|还原|reset)$/.test(k)) {
          if (/^(1|true|yes|是)$/.test(vLow)) {
            persist.reset = true;
            labels.push('复位');
            matched = true;
            continue;
          }
        }
        if (/^(换位|交换|互换|对调|swap)$/.test(k)) {
          if (vRaw) {
            oneshot.swapWith = vRaw;
            labels.push('换位:' + vRaw);
            matched = true;
            continue;
          }
        }
        if (/^(靠到|站到|移到身旁|贴近目标|nextto)$/.test(k)) {
          if (vRaw) {
            oneshot.adjacentTo = vRaw;
            labels.push('站到:' + vRaw);
            matched = true;
            continue;
          }
        }
      }

      // 关键词速写形式
      if (/^(复位|还原|重置|归位|reset)$/.test(lower)) {
        persist.reset = true; labels.push('复位'); matched = true;
      } else if (/^(靠左中|内左|靠中左|nearleft)$/.test(lower)) {
        persist.slot = 'nearleft'; persist.allowOverlap = true; labels.push('靠左中'); matched = true;
      } else if (/^(靠右中|内右|靠中右|nearright)$/.test(lower)) {
        persist.slot = 'nearright'; persist.allowOverlap = true; labels.push('靠右中'); matched = true;
      } else if (/^(并肩|靠拢|站一起|凑近身旁|side|together)$/.test(lower)) {
        persist.cluster = 'side'; persist.allowOverlap = true; labels.push('并肩'); matched = true;
      } else if (/^(相拥|拥抱|紧抱|扑过去|抱住|揽肩|贴近|紧贴|交叠|hug|embrace|overlap)$/.test(lower)) {
        persist.cluster = 'hug'; persist.allowOverlap = true; labels.push('贴近交叠'); matched = true;
      } else if (/^(分开|退开|拉开距离|散开|separate|apart)$/.test(lower)) {
        persist.cluster = ''; persist.allowOverlap = false; persist.dx = 0; persist.huddle = false; labels.push('分开'); matched = true;
      } else if (/^(贴在一起|聚拢|围过来|围上来|合影|簇拥|挤在一起|抱成一团|堆一起|全员贴贴|huddle)$/.test(lower)) {
        persist.huddle = true; labels.push('贴在一起'); matched = true;
      } else if (/^(前排|靠前|站前面|front)$/.test(lower)) {
        persist.zFront = 1; labels.push('靠前'); matched = true;
      } else if (/^(后排|靠后|站后面|back)$/.test(lower)) {
        persist.zFront = -1; labels.push('靠后'); matched = true;
      } else if (/^(最左|走到最左|移到最左|跑去最左|farleft)$/.test(lower)) {
        persist.slot = 'farleft'; labels.push('最左'); matched = true;
      } else if (/^(左|左侧|左边|移左|走到左|走到左边|移到左|跑去左|left)$/.test(lower)) {
        persist.slot = 'left'; labels.push('左'); matched = true;
      } else if (/^(中|中间|居中|正中|移中|走到中|走到中间|移到中|跑去中|center|mid)$/.test(lower)) {
        persist.slot = 'center'; labels.push('中'); matched = true;
      } else if (/^(右|右侧|右边|移右|走到右|走到右边|移到右|跑去右|right)$/.test(lower)) {
        persist.slot = 'right'; labels.push('右'); matched = true;
      } else if (/^(最右|走到最右|移到最右|跑去最右|farright)$/.test(lower)) {
        persist.slot = 'farright'; labels.push('最右'); matched = true;
      } else if (/^(特写|大特写|closeup)$/.test(lower)) {
        persist.scaleMul = 1.15; labels.push('特写'); matched = true;
      } else if (/^(靠近|拉近|放大|近景|zoomin|near|closer)$/.test(lower)) {
        persist.scaleMul = 1.07; labels.push('靠近'); matched = true;
      } else if (/^(拉远|退后|缩小|远景|zoomout|far)$/.test(lower)) {
        persist.scaleMul = 0.90; labels.push('拉远'); matched = true;
      } else if (/^(正常大小|原大小|normal)$/.test(lower)) {
        persist.scaleMul = 1.0; labels.push('原尺寸'); matched = true;
      } else if (/^(左移)$/.test(lower)) {
        persist.dx = -90; labels.push('左移'); matched = true;
      } else if (/^(右移)$/.test(lower)) {
        persist.dx = 90; labels.push('右移'); matched = true;
      } else if (/^(上移)$/.test(lower)) {
        persist.dy = -65; labels.push('上移'); matched = true;
      } else if (/^(下移)$/.test(lower)) {
        persist.dy = 65; labels.push('下移'); matched = true;
      } else if (/^(反转|水平反转|翻转|镜像|转身|转过身|回头|背身|朝左|向左看|flip|mirror)$/.test(lower)) {
        persist.flipX = true; labels.push('反转'); matched = true;
      } else if (/^(取消反转|取消翻转|正面|正面向|转回|朝右|向右看|unflip)$/.test(lower)) {
        persist.flipX = false; labels.push('取消反转'); matched = true;
      } else if (/^(歪头|右倾|倾斜|tilt|tiltright)$/.test(lower)) {
        persist.rotDeg = 7; labels.push('歪头'); matched = true;
      } else if (/^(左倾|tiltleft)$/.test(lower)) {
        persist.rotDeg = -7; labels.push('左倾'); matched = true;
      } else if (/^(摆正|正身|straight)$/.test(lower)) {
        persist.rotDeg = 0; labels.push('摆正'); matched = true;
      } else if (/^(半透明|虚化|隐约|ghost)$/.test(lower)) {
        persist.alpha = 0.48; labels.push('半透明'); matched = true;
      } else if (/^(显形|不透明|实体|opaque)$/.test(lower)) {
        persist.alpha = 1.0; labels.push('显形'); matched = true;
      } else if (/^(进场|登场|滑入|出现|enter|slidein|show)$/.test(lower)) {
        persist.hidden = false; oneshot.anim = 'enter'; labels.push('进场'); matched = true;
      } else if (/^(退场|离场|离开|消失|隐藏|exit|leave|hide)$/.test(lower)) {
        persist.hidden = true; oneshot.anim = 'exit'; labels.push('退场'); matched = true;
      } else if (/^(跳一下|跳跃|开心跳|弹跳|jump|bounce)$/.test(lower)) {
        oneshot.anim = 'jump'; labels.push('跳一下'); matched = true;
      } else if (/^(颤抖|发抖|抖动|摇晃|shake|tremble)$/.test(lower)) {
        oneshot.anim = 'shake'; labels.push('颤抖'); matched = true;
      } else if (/^(震动)$/.test(lower)) {
        oneshot.anim = 'shake'; labels.push('震动'); matched = true;
      } else if (/^(点头|肯定|nod)$/.test(lower)) {
        oneshot.anim = 'nod'; labels.push('点头'); matched = true;
      } else if (/^(摇头|摆头|否认|shakehead)$/.test(lower)) {
        oneshot.anim = 'shakehead'; labels.push('摇头'); matched = true;
      } else if (/^(前倾|凑近|压近|lean)$/.test(lower)) {
        oneshot.anim = 'lean'; labels.push('前倾'); matched = true;
      } else if (/^(后仰|吓一跳|退一步|一惊|recoil|startle)$/.test(lower)) {
        oneshot.anim = 'recoil'; labels.push('后仰'); matched = true;
      } else if (/^(轻晃|摇摆|晃动|sway)$/.test(lower)) {
        oneshot.anim = 'sway'; labels.push('轻晃'); matched = true;
      } else if (/^(闪白|闪烁|高光|flash)$/.test(lower)) {
        oneshot.anim = 'flash'; labels.push('闪烁'); matched = true;
      } else if (/^(翻面|转身切绘|纸片翻面|flip3d|cardflip)$/.test(lower)) {
        oneshot.anim = 'flip'; labels.push('翻面'); matched = true;
      } else if (/^(弹起|立牌|翻起|popup|standup)$/.test(lower)) {
        persist.hidden = false; oneshot.anim = 'popup'; labels.push('弹起'); matched = true;
      } else if (/^(倒下|拍倒|倒平|popdown|fallflat)$/.test(lower)) {
        persist.hidden = true; oneshot.anim = 'popdown'; labels.push('倒下'); matched = true;
      } else if (/^(反驳|异议|斜切|论破|cutin)$/.test(lower)) {
        oneshot.anim = 'cutin'; labels.push('反驳'); matched = true;
      } else if (/^(走路|迈步|走过去|走近|踱步|walk)$/.test(lower)) {
        oneshot.anim = 'walk'; labels.push('走位'); matched = true;
      } else if (/^(跑过来|奔跑|冲过去|冲刺|急步|小跑|dash|run)$/.test(lower)) {
        oneshot.anim = 'dash'; labels.push('冲刺'); matched = true;
      } else if (/^(闪避|躲开|侧闪|溜走|避开|dodge)$/.test(lower)) {
        oneshot.anim = 'dodge'; labels.push('闪避'); matched = true;
      } else if (/^(猛扑|扑过来|贴贴|扑上|pounce)$/.test(lower)) {
        oneshot.anim = 'pounce'; labels.push('猛扑'); matched = true;
      } else if (/^(冒感叹号|惊叹|叹号|fx_bang)$/.test(lower)) {
        oneshot.anim = 'fx_bang'; labels.push('!'); matched = true;
      } else if (/^(冒问号|疑惑气泡|问号|fx_quest)$/.test(lower)) {
        oneshot.anim = 'fx_quest'; labels.push('?'); matched = true;
      } else if (/^(冒爱心|心动气泡|爱心|fx_heart)$/.test(lower)) {
        oneshot.anim = 'fx_heart'; labels.push('♥'); matched = true;
      } else if (/^(冒音符|开心气泡|音符|fx_note)$/.test(lower)) {
        oneshot.anim = 'fx_note'; labels.push('♪'); matched = true;
      } else if (/^(冒青筋|怒气气泡|青筋|fx_anger)$/.test(lower)) {
        oneshot.anim = 'fx_anger'; labels.push('💢'); matched = true;
      } else if (/^(冒汗|流汗|汗滴|fx_sweat)$/.test(lower)) {
        oneshot.anim = 'fx_sweat'; labels.push('💧'); matched = true;
      } else if (/^(文字震动|字震|大喊|怒吼|textshake)$/.test(lower)) {
        oneshot.textFx = 'shake'; labels.push('字震'); matched = true;
      } else if (/^(文字放大|字大|重击|宣言|textimpact)$/.test(lower)) {
        oneshot.textFx = 'impact'; labels.push('重击'); matched = true;
      } else if (/^(文字发抖|字抖|颤声|texttremble)$/.test(lower)) {
        oneshot.textFx = 'tremble'; labels.push('字抖'); matched = true;
      } else if (/^(文字弹跳|字跳|textbounce)$/.test(lower)) {
        oneshot.textFx = 'bounce'; labels.push('字跳'); matched = true;
      }
    }

    return { persist, oneshot, labels, matched };
  }

  function parseStandaloneCueLine(line) {
    // 形式一：[L2D: 角色A | 靠近 | 翻转] / 【L2D：全员 | 复位】 / {L2D: 角色B | 退场}
    const bracketMatch = line.match(/^[\[【\{]\s*L2D\s*[:：|｜\s]\s*([\s\S]+?)\s*[\]】\}]$/i);
    if (bracketMatch) {
      const parts = bracketMatch[1].split(/[|｜,，;；]+/).map(s => s.trim()).filter(Boolean);
      if (parts.length >= 2) {
        const target = parts[0];
        const parsed = parseTransformTokens(parts.slice(1));
        if (parsed.matched) {
          return { target, ...parsed };
        }
      }
    }

    // 形式二：<L2D 角色="角色A" 站位="中" 缩放="1.3" 动画="跳一下" />
    const tagMatch = line.match(/^<L2D\b([\s\S]*?)\/?\s*>$/i);
    if (tagMatch) {
      const attrBody = tagMatch[1] || '';
      const tokens = [];
      let target = '';
      const attrRe = /([a-zA-Z\u4e00-\u9fa5_]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?/g;
      let am;
      while ((am = attrRe.exec(attrBody)) !== null) {
        const k = am[1];
        const v = am[2] ?? am[3] ?? am[4];
        if (/^(角色|人物|对象|目标|char|character|target|name)$/i.test(k) && v) {
          target = v.trim();
        } else if (v != null) {
          tokens.push(k + '=' + v.trim());
        } else {
          tokens.push(k);
        }
      }
      if (target && tokens.length > 0) {
        const parsed = parseTransformTokens(tokens);
        if (parsed.matched) {
          return { target, ...parsed };
        }
      }
    }
    // 形式三：纯舞台切换短标 {角色(默认|换装:蓝白校服)} 或 [角色|换装=日常常服]（无对白正文）
    const shortCueMatch = line.match(/^(?:\{([^}()（）]+?)[（(]([^)）]+)[)）]\}|\[([^\]|]+?)\|([^\]]+)\])$/);
    if (shortCueMatch) {
      const target = (shortCueMatch[1] || shortCueMatch[3] || '').trim();
      const metaRaw = (shortCueMatch[2] || shortCueMatch[4] || '').trim();
      if (target && metaRaw) {
        const parts = metaRaw.split(/[|｜,，;；]+/).map(s => s.trim()).filter(Boolean);
        const startIdx = (parts.length > 1 && resolveEmoEntry(parts[0], true) && !parseTransformTokens([parts[0]]).matched) ? 1 : 0;
        const parsed = parseTransformTokens(parts.slice(startIdx));
        if (parsed.matched) {
          return { target, ...parsed };
        }
      }
    }
    return null;
  }

  function formatCueSummary(cues) {
    return (cues || [])
      .map(c => c.target + '：' + (c.labels && c.labels.length ? c.labels.join(' · ') : '变换'))
      .join(' / ');
  }

  function parseTheaterData(rawText) {
    const cleaned = resolveMacros(String(rawText || ''))
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>\s*<p[^>]*>/gi, '\n')
      .replace(/<\/?p[^>]*>/gi, '')
      .replace(/\r\n/g, '\n');

    const lines = cleaned.split('\n').map(s => s.trim()).filter(Boolean);
    const displayItems = [];
    const playItems = [];
    const castSet = new Set();
    let pendingCues = [];
    let pendingPluginCues = [];

    const tagRe = /^(?:\{([^}()（）]+?)(?:[（(]([^)）]+)[)）])?\}|\[([^\]|]+?)(?:\|([^\]]+))?\])\s*([\s\S]*)$/;

    for (const line of lines) {
      // 插件指令优先判定（已排除 L2D），防止 [FX: screen | shake] / [CG: opening | enter] 被形式三 L2D 规则误劫持为角色名
      const pluginCue = pluginRegistry.parsePluginCueLine(line);
      if (pluginCue) {
        pendingPluginCues.push(pluginCue);
        continue;
      }

      const cue = parseStandaloneCueLine(line);
      if (cue) {
        if (!isCameraTarget(cue.target) && !isAllTarget(cue.target)) {
          castSet.add(cue.target);
        }
        pendingCues.push(cue);
        displayItems.push({ type: 'cue', cue });
        continue;
      }

      const m = line.match(tagRe);
      if (m) {
        const speaker = (m[1] || m[3] || '').trim();
        const metaRaw = (m[2] || m[4] || '').trim();
        const text = (m[5] || '').trim();
        if (speaker && text) {
          let emotion = '默认';
          let emotionExplicit = false;
          const lineCues = pendingCues.slice();
          pendingCues = [];
          const linePluginCues = pendingPluginCues.slice();
          pendingPluginCues = [];
          let inlineLabels = [];

          if (metaRaw) {
            const parts = metaRaw.split(/[|｜,，;；]+/).map(s => s.trim()).filter(Boolean);
            if (parts.length > 0) {
              const firstIsEmo = Boolean(resolveEmoEntry(parts[0], true));
              const firstTest = parseTransformTokens([parts[0]]);
              let transformParts;
              if (firstIsEmo || (!firstTest.matched && !/[=:：]/.test(parts[0]))) {
                emotion = parts[0];
                emotionExplicit = true;
                transformParts = parts.slice(1);
              } else {
                transformParts = parts;
              }
              if (transformParts.length > 0) {
                const parsed = parseTransformTokens(transformParts);
                if (parsed.matched) {
                  lineCues.push({ target: speaker, ...parsed });
                  inlineLabels = parsed.labels;
                }
              }
            }
          }

          castSet.add(speaker);
          const item = {
            type: 'dialogue',
            speaker,
            emotion,
            emotionExplicit,
            text,
            cues: lineCues,
            pluginCues: linePluginCues,
            inlineLabels
          };
          displayItems.push(item);
          playItems.push(item);
          continue;
        }
      }

      const narrItem = {
        type: 'narration',
        speaker: '',
        emotion: '',
        text: line,
        cues: pendingCues.slice(),
        pluginCues: pendingPluginCues.slice(),
        inlineLabels: []
      };
      pendingCues = [];
      pendingPluginCues = [];
      displayItems.push(narrItem);
      playItems.push(narrItem);
    }

    if (pendingCues.length > 0 || pendingPluginCues.length > 0) {
      playItems.push({
        type: 'stage',
        speaker: '',
        emotion: '',
        text: pendingCues.length > 0 ? ('【舞台演出】' + formatCueSummary(pendingCues)) : '【扩展演出】',
        cues: pendingCues.slice(),
        pluginCues: pendingPluginCues.slice(),
        inlineLabels: []
      });
    }

    // 通用场景自动换装引擎（完全由 ADAPTER.autoOutfitRules 驱动，同时支持 pattern/midPattern 正则与 keywords/midKeywords 关键词数组）
    const detectAutoSceneOutfit = (sampleText, isMidTransition) => {
      const s = String(sampleText || '');
      if (!s) return '';
      const rules = Array.isArray(ADAPTER.autoOutfitRules) ? ADAPTER.autoOutfitRules : [];
      for (let i = 0; i < rules.length; i++) {
        const rule = rules[i];
        if (!rule || !rule.outfit) continue;
        if (isMidTransition && rule.openOnly) continue;
        if (!isMidTransition && rule.midOnly) continue;
        const rawPat = (isMidTransition && rule.midPattern) ? rule.midPattern : rule.pattern;
        if (rawPat) {
          let re = null;
          if (rawPat instanceof RegExp) re = rawPat;
          else if (typeof rawPat === 'string') {
            try { re = new RegExp(rawPat); } catch (_) { re = null; }
          }
          if (re && re.test(s)) return String(rule.outfit);
        }
        const kwList = (isMidTransition && Array.isArray(rule.midKeywords)) ? rule.midKeywords : rule.keywords;
        if (Array.isArray(kwList) && kwList.some(k => k && s.includes(String(k)))) {
          return String(rule.outfit);
        }
      }
      return '';
    };
    const resolveOutfitForScene = (preset, baseOutfit, isAdultForm) => {
      const outfits = (preset && preset.outfits) || {};
      if (!baseOutfit) return '';
      if (isAdultForm && outfits['成年' + baseOutfit]) return '成年' + baseOutfit;
      if (!isAdultForm && outfits['少年' + baseOutfit]) return '少年' + baseOutfit;
      if (outfits[baseOutfit]) return baseOutfit;
      return '';
    };

    // ==================== 表情状态缓存 + 亲密脸红 ====================
    // 规则一（表情缓存）：某角色一旦出现情绪，就一直保持到下一次变更。
    //   台词自带情绪 → 该角色情绪改写并常驻；台词没写情绪 → 沿用上一次缓存，
    //   不再让静态立绘回落成「默认」。旁白/舞台指令不会打断已缓存的情绪。
    // 规则二（亲密脸红）：旁白或台词出现拥抱、贴近、揽肩、十指相扣、亲吻等亲密互动时，
    //   把被点名的在场角色（双人场则两位都算）情绪染成「害羞」，直到下一次情绪变更。
    const INTIMATE_TEXT_RE = /(抱进怀里|紧紧抱住|搂进怀|揽进怀|一把搂住|揽住[^。，,]{0,4}肩|拥入怀|抱住|拥抱|相拥|贴[^。，,]{0,4}(脸|颊|耳|额头)|十指相扣|牵住[^。，,]{0,4}手|牵起[^。，,]{0,4}手|亲了[^。，,]{0,3}(下|口|脸|唇)|吻上|亲吻|蹭[^。，,]{0,4}(脸|肩|颈)|靠[^。，,]{0,4}(肩|胸|额头)|耳根[^。，,]{0,3}(热|烫|红)|脸红|脸颊[^。，,]{0,3}(红|烫)|心跳(加快|漏跳|乱))/;
    const INTIMATE_RELEASE_RE = /(松开|放开|退开|拉开距离|各自站好|别过脸|跑开|逃开)/;
    const sceneCastNames = Array.from(castSet);
    const emotionCache = new Map();
    const blushHold = new Map();
    const pickMentionedCast = (text) => {
      const s = String(text || '');
      if (!s) return [];
      return sceneCastNames.filter((n) => {
        if (n === '主角') return /(你|主角)/.test(s);
        return s.includes(n) || (n.length > 2 && s.includes(n.slice(-2)));
      });
    };
    for (let i = 0; i < playItems.length; i++) {
      const it = playItems[i];
      if (!it) continue;
      const speaker = it.type === 'dialogue' ? it.speaker : '';
      if (it.type === 'narration' && it.text) {
        if (INTIMATE_TEXT_RE.test(it.text)) {
          const named = pickMentionedCast(it.text);
          const targets = named.length > 0 ? named : (sceneCastNames.length <= 2 ? sceneCastNames.slice() : []);
          targets.forEach((n) => blushHold.set(n, true));
        } else if (INTIMATE_RELEASE_RE.test(it.text)) {
          blushHold.clear();
        }
      } else if (speaker && it.text && INTIMATE_TEXT_RE.test(it.text)) {
        const named = pickMentionedCast(it.text);
        named.filter((n) => n !== speaker).forEach((n) => blushHold.set(n, true));
      }

      if (!speaker) continue;
      let resolvedEmo;
      if (it.emotionExplicit) {
        resolvedEmo = it.emotion || '默认';
        blushHold.delete(speaker);
      } else if (blushHold.get(speaker)) {
        resolvedEmo = '害羞';
      } else {
        resolvedEmo = emotionCache.get(speaker) || '默认';
      }
      emotionCache.set(speaker, resolvedEmo);
      it.emotion = resolvedEmo;
      it.emotionHeld = !it.emotionExplicit;
      // 把常驻情绪写进舞台指令，供 computeStageStateAt 逐句累积，非发言时立绘也不回落到默认
      if (!Array.isArray(it.cues)) it.cues = [];
      it.cues.push({
        auto: true,
        target: speaker,
        persist: { emotion: resolvedEmo },
        labels: []
      });
    }

    if (playItems.length > 0 && castSet.size > 0) {
      const getCueOutfit = (c) => (c && (c.outfit || (c.persist && c.persist.outfit))) || '';
      const firstExplicitOutfit = new Set();
      const activeForm = new Map();
      let openSampleText = '';
      for (let i = 0; i < playItems.length; i++) {
        const it = playItems[i];
        if (it && Array.isArray(it.cues)) {
          for (let j = 0; j < it.cues.length; j++) {
            const c = it.cues[j];
            const co = getCueOutfit(c);
            if (co && c && c.target) {
              firstExplicitOutfit.add(c.target);
              if (/成年|原貌/.test(co)) activeForm.set(c.target, 'adult');
              else if (/少年|返童/.test(co)) activeForm.set(c.target, 'youth');
            }
          }
        }
        if (it && it.text) openSampleText += ' ' + String(it.text);
        if (it && it.speaker) break; // 只检查开场第一句对白及之前的旁白/指令
      }
      const openOutfit = detectAutoSceneOutfit(openSampleText);
      const openAutoCues = [];
      const autoDressedTargets = new Set();
      if (openOutfit) {
        castSet.forEach((name) => {
          if (firstExplicitOutfit.has(name)) return;
          const preset = getCharPreset(name);
          const resolved = resolveOutfitForScene(preset, openOutfit, activeForm.get(name) === 'adult');
          if (resolved) {
            autoDressedTargets.add(name);
            openAutoCues.push({ auto: true, target: name, outfit: resolved, persist: { outfit: resolved }, labels: ['换装:' + resolved] });
          }
        });
      }
      if (openAutoCues.length > 0) {
        if (!Array.isArray(playItems[0].cues)) playItems[0].cues = [];
        playItems[0].cues = openAutoCues.concat(playItems[0].cues);
      }

      // 场景中段转场自动换装（如从温泉转场到月牙湾沙滩；无对应换装的神明自动退回默认服饰）
      let prevSceneOutfit = openOutfit;
      const trackForm = new Map();
      for (let i = 0; i < playItems.length; i++) {
        const it = playItems[i];
        const explicitTargetsAtBeat = new Set();
        const explicitMoveTargets = new Set();
        if (it && Array.isArray(it.cues)) {
          for (let j = 0; j < it.cues.length; j++) {
            const c = it.cues[j];
            const co = getCueOutfit(c);
            if (co && c && c.target) {
              explicitTargetsAtBeat.add(c.target);
              if (/成年|原貌/.test(co)) trackForm.set(c.target, 'adult');
              else if (/少年|返童/.test(co)) trackForm.set(c.target, 'youth');
            }
            if (c && c.target && c.persist && (c.persist.cluster !== undefined || c.persist.dx !== undefined || c.persist.slot !== undefined)) {
              explicitMoveTargets.add(c.target);
            }
          }
        }
        if (i > 0 && it && it.type === 'narration') {
          const beatOutfit = detectAutoSceneOutfit(it.text, true);
          if (beatOutfit && beatOutfit !== prevSceneOutfit) {
            prevSceneOutfit = beatOutfit;
            const nextIt = playItems[i + 1];
            const nextExplicit = new Set();
            if (nextIt && Array.isArray(nextIt.cues)) {
              nextIt.cues.forEach(c => { if (getCueOutfit(c) && c.target) nextExplicit.add(c.target); });
            }
            const midAutoCues = [];
            castSet.forEach((name) => {
              if (explicitTargetsAtBeat.has(name) || nextExplicit.has(name)) return;
              const preset = getCharPreset(name);
              const resolved = resolveOutfitForScene(preset, beatOutfit, trackForm.get(name) === 'adult');
              if (resolved) {
                autoDressedTargets.add(name);
                midAutoCues.push({ auto: true, target: name, outfit: resolved, persist: { outfit: resolved }, labels: ['换装:' + resolved] });
              } else if (autoDressedTargets.has(name)) {
                autoDressedTargets.delete(name);
                midAutoCues.push({ auto: true, target: name, outfit: '默认', persist: { outfit: '默认' }, labels: ['换装:默认'] });
              }
            });
            if (midAutoCues.length > 0) {
              it.cues = (Array.isArray(it.cues) ? it.cues : []).concat(midAutoCues);
            }
          }
        }
        // 自然交互演出辅助：当旁白描写拥抱/贴近/揽肩等身体互动且无手动位置指令时，自动靠拢交叠
        if (it && it.type === 'narration' && it.text) {
          const isHugText = /(抱进怀里|紧紧抱住|扑进.*怀|一把搂住|揽住.*肩|拥入怀|相拥|贴在.*身旁)/.test(it.text);
          const isApartText = /(松开|放开|退开一步|退后几步|拉开距离|各自站好)/.test(it.text);
          if (isHugText || isApartText) {
            const mentioned = Array.from(castSet).filter(n => n === '主角' ? /(你|主角)/.test(it.text) : (it.text.includes(n) || (n.length > 2 && it.text.includes(n.slice(-2)))));
            const targets = mentioned.length > 0 ? mentioned : (castSet.size <= 2 ? Array.from(castSet) : []);
            targets.forEach((name) => {
              if (explicitMoveTargets.has(name)) return;
              if (!Array.isArray(it.cues)) it.cues = [];
              it.cues.push({
                auto: true,
                target: name,
                persist: isHugText ? { cluster: 'hug', allowOverlap: true } : { cluster: '', allowOverlap: false, dx: 0 },
                labels: [isHugText ? '贴近交叠' : '分开']
              });
            });
          }
        }
      }
    }

    return {
      displayItems,
      scriptLines: playItems,
      castNames: Array.from(castSet)
    };
  }

  let rawTheaterInput = '';
  let displayLines = [];
  let scriptLines = [];
  let castNames = [];

  if (isPortalMode) {
    scriptLines = Array.isArray(portalBootData?.scriptLines) ? portalBootData.scriptLines : [];
    castNames = Array.isArray(portalBootData?.castNames) ? portalBootData.castNames : [];
  } else {
    rawTheaterInput = document.getElementById('wsTheaterRaw')?.value || '';
    // 兼容可选原始消息无损读取
    try {
      const getMsgsFn = typeof getChatMessages === 'function' ? getChatMessages : hostWindow().getChatMessages;
      if (typeof getMsgsFn === 'function' && typeof getCurrentMessageId === 'function') {
        const msgs = getMsgsFn(getCurrentMessageId());
        const rawMsg = Array.isArray(msgs) && msgs[0] && typeof msgs[0].message === 'string' ? msgs[0].message : '';
        if (rawMsg) {
          const re = /<Theater[^>]*>([\s\S]*?)<\/Theater>/gi;
          const matches = [];
          let m;
          while ((m = re.exec(rawMsg)) !== null) {
            matches.push(m[1] || '');
          }
          if (matches.length === 1 && matches[0]) {
            rawTheaterInput = matches[0];
          } else if (matches.length > 1) {
            const normAll = t => String(t || '').replace(/\s+/g, '');
            const normDlg = t => String(t || '').replace(/\[L2D:[^\]]*\]/gi, '').replace(/\s+/g, '');
            const targetAll = normAll(rawTheaterInput);
            const targetDlg = normDlg(rawTheaterInput);
            let hit = matches.find(x => normAll(x) === targetAll);
            if (!hit && targetDlg.length >= 6) {
              hit = matches.find(x => normDlg(x) === targetDlg);
            }
            if (!hit) {
              try {
                const frame = window.frameElement;
                const mes = frame && frame.closest ? frame.closest('.mes') : null;
                if (mes) {
                  const theaterFrames = Array.from(mes.querySelectorAll('iframe')).filter(f => {
                    try { return Boolean(f.contentDocument && f.contentDocument.getElementById('wsTheaterRaw')); } catch (_) { return false; }
                  });
                  const idx = theaterFrames.indexOf(frame);
                  if (idx >= 0 && matches[idx]) hit = matches[idx];
                }
              } catch (_) {}
            }
            if (hit) rawTheaterInput = hit;
          }
        }
      }
    } catch (_) {}

    let parsedData;
    try {
      parsedData = parseTheaterData(rawTheaterInput);
    } catch (parseErr) {
      parsedData = {
        displayItems: [{ type: 'narration', text: '（小剧场剧本解析异常：' + String(parseErr && parseErr.message || parseErr) + '）' }],
        scriptLines: [],
        castNames: []
      };
    }
    displayLines = parsedData.displayItems;
    scriptLines = parsedData.scriptLines;
    castNames = parsedData.castNames;
  }

  /**
   * 取某角色在某一幕的有效情绪：发言者用本句情绪，其余角色用舞台状态里缓存的情绪。
   * 缓存只在下一次显式情绪或复位时被覆盖，因此非发言角色的表情不会被拉回「默认」。
   */
  function resolveActorEmotion(name, stageState, speakingEmotion, isSpeaking) {
    if (isSpeaking) return speakingEmotion || '默认';
    const tr = stageState && stageState.actors ? stageState.actors[name] : null;
    const cached = tr && tr.emotion ? String(tr.emotion).trim() : '';
    return cached || '默认';
  }

  function createDefaultActorTransform() {
    return {
      slot: null,
      slotOrder: 0,
      scaleMul: 1.0,
      dx: 0,
      dy: 0,
      rotDeg: 0,
      flipX: false,
      alpha: 1.0,
      hidden: false,
      _unentered: false,
      cluster: '',
      allowOverlap: false,
      zFront: 0,
      xRatioOverride: null,
      modelUrl: '',
      customExp: '',
      emotion: '',
      outfit: ''
    };
  }

  function applyPersistToActor(st, persist, orderTick) {
    if (!persist) return;
    if (persist.reset) {
      Object.assign(st, createDefaultActorTransform());
    }
    if (persist.slot !== undefined) {
      st.slot = persist.slot;
      st.slotOrder = orderTick || 0;
    }
    if (persist.scaleMul !== undefined) st.scaleMul = persist.scaleMul;
    if (persist.dx !== undefined) st.dx = persist.dx;
    if (persist.dy !== undefined) st.dy = persist.dy;
    if (persist.rotDeg !== undefined) st.rotDeg = persist.rotDeg;
    if (persist.flipX !== undefined) st.flipX = persist.flipX;
    if (persist.outfit !== undefined) st.outfit = persist.outfit;
    if (persist.alpha !== undefined) st.alpha = persist.alpha;
    if (persist.hidden !== undefined) {
      st.hidden = persist.hidden;
      if (!persist.hidden) st._unentered = false;
    }
    if (persist.cluster !== undefined) st.cluster = persist.cluster;
    if (persist.allowOverlap !== undefined) st.allowOverlap = persist.allowOverlap;
    if (persist.zFront !== undefined) st.zFront = persist.zFront;
    if (persist.modelUrl !== undefined) st.modelUrl = persist.modelUrl;
    if (persist.customExp !== undefined) st.customExp = persist.customExp;
    // 表情状态缓存：情绪一旦写入就常驻，直到该角色下一次变更或被复位
    if (persist.emotion !== undefined) st.emotion = persist.emotion || '';
  }

  function computeStageStateAt(lineIdx) {
    const firstAppearIdx = {};
    for (let i = 0; i < scriptLines.length; i++) {
      const sl = scriptLines[i];
      if (!sl) continue;
      if (sl.type === 'dialogue' && sl.speaker && firstAppearIdx[sl.speaker] == null) {
        firstAppearIdx[sl.speaker] = i;
      }
      if (Array.isArray(sl.cues)) {
        for (const c of sl.cues) {
          if (!c || c.auto || !c.target || isCameraTarget(c.target) || isAllTarget(c.target)) continue;
          if (c.persist && c.persist.hidden === true) continue;
          if (firstAppearIdx[c.target] == null) firstAppearIdx[c.target] = i;
        }
      }
    }

    const actors = {};
    const maxI = Math.min(Math.max(0, lineIdx), scriptLines.length - 1);
    castNames.forEach(n => {
      const tr = createDefaultActorTransform();
      if (firstAppearIdx[n] == null || firstAppearIdx[n] > maxI) {
        tr.hidden = true;
        tr._unentered = true;
      }
      actors[n] = tr;
    });
    const camera = { zoom: 1.0 };
    const stepAnims = {};
    const stepMotions = {};
    const cameraAnims = [];
    const actorOrder = castNames.slice();
    let huddle = false;
    let stepTextFx = '';
    let orderTick = 1;

    for (let i = 0; i <= maxI; i++) {
      const cues = scriptLines[i]?.cues || [];
      for (const cue of cues) {
        orderTick++;
        if (isCameraTarget(cue.target)) {
          if (cue.persist?.reset) camera.zoom = 1.0;
          if (cue.persist?.scaleMul !== undefined) camera.zoom = clampNum(cue.persist.scaleMul, 0.88, 1.24);
          if (i === maxI && cue.oneshot?.anim) cameraAnims.push(cue.oneshot.anim);
          if (i === maxI && cue.oneshot?.textFx) stepTextFx = cue.oneshot.textFx;
          continue;
        }
        if (cue.persist?.huddle === true) huddle = true;
        else if (cue.persist?.huddle === false && (isAllTarget(cue.target) || huddle)) huddle = false;
        if (cue.persist?.reset && isAllTarget(cue.target)) huddle = false;

        const targets = isAllTarget(cue.target) ? castNames : [cue.target];
        for (const name of targets) {
          if (!actors[name]) actors[name] = createDefaultActorTransform();
          if (!actorOrder.includes(name)) actorOrder.push(name);
          applyPersistToActor(actors[name], cue.persist, orderTick);
          if (!cue.auto && !(cue.persist && cue.persist.hidden)) {
            actors[name]._unentered = false;
            if (cue.persist?.hidden === undefined && firstAppearIdx[name] != null && firstAppearIdx[name] <= maxI) {
              actors[name].hidden = false;
            }
          }
          // 角色之间真实位次互换（换位=角色B）
          if (cue.oneshot?.swapWith) {
            const partner = cue.oneshot.swapWith;
            if (!actorOrder.includes(partner)) actorOrder.push(partner);
            const ia = actorOrder.indexOf(name);
            const ib = actorOrder.indexOf(partner);
            if (ia >= 0 && ib >= 0 && ia !== ib) {
              actorOrder[ia] = partner;
              actorOrder[ib] = name;
              const tmpSlot = actors[name]?.slot || null;
              if (actors[partner]) {
                actors[name].slot = actors[partner].slot || null;
                actors[partner].slot = tmpSlot;
              }
            }
          }
          // 移动到目标角色身旁邻位（靠到=角色B / 站到=角色B）
          if (cue.oneshot?.adjacentTo) {
            const targetB = cue.oneshot.adjacentTo;
            const ia = actorOrder.indexOf(name);
            const ib = actorOrder.indexOf(targetB);
            if (ia >= 0 && ib >= 0 && ia !== ib) {
              actorOrder.splice(ia, 1);
              const newIb = actorOrder.indexOf(targetB);
              actorOrder.splice(newIb + 1, 0, name);
            }
          }
          if (i === maxI) {
            if (cue.oneshot?.anim) stepAnims[name] = cue.oneshot.anim;
            if (cue.oneshot?.motion) stepMotions[name] = cue.oneshot.motion;
            if (cue.oneshot?.textFx) stepTextFx = cue.oneshot.textFx;
          }
        }
      }
    }

    // 智能防重叠与双人靠拢/交叠站位编排：
    // 未出场（_unentered）与已退场角色不占舞台槽位；带有并肩/贴近/交叠或显式 dx 的角色保留交叠站位
    // 不设定同屏人数上限，全员可参与舞台编排
    const stageCast = actorOrder.slice();
    const curLine = scriptLines[maxI];
    const curSpeaker = curLine && curLine.type === 'dialogue' ? curLine.speaker : '';
    const visibleNames = stageCast.filter(n => actors[n] && !actors[n].hidden);
    // 若同时有 >=3 位在场角色处于拥抱/并肩/贴近状态，自动进入群聚贴贴堆叠模式
    const clusteredCount = visibleNames.filter(n => actors[n].cluster === 'hug' || actors[n].cluster === 'side').length;
    if (clusteredCount >= 3) huddle = true;
    const slotOf = (name) => {
      const st = actors[name];
      if (st.slot) return st.slot;
      const idx = visibleNames.indexOf(name);
      if (visibleNames.length <= 1) return 'center';
      if (visibleNames.length === 2) return idx === 0 ? 'left' : 'right';
      return idx === 0 ? 'left' : (idx === 1 ? 'center' : 'right');
    };
    const priorityOrder = visibleNames.slice().sort((a, b) => {
      const oa = (actors[a].slotOrder || 0) + (a === curSpeaker ? 0.5 : 0);
      const ob = (actors[b].slotOrder || 0) + (b === curSpeaker ? 0.5 : 0);
      return ob - oa;
    });
    const usedSlots = new Set();
    const fallbackPool = ['left', 'right', 'center', 'farleft', 'farright'];
    for (const name of priorityOrder) {
      const st = actors[name];
      if (st.allowOverlap || st.cluster || (st.dx && Math.abs(st.dx) > 0)) {
        usedSlots.add(slotOf(name));
        continue;
      }
      const desired = slotOf(name);
      if (!usedSlots.has(desired)) {
        usedSlots.add(desired);
      } else {
        const free = fallbackPool.find(s => !usedSlots.has(s));
        if (free) {
          st.slot = free;
          usedSlots.add(free);
        }
      }
    }

    // 处理并肩 / 拥抱贴近交叠坐标：二人对戏可中心贴近拥抱，三人场也可两人贴近揽肩而另一人让侧
    const activeClusters = visibleNames.filter(n => actors[n].cluster === 'hug' || actors[n].cluster === 'side');
    if (activeClusters.length > 0 && visibleNames.length >= 2) {
      const ratioFor = (name, idx) => {
        const s = slotOf(name);
        return SLOT_RATIOS[s] != null ? SLOT_RATIOS[s] : (idx === 0 ? 0.36 : 0.64);
      };
      if (visibleNames.length === 2) {
        const mode = activeClusters.some(n => actors[n].cluster === 'hug') ? 'hug' : 'side';
        const sortedTwo = visibleNames.slice().sort((a, b) => ratioFor(a, visibleNames.indexOf(a)) - ratioFor(b, visibleNames.indexOf(b)));
        actors[sortedTwo[0]].xRatioOverride = mode === 'hug' ? 0.445 : 0.415;
        actors[sortedTwo[1]].xRatioOverride = mode === 'hug' ? 0.555 : 0.585;
      } else {
        const focusA = activeClusters[0];
        let partner = activeClusters[1];
        if (!partner) {
          // 寻找与 focusA 互动的目标（优先对话提及或另一非神明/主角，其次最近邻）
          const others = visibleNames.filter(n => n !== focusA);
          partner = others.find(n => n === '主角' || n === '你') || others[others.length - 1];
        }
        if (partner && partner !== focusA) {
          const mode = actors[focusA].cluster === 'hug' ? 'hug' : 'side';
          const ra = ratioFor(focusA, visibleNames.indexOf(focusA));
          const rb = ratioFor(partner, visibleNames.indexOf(partner));
          const leftOne = ra <= rb ? focusA : partner;
          const rightOne = ra <= rb ? partner : focusA;
          const bystander = visibleNames.find(n => n !== leftOne && n !== rightOne);
          const bsRatio = bystander ? ratioFor(bystander, visibleNames.indexOf(bystander)) : 0.14;
          const pairAnchor = bsRatio <= 0.5 ? 0.65 : 0.35;
          const halfGap = mode === 'hug' ? 0.055 : 0.085;
          actors[leftOne].xRatioOverride = pairAnchor - halfGap;
          actors[rightOne].xRatioOverride = pairAnchor + halfGap;
          if (bystander && actors[bystander].xRatioOverride == null) {
            actors[bystander].xRatioOverride = bsRatio <= 0.5 ? 0.22 : 0.78;
          }
        }
      }
    }

    return { actors, camera, stepAnims, stepMotions, cameraAnims, actorOrder, huddle, stepTextFx };
  }

  function isVideoUrl(url) {
    return /\.(webm|mp4|mov|ogg)(\?|#|$)/i.test(String(url || '').trim());
  }

  function getActiveAssetBase() {
    const raw = (userCfg && typeof userCfg.assetBaseUrl === 'string' && userCfg.assetBaseUrl.trim())
      ? userCfg.assetBaseUrl.trim()
      : (typeof ADAPTER.defaultAssetBaseUrl === 'string' ? ADAPTER.defaultAssetBaseUrl.trim() : '');
    return raw.replace(/\/+$/, '');
  }

  function resolveAssetUrl(rawUrl) {
    const u = String(rawUrl || '').trim();
    if (!u) return '';
    if (/^(data:|blob:)/i.test(u)) return u;
    // 精确匹配随卡片内嵌的已确认新版；不依赖尚未更新的远端镜像。
    const relativeKey = u.replace(/^\.\//, '');
    const embeddedVideo = (window.__WS_EMBEDDED_VIDEOS__ || {})[relativeKey];
    if (embeddedVideo) return embeddedVideo;
    const embeddedSprite = (window.__WS_EMBEDDED_SPRITES__ || {})[relativeKey];
    if (embeddedSprite) return embeddedSprite;
    if (/^(https?:|\/)/i.test(u)) return rewriteUrlHostIfSticky(encodeURI(u), hostWindow());
    const base = getActiveAssetBase();
    const joined = base ? (base + '/' + u.replace(/^\/+/, '')) : u;
    return rewriteUrlHostIfSticky(encodeURI(joined), hostWindow());
  }

  // ==================== 小剧场偏好设置 & 美术资源本地持久缓存（宿主共享 + CacheStorage / IndexedDB） ====================
  const THEATER_PREF_KEY = ADAPTER.prefKey || 'st_galgame_prefs_v1';
  const WS_CACHE_NAME = ADAPTER.cacheName || 'st-galgame-assets-v1';
  const WS_IDB_NAME = ADAPTER.idbName || 'st-galgame-assets-idb-v1';
  const WS_IDB_STORE = 'blobs';

  function getHostStoreScope() {
    const hw = hostWindow();
    try {
      if (hw && hw.document) return hw;
    } catch (_) {}
    return window;
  }

  function getSharedAssetStore() {
    const scope = getHostStoreScope();
    try {
      if (!scope.__WS_SHARED_ASSET_CACHE__) {
        scope.__WS_SHARED_ASSET_CACHE__ = {
          blobUrls: new Map(),
          inFlight: new Map(),
          preloadedUrls: new Set(),
          idbPromise: null
        };
      }
      return scope.__WS_SHARED_ASSET_CACHE__;
    } catch (_) {
      if (!window.__WS_LOCAL_ASSET_CACHE__) {
        window.__WS_LOCAL_ASSET_CACHE__ = {
          blobUrls: new Map(),
          inFlight: new Map(),
          preloadedUrls: new Set(),
          idbPromise: null
        };
      }
      return window.__WS_LOCAL_ASSET_CACHE__;
    }
  }

  const sharedAssetStore = getSharedAssetStore();
  const localAssetMap = sharedAssetStore.blobUrls; // 原始 URL -> 宿主级本地缓存 blob URL
  const preloadedUrls = sharedAssetStore.preloadedUrls; // 跨楼层/跨浮窗共享已预载清单

  function getPrefStorage() {
    const scope = getHostStoreScope();
    try { if (scope && scope.localStorage) return scope.localStorage; } catch (_) {}
    try { if (window.localStorage) return window.localStorage; } catch (_) {}
    return null;
  }

  function loadTheaterPrefs() {
    const prefs = {
      autoClose: true,
      localCache: true,
      drv3Mode: true,
      staticSpriteMode: false,
      typeSpeedMs: 36,
      autoDelayMs: 1650,
      defaultAutoPlay: false,
      preloadBeforePlay: true
    };
    try {
      const st = getPrefStorage();
      const raw = st ? st.getItem(THEATER_PREF_KEY) : '';
      if (raw) {
        const p = JSON.parse(raw);
        if (typeof p.autoClose === 'boolean') prefs.autoClose = p.autoClose;
        if (typeof p.localCache === 'boolean') prefs.localCache = p.localCache;
        if (typeof p.drv3Mode === 'boolean') prefs.drv3Mode = p.drv3Mode;
        if (typeof p.staticSpriteMode === 'boolean') prefs.staticSpriteMode = p.staticSpriteMode;
        if (typeof p.defaultAutoPlay === 'boolean') prefs.defaultAutoPlay = p.defaultAutoPlay;
        if (typeof p.preloadBeforePlay === 'boolean') prefs.preloadBeforePlay = p.preloadBeforePlay;
        if (Number.isFinite(Number(p.typeSpeedMs))) {
          prefs.typeSpeedMs = Math.max(10, Math.min(120, Math.round(Number(p.typeSpeedMs))));
        }
        if (Number.isFinite(Number(p.autoDelayMs))) {
          prefs.autoDelayMs = Math.max(500, Math.min(6000, Math.round(Number(p.autoDelayMs))));
        }
      }
    } catch (_) {}
    return prefs;
  }
  let theaterPrefs = loadTheaterPrefs();
  function isStaticSpriteOnly() {
    return Boolean(IS_IOS_WEBKIT || theaterPrefs.staticSpriteMode);
  }
  function disposeVideoEl(v) {
    if (!v) return;
    try { v.pause(); v.removeAttribute('src'); v.load(); } catch (_) {}
    try { v.remove(); } catch (_) {}
  }
  function isSlotHiddenForVideo(slot) {
    if (!slot) return true;
    if (slot.classList.contains('drv3-ring-far')) return true;
    if (slot.style && slot.style.opacity === '0') return true;
    if (window.innerWidth <= 680 && slot.classList.contains('drv3-ring-2')) return true;
    return false;
  }
  function syncAllStageVideosPlayback() {
    const spritesHost = document.getElementById('galSpritesHost');
    if (!spritesHost) return;
    const pageHidden = document.visibilityState === 'hidden' || Boolean(document.hidden);
    spritesHost.querySelectorAll('.gal-sprite-slot').forEach(slot => {
      const hidden = pageHidden || !stageActive || isSlotHiddenForVideo(slot);
      slot.querySelectorAll('video.gal-sprite-video:not(.is-incoming)').forEach(v => {
        if (hidden) {
          if (!v.paused) { try { v.pause(); } catch (_) {} }
        } else if (v.paused) {
          const p = v.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
      });
    });
  }
  function releaseAllStageVideos() {
    const spritesHost = document.getElementById('galSpritesHost');
    if (!spritesHost) return;
    spritesHost.querySelectorAll('video.gal-sprite-video').forEach(disposeVideoEl);
  }
  // 唯一统一的切后台 / 锁屏省电监听（同时覆盖 Portal 全屏、本地浮层与内联三态）
  const onPageVisibilityChange = () => {
    const pageHidden = document.visibilityState === 'hidden' || Boolean(document.hidden);
    if (pageHidden) {
      WsTheaterAudio.suspend();
    } else {
      WsTheaterAudio.resume();
    }
    syncAllStageVideosPlayback();
  };
  document.addEventListener('visibilitychange', onPageVisibilityChange);
  disposers.push(() => document.removeEventListener('visibilitychange', onPageVisibilityChange));
  function saveTheaterPrefs() {
    try {
      const st = getPrefStorage();
      if (st) st.setItem(THEATER_PREF_KEY, JSON.stringify(theaterPrefs));
    } catch (_) {}
    broadcastCrossFloor('configSync', { prefs: true });
  }

  function getCacheApi() {
    const scope = getHostStoreScope();
    try { if (scope && scope.caches) return scope.caches; } catch (_) {}
    try { if (typeof caches !== 'undefined') return caches; } catch (_) {}
    return null;
  }

  function openAssetIdb() {
    if (sharedAssetStore.idbPromise) return sharedAssetStore.idbPromise;
    const scope = getHostStoreScope();
    const idbFactory = (scope && scope.indexedDB) || (typeof indexedDB !== 'undefined' ? indexedDB : null);
    if (!idbFactory) return Promise.resolve(null);
    sharedAssetStore.idbPromise = new Promise((resolve) => {
      try {
        const req = idbFactory.open(WS_IDB_NAME, 1);
        req.onupgradeneeded = () => {
          try {
            const db = req.result;
            if (!db.objectStoreNames.contains(WS_IDB_STORE)) {
              db.createObjectStore(WS_IDB_STORE);
            }
          } catch (_) {}
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
    return sharedAssetStore.idbPromise;
  }

  async function readIdbBlob(url) {
    const db = await openAssetIdb();
    if (!db) return null;
    return await new Promise((resolve) => {
      try {
        const tx = db.transaction(WS_IDB_STORE, 'readonly');
        const req = tx.objectStore(WS_IDB_STORE).get(url);
        req.onsuccess = () => resolve(req.result instanceof Blob ? req.result : null);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
  }

  async function writeIdbBlob(url, blob) {
    if (!(blob instanceof Blob)) return;
    const db = await openAssetIdb();
    if (!db) return;
    await new Promise((resolve) => {
      try {
        const tx = db.transaction(WS_IDB_STORE, 'readwrite');
        tx.objectStore(WS_IDB_STORE).put(blob, url);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch (_) {
        resolve();
      }
    });
  }

  function createHostBlobUrl(blob) {
    const scope = getHostStoreScope();
    const urlApi = (scope && scope.URL) || URL;
    return urlApi.createObjectURL(blob);
  }

  async function ensureLocalAsset(url) {
    if (!theaterPrefs.localCache || !/^https?:/i.test(String(url || ''))) return '';
    if (localAssetMap.has(url)) return localAssetMap.get(url);
    if (sharedAssetStore.inFlight.has(url)) return sharedAssetStore.inFlight.get(url);

    const work = (async () => {
      try {
        let blob = null;
        const cacheApi = getCacheApi();
        let cache = null;
        if (cacheApi) {
          try {
            cache = await cacheApi.open(WS_CACHE_NAME);
            const cachedResp = await cache.match(url);
            if (cachedResp) blob = await cachedResp.blob();
          } catch (_) {
            cache = null;
          }
        }
        if (!blob) {
          blob = await readIdbBlob(url);
        }
        if (!blob) {
          const hw = hostWindow();
          const candidates = expandMirrorUrls(url, hw);
          let net = null;
          let hitUrl = url;
          for (const cand of candidates) {
            try {
              const resp = await fetchWithTimeout(cand, { mode: 'cors', credentials: 'omit' }, 4500);
              if (resp && resp.ok) {
                net = resp;
                hitUrl = cand;
                rememberStickyMirror(hw, cand);
                break;
              }
            } catch (_) {}
          }
          if (!net || !net.ok) return '';
          if (cache) {
            try { await cache.put(url, net.clone()); } catch (_) {}
          }
          blob = await net.blob();
          if (!cache) {
            writeIdbBlob(url, blob).catch(() => {});
          }
          void hitUrl;
        }
        if (!blob || !blob.size) return '';
        const bu = createHostBlobUrl(blob);
        localAssetMap.set(url, bu);
        return bu;
      } catch (_) {
        return '';
      } finally {
        sharedAssetStore.inFlight.delete(url);
      }
    })();

    sharedAssetStore.inFlight.set(url, work);
    return await Promise.race([work, new Promise((r) => setTimeout(() => r(''), 15000))]);
  }

  function clearLocalAssetCache() {
    try {
      const cacheApi = getCacheApi();
      if (cacheApi) cacheApi.delete(WS_CACHE_NAME);
    } catch (_) {}
    try {
      const scope = getHostStoreScope();
      const idbFactory = (scope && scope.indexedDB) || (typeof indexedDB !== 'undefined' ? indexedDB : null);
      if (idbFactory) idbFactory.deleteDatabase(WS_IDB_NAME);
      sharedAssetStore.idbPromise = null;
    } catch (_) {}
    const scope = getHostStoreScope();
    const urlApi = (scope && scope.URL) || URL;
    localAssetMap.forEach((bu) => { try { urlApi.revokeObjectURL(bu); } catch (_) {} });
    localAssetMap.clear();
    sharedAssetStore.inFlight.clear();
    preloadedUrls.clear();
  }

  // 统一把已缓存资源的 src 改写为本地 blob URL（覆盖所有 <img>/<video> 赋值点）
  (function installLocalSrcRewrite() {
    try {
      [[window.HTMLImageElement, 'src'], [window.HTMLMediaElement, 'src']].forEach(([Ctor, prop]) => {
        if (!Ctor) return;
        const desc = Object.getOwnPropertyDescriptor(Ctor.prototype, prop);
        if (!desc || !desc.set || desc.set.__wsLocalPatched) return;
        const newSet = function (v) {
          const key = typeof v === 'string' ? v : '';
          desc.set.call(this, (key && localAssetMap.get(key)) || v);
        };
        newSet.__wsLocalPatched = true;
        Object.defineProperty(Ctor.prototype, prop, { configurable: true, enumerable: desc.enumerable, get: desc.get, set: newSet });
      });
    } catch (_) {}
  })();

  // ==================== 服装与动态立绘分层预加载引擎 ====================
  const queuedPreloadUrls = new Set();
  const preloadedImgCache = new Map();
  const preloadedVideoPool = new Map();
  const preloadQueue = [];
  let preloadActiveCount = 0;
  const MAX_PRELOAD_CONCURRENCY = 3;
  const MAX_PRELOAD_VIDEO_POOL = 20;

  function enqueueMediaPreload(url, kind, highPriority) {
    const clean = String(url || '').trim();
    if (!clean || /^(data:|blob:)/i.test(clean)) return;
    if (preloadedUrls.has(clean) || queuedPreloadUrls.has(clean)) return;
    if (kind === 'video' && (isStaticSpriteOnly() || !isVideoUrl(clean))) return;
    queuedPreloadUrls.add(clean);
    const task = { url: clean, kind: kind || (isVideoUrl(clean) ? 'video' : 'img') };
    if (highPriority) preloadQueue.unshift(task);
    else preloadQueue.push(task);
    pumpPreloadQueue();
  }

  function runSinglePreload(task) {
    return ensureLocalAsset(task.url).then(() => runSinglePreloadRaw(task));
  }

  function runSinglePreloadRaw(task) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        queuedPreloadUrls.delete(task.url);
        if (ok) preloadedUrls.add(task.url);
        resolve(Boolean(ok));
      };
      const timer = setTimeout(() => done(false), task.kind === 'video' ? 10000 : 8000);

      if (task.kind === 'video') {
        // 视频已在 runSinglePreload -> ensureLocalAsset(task.url) 中缓存至 CacheStorage/IndexedDB/Blob，
        // 不再额外创建常驻 <video> 占满移动端硬件视频解码器！
        clearTimeout(timer);
        done(true);
        return;
      }

      try {
        const img = new Image();
        img.decoding = 'async';
        const finishOk = () => {
          clearTimeout(timer);
          if (typeof img.decode === 'function') {
            img.decode().catch(() => {}).finally(() => done(true));
          } else {
            done(true);
          }
        };
        const finishErr = () => { clearTimeout(timer); done(false); };
        img.addEventListener('load', finishOk, { once: true });
        img.addEventListener('error', finishErr, { once: true });
        img.src = task.url;
        if (preloadedImgCache.size >= 96) {
          const oldestImgKey = preloadedImgCache.keys().next().value;
          preloadedImgCache.delete(oldestImgKey);
        }
        preloadedImgCache.set(task.url, img);
      } catch (_) {
        clearTimeout(timer);
        done(false);
      }
    });
  }

  function pumpPreloadQueue() {
    while (preloadActiveCount < MAX_PRELOAD_CONCURRENCY && preloadQueue.length > 0) {
      const next = preloadQueue.shift();
      preloadActiveCount++;
      runSinglePreload(next).finally(() => {
        preloadActiveCount = Math.max(0, preloadActiveCount - 1);
        pumpPreloadQueue();
      });
    }
  }

  function clearPreloadPool() {
    preloadQueue.length = 0;
    queuedPreloadUrls.clear();
    preloadedVideoPool.forEach((v) => {
      try { v.removeAttribute('src'); v.load(); } catch (_) {}
    });
    preloadedVideoPool.clear();
    preloadedImgCache.clear();
  }

  function collectOutfitAssetsForBeat(lineIdx, options) {
    const opts = options || {};
    const staticOnly = Boolean(opts.staticOnly);
    const highPriority = Boolean(opts.highPriority);
    const outfitsOnly = Boolean(opts.outfitsOnly);
    if (!Array.isArray(scriptLines) || scriptLines.length === 0) return;
    const idx = Math.max(0, Math.min(scriptLines.length - 1, lineIdx));
    const st = computeStageStateAt(idx);
    const line = scriptLines[idx] || {};
    const speaker = line.type === 'dialogue' ? line.speaker : '';
    const emo = line.type === 'dialogue' ? (line.emotion || '默认') : '默认';
    const actors = new Set(castNames);
    if (ALWAYS_ACTOR) actors.add(ALWAYS_ACTOR);
    if (speaker) actors.add(speaker);

    actors.forEach((name) => {
      const effOutfit = resolveEffectiveOutfit(name, st);
      if (outfitsOnly && !effOutfit) return;
      const isSpk = speaker === name;
      // 同时覆盖待机呼吸、表情静态帧、说话口型与对应服装静态立绘
      const idleAsset = getCharAsset(name, '默认', { isTalking: false, outfit: effOutfit });
      if (idleAsset.sprite) enqueueMediaPreload(idleAsset.sprite, 'img', highPriority);
      if (!outfitsOnly && idleAsset.avatar) enqueueMediaPreload(idleAsset.avatar, 'img', highPriority);
      if (!staticOnly && idleAsset.dynamicVideo) {
        enqueueMediaPreload(idleAsset.dynamicVideo, 'video', highPriority);
      }
      if (isSpk) {
        const spkIdle = getCharAsset(name, emo, { isTalking: false, outfit: effOutfit });
        const spkTalk = getCharAsset(name, emo, { isTalking: true, outfit: effOutfit });
        if (spkIdle.sprite) enqueueMediaPreload(spkIdle.sprite, 'img', highPriority);
        if (!staticOnly) {
          if (spkTalk.dynamicVideo) enqueueMediaPreload(spkTalk.dynamicVideo, 'video', highPriority);
          if (spkIdle.dynamicVideo) enqueueMediaPreload(spkIdle.dynamicVideo, 'video', highPriority);
        }
      }
    });
  }

  function preloadSceneOutfits(startIdx, options) {
    const opts = options || {};
    const staticOnly = Boolean(opts.staticOnly);
    const seenBg = new Set();
    const enqueueBg = (idx) => {
      const bm = resolveStageBackdropMeta(idx);
      if (bm && bm.url && !seenBg.has(bm.url)) {
        seenBg.add(bm.url);
        enqueueMediaPreload(bm.url, 'img', true);
      }
    };
    if (!Array.isArray(scriptLines) || scriptLines.length === 0) {
      enqueueBg(0);
      return;
    }
    for (let i = 0; i < scriptLines.length; i++) enqueueBg(i);

    const from = Math.max(0, Math.min(scriptLines.length - 1, Number(startIdx) || 0));
    // 第一梯队：整场中所有明确出现过“换装/服装”的对应立绘与动态（最优先预加载，避免换装黑帧或卡顿）
    for (let i = scriptLines.length - 1; i >= 0; i--) {
      collectOutfitAssetsForBeat(i, { staticOnly, outfitsOnly: true, highPriority: true });
    }
    // 第二梯队：起手句及未来 2 句的站场角色差分与头像
    for (let i = Math.min(scriptLines.length - 1, from + 2); i >= from; i--) {
      collectOutfitAssetsForBeat(i, { staticOnly, highPriority: true });
    }
    // 第三梯队：本场其余句段按顺序预加载
    for (let i = 0; i < scriptLines.length; i++) {
      if (i >= from && i <= from + 2) continue;
      collectOutfitAssetsForBeat(i, { staticOnly, highPriority: false });
    }
  }

  function collectSceneAssetTasks(startIdx, options) {
    const opts = options || {};
    const staticOnly = Boolean(opts.staticOnly);
    const tasks = [];
    const seen = new Set();
    const pushTask = (url, kind) => {
      const clean = String(url || '').trim();
      if (!clean || /^(data:|blob:)/i.test(clean)) return;
      if (preloadedUrls.has(clean) || seen.has(clean)) return;
      if (kind === 'video' && (isStaticSpriteOnly() || !isVideoUrl(clean))) return;
      seen.add(clean);
      tasks.push({ url: clean, kind: kind || (isVideoUrl(clean) ? 'video' : 'img') });
    };

    if (!Array.isArray(scriptLines) || scriptLines.length === 0) {
      const bgMeta = resolveStageBackdropMeta(0);
      if (bgMeta && bgMeta.url) pushTask(bgMeta.url, 'img');
      return tasks;
    }
    for (let i = 0; i < scriptLines.length; i++) {
      const bgMeta = resolveStageBackdropMeta(i);
      if (bgMeta && bgMeta.url) pushTask(bgMeta.url, 'img');
    }

    const from = Math.max(0, Math.min(scriptLines.length - 1, Number(startIdx) || 0));
    const order = [];
    for (let i = from; i <= Math.min(scriptLines.length - 1, from + 2); i++) order.push(i);
    for (let i = 0; i < scriptLines.length; i++) {
      if (i < from || i > from + 2) order.push(i);
    }

    order.forEach((idx) => {
      const st = computeStageStateAt(idx);
      const line = scriptLines[idx] || {};
      const speaker = line.type === 'dialogue' ? line.speaker : '';
      const emo = line.type === 'dialogue' ? (line.emotion || '默认') : '默认';
      const actors = new Set(castNames);
      if (ALWAYS_ACTOR) actors.add(ALWAYS_ACTOR);
      if (speaker) actors.add(speaker);
      actors.forEach((name) => {
        const effOutfit = resolveEffectiveOutfit(name, st);
        const idleAsset = getCharAsset(name, '默认', { isTalking: false, outfit: effOutfit });
        if (idleAsset.sprite) pushTask(idleAsset.sprite, 'img');
        if (idleAsset.avatar) pushTask(idleAsset.avatar, 'img');
        if (!staticOnly && idleAsset.dynamicVideo) pushTask(idleAsset.dynamicVideo, 'video');
        if (speaker === name) {
          const spkIdle = getCharAsset(name, emo, { isTalking: false, outfit: effOutfit });
          const spkTalk = getCharAsset(name, emo, { isTalking: true, outfit: effOutfit });
          if (spkIdle.sprite) pushTask(spkIdle.sprite, 'img');
          if (!staticOnly) {
            if (spkTalk.dynamicVideo) pushTask(spkTalk.dynamicVideo, 'video');
            if (spkIdle.dynamicVideo) pushTask(spkIdle.dynamicVideo, 'video');
          }
        }
      });
    });

    // 注：仅预载本场实际出场与切换到的形态/换装，避免开播前全量阻塞拉取未登场的其余 6 套换装
    return tasks;
  }

  function startStageWithPreload(startIdx, onReady) {
    clearTimers();
    const idx = Number(startIdx) || 0;
    const tasks = collectSceneAssetTasks(idx, { staticOnly: false });
    const overlay = document.getElementById('galPreloadOverlay');
    const fill = document.getElementById('galPreloadFill');
    const meta = document.getElementById('galPreloadMeta');
    const skipBtn = document.getElementById('galPreloadSkipBtn');

    const finishPlay = () => {
      if (!stageActive) return;
      if (overlay) overlay.classList.remove('open');
      if (theaterPrefs.defaultAutoPlay) {
        autoPlay = true;
        const btnAutoEl = document.getElementById('btnAuto');
        if (btnAutoEl) btnAutoEl.classList.add('active');
      }
      showLine(idx);
      if (typeof onReady === 'function') onReady();
    };

    if (theaterPrefs.preloadBeforePlay === false || !tasks.length || !overlay) {
      finishPlay();
      return;
    }

    let settled = false;
    let doneCount = 0;
    const total = tasks.length;
    const updateUi = () => {
      const pct = Math.min(100, Math.round((doneCount / total) * 100));
      if (fill) fill.style.width = pct + '%';
      if (meta) meta.textContent = '已加载 ' + doneCount + ' / ' + total + ' 项美术资产（' + pct + '%）';
    };

    let hardTimer = 0;
    const cancelPreload = () => {
      if (settled) return;
      settled = true;
      if (hardTimer) { clearTimeout(hardTimer); hardTimer = 0; }
      if (skipBtn) skipBtn.onclick = null;
      overlay.classList.remove('open');
      preloadCleanupFn = null;
    };
    const complete = () => {
      if (settled) return;
      settled = true;
      if (hardTimer) { clearTimeout(hardTimer); hardTimer = 0; }
      if (skipBtn) skipBtn.onclick = null;
      preloadCleanupFn = null;
      finishPlay();
    };
    preloadCleanupFn = cancelPreload;

    overlay.classList.add('open');
    updateUi();
    if (skipBtn) {
      skipBtn.onclick = (e) => {
        e.stopPropagation();
        complete();
      };
    }

    hardTimer = setTimeout(complete, 15000);
    let cursor = 0;
    const concurrency = Math.min(4, total);
    const worker = () => {
      if (settled || cursor >= total) return;
      const task = tasks[cursor++];
      runSinglePreload(task).finally(() => {
        if (settled) return;
        doneCount++;
        updateUi();
        if (doneCount >= total) {
          complete();
        } else {
          worker();
        }
      });
    };
    for (let i = 0; i < concurrency; i++) worker();
  }

  function shouldEagerPreloadTheater() {
    try {
      const frame = window.frameElement;
      const mes = frame && frame.closest ? frame.closest('.mes') : null;
      const chat = mes && mes.parentElement ? mes.parentElement : null;
      if (!mes || !chat) return true;
      const allMes = Array.from(chat.querySelectorAll('.mes'));
      const pos = allMes.indexOf(mes);
      return pos < 0 || pos >= Math.max(0, allMes.length - 2);
    } catch (_) {
      return true;
    }
  }

  function pickDynamicVideo(c, emotion) {
    const emoInfo = resolveEmoEntry(emotion);
    const emoVideos = c.emotionVideos || {};
    const vKey = emoInfo.videoKey || 'breath';
    return emoVideos[emotion] || emoVideos[vKey] || emoVideos[emoInfo.stSprite] || emoVideos.breath || c.dynamicVideo || '';
  }

  function pickOutfitAsset(c, outfitName) {
    if ((c && c.defaultOutfitOnly) || !outfitName || /^(默认|默认服装|原装|default|reset)$/i.test(outfitName)) return null;
    const map = (c && c.outfits && typeof c.outfits === 'object') ? c.outfits : {};
    if (map[outfitName]) return map[outfitName];
    const keys = Object.keys(map);
    const fuzzy = keys.find(k => k.includes(outfitName) || outfitName.includes(k));
    return fuzzy ? map[fuzzy] : null;
  }

  function getCharAsset(name, emotion, opts) {
    const c = userCfg.characters[name] || {};
    const emoInfo = resolveEmoEntry(emotion);
    const emoAvatars = c.emotionAvatars || {};
    const emoSprites = c.emotionSprites || {};
    const isTalking = Boolean(opts && opts.isTalking);
    const outfitKey = opts && opts.outfit ? String(opts.outfit).trim() : '';
    const presetConfig = (ADAPTER.presetCharacters || {})[name] || {};
    const outfitEntry = presetConfig.defaultOutfitOnly ? null : pickOutfitAsset(c, outfitKey);
    const vKey = emoInfo.videoKey || 'breath';
    const outfitAvatars = outfitEntry && typeof outfitEntry === 'object' ? (outfitEntry.emotionAvatars || {}) : {};
    const avatarRaw = outfitAvatars[emotion] || outfitAvatars[vKey] || outfitAvatars[emoInfo.stSprite] ||
      (outfitEntry && outfitEntry.avatar) || emoAvatars[emotion] || emoAvatars[vKey] || emoAvatars[emoInfo.stSprite] || c.avatar || '';
    const preset = (ADAPTER.presetCharacters || {})[name] || {};
    const matchedOutfit = Object.keys(c.outfits || {}).find(k => c.outfits[k] === outfitEntry);
    const embeddedOutfit = (c.defaultOutfitOnly || preset.defaultOutfitOnly) ? '' : (matchedOutfit || outfitKey);
    const embeddedAvatar = getEmbeddedAvatar(name, emotion, embeddedOutfit);
    let outfitSpriteRaw = '';
    let outfitDynamicRaw = '';
    if (outfitEntry) {
      if (typeof outfitEntry === 'string') {
        outfitSpriteRaw = outfitEntry;
        outfitDynamicRaw = isVideoUrl(outfitEntry) ? outfitEntry : '';
      } else if (typeof outfitEntry === 'object') {
        const outfitSprites = outfitEntry.emotionSprites || {};
        outfitSpriteRaw = outfitSprites[emotion] || outfitSprites[vKey] || outfitSprites[emoInfo.stSprite] || outfitEntry.sprite || '';
        outfitDynamicRaw = pickDynamicVideo(outfitEntry, emotion, isTalking) || (isVideoUrl(outfitSpriteRaw) ? outfitSpriteRaw : '');
      }
    }
    const spriteRaw = outfitSpriteRaw || emoSprites[emotion] || emoSprites[vKey] || emoSprites[emoInfo.stSprite] || c.sprite || '';
    const dynamicRaw = outfitEntry
      ? outfitDynamicRaw
      : (pickDynamicVideo(c, emotion, isTalking) || (isVideoUrl(spriteRaw) ? spriteRaw : ''));
    const staticSpriteRaw = isVideoUrl(spriteRaw) ? (c.staticSprite || c.sprite || '') : spriteRaw;
    const useDyn = Boolean(dynamicRaw && !isStaticSpriteOnly());
    const targetPack = (outfitEntry && typeof outfitEntry === 'object') ? outfitEntry : presetConfig;
    const basePresetScale = Number(presetConfig.scale) > 0 ? Number(presetConfig.scale) : 1.0;
    const userMul = (Number(c.scale) > 0 && Math.abs(Number(c.scale) - basePresetScale) > 0.001)
      ? (Number(c.scale) / basePresetScale)
      : 1.0;
    const mediaScale = useDyn
      ? (Number(targetPack.videoScale) || Number(targetPack.scale) || basePresetScale)
      : (Number(targetPack.spriteScale) || Number(targetPack.scale) || basePresetScale);
    return {
      color: c.color || hashColor(name),
      avatar: embeddedAvatar || resolveAssetUrl(avatarRaw),
      avatarOutfit: embeddedOutfit,
      sprite: resolveAssetUrl(staticSpriteRaw),
      dynamicVideo: useDyn ? resolveAssetUrl(dynamicRaw) : '',
      live2dUrl: resolveAssetUrl((c.live2dUrl || c.l2dModelUrl || '').trim()),
      scale: Math.round(mediaScale * userMul * 1000) / 1000,
      offsetX: Number.isFinite(Number(c.offsetX)) ? Number(c.offsetX) : 0,
      offsetY: Number.isFinite(Number(c.offsetY)) ? Number(c.offsetY) : 0
    };
  }

  // ==================== 角色与 L2D 配置面板（零场景冗余） ====================
  function mountConfigPanel(containerEl, onLiveTune) {
    const tpl = document.getElementById('wsCfgContentTpl');
    containerEl.innerHTML = '';
    containerEl.appendChild(tpl.content.cloneNode(true));

    const baseInput = containerEl.querySelector('[data-role="assetBaseUrl"]');
    if (baseInput) {
      baseInput.value = getActiveAssetBase();
    }

    const allChars = Array.from(new Set([...castNames, ...Object.keys(AVATAR_COLORS), ...Object.keys(userCfg.characters)]));
    const charsGrid = containerEl.querySelector('[data-role="charsGrid"]');

    allChars.forEach(name => {
      const c = userCfg.characters[name] || {};
      const color = c.color || hashColor(name);
      const scaleVal = Number(c.scale) > 0 ? Number(c.scale) : 1.0;
      const offsetXVal = Number.isFinite(Number(c.offsetX)) ? Number(c.offsetX) : 0;
      const offsetYVal = Number.isFinite(Number(c.offsetY)) ? Number(c.offsetY) : 0;
      const dynCount = c.emotionVideos ? Object.keys(c.emotionVideos).length : 0;

      const card = document.createElement('div');
      card.className = 'card';
      card.dataset.charName = name;
      card.innerHTML =
        '<div class="card-title"><span style="color:' + esc(color) + '">● ' + esc(name) +
          (CIRCLE_TAGS[name] ? ' <small style="font-weight:400;color:#607285;">' + esc(CIRCLE_TAGS[name]) + '</small>' : '') +
        '</span>' +
        (dynCount > 0 ? '<span class="badge">' + dynCount + '动态</span>' : '') +
        (castNames.includes(name) ? '<span class="badge">本场登场</span>' : '') +
        '</div>' +
        '<div class="cfg-field"><label>头像 URL</label><input type="text" data-k="avatar" value="' + esc(c.avatar || '') + '" placeholder="avatars/...webp 或 https://..." /></div>' +
        '<div class="cfg-field"><label>静态立绘 URL</label><input type="text" data-k="sprite" value="' + esc(c.sprite || '') + '" placeholder="sprites/...png 或 https://..." /></div>' +
        '<div class="cfg-field"><label>动态立绘 URL（透明 .webm / .mp4）</label><input type="text" data-k="dynamicVideo" value="' + esc(c.dynamicVideo || (c.emotionVideos && c.emotionVideos.breath) || '') + '" placeholder="dynamic/..._breath_alpha.webm" /></div>' +
        '<div class="cfg-field"><label>Live2D 模型 URL（.model3.json / .model.json）</label><input type="text" data-k="live2dUrl" value="' + esc(c.live2dUrl || '') + '" placeholder="https://.../model3.json" /></div>' +
        '<div class="cfg-row-3">' +
          '<div class="cfg-field"><label>缩放 <span data-v="scale">' + scaleVal.toFixed(2) + '</span></label><input type="range" min="0.4" max="2.0" step="0.05" data-k="scale" value="' + esc(scaleVal) + '" /></div>' +
          '<div class="cfg-field"><label>X偏移 <span data-v="offsetX">' + offsetXVal + '</span></label><input type="range" min="-240" max="240" step="10" data-k="offsetX" value="' + esc(offsetXVal) + '" /></div>' +
          '<div class="cfg-field"><label>Y偏移 <span data-v="offsetY">' + offsetYVal + '</span></label><input type="range" min="-240" max="240" step="10" data-k="offsetY" value="' + esc(offsetYVal) + '" /></div>' +
        '</div>';

      card.querySelectorAll('input[type="range"]').forEach(rng => {
        rng.addEventListener('input', function () {
          const k = rng.dataset.k;
          const labelSpan = card.querySelector('[data-v="' + k + '"]');
          if (labelSpan) labelSpan.textContent = k === 'scale' ? Number(rng.value).toFixed(2) : rng.value;
          const prev = userCfg.characters[name] || {};
          userCfg.characters[name] = { ...prev, [k]: Number(rng.value) };
          if (typeof onLiveTune === 'function') onLiveTune();
        });
      });

      charsGrid.appendChild(card);
    });

    containerEl.querySelectorAll('.app-tab').forEach(tab => {
      tab.addEventListener('click', function () {
        containerEl.querySelectorAll('.app-tab').forEach(x => x.classList.remove('active'));
        containerEl.querySelectorAll('.cfg-pane').forEach(x => x.classList.remove('active'));
        tab.classList.add('active');
        const pane = containerEl.querySelector('[data-cpane="' + tab.dataset.ctab + '"]');
        if (pane) pane.classList.add('active');
      });
    });

    containerEl.querySelector('[data-action="saveChars"]').addEventListener('click', function () {
      if (baseInput) {
        userCfg.assetBaseUrl = baseInput.value.trim();
      }
      charsGrid.querySelectorAll('.card').forEach(card => {
        const name = card.dataset.charName;
        const prev = userCfg.characters[name] || {};
        userCfg.characters[name] = {
          ...prev,
          avatar: card.querySelector('[data-k="avatar"]').value.trim(),
          sprite: card.querySelector('[data-k="sprite"]').value.trim(),
          dynamicVideo: card.querySelector('[data-k="dynamicVideo"]').value.trim(),
          live2dUrl: card.querySelector('[data-k="live2dUrl"]').value.trim(),
          scale: Number(card.querySelector('[data-k="scale"]').value) || 1.0,
          offsetX: Number(card.querySelector('[data-k="offsetX"]').value) || 0,
          offsetY: Number(card.querySelector('[data-k="offsetY"]').value) || 0
        };
      });
      saveSharedConfig(userCfg);
      if (typeof onLiveTune === 'function') onLiveTune(true);
      containerEl.querySelector('[data-role="charsToast"]').textContent = '已保存并同步至所有楼层';
    });

    containerEl.querySelector('[data-action="fillDemoL2d"]').addEventListener('click', function () {
      const first = castNames[0] || Object.keys(AVATAR_COLORS)[0] || '角色A';
      const card = charsGrid.querySelector('.card[data-char-name="' + first.replace(/"/g, '\\"') + '"]');
      if (card) {
        card.querySelector('[data-k="live2dUrl"]').value = DEMO_L2D_URL;
        containerEl.querySelector('[data-role="charsToast"]').textContent = '已填入 ' + first + ' 的示例 Live2D 模型，请点击保存';
      }
    });

    containerEl.querySelector('[data-action="probeNativeSprites"]').addEventListener('click', async function () {
      const toast = containerEl.querySelector('[data-role="charsToast"]');
      toast.textContent = '正在探测酒馆 /api/sprites/get …';
      let foundCount = 0;
      const targets = castNames.length ? castNames : Object.keys(AVATAR_COLORS);
      for (const name of targets) {
        try {
          const res = await fetch('/api/sprites/get?name=' + encodeURIComponent(name));
          if (!res.ok) continue;
          const list = await res.json();
          if (Array.isArray(list) && list.length > 0) {
            const prev = userCfg.characters[name] || {};
            const emoSprites = { ...(prev.emotionSprites || {}) };
            list.forEach(item => { if (item && item.label && item.path) emoSprites[item.label] = item.path; });
            const defPath = emoSprites.neutral || emoSprites.joy || list[0].path || '';
            if (defPath) {
              userCfg.characters[name] = { ...prev, sprite: prev.sprite || defPath, avatar: prev.avatar || defPath, emotionSprites: emoSprites };
              foundCount++;
            }
          }
        } catch (_) {}
      }
      if (foundCount > 0) {
        saveSharedConfig(userCfg);
        mountConfigPanel(containerEl, onLiveTune);
        if (typeof onLiveTune === 'function') onLiveTune(true);
        containerEl.querySelector('[data-role="charsToast"]').textContent = '已接入 ' + foundCount + ' 位角色的酒馆本地立绘';
      } else {
        toast.textContent = '未检测到酒馆本地立绘目录';
      }
    });

    containerEl.querySelector('[data-action="exportJson"]').addEventListener('click', function () {
      containerEl.querySelector('[data-role="jsonBox"]').value = JSON.stringify({
        assetBaseUrl: userCfg.assetBaseUrl || '',
        characters: userCfg.characters
      }, null, 2);
      containerEl.querySelector('[data-role="ioToast"]').textContent = '已生成配置 JSON';
    });

    containerEl.querySelector('[data-action="importJson"]').addEventListener('click', function () {
      try {
        const data = JSON.parse(containerEl.querySelector('[data-role="jsonBox"]').value.trim());
        if (data && typeof data.assetBaseUrl === 'string') {
          userCfg.assetBaseUrl = data.assetBaseUrl.trim();
        }
        if (data && data.app === 'emotion-avatar' && data.characters && typeof data.characters === 'object') {
          for (const [name, emoMap] of Object.entries(data.characters)) {
            if (emoMap && typeof emoMap === 'object') {
              const prev = userCfg.characters[name] || {};
              userCfg.characters[name] = {
                ...prev,
                avatar: emoMap['默认'] || Object.values(emoMap)[0] || prev.avatar || '',
                emotionAvatars: { ...(prev.emotionAvatars || {}), ...emoMap }
              };
            }
          }
        } else if (data && data.characters && typeof data.characters === 'object') {
          userCfg.characters = { ...userCfg.characters, ...data.characters };
        }
        saveSharedConfig(userCfg);
        mountConfigPanel(containerEl, onLiveTune);
        if (typeof onLiveTune === 'function') onLiveTune(true);
        containerEl.querySelector('[data-role="ioToast"]').textContent = '导入成功并同步';
      } catch (_) {
        containerEl.querySelector('[data-role="ioToast"]').textContent = 'JSON 格式无效';
      }
    });
  }

  // ==================== Live2D 状态机（并发锁 + 代次作废 + 切换表情彻底复位 + beforeModelUpdate） ====================
  const L2D_CDN = {
    pixi: [
      'https://cdn.jsdelivr.net/npm/pixi.js@6.5.10/dist/browser/pixi.min.js',
      'https://gcore.jsdelivr.net/npm/pixi.js@6.5.10/dist/browser/pixi.min.js'
    ],
    cubism2: [
      'https://cdn.jsdelivr.net/gh/dylanNew/live2d/webgl/Live2D/lib/live2d.min.js',
      'https://gcore.jsdelivr.net/gh/dylanNew/live2d/webgl/Live2D/lib/live2d.min.js'
    ],
    cubism4: [
      'https://cdn.jsdelivr.net/npm/live2dcubismcore@1.0.2/live2dcubismcore.min.js',
      'https://gcore.jsdelivr.net/npm/live2dcubismcore@1.0.2/live2dcubismcore.min.js',
      'https://cubism.live2d.com/sdk-web/cubismcore/live2dcubismcore.min.js'
    ],
    display: [
      'https://cdn.jsdelivr.net/npm/pixi-live2d-display@0.4.0/dist/index.min.js',
      'https://gcore.jsdelivr.net/npm/pixi-live2d-display@0.4.0/dist/index.min.js'
    ]
  };

  function loadScriptWithFallback(urls) {
    return new Promise((resolve, reject) => {
      let i = 0;
      function next() {
        if (i >= urls.length) return reject(new Error('CDN 加载失败'));
        const s = document.createElement('script');
        s.src = urls[i++];
        s.async = true;
        s.onload = () => resolve();
        s.onerror = () => { s.remove(); next(); };
        document.head.appendChild(s);
      }
      next();
    });
  }

  let l2dSdkPromise = null;
  function ensureLive2DSdk() {
    if (window.PIXI && window.PIXI.live2d && window.PIXI.live2d.Live2DModel) return Promise.resolve();
    if (!l2dSdkPromise) {
      l2dSdkPromise = (async () => {
        if (!window.PIXI) await loadScriptWithFallback(L2D_CDN.pixi);
        await Promise.allSettled([
          window.Live2D ? Promise.resolve() : loadScriptWithFallback(L2D_CDN.cubism2),
          window.Live2DCubismCore ? Promise.resolve() : loadScriptWithFallback(L2D_CDN.cubism4)
        ]);
        if (!window.PIXI.live2d) await loadScriptWithFallback(L2D_CDN.display);
        if (window.PIXI?.live2d?.Live2DModel && window.PIXI?.Ticker) {
          window.PIXI.live2d.Live2DModel.registerTicker(window.PIXI.Ticker);
        }
      })().catch(err => { l2dSdkPromise = null; throw err; });
    }
    return l2dSdkPromise;
  }

  const PARAM_ALIASES = {
    EyeLOpen: ['ParamEyeLOpen', 'PARAM_EYE_L_OPEN'],
    EyeROpen: ['ParamEyeROpen', 'PARAM_EYE_R_OPEN'],
    EyeLSmile: ['ParamEyeLSmile', 'PARAM_EYE_L_SMILE'],
    EyeRSmile: ['ParamEyeRSmile', 'PARAM_EYE_R_SMILE'],
    BrowLY: ['ParamBrowLY', 'PARAM_BROW_L_Y'],
    BrowRY: ['ParamBrowRY', 'PARAM_BROW_R_Y'],
    BrowLAngle: ['ParamBrowLAngle', 'PARAM_BROW_L_ANGLE'],
    BrowRAngle: ['ParamBrowRAngle', 'PARAM_BROW_R_ANGLE'],
    MouthForm: ['ParamMouthForm', 'PARAM_MOUTH_FORM'],
    MouthOpenY: ['ParamMouthOpenY', 'PARAM_MOUTH_OPEN_Y'],
    Cheek: ['ParamCheek', 'PARAM_CHEEK'],
    AngleX: ['ParamAngleX', 'PARAM_ANGLE_X'],
    AngleY: ['ParamAngleY', 'PARAM_ANGLE_Y'],
    AngleZ: ['ParamAngleZ', 'PARAM_ANGLE_Z'],
    BodyAngleX: ['ParamBodyAngleX', 'PARAM_BODY_ANGLE_X']
  };

  function setCoreParam(coreModel, canonicalKey, value) {
    if (!coreModel) return;
    const candidates = PARAM_ALIASES[canonicalKey] || [canonicalKey];
    for (const id of candidates) {
      try {
        if (typeof coreModel.setParameterValueById === 'function') {
          if (typeof coreModel.getParameterIndex === 'function') {
            const idx = coreModel.getParameterIndex(id);
            if (idx >= 0) { coreModel.setParameterValueByIndex(idx, value); return; }
          } else {
            coreModel.setParameterValueById(id, value);
          }
        } else if (typeof coreModel.setParamFloat === 'function') {
          if (typeof coreModel.getParamIndex === 'function') {
            const idx = coreModel.getParamIndex(id);
            if (idx >= 0) { coreModel.setParamFloat(idx, value); return; }
          } else {
            coreModel.setParamFloat(id, value);
          }
        }
      } catch (_) {}
    }
  }

  function resetLive2DExpressionState(entry) {
    if (!entry || !entry.model) return;
    try {
      const em = entry.model.internalModel?.motionManager?.expressionManager;
      if (em) {
        if (typeof em.resetExpression === 'function') em.resetExpression();
        else if (em.defaultExpression && typeof em.setExpression === 'function') em.setExpression(em.defaultExpression);
        if ('currentExpression' in em) em.currentExpression = em.defaultExpression || null;
        if ('reserveExpressionIndex' in em) em.reserveExpressionIndex = -1;
        if (Array.isArray(em.expressionWeights)) {
          for (let i = 0; i < em.expressionWeights.length; i++) em.expressionWeights[i] = 0;
        }
      }
    } catch (_) {}
    entry.targetParams = { ...NEUTRAL_PARAMS };
  }

  let stageActive = false;
  let stageFullscreen = false;
  let currentIdx = 0;
  let typingTimer = null;
  let typingFullText = '';
  let typingPos = 0;
  let typingDone = true;
  let currentCharIsPause = false;
  let autoPlay = false;
  let autoTimer = null;
  let pixiApp = null;
  let stageResizeObserver = null;
  let activeSpeakerName = '';
  let syncEpoch = 0;
  const l2dModels = new Map();
  const l2dLoading = new Map();

  function setL2dToast(msg) {
    const el = document.getElementById('galL2dToast');
    if (!el) return;
    if (!msg) { el.classList.remove('show'); el.textContent = ''; }
    else { el.textContent = msg; el.classList.add('show'); }
  }

  function destroyLive2DEntry(entry) {
    if (!entry) return;
    entry.destroyed = true;
    try {
      if (entry.beforeUpdateHook && entry.model?.internalModel?.off) {
        entry.model.internalModel.off('beforeModelUpdate', entry.beforeUpdateHook);
      }
    } catch (_) {}
    try {
      if (pixiApp && entry.model?.parent) entry.model.parent.removeChild(entry.model);
    } catch (_) {}
    try { entry.model?.destroy(); } catch (_) {}
  }

  function destroyLive2DStage(preserveEpoch) {
    if (!preserveEpoch) syncEpoch++;
    if (!preserveEpoch) activeSpeakerName = '';
    l2dLoading.clear();
    l2dModels.forEach(entry => destroyLive2DEntry(entry));
    l2dModels.clear();
    if (stageResizeObserver) {
      try { stageResizeObserver.disconnect(); } catch (_) {}
      stageResizeObserver = null;
    }
    if (pixiApp) {
      try { pixiApp.destroy(false, { children: true, texture: true, baseTexture: true }); } catch (_) {}
      pixiApp = null;
    }
    setL2dToast('');
  }

  const ANIM_DURATIONS = Object.freeze({
    jump: 520,
    shake: 520,
    nod: 560,
    shakehead: 620,
    lean: 520,
    recoil: 540,
    sway: 1200,
    flash: 420,
    enter: 420,
    exit: 360
  });

  function computeOneShotAnimOffsets(anim, now) {
    const out = { dx: 0, dy: 0, scale: 1, rot: 0, angleX: null, angleY: 0, angleZ: 0, flash: 0 };
    if (!anim || !anim.type) return out;
    const dur = anim.duration || ANIM_DURATIONS[anim.type] || 520;
    const elapsed = now - anim.startTime;
    if (elapsed < 0 || elapsed >= dur) return out;
    const p = elapsed / dur;

    if (anim.type === 'jump') {
      const arc = Math.abs(Math.sin(p * Math.PI * 2));
      out.dy = -arc * (1 - p * 0.35) * 58;
      out.scale = 1 + Math.sin(p * Math.PI * 2) * 0.03;
    } else if (anim.type === 'shake') {
      const decay = 1 - p;
      out.dx = Math.sin(p * Math.PI * 10) * decay * 22;
      out.dy = Math.cos(p * Math.PI * 12) * decay * 4;
    } else if (anim.type === 'nod') {
      const w = Math.sin(p * Math.PI * 2);
      const dip = w * w;
      out.dy = dip * 20;
      out.angleY = -dip * 22;
    } else if (anim.type === 'shakehead') {
      const wave = Math.sin(p * Math.PI * 3) * (1 - p * 0.25);
      out.dx = wave * 8;
      out.angleX = wave * 26;
    } else if (anim.type === 'lean') {
      const wave = Math.sin(p * Math.PI);
      out.scale = 1 + wave * 0.09;
      out.dy = wave * 20;
    } else if (anim.type === 'recoil') {
      const wave = Math.sin(p * Math.PI);
      out.scale = 1 - wave * 0.07;
      out.dy = -wave * 24;
      out.dx = Math.sin(p * Math.PI * 6) * (1 - p) * 12;
    } else if (anim.type === 'sway') {
      const wave = Math.sin(p * Math.PI * 2);
      out.rot = wave * 0.055;
      out.dx = wave * 16;
      out.angleZ = wave * 8;
    } else if (anim.type === 'flash') {
      out.flash = Math.sin(p * Math.PI * 3) > 0 ? 1 : 0;
    }
    return out;
  }

  function triggerEntryAnimation(entry, animType) {
    if (!entry || !animType) return;
    const now = performance.now();
    entry.activeAnim = {
      type: animType,
      startTime: now,
      duration: ANIM_DURATIONS[animType] || 520
    };
    if (animType === 'enter' && entry.targetPose) {
      const slideSign = entry.targetPose.x < (entry.stageW || 1024) * 0.5 ? -1 : 1;
      entry.currentPose = {
        ...entry.targetPose,
        x: entry.targetPose.x + slideSign * 140,
        alpha: 0
      };
    }
  }

  function applyFrameParametersToEntry(entry, name) {
    if (!stageActive || entry.destroyed) return;
    const m = entry.model;
    const core = m?.internalModel?.coreModel;
    const now = performance.now();
    const dt = entry.lastFrameTime ? clampNum((now - entry.lastFrameTime) / 1000, 0.004, 0.12) : 0.016;
    entry.lastFrameTime = now;

    // 1. 帧率无关的丝滑插值 L2D 舞台变换姿态（站位、缩放、翻转、旋转、进退场透明度）
    const animOff = computeOneShotAnimOffsets(entry.activeAnim, now);
    if (entry.activeAnim && (now - entry.activeAnim.startTime) >= (entry.activeAnim.duration || 520)) {
      entry.activeAnim = null;
    }

    if (entry.targetPose && m) {
      const tp = entry.targetPose;
      if (!entry.currentPose) {
        entry.currentPose = { ...tp };
      } else {
        const cp = entry.currentPose;
        const pLerp = 1 - Math.exp(-11.5 * dt);
        const aLerp = 1 - Math.exp(-14.0 * dt);
        cp.x += (tp.x - cp.x) * pLerp;
        cp.y += (tp.y - cp.y) * pLerp;
        cp.scaleX += (tp.scaleX - cp.scaleX) * pLerp;
        cp.scaleY += (tp.scaleY - cp.scaleY) * pLerp;
        cp.rotation += (tp.rotation - cp.rotation) * pLerp;
        cp.alpha += (tp.alpha - cp.alpha) * aLerp;
        if (Math.abs(tp.alpha - cp.alpha) < 0.03) cp.alpha = tp.alpha;
      }
      const cp = entry.currentPose;
      m.x = cp.x + animOff.dx;
      m.y = cp.y + animOff.dy;
      m.scale.set(cp.scaleX * animOff.scale, cp.scaleY * animOff.scale);
      m.rotation = cp.rotation + animOff.rot;
      m.alpha = clampNum(cp.alpha, 0, 1);
      m.visible = m.alpha > 0.04;
      if (animOff.flash) {
        m.tint = 0xffffff;
      } else if (m.alpha < 0.95) {
        const base = entry.baseTint != null ? entry.baseTint : 0xffffff;
        const f = clampNum(m.alpha, 0.15, 1);
        const r = Math.round(((base >> 16) & 255) * f);
        const g = Math.round(((base >> 8) & 255) * f);
        const b = Math.round((base & 255) * f);
        m.tint = (r << 16) | (g << 8) | b;
      } else {
        m.tint = entry.baseTint != null ? entry.baseTint : 0xffffff;
      }
    }

    if (!core) return;

    // 2. 骨骼表情与口型同步插值（帧率无关）
    const target = entry.targetParams || NEUTRAL_PARAMS;
    const cur = entry.currentParams;
    const lerp = 1 - Math.exp(-13.0 * dt);

    for (const k of Object.keys(NEUTRAL_PARAMS)) {
      const tVal = target[k] != null ? target[k] : NEUTRAL_PARAMS[k];
      cur[k] = cur[k] == null ? tVal : (cur[k] + (tVal - cur[k]) * lerp);
    }

    let blinkMul = 1.0;
    if (cur.EyeLOpen > 0.4) {
      const phase = ((now + (entry.blinkSeed || 0)) % 4200);
      if (phase > 4040) blinkMul = Math.abs(Math.cos(((phase - 4040) / 160) * Math.PI));
    }

    const breathWave = Math.sin((now + (entry.blinkSeed || 0)) / 1200);
    setCoreParam(core, 'EyeLOpen', cur.EyeLOpen * blinkMul);
    setCoreParam(core, 'EyeROpen', cur.EyeROpen * blinkMul);
    setCoreParam(core, 'EyeLSmile', cur.EyeLSmile);
    setCoreParam(core, 'EyeRSmile', cur.EyeRSmile);
    setCoreParam(core, 'BrowLY', cur.BrowLY);
    setCoreParam(core, 'BrowRY', cur.BrowRY);
    setCoreParam(core, 'BrowLAngle', cur.BrowLAngle);
    setCoreParam(core, 'BrowRAngle', cur.BrowRAngle);
    setCoreParam(core, 'MouthForm', cur.MouthForm);
    setCoreParam(core, 'Cheek', cur.Cheek);
    if (animOff.angleX !== null) {
      setCoreParam(core, 'AngleX', animOff.angleX);
    }
    setCoreParam(core, 'AngleZ', (cur.AngleZ || 0) + breathWave * 1.1 + animOff.angleZ);
    setCoreParam(core, 'AngleY', (cur.AngleY || 0) + Math.cos(now / 1550) * 1.4 + animOff.angleY);
    setCoreParam(core, 'BodyAngleX', (cur.BodyAngleX || 0) + breathWave * 0.9);

    let mouthOpen = cur.BaseMouthOpen || 0;
    if (name === activeSpeakerName && !typingDone && !currentCharIsPause) {
      mouthOpen = Math.min(1.0, 0.16 + Math.abs(Math.sin(now / 70) * Math.cos(now / 112)) * 0.80);
    }
    setCoreParam(core, 'MouthOpenY', mouthOpen);
  }

  function applyEmotionToEntry(entry, emotion, customExp) {
    if (!entry || !entry.model || entry.destroyed) return;
    const emoKey = emotion || '默认';
    const expSig = emoKey + '::' + (customExp || '');
    if (entry.appliedEmotion === expSig) return;

    resetLive2DExpressionState(entry);

    const emoInfo = resolveEmoEntry(emoKey);
    entry.targetParams = { ...NEUTRAL_PARAMS, ...(emoInfo.params || {}) };
    entry.appliedEmotion = expSig;

    try {
      const em = entry.model.internalModel?.motionManager?.expressionManager;
      if (em && Array.isArray(em.definitions) && em.definitions.length > 0) {
        const names = em.definitions.map(d => String(d.Name || d.name || d.File || d.file || ''));
        if (customExp) {
          const targetLower = customExp.toLowerCase();
          const idx = names.findIndex(n => n.toLowerCase().includes(targetLower));
          if (idx >= 0) { entry.model.expression(idx); return; }
        }
        if (emoKey !== '默认' && emoInfo.l2dNames && emoInfo.l2dNames.length > 0) {
          for (const alias of emoInfo.l2dNames) {
            const idx = names.findIndex(n => n.toLowerCase().includes(alias));
            if (idx >= 0) { entry.model.expression(idx); break; }
          }
        }
      }
    } catch (_) {}
  }

  function triggerLive2DMotion(entry, motionName) {
    if (!entry || !entry.model || entry.destroyed || !motionName) return;
    try {
      if (typeof entry.model.motion === 'function') {
        entry.model.motion(motionName);
      }
    } catch (_) {}
  }

  async function loadOrGetLive2DModel(name, url, myEpoch) {
    const existing = l2dModels.get(name);
    if (existing && existing.url === url && !existing.destroyed) return existing;
    if (existing) { destroyLive2DEntry(existing); l2dModels.delete(name); }

    const loadKey = name + '::' + url;
    if (l2dLoading.has(loadKey)) return l2dLoading.get(loadKey);

    const promise = (async () => {
      try {
        setL2dToast('正在加载 ' + name + ' 的 Live2D 立绘…');
        const model = await window.PIXI.live2d.Live2DModel.from(url, { autoInteract: false });
        if (!stageActive || !pixiApp || myEpoch !== syncEpoch) {
          try { model.destroy(); } catch (_) {}
          return null;
        }
        const dup = l2dModels.get(name);
        if (dup) { destroyLive2DEntry(dup); l2dModels.delete(name); }

        model.anchor.set(0.5, 1.0);
        const natW = model.internalModel?.originalWidth || model.internalModel?.width || model.width || 800;
        const natH = model.internalModel?.originalHeight || model.internalModel?.height || model.height || 1000;

        const entry = {
          model, url, natW, natH,
          aspect: natW / Math.max(1, natH),
          appliedEmotion: '',
          targetParams: { ...NEUTRAL_PARAMS },
          currentParams: { ...NEUTRAL_PARAMS },
          targetPose: null,
          currentPose: null,
          activeAnim: null,
          baseTint: 0xffffff,
          stageW: 1024,
          blinkSeed: Math.floor(Math.random() * 3500),
          destroyed: false,
          beforeUpdateHook: null,
          justCreated: true
        };

        if (model.internalModel && typeof model.internalModel.on === 'function') {
          entry.beforeUpdateHook = function () { applyFrameParametersToEntry(entry, name); };
          model.internalModel.on('beforeModelUpdate', entry.beforeUpdateHook);
        }

        pixiApp.stage.addChild(model);
        l2dModels.set(name, entry);
        return entry;
      } catch (_) {
        setL2dToast(name + ' 的 Live2D 加载失败，已降级静态立绘');
        return null;
      } finally {
        l2dLoading.delete(loadKey);
      }
    })();

    l2dLoading.set(loadKey, promise);
    return promise;
  }

  const ALWAYS_ACTOR = (ADAPTER.protagonistAlwaysOnStage && ADAPTER.protagonistName)
    ? String(ADAPTER.protagonistName).trim()
    : '';

  function resolveEffectiveOutfit(name, stageState) {
    const tr = stageState && stageState.actors ? stageState.actors[name] : null;
    if (tr && tr.outfit) return tr.outfit;
    if (ALWAYS_ACTOR && name === ALWAYS_ACTOR && stageState && stageState.actors) {
      const c = userCfg.characters[name] || {};
      for (const [otherName, otherTr] of Object.entries(stageState.actors)) {
        if (otherName !== name && otherTr && otherTr.outfit && pickOutfitAsset(c, otherTr.outfit)) {
          return otherTr.outfit;
        }
      }
    }
    return '';
  }

  let lastDrv3FocusActor = '';

  function getActiveStageCast() {
    // 不设定同屏人数上限：全员角色均可入场，>=4人时由弹丸V3环幕甩镜动态轮转焦点
    const list = castNames.slice();
    if (ALWAYS_ACTOR && !list.includes(ALWAYS_ACTOR)) {
      list.unshift(ALWAYS_ACTOR);
    }
    const cur = scriptLines[currentIdx];
    if (cur && cur.type === 'dialogue' && !list.includes(cur.speaker)) {
      list.push(cur.speaker);
    }
    return list;
  }

  function calcDrv3RingOffset(idx, focusIdx, total) {
    let diff = idx - focusIdx;
    const half = total / 2;
    while (diff > half) diff -= total;
    while (diff <= -half) diff += total;
    return diff;
  }

  function getDrv3RingPlacement(rel) {
    const abs = Math.abs(rel);
    const sign = rel < 0 ? -1 : (rel > 0 ? 1 : 0);
    if (abs === 0) {
      return { xRatio: 0.50, zIndex: 12, ringClass: 'drv3-ring-0', sideClass: '', opacityMul: 1 };
    }
    if (abs === 1) {
      return { xRatio: 0.50 + sign * 0.28, zIndex: 10, ringClass: 'drv3-ring-1', sideClass: sign < 0 ? 'drv3-side-l' : 'drv3-side-r', opacityMul: 1 };
    }
    if (abs === 2) {
      return { xRatio: 0.50 + sign * 0.48, zIndex: 8, ringClass: 'drv3-ring-2', sideClass: sign < 0 ? 'drv3-side-l' : 'drv3-side-r', opacityMul: 0.88 };
    }
    return {
      xRatio: 0.50 + sign * (0.48 + (abs - 2) * 0.28),
      zIndex: Math.max(2, 6 - abs),
      ringClass: 'drv3-ring-far',
      sideClass: sign < 0 ? 'drv3-side-l' : 'drv3-side-r',
      opacityMul: 0
    };
  }

  // 群聚贴贴防完全遮挡堆叠算法：所有人紧凑堆在画面中段，说话人居前排正中，其余按中心对称交错排开，确保不完全互挡脸部
  function getHuddlePlacement(idx, total, focusIdx) {
    const rel = calcDrv3RingOffset(idx, focusIdx, total);
    const abs = Math.abs(rel);
    const sign = rel < 0 ? -1 : (rel > 0 ? 1 : 0);
    const step = total <= 3 ? 0.145 : (total === 4 ? 0.135 : (total === 5 ? 0.12 : (total === 6 ? 0.105 : Math.max(0.082, 0.62 / Math.max(1, total - 1)))));
    const xRatio = clampNum(0.50 + rel * step, 0.11, 0.89);
    const zIndex = abs === 0 ? 20 : Math.max(6, 18 - abs * 2);
    let ringClass = 'huddle-front';
    if (abs === 1) ringClass = sign < 0 ? 'huddle-mid-l' : 'huddle-mid-r';
    else if (abs >= 2) ringClass = sign < 0 ? 'huddle-back-l' : 'huddle-back-r';
    return { xRatio, zIndex, ringClass, sideClass: '', opacityMul: 1 };
  }

  function getSlotXRatio(index, total, explicitSlot, xRatioOverride) {
    if (typeof xRatioOverride === 'number' && Number.isFinite(xRatioOverride)) return xRatioOverride;
    if (explicitSlot && SLOT_RATIOS[explicitSlot] != null) return SLOT_RATIOS[explicitSlot];
    if (total <= 1) return 0.5;
    if (total === 2) return index === 0 ? 0.36 : 0.64;
    if (total === 3) return index === 0 ? 0.24 : (index === 1 ? 0.5 : 0.76);
    if (total === 4) {
      const four = [0.15, 0.38, 0.62, 0.85];
      return four[Math.min(index, four.length - 1)];
    }
    // 5人及以上关闭弹丸V3时的兜底均匀排布
    const step = 0.80 / Math.max(1, total - 1);
    return 0.10 + index * step;
  }

  function getSlotClass(index, total, explicitSlot) {
    if (explicitSlot === 'farleft' || explicitSlot === 'left' || explicitSlot === 'nearleft') return 'pos-left';
    if (explicitSlot === 'center') return 'pos-center';
    if (explicitSlot === 'right' || explicitSlot === 'farright' || explicitSlot === 'nearright') return 'pos-right';
    if (total <= 1) return 'pos-center';
    if (total === 2) return index === 0 ? 'pos-left' : 'pos-right';
    return index === 0 ? 'pos-left' : (index === 1 ? 'pos-mid' : 'pos-right');
  }

  function computeActorTargetPose(entry, slotIndex, total, w, h, asset, isSpeaking, hasSpeaker, tr, camZoom) {
    const t = tr || createDefaultActorTransform();
    const isChibi = entry.aspect >= 0.78;
    const targetH = isChibi ? (h * 0.72) : (h * 1.26);
    const scaleMul = t.scaleMul || 1.0;
    const focusScale = isSpeaking ? 1.04 : 0.96;
    const absScale = (targetH / Math.max(1, entry.natH)) * asset.scale * focusScale * scaleMul * (camZoom || 1.0);

    // 放大/特写时自动向下补偿 Y 坐标，保证角色脸部与双眼居中不被顶边裁切
    let zoomCompY = 0;
    if (scaleMul > 1.0) {
      zoomCompY = (scaleMul - 1.0) * targetH * (isChibi ? 0.52 : 0.84);
    } else if (scaleMul < 1.0) {
      zoomCompY = (scaleMul - 1.0) * targetH * 0.18;
    }

    const xRatio = getSlotXRatio(slotIndex, total, t.slot, t.xRatioOverride);
    const baseX = w * xRatio + asset.offsetX + (t.dx || 0);
    const baseY = (isChibi ? (h * 0.90) : (h * 1.32)) + asset.offsetY + (t.dy || 0) + zoomCompY;
    const exitOffsetY = t.hidden ? 60 : 0;

    return {
      x: baseX,
      y: baseY + exitOffsetY,
      scaleX: t.flipX ? -absScale : absScale,
      scaleY: absScale,
      rotation: ((t.rotDeg || 0) * Math.PI) / 180,
      alpha: t.hidden ? 0 : clampNum(t.alpha != null ? t.alpha : 1.0, 0, 1)
    };
  }

  function layoutLive2DEntry(entry, slotIndex, total, w, h, asset, isSpeaking, hasSpeaker, tr, camZoom, snapImmediate) {
    const m = entry.model;
    entry.stageW = w;
    entry.baseTint = (isSpeaking || !hasSpeaker) ? 0xffffff : 0x8f9cb2;
    m.zIndex = isSpeaking ? 20 : (5 + slotIndex);

    const nextPose = computeActorTargetPose(entry, slotIndex, total, w, h, asset, isSpeaking, hasSpeaker, tr, camZoom);
    entry.targetPose = nextPose;

    // 当角色需要重新显示时立刻恢复 visible，确保 PIXI 恢复帧更新与渐入动画
    if (nextPose.alpha > 0.04) {
      m.visible = true;
    }

    if (snapImmediate || !entry.currentPose) {
      entry.currentPose = { ...nextPose };
      m.x = nextPose.x;
      m.y = nextPose.y;
      m.scale.set(nextPose.scaleX, nextPose.scaleY);
      m.rotation = nextPose.rotation;
      m.alpha = nextPose.alpha;
      m.visible = nextPose.alpha > 0.04;
      m.tint = entry.baseTint;
    }
  }

  function triggerStageCameraEffects(cameraAnims) {
    const stageEl = document.getElementById('galStage');
    if (!stageEl || !Array.isArray(cameraAnims) || cameraAnims.length === 0) return;
    if (cameraAnims.includes('shake')) {
      WsTheaterAudio.playCameraSfx('shake');
      stageEl.classList.remove('cam-shake');
      void stageEl.offsetWidth;
      stageEl.classList.add('cam-shake');
      setTimeout(() => stageEl.classList.remove('cam-shake'), 520);
    }
    if (cameraAnims.includes('flash')) {
      WsTheaterAudio.playCameraSfx('flash');
      stageEl.classList.remove('cam-flash');
      void stageEl.offsetWidth;
      stageEl.classList.add('cam-flash');
      setTimeout(() => stageEl.classList.remove('cam-flash'), 440);
    }
  }

  function applySlotTransformStyle(slot, idx, total, asset, isSpeaking, hasSpeaker, tr, camZoom, drv3Ring) {
    slot.style.setProperty('--char-color', asset.color);
    if (drv3Ring) {
      slot.style.left = (drv3Ring.xRatio * 100 - 17).toFixed(1) + '%';
    } else if (typeof tr.xRatioOverride === 'number' || (tr.slot && SLOT_RATIOS[tr.slot] != null) || total >= 4 || total <= 3) {
      slot.style.left = (getSlotXRatio(idx, total, tr.slot, tr.xRatioOverride) * 100 - 17).toFixed(1) + '%';
    } else {
      slot.style.left = '';
    }
    let z = drv3Ring ? drv3Ring.zIndex : (4 + idx);
    if (tr.zFront > 0) z = Math.max(z, 13);
    else if (tr.zFront < 0) z = 2;
    else if (!drv3Ring && tr.cluster === 'hug') z = isSpeaking ? 8 : (tr.slotOrder ? 7 : z);
    else if (!drv3Ring && isSpeaking) z = 7;
    slot.style.zIndex = String(z);
    const baseScale = asset.scale || 1;
    const rawScaleMul = clampNum(tr.scaleMul || 1, 0.65, 1.20);
    // 严格按角色权威身高比例渲染，不在说话/静默切换时额外放大或缩小身高
    const spScale = baseScale * rawScaleMul * (camZoom || 1);
    const spFlip = tr.flipX ? -1 : 1;
    // 放大靠近时轻微下移，避免发顶撞到舞台上沿
    const zoomDropY = rawScaleMul > 1.01 ? Math.round((rawScaleMul - 1.0) * 180) : 0;
    const tx = Math.round((asset.offsetX || 0) + (tr.dx || 0));
    const ty = Math.round((asset.offsetY || 0) + (tr.dy || 0) + zoomDropY + (tr.hidden ? 40 : 0));
    // 2D 全身立绘以脚底为轴心，不做 ±10° 以内的“歪头”整身倾斜（仅保留给 Live2D 头部骨骼）
    const domRotDeg = Math.abs(tr.rotDeg || 0) <= 10 ? 0 : Math.round(tr.rotDeg || 0);
    slot.style.transform =
      'translate(' + tx + 'px,' + ty + 'px) ' +
      'scaleX(' + (spScale * spFlip).toFixed(3) + ') scaleY(' + spScale.toFixed(3) + ') ' +
      (domRotDeg ? ('rotate(' + domRotDeg + 'deg)') : '');
    const baseAlpha = clampNum(tr.alpha != null ? tr.alpha : 1, 0, 1);
    const finalAlpha = tr.hidden ? 0 : (drv3Ring ? baseAlpha * drv3Ring.opacityMul : baseAlpha);
    slot.style.opacity = String(finalAlpha);
  }

  function buildStandeeCard(name, asset, emo) {
    const card = document.createElement('div');
    card.className = 'gal-standee-card';
    const av = document.createElement('div');
    av.className = 'gal-standee-avatar';
    const embAv = getEmbeddedAvatar(name);
    if (asset.avatar || embAv) {
      const img = document.createElement('img');
      img.alt = name;
      img.onerror = function () {
        if (embAv && img.dataset.fbUsed !== '1') {
          img.dataset.fbUsed = '1';
          img.src = embAv;
          return;
        }
        av.textContent = name.slice(-1);
      };
      img.src = asset.avatar || embAv;
      av.appendChild(img);
    } else {
      av.textContent = name.slice(-1);
    }
    const nm = document.createElement('div');
    nm.className = 'gal-standee-name';
    nm.textContent = name;
    const sub = document.createElement('div');
    sub.className = 'gal-standee-sub';
    sub.textContent = CIRCLE_TAGS[name] || '';
    const em = document.createElement('div');
    em.className = 'gal-standee-emo';
    em.textContent = emo;
    card.appendChild(av);
    card.appendChild(nm);
    if (sub.textContent) card.appendChild(sub);
    card.appendChild(em);
    return card;
  }

  function ensureSpriteCard(slot) {
    let card = slot.querySelector(':scope > .gal-sprite-card');
    if (!card) {
      card = document.createElement('div');
      card.className = 'gal-sprite-card';
      while (slot.firstChild) card.appendChild(slot.firstChild);
      slot.appendChild(card);
    }
    return card;
  }

  function triggerDrv3CardAnim(card, animName) {
    if (!card || !animName) return;
    const allDrv3 = [
      'drv3-anim-popup', 'drv3-anim-popdown', 'drv3-anim-pop',
      'drv3-anim-flip', 'drv3-anim-cutin', 'drv3-anim-shake',
      'drv3-anim-jump', 'drv3-anim-nod', 'drv3-anim-recoil',
      'drv3-anim-lean', 'drv3-anim-sway', 'drv3-anim-shakehead',
      'drv3-anim-walk-r', 'drv3-anim-walk-l', 'drv3-anim-dash-r', 'drv3-anim-dash-l',
      'drv3-anim-walk', 'drv3-anim-dash', 'drv3-anim-dodge', 'drv3-anim-pounce',
      'drv3-anim-pan-l', 'drv3-anim-pan-r'
    ];
    allDrv3.forEach(c => card.classList.remove(c));
    void card.offsetWidth;
    card.classList.add('drv3-anim-' + animName);
  }

  const EMOTE_FX_MAP = Object.freeze({
    bang:  { cls: 'fx-bang',  text: '!' },
    quest: { cls: 'fx-quest', text: '?' },
    heart: { cls: 'fx-heart', text: '♥' },
    note:  { cls: 'fx-note',  text: '♪' },
    anger: { cls: 'fx-anger', text: '💢' },
    sweat: { cls: 'fx-sweat', text: '💧' }
  });

  function resolveAutoEmoteFx(emo) {
    if (emo === '惊讶') return 'bang';
    if (emo === '思考') return 'quest';
    if (emo === '害羞') return 'heart';
    if (emo === '大笑' || emo === '得意') return 'note';
    if (emo === '生气' || emo === '愤怒') return 'anger';
    if (emo === '汗颜') return 'sweat';
    return '';
  }

  function spawnEmoteFx(slot, fxKey) {
    const info = EMOTE_FX_MAP[fxKey];
    if (!slot || !info) return;
    slot.querySelectorAll('.gal-emote-fx').forEach(el => el.remove());
    const badge = document.createElement('div');
    badge.className = 'gal-emote-fx ' + info.cls;
    badge.textContent = info.text;
    slot.appendChild(badge);
    setTimeout(() => { if (badge.parentNode) badge.remove(); }, 1220);
  }

  function renderSlotMedia(slot, name, asset, emo) {
    const host = ensureSpriteCard(slot);
    const fallbackToStaticImg = () => {
      host.innerHTML = '';
      const embSp = getEmbeddedSprite(asset.sprite, name);
      if (asset.sprite || embSp) {
        const img = document.createElement('img');
        img.className = 'gal-sprite-img' + (IS_IOS_WEBKIT ? ' is-ios-breath' : '');
        img.alt = name;
        img.onerror = function () {
          if (embSp && img.dataset.fbUsed !== '1') {
            img.dataset.fbUsed = '1';
            img.src = embSp;
            return;
          }
          host.innerHTML = '';
          host.appendChild(buildStandeeCard(name, asset, emo));
        };
        img.src = asset.sprite || embSp;
        host.appendChild(img);
      } else {
        host.appendChild(buildStandeeCard(name, asset, emo));
      }
    };

    if (asset.dynamicVideo && !isStaticSpriteOnly()) {
      const targetUrl = asset.dynamicVideo;
      const slotEl = host.closest ? host.closest('.gal-sprite-slot') : null;
      const shouldPause = Boolean(document.hidden || isSlotHiddenForVideo(slotEl));
      const curVid = host.querySelector('video.gal-sprite-video:not(.is-incoming)');
      if (curVid && curVid.dataset.src === targetUrl) {
        host.querySelectorAll('video.gal-sprite-video.is-incoming').forEach(disposeVideoEl);
        if (shouldPause) {
          if (!curVid.paused) { try { curVid.pause(); } catch (_) {} }
        } else if (curVid.paused) {
          const p = curVid.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
        return;
      }

      // 清理尚未完成的旧预加载节点并立刻归还硬件视频解码器
      host.querySelectorAll('video.gal-sprite-video.is-incoming').forEach(disposeVideoEl);

      const nextVid = document.createElement('video');
      nextVid.className = 'gal-sprite-video' + (curVid ? ' is-incoming' : '');
      nextVid.autoplay = !shouldPause;
      nextVid.loop = true;
      nextVid.muted = true;
      nextVid.playsInline = true;
      nextVid.preload = 'auto';
      if (!shouldPause) nextVid.setAttribute('autoplay', '');
      nextVid.setAttribute('loop', '');
      nextVid.setAttribute('muted', '');
      nextVid.setAttribute('playsinline', '');
      nextVid.dataset.src = targetUrl;
      nextVid.src = targetUrl;

      let settled = false;
      const promote = () => {
        if (settled || !nextVid.parentNode) return;
        settled = true;
        // 同呼吸相位无缝续接：全部 10 表情共享 4.00s 呼吸波形，切换表情时胸廓起伏零跳变
        try {
          if (curVid && Number.isFinite(curVid.currentTime) && curVid.currentTime > 0 && Number.isFinite(nextVid.duration) && nextVid.duration > 0.2) {
            nextVid.currentTime = curVid.currentTime % nextVid.duration;
          }
        } catch (_) {}
        nextVid.classList.remove('is-incoming');
        Array.from(host.children).forEach(ch => {
          if (ch !== nextVid) {
            if (ch.tagName === 'VIDEO') disposeVideoEl(ch);
            else ch.remove();
          }
        });
        const nowHidden = Boolean(document.hidden || isSlotHiddenForVideo(slotEl));
        if (nowHidden) {
          try { nextVid.pause(); } catch (_) {}
        } else {
          const p = nextVid.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
      };

      nextVid.addEventListener('loadeddata', promote, { once: true });
      nextVid.addEventListener('canplay', promote, { once: true });
      nextVid.onerror = function () {
        if (settled) return;
        settled = true;
        disposeVideoEl(nextVid);
        if (!curVid) fallbackToStaticImg();
      };

      if (!curVid) {
        host.innerHTML = '';
      }
      host.appendChild(nextVid);
      if (!shouldPause) {
        const p = nextVid.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
      return;
    }

    if (asset.sprite) {
      let img = host.querySelector('img.gal-sprite-img');
      if (!img) {
        host.innerHTML = '';
        img = document.createElement('img');
        img.className = 'gal-sprite-img is-ios-breath';
        img.alt = name;
        host.appendChild(img);
      }
      const embSp = getEmbeddedSprite(asset.sprite, name);
      img.onerror = function () {
        if (embSp && img.dataset.fbUsed !== '1') {
          img.dataset.fbUsed = '1';
          img.src = embSp;
          return;
        }
        host.innerHTML = '';
        host.appendChild(buildStandeeCard(name, asset, emo));
      };
      if (img.dataset.src !== asset.sprite) {
        img.dataset.src = asset.sprite;
        img.dataset.fbUsed = '0';
        img.src = asset.sprite;
      }
      return;
    }

    host.innerHTML = '';
    host.appendChild(buildStandeeCard(name, asset, emo));
  }

  function updateActiveSpeakerVideoState(isTalking) {
    if (!stageActive || !activeSpeakerName) return;
    const spritesHost = document.getElementById('galSpritesHost');
    if (!spritesHost) return;
    const slot = Array.from(spritesHost.children).find(el => el.dataset && el.dataset.actor === activeSpeakerName);
    if (!slot) return;
    const cur = scriptLines[currentIdx] || {};
    if (cur.type !== 'dialogue' || cur.speaker !== activeSpeakerName) return;
    const emo = cur.emotion || '默认';
    const stageState = computeStageStateAt(currentIdx);
    const activeOutfit = resolveEffectiveOutfit(activeSpeakerName, stageState);
    const asset = getCharAsset(activeSpeakerName, emo, { isTalking: Boolean(isTalking), outfit: activeOutfit });
    renderSlotMedia(slot, activeSpeakerName, asset, emo);
  }

  function relayoutAllLive2D() {
    if (!stageActive) return;
    const stageEl = document.getElementById('galStage');
    if (!stageEl) return;
    const w = stageEl.clientWidth || 1024;
    const h = stageEl.clientHeight || 576;
    if (pixiApp) pixiApp.renderer.resize(w, h);

    const actors = getActiveStageCast();
    const cur = scriptLines[currentIdx] || {};
    const speaker = cur.type === 'dialogue' ? cur.speaker : '';
    const emo = cur.type === 'dialogue' ? (cur.emotion || '默认') : '默认';
    const stageState = computeStageStateAt(currentIdx);
    const spritesHost = document.getElementById('galSpritesHost');

    actors.forEach((name, idx) => {
      const isSpeaking = speaker === name;
      const tr = stageState.actors[name] || createDefaultActorTransform();
      const effOutfit = resolveEffectiveOutfit(name, stageState);
      const actorEmo = resolveActorEmotion(name, stageState, emo, isSpeaking);
      const asset = getCharAsset(name, actorEmo, { isTalking: isSpeaking && !typingDone, outfit: effOutfit });
      const entry = l2dModels.get(name);
      if (entry && !entry.destroyed) {
        layoutLive2DEntry(entry, idx, actors.length, w, h, asset, isSpeaking, Boolean(speaker), stageState.actors[name], stageState.camera.zoom, true);
        return;
      }
      if (spritesHost) {
        const slot = Array.from(spritesHost.children).find(el => el.dataset && el.dataset.actor === name);
        if (slot) {
          const tr = stageState.actors[name] || createDefaultActorTransform();
          applySlotTransformStyle(slot, idx, actors.length, asset, isSpeaking, Boolean(speaker), tr, stageState.camera.zoom);
        }
      }
    });
    if (pixiApp) pixiApp.stage.sortableChildren = true;
  }

  let pendingStepAnimation = false;

  async function syncStageActors(speaker, emotion, triggerStepAnims) {
    if (triggerStepAnims) {
      pendingStepAnimation = true;
      activeSpeakerName = speaker || '';
    }
    const requestedStepSpeaker = activeSpeakerName;
    const myEpoch = ++syncEpoch;
    const stageState = computeStageStateAt(currentIdx);
    const actors = getActiveStageCast();
    const spritesHost = document.getElementById('galSpritesHost');

    const aura = document.getElementById('galSpeakerAura');
    if (aura) {
      const auraSpeaker = activeSpeakerName;
      const spIdx = actors.indexOf(auraSpeaker);
      const spTr = auraSpeaker ? stageState.actors[auraSpeaker] : null;
      if (spIdx >= 0 && (!spTr || !spTr.hidden)) {
        const asset = getCharAsset(auraSpeaker, auraSpeaker === speaker ? emotion : '默认');
        aura.style.left = (getSlotXRatio(spIdx, actors.length, spTr?.slot) * 100) + '%';
        aura.style.setProperty('--active-aura', asset.color + '44');
        aura.style.opacity = '0.78';
      } else {
        aura.style.opacity = '0';
      }
    }

    Array.from(l2dModels.keys()).forEach(name => {
      if (!actors.includes(name)) {
        destroyLive2DEntry(l2dModels.get(name));
        l2dModels.delete(name);
      }
    });

    const hasAnyL2d = actors.some(name => {
      const baseUrl = getCharAsset(name, emotion).live2dUrl;
      const overrideUrl = stageState.actors[name]?.modelUrl;
      return Boolean(overrideUrl || baseUrl);
    });
    const canvas = document.getElementById('galL2dCanvas');
    const stageEl = document.getElementById('galStage');
    if (!stageEl) return;
    const drv3Enabled = theaterPrefs.drv3Mode !== false;
    if (stageEl) stageEl.classList.toggle('drv3-mode', drv3Enabled);

    if (hasAnyL2d) {
      try {
        if (!pixiApp) setL2dToast('正在初始化 Live2D 舞台…');
        await ensureLive2DSdk();
        if (!stageActive || myEpoch !== syncEpoch) return;
        if (!pixiApp) {
          pixiApp = new window.PIXI.Application({
            view: canvas,
            width: stageEl.clientWidth || 1024,
            height: stageEl.clientHeight || 576,
            transparent: true,
            backgroundAlpha: 0,
            antialias: true,
            autoDensity: true,
            resolution: Math.min(window.devicePixelRatio || 1, 2)
          });
          if (typeof ResizeObserver === 'function') {
            stageResizeObserver = new ResizeObserver(() => relayoutAllLive2D());
            stageResizeObserver.observe(stageEl);
          }
        }
      } catch (_) {
        setL2dToast('Live2D SDK 加载受限，已自动降级动态/静态立绘');
      }
    } else if (pixiApp || l2dModels.size > 0 || l2dLoading.size > 0) {
      destroyLive2DStage(true);
    }

    const w = stageEl.clientWidth || 1024;
    const h = stageEl.clientHeight || 576;
    const triggerForThisRender = Boolean(stageActive && pendingStepAnimation && requestedStepSpeaker === activeSpeakerName);

    const loadResults = await Promise.all(actors.map(async (name, idx) => {
      const isSpeaking = speaker === name;
      const tr = stageState.actors[name] || createDefaultActorTransform();
      const emo = isSpeaking ? (emotion || '默认') : '默认';
      const effOutfit = resolveEffectiveOutfit(name, stageState);
      const baseAsset = getCharAsset(name, emo, { isTalking: isSpeaking, outfit: effOutfit });
      const effectiveUrl = (tr.modelUrl || baseAsset.live2dUrl || '').trim();
      const asset = { ...baseAsset, live2dUrl: effectiveUrl };
      if (effectiveUrl && pixiApp && window.PIXI?.live2d?.Live2DModel) {
        const entry = await loadOrGetLive2DModel(name, effectiveUrl, myEpoch);
        return { name, idx, isSpeaking, emo, asset, tr, entry };
      }
      if (l2dModels.has(name)) {
        destroyLive2DEntry(l2dModels.get(name));
        l2dModels.delete(name);
      }
      return { name, idx, isSpeaking, emo, asset, tr, entry: null };
    }));

    if (!stageActive || myEpoch !== syncEpoch) return;

    if (pixiApp) {
      const validSet = new Set(Array.from(l2dModels.values()).map(e => e.model));
      pixiApp.stage.children.slice().forEach(ch => {
        if (!validSet.has(ch)) {
          pixiApp.stage.removeChild(ch);
          try { ch.destroy(); } catch (_) {}
        }
      });
    }

    const existingSlots = new Map();
    Array.from(spritesHost.children).forEach(el => {
      if (el.dataset && el.dataset.actor) existingSlots.set(el.dataset.actor, el);
      else el.remove();
    });
    const activeDomActors = new Set();

    let anyL2dLoaded = false;
    const debugSnapshot = {};

    const orderedActors = (Array.isArray(stageState.actorOrder) && stageState.actorOrder.length)
      ? stageState.actorOrder.filter(n => actors.includes(n)).concat(actors.filter(n => !stageState.actorOrder.includes(n)))
      : actors;
    const visibleActors = orderedActors.filter(n => !(stageState.actors[n] && (stageState.actors[n].hidden || stageState.actors[n]._unentered)));
    // 智能场景构图：若触发「群聚贴贴（huddle）」则退出转盘、全员紧凑堆叠同框并防止完全遮挡；否则 >=4 人自动启用弹丸V3转盘甩镜
    const useHuddleMode = Boolean(stageState.huddle && visibleActors.length >= 2);
    const useDrv3CrowdCam = Boolean(!useHuddleMode && drv3Enabled && visibleActors.length >= 4);
    if (stageEl) {
      stageEl.classList.toggle('drv3-huddle-mode', useHuddleMode);
      stageEl.classList.toggle('drv3-crowd-cam', useDrv3CrowdCam);
    }

    let crowdFocusActor = '';
    let crowdFocusIdx = 0;
    let crowdPanDir = 0; // +1: 镜头向右甩（人物向左移动进入C位）, -1: 镜头向左甩（人物向右移动进入C位）
    if (useHuddleMode) {
      if (speaker && visibleActors.includes(speaker)) {
        crowdFocusActor = speaker;
      } else if (lastDrv3FocusActor && visibleActors.includes(lastDrv3FocusActor)) {
        crowdFocusActor = lastDrv3FocusActor;
      } else {
        crowdFocusActor = visibleActors[0] || '';
      }
      crowdFocusIdx = Math.max(0, visibleActors.indexOf(crowdFocusActor));
      if (crowdFocusActor) lastDrv3FocusActor = crowdFocusActor;
      if (stageEl) {
        stageEl.style.removeProperty('--drv3-bg-pan');
        stageEl.classList.remove('drv3-pan-l', 'drv3-pan-r');
      }
      if (aura && speaker && visibleActors.includes(speaker)) {
        aura.style.left = '50%';
      }
    } else if (useDrv3CrowdCam) {
      const prevFocusIdx = lastDrv3FocusActor ? visibleActors.indexOf(lastDrv3FocusActor) : -1;
      if (speaker && visibleActors.includes(speaker)) {
        crowdFocusActor = speaker;
      } else if (lastDrv3FocusActor && visibleActors.includes(lastDrv3FocusActor)) {
        crowdFocusActor = lastDrv3FocusActor;
      } else {
        crowdFocusActor = visibleActors[0] || '';
      }
      crowdFocusIdx = Math.max(0, visibleActors.indexOf(crowdFocusActor));

      const focusChanged = Boolean(crowdFocusActor && lastDrv3FocusActor && crowdFocusActor !== lastDrv3FocusActor);
      if (focusChanged && prevFocusIdx >= 0) {
        const ringDelta = calcDrv3RingOffset(crowdFocusIdx, prevFocusIdx, visibleActors.length);
        crowdPanDir = ringDelta >= 0 ? 1 : -1;
      }
      lastDrv3FocusActor = crowdFocusActor;

      // 背景联动视差横向甩镜（-4.5% ~ +4.5%）+ 甩镜速度线叠层
      if (stageEl) {
        const ratio = visibleActors.length > 1 ? (crowdFocusIdx / (visibleActors.length - 1)) : 0.5;
        const panPct = ((0.5 - ratio) * 9.0).toFixed(2) + '%';
        stageEl.style.setProperty('--drv3-bg-pan', panPct);
        if (focusChanged && effectiveTriggerAnims && crowdPanDir !== 0) {
          stageEl.classList.remove('drv3-pan-l', 'drv3-pan-r');
          void stageEl.offsetWidth;
          stageEl.classList.add(crowdPanDir > 0 ? 'drv3-pan-l' : 'drv3-pan-r');
          setTimeout(() => stageEl.classList.remove('drv3-pan-l', 'drv3-pan-r'), 390);
        }
      }
      if (aura && speaker && visibleActors.includes(speaker)) {
        aura.style.left = '50%';
      }
      if (focusChanged && effectiveTriggerAnims) {
        WsTheaterAudio.playCameraPan();
      }
    } else if (stageEl) {
      stageEl.style.removeProperty('--drv3-bg-pan');
      stageEl.classList.remove('drv3-pan-l', 'drv3-pan-r');
      if (speaker) lastDrv3FocusActor = speaker;
    }

    const effectiveTriggerAnims = triggerForThisRender;
    if (triggerForThisRender) {
      pendingStepAnimation = false;
      if (stageState.cameraAnims.length > 0) triggerStageCameraEffects(stageState.cameraAnims);
    }
    for (const item of loadResults) {
      const { name, idx, isSpeaking, emo, asset, tr, entry } = item;
      const vIdx = visibleActors.indexOf(name);
      const layoutIdx = vIdx >= 0 ? vIdx : idx;
      const layoutTotal = visibleActors.length > 0 ? visibleActors.length : actors.length;
      const stepAnim = effectiveTriggerAnims ? stageState.stepAnims[name] : null;
      const stepMotion = effectiveTriggerAnims ? stageState.stepMotions[name] : null;
      let drv3Ring = null;
      if (useHuddleMode && vIdx >= 0 && !tr.hidden) {
        drv3Ring = getHuddlePlacement(vIdx, visibleActors.length, crowdFocusIdx);
      } else if (useDrv3CrowdCam && vIdx >= 0 && !tr.hidden) {
        drv3Ring = getDrv3RingPlacement(calcDrv3RingOffset(vIdx, crowdFocusIdx, visibleActors.length));
        if (drv3Ring && tr.cluster && name !== crowdFocusActor) {
          const isHug = tr.cluster === 'hug';
          const sideSign = drv3Ring.xRatio < 0.5 ? -1 : 1;
          drv3Ring = {
            xRatio: 0.50 + sideSign * (isHug ? 0.095 : 0.135),
            zIndex: 11,
            ringClass: 'drv3-ring-0',
            sideClass: '',
            opacityMul: 1
          };
        }
      }

      debugSnapshot[name] = {
        slot: tr.slot || 'auto',
        cluster: tr.cluster || '',
        xRatio: drv3Ring ? drv3Ring.xRatio : tr.xRatioOverride,
        scaleMul: tr.scaleMul,
        dx: tr.dx,
        dy: tr.dy,
        rotDeg: tr.rotDeg,
        flipX: tr.flipX,
        alpha: tr.hidden ? 0 : (drv3Ring ? tr.alpha * drv3Ring.opacityMul : tr.alpha),
        hidden: tr.hidden,
        anim: stepAnim || '',
        media: (entry && entry.model && !entry.destroyed) ? 'live2d' : (asset.dynamicVideo ? 'video' : (asset.sprite ? 'sprite' : 'standee'))
      };

      if (entry && entry.model && !entry.destroyed) {
        anyL2dLoaded = true;
        const snapNow = Boolean(entry.justCreated);
        entry.justCreated = false;
        layoutLive2DEntry(entry, layoutIdx, layoutTotal, w, h, asset, isSpeaking, Boolean(speaker), tr, stageState.camera.zoom, snapNow);
        applyEmotionToEntry(entry, emo, tr.customExp);
        if (stepAnim) triggerEntryAnimation(entry, stepAnim);
        if (stepMotion) triggerLive2DMotion(entry, stepMotion);
        continue;
      }

      // 尚未正式登场的角色不提前创建立绘槽位
      if (tr._unentered) continue;

      activeDomActors.add(name);
      let slot = existingSlots.get(name);
      const isNewSlot = !slot;
      if (!slot) {
        slot = document.createElement('div');
        slot.dataset.actor = name;
        spritesHost.appendChild(slot);
      }

      const prevHidden = slot.dataset.drv3Hidden === '1';
      const prevOutfit = slot.dataset.drv3Outfit || '';
      const prevEmo = slot.dataset.drv3Emo || '';
      const prevSpeaking = slot.dataset.drv3Speaking === '1';
      const prevFlipX = slot.dataset.drv3FlipX === '1';
      const curFlipX = Boolean(tr.flipX);
      const prevLeftPct = slot.dataset.prevLeftPct != null ? parseFloat(slot.dataset.prevLeftPct) : NaN;
      const curOutfit = resolveEffectiveOutfit(name, stageState) || '';
      const curLeftPct = drv3Ring
        ? (drv3Ring.xRatio * 100)
        : (getSlotXRatio(layoutIdx, layoutTotal, tr.slot, tr.xRatioOverride) * 100);
      const moveDelta = Number.isFinite(prevLeftPct) ? (curLeftPct - prevLeftPct) : 0;

      const baseClasses = 'gal-sprite-slot ' + getSlotClass(layoutIdx, layoutTotal, tr.slot) +
        (speaker ? (isSpeaking ? ' is-speaking' : ' is-dim') : '') +
        (curFlipX ? ' is-flipped' : '') +
        (drv3Ring ? (' ' + drv3Ring.ringClass + (drv3Ring.sideClass ? (' ' + drv3Ring.sideClass) : '')) : '');
      // 转盘跨圈回绕保护：从最左画外绕到最右画外（|moveDelta| > 75%）时瞬间归位，严禁横穿屏幕中央穿帮
      const isWrapAround = Boolean(useDrv3CrowdCam && !isNewSlot && Number.isFinite(prevLeftPct) && Math.abs(moveDelta) > 75);
      slot.className = baseClasses + (isWrapAround ? ' drv3-no-trans' : '');
      if (stepAnim && !drv3Enabled && /^(jump|shake|nod|recoil)$/.test(stepAnim)) {
        void slot.offsetWidth;
        slot.classList.add('gal-anim-' + stepAnim);
      }

      applySlotTransformStyle(slot, layoutIdx, layoutTotal, asset, isSpeaking, Boolean(speaker), tr, stageState.camera.zoom, drv3Ring);
      if (isWrapAround) {
        void slot.offsetWidth;
        slot.classList.remove('drv3-no-trans');
      }
      renderSlotMedia(slot, name, asset, emo);

      const card = ensureSpriteCard(slot);
      const isMoveAnim = Boolean(stepAnim && /^(walk|dash|dodge|pounce)$/.test(stepAnim));
      const explicitFx = (stepAnim && stepAnim.startsWith('fx_')) ? stepAnim.slice(3) : '';

      if (drv3Enabled) {
        let drv3Anim = '';
        let sfxKind = '';

        if (tr.hidden || stepAnim === 'exit' || stepAnim === 'popdown') {
          if (!prevHidden || stepAnim === 'exit' || stepAnim === 'popdown') {
            drv3Anim = 'popdown';
            sfxKind = 'popdown';
          }
        } else if (isNewSlot || prevHidden || stepAnim === 'enter' || stepAnim === 'popup') {
          drv3Anim = 'popup';
          sfxKind = 'popup';
        } else if (stepAnim === 'flip' || (!isNewSlot && (prevOutfit !== curOutfit || prevFlipX !== curFlipX))) {
          drv3Anim = 'flip';
          sfxKind = 'flip';
        } else if (stepAnim === 'cutin') {
          drv3Anim = 'cutin';
          sfxKind = 'cutin';
          triggerStageCameraEffects(['shake', 'flash']);
        } else if (isMoveAnim) {
          if (stepAnim === 'walk') drv3Anim = moveDelta < -1 ? 'walk-l' : 'walk-r';
          else if (stepAnim === 'dash') drv3Anim = moveDelta < -1 ? 'dash-l' : 'dash-r';
          else drv3Anim = stepAnim;
          if (stepAnim === 'dash' || stepAnim === 'pounce') sfxKind = 'flip';
          else if (stepAnim === 'dodge') sfxKind = 'pop';
        } else if (stepAnim && /^(jump|shake|nod|recoil|lean|sway|shakehead)$/.test(stepAnim)) {
          drv3Anim = stepAnim;
          if (stepAnim === 'jump' || stepAnim === 'recoil') sfxKind = 'pop';
        } else if (useDrv3CrowdCam && crowdPanDir !== 0 && isSpeaking && effectiveTriggerAnims) {
          // 多人转盘甩镜到达C位：按甩镜方向触发高速惯性刹停锁定（而非原地走路颠簸）
          drv3Anim = crowdPanDir > 0 ? 'pan-l' : 'pan-r';
        } else if (!useDrv3CrowdCam && !isNewSlot && !prevHidden && Math.abs(moveDelta) >= 6) {
          // 非转盘模式下，角色自身主动横向移动自动触发脚步起伏 / 冲刺走位
          if (Math.abs(moveDelta) >= 22) {
            drv3Anim = moveDelta > 0 ? 'dash-r' : 'dash-l';
          } else {
            drv3Anim = moveDelta > 0 ? 'walk-r' : 'walk-l';
          }
        } else if (effectiveTriggerAnims && isSpeaking && (!prevSpeaking || prevEmo !== emo)) {
          drv3Anim = 'pop';
          sfxKind = 'pop';
        }

        if (drv3Anim) {
          triggerDrv3CardAnim(card, drv3Anim);
          if (sfxKind && effectiveTriggerAnims) {
            WsTheaterAudio.playPaperSnap(sfxKind);
          }
        }
      } else if (isMoveAnim) {
        const animName = stepAnim === 'walk'
          ? (moveDelta < -1 ? 'walk-l' : 'walk-r')
          : (stepAnim === 'dash' ? (moveDelta < -1 ? 'dash-l' : 'dash-r') : stepAnim);
        triggerDrv3CardAnim(card, animName);
      } else if (!isNewSlot && !prevHidden && !tr.hidden && Math.abs(moveDelta) >= 8) {
        triggerDrv3CardAnim(card, moveDelta > 0 ? 'walk-r' : 'walk-l');
      }

      // 头顶漫画情绪符号气泡（显式指令或强情绪变化自动轻量弹出）
      if (effectiveTriggerAnims && !tr.hidden) {
        if (explicitFx) {
          spawnEmoteFx(slot, explicitFx);
        } else if (isSpeaking && (!prevSpeaking || prevEmo !== emo)) {
          const autoFx = resolveAutoEmoteFx(emo);
          if (autoFx) spawnEmoteFx(slot, autoFx);
        }
      }

      slot.dataset.drv3Hidden = tr.hidden ? '1' : '0';
      slot.dataset.drv3Outfit = curOutfit;
      slot.dataset.drv3Emo = emo || '默认';
      slot.dataset.drv3Speaking = isSpeaking ? '1' : '0';
      slot.dataset.drv3FlipX = curFlipX ? '1' : '0';
      slot.dataset.prevLeftPct = curLeftPct.toFixed(1);
    }

    existingSlots.forEach((el, actorName) => {
      if (!activeDomActors.has(actorName)) el.remove();
    });

    stageEl.dataset.l2dSummary = JSON.stringify(debugSnapshot);
    if (pixiApp) pixiApp.stage.sortableChildren = true;
    if (anyL2dLoaded) setL2dToast('');
  }

  // ==================== 打字机与舞台交互 ====================
  let preloadCleanupFn = null;
  function clearTimers() {
    if (typingTimer) { clearTimeout(typingTimer); typingTimer = null; }
    if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
    if (typeof preloadCleanupFn === 'function') { try { preloadCleanupFn(); } catch (_) {} }
  }

  function resolveDialogueTextFx(item, stageState) {
    if (stageState && stageState.stepTextFx) return stageState.stepTextFx;
    const text = String((item && item.text) || '');
    const sp = item && item.type === 'dialogue' ? item.speaker : '';
    const emo = item && item.type === 'dialogue' ? (item.emotion || '默认') : '';
    const spAnim = sp && stageState && stageState.stepAnims ? stageState.stepAnims[sp] : '';
    if (spAnim === 'cutin' || /[！!]{2,}|！？|？！/.test(text)) return 'impact';
    if ((emo === '生气' || emo === '愤怒' || emo === '惊讶') && /[！!]/.test(text)) return 'shake';
    if (spAnim === 'shake' || (emo === '悲伤' && /…/.test(text))) return 'tremble';
    if (spAnim === 'jump' || emo === '大笑' || emo === '兴奋') return 'bounce';
    return '';
  }

  function applyDialogueTextFx(fxKind) {
    const contentEl = document.getElementById('galTextContent');
    const dockInner = document.getElementById('galDialogueInner');
    const allFx = ['text-fx-shake', 'text-fx-impact', 'text-fx-tremble', 'text-fx-bounce'];
    if (contentEl) {
      allFx.forEach(c => contentEl.classList.remove(c));
      if (fxKind) {
        void contentEl.offsetWidth;
        contentEl.classList.add('text-fx-' + fxKind);
      }
    }
    if (dockInner) {
      dockInner.classList.remove('dock-fx-shake');
      if (fxKind === 'shake' || fxKind === 'impact') {
        void dockInner.offsetWidth;
        dockInner.classList.add('dock-fx-shake');
      }
    }
  }

  function startTypewriter(text, speakerName, textFx) {
    clearTimers();
    typingFullText = text;
    typingPos = 0;
    typingDone = false;
    currentCharIsPause = false;
    const contentEl = document.getElementById('galTextContent');
    contentEl.textContent = '';
    applyDialogueTextFx(textFx || '');

    function tick() {
      if (typingPos >= typingFullText.length) {
        typingDone = true;
        currentCharIsPause = true;
        updateActiveSpeakerVideoState(false);
        const _hint0 = document.getElementById('galHintText');
        if (_hint0) _hint0.textContent =
          currentIdx >= scriptLines.length - 1 ? '演出完毕 · 点击重播' : '点击继续';
        if (autoPlay && currentIdx < scriptLines.length - 1) {
          autoTimer = setTimeout(() => { if (stageActive && autoPlay) showLine(currentIdx + 1); }, theaterPrefs.autoDelayMs || 1650);
        } else if (theaterPrefs.autoClose && currentIdx >= scriptLines.length - 1 && stageActive) {
          const closeIdx = currentIdx;
          autoTimer = setTimeout(() => {
            if (stageActive && currentIdx === closeIdx && typingDone) exitStage();
          }, 2200);
        }
        return;
      }
      const ch = typingFullText[typingPos++];
      contentEl.textContent += ch;
      if (ch && !/\s/.test(ch)) {
        WsTheaterAudio.playTypeTick(speakerName || '');
      }
      const baseMs = theaterPrefs.typeSpeedMs || 36;
      const isMajor = /[。！？…\n]/.test(ch);
      const isMinor = /[，、；：—]/.test(ch);
      currentCharIsPause = isMajor || isMinor;
      typingTimer = setTimeout(tick, isMajor ? Math.round(baseMs * 3.4) : (isMinor ? Math.round(baseMs * 2.1) : baseMs));
    }
    tick();
  }

  function finishTypewriterNow() {
    clearTimers();
    typingDone = true;
    currentCharIsPause = true;
    updateActiveSpeakerVideoState(false);
    const _tc = document.getElementById('galTextContent');
    if (_tc) _tc.textContent = typingFullText;
    const _ht = document.getElementById('galHintText');
    if (_ht) _ht.textContent =
      currentIdx >= scriptLines.length - 1 ? '演出完毕 · 点击重播' : '点击继续';
  }

  function renderStageLogList() {
    const list = document.getElementById('logList');
    if (!list) return;
    list.innerHTML = '';
    scriptLines.forEach((item, idx) => {
      const div = document.createElement('div');
      div.className = 'log-item' + (idx === currentIdx ? ' current' : '');
      const sp = document.createElement('div');
      sp.className = 'log-speaker';
      sp.textContent = item.type === 'dialogue'
        ? (item.speaker + '（' + (item.emotion || '默认') + '）')
        : (item.type === 'stage' ? '【L2D 舞台变换】' : '【旁白】');
      if (item.type === 'dialogue') sp.style.color = getCharAsset(item.speaker, item.emotion).color;
      const tx = document.createElement('div');
      tx.className = 'log-text';
      tx.textContent = item.text;
      div.appendChild(sp);
      div.appendChild(tx);
      div.addEventListener('click', () => {
        const _lm = document.getElementById('stageLogModal');
        if (_lm) _lm.classList.remove('open');
        showLine(idx);
      });
      list.appendChild(div);
    });
  }

  function matchBackdropInText(list, text, weight) {
    if (!text) return null;
    let bestItem = null;
    let bestScore = 0;
    let bestLastPos = -1;
    for (const item of list) {
      if (!item || !(item.file || item.url) || !Array.isArray(item.keywords)) continue;
      let score = 0;
      let lastPos = -1;
      for (const kw of item.keywords) {
        if (!kw) continue;
        const pos = text.lastIndexOf(kw);
        if (pos >= 0) {
          score += weight;
          if (pos + kw.length > lastPos) lastPos = pos + kw.length;
        }
      }
      if (score > bestScore || (score > 0 && score === bestScore && lastPos > bestLastPos)) {
        bestScore = score;
        bestLastPos = lastPos;
        bestItem = item;
      }
    }
    return bestItem ? { item: bestItem, score: bestScore } : null;
  }

  function resolveStageBackdropMeta(lineIdx) {
    const list = Array.isArray(ADAPTER.backdrops) ? ADAPTER.backdrops : [];
    const pickBgFile = (it) => (it && (it.file || it.url)) || '';
    if (Array.isArray(scriptLines) && scriptLines.length > 0) {
      const anchor = Math.max(0, Math.min(scriptLines.length - 1,
        typeof lineIdx === 'number' ? lineIdx : (Number(currentIdx) || 0)));
      // 优先从当前台词向前回溯旁白里的真实地点转场（避免人物对话中提到未来目标地误切背景）
      for (let i = anchor; i >= 0; i--) {
        const line = scriptLines[i];
        if (!line || line.type !== 'narration') continue;
        const hit = matchBackdropInText(list, String(line.text || ''), 3);
        if (hit && hit.score > 0) {
          return { id: hit.item.id || '', name: hit.item.name || '', url: resolveAssetUrl(pickBgFile(hit.item)) };
        }
      }
      for (let i = anchor + 1; i < scriptLines.length; i++) {
        const line = scriptLines[i];
        if (!line || line.type !== 'narration') continue;
        const hit = matchBackdropInText(list, String(line.text || ''), 3);
        if (hit && hit.score > 0) {
          return { id: hit.item.id || '', name: hit.item.name || '', url: resolveAssetUrl(pickBgFile(hit.item)) };
        }
      }
      // 仅当整段旁白都未交代地点时，再回退检索对白中的地点关键词
      for (let i = anchor; i >= 0; i--) {
        const line = scriptLines[i];
        if (!line) continue;
        const hit = matchBackdropInText(list, String(line.text || ''), 1);
        if (hit && hit.score > 0) {
          return { id: hit.item.id || '', name: hit.item.name || '', url: resolveAssetUrl(pickBgFile(hit.item)) };
        }
      }
      for (let i = anchor + 1; i < scriptLines.length; i++) {
        const line = scriptLines[i];
        if (!line) continue;
        const hit = matchBackdropInText(list, String(line.text || ''), 1);
        if (hit && hit.score > 0) {
          return { id: hit.item.id || '', name: hit.item.name || '', url: resolveAssetUrl(pickBgFile(hit.item)) };
        }
      }
    }
    if (typeof ADAPTER.defaultBackdrop === 'string' && ADAPTER.defaultBackdrop.trim()) {
      const defFile = ADAPTER.defaultBackdrop.trim();
      const matched = list.find(x => x && pickBgFile(x) === defFile);
      return { id: (matched && matched.id) || (ADAPTER.defaultBackdropId || 'default'), name: (matched && matched.name) || '', url: resolveAssetUrl(defFile) };
    }
    if (list.length > 0 && pickBgFile(list[0])) {
      return { id: list[0].id || 'default', name: list[0].name || '', url: resolveAssetUrl(pickBgFile(list[0])) };
    }
    return { id: '', name: '', url: '' };
  }

  function detectStageAtmosphere(bgId, lineIdx) {
    const hasLines = Array.isArray(scriptLines) && scriptLines.length > 0;
    const anchor = hasLines
      ? Math.max(0, Math.min(scriptLines.length - 1, typeof lineIdx === 'number' ? lineIdx : (Number(currentIdx) || 0)))
      : 0;
    let isRain = false;
    let timeCls = '';
    const pickFromLines = (onlyNarration) => {
      for (let i = anchor; i >= 0; i--) {
        const ln = scriptLines[i];
        if (!ln || (onlyNarration && ln.type !== 'narration')) continue;
        const t = String(ln.text || '');
        if (!t) continue;
        if (/(下雨|暴雨|太阳雨|雨丝|台风|雨水|撑伞|躲雨)/.test(t)) { isRain = true; break; }
        if (/(雨停|晴空|放晴|阳光|烈日|毒日头)/.test(t)) { break; }
      }
      for (let i = anchor; i >= 0; i--) {
        const ln = scriptLines[i];
        if (!ln || (onlyNarration && ln.type !== 'narration')) continue;
        const t = String(ln.text || '');
        if (!t) continue;
        if (/(夏夜|夜训|夜晚|晚上|路灯|星空|夜风|深夜|睡前|夜幕)/.test(t)) { timeCls = 'atmo-night'; break; }
        if (/(傍晚|黄昏|晚霞|夕阳|日落|落日)/.test(t)) { timeCls = 'atmo-dusk'; break; }
        if (/(清晨|早功|早晨|晨练|上午|早霞|晨雾)/.test(t)) { timeCls = 'atmo-morning'; break; }
        if (/(午后|下午|正午|烈日|毒日头)/.test(t)) { timeCls = 'atmo-afternoon'; break; }
      }
    };
    if (hasLines) {
      pickFromLines(true);
      if (!timeCls && !isRain) pickFromLines(false);
    }
    if (!timeCls && bgId === 'dojo_night') timeCls = 'atmo-night';
    else if (!timeCls && bgId === 'dojo_morning') timeCls = 'atmo-morning';
    return { isRain, timeCls };
  }

  function applyStageBackdrop(lineIdx) {
    const bgEl = document.querySelector('#galStage .gal-bg');
    if (!bgEl) return;
    const meta = resolveStageBackdropMeta(lineIdx);
    const embBg = meta.id ? getEmbeddedBg(meta.id) : '';
    const atmo = detectStageAtmosphere(meta.id, lineIdx);
    const prevKey = bgEl.dataset.wsBgKey || '';
    const nextKey = (meta.id || '') + '|' + (meta.url || '') + '|' + (atmo.isRain ? '1' : '0');
    const layers = [];
    if (meta.url) {
      const localBg = localAssetMap.get(meta.url) || meta.url;
      layers.push('url("' + localBg.replace(/"/g, '\\"') + '")');
    }
    if (embBg) layers.push('url("' + embBg + '")');
    if (layers.length) {
      bgEl.style.backgroundImage = layers.join(', ');
      bgEl.classList.add('has-photo');
    } else {
      bgEl.style.backgroundImage = '';
      bgEl.classList.remove('has-photo');
    }
    const atmoEl = document.getElementById('galAtmoOverlay');
    if (atmoEl) {
      atmoEl.className = 'gal-atmo-overlay' + (atmo.timeCls ? ' ' + atmo.timeCls : '') + (atmo.isRain ? ' atmo-rain' : '');
    }
    bgEl.dataset.wsBgKey = nextKey;
    if (stageActive && prevKey !== nextKey) {
      WsTheaterAudio.startAmbient(meta.id, atmo.isRain);
    }
  }

  function applyAvatarHeadFraming(img) {
    if (!img) return;
    const nw = img.naturalWidth || 0;
    const nh = img.naturalHeight || 0;
    if (!nw || !nh) return;
    const ratio = nh / nw;
    img.classList.toggle('is-expr-tall', ratio >= 1.7);
    img.classList.toggle('is-expr-wide', ratio >= 1.25 && ratio < 1.7);
  }

  function showLine(index, { redrawOnly = false } = {}) {
    if (scriptLines.length === 0) return;
    currentIdx = Math.max(0, Math.min(scriptLines.length - 1, index));
    applyStageBackdrop(currentIdx);
    // 推进剧情时提前预热后续 1-3 句对应的换装立绘与口型差分
    for (let k = currentIdx + 1; !redrawOnly && k <= Math.min(scriptLines.length - 1, currentIdx + 3); k++) {
      collectOutfitAssetsForBeat(k, { staticOnly: false, highPriority: true });
    }
    const item = scriptLines[currentIdx];

    const _stageEl0 = document.getElementById('galStage');
    const _dockEl0 = document.getElementById('galDialogueDock');
    if (_dockEl0) _dockEl0.style.display = MODULES.dialogueBox === false ? 'none' : '';
    if (_stageEl0) _stageEl0.classList.toggle('st-no-dialogue-box', MODULES.dialogueBox === false);
    const _progTxt = document.getElementById('stageProgressText');
    if (_progTxt) _progTxt.textContent = (currentIdx + 1) + ' / ' + scriptLines.length;
    const _progFill = document.getElementById('galProgressFill');
    if (_progFill) _progFill.style.width = (((currentIdx + 1) / scriptLines.length) * 100) + '%';

    const dockInner = document.getElementById('galDialogueInner');
    const dockAvatar = document.getElementById('galDockAvatar');
    const dockAvatarImg = document.getElementById('galDockAvatarImg');
    const dockAvatarFb = document.getElementById('galDockAvatarFb');
    if (dockAvatarImg) {
      dockAvatarImg.onload = function () {
        this.classList.toggle('is-tall-sprite', this.naturalHeight > this.naturalWidth * 1.4);
      };
    }
    const nameplate = document.getElementById('galNameplate');
    const emoTag = document.getElementById('galEmoTag');
    const metaTag = document.getElementById('galMetaTag');

    const cueLabels = [];
    (item.cues || []).forEach(c => {
      if (c.labels && c.labels.length) {
        if (item.type === 'dialogue' && c.target === item.speaker) cueLabels.push(...c.labels);
        else cueLabels.push(c.target + ':' + c.labels.join('/'));
      }
    });

    if (item.type === 'dialogue') {
      const outfit = resolveEffectiveOutfit(item.speaker, computeStageStateAt(currentIdx));
      const asset = getCharAsset(item.speaker, item.emotion, { outfit });
      if (dockInner) dockInner.style.setProperty('--char-color', asset.color);
      if (nameplate) { nameplate.classList.remove('is-narr'); nameplate.textContent = item.speaker; nameplate.style.setProperty('--char-color', asset.color); }

      if (dockAvatar) {
        dockAvatar.classList.remove('is-hidden');
        if (dockAvatarImg && dockAvatarFb) {
          const embAv = getEmbeddedAvatar(item.speaker, item.emotion, asset.avatarOutfit);
          const primaryAv = asset.avatar || embAv;
          if (primaryAv) {
            dockAvatarImg.style.display = 'block';
            dockAvatarFb.style.display = 'none';
            if (dockAvatarImg.dataset.src !== primaryAv) {
              dockAvatarImg.dataset.src = primaryAv;
              dockAvatarImg.dataset.fbUsed = '0';
              dockAvatarImg.classList.remove('is-expr-tall', 'is-expr-wide');
              dockAvatarImg.onload = function () { applyAvatarHeadFraming(dockAvatarImg); };
              dockAvatarImg.src = primaryAv;
              if (dockAvatarImg.complete && dockAvatarImg.naturalWidth > 0) applyAvatarHeadFraming(dockAvatarImg);
            }
            dockAvatarImg.alt = item.speaker;
            dockAvatarImg.onerror = function () {
              if (embAv && dockAvatarImg.dataset.fbUsed !== '1') {
                dockAvatarImg.dataset.fbUsed = '1';
                dockAvatarImg.src = embAv;
                return;
              }
              dockAvatarImg.style.display = 'none';
              dockAvatarFb.style.display = 'flex';
              dockAvatarFb.textContent = item.speaker.slice(-1);
            };
          } else {
            dockAvatarImg.style.display = 'none';
            dockAvatarFb.style.display = 'flex';
            dockAvatarFb.textContent = item.speaker.slice(-1);
          }
        }
      }

      if (emoTag) { emoTag.classList.remove('hidden'); emoTag.textContent = item.emotion || '默认'; }

      const metaParts = [];
      if (CIRCLE_TAGS[item.speaker]) metaParts.push(CIRCLE_TAGS[item.speaker]);
      if (cueLabels.length > 0) metaParts.push(cueLabels.join(' · '));
      if (metaTag) { if (metaParts.length > 0) { metaTag.classList.remove('hidden'); metaTag.textContent = metaParts.join(' · '); } else { metaTag.classList.add('hidden'); } }
      syncStageActors(item.speaker, item.emotion, !redrawOnly || !stageActive);
    } else {
      if (dockInner) dockInner.style.setProperty('--char-color', '#d9a45b');
      if (dockAvatar) dockAvatar.classList.add('is-hidden');
      if (nameplate) nameplate.classList.add('is-narr');
      if (emoTag) emoTag.classList.add('hidden');
      if (metaTag) { if (cueLabels.length > 0) { metaTag.classList.remove('hidden'); metaTag.textContent = cueLabels.join(' · '); } else { metaTag.classList.add('hidden'); } }
      syncStageActors('', '默认', !redrawOnly || !stageActive);
    }
    if (redrawOnly) return;

    const curStageState = computeStageStateAt(currentIdx);
    const lineTextFx = resolveDialogueTextFx(item, curStageState);
    const stepPayload = {
      index: currentIdx,
      total: scriptLines.length,
      item,
      stageState: curStageState,
      backdrop: resolveStageBackdropMeta(currentIdx),
      textFx: lineTextFx
    };
    pluginRegistry.runBeforeStep(stepPayload);
    if (MODULES.dialogueBox !== false && document.getElementById('galTextContent')) {
      startTypewriter(item.text, item.type === 'dialogue' ? item.speaker : '', lineTextFx);
    } else {
      typingDone = true;
    }
    if (item && Array.isArray(item.pluginCues) && item.pluginCues.length) {
      pluginRegistry.dispatchPluginCues(item.pluginCues, stepPayload, emitEngineEvent);
    }
    emitEngineEvent('step', stepPayload);
  }

  let localOverlayCleanup = null;
  let activePortalCleanup = null;
  let stageControlsBound = false;

  function closeAvatarZoom() {
    const stageZoom = document.getElementById('avatarZoomModal');
    if (stageZoom && stageZoom.classList.contains('open')) {
      stageZoom.classList.remove('open');
      stageZoom.setAttribute('aria-hidden', 'true');
      return true;
    }
    try {
      const hd = hostDocument();
      const hostZoom = hd && hd.getElementById('st-gal-avatar-zoom-overlay');
      if (hostZoom) {
        hostZoom.remove();
        return true;
      }
    } catch (_) {}
    return false;
  }

  function openAvatarZoom(imgUrl, titleText, subText) {
    if (!imgUrl) return;
    const stageZoom = document.getElementById('avatarZoomModal');
    if ((stageActive || isPortalMode) && stageZoom) {
      const zImg = document.getElementById('avatarZoomImg');
      const zTitle = document.getElementById('avatarZoomTitle');
      const zSub = document.getElementById('avatarZoomSub');
      if (zImg) {
        zImg.src = imgUrl;
        zImg.alt = titleText || '';
      }
      if (zTitle) zTitle.textContent = titleText || '';
      if (zSub) {
        zSub.textContent = subText || '';
        zSub.style.display = subText ? '' : 'none';
      }
      stageZoom.classList.add('open');
      stageZoom.setAttribute('aria-hidden', 'false');
      return;
    }
    try {
      const hd = hostDocument();
      const hw = hostWindow();
      if (hw !== window && hd && hd.body) {
        const prev = hd.getElementById('st-gal-avatar-zoom-overlay');
        if (prev) prev.remove();
        const overlay = hd.createElement('div');
        overlay.id = 'st-gal-avatar-zoom-overlay';
        overlay.style.cssText =
          'position:fixed;inset:0;z-index:2147483500;display:flex;align-items:center;justify-content:center;padding:24px;' +
          'background:rgba(14,11,8,0.78);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);cursor:zoom-out;box-sizing:border-box;';
        const card = hd.createElement('div');
        card.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:14px;max-width:min(86vw,480px);';
        const im = hd.createElement('img');
        im.src = imgUrl;
        im.alt = titleText || '';
        im.style.cssText =
          'width:min(76vw,420px);height:min(76vw,420px);max-width:70vh;max-height:70vh;object-fit:cover;' +
          'border-radius:20px;border:2.5px solid rgba(236,214,178,0.78);' +
          'box-shadow:0 0 0 1px rgba(20,15,10,0.75),0 26px 72px rgba(0,0,0,0.7);background:#f5efe4;';
        const cap = hd.createElement('div');
        cap.style.cssText = 'text-align:center;color:#f6eedf;font-family:system-ui,-apple-system,sans-serif;';
        const tEl = hd.createElement('div');
        tEl.textContent = titleText || '';
        tEl.style.cssText = 'font-size:18px;font-weight:700;letter-spacing:0.06em;color:#fff6e4;';
        cap.appendChild(tEl);
        if (subText) {
          const sEl = hd.createElement('div');
          sEl.textContent = subText;
          sEl.style.cssText = 'margin-top:4px;font-size:12.5px;color:rgba(236,222,198,0.78);';
          cap.appendChild(sEl);
        }
        const hEl = hd.createElement('div');
        hEl.textContent = '点击任意处或按 Esc 关闭';
        hEl.style.cssText = 'margin-top:8px;font-size:11px;letter-spacing:0.08em;color:rgba(224,206,176,0.52);';
        cap.appendChild(hEl);
        card.appendChild(im);
        card.appendChild(cap);
        overlay.appendChild(card);
        const onKey = (ev) => {
          if (ev.key === 'Escape') {
            overlay.remove();
            hw.removeEventListener('keydown', onKey);
          }
        };
        overlay.addEventListener('click', () => {
          overlay.remove();
          hw.removeEventListener('keydown', onKey);
        });
        hw.addEventListener('keydown', onKey);
        hd.body.appendChild(overlay);
        return;
      }
    } catch (_) {}
  }

  function exitStage() {
    if (activePortalCleanup) {
      activePortalCleanup();
      return;
    }
    const wasOpen = stageActive;
    stageActive = false;
    autoPlay = false;
    WsTheaterAudio.stopAmbient();
    const bgEl = document.querySelector('#galStage .gal-bg');
    if (bgEl) delete bgEl.dataset.wsBgKey;
    const autoBtn = document.getElementById('btnAuto');
    if (autoBtn) autoBtn.classList.remove('active');
    clearTimers();
    releaseAllStageVideos();
    destroyLive2DStage();

    if (isPortalMode) {
      try {
        window.parent.postMessage({ type: 'st-gal-portal-close', portalId: portalBootData.portalId }, '*');
      } catch (_) {}
      emitEngineEvent('stageClose', {});
      return;
    }
    if (typeof localOverlayCleanup === 'function') {
      localOverlayCleanup();
      if (wasOpen) emitEngineEvent('stageClose', {});
      return;
    }
    const _shExit = document.getElementById('theaterShell');
    if (_shExit) _shExit.classList.remove('is-inline-playing');
    const playBtn = document.getElementById('playToggleBtn');
    if (playBtn) playBtn.innerHTML = '<svg class="ui-ico filled" viewBox="0 0 24 24"><polygon points="6,4 20,12 6,20"/></svg><span>播放本场剧场</span>';
    if (wasOpen) emitEngineEvent('stageClose', {});
  }

  function bindStageControls() {
    if (stageControlsBound) return;
    const stageEl = document.getElementById('galStage');
    if (!stageEl) return;
    stageControlsBound = true;
    stageEl.addEventListener('click', function (e) {
      if (e.target.closest('button') || e.target.closest('.stage-overlay-modal')) return;
      if (stageEl.classList.contains('ui-hidden')) { stageEl.classList.remove('ui-hidden'); return; }
      if (!typingDone) { finishTypewriterNow(); return; }
      if (currentIdx < scriptLines.length - 1) showLine(currentIdx + 1);
      else if (theaterPrefs.autoClose) exitStage();
      else showLine(0);
    });

    stageEl.addEventListener('mousemove', function (e) {
      if (!stageActive || l2dModels.size === 0) return;
      const rect = stageEl.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      l2dModels.forEach(entry => {
        if (!entry.destroyed) { try { entry.model.focus(x, y); } catch (_) {} }
      });
    });

    document.addEventListener('keydown', function (e) {
      if (!stageActive) return;
      if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') {
        e.preventDefault();
        if (!typingDone) finishTypewriterNow();
        else if (currentIdx < scriptLines.length - 1) showLine(currentIdx + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (currentIdx > 0) showLine(currentIdx - 1);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (closeAvatarZoom()) return;
        const logM = document.getElementById('stageLogModal');
        if (logM && logM.classList.contains('open')) logM.classList.remove('open');
        else exitStage();
      }
    });

    const btnPrev = document.getElementById('btnPrev');
    if (btnPrev) btnPrev.addEventListener('click', (e) => {
      e.stopPropagation();
      if (currentIdx > 0) showLine(currentIdx - 1);
    });
    const btnAuto = document.getElementById('btnAuto');
    if (btnAuto) btnAuto.addEventListener('click', function (e) {
      e.stopPropagation();
      autoPlay = !autoPlay;
      this.classList.toggle('active', autoPlay);
      if (autoPlay && typingDone && currentIdx < scriptLines.length - 1) showLine(currentIdx + 1);
    });
    const btnSound = document.getElementById('btnSound');
    if (btnSound) {
      const syncSoundLabel = () => {
        const m = WsTheaterAudio.isMuted();
        btnSound.textContent = m ? '音效：关' : '音效：开';
        btnSound.classList.toggle('active', !m);
      };
      syncSoundLabel();
      btnSound.addEventListener('click', (e) => {
        e.stopPropagation();
        const meta = resolveStageBackdropMeta();
        const atmo = detectStageAtmosphere(meta.id);
        WsTheaterAudio.toggleMute(meta.id, atmo.isRain);
        syncSoundLabel();
      });
    }
    const btnDrv3Mode = document.getElementById('btnDrv3Mode');
    if (btnDrv3Mode) {
      const syncDrv3 = () => {
        const on = theaterPrefs.drv3Mode !== false;
        btnDrv3Mode.classList.toggle('active', on);
        btnDrv3Mode.textContent = on ? '弹丸V3：开' : '弹丸V3：关';
        if (stageEl) stageEl.classList.toggle('drv3-mode', on);
      };
      syncDrv3();
      btnDrv3Mode.addEventListener('click', (e) => {
        e.stopPropagation();
        theaterPrefs.drv3Mode = theaterPrefs.drv3Mode === false;
        saveTheaterPrefs();
        syncDrv3();
        if (stageActive) {
          const cur = scriptLines[currentIdx] || {};
          syncStageActors(cur.type === 'dialogue' ? cur.speaker : '', cur.type === 'dialogue' ? (cur.emotion || '默认') : '默认', false);
        }
      });
    }
    const btnMediaMode = document.getElementById('btnMediaMode');
    if (btnMediaMode) {
      const syncMediaMode = () => {
        const isStatic = isStaticSpriteOnly();
        btnMediaMode.classList.toggle('active', !isStatic);
        btnMediaMode.textContent = isStatic ? '立绘：静态' : '立绘：动态';
      };
      syncMediaMode();
      btnMediaMode.addEventListener('click', (e) => {
        e.stopPropagation();
        theaterPrefs.staticSpriteMode = !theaterPrefs.staticSpriteMode;
        saveTheaterPrefs();
        syncMediaMode();
        if (isStaticSpriteOnly()) releaseAllStageVideos();
        if (stageActive) {
          const cur = scriptLines[currentIdx] || {};
          syncStageActors(cur.type === 'dialogue' ? cur.speaker : '', cur.type === 'dialogue' ? (cur.emotion || '默认') : '默认', false);
        }
      });
    }
    const btnHideUi = document.getElementById('btnHideUi');
    const btnAutoClose = document.getElementById('btnAutoClose');
    if (btnAutoClose) {
      const syncAc = () => {
        btnAutoClose.classList.toggle('active', theaterPrefs.autoClose);
        btnAutoClose.textContent = theaterPrefs.autoClose ? '播完关闭：开' : '播完关闭：关';
      };
      syncAc();
      btnAutoClose.addEventListener('click', (e) => {
        e.stopPropagation();
        theaterPrefs.autoClose = !theaterPrefs.autoClose;
        saveTheaterPrefs();
        syncAc();
      });
    }
    const btnLocalCache = document.getElementById('btnLocalCache');
    if (btnLocalCache) {
      const syncLc = () => {
        btnLocalCache.classList.toggle('active', theaterPrefs.localCache);
        btnLocalCache.textContent = theaterPrefs.localCache ? '本地缓存：开' : '本地缓存：关';
      };
      syncLc();
      btnLocalCache.addEventListener('click', (e) => {
        e.stopPropagation();
        theaterPrefs.localCache = !theaterPrefs.localCache;
        saveTheaterPrefs();
        if (!theaterPrefs.localCache) clearLocalAssetCache();
        syncLc();
      });
    }
    if (btnHideUi) btnHideUi.addEventListener('click', (e) => {
      e.stopPropagation();
      stageEl.classList.add('ui-hidden');
    });
    const btnUnhideUi = document.getElementById('btnUnhideUi');
    if (btnUnhideUi) btnUnhideUi.addEventListener('click', (e) => {
      e.stopPropagation();
      stageEl.classList.remove('ui-hidden');
    });
    const btnStageLog = document.getElementById('btnStageLog');
    if (btnStageLog) btnStageLog.addEventListener('click', (e) => {
      e.stopPropagation();
      renderStageLogList();
      const logM = document.getElementById('stageLogModal');
      if (logM) logM.classList.add('open');
    });
    const closeStageLogBtn = document.getElementById('closeStageLogBtn');
    if (closeStageLogBtn) closeStageLogBtn.addEventListener('click', () => {
      const logM = document.getElementById('stageLogModal');
      if (logM) logM.classList.remove('open');
    });

    const fsBtn = document.getElementById('btnToggleFullscreen');
    if (fsBtn) {
      if (!isPortalMode) {
        fsBtn.style.display = 'none';
      } else {
        fsBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          stageFullscreen = !stageFullscreen;
          this.textContent = stageFullscreen ? '还原' : '全屏';
          this.classList.toggle('active', stageFullscreen);
          try {
            window.parent.postMessage({ type: 'st-gal-portal-fullscreen', portalId: portalBootData.portalId, fullscreen: stageFullscreen }, '*');
          } catch (_) {}
        });
      }
    }

    const dockAvatar = document.getElementById('galDockAvatar');
    if (dockAvatar) {
      dockAvatar.addEventListener('click', (e) => {
        e.stopPropagation();
        const cur = scriptLines[currentIdx];
        if (!cur || cur.type !== 'dialogue') return;
        const outfit = resolveEffectiveOutfit(cur.speaker, computeStageStateAt(currentIdx));
        const asset = getCharAsset(cur.speaker, cur.emotion, { outfit });
        const imgUrl = asset.avatar || getEmbeddedAvatar(cur.speaker, cur.emotion, asset.avatarOutfit) || getEmbeddedSprite(asset.sprite, cur.speaker) || asset.sprite;
        if (!imgUrl) return;
        const tag = CIRCLE_TAGS[cur.speaker] || '';
        openAvatarZoom(imgUrl, cur.speaker, tag + (cur.emotion ? ((tag ? ' · ' : '') + cur.emotion) : ''));
      });
    }

    const avatarZoomModal = document.getElementById('avatarZoomModal');
    if (avatarZoomModal) {
      avatarZoomModal.addEventListener('click', (e) => {
        e.stopPropagation();
        closeAvatarZoom();
      });
    }

    const btnExitStage = document.getElementById('btnExitStage');
    if (btnExitStage) btnExitStage.addEventListener('click', (e) => {
      e.stopPropagation();
      exitStage();
    });

    const btnMoreOps = document.getElementById('btnMoreOps');
    const quickOps = document.getElementById('galQuickOps');
    if (btnMoreOps && quickOps) {
      btnMoreOps.addEventListener('click', (e) => {
        e.stopPropagation();
        const open = quickOps.classList.toggle('is-expanded');
        btnMoreOps.setAttribute('aria-pressed', open ? 'true' : 'false');
        btnMoreOps.setAttribute('aria-expanded', open ? 'true' : 'false');
        btnMoreOps.textContent = open ? '收起' : '更多';
      });
    }
  }

  if (isPortalMode) {
    if (portalBootData && portalBootData.night) document.body.classList.add('is-night-phase');
    bindStageControls();
    stageActive = true;
    const bootIdx = Number(portalBootData?.startIndex) || 0;
    startStageWithPreload(bootIdx, () => {
      setTimeout(() => { const _gs = document.getElementById('galStage'); if (_gs) _gs.focus(); }, 40);
    });
    window.addEventListener('pagehide', () => {
      clearTimers();
      clearPreloadPool();
      WsTheaterAudio.stopAmbient();
      destroyLive2DStage();
      disposers.forEach(fn => { try { fn(); } catch (_) {} });
      disposers.length = 0;
    });
    return;
  }

  // ==================== 楼层默认态小剧场 + 宿主窗口大屏 Portal 发射器 ====================
  // 签名用**全文**（不截断）：截到 120 字会让「开头台词相同的不同块」被误判成同一块。
  const theaterSignature = scriptLines.map(x => x.speaker + x.text).join('|');
  const _shellInit = document.getElementById('theaterShell');
  if (_shellInit) _shellInit.setAttribute('data-theater-sig', theaterSignature);

  function normalizeDuplicateTheaterInMessage() {
    try {
      const frame = window.frameElement;
      if (!frame || !frame.parentElement) return;
      const siblings = Array.from(frame.parentElement.children).filter(el => el.tagName === 'IFRAME');
      const sameFrames = siblings.filter(item => {
        try {
          const shell = item.contentDocument && item.contentDocument.getElementById('theaterShell');
          return shell && shell.getAttribute('data-theater-sig') === theaterSignature;
        } catch (_) { return false; }
      });
      if (sameFrames.length <= 1) return;
      const keep = sameFrames[0];
      sameFrames.forEach(item => { if (item !== keep) item.remove(); });
    } catch (_) {}
  }

  normalizeDuplicateTheaterInMessage();
  setTimeout(normalizeDuplicateTheaterInMessage, 120);
  setTimeout(normalizeDuplicateTheaterInMessage, 500);

  function isNightPhase() {
    try {
      const getVarsFn = typeof getVariables === 'function' ? getVariables : hostWindow().getVariables;
      if (typeof getVarsFn !== 'function') return false;
      const msgId = typeof getCurrentMessageId === 'function' ? getCurrentMessageId() : undefined;
      const vars = getVarsFn(msgId !== undefined ? { type: 'message', message_id: msgId } : { type: 'message' });
      const period = vars && vars.stat_data && vars.stat_data.时间 && vars.stat_data.时间.时段;
      return String(period || '') === '夜晚';
    } catch (_) {
      return false;
    }
  }

  function syncNightPhaseClass() {
    try {
      const night = isNightPhase();
      window.__WS_NIGHT_PHASE__ = night;
      const shell = document.getElementById('theaterShell');
      if (shell) shell.classList.toggle('is-night-phase', night);
      document.body.classList.toggle('is-night-phase', night);
    } catch (_) {}
  }

  function renderTheaterView() {
    syncNightPhaseClass();
    const countPill = document.getElementById('hCountPill');
    if (countPill) countPill.textContent = scriptLines.length + ' 句';

    if (MODULES.dialogueStream === false) return;
    const streamHost = document.getElementById('dialogueStream');
    if (!streamHost) return;
    streamHost.innerHTML = '';

    if (displayLines.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'dlg-narr';
      empty.textContent = '（小剧场暂无台词）';
      streamHost.appendChild(empty);
      return;
    }

    displayLines.forEach(item => {
      if (item.type === 'cue' && item.cue) {
        const cueEl = document.createElement('div');
        cueEl.className = 'dlg-cue';
        cueEl.innerHTML =
          '<span class="dlg-cue-icon">舞台调度</span>' +
          '<span class="dlg-cue-target">' + esc(item.cue.target) + '</span>' +
          '<span class="dlg-cue-tags">' + (item.cue.labels || []).map(l => '<span class="badge cue">' + esc(l) + '</span>').join('') + '</span>';
        streamHost.appendChild(cueEl);
        return;
      }

      if (item.type === 'narration') {
        const narr = document.createElement('div');
        narr.className = 'dlg-narr';
        narr.textContent = item.text;
        streamHost.appendChild(narr);
        return;
      }

      const outfit = resolveEffectiveOutfit(item.speaker, computeStageStateAt(scriptLines.indexOf(item)));
      const asset = getCharAsset(item.speaker, item.emotion, { outfit });
      const emoStyle = resolveEmoEntry(item.emotion);
      const circleTag = CIRCLE_TAGS[item.speaker] || '';

      const row = document.createElement('div');
      row.className = 'dlg-row';
      row.style.setProperty('--char-color', asset.color);

      const avWrap = document.createElement('div');
      avWrap.className = 'dlg-avatar-wrap';
      avWrap.title = item.speaker + '（点击放大头像）';

      const embAv = getEmbeddedAvatar(item.speaker, item.emotion, asset.avatarOutfit);
      const primaryAv = asset.avatar || embAv;
      if (primaryAv) {
        const img = document.createElement('img');
        img.className = 'dlg-avatar-img';
        img.alt = item.speaker;
        img.onload = function () {
          this.classList.toggle('is-tall-sprite', this.naturalHeight > this.naturalWidth * 1.4);
        };
        img.onerror = function () {
          if (embAv && img.dataset.fbUsed !== '1') {
            img.dataset.fbUsed = '1';
            img.src = embAv;
            return;
          }
          avWrap.innerHTML = '<span class="dlg-avatar-fallback">' + esc(item.speaker.slice(-1)) + '</span>';
        };
        img.onload = function () { applyAvatarHeadFraming(img); };
        img.src = primaryAv;
        if (img.complete && img.naturalWidth > 0) applyAvatarHeadFraming(img);
        avWrap.appendChild(img);
      } else {
        const fb = document.createElement('span');
        fb.className = 'dlg-avatar-fallback';
        fb.textContent = item.speaker.slice(-1);
        avWrap.appendChild(fb);
      }

      avWrap.addEventListener('click', function (e) {
        e.stopPropagation();
        const imgUrl = asset.avatar || embAv || getEmbeddedSprite(asset.sprite, item.speaker) || asset.sprite;
        if (imgUrl) {
          openAvatarZoom(imgUrl, item.speaker, circleTag + (item.emotion ? ((circleTag ? ' · ' : '') + item.emotion) : ''));
        }
      });

      const main = document.createElement('div');
      main.className = 'dlg-main';

      const meta = document.createElement('div');
      meta.className = 'dlg-meta';

      const nameEl = document.createElement('span');
      nameEl.className = 'dlg-name';
      nameEl.textContent = item.speaker;
      meta.appendChild(nameEl);

      if (circleTag) {
        const cEl = document.createElement('span');
        cEl.className = 'dlg-circle';
        cEl.textContent = circleTag;
        meta.appendChild(cEl);
      }

      if (item.emotion) {
        const emoEl = document.createElement('span');
        emoEl.className = 'badge emo';
        emoEl.style.setProperty('--emo-bg', emoStyle.bg);
        emoEl.style.setProperty('--emo-fg', emoStyle.fg);
        emoEl.style.setProperty('--emo-border', emoStyle.border);
        emoEl.textContent = item.emotion;
        meta.appendChild(emoEl);
      }

      if (Array.isArray(item.inlineLabels) && item.inlineLabels.length > 0) {
        item.inlineLabels.forEach(lbl => {
          const tEl = document.createElement('span');
          tEl.className = 'badge cue';
          tEl.textContent = lbl;
          meta.appendChild(tEl);
        });
      }

      const bubble = document.createElement('div');
      bubble.className = 'dlg-bubble';
      bubble.textContent = item.text;

      main.appendChild(meta);
      main.appendChild(bubble);
      row.appendChild(avWrap);
      row.appendChild(main);
      streamHost.appendChild(row);
    });
  }

  const closePreviewBtn = document.getElementById('closePreviewBtn');
  if (closePreviewBtn) {
    closePreviewBtn.addEventListener('click', () => {
      const _ipb = document.getElementById('inlinePreviewBar');
      if (_ipb) _ipb.classList.remove('open');
    });
  }

  function resolvePortalBaseHref() {
    try {
      if (document.baseURI && /^(https?:|file:)/i.test(document.baseURI)) return document.baseURI;
    } catch (_) {}
    try {
      const hw = hostWindow();
      if (hw && hw.location && /^(https?:|file:)/i.test(hw.location.href)) return hw.location.href;
    } catch (_) {}
    return '';
  }

  function buildPortalSrcdoc(payload) {
    const styleText = document.getElementById('wsTheaterStyle')?.textContent || '';
    const adapterTextRaw = document.getElementById('wsTheaterAdapterScript')?.textContent || '';
    const adapterText = adapterTextRaw || ('window.__THEATER_ADAPTER__=' + JSON.stringify(ADAPTER).replace(new RegExp('<' + '/script', 'gi'), '<\\' + '/script') + ';');
    const scriptText = document.getElementById('wsTheaterLoaderScript')?.textContent || document.getElementById('wsTheaterScript')?.textContent || '';
    const stageHtml = document.getElementById('galStage')?.outerHTML || '';
    const cfgTplHtml = document.getElementById('wsCfgContentTpl')?.outerHTML || '';
    const safeJson = JSON.stringify(payload).replace(new RegExp('<' + '/script', 'gi'), '<\\' + '/script');
    const closeScriptTag = '<' + '/script>';
    const baseHref = resolvePortalBaseHref();
    const baseTag = baseHref ? '<base href="' + esc(baseHref) + '" />' : '';
    const resolvedCoreUrl = typeof window.__ST_ENGINE_RESOLVED_CORE_URL__ === 'string' ? window.__ST_ENGINE_RESOLVED_CORE_URL__ : '';
    const resolvedWandUrl = typeof window.__ST_ENGINE_RESOLVED_WAND_URL__ === 'string' ? window.__ST_ENGINE_RESOLVED_WAND_URL__ : '';

    let scriptsHtml = '';
    if (resolvedCoreUrl) {
      // CDN 前后端分离模式：透传适配器 + 直接复用楼层已缓存的 CDN 内核（0ms 命中浏览器缓存）
      const bootMeta =
        'window.__ST_ENGINE_RESOLVED_CORE_URL__=' + JSON.stringify(resolvedCoreUrl) + ';' +
        'window.__ST_ENGINE_RESOLVED_WAND_URL__=' + JSON.stringify(resolvedWandUrl) + ';' +
        'window.__ST_GALGAME_CONFIG__=' + JSON.stringify({ modules: MODULES }) + ';';
      scriptsHtml =
        '<script id="wsTheaterAdapterScript">' + bootMeta + adapterText + closeScriptTag +
        '<script src="' + esc(resolvedCoreUrl) + '">' + closeScriptTag;
    } else {
      scriptsHtml =
        '<script id="wsTheaterAdapterScript">' + adapterText + closeScriptTag +
        '<script id="wsTheaterLoaderScript">' + scriptText + closeScriptTag;
    }

    return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8" />' +
      baseTag +
      '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />' +
      '<style id="wsTheaterStyle">' + styleText + '</style></head><body>' +
      '<script id="wsPortalBootJson" type="application/json">' + safeJson + closeScriptTag +
      stageHtml + cfgTplHtml + scriptsHtml +
      '</body></html>';
  }

  function launchGalgamePortal(startIndex) {
    if (activePortalCleanup) activePortalCleanup();
    else if (localOverlayCleanup || stageActive) exitStage();
    if (isPortalMode) {
      const current = scriptLines[startIndex || 0];
      if (!current) return false;
      stageActive = true;
      startStageWithPreload(startIndex || 0);
      emitEngineEvent('stageOpen', { mode: 'portal', startIndex: startIndex || 0 });
      return true;
    }
    const hw = hostWindow();
    const hd = hostDocument();
    const isLocalFile = window.location.protocol === 'file:';
    const isStandaloneTop = (() => {
      try { return window.parent === window || Boolean(window.parent && window.parent.__ST_GALGAME_PREVIEW_HOST__); } catch (_) { return false; }
    })();

    // 本地 file:// 或独立网页顶层打开时直接挂载响应式全屏浮层，避免 about:srcdoc 跨源拦截或预览错位
    if (isLocalFile || isStandaloneTop) {
      if (localOverlayCleanup) exitStage();
      const stageEl = document.getElementById('galStage');
      if (!stageEl) return false;
      const origParent = stageEl.parentNode;
      const origNext = stageEl.nextSibling;
      const prevOverflow = document.body.style.overflow;
      const isNarrowLocal = (window.innerWidth || 1024) <= 680 || (window.innerHeight || 800) <= 520;

      const root = document.createElement('div');
      root.id = 'st-galgame-local-overlay';
      root.style.cssText =
        'position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;' +
        'background:rgba(4,9,18,0.82);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);' +
        'padding:' + (isNarrowLocal ? '4px' : '20px') + ';box-sizing:border-box;';

      const box = document.createElement('div');
      box.style.cssText = isNarrowLocal
        ? 'width:98vw;height:92dvh;border:1px solid rgba(236,221,194,0.28);border-radius:10px;overflow:hidden;box-shadow:0 16px 48px rgba(0,0,0,0.72);background:#12151f;position:relative;'
        : 'width:94vw;height:88vh;max-width:1540px;max-height:920px;border:1px solid rgba(236,221,194,0.28);border-radius:16px;overflow:hidden;box-shadow:0 28px 84px rgba(0,0,0,0.72);background:#12151f;position:relative;';

      stageEl.style.display = 'block';
      stageEl.style.width = '100%';
      stageEl.style.height = '100%';
      box.appendChild(stageEl);
      root.appendChild(box);
      document.body.appendChild(root);
      document.body.style.overflow = 'hidden';

      if (!stageControlsBound) {
        bindStageControls();
        stageControlsBound = true;
      }

      const fsBtn = document.getElementById('btnToggleFullscreen');
      if (fsBtn) {
        fsBtn.style.display = '';
        fsBtn.onclick = function (e) {
          e.stopPropagation();
          stageFullscreen = !stageFullscreen;
          this.textContent = stageFullscreen ? '还原' : '全屏';
          this.classList.toggle('active', stageFullscreen);
          if (stageFullscreen) {
            root.style.padding = '0';
            box.style.width = '100vw';
            box.style.height = '100vh';
            box.style.maxWidth = 'none';
            box.style.maxHeight = 'none';
            box.style.borderRadius = '0';
            box.style.border = 'none';
          } else {
            root.style.padding = '20px';
            box.style.width = '94vw';
            box.style.height = '88vh';
            box.style.maxWidth = '1540px';
            box.style.maxHeight = '920px';
            box.style.borderRadius = '16px';
            box.style.border = '1px solid rgba(236,221,194,0.28)';
          }
        };
      }

      localOverlayCleanup = function () {
        localOverlayCleanup = null;
        stageFullscreen = false;
        stageEl.style.display = '';
        stageEl.style.width = '';
        stageEl.style.height = '';
        if (origParent) origParent.insertBefore(stageEl, origNext);
        if (root.parentNode) root.parentNode.removeChild(root);
        document.body.style.overflow = prevOverflow;
      };

      root.addEventListener('click', (ev) => { if (ev.target === root) exitStage(); });
      stageActive = true;
      startStageWithPreload(startIndex || 0, () => {
        setTimeout(() => { if (stageActive && stageEl.parentNode === box) stageEl.focus(); }, 40);
      });
      emitEngineEvent('stageOpen', { mode: 'portal', startIndex: startIndex || 0 });
      return true;
    }

    if (hw !== window && hd && hd.body) {
      try {
        if (typeof hw.__ST_GAL_PORTAL_CLOSE__ === 'function') hw.__ST_GAL_PORTAL_CLOSE__();
        const stale = hd.getElementById('st-galgame-portal-root');
        if (stale) stale.remove();

        const portalId = 'portal_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
        const prevOverflow = hd.body.style.overflow;

        const isNarrowMobile = (hw.innerWidth || 1024) <= 680 || (hw.innerHeight || 800) <= 520;
        const root = hd.createElement('div');
        root.id = 'st-galgame-portal-root';
        root.style.cssText =
          'position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;' +
          'background:rgba(4,9,18,0.82);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);' +
          'padding:' + (isNarrowMobile ? '4px' : '20px') + ';box-sizing:border-box;';

        const iframe = hd.createElement('iframe');
        iframe.id = 'st-galgame-portal-iframe';
        iframe.setAttribute('allowfullscreen', 'true');
        iframe.style.cssText = isNarrowMobile
          ? 'width:98vw;height:92dvh;border:1px solid rgba(180,214,255,0.22);border-radius:10px;box-shadow:0 16px 48px rgba(0,0,0,0.72);background:#070c16;'
          : 'width:94vw;height:88vh;max-width:1540px;max-height:920px;border:1px solid rgba(180,214,255,0.22);border-radius:18px;box-shadow:0 28px 84px rgba(0,0,0,0.72);background:#070c16;';

        iframe.srcdoc = buildPortalSrcdoc({
          portalId,
          startIndex: startIndex || 0,
          scriptLines,
          castNames,
          userCfg: loadSharedConfig(),
          night: isNightPhase()
        });
        root.appendChild(iframe);
        hd.body.appendChild(root);
        hd.body.style.overflow = 'hidden';

        function closePortal() {
          if (activePortalCleanup !== closePortal) return;
          activePortalCleanup = null;
          stageActive = false;
          pendingStepAnimation = false;
          autoPlay = false;
          WsTheaterAudio.stopAmbient();
          clearTimers();
          clearPreloadPool();
          releaseAllStageVideos();
          destroyLive2DStage();
          hw.removeEventListener('message', onPortalMsg);
          if (externalSyncRaf) { cancelAnimationFrame(externalSyncRaf); externalSyncRaf = 0; }
          hd.body.style.overflow = prevOverflow;
          if (root.parentNode) root.parentNode.removeChild(root);
          if (hw.__ST_GAL_PORTAL_CLOSE__ === closePortal) hw.__ST_GAL_PORTAL_CLOSE__ = null;
          emitEngineEvent('stageClose', {});
        }

        function onPortalMsg(ev) {
          const d = ev && ev.data;
          if (ev.source !== iframe.contentWindow || !d || d.portalId !== portalId) return;
          if (d.type === 'st-gal-portal-close') {
            closePortal();
          } else if (d.type === 'st-gal-portal-fullscreen') {
            if (d.fullscreen) {
              root.style.padding = '0';
              iframe.style.width = '100vw';
              iframe.style.height = '100vh';
              iframe.style.maxWidth = 'none';
              iframe.style.maxHeight = 'none';
              iframe.style.borderRadius = '0';
              iframe.style.border = 'none';
            } else {
              const compactNow = (hw.innerWidth || 1024) <= 680 || (hw.innerHeight || 800) <= 520;
              root.style.padding = compactNow ? '4px' : '20px';
              iframe.style.width = compactNow ? '98vw' : '94vw';
              iframe.style.height = compactNow ? '92dvh' : '88vh';
              iframe.style.maxWidth = compactNow ? 'none' : '1540px';
              iframe.style.maxHeight = compactNow ? 'none' : '920px';
              iframe.style.borderRadius = compactNow ? '10px' : '18px';
              iframe.style.border = '1px solid rgba(180,214,255,0.22)';
            }
          } else if (d.type === 'st-gal-portal-save-cfg' && d.cfg) {
            if (!d.cfg || typeof d.cfg !== 'object' || Array.isArray(d.cfg)) return;
            userCfg = d.cfg;
            saveSharedConfig(userCfg);
            renderTheaterView();
          }
        }

        root.addEventListener('click', (ev) => { if (ev.target === root) closePortal(); });
        hw.addEventListener('message', onPortalMsg);
        hw.__ST_GAL_PORTAL_CLOSE__ = closePortal;
        activePortalCleanup = closePortal;
        emitEngineEvent('stageOpen', { mode: 'portal', startIndex: startIndex || 0 });
        return true;
      } catch (_) {}
    }

    const mount = document.getElementById('inlineStageMount');
    const stageEl = document.getElementById('galStage');
    if (!mount || !stageEl) return false;
    if (stageEl.parentNode !== mount) {
      mount.appendChild(stageEl);
      bindStageControls();
    }
    const _shPlay = document.getElementById('theaterShell');
    if (_shPlay) _shPlay.classList.add('is-inline-playing');
    stageActive = true;
    startStageWithPreload(startIndex || 0);
    emitEngineEvent('stageOpen', { mode: 'portal', startIndex: startIndex || 0 });
    return true;
  }

  const playToggleBtnEl = document.getElementById('playToggleBtn');
  if (playToggleBtnEl) {
    const warmAll = () => preloadSceneOutfits(0, { staticOnly: false });
    playToggleBtnEl.addEventListener('pointerenter', warmAll, { passive: true });
    playToggleBtnEl.addEventListener('touchstart', warmAll, { passive: true });
    playToggleBtnEl.addEventListener('focus', warmAll, { passive: true });
    playToggleBtnEl.addEventListener('click', () => {
      const _shToggle = document.getElementById('theaterShell');
      if (_shToggle && _shToggle.classList.contains('is-inline-playing')) exitStage();
      else launchGalgamePortal(0);
    });
  }

  // 支持由外部整体「播放剧场」按键正则触发演出
  window.addEventListener('message', (ev) => {
    const d = ev && ev.data;
    if (d && d.type === 'ws-launch-theater') {
      launchGalgamePortal(Number(d.startIndex) || 0);
    }
  });
  window.__WS_LAUNCH_THEATER__ = function (startIndex) {
    launchGalgamePortal(Number(startIndex) || 0);
  };

  function syncStageControlButtons() {
    const btnSound = document.getElementById('btnSound');
    if (btnSound) {
      const mutedNow = WsTheaterAudio.isMuted();
      btnSound.textContent = mutedNow ? '音效：关' : '音效：开';
      btnSound.classList.toggle('active', !mutedNow);
    }
    const btnMediaMode = document.getElementById('btnMediaMode');
    if (btnMediaMode) {
      const staticNow = isStaticSpriteOnly();
      btnMediaMode.textContent = staticNow ? '立绘：静态' : '立绘：动态';
      btnMediaMode.classList.toggle('active', !staticNow);
    }
    const btnDrv3Mode = document.getElementById('btnDrv3Mode');
    if (btnDrv3Mode) {
      const drv3Now = theaterPrefs.drv3Mode !== false;
      btnDrv3Mode.textContent = drv3Now ? '2.5D：开' : '2.5D：关';
      btnDrv3Mode.classList.toggle('active', drv3Now);
    }
    const stageEl = document.getElementById('galStage');
    if (stageEl) stageEl.classList.toggle('drv3-mode', theaterPrefs.drv3Mode !== false);
  }

  let externalSyncRaf = 0;
  function onExternalConfigSync() {
    if (externalSyncRaf) return;
    externalSyncRaf = requestAnimationFrame(() => {
      externalSyncRaf = 0;
      userCfg = loadSharedConfig();
      theaterPrefs = loadTheaterPrefs();
      WsTheaterAudio.syncMuted();
      syncStageControlButtons();
      if (isStaticSpriteOnly()) releaseAllStageVideos();
      clearPreloadPool();
      renderTheaterView();
      if (stageActive) {
        try { showLine(currentIdx, { redrawOnly: true }); } catch (_) {}
      }
      preloadSceneOutfits(0, { staticOnly: !shouldEagerPreloadTheater() });
    });
  }

  function initSyncBindings() {
    const hw = hostWindow();
    const evOn = typeof eventOn === 'function' ? eventOn : hw.eventOn;
    const tEvents = window.tavern_events || hw.tavern_events || {};

    if (typeof evOn === 'function') {
      try {
        const d = evOn(SYNC_EVENT, onExternalConfigSync);
        if (d?.stop) disposers.push(() => d.stop());
      } catch (_) {}
      if (tEvents.MESSAGE_UPDATED) {
        try {
          const dUpd = evOn(tEvents.MESSAGE_UPDATED, syncNightPhaseClass);
          if (dUpd?.stop) disposers.push(() => dUpd.stop());
        } catch (_) {}
      }
      if (tEvents.CHAT_CHANGED) {
        try {
          const dChat = evOn(tEvents.CHAT_CHANGED, () => {
            if (typeof activePortalCleanup === 'function') activePortalCleanup();
          });
          if (dChat?.stop) disposers.push(() => dChat.stop());
        } catch (_) {}
      }
    } else {
      try {
        hw.addEventListener(SYNC_EVENT, onExternalConfigSync);
        disposers.push(() => hw.removeEventListener(SYNC_EVENT, onExternalConfigSync));
      } catch (_) {}
    }

    // 跨楼层/跨标签页 BroadcastChannel 实时同步（静音 / 动静模式 / 偏好 / 图床热更新）
    try {
      const BC = hw.BroadcastChannel || (typeof BroadcastChannel === 'function' ? BroadcastChannel : null);
      if (BC) {
        const ch = new BC('st-galgame:' + (ADAPTER.id || 'generic'));
        ch.onmessage = function (ev) {
          const msg = ev && ev.data;
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'manifestUpdated' && msg.payload && msg.payload.manifest) {
            applyAssetManifest(msg.payload.manifest, {
              manifestUrl: msg.payload.manifestUrl || '',
              etag: msg.payload.etag || '',
              persist: false,
              broadcast: false,
            });
            return;
          }
          if (msg.type === 'configSync' || msg.type === 'manifestUpdated') {
            onExternalConfigSync();
          }
        };
        disposers.push(() => { try { ch.close(); } catch (_) {} });
        window.__ST_GALGAME_BC__ = ch;
      }
    } catch (_) {}
  }

  window.addEventListener('pagehide', function () {
    if (externalSyncRaf) {
      try { cancelAnimationFrame(externalSyncRaf); } catch (_) {}
      externalSyncRaf = 0;
    }
    exitStage();
    clearPreloadPool();
    while (disposers.length) { try { disposers.pop()?.(); } catch (_) {} }
  });

  // ==================== 公开模块化与 Headless API（window.STGalgameEngine） ====================
  function loadExternalScript(rawText, opts) {
    const o = opts || {};
    const nextInput = String(rawText || '');
    const p = parseTheaterData(nextInput);
    if (stageActive || activePortalCleanup) exitStage();
    else clearTimers();
    rawTheaterInput = nextInput;
    displayLines = Array.isArray(p.displayItems) ? p.displayItems : [];
    scriptLines = Array.isArray(p.scriptLines) ? p.scriptLines : [];
    castNames = Array.isArray(p.castNames) ? p.castNames : [];
    currentIdx = 0;
    if (o.renderStream !== false && MODULES.dialogueStream !== false) {
      renderTheaterView();
    }
    if (o.preload !== false) {
      try { preloadSceneOutfits(0, { staticOnly: !shouldEagerPreloadTheater() }); } catch (_) {}
    }
    emitEngineEvent('scriptLoaded', { total: scriptLines.length, castNames: castNames.slice() });
    return { displayItems: displayLines, scriptLines, castNames };
  }

  function mountStageInto(containerEl, opts) {
    const o = opts || {};
    const stageEl = document.getElementById('galStage');
    if (!stageEl || !containerEl) return false;
    if (stageActive || activePortalCleanup) exitStage();
    if (o.dialogueBox !== undefined) MODULES.dialogueBox = Boolean(o.dialogueBox);
    const parent = stageEl.parentNode;
    const next = stageEl.nextSibling;
    const { display = '', width = '', height = '' } = stageEl.style;
    stageEl.style.display = 'block';
    stageEl.style.width = '100%';
    stageEl.style.height = '100%';
    if (parent !== containerEl) containerEl.appendChild(stageEl);
    localOverlayCleanup = () => {
      localOverlayCleanup = null;
      Object.assign(stageEl.style, { display, width, height });
      if (parent && stageEl.parentNode !== parent) parent.insertBefore(stageEl, next?.parentNode === parent ? next : null);
      else if (!parent && stageEl.parentNode === containerEl) containerEl.removeChild(stageEl);
    };
    if (!stageControlsBound) bindStageControls();
    stageActive = true;
    const startIdx = Number(o.startIndex) || 0;
    if (o.skipPreload) {
      showLine(startIdx);
    } else {
      startStageWithPreload(startIdx);
    }
    emitEngineEvent('stageOpen', { mode: 'embedded', startIndex: startIdx });
    return true;
  }

  // ==================== 远程 JSON 图床清单热更新（ETag 增量 + 最快镜像 + 超时断路） ====================
  function broadcastCrossFloor(type, payload) {
    try {
      if (window.__ST_GALGAME_BC__) window.__ST_GALGAME_BC__.postMessage({ type, payload });
    } catch (_) {}
  }

  function applyAssetManifest(manifest, opts) {
    const o = opts || {};
    const merged = mergeManifestIntoState(ADAPTER, userCfg, manifest, o);
    if (!merged.ok) return merged;

    if (o.persist !== false) {
      saveSharedConfig(userCfg, { broadcast: false });
    }
    if (MODULES.autoMount !== false && MODULES.dialogueStream !== false) {
      try {
        if (document.getElementById('dialogueStream')) renderTheaterView();
      } catch (_) {}
    }
    if (stageActive) {
      try { showLine(currentIdx, { redrawOnly: true }); } catch (_) {}
    }
    emitEngineEvent('manifestUpdated', merged);
    emitEngineEvent('configSync', userCfg);
    if (o.broadcast !== false) {
      broadcastCrossFloor('manifestUpdated', {
        version: merged.version,
        etag: merged.etag,
        manifestUrl: merged.manifestUrl,
        manifest: merged.manifest,
      });
    }
    return merged;
  }

  async function syncAssetManifest(urlOverride, opts) {
    const o = opts || {};
    const prevUrl = String(userCfg.assetManifestUrl || (Array.isArray(ADAPTER.assetManifestUrl) ? ADAPTER.assetManifestUrl[0] : ADAPTER.assetManifestUrl) || '').trim();
    const rawTarget = urlOverride !== undefined ? urlOverride : (userCfg.assetManifestUrl || ADAPTER.assetManifestUrl);
    const nextPrimary = String(Array.isArray(rawTarget) ? rawTarget[0] : (rawTarget || '')).trim();
    const sameManifestUrl = Boolean(prevUrl && nextPrimary && prevUrl === nextPrimary);
    const res = await fetchRemoteManifest({
      rawTarget,
      hw: hostWindow(),
      savedEtag: sameManifestUrl ? (userCfg.manifestEtag || '') : '',
      force: Boolean(o.force),
      noCache: o.noCache,
      timeoutMs: o.timeoutMs,
    });
    if (!res.ok) return res;
    if (res.notModified) {
      return {
        ok: true,
        notModified: true,
        sourceUrl: res.sourceUrl,
        version: userCfg.manifestVersion || userCfg.mediaBindingVersion || '',
        etag: res.etag || userCfg.manifestEtag || '',
        assetBaseUrl: userCfg.assetBaseUrl || '',
      };
    }
    const applied = applyAssetManifest(res.manifest, {
      manifestUrl: res.primaryUrl,
      etag: res.etag,
      persist: o.persist !== false,
    });
    return applied.ok ? Object.assign({ sourceUrl: res.sourceUrl, notModified: false }, applied) : applied;
  }

  const publicApi = {
    version: '1.3.1',
    adapterId: ADAPTER.id || 'generic',
    modules: MODULES,
    parser: {
      parseScript: parseTheaterData,
      parseCueLine: parseStandaloneCueLine,
      parsePluginCueLine: pluginRegistry.parsePluginCueLine,
      parseTransforms: parseTransformTokens,
      computeStateAt: computeStageStateAt,
      resolveEmoKey,
      resolveEmoEntry
    },
    assets: {
      getAssetBase: getActiveAssetBase,
      resolveUrl: (u) => rewriteUrlHostIfSticky(resolveAssetUrl(u), hostWindow()),
      getCharAsset: (name, emotion, opts) => getCharAsset(name, emotion, opts),
      getCharPreset,
      resolveBackdrop: (lineIdx) => resolveStageBackdropMeta(lineIdx),
      ensureLocal: ensureLocalAsset,
      preloadScene: (startIdx, opts) => preloadSceneOutfits(startIdx || 0, opts || {}),
      clearCache: clearLocalAssetCache,
      getManifestUrl: () => String(userCfg.assetManifestUrl || (Array.isArray(ADAPTER.assetManifestUrl) ? ADAPTER.assetManifestUrl[0] : ADAPTER.assetManifestUrl) || '').trim(),
      applyManifest: (manifest, opts) => applyAssetManifest(manifest, opts),
      syncManifest: (url, opts) => syncAssetManifest(url, opts)
    },
    plugins: {
      registerCueHandler: pluginRegistry.registerCueHandler,
      unregisterCueHandler: pluginRegistry.unregisterCueHandler,
      listCueHandlers: pluginRegistry.listCueHandlers,
      useBeforeStep: pluginRegistry.useBeforeStep
    },
    audio: {
      playTypeTick: (sp) => WsTheaterAudio.playTypeTick(sp),
      playCameraSfx: (k) => WsTheaterAudio.playCameraSfx(k),
      playPaperSnap: (k) => WsTheaterAudio.playPaperSnap(k),
      playCameraPan: () => WsTheaterAudio.playCameraPan(),
      startAmbient: (bgId, isRain) => WsTheaterAudio.startAmbient(bgId, isRain),
      stopAmbient: () => WsTheaterAudio.stopAmbient(),
      toggleMute: (bgId, isRain) => {
        const res = WsTheaterAudio.toggleMute(bgId, isRain);
        emitEngineEvent('muteChange', { muted: WsTheaterAudio.isMuted() });
        return res;
      },
      isMuted: () => WsTheaterAudio.isMuted()
    },
    prefs: {
      get: () => Object.assign({}, theaterPrefs),
      set: (patch) => {
        if (patch && typeof patch === 'object') Object.assign(theaterPrefs, patch);
        saveTheaterPrefs();
        emitEngineEvent('prefsChange', Object.assign({}, theaterPrefs));
        return Object.assign({}, theaterPrefs);
      },
      getMediaMode: () => (isStaticSpriteOnly() ? 'static' : 'dynamic'),
      setMediaMode: (mode) => {
        theaterPrefs.staticSpriteMode = (mode === 'static');
        saveTheaterPrefs();
        if (stageActive) showLine(currentIdx, { redrawOnly: true });
        emitEngineEvent('mediaModeChange', { mode: isStaticSpriteOnly() ? 'static' : 'dynamic' });
      },
      getDrv3Mode: () => theaterPrefs.drv3Mode !== false,
      setDrv3Mode: (enabled) => {
        theaterPrefs.drv3Mode = Boolean(enabled);
        saveTheaterPrefs();
        const st = document.getElementById('galStage');
        if (st) st.classList.toggle('drv3-mode', theaterPrefs.drv3Mode);
        emitEngineEvent('drv3ModeChange', { enabled: theaterPrefs.drv3Mode });
      },
      getConfig: () => loadSharedConfig(),
      saveConfig: (cfg) => {
        userCfg = cfg;
        saveSharedConfig(cfg);
        emitEngineEvent('configSync', cfg);
      }
    },
    stage: {
      loadScript: loadExternalScript,
      mountInto: mountStageInto,
      open: (startIndex) => {
        if (MODULES.stage === false) return false;
        return launchGalgamePortal(Number(startIndex) || 0);
      },
      close: exitStage,
      showLine: (index) => showLine(Number(index) || 0),
      next: () => {
        if (currentIdx < scriptLines.length - 1) showLine(currentIdx + 1);
        return currentIdx;
      },
      prev: () => {
        if (currentIdx > 0) showLine(currentIdx - 1);
        return currentIdx;
      },
      setDialogueBoxVisible: (visible) => {
        MODULES.dialogueBox = Boolean(visible);
        const dock = document.getElementById('galDialogueDock');
        if (dock) dock.style.display = MODULES.dialogueBox ? '' : 'none';
        const st = document.getElementById('galStage');
        if (st) st.classList.toggle('st-no-dialogue-box', !MODULES.dialogueBox);
      },
      getState: () => ({
        index: currentIdx,
        total: scriptLines.length,
        isOpen: stageActive || Boolean(activePortalCleanup) || Boolean(isPortalMode && portalBootData && portalBootData.portalId),
        castNames: castNames.slice(),
        currentItem: scriptLines[currentIdx] || null,
        stageState: scriptLines.length ? computeStageStateAt(currentIdx) : null
      })
    },
    on: onEngineEvent,
    off: offEngineEvent,
    emit: emitEngineEvent
  };

  window.STGalgameEngine = publicApi;

  if (MODULES.autoMount !== false) {
    if (MODULES.dialogueStream !== false) {
      try {
        renderTheaterView();
      } catch (renderErr) {
        try {
          const sh = document.getElementById('dialogueStream');
          if (sh) {
            sh.innerHTML = '<div class="dlg-narr">（小剧场渲染异常：' + esc(String(renderErr && renderErr.message || renderErr)) + '）</div>';
          }
        } catch (_) {}
      }
    } else {
      const sh = document.getElementById('dialogueStream');
      if (sh) sh.style.display = 'none';
    }
    if (MODULES.stage === false) {
      const pb = document.getElementById('playToggleBtn');
      if (pb) pb.style.display = 'none';
    }
    if (MODULES.wandSettings === false) {
      const wb = document.getElementById('wandSettingsQuickBtn');
      if (wb) wb.style.display = 'none';
    }
    // IntersectionObserver 懒预加载：仅可见楼层才预热立绘资源，避免几十楼历史消息同时抢带宽
    try {
      const shellEl = document.getElementById('theaterShell');
      const runPreload = () => {
        try { preloadSceneOutfits(0, { staticOnly: !shouldEagerPreloadTheater() }); } catch (_) {}
      };
      if (!isPortalMode && shellEl && typeof IntersectionObserver === 'function') {
        const io = new IntersectionObserver(function (entries) {
          if (entries && entries.some(e => e.isIntersecting)) {
            io.disconnect();
            runPreload();
          }
        }, { rootMargin: '240px' });
        io.observe(shellEl);
        disposers.push(() => { try { io.disconnect(); } catch (_) {} });
      } else {
        runPreload();
      }
    } catch (_) {}
    try { initSyncBindings(); } catch (_) {}
    // 默认仅在设置面板点击「点击更新」时拉取 JSON 清单；仅当适配器显式设置 autoSyncManifest: true 时才启动自动拉取
    if (ADAPTER.autoSyncManifest === true && (userCfg.assetManifestUrl || ADAPTER.assetManifestUrl)) {
      try { syncAssetManifest(undefined, { silent: true }).catch(() => {}); } catch (_) {}
    }
  }

  // 预览工作台 file:// & Studio 跨源桥接（严格白名单校验：主题名 / CSS Token 变量 / 清单验货）
  if (typeof window.addEventListener === 'function' && window.parent && window.parent !== window) {
    const WB_ALLOWED_THEMES = { default: 1, cyberpunk: 1, washi: 1, 'retro-rpg': 1, cinema: 1, 'frosted-glass': 1 };
    window.addEventListener('message', function (ev) {
      const data = ev && ev.data;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'st-galgame-wb-theme') {
        const theme = String(data.theme || 'default');
        if (!WB_ALLOWED_THEMES[theme]) return;
        try {
          let linkEl = document.getElementById('wb-theme-link');
          if (theme === 'default') {
            if (linkEl) linkEl.remove();
          } else {
            const expectedSuffix = '/themes/' + theme + '.css';
            const safeCdn = 'https://testingcf.jsdelivr.net/gh/Nuroverm/st-galgame-engine@v1.3.1/dist/themes/' + theme + '.css';
            const rawUrl = String(data.themeUrl || '');
            const isSafeUrl = /^(?:file:|https?:)\/\//i.test(rawUrl) && rawUrl.endsWith(expectedSuffix);
            if (!linkEl) {
              linkEl = document.createElement('link');
              linkEl.id = 'wb-theme-link';
              linkEl.rel = 'stylesheet';
              linkEl.onerror = function () {
                if (linkEl.dataset.cdnTried !== '1') {
                  linkEl.dataset.cdnTried = '1';
                  linkEl.href = safeCdn;
                }
              };
              if (document.head) document.head.appendChild(linkEl);
            }
            linkEl.dataset.cdnTried = '0';
            linkEl.href = isSafeUrl ? rawUrl : safeCdn;
          }
          if (document.body) document.body.classList.toggle('is-night-phase', Boolean(data.nightMode));
        } catch (_) {}
        return;
      }
      if (data.type === 'st-galgame-wb-tokens' && data.tokens && typeof data.tokens === 'object') {
        try {
          const rs = document.documentElement && document.documentElement.style;
          if (!rs) return;
          for (const [k, v] of Object.entries(data.tokens)) {
            if (!/^--st-[a-z0-9-]+$/i.test(k)) continue;
            if (v === '' || v == null) rs.removeProperty(k);
            else rs.setProperty(k, String(v).slice(0, 160));
          }
        } catch (_) {}
        return;
      }
      if (data.type === 'st-galgame-wb-get-manifest') {
        try {
          window.parent.postMessage({
            type: 'st-galgame-wb-current-manifest',
            manifest: buildExportableManifest(ADAPTER, userCfg),
            manifestUrl: String(userCfg.assetManifestUrl || (Array.isArray(ADAPTER.assetManifestUrl) ? ADAPTER.assetManifestUrl[0] : ADAPTER.assetManifestUrl) || ''),
          }, '*');
        } catch (_) {}
        return;
      }
      if (data.type === 'st-galgame-wb-manifest') {
        (async function () {
          let res;
          if (data.manifest && typeof data.manifest === 'object') {
            res = applyAssetManifest(data.manifest, { persist: false });
          } else if (typeof data.url === 'string' && data.url.trim() && !/^(?:javascript|data|vbscript):/i.test(data.url.trim())) {
            res = await syncAssetManifest(data.url.trim(), { persist: false, force: true });
          } else {
            res = { ok: false, reason: 'invalid-manifest-input' };
          }
          try {
            window.parent.postMessage({
              type: 'st-galgame-wb-manifest-result',
              ok: Boolean(res && res.ok),
              reason: (res && res.reason) || '',
              version: (res && res.version) || '',
              assetBaseUrl: (res && res.assetBaseUrl) || '',
              charCount: Object.keys(ADAPTER.presetCharacters || {}).length,
              backdropCount: (ADAPTER.backdrops || []).length,
            }, '*');
          } catch (_) {}
        })();
      }
    });
    try { window.parent.postMessage({ type: 'st-galgame-wb-ready' }, '*'); } catch (_) {}
  }

  emitEngineEvent('ready', { version: publicApi.version, modules: MODULES });
})();
