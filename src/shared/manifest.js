/**
 * Shared Remote Editable JSON Asset Manifest Merge, ETag SWR Sync, and Export
 * Single source of truth for both engine-core.js and wand-settings.js.
 */
import { expandMirrorUrls, fetchWithTimeout, rememberStickyMirror } from './cdn.js';

export const MANAGED_MEDIA_FIELDS = [
  'avatar',
  'sprite',
  'dynamicVideo',
  'live2dUrl',
  'l2dModelUrl',
  'emotionAvatars',
  'emotionSprites',
  'emotionVideos',
  'outfits',
  'defaultOutfitOnly',
  'color',
  'voice',
  'mediaBindingVersion',
];

export const DEFAULT_ONLY_CHAR_FIELDS = [
  'heightCm',
  'scale',
  'spriteScale',
  'videoScale',
  'offsetX',
  'offsetY',
];

export const SCHEMA_CDN_URL = 'https://testingcf.jsdelivr.net/gh/Nuroverm/st-galgame-engine@v1.3.1/schemas/assets-manifest.schema.json';

function deepClone(val) {
  return JSON.parse(JSON.stringify(val));
}

export function mergeManifestIntoState(adapter, cfg, manifest, opts) {
  const o = opts || {};
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return { ok: false, reason: 'invalid-manifest' };
  }
  const nextBase = String(manifest.assetBaseUrl || manifest.defaultAssetBaseUrl || '').trim().replace(/\/+$/, '');
  const nextVer = String(manifest.mediaBindingVersion || manifest.version || '').trim();
  const nextManifestUrl = typeof o.manifestUrl === 'string' ? o.manifestUrl.trim() : '';
  const nextEtag = typeof o.etag === 'string' ? o.etag.trim() : '';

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
  if (nextEtag) {
    cfg.manifestEtag = nextEtag;
  }
  if (Array.isArray(manifest.backdrops)) {
    adapter.backdrops = deepClone(manifest.backdrops);
  }
  if (typeof manifest.defaultBackdropId === 'string' && manifest.defaultBackdropId.trim()) {
    adapter.defaultBackdropId = manifest.defaultBackdropId.trim();
  }
  if (typeof manifest.defaultBackdrop === 'string' && manifest.defaultBackdrop.trim()) {
    adapter.defaultBackdrop = manifest.defaultBackdrop.trim();
  }
  if (Array.isArray(manifest.autoOutfitRules)) {
    adapter.autoOutfitRules = deepClone(manifest.autoOutfitRules);
  }
  if (manifest.avatarColors && typeof manifest.avatarColors === 'object') {
    adapter.avatarColors = Object.assign({}, adapter.avatarColors || {}, manifest.avatarColors);
  }
  if (manifest.circleTags && typeof manifest.circleTags === 'object') {
    adapter.circleTags = Object.assign({}, adapter.circleTags || {}, manifest.circleTags);
  }
  if (Array.isArray(manifest.characterGroups)) {
    adapter.characterGroups = deepClone(manifest.characterGroups);
  }
  if (Array.isArray(manifest.outfitItems)) {
    adapter.outfitItems = deepClone(manifest.outfitItems);
  }
  if (manifest.bgm && typeof manifest.bgm === 'object') {
    adapter.bgm = Object.assign({}, adapter.bgm || {}, deepClone(manifest.bgm));
  }
  if (manifest.voice && typeof manifest.voice === 'object') {
    adapter.voice = Object.assign({}, adapter.voice || {}, deepClone(manifest.voice));
  }

  const remoteChars = (manifest.characters && typeof manifest.characters === 'object')
    ? manifest.characters
    : ((manifest.presetCharacters && typeof manifest.presetCharacters === 'object') ? manifest.presetCharacters : null);

  if (remoteChars) {
    adapter.presetCharacters = adapter.presetCharacters || {};
    cfg.characters = cfg.characters || {};
    for (const [name, incoming] of Object.entries(remoteChars)) {
      if (!incoming || typeof incoming !== 'object') continue;
      const cloned = deepClone(incoming);
      adapter.presetCharacters[name] = Object.assign({}, adapter.presetCharacters[name] || {}, cloned);
      const cur = cfg.characters[name] || {};
      for (const f of MANAGED_MEDIA_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(cloned, f)) {
          cur[f] = deepClone(cloned[f]);
        }
      }
      for (const f of DEFAULT_ONLY_CHAR_FIELDS) {
        if (cur[f] === undefined && Object.prototype.hasOwnProperty.call(cloned, f)) {
          cur[f] = cloned[f];
        }
      }
      if (nextVer) cur.mediaBindingVersion = nextVer;
      cfg.characters[name] = cur;
    }
  }

  return {
    ok: true,
    version: nextVer,
    etag: nextEtag || cfg.manifestEtag || '',
    assetBaseUrl: cfg.assetBaseUrl || '',
    manifestUrl: nextManifestUrl || cfg.assetManifestUrl || (Array.isArray(adapter.assetManifestUrl) ? adapter.assetManifestUrl[0] : (adapter.assetManifestUrl || '')),
    manifest,
  };
}

export async function fetchRemoteManifest(params) {
  const p = params || {};
  const urls = expandMirrorUrls(p.rawTarget, p.hw);
  if (!urls.length) return { ok: false, reason: 'no-manifest-url' };
  if (typeof fetch !== 'function') return { ok: false, reason: 'no-fetch' };

  const primaryUrl = urls[0];
  const savedEtag = !p.force && typeof p.savedEtag === 'string' ? p.savedEtag.trim() : '';
  const timeoutMs = p.timeoutMs || 4500;
  let lastReason = 'fetch-failed';

  for (const cand of urls) {
    try {
      let reqUrl = cand;
      // When using ETag revalidation, keep URL stable so server/CDN can answer 304 Not Modified;
      // support both https:// URLs and relative local paths (e.g. ./assets-manifest.json)
      if (!savedEtag && p.noCache !== false && !/^file:/i.test(cand)) {
        reqUrl = cand + (cand.includes('?') ? '&' : '?') + '_st_m=' + Date.now();
      }
      const headers = {};
      if (savedEtag) headers['If-None-Match'] = savedEtag;
      const res = await fetchWithTimeout(reqUrl, { cache: 'no-store', headers }, timeoutMs);
      if (!res) {
        lastReason = 'empty-response';
        continue;
      }
      if (res.status === 304) {
        rememberStickyMirror(p.hw, cand);
        return {
          ok: true,
          notModified: true,
          sourceUrl: cand,
          primaryUrl,
          etag: savedEtag,
        };
      }
      if (!res.ok) {
        lastReason = 'http-' + res.status;
        continue;
      }
      rememberStickyMirror(p.hw, cand);
      const nextEtag = (res.headers && typeof res.headers.get === 'function')
        ? String(res.headers.get('etag') || '').trim()
        : '';
      const data = await res.json();
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        lastReason = 'invalid-manifest';
        continue;
      }
      return {
        ok: true,
        notModified: false,
        sourceUrl: cand,
        primaryUrl,
        etag: nextEtag,
        manifest: data,
      };
    } catch (err) {
      lastReason = String((err && err.message) || err || 'network-error');
    }
  }
  return { ok: false, reason: lastReason };
}

export function setAssetLinkInManifest(manifest, opts) {
  const o = opts || {};
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) return false;
  const charName = String(o.charName || '').trim();
  if (!charName) return false;
  const formKey = o.formKey || '少年态';
  const outfitKey = o.outfitKey || 'default';
  const exprKey = o.exprKey || 'breath';
  const mediaMode = o.mediaMode || 'sprite';
  const newUrl = String(o.newUrl == null ? '' : o.newUrl).trim();
  if (newUrl.length > 4096 || /[\u0000-\u001f\u007f]/.test(newUrl)) return false;

  const isRecord = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
  const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const mapField = (obj, key) => {
    if (!own(obj, key)) obj[key] = {};
    if (!isRecord(obj[key])) throw new Error('Invalid manifest object: ' + key);
    return obj[key];
  };
  const fields = { video: ['emotionVideos', 'dynamicVideo'], avatar: ['emotionAvatars', 'avatar'], sprite: ['emotionSprites', 'sprite'] };
  if (!own(fields, mediaMode) || !['少年态', '成年态'].includes(formKey) ||
      [charName, outfitKey, exprKey].some(k => typeof k !== 'string' || ['__proto__', 'prototype', 'constructor'].includes(k))) return false;

  const characters = mapField(manifest, own(manifest, 'characters') || !own(manifest, 'presetCharacters') ? 'characters' : 'presetCharacters');
  const ch = mapField(characters, charName);
  const hasDual = Boolean(ch.outfits && (ch.outfits['成年态'] || ch.outfits['少年态']));

  let target = ch;
  if (outfitKey === 'default') {
    if (hasDual) target = mapField(mapField(ch, 'outfits'), formKey);
  } else {
    const outfits = mapField(ch, 'outfits');
    const prefixed = (formKey === '成年态' ? '成年' : '少年') + outfitKey;
    const keyToUse = own(outfits, prefixed) || (hasDual && !own(outfits, outfitKey)) ? prefixed : outfitKey;
    target = mapField(outfits, keyToUse);
  }

  const [emotionField, baseField] = fields[mediaMode];
  mapField(target, emotionField)[exprKey] = newUrl;
  if (exprKey === 'breath') target[baseField] = newUrl;
  return true;
}

export function buildExportableManifest(adapter, cfg) {
  const c = cfg || {};
  const out = {
    ['\x24schema']: SCHEMA_CDN_URL,
    schemaVersion: 1,
    mediaBindingVersion: c.mediaBindingVersion || adapter.mediaBindingVersion || ('v-' + new Date().toISOString().slice(0, 10)),
    assetBaseUrl: c.assetBaseUrl || adapter.defaultAssetBaseUrl || '',
    defaultBackdropId: adapter.defaultBackdropId || '',
    defaultBackdrop: adapter.defaultBackdrop || '',
    backdrops: adapter.backdrops || [],
    autoOutfitRules: adapter.autoOutfitRules || [],
    avatarColors: adapter.avatarColors || {},
    circleTags: adapter.circleTags || {},
    characterGroups: adapter.characterGroups || [],
    outfitItems: adapter.outfitItems || [],
    characters: adapter.presetCharacters || {},
  };
  if (adapter.bgm && typeof adapter.bgm === 'object') out.bgm = adapter.bgm;
  if (adapter.voice && typeof adapter.voice === 'object') out.voice = adapter.voice;
  return out;
}
