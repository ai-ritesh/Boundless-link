import { blueprintFor } from './trials.js';
export type Point = { x: number; y: number };
export type Platform = Point & { width: number; spring?: number; crumble?: number };
export type RoadHazard = Point & { kind: 'blade' | 'fire'; offset: number };
export type Water = { left: number; right: number; y: number; offset: number };
export type TrailGem = Point & { drift?: { x: number; y: number; phase: number } };
export type WispSpawn = Point & { min: number; max: number };
export type Gate = Point & {
  kind: 'plates' | 'conduit' | 'wisps' | 'bells' | 'blooms' | 'math' | 'arena';
  targets: Point[];
  wisps: number[];
  key?: Point;
  math?: { question: string; choices: number[]; answer: number };
};
export type Route = {
  name: string;
  palette: number;
  start: number;
  end: number;
  platforms: Platform[];
  gates: Gate[];
  checkpoints: (Point & { after: number })[];
  gems: TrailGem[];
  wisps: WispSpawn[];
  arena?: { left: number; right: number; y: number; kind: BossKind };
  hazards?: RoadHazard[];
  water?: Water;
};

export type BossKind = 'charger' | 'storm' | 'quake' | 'titan';
export const bossNames = { charger: 'Brambleback', storm: 'Nimbus Owl', quake: 'Pebble Golem', titan: 'The Hollow Titan' };

export const gateNames = {
  plates: 'Twin Plates', conduit: 'Chain Conduit', wisps: 'Wisp Ward', bells: 'Jump Bells', blooms: 'Bloom Gate', math: 'Number Vault', arena: 'Arena Gate',
};

export const openingZones = ['Fernwake Ruins', 'Ember Hollow', 'The Skyward Keep'];
const opening: Route = {
  name: openingZones[0], palette: 0, start: 0, end: 4030,
  platforms: [
    [0, 565, 410], [290, 470, 118], [410, 510, 125], [535, 455, 175], [710, 400, 370],
    [1170, 375, 190], [1450, 350, 1102], [1585, 257, 120], [1740, 198, 105], [1865, 260, 130],
    [2640, 320, 157], [2885, 285, 745], [3010, 168, 105], [3180, 120, 135], [3350, 168, 88],
  ].map(([x, y, width]) => ({ x, y, width })),
  gates: [
    { x: 910, y: 400, kind: 'plates', targets: [{ x: 630, y: 455 }, { x: 808, y: 400 }], wisps: [] },
    { x: 2230, y: 350, kind: 'conduit', targets: [{ x: 1970, y: 328 }, { x: 2166, y: 328 }], wisps: [] },
    { x: 3470, y: 285, kind: 'wisps', targets: [], wisps: [1, 2] },
  ],
  checkpoints: [
    { x: 205, y: 565, after: -1 }, { x: 961, y: 400, after: 0 },
    { x: 2362, y: 350, after: 1 }, { x: 3570, y: 285, after: 2 },
  ],
  gems: [
    { x: 500, y: 476 }, { x: 1270, y: 341 }, { x: 1800, y: 164 },
    { x: 2715, y: 285 }, { x: 3240, y: 85 }, { x: 3730, y: 244 },
  ],
  wisps: [
    { x: 1515, y: 350, min: 1480, max: 1850 },
    { x: 3120, y: 285, min: 2930, max: 3310 },
    { x: 3370, y: 285, min: 3150, max: 3440 },
  ],
};

const extension = 2300;
const length = 1440 + extension;
const recent = new Map<string, Route>();

function hazardRoad(x: number, y: number, pick: (size: number) => number, swim: boolean) {
  const stagger = pick(22);
  const platforms: Platform[] = [
    { x: x + 80, y: y - 12, width: 112, crumble: 0 },
    { x: x + 234 + stagger, y: y - 32, width: 105, crumble: 1 },
    { x: x + 394 + stagger, y, width: 124, crumble: 2 },
  ];
  const hazards: RoadHazard[] = [
    { x: x + 675, y, kind: 'blade', offset: pick(160) },
    { x: x + 1940, y, kind: 'fire', offset: pick(160) },
  ];
  const water = swim ? { left: x + 925, right: x + 1690, y: y + 12, offset: pick(175) } : undefined;
  return { platforms, hazards, water };
}

export function swingAt(hazard: RoadHazard, tick: number) {
  const phase = (tick + hazard.offset) / 25;
  const angle = Math.sin(phase) * 1.05;
  const pivot = hazard.y - 202;
  return { x: hazard.x + Math.sin(angle) * 174, y: pivot + Math.cos(angle) * 174, pivot, angle, wind: Math.cos(phase) };
}

export function sharksAt(water: Water, tick: number) {
  const time = tick + water.offset;
  const wave = Math.floor(time / 188);
  const clock = time % 188;
  const safeLane = (wave + water.offset) % 3;
  const distance = water.right - water.left;
  return [0, 1, 2].filter(lane => lane !== safeLane).map((lane, index) => {
    const facing = (wave + index) % 2 === 0 ? -1 : 1;
    const start = facing > 0 ? water.left - 36 : water.right + 36;
    const warning = clock < 27;
    const travel = Math.max(0, (clock - 27) * 6.1);
    return { x: start + facing * travel, y: water.y + 24 + lane * 50, facing, warning, attack: !warning && travel <= distance + 72 };
  });
}

export function titanRunes(arena: NonNullable<Route['arena']>) {
  return [arena.left + 120, arena.right - 130];
}

function randomFor(seed: number, salt: number) {
  let state = (seed ^ Math.imul(salt, 0x9e3779b9)) >>> 0;
  return (size: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 12) % size;
  };
}

export function gemPosition(gem: TrailGem, tick: number): Point {
  if (!gem.drift) return gem;
  const wave = tick / 31 + gem.drift.phase;
  return { x: gem.x + Math.sin(wave) * gem.drift.x, y: gem.y + Math.cos(wave * 0.71) * gem.drift.y };
}

// Use the chapter number to generate the same small section on every client.
export function routeFor(seed: number, stage: number): Route {
  const key = seed + '/' + stage;
  const cached = recent.get(key);
  if (cached) return cached;
  const pick = randomFor(seed, stage);
  const route = stage === 0 ? openingFor(pick) : gardenFor(seed, stage, pick);
  if (recent.size >= 48) recent.delete(recent.keys().next().value!);
  recent.set(key, route);
  return route;
}

function openingFor(pick: (size: number) => number): Route {
  const ledge = 285 + pick(53);
  const height = 450 + pick(28);
  const branch = 90 + pick(80);
  const platforms = opening.platforms.slice();
  platforms[0] = { ...platforms[0], spring: branch + 24 };
  platforms[1] = { x: ledge, y: height, width: 112 + pick(35) };
  const summit = opening.gates.at(-1)!.y;
  const bridge = hazardRoad(3590, summit, pick, true);
  const end = opening.end + extension;
  platforms.push(...bridge.platforms, { x: 4158, y: summit, width: bridge.water!.left - 4158 },
    { x: bridge.water!.right, y: summit, width: end - bridge.water!.right });
  platforms.push({ x: branch - 16, y: 365, width: 88 });
  return {
    ...opening,
    end,
    platforms,
    hazards: bridge.hazards,
    water: bridge.water,
    checkpoints: [...opening.checkpoints, { x: 4167, y: summit, after: 2 }, { x: bridge.water!.right + 12, y: summit, after: 2 }],
    gates: opening.gates.map((gate, i) => ({ ...gate, key: [
      { x: ledge + 51, y: height - 27 }, { x: 1640, y: 229 }, { x: 3064, y: 140 },
    ][i] })),
    gems: [...opening.gems.map(gem => gem.x > 3630 ? { ...gem, x: end - 256, y: gem.y } : gem), { x: branch + 28, y: 333, drift: { x: 24, y: 13, phase: pick(9) } }],
  };
}

function makeMath(pick: (size: number) => number) {
  const a = 3 + pick(7);
  const b = 2 + pick(5);
  const problems = [
    { question: a + ' + ' + b, result: a + b },
    { question: (a + b + 2) + ' − ' + b, result: a + 2 },
    { question: a + ' × ' + b, result: a * b },
    { question: (a * b) + ' ÷ ' + b, result: a },
    { question: '(' + a + ' + ' + b + ') × 2', result: (a + b) * 2 },
  ];
  const { question, result } = problems[pick(problems.length)];
  const answer = pick(3);
  const choices = [result - 1 - pick(2), result + 1 + pick(3)];
  choices.splice(answer, 0, result);
  return { question, choices, answer };
}

function gardenFor(seed: number, stage: number, pick: (size: number) => number): Route {
  const blueprint = blueprintFor(stage, salt => randomFor(seed, salt));
  const kind = blueprint.puzzle;
  const start = opening.end + extension + (stage - 1) * length;
  const rise = 70;
  const elevation = opening.gates.at(-1)!.y - 385 - stage * rise;
  const point = (x: number, y: number) => ({ x: start + x + (x >= 768 ? extension : 0), y: y + elevation });
  const road: Platform[] = blueprint.road.map(([x, y, width]) => ({ ...point(x, y), width }));
  road[0].y = point(0, 385 + rise).y;
  const garden = road[road.length - 1];
  const bridge = hazardRoad(start + 800, garden.y, pick, stage % 3 === 0 || stage % 5 === 1);
  garden.width = start + 840 - garden.x;
  const ledge = 845 + pick(34);
  const shift = pick(29) - 14;
  const sites = kind === 'plates' ? [point(ledge + 42, 301), point(1050, 385)] :
    kind === 'conduit' ? [point(860 + shift, 363), point(1050 + shift, 363)] :
    kind === 'bells' ? [point(872 + shift, 270), point(1048 + shift, 270)] :
    kind === 'blooms' ? [point(803, 266), point(946 + shift, 303), point(1052, 253)] :
    kind === 'math' ? [point(855, 385), point(958, 385), point(1061, 385)] : [];
  const spring = road[0].width - 86;
  road[0].spring = start + spring;
  const keyShelves = [
    { ...point(770, 302), width: 78 }, { ...point(957, 286), width: 74 }, { ...point(1056, 317), width: 82 },
  ];
  const hidden = keyShelves[pick(keyShelves.length)];
  const arenaKinds: BossKind[] = ['charger', 'storm', 'quake'];
  const arena = kind === 'arena' ? {
    left: point(802, 385).x, right: point(1250, 385).x, y: garden.y,
    kind: stage % 30 === 0 ? 'titan' : arenaKinds[(Math.floor(stage / 10) - 1 + seed % 3) % 3],
  } : undefined;
  const keyIsland = road[1 + pick(road.length - 2)];
  const key = arena ? { x: keyIsland.x + keyIsland.width * 0.55, y: keyIsland.y - 26 } :
    { x: hidden.x + 22 + pick(29), y: hidden.y - 27 };
  const bank = start + 1368;
  const shore = bridge.water ? [
    { x: bank, y: garden.y, width: bridge.water.left - bank },
    { x: bridge.water.right, y: garden.y, width: start + length - bridge.water.right },
  ] : [{ x: bank, y: garden.y, width: start + length - bank }];
  const route: Route = {
    name: blueprint.name, palette: (stage - 1) % 4, start, end: start + length,
    platforms: [...road, ...bridge.platforms, ...shore, { ...point(spring - 41, 272), width: 82 }],
    hazards: bridge.hazards,
    water: bridge.water,
    gates: [{ ...point(arena ? 1250 : 1170, 385), kind, targets: sites, wisps: kind === 'wisps' ? [0, 1] : [], key,
      math: kind === 'math' ? makeMath(pick) : undefined }],
    checkpoints: [
      { x: start + 26, y: road[0].y, after: -1 },
      { x: start + 1376, y: garden.y, after: -1 },
      ...(bridge.water ? [{ x: bridge.water.right + 12, y: garden.y, after: -1 }] : []),
      { ...point(1232, 385), after: 0 },
    ],
    gems: [{ x: road[1].x + road[1].width / 2, y: road[1].y - 36 }, point(1322, 350),
      { ...point(spring, 234), drift: { x: 38, y: 16, phase: pick(12) } }],
    wisps: kind === 'wisps' ? [
      { ...point(850 + shift, 385), min: point(800, 385).x + 22, max: point(976, 385).x },
      { ...point(1050 - shift, 385), min: point(970, 385).x, max: point(1132, 385).x },
    ] : [],
    arena,
  };
  if (!arena) route.platforms.push(...keyShelves);
  if (kind === 'plates') route.platforms.push({ ...point(ledge, 301), width: 105 });
  return route;
}
