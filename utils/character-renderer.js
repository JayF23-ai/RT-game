// Layered 2.5D Chibi Character Renderer with Equipped Weapon, Shield & Charm
// Supports 4-direction anchors (down, up, left, right), zOrder sorting,
// idle / walk / attack / hurt animations, optional PNG assets in assets/rpg/,
// and crisp pixel/vector fallbacks with rarity borders.

export const RARITY_META = {
  common: {
    id: 'common',
    label: 'Common',
    color: '#64748B',
    glow: 'rgba(100, 116, 139, 0.35)',
    bg: '#F1F5F9',
    text: '#475569',
  },
  rare: {
    id: 'rare',
    label: 'Rare',
    color: '#2563EB',
    glow: 'rgba(37, 99, 235, 0.42)',
    bg: '#DBEAFE',
    text: '#1D4ED8',
  },
  epic: {
    id: 'epic',
    label: 'Epic',
    color: '#7C3AED',
    glow: 'rgba(124, 58, 237, 0.45)',
    bg: '#EDE9FE',
    text: '#6D28D9',
  },
  legendary: {
    id: 'legendary',
    label: 'Legendary',
    color: '#D97706',
    glow: 'rgba(245, 158, 11, 0.55)',
    bg: '#FEF3C7',
    text: '#B45309',
  },
  relic: {
    id: 'relic',
    label: 'Relic',
    color: '#E11D48',
    glow: 'rgba(225, 29, 72, 0.55)',
    bg: '#FFE4E6',
    text: '#BE123C',
  },
};

export const AVATAR_OUTFITS = [
  { id: 'hoodie', label: 'Hoodie', icon: '🧥', hairStyle: 0 },
  { id: 'shirt', label: 'Shirt', icon: '👔', hairStyle: 4 },
  { id: 'tshirt', label: 'T-Shirt', icon: '👕', hairStyle: 3 },
  { id: 'jacket', label: 'Sporty', icon: '🏃', hairStyle: 0 },
  { id: 'aodai', label: 'Ao Dai', icon: '🌸', hairStyle: 1 },
  { id: 'glasses', label: 'Glasses', icon: '👓', hairStyle: 4 },
  { id: 'cap', label: 'Cap', icon: '🧢', hairStyle: 5 },
  { id: 'crown', label: 'Crown', icon: '👑', hairStyle: 2 },
];

const VALID_OUTFIT_IDS = new Set(AVATAR_OUTFITS.map((o) => o.id));

export function normalizeOutfit(outfit) {
  return VALID_OUTFIT_IDS.has(outfit) ? outfit : 'hoodie';
}

const HAIR_PALETTES = [
  { main: '#3B2820', dark: '#241712', light: '#593E32' },
  { main: '#6E3F24', dark: '#4B2915', light: '#8F5534' },
  { main: '#1F2937', dark: '#0F172A', light: '#374151' },
  { main: '#9A5B25', dark: '#703F16', light: '#B87336' },
  { main: '#4A3228', dark: '#2E1E17', light: '#69493B' },
  { main: '#7C2D12', dark: '#541C09', light: '#9A3B1B' },
];

// 4-direction equipment anchors with explicit zOrder (body = 10)
export const EQUIPMENT_ANCHORS = {
  down: {
    charm: { x: 14, y: -26, rot: 0, scale: 0.92, zOrder: 12 },
    shield: { x: -15, y: 1, rot: -0.08, scale: 1, zOrder: 14 },
    weapon: { x: 16, y: -1, rot: 0.35, scale: 1, zOrder: 16 },
  },
  up: {
    charm: { x: -14, y: -26, rot: 0, scale: 0.88, zOrder: 6 },
    shield: { x: 14, y: 1, rot: 0.08, scale: 0.95, zOrder: 7 },
    weapon: { x: -15, y: -2, rot: -0.35, scale: 0.95, zOrder: 8 },
  },
  left: {
    charm: { x: 12, y: -26, rot: 0, scale: 0.9, zOrder: 12 },
    shield: { x: 11, y: 2, rot: 0.12, scale: 0.96, zOrder: 7 },
    weapon: { x: -16, y: -1, rot: -0.45, scale: 1, zOrder: 16 },
  },
  right: {
    charm: { x: -12, y: -26, rot: 0, scale: 0.9, zOrder: 12 },
    shield: { x: -11, y: 2, rot: -0.12, scale: 0.96, zOrder: 7 },
    weapon: { x: 16, y: -1, rot: 0.45, scale: 1, zOrder: 16 },
  },
};

// Trimmed transparent Tiny Swords-style PNG icons in assets/items/{weapons,armors,charms}/
export const ITEM_SPRITE_MAP = {
  // Weapons (by item ID & visual key)
  wp_pencil_blade: './assets/items/weapons/pencil.png',
  pencil: './assets/items/weapons/pencil.png',
  wp_ember_dagger: './assets/items/weapons/ember_dagger.png',
  ember_dagger: './assets/items/weapons/ember_dagger.png',
  wp_fountain_sword: './assets/items/weapons/fountain_sword.png',
  fountain_sword: './assets/items/weapons/fountain_sword.png',
  wp_iron_spear: './assets/items/weapons/iron_spear.png',
  iron_spear: './assets/items/weapons/iron_spear.png',
  wp_syntax_rapier: './assets/items/weapons/syntax_rapier.png',
  syntax_rapier: './assets/items/weapons/syntax_rapier.png',
  wp_grammar_halberd: './assets/items/weapons/grammar_sword.png',
  grammar_sword: './assets/items/weapons/grammar_sword.png',
  wp_crimson_katana: './assets/items/weapons/crimson_katana.png',
  crimson_katana: './assets/items/weapons/crimson_katana.png',
  'idiom-wand': './assets/items/weapons/idiom-wand.png',
  wp_lexicon_excalibur: './assets/items/weapons/golden_sword.png',
  golden_sword: './assets/items/weapons/golden_sword.png',
  wp_aether_greatsword: './assets/items/weapons/aether_greatsword.png',
  aether_greatsword: './assets/items/weapons/aether_greatsword.png',

  // Armors / Shields (by item ID & visual key)
  sh_notebook_cover: './assets/items/armors/notebook_shield.png',
  notebook_shield: './assets/items/armors/notebook_shield.png',
  ar_scout_tunic: './assets/items/armors/scout_tunic.png',
  scout_tunic: './assets/items/armors/scout_tunic.png',
  ar_oak_buckler: './assets/items/armors/oak_buckler.png',
  oak_buckler: './assets/items/armors/oak_buckler.png',
  sh_dictionary_shield: './assets/items/armors/dict_shield.png',
  dict_shield: './assets/items/armors/dict_shield.png',
  ar_archivist_cloak: './assets/items/armors/archivist_cloak.png',
  archivist_cloak: './assets/items/armors/archivist_cloak.png',
  sh_scholar_aegis: './assets/items/armors/epic_shield.png',
  epic_shield: './assets/items/armors/epic_shield.png',
  ar_knight_plate: './assets/items/armors/knight_plate.png',
  knight_plate: './assets/items/armors/knight_plate.png',
  'scholar-robe': './assets/items/armors/scholar-robe.png',
  sh_encyclopedia_wall: './assets/items/armors/golden_shield.png',
  golden_shield: './assets/items/armors/golden_shield.png',
  ar_citadel_bulwark: './assets/items/armors/citadel_bulwark.png',
  citadel_bulwark: './assets/items/armors/citadel_bulwark.png',

  // Charms (by item ID & visual key)
  ch_lucky_eraser: './assets/items/charms/eraser_charm.png',
  eraser_charm: './assets/items/charms/eraser_charm.png',
  ch_quill_feather: './assets/items/charms/quill_feather.png',
  quill_feather: './assets/items/charms/quill_feather.png',
  ch_vocab_compass: './assets/items/charms/compass.png',
  compass: './assets/items/charms/compass.png',
  ch_stone_amulet: './assets/items/charms/stone_amulet.png',
  stone_amulet: './assets/items/charms/stone_amulet.png',
  ch_codex_seal: './assets/items/charms/codex_seal.png',
  codex_seal: './assets/items/charms/codex_seal.png',
  ch_scholar_lens: './assets/items/charms/lens_charm.png',
  lens_charm: './assets/items/charms/lens_charm.png',
  ch_rune_lantern: './assets/items/charms/rune_lantern.png',
  rune_lantern: './assets/items/charms/rune_lantern.png',
  'overdrive-ring': './assets/items/charms/overdrive-ring.png',
  ch_crown_bookmark: './assets/items/charms/crown_bookmark.png',
  crown_bookmark: './assets/items/charms/crown_bookmark.png',
  ch_chronicle_orb: './assets/items/charms/chronicle_orb.png',
  chronicle_orb: './assets/items/charms/chronicle_orb.png',
};

export const KNOWN_ITEM_SPRITES = new Set(Object.values(ITEM_SPRITE_MAP));

const FALLBACK_EMOJI_MAP = {
  pencil: '✏️',
  ember_dagger: '🗡️',
  fountain_sword: '🖋️',
  iron_spear: '🔱',
  syntax_rapier: '⚔️',
  grammar_sword: '⚔️',
  crimson_katana: '🔥',
  'idiom-wand': '🪄',
  golden_sword: '🌟',
  aether_greatsword: '⚡',
  notebook_shield: '📓',
  scout_tunic: '🦺',
  oak_buckler: '🛡️',
  dict_shield: '📘',
  archivist_cloak: '🧥',
  epic_shield: '🛡️',
  knight_plate: '🛡️',
  'scholar-robe': '👘',
  golden_shield: '💠',
  citadel_bulwark: '🏰',
  eraser_charm: '🧽',
  quill_feather: '🪶',
  compass: '🧭',
  stone_amulet: '🪨',
  codex_seal: '🔖',
  lens_charm: '🔎',
  rune_lantern: '🏮',
  'overdrive-ring': '💍',
  crown_bookmark: '👑',
  chronicle_orb: '🔮',
};

const ARENA_SPRITE_MAP = {
  goblin_normal: './assets/tiny-swords/goblin_normal.png',
  golem_ironclad: './assets/tiny-swords/golem_ironclad.png',
  boss_dragon: './assets/tiny-swords/boss_dragon.png',
};

const pngCache = new Map();

function normalizeBundledSpritePath(rawPath) {
  const s = String(rawPath || '').trim();
  if (!s) return null;
  if (s.startsWith('./')) return s;
  if (s.startsWith('/')) return `.${s}`;
  return `./${s}`;
}

function loadCachedPng(url, onLoad = null) {
  if (!url) return null;
  if (pngCache.has(url)) {
    const entry = pngCache.get(url);
    if (entry.status === 'loaded') return entry.img;
    if (entry.status === 'loading' && typeof onLoad === 'function') {
      entry.listeners.add(onLoad);
    }
    return null;
  }
  const entry = { status: 'loading', img: null, listeners: new Set() };
  if (typeof onLoad === 'function') {
    entry.listeners.add(onLoad);
  }
  pngCache.set(url, entry);

  if (typeof Image !== 'undefined') {
    const img = new Image();
    img.onload = () => {
      entry.status = 'loaded';
      entry.img = img;
      for (const cb of entry.listeners) {
        try {
          cb(img);
        } catch {
          // Ignore callback errors
        }
      }
      entry.listeners.clear();
    };
    img.onerror = () => {
      entry.status = 'missing';
      entry.listeners.clear();
    };
    img.src = url;
  } else {
    entry.status = 'missing';
    entry.listeners.clear();
  }
  return null;
}

export function getFallbackItemEmoji(item) {
  if (!item || typeof item !== 'object') return '🎒';
  if (item.id && FALLBACK_EMOJI_MAP[item.id]) return FALLBACK_EMOJI_MAP[item.id];
  if (item.visual && FALLBACK_EMOJI_MAP[item.visual]) return FALLBACK_EMOJI_MAP[item.visual];
  const slot = item.slot === 'armor' ? 'shield' : item.slot;
  if (slot === 'weapon') return '⚔️';
  if (slot === 'shield') return '🛡️';
  if (slot === 'charm') return '✨';
  return '🎒';
}

/**
 * Resolves a verified bundled PNG sprite path for an item.
 * Only returns paths known to exist in the static bundle so missing/unknown sprites
 * NEVER trigger 404 network errors or undefined crashes.
 */
export function resolveItemSpriteUrl(item) {
  if (!item || typeof item !== 'object') return null;
  const direct = normalizeBundledSpritePath(item.sprite || item.spriteUrl);
  if (direct && KNOWN_ITEM_SPRITES.has(direct)) return direct;
  if (item.id && ITEM_SPRITE_MAP[item.id]) return ITEM_SPRITE_MAP[item.id];
  if (item.visual && ITEM_SPRITE_MAP[item.visual]) return ITEM_SPRITE_MAP[item.visual];
  return null;
}

/**
 * Safe icon resolver for DOM & Canvas callers: returns both a verified spriteUrl (or null)
 * and a guaranteed emoji fallback so rendering never throws or 404s.
 */
export function resolveItemVisual(item) {
  const spriteUrl = resolveItemSpriteUrl(item);
  const fallbackIcon = getFallbackItemEmoji(item);
  const alt = item && typeof item === 'object' && item.name ? String(item.name) : 'Equipment';
  return {
    spriteUrl,
    fallbackIcon,
    alt,
    isFallback: !spriteUrl,
  };
}

function getOptionalItemPng(item, onLoad = null) {
  return loadCachedPng(resolveItemSpriteUrl(item), onLoad);
}

export function getArenaEnemySprite(kind = 'goblin_normal') {
  return loadCachedPng(ARENA_SPRITE_MAP[kind] || ARENA_SPRITE_MAP.goblin_normal);
}

function hashString(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function shadeHex(hex, amount) {
  const clean = String(hex || '#2F855A').replace('#', '');
  const num =
    parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16) ||
    0x2f855a;
  const r = Math.max(0, Math.min(255, ((num >> 16) & 0xff) + amount));
  const g = Math.max(0, Math.min(255, ((num >> 8) & 0xff) + amount));
  const b = Math.max(0, Math.min(255, (num & 0xff) + amount));
  return `rgb(${r}, ${g}, ${b})`;
}

function roundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function resolveDirection(state) {
  if (state.dir && EQUIPMENT_ANCHORS[state.dir]) return state.dir;
  const fx = typeof state.facingX === 'number' ? state.facingX : 0;
  const fy = typeof state.facingY === 'number' ? state.facingY : 1;
  if (Math.abs(fx) > Math.abs(fy) + 0.15) {
    return fx < 0 ? 'left' : 'right';
  }
  return fy < -0.55 ? 'up' : 'down';
}

// ============================================================================
// MAIN EXPORT: drawEquippedCharacter(ctx, state)
// ============================================================================
export function drawEquippedCharacter(ctx, state) {
  const elapsed = Number(state.elapsed) || 0;
  const anim = state.anim || (state.moving ? 'walk' : 'idle');
  const animProgress = Math.max(0, Math.min(1, Number(state.animProgress) || 0));
  const dir = resolveDirection(state);
  const anchors = EQUIPMENT_ANCHORS[dir];

  const stride = anim === 'walk' ? Math.sin(state.walkPhase || 0) : 0;
  const bob =
    anim === 'walk'
      ? Math.abs(Math.sin(state.walkPhase || 0)) * 3.2
      : Math.sin(elapsed * 2.4 + (state.idleSeed || 0)) * 0.9;

  // Attack lunge & hurt knockback offsets
  let offsetX = 0;
  let offsetY = 0;
  let weaponSwingRot = 0;
  let hurtFlash = false;

  if (anim === 'attack') {
    const lunge = Math.sin(animProgress * Math.PI);
    const dirSign = dir === 'left' ? -1 : 1;
    offsetX = dirSign * lunge * 11;
    offsetY = -lunge * 2;
    weaponSwingRot = dirSign * (lunge * 1.45 - 0.35);
  } else if (anim === 'hurt') {
    const recoil = Math.sin(animProgress * Math.PI);
    offsetX = (dir === 'left' ? 1 : -1) * recoil * 8;
    hurtFlash = animProgress < 0.72;
  }

  const baseX = (state.x || 0) + offsetX;
  const baseY = (state.y || 0) + offsetY;
  const equipped = state.equipped || {};

  // Build z-ordered render passes: body/outfit (z=10), charm, shield, weapon
  const layers = [
    {
      zOrder: 10,
      draw: () =>
        drawChibiBody(ctx, {
          ...state,
          x: baseX,
          y: baseY,
          dir,
          stride,
          bob,
          elapsed,
          hurtFlash,
        }),
    },
  ];

  if (equipped.charm) {
    const a = anchors.charm;
    const floatY = Math.sin(elapsed * 3.8 + (state.idleSeed || 0)) * 2.2;
    layers.push({
      zOrder: a.zOrder,
      draw: () =>
        drawItemSprite(ctx, equipped.charm, {
          x: baseX + a.x,
          y: baseY + a.y - bob + floatY,
          rot: a.rot,
          scale: a.scale,
          slot: 'charm',
          onSpriteLoad: state.onSpriteLoad,
        }),
    });
  }

  const armorItem = equipped.shield || equipped.armor;
  if (armorItem) {
    const a = anchors.shield;
    const shieldBob = stride * 1.6;
    layers.push({
      zOrder: a.zOrder,
      draw: () =>
        drawItemSprite(ctx, armorItem, {
          x: baseX + a.x,
          y: baseY + a.y - bob + shieldBob,
          rot: a.rot,
          scale: a.scale,
          slot: 'shield',
          onSpriteLoad: state.onSpriteLoad,
        }),
    });
  }

  if (equipped.weapon) {
    const a = anchors.weapon;
    const weaponBob = -stride * 2.1;
    layers.push({
      zOrder: a.zOrder,
      draw: () => {
        drawItemSprite(ctx, equipped.weapon, {
          x: baseX + a.x,
          y: baseY + a.y - bob + weaponBob,
          rot: a.rot + weaponSwingRot,
          scale: a.scale,
          slot: 'weapon',
          onSpriteLoad: state.onSpriteLoad,
        });
        // Attack slash trail arc
        if (anim === 'attack' && animProgress > 0.15 && animProgress < 0.82) {
          drawAttackSlashArc(ctx, baseX, baseY - 4, dir, equipped.weapon.rarity, animProgress);
        }
      },
    });
  }

  layers.sort((a, b) => a.zOrder - b.zOrder);

  ctx.save();
  if (state.inMatch) {
    ctx.globalAlpha = 0.82;
  }
  for (const layer of layers) {
    layer.draw();
  }
  ctx.restore();
}

function drawAttackSlashArc(ctx, x, y, dir, rarity, progress) {
  const meta = RARITY_META[rarity] || RARITY_META.common;
  const dirSign = dir === 'left' ? -1 : 1;
  ctx.save();
  ctx.translate(x + dirSign * 20, y);
  ctx.scale(dirSign, 1);
  ctx.globalAlpha = Math.sin(progress * Math.PI) * 0.85;
  ctx.strokeStyle = meta.color;
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, 18, -1.05, 0.95);
  ctx.stroke();

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(2, 0, 14, -0.9, 0.8);
  ctx.stroke();
  ctx.restore();
}

function drawItemSprite(ctx, item, { x, y, rot, scale, slot, onSpriteLoad = null }) {
  if (!item || typeof item !== 'object') return;
  const meta = RARITY_META[item.rarity] || RARITY_META.common;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot || 0);
  ctx.scale(scale || 1, scale || 1);

  // Subtle rarity glow halo for rare / epic / legendary / relic items
  if (item.rarity && item.rarity !== 'common') {
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, slot === 'weapon' ? 12 : 10, 0, Math.PI * 2);
    ctx.fillStyle = meta.glow;
    ctx.globalAlpha = 0.42;
    ctx.fill();
    ctx.restore();
  }

  // Render trimmed transparent PNG in assets/items/ (gracefully falls back to vector art while loading)
  const png = getOptionalItemPng(item, onSpriteLoad);
  if (png) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(png, -12, -12, 24, 24);
    ctx.restore();
    return;
  }

  const visual = item.visual || item.id || slot;
  if (slot === 'weapon') {
    drawWeaponVector(ctx, visual, meta);
  } else if (slot === 'shield') {
    drawShieldVector(ctx, visual, meta);
  } else {
    drawCharmVector(ctx, visual, meta);
  }

  ctx.restore();
}

function drawWeaponVector(ctx, visual, meta) {
  if (visual === 'pencil') {
    // Wooden pencil blade
    roundRect(ctx, -2.5, -13, 5, 17, 1.5);
    ctx.fillStyle = '#f59e0b';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    // Tip
    ctx.beginPath();
    ctx.moveTo(-2.5, -13);
    ctx.lineTo(0, -18);
    ctx.lineTo(2.5, -13);
    ctx.closePath();
    ctx.fillStyle = '#fde68a';
    ctx.fill();
    ctx.stroke();
    // Eraser end
    ctx.fillStyle = '#f472b6';
    ctx.fillRect(-2.5, 4, 5, 3.5);
    return;
  }

  if (visual === 'fountain_sword') {
    // Kiếm bút máy (blue ink nib sword)
    ctx.beginPath();
    ctx.moveTo(0, -20);
    ctx.lineTo(4.2, -10);
    ctx.lineTo(2.5, 2);
    ctx.lineTo(-2.5, 2);
    ctx.lineTo(-4.2, -10);
    ctx.closePath();
    ctx.fillStyle = '#e0f2fe';
    ctx.fill();
    ctx.strokeStyle = meta.color;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // Ink slit & breather hole
    ctx.strokeStyle = '#1d4ed8';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(0, -19);
    ctx.lineTo(0, -10);
    ctx.stroke();
    ctx.fillStyle = '#1d4ed8';
    ctx.beginPath();
    ctx.arc(0, -9.5, 1.3, 0, Math.PI * 2);
    ctx.fill();
  } else if (visual === 'grammar_sword') {
    // Trường kiếm tím sử thi
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(4, -15);
    ctx.lineTo(3, 2);
    ctx.lineTo(-3, 2);
    ctx.lineTo(-4, -15);
    ctx.closePath();
    ctx.fillStyle = '#ddd6fe';
    ctx.fill();
    ctx.strokeStyle = meta.color;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = '#7c3aed';
    ctx.fillRect(-1, -17, 2, 16);
  } else {
    // Thánh kiếm hoàng kim (legendary)
    ctx.beginPath();
    ctx.moveTo(0, -23);
    ctx.lineTo(4.5, -15);
    ctx.lineTo(3.2, 2);
    ctx.lineTo(-3.2, 2);
    ctx.lineTo(-4.5, -15);
    ctx.closePath();
    ctx.fillStyle = '#fef08a';
    ctx.fill();
    ctx.strokeStyle = meta.color;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(-1, -18, 2, 17);
  }

  // Crossguard & grip
  roundRect(ctx, -6, 1, 12, 3, 1.5);
  ctx.fillStyle = meta.color;
  ctx.fill();
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1;
  ctx.stroke();

  roundRect(ctx, -2, 4, 4, 6, 1.2);
  ctx.fillStyle = '#475569';
  ctx.fill();
}

function drawShieldVector(ctx, visual, meta) {
  if (visual === 'dict_shield' || visual === 'notebook_shield') {
    // Khiên Từ Điển / Bìa Vở
    roundRect(ctx, -7, -9, 14, 18, 3);
    ctx.fillStyle = visual === 'dict_shield' ? '#1d4ed8' : '#64748b';
    ctx.fill();
    ctx.strokeStyle = meta.color;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    // Book spine & pages strip
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(4.5, -7, 2, 14);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 7px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('A-Z', -0.5, 0.5);
    return;
  }

  // Heraldic Epic / Legendary Shield
  ctx.beginPath();
  ctx.moveTo(-7.5, -9);
  ctx.lineTo(7.5, -9);
  ctx.lineTo(7.5, 1);
  ctx.quadraticCurveTo(7.5, 8, 0, 11);
  ctx.quadraticCurveTo(-7.5, 8, -7.5, 1);
  ctx.closePath();
  ctx.fillStyle = visual === 'golden_shield' ? '#fde047' : '#c4b5fd';
  ctx.fill();
  ctx.strokeStyle = meta.color;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Center emblem
  ctx.beginPath();
  ctx.arc(0, -1, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = meta.color;
  ctx.fill();
}

function drawCharmVector(ctx, visual, meta) {
  if (visual === 'compass') {
    // La bàn từ vựng
    ctx.beginPath();
    ctx.arc(0, 0, 7, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = meta.color;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    // Compass needle (red N / blue S)
    ctx.beginPath();
    ctx.moveTo(0, -5);
    ctx.lineTo(2, 0);
    ctx.lineTo(-2, 0);
    ctx.closePath();
    ctx.fillStyle = '#ef4444';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, 5);
    ctx.lineTo(2, 0);
    ctx.lineTo(-2, 0);
    ctx.closePath();
    ctx.fillStyle = '#2563eb';
    ctx.fill();
    return;
  }

  if (visual === 'crown_bookmark') {
    // Dấu trang vương miện huyền thoại
    ctx.beginPath();
    ctx.moveTo(-5.5, -6);
    ctx.lineTo(5.5, -6);
    ctx.lineTo(5.5, 7);
    ctx.lineTo(0, 3.5);
    ctx.lineTo(-5.5, 7);
    ctx.closePath();
    ctx.fillStyle = '#fef08a';
    ctx.fill();
    ctx.strokeStyle = meta.color;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // Mini crown on bookmark
    ctx.beginPath();
    ctx.moveTo(-3.5, 0);
    ctx.lineTo(-4, -4);
    ctx.lineTo(-1.5, -1.8);
    ctx.lineTo(0, -4.5);
    ctx.lineTo(1.5, -1.8);
    ctx.lineTo(4, -4);
    ctx.lineTo(3.5, 0);
    ctx.closePath();
    ctx.fillStyle = '#f59e0b';
    ctx.fill();
    return;
  }

  if (visual === 'lens_charm') {
    // Kính lúp giải nghĩa
    ctx.beginPath();
    ctx.arc(-1, -1, 5.2, 0, Math.PI * 2);
    ctx.fillStyle = '#e0f2fe';
    ctx.fill();
    ctx.strokeStyle = meta.color;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(2.8, 2.8);
    ctx.lineTo(6.5, 6.5);
    ctx.strokeStyle = '#4c1d95';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.stroke();
    return;
  }

  // Tẩy may mắn (eraser charm)
  roundRect(ctx, -6, -4.5, 12, 9, 2.5);
  ctx.fillStyle = '#fbcfe8';
  ctx.fill();
  ctx.strokeStyle = meta.color;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#93c5fd';
  ctx.fillRect(0, -4.5, 6, 9);
}

// ============================================================================
// BASE 2.5D CHIBI BODY RENDERER (SHARED BY LOBBY, PREVIEW & DUNGEON ARENA)
// ============================================================================
function drawChibiBody(ctx, actor) {
  const { x, y, dir, stride, bob, elapsed, hurtFlash } = actor;
  const feetY = y + 14;
  const fx =
    typeof actor.facingX === 'number'
      ? actor.facingX
      : dir === 'left'
        ? -1
        : dir === 'right'
          ? 1
          : 0;
  const fy =
    typeof actor.facingY === 'number'
      ? actor.facingY
      : dir === 'up'
        ? -1
        : 1;
  const facingBack = dir === 'up';

  const outfit = normalizeOutfit(actor.outfit);
  const outfitMeta = AVATAR_OUTFITS.find((o) => o.id === outfit);
  const hairHash = hashString(`${actor.name || ''}_${outfit}`);
  const hairPalette = HAIR_PALETTES[hairHash % HAIR_PALETTES.length];
  const hairStyle = outfitMeta?.hairStyle !== undefined ? outfitMeta.hairStyle : hairHash % 6;

  const shirtMain = actor.color || '#2F855A';
  const shirtDark = shadeHex(shirtMain, -32);
  const shirtLight = shadeHex(shirtMain, 26);

  ctx.save();

  // 1. Soft elliptical ground shadow
  const shadowScale = 1 - (actor.moving ? Math.abs(stride) * 0.08 : 0);
  ctx.beginPath();
  ctx.ellipse(x, feetY + 1, 14.5 * shadowScale, 6 * shadowScale, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
  ctx.fill();

  if (actor.isPlayer) {
    ctx.beginPath();
    ctx.ellipse(x, feetY + 1, 18, 7.8, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(47, 133, 90, 0.65)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // 2. Legs & Shoes
  const leftLift = stride > 0 ? stride * 3.2 : 0;
  const rightLift = stride < 0 ? -stride * 3.2 : 0;
  const leftShiftX = stride * 1.6;
  const rightShiftX = -stride * 1.6;

  const drawLeg = (lx, ly) => {
    roundRect(ctx, lx - 3.6, ly - 9, 7.2, 7.5, 3);
    ctx.fillStyle = '#334155';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.3;
    ctx.stroke();

    roundRect(ctx, lx - 4.2, ly - 3.5, 8.4, 4.6, 2.3);
    ctx.fillStyle = '#4a3525';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  };

  drawLeg(x - 5 + leftShiftX, feetY - leftLift);
  drawLeg(x + 5 + rightShiftX, feetY - rightLift);

  // 3. Arms
  const armSwing = stride * 3.6;
  const bodyY = y - 1 - bob;

  const drawArm = (ax, ay, swingY) => {
    ctx.save();
    ctx.translate(ax, ay + swingY * 0.45);
    roundRect(ctx, -3.5, -5, 7, 10, 3.5);
    ctx.fillStyle = shirtMain;
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 5.2, 2.8, 0, Math.PI * 2);
    ctx.fillStyle = '#fbd3b6';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  };

  drawArm(x - 12, bodyY, -armSwing);
  drawArm(x + 12, bodyY, armSwing);

  // 4. Torso & Outfit
  roundRect(ctx, x - 10.5, bodyY - 7.5, 21, 16, 7);
  ctx.fillStyle = shirtMain;
  ctx.fill();

  ctx.save();
  ctx.clip();
  ctx.fillStyle = shirtDark;
  ctx.fillRect(x - 12, bodyY + 4, 24, 6);
  ctx.fillStyle = shirtLight;
  ctx.globalAlpha = 0.35;
  ctx.fillRect(x - 10, bodyY - 7.5, 20, 4);
  ctx.restore();

  roundRect(ctx, x - 10.5, bodyY - 7.5, 21, 16, 7);
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  if (!facingBack) {
    if (outfit === 'hoodie') {
      roundRect(ctx, x - 5.5, bodyY + 1, 11, 5.5, 2.5);
      ctx.fillStyle = shirtDark;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x - 2.5, bodyY - 6.5);
      ctx.lineTo(x - 2.5, bodyY - 1);
      ctx.moveTo(x + 2.5, bodyY - 6.5);
      ctx.lineTo(x + 2.5, bodyY - 1);
      ctx.stroke();
    } else if (outfit === 'shirt') {
      ctx.beginPath();
      ctx.moveTo(x - 5.5, bodyY - 7);
      ctx.lineTo(x, bodyY - 2);
      ctx.lineTo(x + 5.5, bodyY - 7);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(x - 1.3, bodyY - 3, 2.6, 8);
    } else if (outfit === 'tshirt') {
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillRect(x - 9.5, bodyY - 1, 19, 3);
    } else if (outfit === 'jacket') {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x, bodyY - 7);
      ctx.lineTo(x, bodyY + 7.5);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.fillRect(x - 9.5, bodyY - 6, 3, 12);
      ctx.fillRect(x + 6.5, bodyY - 6, 3, 12);
    } else if (outfit === 'aodai') {
      roundRect(ctx, x - 4, bodyY - 8.5, 8, 3.5, 1.5);
      ctx.fillStyle = '#fef3c7';
      ctx.fill();
      roundRect(ctx, x - 6, bodyY + 4, 12, 7.5, 3);
      ctx.fillStyle = shirtMain;
      ctx.fill();
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(x - 4.5, bodyY - 7);
      ctx.lineTo(x, bodyY - 3);
      ctx.lineTo(x + 4.5, bodyY - 7);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }
  }

  // 5. Head, Hair & Face
  const headX = x;
  const headY = y - 18 - bob;
  const headW = 25;
  const headH = 22;

  drawHairBack(ctx, headX, headY, headW, headH, hairStyle, hairPalette);

  const lookX = Math.max(-3.4, Math.min(3.4, fx * 3.4));
  const lookY = Math.max(-1.2, Math.min(1.8, fy * 1.6));

  ctx.fillStyle = '#fad0b1';
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(headX - headW / 2 + 0.5, headY + 1.5, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(headX + headW / 2 - 0.5, headY + 1.5, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  roundRect(ctx, headX - headW / 2, headY - headH / 2, headW, headH, 10.5);
  ctx.fillStyle = hurtFlash ? '#fecaca' : '#ffe1c6';
  ctx.fill();
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1.65;
  ctx.stroke();

  if (facingBack) {
    roundRect(ctx, headX - headW / 2 - 0.5, headY - headH / 2 - 1, headW + 1, headH - 2, 10.5);
    ctx.fillStyle = hairPalette.main;
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    roundRect(ctx, headX - 7, headY - headH / 2 + 3, 14, 3.5, 2);
    ctx.fillStyle = hairPalette.light;
    ctx.fill();
  } else {
    ctx.fillStyle = 'rgba(244, 114, 182, 0.36)';
    ctx.beginPath();
    ctx.ellipse(headX - 6.8 + lookX * 0.65, headY + 4.2 + lookY * 0.3, 2.8, 1.6, 0, 0, Math.PI * 2);
    ctx.ellipse(headX + 6.8 + lookX * 0.65, headY + 4.2 + lookY * 0.3, 2.8, 1.6, 0, 0, Math.PI * 2);
    ctx.fill();

    const blinkCycle = (elapsed + (actor.idleSeed || 0) * 1.7) % 4.6;
    const isBlinking = blinkCycle > 4.46;
    const leftEyeX = headX - 4.7 + lookX;
    const rightEyeX = headX + 4.7 + lookX;
    const eyeY = headY + 1.2 + lookY;

    if (hurtFlash) {
      // "> <" hurt eyes
      ctx.strokeStyle = '#991b1b';
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.moveTo(leftEyeX - 2, eyeY - 1.5);
      ctx.lineTo(leftEyeX + 1.5, eyeY + 0.5);
      ctx.lineTo(leftEyeX - 2, eyeY + 2.5);
      ctx.moveTo(rightEyeX + 2, eyeY - 1.5);
      ctx.lineTo(rightEyeX - 1.5, eyeY + 0.5);
      ctx.lineTo(rightEyeX + 2, eyeY + 2.5);
      ctx.stroke();
    } else if (isBlinking) {
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(leftEyeX - 2, eyeY + 0.5);
      ctx.lineTo(leftEyeX + 2, eyeY + 0.5);
      ctx.moveTo(rightEyeX - 2, eyeY + 0.5);
      ctx.lineTo(rightEyeX + 2, eyeY + 0.5);
      ctx.stroke();
    } else {
      for (const ex of [leftEyeX, rightEyeX]) {
        roundRect(ctx, ex - 1.85, eyeY - 2.5, 3.7, 5, 1.8);
        ctx.fillStyle = '#1e293b';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(ex + Math.sign(fx || 0.4) * 0.55, eyeY - 0.9 + Math.min(0.6, fy * 0.4), 1.15, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }
    }

    ctx.beginPath();
    ctx.arc(headX + lookX * 0.75, headY + 5.1 + lookY * 0.35, 1.9, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.strokeStyle = '#7c4a32';
    ctx.lineWidth = 1.3;
    ctx.lineCap = 'round';
    ctx.stroke();

    drawHairFront(ctx, headX, headY, headW, headH, hairStyle, hairPalette, shirtMain);

    if (outfit === 'glasses') {
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.6;
      ctx.fillStyle = 'rgba(224, 242, 254, 0.38)';
      for (const gx of [leftEyeX, rightEyeX]) {
        ctx.beginPath();
        ctx.arc(gx, eyeY + 0.3, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(leftEyeX + 3.6, eyeY + 0.3);
      ctx.lineTo(rightEyeX - 3.6, eyeY + 0.3);
      ctx.stroke();
    }

    if (outfit === 'crown') {
      const cy = headY - headH / 2 - 2;
      ctx.beginPath();
      ctx.moveTo(headX - 7, cy + 1);
      ctx.lineTo(headX - 8, cy - 6);
      ctx.lineTo(headX - 3, cy - 2);
      ctx.lineTo(headX, cy - 8);
      ctx.lineTo(headX + 3, cy - 2);
      ctx.lineTo(headX + 8, cy - 6);
      ctx.lineTo(headX + 7, cy + 1);
      ctx.closePath();
      ctx.fillStyle = '#fbbf24';
      ctx.fill();
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawHairBack(ctx, hx, hy, hw, hh, style, palette) {
  ctx.save();
  ctx.fillStyle = palette.dark;
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1.5;

  if (style === 1) {
    roundRect(ctx, hx - hw / 2 - 2, hy - hh / 2 + 2, hw + 4, hh + 1, 10);
    ctx.fill();
    ctx.stroke();
  } else if (style === 2) {
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(hx + side * 10.5, hy - hh / 2 + 1, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = palette.main;
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawHairFront(ctx, hx, hy, hw, hh, style, palette, accentColor) {
  ctx.save();
  const topY = hy - hh / 2;

  ctx.beginPath();
  ctx.moveTo(hx - hw / 2 - 1, hy - 2);
  ctx.quadraticCurveTo(hx - hw / 2 - 1, topY - 3, hx, topY - 3);
  ctx.quadraticCurveTo(hx + hw / 2 + 1, topY - 3, hx + hw / 2 + 1, hy - 2);

  if (style === 0) {
    ctx.lineTo(hx + 8, hy - 4);
    ctx.lineTo(hx + 4, hy - 1.5);
    ctx.lineTo(hx, hy - 5);
    ctx.lineTo(hx - 4, hy - 1.5);
    ctx.lineTo(hx - 9, hy - 4.5);
  } else if (style === 1) {
    ctx.lineTo(hx + hw / 2 - 1, hy + 4);
    ctx.lineTo(hx + 9, hy - 3.5);
    ctx.lineTo(hx - 9, hy - 3.5);
    ctx.lineTo(hx - hw / 2 + 1, hy + 4);
  } else if (style === 2) {
    ctx.quadraticCurveTo(hx + 6, hy - 2, hx, hy - 5.5);
    ctx.quadraticCurveTo(hx - 6, hy - 2, hx - hw / 2 - 1, hy - 2);
  } else if (style === 3) {
    ctx.quadraticCurveTo(hx + 3, hy - 0.5, hx - 6, hy - 4.5);
    ctx.lineTo(hx - hw / 2 - 1, hy - 1);
  } else {
    ctx.lineTo(hx + 6, hy - 4.5);
    ctx.lineTo(hx + 3, hy - 6.5);
    ctx.lineTo(hx - 8, hy - 3);
  }
  ctx.closePath();
  ctx.fillStyle = palette.main;
  ctx.fill();
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1.55;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(hx - 2, topY + 2.2, 6.5, 1.8, -0.1, 0, Math.PI * 2);
  ctx.fillStyle = palette.light;
  ctx.fill();

  if (style === 5) {
    ctx.beginPath();
    ctx.ellipse(hx, topY - 1, 13.5, 5.5, -0.06, Math.PI, 0);
    ctx.closePath();
    ctx.fillStyle = accentColor;
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  ctx.restore();
}

export function renderEquippedPreview(canvas, state = {}, size = 104, _isRedraw = false) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  if (canvas.width !== size * dpr || canvas.height !== size * dpr) {
    canvas.width = size * dpr;
    canvas.height = size * dpr;
  }

  let queuedRedraw = false;
  const onSpriteLoad = _isRedraw
    ? null
    : () => {
        if (queuedRedraw) return;
        queuedRedraw = true;
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => renderEquippedPreview(canvas, state, size, true));
        } else {
          renderEquippedPreview(canvas, state, size, true);
        }
      };

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, size, size);

  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size * 0.44, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = state.color || '#2F855A';
  ctx.stroke();

  ctx.translate(size / 2, size / 2 + size * 0.12);
  const s = (size / 96) * 1.48;
  ctx.scale(s, s);

  drawEquippedCharacter(ctx, {
    x: 0,
    y: 0,
    dir: 'down',
    color: state.color || '#2F855A',
    outfit: normalizeOutfit(state.outfit),
    name: state.name || 'Player',
    equipped: state.equipped || {},
    anim: 'idle',
    elapsed: 0.2,
    idleSeed: 0.4,
    isPlayer: false,
    onSpriteLoad,
  });

  ctx.restore();
}
