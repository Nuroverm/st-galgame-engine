/**
 * TypeScript definitions for st-galgame-engine (v1.3.1)
 * Covers both browser runtime globals (STGalgameEngine / STGalgameWand)
 * and Node.js ESM build helpers (src/build-shell.mjs).
 */

export type BuiltInThemeName =
  | 'default'
  | 'cyberpunk'
  | 'washi'
  | 'retro-rpg'
  | 'cinema'
  | 'frosted-glass';

export interface GalgameModulesConfig {
  autoMount?: boolean;
  dialogueStream?: boolean;
  stage?: boolean;
  dialogueBox?: boolean;
  wandSettings?: boolean;
  audio?: boolean;
}

export interface BackdropConfig {
  id: string;
  name?: string;
  file?: string;
  url?: string;
  keywords?: string[];
  atmosphere?: 'none' | 'sea' | 'indoor' | 'rain';
}

export interface AutoOutfitRule {
  outfit: string;
  keywords?: string[];
  midKeywords?: string[];
  pattern?: string;
  midPattern?: string;
}

export interface OutfitAssetConfig {
  heightCm?: number;
  scale?: number;
  spriteScale?: number;
  videoScale?: number;
  offsetX?: number;
  offsetY?: number;
  avatar?: string;
  sprite?: string;
  dynamicVideo?: string;
  emotionAvatars?: Record<string, string>;
  emotionSprites?: Record<string, string>;
  emotionVideos?: Record<string, string>;
}

export interface CharacterAssetConfig extends OutfitAssetConfig {
  color?: string;
  live2dUrl?: string;
  l2dModelUrl?: string;
  voice?: string | Record<string, unknown>;
  defaultOutfitOnly?: boolean;
  mediaBindingVersion?: string;
  outfits?: Record<string, OutfitAssetConfig>;
}

export interface AssetsManifest {
  $schema?: string;
  schemaVersion?: 1;
  mediaBindingVersion?: string;
  version?: string;
  assetBaseUrl?: string;
  defaultAssetBaseUrl?: string;
  defaultBackdropId?: string;
  defaultBackdrop?: string;
  backdrops?: BackdropConfig[];
  autoOutfitRules?: AutoOutfitRule[];
  avatarColors?: Record<string, string>;
  circleTags?: Record<string, string>;
  characterGroups?: Array<{ label: string; names: string[] }>;
  outfitItems?: Array<{ key: string; label: string }>;
  bgm?: Record<string, string>;
  voice?: Record<string, unknown>;
  characters?: Record<string, CharacterAssetConfig>;
  presetCharacters?: Record<string, CharacterAssetConfig>;
}

export interface TheaterAdapter extends Omit<AssetsManifest, 'characters'> {
  id: string;
  title?: string;
  storageKey?: string;
  globalVarKey?: string;
  syncEvent?: string;
  prefKey?: string;
  soundKey?: string;
  cacheName?: string;
  idbName?: string;
  assetManifestUrl?: string | string[];
  autoSyncManifest?: boolean;
  assetPlaceholder?: string;
  scaleVersion?: string;
  protagonistAlwaysOnStage?: boolean;
  protagonistName?: string;
  wandTitle?: string;
  sealMark?: string;
  wandMenuLabel?: string;
  wandButtonLabel?: string;
  wandFloatingButton?: boolean;
  legacyFloatToggleId?: string;
  exprItems?: Array<{ key: string; label: string }>;
  modules?: GalgameModulesConfig;
  themeTokens?: Record<string, string>;
  presetCharacters?: Record<string, CharacterAssetConfig>;
}

export interface PluginCue {
  tag: string;
  raw: string;
  args: string[];
  params: Record<string, string>;
}

export interface ScriptLine {
  type: 'dialogue' | 'narration' | 'stage';
  speaker: string;
  emotion: string;
  emotionExplicit?: boolean;
  text: string;
  cues: Array<Record<string, unknown>>;
  pluginCues?: PluginCue[];
  inlineLabels: string[];
}

export interface StepEventDetail {
  index: number;
  total: number;
  item: ScriptLine;
  stageState: Record<string, unknown>;
  backdrop: { id: string; name: string; url: string };
  textFx: string;
}

export interface ManifestSyncResult {
  ok: boolean;
  notModified?: boolean;
  reason?: string;
  sourceUrl?: string;
  version?: string;
  etag?: string;
  assetBaseUrl?: string;
  manifestUrl?: string;
  manifest?: AssetsManifest;
}

export interface STGalgameEngineAPI {
  version: string;
  adapterId: string;
  modules: Required<GalgameModulesConfig>;
  parser: {
    parseScript(rawText: string): { displayItems: unknown[]; scriptLines: ScriptLine[]; castNames: string[] };
    parseCueLine(line: string): Record<string, unknown> | null;
    parsePluginCueLine(line: string): PluginCue | null;
    parseTransforms(tokens: string[]): Record<string, unknown>;
    computeStateAt(lineIdx: number): Record<string, unknown>;
    resolveEmoKey(emotion: string, strict?: boolean): string | null;
    resolveEmoEntry(emotion: string, strict?: boolean): Record<string, unknown> | null;
  };
  assets: {
    getAssetBase(): string;
    resolveUrl(relOrAbsUrl: string): string;
    getCharAsset(name: string, emotion?: string, opts?: { outfit?: string }): Record<string, unknown>;
    getCharPreset(name: string): CharacterAssetConfig;
    resolveBackdrop(lineIdx: number): { id: string; name: string; url: string };
    ensureLocal(url: string): Promise<string>;
    preloadScene(startIdx?: number, opts?: { staticOnly?: boolean }): void;
    clearCache(): void;
    getManifestUrl(): string;
    applyManifest(manifest: AssetsManifest, opts?: { manifestUrl?: string; etag?: string; persist?: boolean }): ManifestSyncResult;
    syncManifest(url?: string | string[], opts?: { force?: boolean; noCache?: boolean; timeoutMs?: number; persist?: boolean }): Promise<ManifestSyncResult>;
  };
  plugins: {
    registerCueHandler(tag: string, handler: (cue: PluginCue, ctx: StepEventDetail) => void): () => void;
    unregisterCueHandler(tag: string, handler?: (cue: PluginCue, ctx: StepEventDetail) => void): void;
    listCueHandlers(): string[];
    useBeforeStep(middleware: (ctx: StepEventDetail) => void): () => void;
  };
  audio: {
    playTypeTick(speaker?: string): void;
    playCameraSfx(kind?: string): void;
    playPaperSnap(kind?: 'popup' | 'popdown' | 'flip' | 'cutin'): void;
    playCameraPan(): void;
    startAmbient(bgId?: string, isRain?: boolean): void;
    stopAmbient(): void;
    toggleMute(bgId?: string, isRain?: boolean): boolean;
    isMuted(): boolean;
  };
  prefs: {
    get(): Record<string, unknown>;
    set(patch: Record<string, unknown>): Record<string, unknown>;
    getMediaMode(): 'dynamic' | 'static';
    setMediaMode(mode: 'dynamic' | 'static'): void;
    getDrv3Mode(): boolean;
    setDrv3Mode(enabled: boolean): void;
    getConfig(): Record<string, unknown>;
    saveConfig(cfg: Record<string, unknown>): void;
  };
  stage: {
    loadScript(rawText: string, opts?: { renderStream?: boolean; preload?: boolean }): void;
    mountInto(containerEl: HTMLElement, opts?: { startIndex?: number; dialogueBox?: boolean; skipPreload?: boolean }): boolean;
    open(startIndex?: number): boolean;
    close(): void;
    showLine(index: number): void;
    next(): number;
    prev(): number;
    setDialogueBoxVisible(visible: boolean): void;
    getState(): {
      index: number;
      total: number;
      isOpen: boolean;
      castNames: string[];
      currentItem: ScriptLine | null;
      stageState: Record<string, unknown> | null;
    };
  };
  on(eventName: string, handler: (detail: unknown) => void): () => void;
  off(eventName: string, handler: (detail: unknown) => void): void;
  emit(eventName: string, detail?: unknown): void;
}

export interface STGalgameWandAPI {
  version: string;
  mount(): void;
  open(opts?: { tab?: 'diffs' | 'playback' | 'assets'; charName?: string; outfitKey?: string; exprKey?: string }): void;
  close(): void;
  resolvePreview(opts?: {
    charName?: string;
    formKey?: string;
    outfitKey?: string;
    exprKey?: string;
    mediaMode?: 'video' | 'sprite' | 'avatar';
    assetBase?: string;
  }): { raw: string; url: string; charName: string; formKey: string; outfitKey: string; exprKey: string; mediaMode: string };
  getConfig(): Record<string, unknown>;
  saveConfig(cfg: Record<string, unknown>): void;
  applyManifest(manifest: AssetsManifest, opts?: { manifestUrl?: string; etag?: string; persist?: boolean }): ManifestSyncResult;
  syncManifest(url?: string | string[], opts?: { force?: boolean; noCache?: boolean; timeoutMs?: number; persist?: boolean }): Promise<ManifestSyncResult>;
  getPrefs(): Record<string, unknown>;
  savePrefs(prefs: Record<string, unknown>): void;
}

declare global {
  interface Window {
    __THEATER_ADAPTER__?: TheaterAdapter;
    __ST_GALGAME_CONFIG__?: { modules?: GalgameModulesConfig };
    STGalgameEngine?: STGalgameEngineAPI;
    STGalgameWand?: STGalgameWandAPI;
  }
}

export const DEFAULT_ENGINE_REPO: string;
export const DEFAULT_ENGINE_REF: string;
export const BUILT_IN_THEMES: BuiltInThemeName[];
export const DEFAULT_CDN_HOSTS: string[];

export function assertScriptGuardrails(scriptCode: string, filename?: string): void;
export function ensureSingleHtmlFence(htmlDoc: string): string;
export function readThemeCss(themeName?: BuiltInThemeName): string;
export function readDefaultShellHtml(): string;
export function readPreviewWorkbenchHtml(): string;
export function readStreamingTemplateHtml(): string;
export function buildShellHtmlDoc(options: {
  mode?: 'cdn' | 'inline';
  engineRepo?: string;
  engineRef?: string;
  cdnHosts?: string[];
  assetBaseUrl?: string;
  theme?: BuiltInThemeName;
  adapterPath?: string;
  adapterCode?: string;
  cssPath?: string;
  cssCode?: string;
  htmlPath?: string;
  htmlCode?: string;
  modules?: GalgameModulesConfig;
  skipCdnCheck?: boolean;
}): Promise<string>;
export function buildShellRegexHtml(options: Parameters<typeof buildShellHtmlDoc>[0]): Promise<string>;
export function buildSillyTavernRegexJson(options: {
  id?: string;
  scriptName?: string;
  findRegex?: string;
  replaceString: string;
  markdownOnly?: boolean;
}): Record<string, unknown>;
