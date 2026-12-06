(function () {
  'use strict';

  /**
   * 实测立绘/动态 WebM 垂直不透明占高比表（可由 scripts/audit-assets.py --emit-metrics 自动生成）
   * 格式：{ '<outfit>/<id>': [staticFillRatio, videoFillRatio] }
   */
  var REF_HEIGHT_CM = 180;
  var FILL_METRICS = {
    'default/hero': [0.98, 0.94],
    'default/partner': [0.98, 0.94],
    'swim/partner': [0.98, 0.94]
  };

  function calcScales(metricKey, heightCm) {
    var pair = FILL_METRICS[metricKey] || [0.98, 0.94];
    var sf = pair[0] || 0.98;
    var vf = pair[1] || 0.94;
    var ratio = (heightCm || REF_HEIGHT_CM) / REF_HEIGHT_CM;
    return {
      heightCm: heightCm || REF_HEIGHT_CM,
      spriteScale: Math.round((ratio / sf) * 1000) / 1000,
      videoScale: Math.round((ratio / vf) * 1000) / 1000,
      scale: Math.round((ratio / vf) * 1000) / 1000
    };
  }

  var EXPR_KEYS = [
    ['happy', '01_happy'],
    ['shy', '02_shy'],
    ['serious', '03_serious'],
    ['surprised', '04_surprised'],
    ['sweat', '05_sweat'],
    ['angry', '06_angry'],
    ['sad', '07_sad'],
    ['smug', '08_smug'],
    ['closed', '09_closed']
  ];

  function buildEmotionMedia(isOutfit, outfitKey, fileId, breathPath, spritePath, avatarPath) {
    var vidDir = isOutfit
      ? ('dynamic_expressions/outfits/' + outfitKey + '/' + fileId + '/')
      : ('dynamic_expressions/base/' + fileId + '/');
    var imgDir = isOutfit
      ? ('expressions/outfits/' + outfitKey + '/' + fileId + '/')
      : ('expressions/base/' + fileId + '/');
    var avDir = isOutfit
      ? ('avatars_expressions/outfits/' + outfitKey + '/' + fileId + '/')
      : ('avatars_expressions/base/' + fileId + '/');

    var emotionVideos = { breath: breathPath };
    var emotionSprites = { breath: spritePath };
    var emotionAvatars = { breath: avatarPath, calm: avDir + '00_calm.webp' };

    for (var i = 0; i < EXPR_KEYS.length; i++) {
      var key = EXPR_KEYS[i][0];
      var stem = EXPR_KEYS[i][1];
      emotionVideos[key] = vidDir + stem + '.webm';
      emotionSprites[key] = imgDir + stem + '.png';
      emotionAvatars[key] = avDir + stem + '.webp';
    }
    return {
      emotionVideos: emotionVideos,
      emotionSprites: emotionSprites,
      emotionAvatars: emotionAvatars
    };
  }

  function makeOutfitPack(fileId, outfitKey, heightCm) {
    var breath = 'dynamic_outfits/' + outfitKey + '/' + fileId + '_breath_alpha.webm';
    var sprite = 'outfits/' + outfitKey + '/' + fileId + '.png';
    var avatar = 'avatars_outfits/' + outfitKey + '/' + fileId + '.webp';
    var emo = buildEmotionMedia(true, outfitKey, fileId, breath, sprite, avatar);
    var sc = calcScales(outfitKey + '/' + fileId, heightCm);
    return Object.assign({
      avatar: avatar,
      sprite: sprite,
      dynamicVideo: breath,
      emotionAvatars: emo.emotionAvatars,
      emotionSprites: emo.emotionSprites,
      emotionVideos: emo.emotionVideos
    }, sc);
  }

  function makeCharacter(fileId, color, heightCm, outfits, extra) {
    var breath = 'dynamic/' + fileId + '_breath_alpha.webm';
    var sprite = 'sprites/' + fileId + '.png';
    var avatar = 'avatars/' + fileId + '.webp';
    var emo = buildEmotionMedia(false, '', fileId, breath, sprite, avatar);
    var sc = calcScales('default/' + fileId, heightCm);
    return Object.assign({
      color: color,
      avatar: avatar,
      sprite: sprite,
      dynamicVideo: breath,
      // 可选：填入 Live2D model3.json 地址即自动启用 PixiJS Live2D 渲染
      // live2dUrl: 'live2d/' + fileId + '/model3.json',
      emotionAvatars: emo.emotionAvatars,
      emotionSprites: emo.emotionSprites,
      emotionVideos: emo.emotionVideos,
      outfits: outfits || {},
      offsetX: 0,
      offsetY: 0
    }, sc, extra || {});
  }

  // 对接 Nuroverm/st-galgame-engine@v1.3.1 的通用适配器模板
  window.__THEATER_ADAPTER__ = {
    // === 1. 多卡隔离持久化键（每张卡务必改成全局唯一前缀！）===
    id: 'my-project-v1',
    title: 'My Visual Novel Theater',
    storageKey: 'myproj_gal_config_v1',
    globalVarKey: 'myproj_media_config_v1',
    syncEvent: 'myproj:media-config-updated',
    prefKey: 'myproj_theater_prefs_v1',
    soundKey: 'myproj_sound_muted_v1',
    cacheName: 'myproj-assets-v1',
    idbName: 'myproj-assets-idb-v1',

    // === 2. 图床连接 & 远程 JSON 清单在线热更新（推荐！）===
    // 把图床链接、角色立绘/换装/表情和背景列表存成在线 assets-manifest.json（见 references/assets-manifest.example.json）
    // 以后换图床、修白底图、加新换装只需编辑云端 JSON 并递增 mediaBindingVersion，玩家无需重新导入角色卡！
    // 若暂不启用远程热更新，把 assetManifestUrl 留空字符串 '' 即可，引擎自动使用下方本地配置。
    // 默认 false：先在「差分 · 设置 → 图床与缓存」保存 JSON 路径，点「点击更新」时再拉取刷新（如需启动自动拉取请设为 true）
    assetManifestUrl: '', // 例：'./assets-manifest.json' 或 'https://YOUR_USER.github.io/YOUR_ASSETS_REPO/assets-manifest.json'
    autoSyncManifest: false,

    // 本地离线兜底图床基址：生产环境请钉死具体 commit SHA 或不可变 Tag（例如 @a1b2c3d），避免使用 @main
    defaultAssetBaseUrl: 'https://testingcf.jsdelivr.net/gh/YOUR_USER/YOUR_ASSETS_REPO@COMMIT_SHA',
    assetPlaceholder: 'https://testingcf.jsdelivr.net/gh/YOUR_USER/YOUR_ASSETS_REPO@COMMIT_SHA',
    scaleVersion: 'height-strict-v1',
    // 修改素材路径或修复贴图后递增此值，自动刷新旧 localStorage 中的媒体映射
    mediaBindingVersion: 'myproj-assets-v1',

    // === 3. 舞台规则与默认背景 ===
    protagonistAlwaysOnStage: false,
    protagonistName: '主角',
    defaultBackdropId: 'bg_default',
    defaultBackdrop: 'backgrounds/bg_default.jpg',

    // 根据旁白优先自动切换场景背景（atmosphere: 'sea' | 'indoor' | 'rain' | 'none'）
    backdrops: [
      { id: 'bg_default', name: '日常街道', file: 'backgrounds/bg_default.jpg', keywords: ['街道', '广场', '公园'], atmosphere: 'none' },
      { id: 'bg_beach',   name: '海边沙滩', file: 'backgrounds/bg_beach.jpg',   keywords: ['海滩', '海岸', '沙滩', '码头'], atmosphere: 'sea' },
      { id: 'bg_room',    name: '室内房间', file: 'backgrounds/bg_room.jpg',    keywords: ['房间', '客厅', '教室', '书房'], atmosphere: 'indoor' }
    ],

    // 场景自动换装规则（支持 keywords/midKeywords 与 pattern/midPattern）
    autoOutfitRules: [
      { outfit: '泳装', keywords: ['海滩', '沙滩', '泳池', '下水'] },
      { outfit: '常服', pattern: '(商店街|咖啡馆)', midPattern: '(换上常服|便服)' }
    ],

    // === 4. 独立差分鉴赏 & 设置弹窗（wand-settings.js）配置 ===
    wandTitle: '角色差分鉴赏 · 剧场设置',
    sealMark: '鉴',
    wandMenuLabel: '小剧场与角色差分设置',
    wandButtonLabel: '差分 · 设置',
    wandFloatingButton: true,
    characterGroups: [
      { label: '主要角色', names: ['主角', '星野葵'] }
    ],
    outfitItems: [
      { key: 'default', label: '默认常装' },
      { key: '泳装',    label: '海边泳装' }
    ],

    // === 5. 配色、徽章与角色资产预设 ===
    avatarColors: {
      '主角': '#2b5f8f',
      '星野葵': '#3a7d6c'
    },
    circleTags: {
      '主角': '主角',
      '星野葵': '搭档'
    },
    presetCharacters: {
      '主角': makeCharacter('hero', '#2b5f8f', 175, {}),
      '星野葵': makeCharacter('partner', '#3a7d6c', 168, {
        '泳装': makeOutfitPack('partner', 'swim', 168)
      })
    }
  };
})();
