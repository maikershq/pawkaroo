import { DISCOVERY_DESIGN_VERSION, refineIdentitySilhouette, resolveIdentityDesign, sculptMotif, speciesDetails } from './identity-design.js';

export { DISCOVERY_DESIGN_VERSION };

// Creature frame shared with the authored characters. Y is up, Z points forward.
const blob = (name, role, group, at, scale, paint, extra = {}) => ({
  name, role, group, kind: 'blob', at, scale, paint, ...extra,
});

const tube = (name, role, group, points, radius, paint, extra = {}) => ({
  name, role, group, kind: 'tube', points, radius, paint, ...extra,
});

const patch = (at, radii, paint, mirror = false) => ({ at, radii, paint, mirror });
const cheeks = [{ at: [0.72, -0.5, 0.4], width: 0.85, height: 0.16, mirror: true }];
const underside = [{ at: [0, -1, 0], width: 1.15, height: -0.19 }];

function body(at, scale, regions = [patch([0, -0.09, 0.26], [0.34, 0.29, 0.31], 'belly')]) {
  return blob('torso', 'torso', 'body', at, scale, 'body', { bumps: underside, regions });
}

function head(at, scale, regions = [patch([0, -0.13, 0.21], [0.27, 0.19, 0.21], 'belly')]) {
  return blob('head', 'head', 'head', at, scale, 'body', { bumps: cheeks, regions });
}

function paw(position, [x, y, z], [width, height, length], paint = 'belly') {
  return blob(`paw.${position}`, 'paw', 'body', [x, y - height * 0.07, z], [width * 1.03, height * 0.93, length * 0.95], paint, { mirror: true });
}

function pointedEars(from, to, width, length, innerPaint = 'accent') {
  return [
    tube('ear', 'ear', 'details', [from, to], [width, 0.012], 'body', { mirror: true, aspect: [1, 0.68] }),
    tube('ear.inner', 'ear-inner', 'details', [[from[0], from[1] + 0.02, from[2] + width * 0.43], [to[0], to[1] - length, to[2] + width * 0.25]],
      [width * 0.68, 0.007], innerPaint, { mirror: true, aspect: [1, 0.5], ink: false }),
  ];
}

const ANIMALS = [
  {
    name: 'Turtle', plan: 'shelled', medium: 'either', epithet: 'the little shell keeper',
    lore: 'It carries a sunny patch of garden on its back and stops every time it finds a warm stone.',
    palettes: [
      ['#72D584', '#FFF1B6', '#DC914E', '#FFCA75', '#354936'],
      ['#A7DA63', '#FFF3B5', '#D98943', '#FFBE69', '#48482D'],
      ['#5FCFB0', '#FFF0BA', '#C98253', '#FFD28E', '#34524A'],
    ],
    signature: ['shell', 'scute'], gait: { hop: 0.45, seconds: 1.5, rest: 1.5, arc: 0.45, pause: 1.3 },
    parts: () => [
      body([0, 0.36, -0.11], [0.46, 0.27, 0.53], [patch([0, -0.19, 0], [0.47, 0.17, 0.54], 'belly')]),
      paw('front', [0.32, 0.13, 0.23], [0.13, 0.135, 0.17], 'body'),
      paw('back', [0.33, 0.13, -0.41], [0.13, 0.135, 0.16], 'body'),
      blob('shell.rim', 'rim', 'shell', [0, 0.44, -0.14], [0.515, 0.13, 0.59], 'accent'),
      blob('shell', 'shell', 'shell', [0, 0.50, -0.14], [0.49, 0.36, 0.56], 'detail', {
        bumps: [{ at: [0, -1, 0], width: 1.26, height: -0.3 }],
        regions: [
          patch([0, 0.33, 0], [0.19, 0.095, 0.205], 'accent'),
          patch([0.25, 0.22, 0.21], [0.15, 0.12, 0.15], 'accent', true),
          patch([0.24, 0.21, -0.24], [0.14, 0.13, 0.15], 'accent', true),
        ],
      }),
      blob('scute', 'scute', 'shell', [0, 0.84, -0.135], [0.125, 0.025, 0.155], 'accent', { ink: false }),
      head([0, 0.50, 0.51], [0.28, 0.25, 0.31]),
      tube('tail', 'tail', 'body', [[0, 0.32, -0.53], [0.06, 0.25, -0.73]], [0.083, 0.024], 'body'),
    ],
    face: { nose: null, eyes: { lateral: 0.47, vertical: 0.16, scale: 1.28 } },
  },
  {
    name: 'Bunny', plan: 'waddle', medium: 'land', epithet: 'the clover hopper',
    lore: 'It stands on its tiptoes to hear the clover open and comes home with pollen on its nose.',
    palettes: [
      ['#F8E4CC', '#FFF9EE', '#BC778A', '#F68FAD', '#4D3942'],
      ['#CAB2F0', '#FAEEFD', '#AC739F', '#FF9FC3', '#443557'],
      ['#F6BB9D', '#FFF1D9', '#BE775E', '#EF8F9A', '#593B43'],
    ],
    signature: ['ear', 'pom-tail'], gait: { hop: 1.03, seconds: 0.94, rest: 0.82, arc: 1.18, pause: 0.85 },
    parts: () => [
      body([0, 0.37, -0.12], [0.34, 0.38, 0.35]),
      paw('hind', [0.24, 0.115, 0.14], [0.16, 0.125, 0.235]),
      paw('front', [0.125, 0.25, 0.21], [0.095, 0.16, 0.14]),
      blob('tail.pom', 'pom-tail', 'body', [0, 0.25, -0.44], [0.15, 0.14, 0.14], 'belly'),
      head([0, 0.84, 0.15], [0.335, 0.30, 0.29]),
      blob('ear', 'ear', 'details', [0.15, 1.27, 0.12], [0.092, 0.27, 0.072], 'body', { mirror: true }),
      blob('ear.inner', 'ear-inner', 'details', [0.15, 1.295, 0.17], [0.05, 0.198, 0.034], 'accent', { mirror: true, ink: false }),
    ],
    face: { nose: { vertical: -0.16, size: [0.041, 0.029, 0.022], paint: 'detail' } },
  },
  {
    name: 'Corgi', plan: 'quadruped', medium: 'land', epithet: 'the trail pup',
    lore: 'It trots the whole loop before breakfast, then naps with both ears still listening.',
    palettes: [
      ['#F1A150', '#FFF3DB', '#CA6D43', '#F5959E', '#462F34'],
      ['#EB8856', '#FFF0DA', '#B95C47', '#F78BA6', '#4F3435'],
      ['#F3B960', '#FFF6E7', '#C9814B', '#EDA2AD', '#4A3A31'],
    ],
    signature: ['ear', 'ruff', 'stub-tail'],
    parts: () => [
      body([0, 0.40, -0.20], [0.34, 0.31, 0.58]),
      blob('ruff', 'ruff', 'body', [0, 0.45, 0.14], [0.30, 0.31, 0.25], 'belly'),
      paw('front', [0.21, 0.13, 0.22], [0.115, 0.14, 0.16]),
      paw('back', [0.24, 0.13, -0.51], [0.12, 0.15, 0.16]),
      blob('tail.stub', 'stub-tail', 'body', [0.055, 0.47, -0.74], [0.12, 0.12, 0.16], 'detail'),
      head([0, 0.76, 0.30], [0.38, 0.31, 0.32], [
        patch([0, -0.145, 0.275], [0.34, 0.24, 0.19], 'belly'),
        patch([0, 0.08, 0.30], [0.093, 0.24, 0.13], 'belly'),
      ]),
      ...pointedEars([0.225, 0.92, 0.24], [0.35, 1.33, 0.23], 0.157, 0.077),
    ],
    face: { nose: { vertical: -0.12, size: [0.058, 0.04, 0.026], paint: 'ink' } },
  },
  {
    name: 'Bird', plan: 'waddle', medium: 'land', epithet: 'the garden singer',
    lore: 'It sings three notes at sunrise and tilts its head to hear the garden answer.',
    palettes: [
      ['#F5785C', '#FFDE96', '#44BFC3', '#FFBF54', '#493A3E'],
      ['#A1D96C', '#FFF08F', '#38ABC0', '#FFAD55', '#304841'],
      ['#70CDEB', '#FFEEA9', '#9E7CDD', '#FFAE69', '#39445A'],
    ],
    signature: ['beak', 'wing', 'feather'], gait: { hop: 0.83, seconds: 0.92, rest: 0.72, arc: 1.07, pause: 0.7 },
    parts: () => [
      body([0, 0.42, -0.14], [0.34, 0.37, 0.40], [patch([0, 0, 0.25], [0.28, 0.38, 0.24], 'belly')]),
      paw('front', [0.145, 0.08, 0.14], [0.108, 0.082, 0.145], 'accent'),
      tube('wing', 'wing', 'shell', [[0.275, 0.49, 0.09], [0.40, 0.47, -0.19], [0.275, 0.30, -0.45]],
        [0.105, 0.04], 'detail', {
          mirror: true, aspect: [0.7, 1.43],
          regions: [patch([0.30, 0.34, -0.40], [0.13, 0.15, 0.145], 'belly')],
        }),
      tube('tail.feather.outer', 'feather', 'shell', [[0.07, 0.39, -0.40], [0.20, 0.46, -0.58], [0.25, 0.65, -0.69]],
        [0.096, 0.025], 'detail', {
          mirror: true, aspect: [1.08, 0.5],
          regions: [patch([0.225, 0.62, -0.66], [0.13, 0.12, 0.12], 'belly')],
        }),
      tube('tail.feather.center', 'feather', 'shell', [[0, 0.42, -0.43], [0, 0.57, -0.63], [0, 0.76, -0.75]],
        [0.12, 0.031], 'detail', { aspect: [1.05, 0.53], regions: [patch([0, 0.71, -0.727], [0.14, 0.13, 0.12], 'accent')] }),
      head([0, 0.83, 0.09], [0.325, 0.29, 0.29], [patch([0, -0.08, 0.23], [0.34, 0.25, 0.185], 'belly')]),
      tube('beak', 'beak', 'details', [[0, 0.75, 0.30], [0, 0.70, 0.55]], [0.115, 0.019], 'accent', { aspect: [1, 0.66] }),
      tube('crown.tuft', 'crest', 'details', [[0.015, 1.03, 0.01], [0.045, 1.19, -0.09]], [0.101, 0.023], 'body'),
    ],
    face: { nose: null, mouth: null, eyes: { lateral: 0.52, vertical: 0.12, scale: 1.32 } },
  },
  {
    name: 'Fish', plan: 'swimmer', medium: 'water', float: 0.44, epithet: 'the bubble chaser',
    lore: 'It chases bubbles around its pool and waits for each one to pop before starting again.',
    palettes: [
      ['#FFB34D', '#FFF0BA', '#F48258', '#FFD66E', '#5D3C31'],
      ['#F485A4', '#FFE1B7', '#D768AB', '#FFC39C', '#603C55'],
      ['#6AD0E2', '#FFF0CD', '#4EA5D8', '#ACE8C7', '#365763'],
    ],
    signature: ['fin', 'tail-fin'], gait: { hop: 0.25, seconds: 1.35, rest: 0.9, arc: 0.3, pause: 0.8 },
    parts: () => [
      body([0, 0.45, -0.16], [0.28, 0.33, 0.53], [patch([0, -0.22, 0], [0.31, 0.18, 0.47], 'belly')]),
      head([0, 0.47, 0.18], [0.295, 0.285, 0.32], [patch([0, -0.145, 0.21], [0.30, 0.215, 0.19], 'belly')]),
      tube('fin.dorsal', 'fin', 'shell', [[0, 0.705, 0.10], [0, 0.99, -0.08], [0, 0.70, -0.41]],
        [0.12, 0.075], 'detail', { aspect: [0.42, 0.96] }),
      tube('fin.side', 'fin', 'shell', [[0.22, 0.41, 0.04], [0.43, 0.36, -0.11], [0.48, 0.31, -0.29]],
        [0.123, 0.028], 'accent', { mirror: true, aspect: [0.86, 0.58] }),
      tube('tail.upper', 'tail-fin', 'shell', [[0, 0.445, -0.56], [0, 0.58, -0.78], [0, 0.75, -0.97]],
        [0.147, 0.043], 'detail', { aspect: [0.46, 1.16] }),
      tube('tail.lower', 'tail-fin', 'shell', [[0, 0.445, -0.57], [0, 0.30, -0.78], [0, 0.18, -0.94]],
        [0.143, 0.035], 'detail', { aspect: [0.46, 1.15] }),
    ],
    face: { nose: null, mouth: { vertical: -0.29, width: 0.82 }, eyes: { lateral: 0.58, vertical: 0.12, scale: 1.4 } },
  },
  {
    name: 'Cat', plan: 'quadruped', medium: 'land', epithet: 'the sunbeam hunter',
    lore: 'It has claimed every sunny corner in the park, including the ones it has yet to find.',
    palettes: [
      ['#F0AC72', '#FFF1D9', '#C07957', '#F792A4', '#533944'],
      ['#BBA6E7', '#F9E9FC', '#896BBB', '#F59BB8', '#4C395D'],
      ['#A1C2E8', '#F0F6FF', '#648BBC', '#F396B2', '#414A65'],
    ],
    signature: ['ear', 'whisker', 'tail'],
    parts: () => [
      body([0, 0.42, -0.15], [0.29, 0.35, 0.46]),
      paw('front', [0.165, 0.13, 0.22], [0.094, 0.15, 0.142], 'body'),
      paw('back', [0.21, 0.13, -0.41], [0.109, 0.15, 0.142], 'body'),
      head([0, 0.82, 0.26], [0.355, 0.30, 0.30], [
        patch([0, -0.14, 0.24], [0.32, 0.21, 0.18], 'belly'),
        patch([0.24, 0.085, 0.18], [0.13, 0.04, 0.12], 'detail', true),
      ]),
      ...pointedEars([0.225, 0.99, 0.2], [0.29, 1.29, 0.165], 0.132, 0.065),
      tube('whisker.upper', 'whisker', 'details', [[0.267, 0.738, 0.45], [0.43, 0.76, 0.44]], [0.018, 0.011], 'detail', { mirror: true, ink: false }),
      tube('whisker.lower', 'whisker', 'details', [[0.25, 0.697, 0.445], [0.41, 0.68, 0.425]], [0.017, 0.01], 'detail', { mirror: true, ink: false }),
      tube('tail', 'tail', 'shell', [[0, 0.45, -0.50], [-0.20, 0.75, -0.79], [-0.22, 1.01, -0.73], [-0.14, 1.07, -0.65]],
        [0.085, 0.061], 'detail'),
    ],
    face: { nose: { vertical: -0.15, size: [0.043, 0.027, 0.023], paint: 'accent' } },
  },
  {
    name: 'Unicorn', plan: 'quadruped', medium: 'land', epithet: 'the meadow wish',
    lore: 'Dew gathers on its mane in the morning. By noon it has left tiny rainbows down the path.',
    palettes: [
      ['#FFF3E6', '#F79CBF', '#63CEDD', '#FFD06D', '#52425F'],
      ['#FFF0FC', '#F9A5CB', '#A688ED', '#FECB83', '#554467'],
      ['#F7F1FF', '#B3EACB', '#F09DBD', '#FFD073', '#524260'],
    ],
    signature: ['horn', 'mane', 'tail'], gait: { hop: 0.88, seconds: 1.0, rest: 0.9, arc: 0.95, pause: 0.9 },
    parts: () => [
      body([0, 0.42, -0.16], [0.305, 0.32, 0.47], []),
      paw('front', [0.19, 0.15, 0.22], [0.103, 0.17, 0.126]),
      paw('back', [0.21, 0.15, -0.42], [0.105, 0.17, 0.13]),
      blob('neck', 'neck', 'body', [0, 0.61, 0.18], [0.227, 0.32, 0.24], 'body'),
      head([0, 0.92, 0.28], [0.31, 0.31, 0.32]),
      ...pointedEars([0.17, 1.08, 0.15], [0.24, 1.33, 0.105], 0.095, 0.05, 'belly'),
      tube('horn', 'horn', 'details', [[0, 1.12, 0.44], [0, 1.48, 0.52]], [0.095, 0.015], 'accent'),
      tube('mane.forelock', 'mane', 'details', [[-0.18, 1.02, 0.46], [-0.14, 1.25, 0.44], [0.12, 1.215, 0.31]],
        [0.118, 0.065], 'detail', {
          aspect: [1.06, 0.83], regions: [patch([-0.16, 1.055, 0.50], [0.16, 0.13, 0.13], 'belly')],
        }),
      tube('mane.neck', 'mane', 'details', [[0, 1.17, 0.06], [0.16, 0.91, -0.15], [0.18, 0.62, -0.15]],
        [0.16, 0.074], 'detail', { regions: [patch([0.24, 0.75, -0.16], [0.12, 0.27, 0.15], 'belly')] }),
      tube('tail', 'tail', 'shell', [[0, 0.51, -0.48], [-0.10, 0.63, -0.74], [-0.16, 0.08, -0.80]],
        [0.13, 0.05], 'detail', { aspect: [1.14, 0.82], regions: [patch([-0.20, 0.27, -0.79], [0.12, 0.23, 0.15], 'belly')] }),
    ],
    face: { nose: null, eyes: { lateral: 0.48, vertical: 0.082, scale: 1.25 } },
  },
  {
    name: 'Guinea Pig', plan: 'hauler', medium: 'land', epithet: 'the pocket grazer',
    lore: 'It keeps a snack under each paw and makes a little squeak whenever it finds another.',
    palettes: [
      ['#EA965B', '#FFF3D7', '#CA7254', '#F294A3', '#563B36'],
      ['#DA895E', '#FFF0DA', '#AC6477', '#F59AAE', '#51404A'],
      ['#F0BC78', '#FFF6DF', '#C8815E', '#EE91A8', '#5B433D'],
    ],
    signature: ['ear', 'fur', 'paw'], gait: { hop: 0.54, seconds: 1.22, rest: 1.16, arc: 0.57, pause: 1.44 },
    parts: () => [
      body([0, 0.36, -0.15], [0.41, 0.37, 0.51], [
        patch([0, -0.17, 0.10], [0.41, 0.23, 0.51], 'belly'),
        patch([-0.25, 0.11, -0.15], [0.24, 0.28, 0.36], 'detail'),
      ]),
      paw('front', [0.245, 0.085, 0.23], [0.12, 0.095, 0.145]),
      paw('back', [0.28, 0.075, -0.41], [0.12, 0.085, 0.12]),
      head([0, 0.50, 0.30], [0.36, 0.32, 0.31], [
        patch([0, -0.12, 0.19], [0.38, 0.255, 0.26], 'belly'),
        patch([0.23, 0.10, 0.19], [0.18, 0.22, 0.18], 'detail'),
        patch([0, 0.17, 0.285], [0.095, 0.23, 0.13], 'belly'),
      ]),
      blob('ear', 'ear', 'details', [0.278, 0.702, 0.192], [0.11, 0.096, 0.072], 'detail', { mirror: true }),
      blob('ear.inner', 'ear-inner', 'details', [0.287, 0.705, 0.24], [0.062, 0.053, 0.029], 'accent', { mirror: true, ink: false }),
      blob('fur.cowlick', 'fur', 'details', [0.025, 0.797, 0.315], [0.139, 0.078, 0.12], 'belly'),
    ],
    face: { nose: { vertical: -0.16, size: [0.055, 0.035, 0.026], paint: 'accent' } },
  },
];

const DEFAULT_GAIT = { hop: 0.72, seconds: 1.07, rest: 0.88, arc: 0.80, pause: 0.88 };

export function legacyDiscoveryAnimalSheet(mint, seed) {
  const animal = ANIMALS[(seed >>> 8) % ANIMALS.length];
  const [body, belly, detail, accent, ink] = animal.palettes[seed % animal.palettes.length];
  const forms = animal.parts();
  const headForm = forms.find((form) => form.role === 'head');
  const [x, y, z] = headForm.at;
  const snoutWidth = 1.02 + ((seed >>> 16) % 8) / 100;
  headForm.scale[0] *= snoutWidth;
  headForm.scale[1] *= 1.04;
  return {
    id: mint,
    name: animal.name,
    about: 'A young familiar shaped and painted from its Solana mint address.',
    epithet: animal.epithet,
    lore: animal.lore,
    plan: animal.plan,
    medium: animal.medium,
    float: animal.float ?? 0.42,
    gait: { ...(animal.gait ?? DEFAULT_GAIT) },
    palette: { body, belly, detail, accent, ink },
    groups: {
      body: { blend: { voxel: 0.011, melt: 13 } },
      head: { pivot: [x, y - 0.12, z - 0.1], idleTilt: 6 },
      details: { pivot: 'head' },
      shell: {},
    },
    forms,
    face: {
      on: 'head',
      eyes: { lateral: 0.44, vertical: 0.08, scale: 1.37 },
      blush: { lateral: 0.66, vertical: -0.19, scale: 1.04 },
      mouth: { vertical: -0.32, omega: true },
      ...structuredClone(animal.face),
    },
    signature: [...animal.signature],
  };
}

// Keep the familiar silhouettes where they suit the subject, and use purpose-built
// body volumes for spirits, objects, insects, and other mint identities.
const CLASSIC_SPECIES = {
  turtle: 0, rabbit: 1, dog: 2, corgi: 2, fox: 5, raccoon: 5, cat: 5,
  bird: 3, duck: 3, owl: 3, chick: 3, parrot: 3, penguin: 3,
  fish: 4, shark: 4, whale: 4, unicorn: 6, hamster: 7, mouse: 7, bear: 7,
};
const SPECIES_SHAPES = {
  dragon: [[.35, .39, .49], [.34, .27, .39], .88, 'quadruped'],
  dinosaur: [[.37, .47, .44], [.36, .34, .37], 1, 'waddle'],
  lizard: [[.39, .26, .53], [.33, .24, .38], .63, 'quadruped'],
  axolotl: [[.33, .25, .48], [.41, .255, .33], .56, 'swimmer'],
  seal: [[.38, .32, .55], [.255, .29, .31], .65, 'swimmer'],
  otter: [[.32, .33, .6], [.31, .255, .31], .62, 'swimmer'],
  jellyfish: [[.44, .29, .40], [.40, .31, .37], .66, 'swimmer'],
  octopus: [[.39, .27, .44], [.33, .4, .32], .67, 'swimmer'],
  frog: [[.43, .29, .37], [.43, .235, .31], .72, 'waddle'],
  monkey: [[.29, .43, .32], [.385, .305, .29], .87, 'waddle'],
  snail: [[.37, .24, .51], [.28, .265, .28], .64, 'shelled'],
  ghost: [[.39, .48, .32], [.32, .37, .31], .88, 'waddle'],
  slime: [[.51, .28, .42], [.43, .285, .36], .63, 'waddle'],
  egg: [[.37, .39, .35], [.30, .32, .30], .79, 'waddle'],
  coin: [[.33, .31, .19], [.43, .43, .205], .78, 'waddle'],
  robot: [[.31, .34, .32], [.40, .268, .29], .78, 'waddle'],
  mushroom: [[.29, .30, .32], [.50, .26, .395], .81, 'waddle'],
  plant: [[.38, .32, .34], [.30, .4, .31], .79, 'waddle'],
  cloud: [[.44, .26, .32], [.36, .30, .275], .67, 'waddle'],
  scarab: [[.365, .36, .475], [.235, .25, .30], .57, 'shelled'],
  beetle: [[.40, .31, .49], [.245, .24, .26], .60, 'shelled'],
  firefly: [[.32, .28, .44], [.32, .30, .27], .84, 'waddle'],
  mascot: [[.36, .38, .32], [.38, .33, .31], .78, 'waddle'],
};

function bodyStyle(species) {
  const index = Object.hasOwn(CLASSIC_SPECIES, species) ? CLASSIC_SPECIES[species] : undefined;
  if (index !== undefined) {
    const animal = ANIMALS[index];
    return {
      ...animal,
      medium: species === 'duck' ? 'either' : animal.medium,
      parts: species === 'duck' ? () => animal.parts().filter(({ role }) => role !== 'beak') : animal.parts,
    };
  }
  const [bodyScale, headScale, headHeight, plan] = Object.hasOwn(SPECIES_SHAPES, species)
    ? SPECIES_SHAPES[species] : SPECIES_SHAPES.mascot;
  const medium = plan === 'swimmer' ? 'water' : 'land';
  return {
    plan, medium,
    gait: medium === 'water' ? { hop: .25, seconds: 1.18, rest: .72, arc: .32, pause: .82 } : DEFAULT_GAIT,
    parts: () => [
      body([0, bodyScale[1] + .06, -.15], [...bodyScale]),
      ...(medium === 'land' && species !== 'snail' && species !== 'ghost' ? [
        paw('front', [bodyScale[0] * .53, .12, bodyScale[2] * .38], [.135, .125, .17]),
        ...(plan === 'quadruped' ? [paw('back', [bodyScale[0] * .57, .12, -bodyScale[2]], [.137, .125, .166])] : []),
      ] : []),
      head([0, headHeight, medium === 'water' ? .19 : .25], [...headScale]),
    ],
    face: { nose: null, eyes: { lateral: .49, vertical: .09, scale: 1.42 } },
    signature: [],
  };
}

export function identityHabitat(mint, seed, identity = {}) {
  const { visualIdentity } = resolveIdentityDesign(mint, seed, identity);
  const { plan, medium } = bodyStyle(visualIdentity.species);
  return { plan, medium, visualIdentity };
}

export function discoveryAnimalSheet(mint, seed, identity = {}) {
  return createIdentitySheet(mint, seed, identity, DISCOVERY_DESIGN_VERSION);
}

export function previousDiscoveryAnimalSheet(mint, seed, identity = {}, designVersion = 3) {
  return createIdentitySheet(mint, seed, identity, designVersion);
}

function createIdentitySheet(mint, seed, identity, designVersion) {
  const { byte, palette, visualIdentity } = resolveIdentityDesign(mint, seed, identity);
  const { name, species, motif, secondary } = visualIdentity;
  const style = bodyStyle(species);
  const morph = [.83 + byte(7) / 750, .91 + byte(8) / 1500, .85 + byte(9) / 850];
  const resize = (vector) => vector.map((value, axis) => value * morph[axis]);
  const forms = style.parts().map((form) => ({
    ...form,
    ...(form.at ? { at: resize(form.at), scale: resize(form.scale) } : { points: form.points.map(resize) }),
    ...(form.regions ? { regions: form.regions.map(({ at, radii, ...region }) => ({ ...region, at: resize(at), radii: resize(radii) })) } : {}),
  }));
  const bodyForm = forms.find(({ role }) => role === 'torso');
  const headForm = forms.find(({ role }) => role === 'head');
  headForm.scale[0] *= .93 + byte(10) / 1600;
  forms.push(...speciesDetails(species, headForm, bodyForm));
  const integratedMotif = designVersion >= 4 && refineIdentitySilhouette(visualIdentity, headForm, bodyForm, forms, designVersion);
  const [x, y, z] = headForm.at;
  const [headWidth, headHeight, headDepth] = headForm.scale;
  const [bodyX, bodyY, bodyZ] = bodyForm.at;
  const [bodyWidth, bodyHeight, bodyDepth] = bodyForm.scale;
  const isFacewear = ['goggles', 'glasses', 'moustache'].includes(motif);
  const ornamentAt = motif === 'cape' ? [bodyX - bodyWidth * .66, bodyY + bodyHeight * .42, bodyZ - bodyDepth * .36]
    : isFacewear ? [x, y + headHeight * (motif === 'moustache' ? -.42 : .12), z + headDepth * .94]
      : [x + headWidth * .12, y + headHeight + (motif === 'knit-hat' ? .012 : .086), z + headDepth * .23];
  forms.push(
    ...(integratedMotif ? [] : sculptMotif(motif, ornamentAt, .17 + byte(11) / 4700, 'crest')),
    ...sculptMotif(secondary, [bodyX - bodyWidth * .72, bodyY + bodyHeight * .42, bodyZ + bodyDepth * .63], .08, 'charm'),
  );
  const primary = designVersion >= 5 && motif === 'bonk-fan' ? ['bonk-fan-stroke', 'bonk-fan-dot'] : [motif];
  const signatures = [...style.signature.filter((role) => forms.some((form) => form.role === role)), ...primary, secondary];
  const label = species[0].toUpperCase() + species.slice(1).replaceAll('-', ' ');
  return {
    id: mint,
    designVersion,
    visualIdentity,
    name: name ?? label,
    about: visualIdentity.cue,
    epithet: style.epithet ?? `the ${species.replaceAll('-', ' ')} familiar`,
    lore: style.lore ?? `It carries a little ${motif.replaceAll('-', ' ')} as it makes its way around the park.`,
    plan: style.plan,
    medium: style.medium,
    float: style.float ?? 0.42,
    gait: { ...(style.gait ?? DEFAULT_GAIT) },
    palette,
    groups: {
      body: { blend: { voxel: 0.011, melt: 13 } },
      head: { pivot: [x, y - 0.12, z - 0.1], idleTilt: 6 },
      details: { pivot: 'head' },
      shell: {},
    },
    forms,
    face: {
      on: 'head',
      eyes: { lateral: 0.44, vertical: 0.08, scale: 1.37 },
      blush: { lateral: 0.66, vertical: -0.19, scale: 1.04 },
      mouth: { vertical: -0.32, omega: true },
      ...structuredClone(style.face),
    },
    signature: [...new Set(signatures)],
  };
}
