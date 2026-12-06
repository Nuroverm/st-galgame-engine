(function () {
  'use strict';

  try {
    const _curSrc = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) ? String(document.currentScript.src) : '';
    if (_curSrc && !window.__ST_ENGINE_RESOLVED_WAND_URL__) {
      window.__ST_ENGINE_RESOLVED_WAND_URL__ = _curSrc;
    }
  } catch (_) {}

  /**
   * st-galgame-engine 独立「差分鉴赏 & 换装预览 & 设置」模块（零单卡硬编码）
   * - 可与 engine-core 联动，也可脱离小剧场与舞台单独挂载使用（window.STGalgameWand）
   */

  function getHostWin() {
    try {
      if (window.parent && window.parent !== window && window.parent.document && window.parent.document.body) {
        return window.parent;
      }
    } catch (_) {}
    return window;
  }

  function getActiveAdapter(hw) {
    return window.__THEATER_ADAPTER__ || (hw && hw.__ST_THEATER_LAST_ADAPTER__) || {};
  }
  function getPrefKey(hw) { return getActiveAdapter(hw).prefKey || 'st_galgame_prefs_v1'; }
  function getSoundKey(hw) { return getActiveAdapter(hw).soundKey || 'st_galgame_sound_muted_v1'; }
  const WAND_ITEM_ID = 'st-theater-wand-item';
  const MODAL_HOST_ID = 'st-theater-wand-settings-host';
  const FALLBACK_BTN_ID = 'st-theater-wand-fallback-btn';

  function resolveCanonicalGroups(adapter) {
    if (Array.isArray(adapter && adapter.characterGroups) && adapter.characterGroups.length) {
      return adapter.characterGroups;
    }
    return [];
  }

  function resolveOutfitItems(adapter) {
    if (Array.isArray(adapter && adapter.outfitItems) && adapter.outfitItems.length) {
      return adapter.outfitItems;
    }
    const found = new Set();
    const presets = (adapter && adapter.presetCharacters) || {};
    Object.values(presets).forEach(function (p) {
      if (!p || !p.outfits) return;
      Object.keys(p.outfits).forEach(function (k) {
        if (k === '少年态' || k === '成年态') return;
        const base = k.replace(/^(?:少年|成年)/, '');
        if (base) found.add(base);
      });
    });
    const list = [{ key: 'default', label: '默认常装' }];
    found.forEach(function (k) { list.push({ key: k, label: k }); });
    return list;
  }

  const DEFAULT_EXPR_ITEMS = [
    { key: 'breath', label: '平静 / 呼吸' },
    { key: 'happy', label: '开心 / 微笑' },
    { key: 'shy', label: '害羞 / 脸红' },
    { key: 'serious', label: '认真 / 沉思' },
    { key: 'surprised', label: '惊讶' },
    { key: 'sweat', label: '汗颜 / 尴尬' },
    { key: 'angry', label: '生气 / 愤怒' },
    { key: 'sad', label: '悲伤 / 失落' },
    { key: 'smug', label: '得意 / 坏笑' },
    { key: 'closed', label: '闭眼 / 安心' }
  ];

  function escHtml(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&' + 'amp;')
      .replace(/</g, '&' + 'lt;')
      .replace(/>/g, '&' + 'gt;')
      .replace(/"/g, '&' + 'quot;')
      .replace(/'/g, '&' + '#39;');
  }

  function getStorage(hw) {
    try { if (hw && hw.localStorage) return hw.localStorage; } catch (_) {}
    try { if (window.localStorage) return window.localStorage; } catch (_) {}
    return null;
  }

  function loadPrefs(hw) {
    const base = {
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
      const st = getStorage(hw);
      const raw = st ? st.getItem(getPrefKey(hw)) : '';
      if (raw) {
        const p = JSON.parse(raw);
        if (typeof p.autoClose === 'boolean') base.autoClose = p.autoClose;
        if (typeof p.localCache === 'boolean') base.localCache = p.localCache;
        if (typeof p.drv3Mode === 'boolean') base.drv3Mode = p.drv3Mode;
        if (typeof p.staticSpriteMode === 'boolean') base.staticSpriteMode = p.staticSpriteMode;
        if (typeof p.defaultAutoPlay === 'boolean') base.defaultAutoPlay = p.defaultAutoPlay;
        if (typeof p.preloadBeforePlay === 'boolean') base.preloadBeforePlay = p.preloadBeforePlay;
        if (Number.isFinite(Number(p.typeSpeedMs))) base.typeSpeedMs = Math.max(10, Math.min(120, Math.round(Number(p.typeSpeedMs))));
        if (Number.isFinite(Number(p.autoDelayMs))) base.autoDelayMs = Math.max(500, Math.min(6000, Math.round(Number(p.autoDelayMs))));
      }
    } catch (_) {}
    return base;
  }

  function savePrefs(hw, prefs) {
    try {
      const st = getStorage(hw);
      if (!st) return;
      const prev = loadPrefs(hw);
      st.setItem(getPrefKey(hw), JSON.stringify({ ...prev, ...prefs }));
    } catch (_) {}
  }

  function isSoundMuted(hw) {
    try {
      const st = getStorage(hw);
      return st ? st.getItem(getSoundKey(hw)) === '1' : false;
    } catch (_) {
      return false;
    }
  }

  function setSoundMuted(hw, muted) {
    try {
      const st = getStorage(hw);
      if (st) st.setItem(getSoundKey(hw), muted ? '1' : '0');
    } catch (_) {}
  }

  function getAdapter(hw) {
    return window.__THEATER_ADAPTER__ || hw.__ST_THEATER_LAST_ADAPTER__ || {
      id: 'generic',
      storageKey: 'st_galgame_config_v1',
      syncEvent: 'st:galgame-config-updated',
      defaultAssetBaseUrl: '',
      avatarColors: {},
      circleTags: {},
      presetCharacters: {}
    };
  }

  function loadMediaConfig(hw, adapter) {
    const key = adapter.storageKey || 'st_galgame_config_v1';
    const gKey = adapter.globalVarKey || 'st_galgame_media_config_v1';
    let merged = {};
    try {
      const getVarsFn = (hw && hw.getVariables) || (typeof getVariables === 'function' ? getVariables : null);
      if (typeof getVarsFn === 'function') {
        const gv = getVarsFn({ type: 'global' });
        if (gv && gv[gKey] && typeof gv[gKey] === 'object') {
          merged = Object.assign({}, gv[gKey]);
        }
      }
    } catch (_) {}
    try {
      const st = getStorage(hw);
      const raw = st ? st.getItem(key) : '';
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') merged = Object.assign(merged, parsed);
      }
    } catch (_) {}
    // 防止同 GitHub 仓库旧 commit/tag/@main 缓存地址劫持新版默认图床
    const defBase = typeof adapter.defaultAssetBaseUrl === 'string' ? adapter.defaultAssetBaseUrl.trim() : '';
    const savedBase = typeof merged.assetBaseUrl === 'string' ? merged.assetBaseUrl.trim() : '';
    if (defBase && savedBase) {
      const mDef = defBase.match(/\/gh\/([^/@]+\/[^/@]+)@/i);
      const mSav = savedBase.match(/\/gh\/([^/@]+\/[^/@]+)@/i);
      if (mDef && mSav && mDef[1].toLowerCase() === mSav[1].toLowerCase() && savedBase.replace(/\/+$/, '') !== defBase.replace(/\/+$/, '')) {
        merged.assetBaseUrl = defBase;
      }
    } else if (defBase && !savedBase) {
      merged.assetBaseUrl = defBase;
    }
    // 当适配器声明 mediaBindingVersion 且与旧缓存不一致时，同步刷新受管媒体字段（保留用户自定义缩放/位置/配色）
    const adapterMediaVer = typeof adapter.mediaBindingVersion === 'string' ? adapter.mediaBindingVersion.trim() : '';
    if (adapterMediaVer && merged.mediaBindingVersion !== adapterMediaVer) {
      merged.mediaBindingVersion = adapterMediaVer;
      merged.characters = merged.characters || {};
      for (const [name, preset] of Object.entries(adapter.presetCharacters || {})) {
        if (!preset || typeof preset !== 'object') continue;
        const ch = merged.characters[name] || {};
        for (const field of ['avatar', 'sprite', 'dynamicVideo', 'emotionAvatars', 'emotionSprites', 'emotionVideos', 'outfits', 'defaultOutfitOnly', 'mediaBindingVersion']) {
          if (Object.prototype.hasOwnProperty.call(preset, field)) {
            ch[field] = JSON.parse(JSON.stringify(preset[field]));
          } else {
            delete ch[field];
          }
        }
        merged.characters[name] = ch;
      }
    }
    return merged;
  }

  function saveMediaConfig(hw, adapter, cfg) {
    const key = adapter.storageKey || 'st_galgame_config_v1';
    const gKey = adapter.globalVarKey || 'st_galgame_media_config_v1';
    try {
      const st = getStorage(hw);
      if (st) st.setItem(key, JSON.stringify(cfg || {}));
    } catch (_) {}
    try {
      const assignFn = (hw && hw.insertOrAssignVariables) || (typeof insertOrAssignVariables === 'function' ? insertOrAssignVariables : null);
      if (typeof assignFn === 'function') {
        assignFn({ [gKey]: cfg || {} }, { type: 'global' });
      }
    } catch (_) {}
  }

  function expandManifestUrls(urlOrList) {
    const rawList = Array.isArray(urlOrList) ? urlOrList : (urlOrList ? [urlOrList] : []);
    const out = [];
    const seen = new Set();
    const pushUrl = (u) => {
      const s = String(u || '').trim();
      if (!s || seen.has(s)) return;
      seen.add(s);
      out.push(s);
    };
    const jsdHosts = ['testingcf.jsdelivr.net', 'fastly.jsdelivr.net', 'gcore.jsdelivr.net', 'cdn.jsdelivr.net'];
    for (const item of rawList) {
      const s = String(item || '').trim();
      if (!s) continue;
      pushUrl(s);
      const m = s.match(/^https:\/\/(?:testingcf|fastly|gcore|cdn)\.jsdelivr\.net(\/gh\/.+)$/i);
      if (m) {
        for (const h of jsdHosts) pushUrl('https://' + h + m[1]);
      }
    }
    return out;
  }

  function applyManifestForAdapter(hw, adapter, manifest, opts) {
    const o = opts || {};
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
      return { ok: false, reason: 'invalid-manifest' };
    }
    const cfg = loadMediaConfig(hw, adapter);
    const nextBase = String(manifest.assetBaseUrl || manifest.defaultAssetBaseUrl || '').trim().replace(/\/+$/, '');
    const nextVer = String(manifest.mediaBindingVersion || manifest.version || '').trim();
    const nextManifestUrl = typeof o.manifestUrl === 'string' ? o.manifestUrl.trim() : '';

    if (nextBase) {
      adapter.defaultAssetBaseUrl = nextBase;
      cfg.assetBaseUrl = nextBase;
    }
    if (nextVer) {
      adapter.mediaBindingVersion = nextVer;
      cfg.mediaBindingVersion = nextVer;
      cfg.manifestVersion = nextVer;
    }
    if (nextManifestUrl) {
      cfg.assetManifestUrl = nextManifestUrl;
    }
    if (Array.isArray(manifest.backdrops)) adapter.backdrops = JSON.parse(JSON.stringify(manifest.backdrops));
    if (Array.isArray(manifest.autoOutfitRules)) adapter.autoOutfitRules = JSON.parse(JSON.stringify(manifest.autoOutfitRules));
    if (manifest.avatarColors && typeof manifest.avatarColors === 'object') {
      adapter.avatarColors = Object.assign({}, adapter.avatarColors || {}, manifest.avatarColors);
    }
    if (manifest.circleTags && typeof manifest.circleTags === 'object') {
      adapter.circleTags = Object.assign({}, adapter.circleTags || {}, manifest.circleTags);
    }
    if (Array.isArray(manifest.characterGroups)) adapter.characterGroups = JSON.parse(JSON.stringify(manifest.characterGroups));
    if (Array.isArray(manifest.outfitItems)) adapter.outfitItems = JSON.parse(JSON.stringify(manifest.outfitItems));

    const remoteChars = (manifest.characters && typeof manifest.characters === 'object')
      ? manifest.characters
      : ((manifest.presetCharacters && typeof manifest.presetCharacters === 'object') ? manifest.presetCharacters : null);
    if (remoteChars) {
      adapter.presetCharacters = adapter.presetCharacters || {};
      cfg.characters = cfg.characters || {};
      const mediaFields = ['avatar', 'sprite', 'dynamicVideo', 'live2dUrl', 'l2dModelUrl', 'emotionAvatars', 'emotionSprites', 'emotionVideos', 'outfits', 'defaultOutfitOnly', 'color', 'mediaBindingVersion'];
      const defaultOnlyFields = ['heightCm', 'scale', 'spriteScale', 'videoScale', 'offsetX', 'offsetY'];
      for (const [name, incoming] of Object.entries(remoteChars)) {
        if (!incoming || typeof incoming !== 'object') continue;
        const cloned = JSON.parse(JSON.stringify(incoming));
        adapter.presetCharacters[name] = Object.assign({}, adapter.presetCharacters[name] || {}, cloned);
        const ch = cfg.characters[name] || {};
        for (const f of mediaFields) {
          if (Object.prototype.hasOwnProperty.call(cloned, f)) {
            ch[f] = JSON.parse(JSON.stringify(cloned[f]));
          }
        }
        for (const f of defaultOnlyFields) {
          if (ch[f] === undefined && Object.prototype.hasOwnProperty.call(cloned, f)) {
            ch[f] = cloned[f];
          }
        }
        if (nextVer) ch.mediaBindingVersion = nextVer;
        cfg.characters[name] = ch;
      }
    }
    if (o.persist !== false) {
      saveMediaConfig(hw, adapter, cfg);
      emitSync(hw, adapter);
    }
    return {
      ok: true,
      version: nextVer,
      assetBaseUrl: cfg.assetBaseUrl || '',
      manifestUrl: nextManifestUrl || cfg.assetManifestUrl || '',
      manifest
    };
  }

  async function syncManifestForAdapter(hw, adapter, urlOverride, opts) {
    const o = opts || {};
    const cfg = loadMediaConfig(hw, adapter);
    const rawTarget = urlOverride !== undefined ? urlOverride : (cfg.assetManifestUrl || adapter.assetManifestUrl);
    const urls = expandManifestUrls(rawTarget);
    if (!urls.length) return { ok: false, reason: 'no-manifest-url' };
    if (typeof fetch !== 'function') return { ok: false, reason: 'no-fetch' };
    const primaryUrl = urls[0];
    let lastReason = 'fetch-failed';
    for (const cand of urls) {
      try {
        let reqUrl = cand;
        if (o.noCache !== false && /^https?:\/\//i.test(cand)) {
          reqUrl = cand + (cand.includes('?') ? '&' : '?') + '_st_m=' + Date.now();
        }
        const res = await fetch(reqUrl, { cache: 'no-store' });
        if (!res || !res.ok) {
          lastReason = 'http-' + (res ? res.status : 0);
          continue;
        }
        const data = await res.json();
        const applied = applyManifestForAdapter(hw, adapter, data, {
          manifestUrl: primaryUrl,
          persist: o.persist !== false
        });
        if (applied.ok) return Object.assign({ sourceUrl: cand }, applied);
        lastReason = applied.reason || 'invalid-manifest';
      } catch (err) {
        lastReason = String((err && err.message) || err || 'network-error');
      }
    }
    return { ok: false, reason: lastReason };
  }

  function buildExportManifest(hw, adapter) {
    const cfg = loadMediaConfig(hw, adapter);
    return {
      schemaVersion: 1,
      mediaBindingVersion: cfg.mediaBindingVersion || adapter.mediaBindingVersion || ('v-' + new Date().toISOString().slice(0, 10)),
      assetBaseUrl: cfg.assetBaseUrl || adapter.defaultAssetBaseUrl || '',
      defaultBackdropId: adapter.defaultBackdropId || '',
      defaultBackdrop: adapter.defaultBackdrop || '',
      backdrops: adapter.backdrops || [],
      autoOutfitRules: adapter.autoOutfitRules || [],
      avatarColors: adapter.avatarColors || {},
      circleTags: adapter.circleTags || {},
      characterGroups: adapter.characterGroups || [],
      outfitItems: adapter.outfitItems || [],
      characters: adapter.presetCharacters || {}
    };
  }

  function emitSync(hw, adapter) {
    const evName = adapter.syncEvent || 'st:galgame-config-updated';
    try {
      if (typeof hw.eventEmit === 'function') hw.eventEmit(evName);
      hw.dispatchEvent(new hw.CustomEvent(evName));
    } catch (_) {}
    try {
      window.dispatchEvent(new CustomEvent(evName));
    } catch (_) {}
  }

  function resolveUrl(rawUrl, base) {
    const s = String(rawUrl || '').trim();
    if (!s) return '';
    if (/^(https?:|data:|blob:|\/|\.)/i.test(s)) return s;
    const cleanBase = String(base || '').trim().replace(/\/+$/, '');
    if (!cleanBase) return s;
    return cleanBase + '/' + s.replace(/^\/+/, '');
  }

  function hasDualFormInPresets(presets, charName) {
    const p = presets && presets[charName];
    return Boolean(p && p.outfits && (p.outfits['成年态'] || p.outfits['少年态']));
  }

  function getPackFromPresets(presets, charName, formKey, outfitKey) {
    const p = (presets && presets[charName]) || {};
    if (!p.outfits) return p;
    const dual = hasDualFormInPresets(presets, charName);
    if (!outfitKey || outfitKey === 'default') {
      if (dual && formKey === '成年态' && p.outfits['成年态']) return p.outfits['成年态'];
      if (dual && formKey === '少年态' && p.outfits['少年态']) return p.outfits['少年态'];
      return p;
    }
    const prefixed = (formKey === '成年态' ? '成年' : '少年') + outfitKey;
    if (p.outfits[prefixed]) return p.outfits[prefixed];
    if (p.outfits[outfitKey]) return p.outfits[outfitKey];
    return p;
  }

  function resolvePreviewForAdapter(hw, adapter, opts) {
    const o = opts || {};
    const presets = (adapter && adapter.presetCharacters) || {};
    const mediaCfg = loadMediaConfig(hw, adapter);
    const charName = o.charName || Object.keys(presets)[0] || '';
    const formKey = o.formKey || '少年态';
    const outfitKey = o.outfitKey || 'default';
    const ek = o.exprKey || 'breath';
    const mediaMode = o.mediaMode || 'video';
    const pack = getPackFromPresets(presets, charName, formKey, outfitKey);
    const base = (o.assetBase !== undefined ? o.assetBase : (mediaCfg.assetBaseUrl || adapter.defaultAssetBaseUrl || ''));
    let raw = '';
    if (mediaMode === 'video') {
      raw = (pack.emotionVideos && pack.emotionVideos[ek]) ||
        (ek === 'breath' ? pack.dynamicVideo : '') ||
        (pack.emotionVideos && pack.emotionVideos.breath) ||
        pack.dynamicVideo ||
        (pack.emotionSprites && pack.emotionSprites[ek]) ||
        (pack.emotionSprites && pack.emotionSprites.breath) ||
        pack.sprite || '';
    } else if (mediaMode === 'sprite') {
      raw = (pack.emotionSprites && pack.emotionSprites[ek]) ||
        (ek === 'breath' ? pack.sprite : '') ||
        (pack.emotionSprites && pack.emotionSprites.breath) ||
        pack.sprite || '';
    } else {
      raw = (pack.emotionAvatars && pack.emotionAvatars[ek]) || pack.avatar || pack.sprite || '';
    }
    return { raw: raw, url: resolveUrl(raw, base), charName: charName, formKey: formKey, outfitKey: outfitKey, exprKey: ek, mediaMode: mediaMode };
  }

  const SC = '#' + MODAL_HOST_ID;
  const MODAL_CSS = [
    SC + ' { position: fixed; inset: 0; z-index: 2147483500; font-family: "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif; color: #2a2622; line-height: 1.5; }',
    SC + ' *, ' + SC + ' *::before, ' + SC + ' *::after { box-sizing: border-box; }',
    SC + ' button, ' + SC + ' input { font-family: inherit; }',
    SC + ' .backdrop { position: fixed; inset: 0; background: rgba(42, 38, 34, 0.56); backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); display: flex; align-items: center; justify-content: center; padding: 16px; }',
    SC + ' .dialog { width: min(960px, 95vw); max-height: 88vh; display: flex; flex-direction: column; background: #fbf6ea; border: 1px solid rgba(196, 54, 31, 0.42); border-radius: 4px; box-shadow: 0 2px 6px rgba(90, 70, 40, 0.10), 0 18px 48px -14px rgba(42, 30, 18, 0.45); overflow: hidden; }',
    SC + ' .head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; padding: 11px 16px; background: linear-gradient(180deg, #f7f1e3 0%, #f3ebda 100%); border-bottom: 1px solid #d8cdb8; }',
    SC + ' .title { display: flex; align-items: center; gap: 9px; font-family: "Songti SC", "SimSun", "Noto Serif SC", serif; font-size: 16px; font-weight: 800; letter-spacing: 0.08em; color: #2a2622; }',
    SC + ' .seal-mark { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: 3px; border: 1.5px solid #c4361f; color: #c4361f; font-size: 12px; font-weight: 800; background: rgba(196, 54, 31, 0.06); }',
    SC + ' .tabs { display: flex; gap: 4px; padding: 2px; border-radius: 3px; border: 1px solid #d8cdb8; background: #efe6d3; }',
    SC + ' .tab { cursor: pointer; border: 1px solid transparent; background: transparent; color: #6b6154; padding: 5px 12px; border-radius: 2px; font-size: 12px; font-weight: 700; letter-spacing: 0.04em; transition: all 0.14s ease; }',
    SC + ' .tab:hover { color: #721f12; background: rgba(251, 246, 234, 0.6); }',
    SC + ' .tab.active { background: #fbf6ea; color: #c4361f; border-color: rgba(196, 54, 31, 0.35); box-shadow: 0 1px 2px rgba(90, 70, 40, 0.08); }',
    SC + ' .close-btn { cursor: pointer; padding: 4px 10px; border-radius: 2px; border: 1px solid #d8cdb8; background: #fbf6ea; color: #6b6154; font-size: 12px; font-weight: 700; transition: all 0.14s ease; }',
    SC + ' .close-btn:hover { border-color: #c4361f; color: #c4361f; background: rgba(196, 54, 31, 0.08); }',
    SC + ' .body { flex: 1; overflow-y: auto; padding: 14px 16px 16px; background: #f7f1e3; }',
    SC + ' .diff-layout { display: grid; grid-template-columns: 214px minmax(0, 1fr); gap: 14px; align-items: start; }',
    SC + ' .char-list { display: flex; flex-direction: column; gap: 10px; max-height: 62vh; overflow-y: auto; padding-right: 4px; }',
    SC + ' .char-group-label { font-family: "Songti SC", "SimSun", "Noto Serif SC", serif; font-size: 11px; font-weight: 700; letter-spacing: 0.1em; color: #9c9080; padding: 2px 4px; border-bottom: 1px dashed #d8cdb8; margin-bottom: 4px; }',
    SC + ' .char-group-items { display: flex; flex-direction: column; gap: 4px; }',
    SC + ' .char-btn { cursor: pointer; width: 100%; text-align: left; padding: 7px 10px; border-radius: 3px; border: 1px solid #e5dcc9; border-left: 3px solid transparent; background: #fbf6ea; color: #2a2622; display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 12.5px; transition: all 0.13s ease; }',
    SC + ' .char-btn:hover { border-color: #d8cdb8; background: #fffdf7; }',
    SC + ' .char-btn.active { background: #fffdf7; border-color: rgba(196, 54, 31, 0.42); border-left-color: #c4361f; color: #721f12; font-weight: 700; }',
    SC + ' .char-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }',
    SC + ' .char-tag { font-size: 10px; color: #9c9080; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 82px; }',
    SC + ' .stage-panel { display: flex; flex-direction: column; gap: 10px; background: #fbf6ea; border: 1px solid #d8cdb8; border-radius: 3px; padding: 12px 14px; }',
    SC + ' .ctrl-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }',
    SC + ' .ctrl-label { font-size: 11px; font-weight: 700; color: #6b6154; min-width: 34px; }',
    SC + ' .pill-group { display: flex; flex-wrap: wrap; gap: 5px; }',
    SC + ' .pill { cursor: pointer; padding: 4px 10px; border-radius: 2px; border: 1px solid #d8cdb8; background: #f7f1e3; color: #6b6154; font-size: 11.5px; font-weight: 600; transition: all 0.13s ease; }',
    SC + ' .pill:hover { border-color: rgba(196, 54, 31, 0.55); color: #721f12; }',
    SC + ' .pill.active { background: #c4361f; border-color: #c4361f; color: #fbf6ea; }',
    SC + ' .preview-box { position: relative; min-height: 320px; max-height: 410px; border-radius: 3px; border: 1px solid #d8cdb8; display: flex; align-items: center; justify-content: center; overflow: hidden; padding: 14px; }',
    SC + ' .bg-paper { background: radial-gradient(circle at 50% 35%, #fffdf8 0%, #f3ebda 100%); }',
    SC + ' .bg-night { background: radial-gradient(circle at 50% 30%, #2a394d 0%, #1e2a3a 100%); }',
    SC + ' .bg-checker { background-color: #ebe3d3; background-image: linear-gradient(45deg, #ddd2be 25%, transparent 25%), linear-gradient(-45deg, #ddd2be 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #ddd2be 75%), linear-gradient(-45deg, transparent 75%, #ddd2be 75%); background-size: 18px 18px; background-position: 0 0, 0 9px, 9px -9px, -9px 0; }',
    SC + ' .preview-media { max-width: 100%; max-height: 375px; object-fit: contain; display: block; }',
    SC + ' .preview-empty { text-align: center; color: #6b6154; font-size: 12px; line-height: 1.7; max-width: 420px; }',
    SC + ' .preview-path { font-size: 11px; color: #6b6154; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; padding-top: 2px; border-top: 1px dashed #e5dcc9; }',
    SC + ' .mono { font-family: Consolas, "Courier New", monospace; font-size: 11px; color: #2a2622; word-break: break-all; }',
    SC + ' .settings-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px; }',
    SC + ' .card { background: #fbf6ea; border: 1px solid #d8cdb8; border-radius: 3px; padding: 12px 14px; display: flex; flex-direction: column; gap: 11px; }',
    SC + ' .card-title { font-family: "Songti SC", "SimSun", "Noto Serif SC", serif; font-size: 14px; font-weight: 800; color: #721f12; padding-bottom: 7px; border-bottom: 1px solid #e5dcc9; letter-spacing: 0.05em; }',
    SC + ' .row { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 12.5px; color: #2a2622; }',
    SC + ' .row-sub { font-size: 11px; color: #6b6154; margin-top: 2px; line-height: 1.5; }',
    SC + ' .range-wrap { display: flex; flex-direction: column; gap: 5px; }',
    SC + ' input[type="range"] { width: 100%; accent-color: #c4361f; cursor: pointer; }',
    SC + ' input[type="text"] { width: 100%; padding: 7px 10px; border-radius: 2px; border: 1px solid #d8cdb8; background: #fffdf8; color: #2a2622; font-size: 12px; outline: none; }',
    SC + ' input[type="text"]:focus { border-color: #c4361f; }',
    SC + ' .switch { position: relative; width: 38px; height: 20px; flex-shrink: 0; }',
    SC + ' .switch input { opacity: 0; width: 0; height: 0; }',
    SC + ' .slider { position: absolute; inset: 0; cursor: pointer; background: #d8cdb8; border-radius: 999px; transition: 0.18s; }',
    SC + ' .slider::before { content: ""; position: absolute; width: 14px; height: 14px; left: 3px; top: 3px; background: #fbf6ea; border-radius: 50%; transition: 0.18s; box-shadow: 0 1px 2px rgba(42, 38, 34, 0.25); }',
    SC + ' .switch input:checked + .slider { background: #c4361f; }',
    SC + ' .switch input:checked + .slider::before { transform: translateX(18px); }',
    SC + ' .btn { cursor: pointer; padding: 6px 12px; border-radius: 2px; border: 1px solid #d8cdb8; background: #f7f1e3; color: #2a2622; font-size: 12px; font-weight: 600; transition: all 0.14s ease; }',
    SC + ' .btn:hover { border-color: rgba(196, 54, 31, 0.55); background: rgba(196, 54, 31, 0.08); color: #721f12; }',
    SC + ' .btn-primary { background: #c4361f; border-color: #c4361f; color: #fbf6ea; }',
    SC + ' .btn-primary:hover { background: #a82c18; color: #fff; }',
    SC + ' .btn-danger { background: rgba(196, 54, 31, 0.08); border-color: rgba(196, 54, 31, 0.45); color: #962211; }',
    SC + ' .btn-danger:hover { background: #c4361f; color: #fbf6ea; }',
    SC + ' .toast { padding: 7px 11px; border-radius: 2px; background: #f3ebda; border: 1px solid rgba(217, 179, 108, 0.8); border-left: 3px solid #c4361f; color: #721f12; font-size: 12px; font-weight: 600; }',
    /* 方案 C：现代化（14px 圆角 / 纸白 / 触控 44px）+ 夜相 */
    SC + ' .dialog { background: #fdfbf7; border-radius: 14px; border-color: rgba(196, 54, 31, 0.3); }',
    SC + ' .head { background: #f6f2ea; }',
    SC + ' .tabs { border-radius: 999px; padding: 3px; }',
    SC + ' .tab { min-height: 44px; padding: 0 16px; border-radius: 999px; }',
    SC + ' .close-btn { min-height: 44px; min-width: 44px; padding: 0 16px; border-radius: 999px; }',
    SC + ' .body { background: #f6f2ea; }',
    SC + ' .stage-panel, ' + SC + ' .card { background: #fdfbf7; border-radius: 14px; }',
    SC + ' .char-btn { min-height: 44px; border-radius: 12px; background: #fdfbf7; }',
    SC + ' .pill { min-height: 44px; padding: 0 14px; border-radius: 999px; }',
    SC + ' .btn { min-height: 44px; padding: 0 16px; border-radius: 999px; }',
    SC + ' .preview-box { border-radius: 14px; }',
    SC + ' input[type="text"] { min-height: 44px; border-radius: 12px; }',
    SC + ' .row-sub, ' + SC + ' .ctrl-label, ' + SC + ' .preview-path, ' + SC + ' .char-tag { color: #6b6154; }',
    SC + ' .dialog.night { background: #22304a; border-color: rgba(232, 197, 107, 0.4); color: #f2eada; }',
    SC + ' .dialog.night .head { background: #1f2b40; border-bottom-color: #5c6e87; }',
    SC + ' .dialog.night .title, ' + SC + ' .dialog.night .card-title, ' + SC + ' .dialog.night .row { color: #f2eada; }',
    SC + ' .dialog.night .body { background: #1b273c; }',
    SC + ' .dialog.night .tabs { background: #1f2b40; border-color: #5c6e87; }',
    SC + ' .dialog.night .tab { color: #cfc5ae; }',
    SC + ' .dialog.night .tab.active { background: #2a3b59; color: #e8c56b; border-color: rgba(232, 197, 107, 0.5); }',
    SC + ' .dialog.night .stage-panel, ' + SC + ' .dialog.night .card, ' + SC + ' .dialog.night .char-btn { background: #22304a; border-color: #5c6e87; color: #f2eada; }',
    SC + ' .dialog.night .char-btn.active { border-left-color: #e8c56b; color: #f6e6ab; }',
    SC + ' .dialog.night .pill, ' + SC + ' .dialog.night .btn, ' + SC + ' .dialog.night .close-btn { background: transparent; border-color: #5c6e87; color: #cfc5ae; }',
    SC + ' .dialog.night .pill.active, ' + SC + ' .dialog.night .btn-primary { background: #e8c56b; border-color: #e8c56b; color: #1e2a3a; }',
    SC + ' .dialog.night .row-sub, ' + SC + ' .dialog.night .ctrl-label, ' + SC + ' .dialog.night .preview-path, ' + SC + ' .dialog.night .char-tag, ' + SC + ' .dialog.night .char-group-label { color: #a89e8a; }',
    SC + ' .dialog.night input[type="text"] { background: #1f2b40; border-color: #5c6e87; color: #f2eada; }',
    '@media (max-width: 720px) { ' + SC + ' .diff-layout { grid-template-columns: 1fr; } ' + SC + ' .char-list { max-height: none; } ' + SC + ' .char-group-items { flex-direction: row; flex-wrap: wrap; } ' + SC + ' .char-btn { width: auto; } }'
  ].join('\n');

  function openSettingsModal(initOpts) {
    const _io = initOpts || {};
    let hw = getHostWin();
    let hd = null;
    try { hd = hw && hw.document; } catch (_) {}
    if (!hd || !hd.body) {
      hw = window;
      hd = document;
    }
    if (!hd || !hd.body) return;

    const existing = hd.getElementById(MODAL_HOST_ID);
    if (existing) existing.remove();

    const host = hd.createElement('div');
    host.id = MODAL_HOST_ID;
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483500;';
    hd.body.appendChild(host);
    const modalRoot = host;

    const adapter = getAdapter(hw);
    const mediaCfg = loadMediaConfig(hw, adapter);
    let presets = adapter.presetCharacters || {};
    let groups = [];

    function rebuildGroups() {
      presets = adapter.presetCharacters || {};
      const seenPresetObjs = new Set();
      const nextGroups = [];
      const listedNames = new Set();
      resolveCanonicalGroups(adapter).forEach(function (g) {
        const valid = [];
        g.names.forEach(function (n) {
          if (presets[n]) {
            valid.push(n);
            listedNames.add(n);
            seenPresetObjs.add(presets[n]);
          }
        });
        if (valid.length) nextGroups.push({ label: g.label, names: valid });
      });
      const extraNames = [];
      Object.keys(presets).forEach(function (n) {
        if (listedNames.has(n)) return;
        if (seenPresetObjs.has(presets[n])) return;
        seenPresetObjs.add(presets[n]);
        extraNames.push(n);
      });
      if (extraNames.length) nextGroups.push({ label: '其余角色', names: extraNames });
      groups = nextGroups;
    }
    rebuildGroups();

    const firstChar = (groups[0] && groups[0].names[0]) || Object.keys(presets)[0] || '';

    const ui = {
      tab: _io.tab || 'diffs',
      charName: (_io.charName && presets[_io.charName]) ? _io.charName : firstChar,
      formKey: '少年态', // 少年态 | 成年态
      outfitKey: _io.outfitKey || 'default', // default | 祭典盛装 | 相扑服 | 温泉浴巾 | 纳凉常服 | 海边泳装 | 昭和运动服
      exprKey: _io.exprKey || 'breath', // breath | happy | shy | serious | surprised | sweat | angry | sad | smug | closed
      mediaMode: 'video', // video | sprite | avatar
      bgMode: 'paper', // paper | night | checker
      prefs: loadPrefs(hw),
      muted: isSoundMuted(hw),
      assetBase: mediaCfg.assetBaseUrl || adapter.defaultAssetBaseUrl || '',
      manifestUrl: mediaCfg.assetManifestUrl || (Array.isArray(adapter.assetManifestUrl) ? adapter.assetManifestUrl[0] : (adapter.assetManifestUrl || '')),
      toast: ''
    };

    function hasDualForm(charName) {
      return hasDualFormInPresets(presets, charName);
    }

    function resolvePreviewCandidate() {
      return resolvePreviewForAdapter(hw, adapter, {
        charName: ui.charName,
        formKey: ui.formKey,
        outfitKey: ui.outfitKey,
        exprKey: ui.exprKey,
        mediaMode: ui.mediaMode,
        assetBase: ui.assetBase
      });
    }

    function closeModal() {
      host.remove();
    }

    function renderDiffsTab() {
      if (!groups.length) {
        return '<div class="card"><div class="preview-empty">尚未加载角色预设资源。</div></div>';
      }
      const dual = hasDualForm(ui.charName);
      if (!dual) ui.formKey = '少年态';

      const charListHtml = groups.map(function (grp) {
        const items = grp.names.map(function (name) {
          const color = (adapter.avatarColors && adapter.avatarColors[name]) || (presets[name] && presets[name].color) || '#c4361f';
          const tag = (adapter.circleTags && adapter.circleTags[name]) || '';
          return '<button type="button" class="char-btn ' + (ui.charName === name ? 'active' : '') + '" data-char="' + escHtml(name) + '">' +
            '<span style="display:inline-flex;align-items:center;gap:7px;"><span class="char-dot" style="background:' + escHtml(color) + '"></span><span>' + escHtml(name) + '</span></span>' +
            (tag ? '<span class="char-tag">' + escHtml(tag) + '</span>' : '') +
            '</button>';
        }).join('');
        return '<div><div class="char-group-label">' + escHtml(grp.label) + '</div><div class="char-group-items">' + items + '</div></div>';
      }).join('');

      const formHtml = dual
        ? '<div class="ctrl-row"><span class="ctrl-label">形态</span><div class="pill-group">' +
            ['少年态', '成年态'].map(function (fk) {
              return '<button type="button" class="pill ' + (ui.formKey === fk ? 'active' : '') + '" data-form="' + fk + '">' + fk + '</button>';
            }).join('') +
          '</div></div>'
        : '';

      const curPreset = presets[ui.charName] || {};
      const availableOutfits = resolveOutfitItems(adapter).filter(function (o) {
        if (o.key === 'default') return true;
        return Boolean(curPreset.outfits && (curPreset.outfits[o.key] || curPreset.outfits['少年' + o.key] || curPreset.outfits['成年' + o.key]));
      });
      if (!availableOutfits.some(function (o) { return o.key === ui.outfitKey; })) {
        ui.outfitKey = 'default';
      }

      const outfitHtml = '<div class="ctrl-row"><span class="ctrl-label">服饰</span><div class="pill-group">' +
        availableOutfits.map(function (o) {
          return '<button type="button" class="pill ' + (ui.outfitKey === o.key ? 'active' : '') + '" data-outfit="' + escHtml(o.key) + '">' + escHtml(o.label) + '</button>';
        }).join('') +
        '</div></div>';

      const exprHtml = ui.mediaMode === 'avatar'
        ? ''
        : '<div class="ctrl-row"><span class="ctrl-label">表情</span><div class="pill-group">' +
          (Array.isArray(adapter && adapter.exprItems) && adapter.exprItems.length ? adapter.exprItems : DEFAULT_EXPR_ITEMS).map(function (ex) {
            return '<button type="button" class="pill ' + (ui.exprKey === ex.key ? 'active' : '') + '" data-expr="' + escHtml(ex.key) + '">' + escHtml(ex.label) + '</button>';
          }).join('') +
          '</div></div>';

      const modePills = [
        { k: 'video', l: '动态呼吸' },
        { k: 'sprite', l: '静态立绘' },
        { k: 'avatar', l: '方形头像' }
      ].map(function (m) {
        return '<button type="button" class="pill ' + (ui.mediaMode === m.k ? 'active' : '') + '" data-mode="' + m.k + '">' + m.l + '</button>';
      }).join('');

      const bgPills = [
        { k: 'paper', l: '和纸暖底' },
        { k: 'night', l: '夜戏深靛' },
        { k: 'checker', l: '透明方格' }
      ].map(function (b) {
        return '<button type="button" class="pill ' + (ui.bgMode === b.k ? 'active' : '') + '" data-bg="' + b.k + '">' + b.l + '</button>';
      }).join('');

      const cand = resolvePreviewCandidate();
      let mediaHtml = '';
      if (!cand.url) {
        mediaHtml = '<div class="preview-empty">「' + escHtml(ui.charName) + ' · ' + escHtml(ui.outfitKey === 'default' ? '默认常装' : ui.outfitKey) + '」暂无该类型资源，可切换上方展示类型查看。</div>';
      } else if (ui.mediaMode === 'video' && /\.webm(\?|$)/i.test(cand.url)) {
        mediaHtml = '<video class="preview-media" src="' + escHtml(cand.url) + '" autoplay loop muted playsinline id="diffMediaEl"></video>';
      } else {
        mediaHtml = '<img class="preview-media" src="' + escHtml(cand.url) + '" alt="' + escHtml(ui.charName) + '" id="diffMediaEl" />';
      }

      return '<div class="diff-layout">' +
        '<div class="char-list">' + charListHtml + '</div>' +
        '<div class="stage-panel">' +
          formHtml +
          outfitHtml +
          exprHtml +
          '<div class="ctrl-row" style="justify-content:space-between;">' +
            '<div class="ctrl-row"><span class="ctrl-label">形式</span><div class="pill-group">' + modePills + '</div></div>' +
            '<div class="ctrl-row"><span class="ctrl-label">衬底</span><div class="pill-group">' + bgPills + '</div></div>' +
          '</div>' +
          '<div class="preview-box bg-' + ui.bgMode + '" id="diffPreviewBox">' + mediaHtml + '</div>' +
          '<div class="preview-path"><span>路径：<span class="mono">' + escHtml(cand.raw || '未配置') + '</span></span></div>' +
        '</div>' +
      '</div>';
    }

    function renderPlaybackTab() {
      const p = ui.prefs;
      return '<div class="settings-grid">' +
        '<div class="card">' +
          '<div class="card-title">台词与自动播放节奏</div>' +
          '<div class="range-wrap">' +
            '<div class="row"><span>打字机出字速度</span><strong>' + p.typeSpeedMs + ' ms/字</strong></div>' +
            '<input type="range" min="10" max="100" step="2" value="' + p.typeSpeedMs + '" data-pref="typeSpeedMs" />' +
            '<div class="row-sub">数值越小越快（默认 36 ms；标点停顿自动按比例缩放）</div>' +
          '</div>' +
          '<div class="range-wrap">' +
            '<div class="row"><span>自动播放停顿间隔</span><strong>' + p.autoDelayMs + ' ms</strong></div>' +
            '<input type="range" min="600" max="4500" step="100" value="' + p.autoDelayMs + '" data-pref="autoDelayMs" />' +
            '<div class="row-sub">开启自动连播后，每句打完字等待进入下一句的毫秒数</div>' +
          '</div>' +
          '<div class="row"><div><div>默认开启自动播放</div><div class="row-sub">进入全屏舞台时自动开始连播</div></div><label class="switch"><input type="checkbox" data-pref="defaultAutoPlay" ' + (p.defaultAutoPlay ? 'checked' : '') + ' /><span class="slider"></span></label></div>' +
          '<div class="row"><div><div>播完自动关闭舞台</div><div class="row-sub">最后一句结束约 2.2 秒后自动返回聊天气泡</div></div><label class="switch"><input type="checkbox" data-pref="autoClose" ' + (p.autoClose ? 'checked' : '') + ' /><span class="slider"></span></label></div>' +
          '<div class="row"><div><div>舞台立绘景深表现</div><div class="row-sub">开启说话角色高亮聚焦与非说话者微暗景深</div></div><label class="switch"><input type="checkbox" data-pref="drv3Mode" ' + (p.drv3Mode !== false ? 'checked' : '') + ' /><span class="slider"></span></label></div>' +
        '</div>' +
        '<div class="card">' +
          '<div class="card-title">声效与缓存机制</div>' +
          '<div class="row"><div><div>剧场合成音效与场景底噪</div><div class="row-sub">打字音高、镜头震动与海岛环境白噪音</div></div><label class="switch"><input type="checkbox" data-pref="soundOn" ' + (!ui.muted ? 'checked' : '') + ' /><span class="slider"></span></label></div>' +
          '<div class="row"><div><div>静态立绘省流模式</div><div class="row-sub">优先加载高清静态表情立绘（PNG），不播放动态呼吸视频</div></div><label class="switch"><input type="checkbox" data-pref="staticSpriteMode" ' + (p.staticSpriteMode ? 'checked' : '') + ' /><span class="slider"></span></label></div>' +
          '<div class="row"><div><div>开播前预加载本场资产</div><div class="row-sub">仅预加载本场实际出场形态与服装，不拉取多余换装</div></div><label class="switch"><input type="checkbox" data-pref="preloadBeforePlay" ' + (p.preloadBeforePlay ? 'checked' : '') + ' /><span class="slider"></span></label></div>' +
          '<div class="row"><div><div>本地持久缓存（跨楼层共享）</div><div class="row-sub">自动走 CacheStorage / IndexedDB，后续同角色秒开</div></div><label class="switch"><input type="checkbox" data-pref="localCache" ' + (p.localCache ? 'checked' : '') + ' /><span class="slider"></span></label></div>' +
          '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:4px;">' +
            '<button type="button" class="btn btn-danger" data-action="clear-cache">清空本地缓存</button>' +
            '<button type="button" class="btn" data-action="reset-prefs">恢复默认节奏</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    }

    function renderAssetsTab() {
      const totalChars = groups.reduce(function (acc, g) { return acc + g.names.length; }, 0);
      return '<div class="settings-grid">' +
        '<div class="card">' +
          '<div class="card-title">图床基址与适配器</div>' +
          '<div class="row-sub">适配器：<strong>' + escHtml(adapter.id || 'generic') + '</strong> ｜ 标准角色：<strong>' + totalChars + ' 位</strong> ｜ 场景预设：<strong>' + ((adapter.backdrops && adapter.backdrops.length) || 0) + ' 处</strong></div>' +
          '<div style="display:flex;flex-direction:column;gap:6px;margin-top:4px;">' +
            '<label style="font-size:12px;color:#6b6154;font-weight:700;">静态与动态资源基址（assetBaseUrl）</label>' +
            '<input type="text" id="inpAssetBase" value="' + escHtml(ui.assetBase) + '" placeholder="' + escHtml(adapter.assetPlaceholder || 'https://testingcf.jsdelivr.net/gh/<user>/<assets-repo>@<ref>') + '" />' +
          '</div>' +
          '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:6px;">' +
            '<button type="button" class="btn btn-primary" data-action="save-base">保存并热更新小剧场</button>' +
            '<button type="button" class="btn" data-action="reset-base">恢复默认图床地址</button>' +
          '</div>' +
        '</div>' +
        '<div class="card">' +
          '<div class="card-title">远程 JSON 清单在线热更新</div>' +
          '<div class="row-sub">将图床链接、立绘/换装/表情路径与场景表存成在线 <span class="mono">assets-manifest.json</span>，改云端 JSON 即可全玩家热更新，无需重导角色卡。</div>' +
          '<div style="display:flex;flex-direction:column;gap:6px;margin-top:4px;">' +
            '<label style="font-size:12px;color:#6b6154;font-weight:700;">远程清单地址（assetManifestUrl）</label>' +
            '<input type="text" id="inpManifestUrl" value="' + escHtml(ui.manifestUrl) + '" placeholder="https://<user>.github.io/<assets-repo>/assets-manifest.json" />' +
          '</div>' +
          '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:6px;">' +
            '<button type="button" class="btn btn-primary" data-action="sync-manifest">立即拉取 JSON 热更新</button>' +
            '<button type="button" class="btn" data-action="export-manifest">导出当前配置为 JSON</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    }

    function render() {
      const content = ui.tab === 'diffs' ? renderDiffsTab() : (ui.tab === 'playback' ? renderPlaybackTab() : renderAssetsTab());
      modalRoot.innerHTML =
        '<style>' + MODAL_CSS + '</style>' +
        '<div class="backdrop" data-action="backdrop">' +
          '<div class="dialog' + (window.__WS_NIGHT_PHASE__ ? ' night' : '') + '" role="dialog" aria-label="' + escHtml(adapter.wandTitle || '角色差分鉴赏与剧场设置') + '">' +
            '<div class="head">' +
              '<div class="title"><span class="seal-mark">' + escHtml(adapter.sealMark || '鉴') + '</span><span>' + escHtml(adapter.wandTitle || '角色差分鉴赏与设置') + '</span></div>' +
              '<div class="tabs">' +
                '<button type="button" class="tab ' + (ui.tab === 'diffs' ? 'active' : '') + '" data-tab="diffs">角色差分鉴赏</button>' +
                '<button type="button" class="tab ' + (ui.tab === 'playback' ? 'active' : '') + '" data-tab="playback">播放与音效</button>' +
                '<button type="button" class="tab ' + (ui.tab === 'assets' ? 'active' : '') + '" data-tab="assets">图床与缓存</button>' +
              '</div>' +
              '<button type="button" class="close-btn" data-action="close" title="关闭">收起</button>' +
            '</div>' +
            '<div class="body">' +
              (ui.toast ? '<div class="toast" style="margin-bottom:12px;">' + escHtml(ui.toast) + '</div>' : '') +
              content +
            '</div>' +
          '</div>' +
        '</div>';

      const mediaEl = modalRoot.querySelector('#diffMediaEl');
      if (mediaEl) {
        mediaEl.addEventListener('error', function () {
          const box = modalRoot.querySelector('#diffPreviewBox');
          const cand = resolvePreviewCandidate();
          if (box) {
            box.innerHTML = '<div class="preview-empty">资源加载失败（请检查网络或图床基址）。<div class="mono" style="margin-top:6px;">' + escHtml(cand.url) + '</div></div>';
          }
        });
      }

      modalRoot.querySelector('[data-action="close"]')?.addEventListener('click', closeModal);
      modalRoot.querySelector('[data-action="backdrop"]')?.addEventListener('click', function (e) {
        if (e.target === e.currentTarget) closeModal();
      });
      modalRoot.querySelectorAll('[data-tab]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          ui.tab = btn.getAttribute('data-tab') || 'diffs';
          ui.toast = '';
          render();
        });
      });
      modalRoot.querySelectorAll('[data-char]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          ui.charName = btn.getAttribute('data-char') || '';
          ui.formKey = '少年态';
          ui.outfitKey = 'default';
          render();
        });
      });
      modalRoot.querySelectorAll('[data-form]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          ui.formKey = btn.getAttribute('data-form') || '少年态';
          render();
        });
      });
      modalRoot.querySelectorAll('[data-outfit]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          ui.outfitKey = btn.getAttribute('data-outfit') || 'default';
          render();
        });
      });
      modalRoot.querySelectorAll('[data-expr]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          ui.exprKey = btn.getAttribute('data-expr') || 'breath';
          render();
        });
      });
      modalRoot.querySelectorAll('[data-mode]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          ui.mediaMode = btn.getAttribute('data-mode') || 'video';
          render();
        });
      });
      modalRoot.querySelectorAll('[data-bg]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          ui.bgMode = btn.getAttribute('data-bg') || 'paper';
          render();
        });
      });

      modalRoot.querySelectorAll('[data-pref]').forEach(function (el) {
        el.addEventListener('change', function () {
          const key = el.getAttribute('data-pref');
          if (key === 'soundOn') {
            ui.muted = !el.checked;
            setSoundMuted(hw, ui.muted);
          } else if (el.type === 'checkbox') {
            ui.prefs[key] = !!el.checked;
            savePrefs(hw, ui.prefs);
          } else {
            ui.prefs[key] = Number(el.value);
            savePrefs(hw, ui.prefs);
          }
          emitSync(hw, adapter);
          ui.toast = '播放设置已保存并同步至所有楼层。';
          render();
        });
      });

      modalRoot.querySelector('[data-action="clear-cache"]')?.addEventListener('click', function () {
        const cacheKey = (adapter && adapter.cacheName) || 'st-galgame-assets-v1';
        const idbKey = (adapter && adapter.idbName) || 'st-galgame-assets-idb-v1';
        try {
          const cacheApi = hw.caches || (typeof caches !== 'undefined' ? caches : null);
          if (cacheApi) cacheApi.delete(cacheKey);
        } catch (_) {}
        try {
          const idb = hw.indexedDB || (typeof indexedDB !== 'undefined' ? indexedDB : null);
          if (idb) idb.deleteDatabase(idbKey);
        } catch (_) {}
        try {
          const store = hw.__WS_SHARED_ASSET_CACHE__;
          if (store) {
            const urlApi = hw.URL || URL;
            if (store.blobUrls) {
              store.blobUrls.forEach(function (bu) { try { urlApi.revokeObjectURL(bu); } catch (_) {} });
              store.blobUrls.clear();
            }
            if (store.inFlight) store.inFlight.clear();
            if (store.preloadedUrls) store.preloadedUrls.clear();
            store.idbPromise = null;
          }
        } catch (_) {}
        emitSync(hw, adapter);
        ui.toast = '已清空本地持久缓存与宿主内存池。';
        render();
      });

      modalRoot.querySelector('[data-action="reset-prefs"]')?.addEventListener('click', function () {
        ui.prefs = {
          autoClose: true,
          localCache: true,
          drv3Mode: true,
          staticSpriteMode: false,
          typeSpeedMs: 36,
          autoDelayMs: 1650,
          defaultAutoPlay: false,
          preloadBeforePlay: true
        };
        savePrefs(hw, ui.prefs);
        ui.muted = false;
        setSoundMuted(hw, false);
        emitSync(hw, adapter);
        ui.toast = '已恢复默认节奏与音效设置。';
        render();
      });

      modalRoot.querySelector('[data-action="save-base"]')?.addEventListener('click', function () {
        const inp = modalRoot.querySelector('#inpAssetBase');
        const nextBase = inp ? inp.value.trim().replace(/\/+$/, '') : '';
        ui.assetBase = nextBase;
        const cfg = loadMediaConfig(hw, adapter);
        cfg.assetBaseUrl = nextBase;
        saveMediaConfig(hw, adapter, cfg);
        emitSync(hw, adapter);
        ui.toast = '图床基址已保存并同步生效。';
        render();
      });

      modalRoot.querySelector('[data-action="reset-base"]')?.addEventListener('click', function () {
        ui.assetBase = adapter.defaultAssetBaseUrl || '';
        const cfg = loadMediaConfig(hw, adapter);
        delete cfg.assetBaseUrl;
        saveMediaConfig(hw, adapter, cfg);
        emitSync(hw, adapter);
        ui.toast = '已恢复默认图床地址。';
        render();
      });

      modalRoot.querySelector('[data-action="sync-manifest"]')?.addEventListener('click', async function () {
        const inp = modalRoot.querySelector('#inpManifestUrl');
        const nextUrl = inp ? inp.value.trim() : '';
        ui.manifestUrl = nextUrl;
        if (!nextUrl) {
          ui.toast = '请先填写远程 assets-manifest.json 链接。';
          render();
          return;
        }
        ui.toast = '正在拉取远程 JSON 图床清单…';
        render();
        const res = await syncManifestForAdapter(hw, adapter, nextUrl, { noCache: true });
        if (res && res.ok) {
          rebuildGroups();
          if (!presets[ui.charName]) ui.charName = (groups[0] && groups[0].names[0]) || Object.keys(presets)[0] || '';
          ui.assetBase = res.assetBaseUrl || ui.assetBase;
          ui.toast = '热更新成功！当前图床版本：' + (res.version || 'latest');
        } else {
          ui.toast = '拉取失败（' + String((res && res.reason) || '网络异常') + '），已保留本地配置。';
        }
        render();
      });

      modalRoot.querySelector('[data-action="export-manifest"]')?.addEventListener('click', function () {
        try {
          const obj = buildExportManifest(hw, adapter);
          const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'assets-manifest.json';
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
          ui.toast = '已导出 assets-manifest.json，可直接上传到 GitHub Pages / R2 开启热更新。';
        } catch (err) {
          ui.toast = '导出失败：' + String((err && err.message) || err);
        }
        render();
      });
    }

    render();
  }

  function safeOpenSettingsModal(initOpts) {
    try {
      openSettingsModal(initOpts);
    } catch (err) {
      try {
        alert('差分与设置面板打开失败：' + String((err && err.message) || err));
      } catch (_) {}
    }
  }

  function mountWandEntry() {
    window.__WS_OPEN_SETTINGS__ = safeOpenSettingsModal;
    if (document.body && document.body.classList.contains('is-portal-mode')) return;
    const hw = getHostWin();
    const hd = hw.document;
    if (!hd || !hd.body) return;

    // 如适配器声明了旧版悬浮按钮 ID，则按配置清理残留
    try {
      const legacyId = getActiveAdapter(hw).legacyFloatToggleId;
      if (legacyId) hd.getElementById(legacyId)?.remove();
    } catch (_) {}

    if (window.__THEATER_ADAPTER__) {
      hw.__ST_THEATER_LAST_ADAPTER__ = window.__THEATER_ADAPTER__;
    }
    hw.__ST_THEATER_WAND_OPEN__ = safeOpenSettingsModal;

    function injectIntoExtensionsMenu() {
      const menu = hd.getElementById('extensionsMenu') || hd.querySelector('#extensionsMenu');
      if (!menu) return false;
      if (hd.getElementById(WAND_ITEM_ID)) return true;

      const item = hd.createElement('div');
      item.id = WAND_ITEM_ID;
      item.className = 'list-group-item flex-container flexGap5 interactable';
      item.setAttribute('tabindex', '0');
      item.innerHTML =
        '<i class="fa-solid fa-masks-theater extensionsMenuExtensionButton"></i>' +
        '<span>' + escHtml((getActiveAdapter(hw).wandMenuLabel) || '小剧场与角色差分鉴赏') + '</span>';
      item.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        try { menu.style.display = 'none'; } catch (_) {}
        if (typeof hw.__ST_THEATER_WAND_OPEN__ === 'function') hw.__ST_THEATER_WAND_OPEN__();
      });
      menu.appendChild(item);
      return true;
    }

    const inlineGearBtn = document.getElementById('wandSettingsQuickBtn');
    if (inlineGearBtn && !inlineGearBtn.__stWandBound) {
      inlineGearBtn.__stWandBound = true;
      inlineGearBtn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        safeOpenSettingsModal();
      });
    }

    injectIntoExtensionsMenu();

    // 独立预览页无酒馆菜单时，右上角挂和纸朱砂入口按钮（可通过 adapter.wandFloatingButton === false 关闭）
    const activeAdp = getActiveAdapter(hw);
    const isStandalonePreview = hw === window && !hd.getElementById('send_form') && !hd.getElementById('extensionsMenuButton');
    if (isStandalonePreview) {
      if (activeAdp.wandFloatingButton !== false && !hd.getElementById(FALLBACK_BTN_ID)) {
        const btn = hd.createElement('button');
        btn.id = FALLBACK_BTN_ID;
        btn.type = 'button';
        btn.textContent = activeAdp.wandButtonLabel || '差分 · 设置';
        btn.style.cssText =
          'position:fixed;top:14px;right:16px;z-index:2147482000;cursor:pointer;padding:6px 14px;' +
          'border-radius:3px;border:1px solid rgba(196,54,31,0.52);background:#fbf6ea;' +
          'color:#721f12;font-family:"Songti SC","SimSun","Noto Serif SC",serif;font-size:12.5px;font-weight:700;' +
          'letter-spacing:0.06em;box-shadow:0 2px 8px rgba(42,30,18,0.16);';
        btn.addEventListener('click', function () {
          if (typeof hw.__ST_THEATER_WAND_OPEN__ === 'function') hw.__ST_THEATER_WAND_OPEN__();
        });
        hd.body.appendChild(btn);
      }
      return;
    }

    if (!hw.__ST_THEATER_WAND_CLICK_HOOK__) {
      hw.__ST_THEATER_WAND_CLICK_HOOK__ = true;
      hd.addEventListener('click', function (ev) {
        const t = ev && ev.target;
        if (t && t.closest && t.closest('#extensionsMenuButton')) {
          setTimeout(injectIntoExtensionsMenu, 0);
          setTimeout(injectIntoExtensionsMenu, 60);
        }
      }, true);
    }

    if (!hw.__ST_THEATER_WAND_OBSERVER__) {
      const obs = new hw.MutationObserver(function () {
        injectIntoExtensionsMenu();
      });
      obs.observe(hd.body, { childList: true, subtree: true });
      hw.__ST_THEATER_WAND_OBSERVER__ = obs;
    }
  }

  // 公开独立差分与设置插件 API（无需小剧场、无需舞台即可单独调用！）
  window.STGalgameWand = {
    version: '1.2.0',
    mount: () => mountWandEntry(),
    open: (opts) => safeOpenSettingsModal(opts),
    close: () => {
      const hw = getHostWin();
      try { hw.document.getElementById(MODAL_HOST_ID)?.remove(); } catch (_) {}
      try { document.getElementById(MODAL_HOST_ID)?.remove(); } catch (_) {}
    },
    resolvePreview: (opts) => {
      const hw = getHostWin();
      const adapter = getAdapter(hw);
      return resolvePreviewForAdapter(hw, adapter, opts);
    },
    getConfig: () => {
      const hw = getHostWin();
      const adapter = getAdapter(hw);
      return loadMediaConfig(hw, adapter);
    },
    saveConfig: (cfg) => {
      const hw = getHostWin();
      const adapter = getAdapter(hw);
      saveMediaConfig(hw, adapter, cfg);
      emitSync(hw, adapter);
    },
    applyManifest: (manifest, opts) => {
      const hw = getHostWin();
      const adapter = getAdapter(hw);
      return applyManifestForAdapter(hw, adapter, manifest, opts);
    },
    syncManifest: (url, opts) => {
      const hw = getHostWin();
      const adapter = getAdapter(hw);
      return syncManifestForAdapter(hw, adapter, url, opts);
    },
    getPrefs: () => loadPrefs(getHostWin()),
    savePrefs: (p) => savePrefs(getHostWin(), p)
  };

  const _wMods = Object.assign(
    { autoMount: true, wandSettings: true },
    (window.__THEATER_ADAPTER__ && window.__THEATER_ADAPTER__.modules) || {},
    (window.__ST_GALGAME_CONFIG__ && window.__ST_GALGAME_CONFIG__.modules) || {}
  );
  if (_wMods.autoMount !== false && _wMods.wandSettings !== false) {
    mountWandEntry();
  }
})();
