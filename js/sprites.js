/**
 * Pixel-art character sprites.
 *
 * Every character is drawn on a 32x32 design grid, cached as a tiny canvas,
 * then scaled with image smoothing disabled. Silhouettes and accent colours
 * are deliberately distinct so the cast stays readable at small maze sizes.
 *
 * Directions: down, up, left, right. Frames: 0 (contact) and 1 (passing).
 * Right-facing sprites reuse the left-facing cache mirrored at draw time.
 */

const SIZE = 32;
const OUTLINE = '#080a0d';
const EYE = '#17130f';
const TAU = Math.PI * 2;

const PALETTES = Object.freeze({
  victor: Object.freeze({
    skin: '#d8b58e',
    skinShadow: '#b8916d',
    hair: '#231c17',
    hairLight: '#3a2c22',
    coat: '#d9d4c5',
    coatLight: '#f1eddf',
    coatDark: '#a9a594',
    trousers: '#242b33',
    boots: '#0b0e12',
    cravat: '#6e2d38',
    waistcoat: '#30495b',
    belt: '#12171c',
    gold: '#c7a35b',
    glasses: '#d8c690',
    glassShade: '#3a3a32',
    mouth: '#6d4b3d',
  }),
  creature: Object.freeze({
    skin: '#a68b2c',
    skinShadow: '#7d6a1f',
    hair: '#10140f',
    hairDark: '#080b08',
    coat: '#252c25',
    coatLight: '#394135',
    coatDark: '#171c18',
    trousers: '#1b201b',
    boots: '#0b0d0b',
    cravat: '#b8494e',
    waistcoat: '#2c332b',
    belt: '#0d100d',
    stitch: '#bd4c50',
    bolt: '#b8b6a6',
    eye: '#f0b84a',
    mouth: '#3b2924',
    gold: '#b8494e',
    glasses: '#b8b6a6',
    glassShade: '#1a1a17',
    skinLight: '#c0a63e',
  }),
  justine: Object.freeze({
    skin: '#d9b792',
    skinShadow: '#b5906d',
    hair: '#433024',
    hairLight: '#5d4432',
    dress: '#33405a',
    dressLight: '#455678',
    dressDark: '#232d42',
    collar: '#e2dbc9',
    apron: '#ded7c5',
    apronShade: '#bdb5a2',
    cap: '#e7e0cf',
    capShade: '#c6beab',
    mouth: '#7a5546',
    gold: '#c9a85f',
  }),
  henry: Object.freeze({
    skin: '#d8b58e',
    skinShadow: '#b8916d',
    hair: '#5a3a24',
    hairLight: '#7b5738',
    coat: '#6a5740',
    coatLight: '#8b765b',
    coatDark: '#4b3c2b',
    trousers: '#2b3030',
    boots: '#111416',
    cravat: '#e8e2d2',
    waistcoat: '#4d6154',
    belt: '#1b1a16',
    gold: '#c9a85f',
    mouth: '#704d3e',
  }),
  elizabeth: Object.freeze({
    skin: '#e0c3a3',
    skinShadow: '#bd9d7e',
    hair: '#6e3d26',
    hairLight: '#925634',
    dress: '#52293b',
    dressLight: '#703b50',
    dressDark: '#371c29',
    collar: '#ded3bd',
    shawl: '#7b5c46',
    shawlDark: '#5b4232',
    mouth: '#7a5546',
    gold: '#d1af63',
  }),
  guard: Object.freeze({
    skin: '#cbb193',
    skinShadow: '#a98d70',
    hair: '#1b2029',
    hairLight: '#2d3542',
    coat: '#29384d',
    coatLight: '#3e5470',
    coatDark: '#1a2432',
    trousers: '#242b35',
    boots: '#0b0e12',
    cravat: '#8d7a4d',
    waistcoat: '#334252',
    belt: '#0d1116',
    gold: '#d9b869',
    lantern: '#f6d38a',
    glass: '#ffe9b8',
    mouth: '#6d4b3d',
  }),
  experiment: Object.freeze({
    skin: '#9fae86',
    skinLight: '#b8c79c',
    skinShadow: '#74805f',
    hair: '#2a2f27',
    coat: '#3a4a44',
    coatDark: '#26332f',
    trousers: '#2a2c26',
    boots: '#14170f',
    stitch: '#5c2b2e',
    metal: '#b9b3a0',
    eye: '#d8e6b0',
    eyeBoss: '#ff6a5e',
    mouth: '#3b2a24',
  }),
  william: Object.freeze({
    skin: '#e1c3a4',
    skinShadow: '#bd9d7d',
    hair: '#6b4a2c',
    hairLight: '#8b643f',
    coat: '#35536a',
    coatLight: '#50748a',
    coatDark: '#233a4b',
    trousers: '#303642',
    boots: '#111416',
    cravat: '#e8e2d2',
    waistcoat: '#6d5040',
    belt: '#1b1a16',
    gold: '#c9a85f',
    mouth: '#704d3e',
  }),
});

const cache = new Map();

function px(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x | 0, y | 0, w | 0, h | 0);
}

function drawShadow(ctx, width = 16) {
  const left = 16 - Math.floor(width / 2);
  px(ctx, left, 29, width, 2, 'rgba(0, 0, 0, 0.42)');
  px(ctx, left + 2, 31, Math.max(2, width - 4), 1, 'rgba(0, 0, 0, 0.22)');
}

function drawHumanLegs(ctx, p, direction, frame) {
  const lift = frame ? 1 : 0;

  if (direction === 'left') {
    px(ctx, 12, 24 + lift, 4, 6 - lift, p.trousers);
    px(ctx, 11, 29 + lift, 5, 2, p.boots);
    px(ctx, 17, 24, 4, 5 + lift, p.trousers);
    px(ctx, 17, 29, 5, 2 + lift, p.boots);
    return;
  }

  px(ctx, 12, 24 + lift, 4, 6 - lift, p.trousers);
  px(ctx, 11, 29 + lift, 5, 2, p.boots);
  px(ctx, 17, 24, 4, 6 - lift, p.trousers);
  px(ctx, 17, 29, 5, 2 + lift, p.boots);
}

function drawHumanTorso(ctx, p, direction, frame, kind) {
  const swing = frame ? 1 : -1;

  px(ctx, 9, 10, 14, 15, OUTLINE);
  px(ctx, 10, 11, 12, 13, p.coat);
  px(ctx, 10, 23, 5, 3, p.coatDark);
  px(ctx, 17, 23, 5, 3, p.coatDark);
  px(ctx, 11, 12, 2, 6, p.coatLight);
  px(ctx, 19, 12, 2, 6, p.coatLight);

  if (direction !== 'up') {
    px(ctx, 14, 11, 4, 2, p.cravat);
    px(ctx, 15, 13, 2, 2, p.cravat);
    px(ctx, 14, 15, 4, 6, p.waistcoat);
    px(ctx, 15, 16, 1, 1, p.gold);
    px(ctx, 15, 19, 1, 1, p.gold);
  } else {
    px(ctx, 14, 11, 4, 1, p.cravat);
    px(ctx, 15, 12, 2, 10, p.coatDark);
    px(ctx, 14, 22, 4, 1, p.belt);
  }

  px(ctx, 12, 21, 8, 1, p.belt);

  if (direction === 'left') {
    px(ctx, 7, 13, 3, 8 - swing, p.coatDark);
    px(ctx, 6, 20 - swing, 3, 2, p.skin);
  } else {
    px(ctx, 7, 13, 3, 8 - swing, p.coatDark);
    px(ctx, 22, 13, 3, 8 + swing, p.coatDark);
    px(ctx, 6, 20 - swing, 3, 2, p.skin);
    px(ctx, 23, 20 + swing, 3, 2, p.skin);
  }

  if (kind === 'victor') {
    // Long ivory laboratory coat with a split hem so the legs stay readable.
    if (direction === 'up') {
      px(ctx, 9, 21, 14, 6, OUTLINE);
      px(ctx, 10, 21, 12, 5, p.coat);
      px(ctx, 15, 23, 2, 3, p.coatDark);
    } else if (direction === 'left') {
      px(ctx, 8, 21, 7, 6, OUTLINE);
      px(ctx, 9, 21, 6, 5, p.coat);
      px(ctx, 9, 26, 6, 1, p.coatDark);
      px(ctx, 21, 21, 2, 4, p.coat);
    } else {
      px(ctx, 8, 21, 5, 6, OUTLINE);
      px(ctx, 9, 21, 4, 5, p.coat);
      px(ctx, 9, 26, 4, 1, p.coatDark);
      px(ctx, 19, 21, 5, 6, OUTLINE);
      px(ctx, 20, 21, 4, 5, p.coat);
      px(ctx, 20, 26, 4, 1, p.coatDark);
    }

    if (direction !== 'up') {
      // Lapels, breast pocket and a pair of laboratory pencils.
      px(ctx, 11, 12, 2, 4, p.coatLight);
      px(ctx, 19, 12, 2, 4, p.coatLight);
      px(ctx, 18, 15, 4, 4, p.coatDark);
      px(ctx, 19, 16, 2, 2, p.coatLight);
      px(ctx, 19, 15, 1, 2, '#8fa9a6');
      px(ctx, 21, 15, 1, 2, p.gold);
      px(ctx, 15, 16, 1, 1, p.gold);
      px(ctx, 15, 19, 1, 1, p.gold);
    }

    if (direction !== 'up') {
      px(ctx, 22, 19, 3, 3, '#8fd16b');
      px(ctx, 23, 18, 1, 1, '#c9f3a8');
    }
  }

  if (kind === 'guard') {
    // Brass epaulettes, double-breasted buttons and a hand lantern.
    px(ctx, 8, 11, 4, 2, p.gold);
    px(ctx, 20, 11, 4, 2, p.gold);
    px(ctx, 14, 14, 1, 1, p.gold);
    px(ctx, 17, 14, 1, 1, p.gold);
    px(ctx, 14, 16, 1, 1, p.gold);
    px(ctx, 17, 16, 1, 1, p.gold);
    px(ctx, 22, 17, 1, 4, p.belt);
    px(ctx, 21, 20, 4, 4, p.gold);
    px(ctx, 22, 21, 2, 2, p.lantern);
    px(ctx, 22, 21, 1, 1, p.glass);
  }
}

function drawMaleHead(ctx, p, direction, kind) {
  px(ctx, 10, 1, 12, 11, OUTLINE);

  if (direction === 'up') {
    px(ctx, 11, 2, 10, 9, p.hair);
    px(ctx, 10, 2, 2, 7, p.hair);
    px(ctx, 20, 2, 2, 7, p.hair);
    px(ctx, 13, 10, 6, 2, p.coatDark);
    return;
  }

  px(ctx, 11, 2, 10, 8, p.skin);
  px(ctx, 10, 1, 12, 4, p.hair);
  px(ctx, 10, 4, 2, 5, p.hair);
  px(ctx, 20, 4, 2, 5, p.hair);

  if (direction === 'left') {
    px(ctx, 11, 4, 3, 1, p.hairLight);
    px(ctx, 12, 6, 1, 2, EYE);
    px(ctx, 10, 7, 2, 1, p.skinShadow);
    px(ctx, 13, 9, 3, 1, p.mouth);
  } else {
    px(ctx, 13, 6, 1, 2, EYE);
    px(ctx, 18, 6, 1, 2, EYE);
    px(ctx, 15, 8, 2, 1, p.skinShadow);
    px(ctx, 14, 9, 4, 1, p.mouth);
  }

  px(ctx, 13, 11, 6, 1, p.cravat);

  if (kind === 'victor') {
    if (direction === 'left') {
      px(ctx, 10, 5, 5, 1, p.glasses);
      px(ctx, 14, 5, 1, 2, p.glasses);
      px(ctx, 11, 6, 1, 1, p.glassShade);
    } else {
      px(ctx, 12, 5, 4, 1, p.glasses);
      px(ctx, 17, 5, 4, 1, p.glasses);
      px(ctx, 16, 5, 1, 1, p.glasses);
      px(ctx, 13, 6, 1, 1, p.glassShade);
      px(ctx, 19, 6, 1, 1, p.glassShade);
    }
    px(ctx, 9, 1, 2, 2, p.hair);
    px(ctx, 21, 1, 1, 3, p.hair);
  } else if (kind === 'henry') {
    px(ctx, 11, 3, 5, 1, p.hairLight);
    px(ctx, 20, 3, 1, 3, p.hair);
    px(ctx, 21, 19, 2, 2, p.gold);
  } else if (kind === 'guard') {
    // Peaked watchman's cap, brass plate and chin strap.
    px(ctx, 9, 0, 14, 4, p.hair);
    px(ctx, 8, 3, 16, 2, p.coatDark);
    px(ctx, 14, 1, 4, 2, p.gold);
    px(ctx, 12, 11, 8, 1, p.belt);
  }
}

function drawFemaleHead(ctx, p, direction, kind) {
  px(ctx, 9, 1, 14, 12, OUTLINE);

  if (direction === 'up') {
    px(ctx, 10, 2, 12, 10, p.hair);
    px(ctx, 9, 4, 2, 8, p.hair);
    px(ctx, 21, 4, 2, 8, p.hair);
    px(ctx, 14, 0, 4, 3, p.hair);
    if (kind === 'justine') {
      px(ctx, 11, 2, 10, 2, p.cap);
      px(ctx, 12, 4, 8, 1, p.capShade);
    }
    return;
  }

  px(ctx, 11, 2, 10, 9, p.skin);
  px(ctx, 9, 1, 14, 4, p.hair);
  px(ctx, 9, 4, 2, 7, p.hair);
  px(ctx, 21, 4, 2, 8, p.hair);

  if (direction === 'left') {
    px(ctx, 12, 6, 1, 2, EYE);
    px(ctx, 10, 7, 2, 1, p.skinShadow);
    px(ctx, 13, 9, 3, 1, p.mouth);
    px(ctx, 9, 3, 6, 2, p.hair);
  } else {
    px(ctx, 13, 6, 1, 2, EYE);
    px(ctx, 18, 6, 1, 2, EYE);
    px(ctx, 15, 8, 2, 1, p.skinShadow);
    px(ctx, 14, 9, 4, 1, p.mouth);
    px(ctx, 11, 4, 4, 1, p.hairLight);
  }

  px(ctx, 13, 11, 6, 1, p.collar);

  if (kind === 'justine') {
    px(ctx, 13, 0, 6, 3, p.cap);
    px(ctx, 12, 2, 8, 1, p.capShade);
  } else {
    px(ctx, 8, 4, 2, 9, p.hairLight);
    px(ctx, 22, 4, 2, 10, p.hairLight);
    if (direction !== 'up') {
      px(ctx, 15, 13, 2, 1, p.gold);
      px(ctx, 15, 14, 2, 1, p.gold);
    }
  }
}

function drawMale(ctx, kind, direction, frame) {
  const p = PALETTES[kind];
  drawShadow(ctx, 16);
  drawHumanLegs(ctx, p, direction, frame);
  drawHumanTorso(ctx, p, direction, frame, kind);
  drawMaleHead(ctx, p, direction, kind);
}

function drawGown(ctx, kind, direction, frame) {
  const p = PALETTES[kind];
  const swing = frame ? 1 : 0;

  drawShadow(ctx, 18);

  for (let row = 0; row < 11; row += 1) {
    const width = 14 + row;
    const left = 16 - Math.floor(width / 2) + (row > 5 && direction === 'left' ? -1 : 0);
    px(ctx, left, 19 + row, width, 1, row === 0 ? p.dressLight : p.dress);
  }
  px(ctx, 8, 29, 16, 1, p.dressDark);
  px(ctx, 9, 30, 14, 1, p.dressDark);

  px(ctx, 10, 10, 12, 9, OUTLINE);
  px(ctx, 11, 11, 10, 7, p.dress);
  px(ctx, 13, 10, 6, 2, p.collar);

  if (direction === 'left') {
    px(ctx, 8, 12, 3, 7 + swing, p.dress);
    px(ctx, 8, 19 + swing, 3, 2, p.skin);
  } else {
    px(ctx, 8, 12, 3, 7 - swing, p.dress);
    px(ctx, 21, 12, 3, 7 + swing, p.dress);
    px(ctx, 8, 19 - swing, 3, 2, p.skin);
    px(ctx, 21, 19 + swing, 3, 2, p.skin);
  }

  if (kind === 'justine') {
    if (direction !== 'up') {
      px(ctx, 13, 13, 6, 2, p.apron);
      px(ctx, 14, 15, 4, 11, p.apron);
      px(ctx, 13, 26, 6, 2, p.apronShade);
    } else {
      px(ctx, 14, 18, 4, 2, p.apron);
    }
  } else {
    px(ctx, 9, 11, 3, 6, p.shawl);
    px(ctx, 20, 11, 3, 6, p.shawl);
    px(ctx, 10, 16, 12, 1, p.shawlDark);
    if (direction !== 'up') {
      px(ctx, 15, 14, 2, 1, p.gold);
      px(ctx, 15, 15, 2, 1, p.gold);
    }
  }

  drawFemaleHead(ctx, p, direction, kind);
}

function drawCreaturePixels(ctx, direction, frame) {
  const p = PALETTES.creature;
  const swing = frame ? 1 : -1;

  drawShadow(ctx, 22);

  px(ctx, 9, 23, 6, 8, p.trousers);
  px(ctx, 7, 30, 8, 2, p.boots);
  px(ctx, 17, 23 + (frame ? 1 : 0), 6, 8 - (frame ? 1 : 0), p.trousers);
  px(ctx, 17, 30, 8, 2, p.boots);

  px(ctx, 5, 6, 22, 19, OUTLINE);
  px(ctx, 6, 7, 20, 17, p.coat);
  px(ctx, 7, 8, 18, 4, p.coatLight);
  px(ctx, 6, 22, 5, 3, p.coatDark);
  px(ctx, 12, 23, 3, 2, p.coatDark);
  px(ctx, 21, 22, 5, 3, p.coatDark);

  px(ctx, 4, 8, 4, 7, p.coat);
  px(ctx, 24, 8, 4, 7, p.coat);
  px(ctx, 2, 10, 4, 14 - swing, p.coat);
  px(ctx, 26, 10, 4, 14 + swing, p.coat);
  px(ctx, 2, 23 - swing, 4, 4, p.skin);
  px(ctx, 26, 23 + swing, 4, 4, p.skin);
  px(ctx, 2, 25 - swing, 1, 1, p.skinShadow);
  px(ctx, 29, 25 + swing, 1, 1, p.skinShadow);

  if (direction !== 'up') {
    px(ctx, 11, 12, 10, 10, p.skin);
    px(ctx, 12, 13, 8, 7, p.skinLight);
    px(ctx, 12, 14, 3, 1, p.stitch);
    px(ctx, 15, 16, 3, 1, p.stitch);
    px(ctx, 13, 18, 4, 1, p.stitch);
    px(ctx, 18, 13, 1, 4, p.stitch);
  } else {
    px(ctx, 11, 10, 10, 12, p.coatDark);
    px(ctx, 12, 12, 8, 8, p.coat);
    px(ctx, 12, 14, 8, 1, p.stitch);
    px(ctx, 16, 16, 1, 5, p.stitch);
  }

  px(ctx, 13, 9, 6, 3, p.skin);
  px(ctx, 7, 10, 3, 2, p.bolt);
  px(ctx, 22, 10, 3, 2, p.bolt);

  px(ctx, 9, 0, 15, 13, OUTLINE);
  px(ctx, 10, 1, 13, 11, p.skin);
  px(ctx, 9, 0, 15, 4, p.hair);
  px(ctx, 9, 3, 3, 6, p.hair);
  px(ctx, 21, 3, 3, 6, p.hair);

  if (direction === 'up') {
    px(ctx, 10, 2, 13, 9, p.hair);
    px(ctx, 9, 0, 15, 5, p.hairDark);
    px(ctx, 12, 8, 8, 1, p.stitch);
    px(ctx, 13, 10, 6, 1, p.stitch);
    return;
  }

  if (direction === 'left') {
    px(ctx, 11, 4, 6, 1, p.hair);
    px(ctx, 12, 6, 2, 2, p.eye);
    px(ctx, 10, 8, 2, 1, p.skinShadow);
    px(ctx, 12, 9, 4, 1, p.stitch);
    px(ctx, 10, 7, 1, 2, p.stitch);
  } else {
    px(ctx, 11, 4, 5, 2, p.hair);
    px(ctx, 17, 4, 4, 2, p.hair);
    px(ctx, 12, 6, 2, 2, p.eye);
    px(ctx, 18, 6, 2, 2, p.eye);
    px(ctx, 15, 8, 3, 1, p.skinShadow);
    px(ctx, 12, 9, 8, 1, p.stitch);
    px(ctx, 14, 10, 4, 2, p.mouth);
    px(ctx, 20, 8, 2, 1, p.stitch);
  }
}

function drawExperimentPixels(ctx, direction, frame, boss = false) {
  const p = PALETTES.experiment;
  const lift = frame ? 1 : 0;

  drawShadow(ctx, boss ? 24 : 20);

  // Bare, uneven legs: one boot, one foot.
  px(ctx, 10, 25, 5, 5 + lift, p.trousers);
  px(ctx, 9, 29, 6, 2, p.boots);
  px(ctx, 18, 25, 5, 6 - lift, p.trousers);
  px(ctx, 18, 30, 6, 2, p.skin);

  // Hunched torso: broad shoulders, no neck to speak of.
  px(ctx, 6, 9, 20, 19, OUTLINE);
  px(ctx, 7, 10, 18, 17, p.skin);
  px(ctx, 8, 11, 16, 5, p.skinLight);
  px(ctx, 8, 24, 16, 2, p.skinShadow);

  // One long arm and one short one: the assembly was rushed.
  px(ctx, 4, 11, 4, 14, p.skin);
  px(ctx, 3, 24, 5, 3, p.skinShadow);
  px(ctx, 25, 13, 4, 8, p.skin);
  px(ctx, 25, 20, 4, 3, p.skinShadow);

  // Torn laboratory coat over one shoulder.
  px(ctx, 6, 18, 9, 7, p.coat);
  px(ctx, 7, 24, 7, 1, p.coatDark);
  px(ctx, 6, 18, 1, 5, p.coatDark);

  // Stitches and the scar down the chest.
  px(ctx, 10, 13, 6, 1, p.stitch);
  px(ctx, 13, 15, 1, 4, p.stitch);
  px(ctx, 20, 12, 1, 7, p.stitch);
  px(ctx, 17, 18, 3, 1, p.stitch);

  if (boss) {
    // The Abomination: iron plates and bolts holding the chest together.
    px(ctx, 10, 17, 8, 4, p.metal);
    px(ctx, 11, 18, 6, 2, p.coatDark);
    px(ctx, 9, 16, 1, 1, p.metal);
    px(ctx, 18, 16, 1, 1, p.metal);
    px(ctx, 9, 21, 1, 1, p.metal);
    px(ctx, 18, 21, 1, 1, p.metal);
  }

  // Flat, wide head set low between the shoulders.
  px(ctx, 9, 2, 15, 11, OUTLINE);
  px(ctx, 10, 3, 13, 9, p.skin);
  px(ctx, 10, 3, 13, 3, p.hair);
  px(ctx, 10, 6, 2, 5, p.skinShadow);

  if (direction === 'up') {
    px(ctx, 10, 3, 13, 8, p.hair);
    px(ctx, 12, 9, 8, 1, p.stitch);
    return;
  }

  const eye = boss ? p.eyeBoss : p.eye;
  if (direction === 'left') {
    px(ctx, 11, 6, 3, 2, eye);
    px(ctx, 10, 8, 3, 1, p.skinShadow);
    px(ctx, 12, 10, 4, 1, p.mouth);
    px(ctx, 10, 4, 6, 1, p.stitch);
  } else {
    px(ctx, 12, 6, 2, 2, eye);
    px(ctx, 18, 6, 3, 2, eye);
    px(ctx, 15, 8, 3, 1, p.skinShadow);
    px(ctx, 13, 10, 6, 1, p.mouth);
    px(ctx, 11, 4, 4, 1, p.stitch);
    px(ctx, 19, 4, 3, 1, p.stitch);
  }
}

function buildSprite(kind, direction, frame) {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  if (kind === 'creature') drawCreaturePixels(ctx, direction, frame);
  else if (kind === 'experiment' || kind === 'abomination') {
    drawExperimentPixels(ctx, direction, frame, kind === 'abomination');
  } else if (kind === 'justine' || kind === 'elizabeth') {
    drawGown(ctx, kind, direction, frame);
  }
  else drawMale(ctx, kind, direction, frame);

  return canvas;
}

function getSprite(kind, direction, frame) {
  const key = `${kind}:${direction}:${frame}`;
  let sprite = cache.get(key);
  if (!sprite) {
    sprite = buildSprite(kind, direction, frame);
    cache.set(key, sprite);
  }
  return sprite;
}

function drawSprite(kind, ctx, options = {}) {
  const {
    x = 0,
    y = 0,
    cell = 32,
    direction = 'down',
    frame = 0,
  } = options;

  const facing = direction === 'right' ? 'left' : direction;
  const flip = direction === 'right';
  const sprite = getSprite(kind, facing, frame % 2);
  const factor =
    kind === 'creature'
      ? 1.18
      : kind === 'abomination'
        ? 1.6
        : kind === 'experiment'
          ? 1.08
          : 1;
  const size = Math.max(1, Math.round(cell * factor));
  const top = Math.round(y - size / 2 + (kind === 'creature' ? -cell * 0.04 : 0));
  const centerX = Math.round(x);

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(centerX, top);
  if (flip) ctx.scale(-1, 1);
  ctx.drawImage(sprite, -Math.round(size / 2), 0, size, size);
  ctx.restore();
}

export function drawVictor(ctx, options = {}) {
  drawSprite('victor', ctx, options);
}

export function drawCreature(ctx, options = {}) {
  drawSprite('creature', ctx, options);
}

export function drawJustine(ctx, options = {}) {
  drawSprite('justine', ctx, options);
}

export function drawHenry(ctx, options = {}) {
  drawSprite('henry', ctx, options);
}

export function drawElizabeth(ctx, options = {}) {
  drawSprite('elizabeth', ctx, options);
}

export function drawWilliam(ctx, options = {}) {
  drawSprite('william', ctx, options);
}

export function drawGuard(ctx, options = {}) {
  drawSprite('guard', ctx, options);
}

export function drawExperiment(ctx, options = {}) {
  drawSprite('experiment', ctx, options);
}

export function drawAbomination(ctx, options = {}) {
  drawSprite('abomination', ctx, options);
}
