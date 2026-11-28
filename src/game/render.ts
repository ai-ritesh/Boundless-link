import { BELL_WINDOW, CHAIN_SLACK, CONDUIT_CHARGE_TICKS, CRUMBLE_DELAY, PLATE_RADIUS, SOLO_CALM_RADIUS, WISP_LINK_DISTANCE, bossAttack, crumbleAge, newRun, routesAround } from './expedition';
import { bossNames, gateNames, gemPosition, sharksAt, swingAt, titanRunes } from './trail';
import type { Route } from './trail';
import type { PlayerIndex, Run } from './expedition';

export type View = { x: number; y: number; scale: number; ready: boolean; elapsed: number; compact: boolean };
const palettes = [
  ['#245464', '#74b1a7', '#ffe2a4', '#437982', '#294f59', '#a8d484', '#507763'],
  ['#40334e', '#b97a66', '#ffd193', '#7e5b61', '#503a50', '#e6a063', '#875d60'],
  ['#33455e', '#86acbf', '#e8f3fa', '#698da4', '#455f77', '#d8eff0', '#7395ab'],
  ['#34435b', '#ad91a6', '#ffdeb7', '#77718a', '#45546d', '#9cc9a6', '#697b91'],
];
const colors = ['#ffc477', '#8cf3e8'];
const darkColors = ['#a95941', '#347985'];
const noise = (n: number) => ((Math.sin(n * 127.1 + 9.2) * 43758.5453) % 1 + 1) % 1;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
type Context = CanvasRenderingContext2D;

function shape(c: Context, points: number[][], color: string) {
  c.fillStyle = color;
  c.beginPath();
  for (const [i, [x, y]] of points.entries()) i ? c.lineTo(x, y) : c.moveTo(x, y);
  c.closePath();
  c.fill();
}

function rounded(c: Context, x: number, y: number, w: number, h: number, r: number, color: string) {
  c.fillStyle = color;
  c.beginPath();
  const radius = Math.min(r, w / 2, h / 2);
  c.moveTo(x + radius, y);
  c.arcTo(x + w, y, x + w, y + h, radius);
  c.arcTo(x + w, y + h, x, y + h, radius);
  c.arcTo(x, y + h, x, y, radius);
  c.arcTo(x, y, x + w, y, radius);
  c.closePath();
  c.fill();
}

function disc(c: Context, x: number, y: number, r: number, color: string) {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}

function heart(c: Context, x: number, y: number, size: number, color: string) {
  c.save();
  c.translate(x, y);
  c.scale(size, size);
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(0, -0.28);
  c.bezierCurveTo(-0.65, -1, -1.22, -0.14, 0, 0.76);
  c.bezierCurveTo(1.22, -0.14, 0.65, -1, 0, -0.28);
  c.fill();
  c.restore();
}

function flower(c: Context, x: number, y: number, radius: number, petal: string, center: string, time: number) {
  for (let i = 0; i < 6; i++) {
    const angle = i * Math.PI / 3 + time;
    disc(c, x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, radius * 0.62, petal);
  }
  disc(c, x, y, radius * 0.62, center);
}

function stroke(c: Context, color: string, width: number, points: number[][]) {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.beginPath();
  for (const [i, [x, y]] of points.entries()) i ? c.lineTo(x, y) : c.moveTo(x, y);
  c.stroke();
}

function backdrop(c: Context, w: number, h: number, x: number, zone: number, t: number, compact: boolean) {
  const [top, middle, sun, far, near] = palettes[zone];
  const sky = c.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, top);
  sky.addColorStop(0.78, middle);
  sky.addColorStop(1, sun);
  c.fillStyle = sky;
  c.fillRect(0, 0, w, h);
  const sunX = w * (0.69 - Math.sin(x * 0.00055) * 0.12);
  const sunY = h * 0.33;
  const aura = c.createRadialGradient(sunX, sunY, 10, sunX, sunY, h * 0.36);
  aura.addColorStop(0, sun + '8a');
  aura.addColorStop(1, sun + '00');
  c.fillStyle = aura;
  c.fillRect(0, 0, w, h);
  disc(c, sunX, sunY, h * 0.122, sun + 'd8');
  for (let i = 0; i < (compact ? 16 : 35); i++) {
    const px = (noise(i + 57) * w + t * (0.4 + noise(i) * 1.5)) % w;
    disc(c, px, noise(i + 230) * h * 0.74, 0.6 + noise(i + 4) * 1.25, '#feeac47a');
  }
  for (let layer = 0; layer < 3; layer++) {
    const offset = x * (0.09 + layer * 0.09);
    const segment = 166 + layer * 105;
    const first = Math.floor(offset / segment) - 1;
    const points = [[0, h]];
    for (let i = first; i < first + Math.ceil(w / segment) + 4; i++) {
      const px = i * segment - offset;
      const base = h * (0.62 + layer * 0.09);
      const peak = base - h * (0.12 + noise(i + 55 * layer) * 0.30);
      points.push([px, base + h * (noise(i + 4) - 0.5) * 0.18], [px + segment * 0.41, peak], [px + segment * 0.57, peak + h * 0.10]);
    }
    points.push([w, h]);
    shape(c, points, layer === 0 ? far : layer === 1 ? near + 'b8' : near);
  }
  for (let i = 0; i < (compact ? 0 : 6); i++) {
    const px = ((noise(i + 82) * (w + 420) - x * 0.05 + t * 3) % (w + 420) + w + 420) % (w + 420) - 270;
    const py = h * (0.39 + 0.47 * noise(i + 114));
    const fog = c.createRadialGradient(px + 145, py, 2, px + 145, py, 145);
    fog.addColorStop(0, sun + '26');
    fog.addColorStop(1, sun + '00');
    c.save();
    c.translate(0, py);
    c.scale(1, 0.12);
    c.translate(0, -py);
    c.fillStyle = fog;
    c.fillRect(px, py - 145, 290, 290);
    c.restore();
  }
}

function tree(c: Context, x: number, y: number, height: number, n: number, tint: string) {
  c.save();
  c.translate(x, y);
  const bend = (noise(n) - 0.5) * height * 0.32;
  stroke(c, tint, Math.max(3, height * 0.072), [[0, 0], [bend * 0.3, -height * 0.56], [bend, -height]]);
  for (let i = 0; i < 6; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const dy = -height * (0.2 + i * 0.11);
    const reach = height * (0.42 - i * 0.05);
    shape(c, [[bend * 0.45, dy + 8], [bend + side * reach, dy - height * 0.24], [bend + side * reach * 0.41, dy - height * 0.11], [bend * 0.6, dy - height * 0.27]], tint);
  }
  c.restore();
}

function terrain(c: Context, route: Route, left: number, w: number, t: number, run?: Run) {
  for (const p of route.platforms) {
    if (p.x + p.width < left - 90 || p.x > left + w + 90) continue;
    const age = run ? crumbleAge(run, p) : -1;
    const falling = Math.max(0, age - CRUMBLE_DELAY);
    if (falling > 52) continue;
    const zone = route.start ? route.palette : p.x < 1100 ? 0 : p.x < 2500 ? 1 : 2;
    const [, , , face, shadow, moss, light] = palettes[zone];
    const deep = p.width > 500;
    const depth = deep ? 480 : 96;
    const { width } = p;
    const x = p.x + (age >= 0 && !falling ? Math.sin(age * 2) * 2 : 0);
    const y = p.y + falling * falling * 0.27;
    for (let n = 0; n < width / 70; n++) {
      const px = x + 16 + n * 70 + noise(x + n) * 22;
      if (px > x + width - 10 || px < left - 90 || px > left + w + 90) continue;
      if (zone === 0) tree(c, px, y + 5, 28 + noise(px) * (deep ? 150 : 32), px, '#1c3839a0');
      if (deep && n % 3 === 1 && zone > 0) {
        const height = 55 + noise(px) * 160;
        shape(c, [[px - 18, y], [px - 7, y - height], [px + 9, y - height - 14], [px + 19, y - height + 2], [px + 24, y]], shadow + 'b4');
        stroke(c, light, 2, [[px + 9, y - height + 5], [px + 14, y - 14]]);
      }
    }
    shape(c, [[x, y + 3], [x + width, y + 3], [x + width - 14, y + 43], [x + width * 0.72, y + depth * 0.8], [x + width * 0.38, y + depth], [x + 12, y + depth * 0.57]], shadow);
    shape(c, [[x, y + 4], [x + width, y + 4], [x + width - 25, y + 37], [x + width * 0.76, y + 57], [x + width * 0.5, y + 46], [x + width * 0.24, y + 35], [x + 8, y + 41]], face);
    for (let n = Math.max(0, Math.floor((left - x - 80) / 42)) * 42 + 16; n < width - 10 && x + n < left + w + 50; n += 42) {
      const f = noise(x + n);
      shape(c, [[x + n, y + 13], [x + n + 15, y + 5], [x + n + 32, y + 20 + 11 * f], [x + n + 11, y + 38]], light + '77');
      if (zone === 1 && f > 0.7) stroke(c, '#ffa16d66', 2, [[x + n, y + 27], [x + n - 3, y + 38], [x + n + 7, y + 53]]);
    }
    shape(c, [[x, y + 1], [x + 14, y - 10], [x + width + 13, y - 10], [x + width, y + 1]], moss);
    rounded(c, x, y, width, 6, 2, p.crumble === undefined ? moss : '#c38968');
    if (p.crumble !== undefined) {
      const crack = age >= 0 ? '#ffca91' : '#3c293b';
      for (const offset of [18, 52, 83]) {
        stroke(c, crack, age >= 0 ? 3 : 2, [[x + offset, y - 4], [x + offset + 8, y + 8], [x + offset + 2, y + 15], [x + offset + 12, y + 29]]);
      }
    }
    for (let n = 12; n < width - 8; n += 19) {
      if (noise(x + n) < 0.54) continue;
      shape(c, [[x + n - 5, y + 2], [x + n - 6, y - 7], [x + n, y - 2], [x + n + 4, y - 11], [x + n + 6, y + 3]], moss);
      if (noise(n) > 0.78) {
        const fx = x + n + Math.sin(t * 2 + n) * 2;
        const fy = y - 12;
        for (let petal = 0; petal < 5; petal++) {
          const angle = petal * Math.PI * 0.4;
          disc(c, fx + Math.cos(angle) * 3, fy + Math.sin(angle) * 3, 1.8, zone === 0 ? '#ffd4b3' : '#f4c5ec');
        }
        disc(c, fx, fy, 1.6, '#ffe28c');
      }
    }
  }
  for (const { spring, y } of route.platforms) {
    if (spring === undefined || spring < left - 54 || spring > left + w + 54) continue;
    const sway = Math.sin(t * 4 + spring) * 3;
    rounded(c, spring - 25, y - 6, 50, 8, 4, '#8e5e9c');
    stroke(c, '#b5e0a5', 3, [[spring, y], [spring - 3, y - 11], [spring + sway, y - 19]]);
    flower(c, spring + sway, y - 20, 11, '#ed99ca', '#fff3ad', t * 1.2);
    for (let i = 0; i < 3; i++) {
      disc(c, spring + Math.sin(t * 2 + i) * 16, y - 35 - (t * 20 + i * 13) % 42, 2, '#ffe297a0');
    }
  }
}

function roadHazards(c: Context, route: Route, tick: number) {
  for (const hazard of route.hazards ?? []) {
    const swing = swingAt(hazard, tick);
    const { x, y } = swing;
    c.save();
    c.setLineDash([4, 9]);
    c.strokeStyle = '#ffdb9c52';
    c.lineWidth = 2;
    c.beginPath();
    c.arc(hazard.x, swing.pivot, 174, Math.PI / 2 - 1.05, Math.PI / 2 + 1.05);
    c.stroke();
    c.restore();
    stroke(c, '#384152', 15, [[hazard.x, swing.pivot], [x, y]]);
    stroke(c, '#c6ab91', 4, [[hazard.x, swing.pivot], [x, y]]);
    disc(c, hazard.x, swing.pivot, 13, '#cd9c72');
    disc(c, hazard.x, swing.pivot, 6, '#304052');
    if (hazard.kind === 'fire') {
      disc(c, x, y, 48, '#ff864a45');
      for (let i = 0; i < 7; i++) {
        const angle = i * Math.PI * 2 / 7 + tick / 12;
        const radius = 33 + Math.sin(i + tick / 6) * 10;
        shape(c, [[x,y],[x + Math.cos(angle) * radius, y + Math.sin(angle) * radius],
          [x + Math.cos(angle + 0.65) * 30,y + Math.sin(angle + 0.65) * 30]], i % 2 ? '#ffc463' : '#f8834b');
      }
      disc(c, x, y, 17, '#fff1ab');
    } else {
      c.save();
      c.translate(x, y);
      c.rotate(-swing.angle);
      shape(c, [[-34,-21],[34,-21],[27,15],[0,31],[-27,15]], '#e2ecf1');
      shape(c, [[-34,-21],[0,-18],[0,31],[-27,15]], '#7796a8');
      stroke(c, '#fff6df', 2, [[-25,15],[0,31],[25,14]]);
      c.restore();
      for (let i = 0; i < 5; i++) {
        const gust = ((tick * Math.sign(swing.wind) * 3 + i * 29) % 150 + 150) % 150 - 75;
        stroke(c, '#dcfaff86', 2, [[x+gust-24,y+i*12-32],[x+gust,y+i*12-36],[x+gust+18,y+i*12-33]]);
      }
    }
  }
}

function waterArt(c: Context, route: Route, tick: number) {
  const water = route.water;
  if (!water) return;
  const { left, right, y } = water;
  const deep = c.createLinearGradient(0, y, 0, y + 190);
  deep.addColorStop(0, '#43a6aaab');
  deep.addColorStop(1, '#14455d');
  c.fillStyle = deep;
  c.fillRect(left, y, right - left, 190);
  const surface = [];
  for (let x = left; x < right + 1; x += 7) surface.push([x, y + Math.sin(x / 12 + tick / 10) * 3]);
  stroke(c, '#b9fff0', 3, surface);
  c.save();
  c.beginPath();
  c.rect(left, y, right - left, 190);
  c.clip();
  for (const shark of sharksAt(water, tick)) {
    if (shark.warning) {
      c.save();
      c.setLineDash([15, 12]);
      stroke(c, '#ffdb8790', 3, [[left, shark.y], [right, shark.y]]);
      c.restore();
      for (let x = left + 37; x < right; x += 76) {
        shape(c, [[x - 6 * shark.facing, shark.y - 5], [x + 7 * shark.facing, shark.y], [x - 6 * shark.facing, shark.y + 5]], '#ffdb87ad');
      }
      continue;
    }
    if (!shark.attack) continue;
    c.save();
    c.translate(shark.x, shark.y);
    c.scale(shark.facing, 1);
    for (let i = 0; i < 3; i++) stroke(c, '#9ae4e580', 2, [[-58 - i * 7, -9 + i * 8], [-89 - i * 9, -9 + i * 8]]);
    shape(c, [[-29,0],[-41,-13],[-43,12],[-26,7],[11,10],[31,2],[18,-10],[0,-12],[-9,-22],[-15,-10]], '#304d65');
    shape(c, [[-18,5],[21,3],[31,2],[11,10]], '#b9dae0');
    disc(c, 16, -4, 2.4, '#ffe5ae');
    c.restore();
  }
  c.restore();
}
function titanBackdrop(c: Context, w: number, h: number, run: Run, t: number) {
  const boss = run.boss!;
  c.fillStyle = '#151026af';
  c.fillRect(0, 0, w, h);
  c.save();
  c.translate(w / 2, h * 0.46);
  c.scale(w / 790, h / 530);
  const pulse = 0.5 + Math.sin(t * 3) * 0.5;
  disc(c, 0, -42, 225, '#c45e7735');
  shape(c, [[-410,265],[-368,99],[-266,32],[-200,78],[0,113],[200,78],[266,32],[368,99],[410,265]], '#332841');
  shape(c, [[-215,-64],[-282,-179],[-228,-144],[-169,-112],[-120,-100]], '#a77572');
  shape(c, [[215,-64],[282,-179],[228,-144],[169,-112],[120,-100]], '#a77572');
  shape(c, [[-187,-119],[-104,-148],[0,-164],[104,-148],[187,-119],[209,-37],[176,87],[99,134],[-99,134],[-176,87],[-209,-37]], '#635071');
  shape(c, [[-181,-86],[-100,-116],[0,-134],[100,-116],[181,-86],[146,7],[97,39],[-97,39],[-146,7]], '#8a6378');
  shape(c, [[-148,-62],[-53,-40],[-27,-12],[-133,-20]], '#201b36');
  shape(c, [[148,-62],[53,-40],[27,-12],[133,-20]], '#201b36');
  const light = boss.phase === 'recover' ? '#aaf5f1' : '#ffac83';
  for (const side of [-1, 1]) {
    disc(c, side * 95, -33, 27 + pulse * 10, light + '58');
    stroke(c, light, 10, [[side * 127,-42],[side * 68,-23]]);
  }
  shape(c, [[-64,74],[-25,55],[25,55],[64,74],[32,98],[-32,98]], '#3b2c4d');
  shape(c, [[0,-114],[20,-87],[0,-59],[-20,-87]], light);
  c.restore();
}

function player(c: Context, x: number, y: number, id: PlayerIndex, facing: number, gait: number, time: number, braced = false, grounded = true, swimming = false) {
  const glow = colors[id];
  c.save();
  c.translate(x, swimming ? y - 14 : y);
  c.scale(facing * 0.87, 0.87);
  if (swimming) {
    c.translate(-20, 0);
    for (let i = 0; i < 3; i++) {
      const rise = (time * 14 + i * 7) % 20;
      disc(c, -9 - i * 7, 5 - rise, 2 + i * 0.6, '#adf9eaa8');
    }
    c.rotate(Math.PI / 2);
  }
  if (braced) {
    c.strokeStyle = glow + '97';
    c.lineWidth = 2;
    c.beginPath();
    c.arc(0, -18, 27, -Math.PI, 0);
    c.stroke();
  }
  const step = grounded ? Math.sin(gait) * Math.min(1, Math.abs(gait)) * 5 : 4;
  rounded(c, -10 + step, -9, 8, 9, 3, '#18252e');
  rounded(c, 2 - step, -9, 8, 9, 3, '#243541');
  const scarf = id ? '#c7aef4' : '#ffac9a';
  const flick = Math.sin(time * 8) * 3 + step;
  shape(c, [[-6, -26], [-18, -27 + flick], [-27, -24 + flick], [-22, -19 + flick], [-8, -20]], scarf);
  rounded(c, -11, -25, 22, 19, 7, darkColors[id]);
  rounded(c, -6, -23, 13, 15, 5, glow);
  rounded(c, 5, -21, 10, 7, 3, darkColors[id]);
  rounded(c, -12, -42, 27, 19, 7, glow);
  rounded(c, -3, -37, 18, 10, 4, '#22353d');
  const blink = (time + id * 2.1) % 4.7 > 4.56;
  rounded(c, 6, -34, 4, blink ? 1.4 : 4, 1.5, '#fff5d7');
  disc(c, 2, -30, 1.4, '#ffa5a9');
  disc(c, -7, -37, 2.4, '#fff4d7');
  c.restore();
}

function chain(c: Context, a: { x: number; y: number }, b: { x: number; y: number }, t: number) {
  const distance = Math.hypot(a.x - b.x, a.y - b.y);
  const stretched = distance >= CHAIN_SLACK;
  const color = distance >= WISP_LINK_DISTANCE ? '#ffe6a2' : '#f4c080';
  const sag = Math.max(0, 22 * (1 - distance / CHAIN_SLACK));
  const links = Math.max(3, Math.round(distance / 10));
  for (let i = 0; i <= links; i++) {
    const p = i / links;
    const x = mix(a.x, b.x, p);
    const y = mix(a.y, b.y, p) - 22 + 4 * p * (1 - p) * sag;
    c.save();
    c.translate(x, y);
    c.rotate(Math.atan2(b.y - a.y + (4 - 8 * p) * sag, b.x - a.x));
    c.strokeStyle = i % 2 ? '#ffdfac' : color;
    c.lineWidth = 1.8;
    if (stretched) {
      c.shadowColor = '#ffc174';
      c.shadowBlur = 8 + 4 * Math.sin(t * 8 + i * 0.5);
    }
    c.beginPath();
    c.ellipse(0, 0, 6, i % 2 ? 2 : 3.6, 0, 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }
}

function tallGate(c: Context, x: number, y: number, label: string, opened: boolean, time: number) {
  const height = 249;
  const metal = opened ? '#a6d4a0' : '#daa375';
  rounded(c, x - 56, y - height - 18, 112, 30, 7, '#29374a');
  rounded(c, x - 53, y - height - 9, 106, 7, 3, metal);
  for (const side of [-1, 1]) {
    const px = x + side * 43;
    rounded(c, px - 12, y - height, 24, height, 5, '#273747');
    rounded(c, px - 7, y - height, 5, height, 2, metal);
    for (let row = 0; row < 5; row++) disc(c, px + 4, y - 18 - row * 51, 4, metal);
  }
  if (!opened) {
    rounded(c, x - 31, y - height, 62, height, 4, '#b96c5742');
    for (let bar = -24; bar <= 24; bar += 12) stroke(c, '#ecbb8e93', 3, [[x + bar, y - height], [x + bar, y]]);
    for (let row = 0; row < 4; row++) {
      const py = y - (time * 31 + row * 62) % height;
      stroke(c, '#ffd09c79', 2, [[x - 31, py], [x + 31, py]]);
    }
    rounded(c, x - 14, y - 133, 28, 30, 5, '#e9b67b');
    disc(c, x, y - 121, 4, '#442e43');
    stroke(c, '#442e43', 3, [[x, y - 121], [x, y - 114]]);
  }
  rounded(c, x - 75, y - height - 34, 150, 24, 6, '#182a34');
  c.font = '800 12px system-ui';
  c.textAlign = 'center';
  c.fillStyle = opened ? '#b6eb9e' : '#ffdcaa';
  c.fillText(label, x, y - height - 18);
}

function arenaArt(c: Context, route: Route, run: Run, time: number) {
  const arena = route.arena;
  const boss = run.boss;
  if (!arena || !boss) return;
  const { left, right, y, kind } = arena;
  const titan = kind === 'titan';
  const attack = bossAttack(arena, boss);
  const surge = run.reaction?.kind === 'power' && run.reaction.until > run.tick + 120;
  const locked = boss.hp > 0 && (!run.keys[0] || boss.phase !== 'idle');
  tallGate(c, left, y, locked ? 'ARENA ENTRY' : 'ARENA OPEN', !locked, time);
  if (!boss.hp && !surge) return;
  stroke(c, '#cab0a9ba', 5, [[left + 43, y - 246], [right - 43, y - 246]]);
  const danger = boss.phase === 'windup' || boss.phase === 'attack';
  if (danger) {
    const bright = boss.phase === 'attack';
    const glow = bright ? '#ffba76' : '#ff887a';
    if (attack === 'storm') {
      const width = titan ? 116 : 90;
      rounded(c, boss.target - width / 2, y - (bright ? 260 : 10), width, bright ? 259 : 10, 6, glow + (bright ? '8c' : 'a8'));
    } else if (titan && attack === 'charger' && bright) {
      const wave = left + boss.elapsed * 13;
      shape(c, [[wave - 44,y],[wave - 29,y - 45],[wave - 9,y - 71],[wave + 21,y - 30],[wave + 44,y]], '#ff9672c8');
    } else if (attack === 'quake' && bright) {
      for (const sign of [-1, 1]) {
        const wave = boss.x + sign * boss.elapsed * 9;
        if (wave > left && wave < right) disc(c, wave, y - 10, 24, glow + 'af');
      }
    } else {
      const edge = titan || attack === 'quake' ? right - 25 : boss.direction < 0 ? left + 25 : right - 25;
      stroke(c, glow + 'b0', 9, [[titan || attack === 'quake' ? left + 25 : boss.x, y - 5], [edge, y - 5]]);
    }
  }
  if (titan) {
    const runes = titanRunes(arena);
    runes.forEach((x, i) => {
      const color = boss.runes[i] && boss.phase === 'recover' ? '#e5fff7' : '#80c4dc';
      shape(c, [[x - 38,y],[x - 28,y - 8],[x + 32,y - 8],[x + 39,y]], color);
      if (boss.phase === 'recover') disc(c, x, y - 25, boss.runes[i] ? 17 : 9, color + 'a9');
    });
    if (surge) {
      for (const x of runes) {
        stroke(c, '#80eff49e', 25, [[x,y - 18],[boss.x,y - 229]]);
        stroke(c, '#f0fff6', 8, [[x,y - 18],[boss.x,y - 229]]);
      }
      disc(c, boss.x, y - 229, 38, '#e5fff38a');
    }
    return;
  }
  const x = boss.x;
  const ground = y - (kind === 'storm' ? 52 + Math.sin(time * 5) * 9 : 46);
  const skin = kind === 'charger' ? '#ec977f' : kind === 'storm' ? '#bcaaef' : '#a7c2a4';
  disc(c, x, ground, 56, skin + '45');
  rounded(c, x - 34, ground - 30, 68, 62, kind === 'quake' ? 11 : 26, skin);
  for (const side of [-1, 1]) {
    const cheek = x + side * 27;
    shape(c, [[cheek - 11, ground - 17], [cheek, ground - (kind === 'storm' ? 47 : 38)], [cheek + 12, ground - 18]], skin);
    disc(c, x + side * 12, ground - 5, 5, '#333044');
    disc(c, cheek, ground + 5, 5, '#ffb3ac');
  }
  disc(c, x, ground + 10, 5, '#533a51');
  c.font = '800 14px system-ui';
  c.textAlign = 'center';
  c.fillStyle = danger ? '#ffe3ae' : '#f9e9fa';
  c.fillText(boss.phase === 'recover' ? 'LANTERN STRIKE!' : bossNames[kind], x, ground - 64);
  rounded(c, x - 39, ground - 56, 78, 7, 3, '#273141');
  rounded(c, x - 39, ground - 56, 78 * boss.hp / boss.maxHp, 7, 3, '#f5a386');
}

function landmarks(c: Context, route: Route, index: number, run: Run, t: number) {
  const current = run.stage === index;
  const passed = run.stage > index;
  route.gates.forEach(({ x, y, kind, targets, key, math }, i) => {
    const opened = passed || (current && run.gates[i]);
    targets.forEach((target, targetIndex) => {
      const { x: tx, y: ty } = target;
      if (math) {
        rounded(c, tx - 30, ty - 13, 60, 13, 4, '#d09974');
        rounded(c, tx - 23, ty - 47, 46, 31, 6, '#26354a');
        c.font = '800 21px system-ui';
        c.textAlign = 'center';
        c.fillStyle = '#fff0bd';
        c.fillText(String(math.choices[targetIndex]), tx, ty - 25);
      }
      if (kind === 'plates') {
        const pressed = current && i === run.gates.indexOf(false) && run.occupied[targetIndex];
        const color = opened || pressed ? '#affa9b' : '#f7bf75';
        rounded(c, tx - PLATE_RADIUS, ty - 8, PLATE_RADIUS * 2, 9, 4, '#182c35');
        rounded(c, tx - PLATE_RADIUS + 2, ty - 8, PLATE_RADIUS * 2 - 4, 4, 2, color);
        shape(c, [[tx - 28, ty - 7], [tx - 10, ty - 47], [tx + 10, ty - 47], [tx + 28, ty - 7]], color + '38');
      }
      if (kind === 'conduit') {
        const occupied = current && i === run.gates.indexOf(false) && run.occupied[targetIndex];
        const color = opened ? '#baf2ab' : occupied ? '#ffe09e' : '#84dfd6';
        rounded(c, tx - PLATE_RADIUS, ty + 18, PLATE_RADIUS * 2, 4, 2, color + '90');
        rounded(c, tx - 15, ty - 14, 30, 36, 5, '#273542');
        disc(c, tx, ty, 11, color);
        disc(c, tx, ty, 5, '#233443');
        if (current && run.charge) rounded(c, tx - 20, ty - 25, 40 * run.charge / CONDUIT_CHARGE_TICKS, 3, 1, color);
      }
      if (kind === 'bells') {
        const ring = current ? run.bellRings[targetIndex] : null;
        const ringing = ring && ring.until > run.tick;
        const color = opened ? '#bcf5b8' : ringing ? '#fff0a2' : '#ffbf8b';
        stroke(c, '#9d7978', 3, [[tx, ty - 48], [tx, ty - 13]]);
        disc(c, tx, ty, ringing ? 26 : 18, color + '53');
        shape(c, [[tx - 17, ty + 9], [tx - 10, ty - 9], [tx, ty - 16], [tx + 10, ty - 9], [tx + 17, ty + 9]], color);
        disc(c, tx, ty + 10, 4, '#ab6c64');
        if (ringing && !opened && run.players.length === 2) rounded(c, tx - 18, ty - 29, 36 * (ring.until - run.tick) / BELL_WINDOW, 3, 1, color);
        stroke(c, color + 'ba', 2.5, [[tx - 8, ty + 102], [tx, ty + 94], [tx + 8, ty + 102]]);
      }
      if (kind === 'blooms') {
        const lit = opened || (current && run.blooms[targetIndex]);
        const sway = Math.sin(t * 3 + targetIndex) * 4;
        const glow = lit ? '#ffe89f' : '#e3b4fa';
        disc(c, tx, ty, 26 + sway, glow + '40');
        if (lit) flower(c, tx, ty + sway, 11, '#ffd0a7', '#fff5b7', t * 0.7);
        else {
          disc(c, tx, ty + sway, 10, '#c28bdf');
          disc(c, tx - 3, ty + sway - 3, 3, '#f1d6ff');
          stroke(c, '#a9ddb1', 2.5, [[tx - 8, ty + sway + 12], [tx, ty + sway + 16], [tx + 8, ty + sway + 12]]);
        }
      }
    });
    tallGate(c, x, y, opened ? 'GATE OPEN' : gateNames[kind].toUpperCase(), opened, t);
    if (math) {
      const board = targets[1].x;
      rounded(c, board - 100, y - 142, 200, 44, 7, '#293748');
      c.font = '800 22px system-ui';
      c.textAlign = 'center';
      c.fillStyle = '#ffe3a5';
      c.fillText(math.question + ' = ?', board, y - 114);
    }
    if (key && !passed && !(current && run.keys[i])) {
      const distance = Math.min(...run.players.map(p => Math.hypot(p.x - key.x, p.y - 23 - key.y)));
      if (distance < 175) {
        disc(c, key.x, key.y, 3 + Math.abs(Math.sin(t * 5)) * 4, '#ffe1a8');
        if (distance < 100) {
          disc(c, key.x, key.y, 17, '#ffe1a843');
          stroke(c, '#ffd788', 4, [[key.x, key.y], [key.x + 13, key.y], [key.x + 13, key.y + 6]]);
          c.strokeStyle = '#fff0bb';
          c.lineWidth = 3;
          c.beginPath();
          c.arc(key.x - 5, key.y, 6, 0, Math.PI * 2);
          c.stroke();
        }
      }
    }
  });
  if (current) arenaArt(c, route, run, t);
  route.checkpoints.forEach(({ x, y }, i) => {
    if (!i && index === 0) return;
    const active = passed || (current && run.checkpoint >= i);
    const glow = active ? '#aff3a1' : '#ffd299';
    rounded(c, x + 18, y - 61, 14, 61, 3, '#28373b');
    disc(c, x + 25, y - 59, 18, glow + '33');
    rounded(c, x + 15, y - 70, 20, 21, 6, glow);
    disc(c, x + 25, y - 60, 4, '#fffce0');
    if (active) {
      for (let n = 0; n < 7; n++) disc(c, x + 25 + (noise(n) - 0.5) * 70, y - 20 - (t * 18 + n * 12) % 105, 1.6, glow + 'c0');
    }
  });
  const x = route.end - 145;
  const y = route.gates[route.gates.length - 1].y;
  shape(c, [[x - 53, y], [x - 32, y - 129], [x, y - 186], [x + 32, y - 129], [x + 53, y]], '#223749');
  stroke(c, '#c4a38d', 4, [[x - 49, y], [x - 30, y - 129], [x, y - 185], [x + 30, y - 129], [x + 49, y]]);
  for (const r of [34, 24, 13]) disc(c, x, y - 122, r, r === 13 ? '#ffd88d' : '#ffcc8350');
  heart(c, x, y - 122, 11, '#a65862');
  for (let i = 0; i < 10; i++) {
    const px = x - 125 + i * 23;
    const py = y - 94 + Math.sin(i / 9 * Math.PI) * 20 + Math.sin(t * 4 + i) * 2;
    const flagColor = ['#ffafaf', '#ffd58a', '#a7e5cf', '#d9b8ef'][i % 4];
    shape(c, [[px - 7, py], [px + 8, py + 1], [px, py + 14]], flagColor);
    if (i) stroke(c, '#f4d6ac', 1, [[px - 19, py - 4], [px - 7, py]]);
  }
  rounded(c, x - 49, y - 57, 98, 22, 6, '#20303f');
  c.font = '750 12px system-ui';
  c.textAlign = 'center';
  c.fillStyle = '#ffdcaa';
  c.fillText('MORE TRAIL', x, y - 42);
}

export function render(c: Context, w: number, h: number, run: Run, view: View, time: number, slot: PlayerIndex | null, names: (string | null)[], preview: boolean) {
  const [a, b] = run.players;
  const midpoint = (a.x + (b?.x ?? a.x)) / 2;
  const nearby = routesAround(run.seed, run.stage);
  const activeRoute = nearby.find(entry => entry.index === run.stage)!.route;
  const lastSurge = run.reaction?.kind === 'power' && run.reaction.until > run.tick + 120;
  const titan = activeRoute.arena?.kind === 'titan' && !preview && run.boss?.phase !== 'idle' && (!!run.boss?.hp || lastSurge);
  const closeView = view.compact && !preview && !titan;
  const teamHeight = Math.abs(a.y - (b?.y ?? a.y));
  const teamWidth = Math.abs(a.x - (b?.x ?? a.x));
  const targetScale = closeView
    ? Math.min(w / Math.max(390, teamWidth + 124), h / Math.max(325, teamHeight + 112), 1.25)
    : Math.min(w / (preview ? 680 : 660), h / 560, preview ? 1.65 : 1.25);
  const cameraBlend = 1 - Math.exp(-view.elapsed / (closeView ? 115 : 177));
  const scale = closeView && view.ready ? mix(view.scale, targetScale, cameraBlend) : targetScale;
  view.scale = scale;
  const vw = w / scale;
  const vh = h / scale;
  const trailingX = Math.min(a.x, b?.x ?? a.x);
  const targetX = titan ? run.boss!.x - vw / 2 : preview ? 475 - vw / 2
    : Math.max(-40, closeView ? Math.min(midpoint - vw * 0.38, trailingX - 45) : midpoint - vw * 0.38);
  const feet = (a.y + (b?.y ?? a.y)) / 2;
  const landing = nearby.flatMap(({route}) => route.platforms)
    .filter(p => midpoint + 185 > p.x && midpoint - 96 < p.x + p.width && p.y >= feet - 34 && p.y < feet + 320)
    .reduce((lowest, p) => Math.max(lowest, p.y), feet);
  const lowFeet = Math.max(a.y, b?.y ?? a.y);
  const highFeet = Math.min(a.y, b?.y ?? a.y);
  const targetY = titan ? activeRoute.arena!.y - vh * 0.73 : preview ? 565 - vh * 0.74
    : closeView ? Math.min(highFeet - 70, Math.max(lowFeet - vh + 34, Math.min(landing, lowFeet + 56) - vh * 0.74))
    : landing - vh * (h > w ? 0.60 : 0.66);
  view.x = view.ready ? mix(view.x, targetX, cameraBlend) : targetX;
  view.y = view.ready ? mix(view.y, targetY, cameraBlend) : targetY;
  view.ready = true;
  const visible = nearby.slice().reverse().find(({ route }) => midpoint >= route.start)?.route ?? nearby[0].route;
  const zone = visible.start ? visible.palette : midpoint < 1100 ? 0 : midpoint < 2500 ? 1 : 2;
  backdrop(c, w, h, view.x, zone, time, view.compact);
  if (titan) titanBackdrop(c, w, h, run, time);
  else if (zone === 1 || zone === 2) {
    for (let i = 0; i < (view.compact ? 22 : 47); i++) {
      const px = (noise(i + 951) * w + time * (8 + noise(i) * 18)) % w;
      const py = (noise(i + 117) * h + time * (16 + noise(i + 8) * 29)) % h;
      if (zone === 2) disc(c, px, py, 0.8 + noise(i) * 2, '#f5fbffae');
      else shape(c, [[px-4,py],[px,py-2],[px+4,py+1],[px,py+4]], i % 2 ? '#edaf7cad' : '#ffcc76ab');
    }
  }
  c.save();
  c.scale(scale, scale);
  c.translate(-view.x, -view.y);
  for (const { route, index } of nearby) terrain(c, route, view.x, vw, time, index === run.stage ? run : undefined);
  for (const { index, route } of nearby) {
    if (route.end < view.x || route.start > view.x + vw) continue;
    landmarks(c, route, index, run, time);
    roadHazards(c, route, run.tick);
    waterArt(c, route, run.tick);
    if (index < run.stage) continue;
    for (const [i, gem] of route.gems.entries()) {
      if (index === run.stage && run.gems[i]) continue;
      const point = gemPosition(gem, run.tick);
      const { x } = point;
      const y = point.y + (gem.drift ? 0 : Math.sin(time * 3 + i * 2) * 4);
      disc(c, x, y, 19, gem.drift ? '#ffe7a751' : '#8ff9ec35');
      if (gem.drift) {
        for (let trail = 1; trail <= 5; trail++) {
          const sparkle = gemPosition(gem, run.tick - trail * 3);
          disc(c, sparkle.x, sparkle.y, 3.8 - trail * 0.48, '#ffe6a08f');
        }
      }
      shape(c, [[x, y - 10], [x + 7, y], [x, y + 10], [x - 7, y]], gem.drift ? '#ffd782' : '#9ff6dc');
      shape(c, [[x, y - 10], [x + 2, y], [x - 7, y]], '#e4fff0');
    }
  }

  for (const wisp of run.wisps) {
    if (wisp.x < view.x - 45 || wisp.x > view.x + vw + 45) continue;
    const y = wisp.y - (wisp.active ? 24 : 46) + 4 * Math.sin(time * 6 + wisp.x);
    const alert = wisp.active && (wisp.tell > 0 || wisp.lunge > 0);
    const color = alert ? '#ffd08b' : wisp.active ? '#efb2df' : '#a9e9bd';
    disc(c, wisp.x, y, 26, color + '42');
    disc(c, wisp.x - 10, y - 10, 6, color);
    disc(c, wisp.x + 10, y - 10, 6, color);
    rounded(c, wisp.x - 17, y - 12, 34, 25, 12, color);
    disc(c, wisp.x - 9, y + 4, 2.7, '#f185aa');
    disc(c, wisp.x + 9, y + 4, 2.7, '#f185aa');
    disc(c, wisp.x - 5, y, 2.2, '#352939');
    disc(c, wisp.x + 5, y, 2.2, '#352939');
    if (!wisp.active) {
      stroke(c, '#305941', 1.3, [[wisp.x - 3, y + 4], [wisp.x, y + 6], [wisp.x + 3, y + 4]]);
      heart(c, wisp.x + 9, y - 24 + 3 * Math.sin(time * 4), 9, '#ffb5c9');
    } else if (wisp.tell) {
      c.font = '900 18px system-ui';
      c.textAlign = 'center';
      c.fillStyle = '#ffce92';
      c.fillText('!', wisp.x, y - 24);
    }
  }

  if (b) chain(c, a, b, time);
  else if (a.braced) {
    disc(c, a.x, a.y - 22, SOLO_CALM_RADIUS, '#ffe6a125');
    disc(c, a.x, a.y - 22, (0.5 + 0.5 * ((time * 1.6) % 1)) * SOLO_CALM_RADIUS, '#ffe6a133');
  }
  run.players.forEach((p, i) => {
    c.globalAlpha = run.invulnerable && Math.floor(run.tick / 5) % 2 ? 0.60 : 1;
    player(c, p.x, p.y, i as PlayerIndex, p.facing, Math.abs(p.vx) > 0.5 ? time * 16 : 0, time, p.braced, p.grounded, p.swimming);
    c.globalAlpha = 1;
    if (preview) return;
    const name = names[i] || (i === 0 ? 'Sol' : 'Luna');
    c.font = view.compact ? '700 10px system-ui' : '700 12px system-ui';
    c.textAlign = 'center';
    const width = c.measureText(name).width + 16;
    rounded(c, p.x - width / 2, p.y - 67, width, 17, 5, '#17232cda');
    c.fillStyle = colors[i];
    c.fillText(name, p.x, p.y - 54);
    if (i === slot) shape(c, [[p.x - 4, p.y - 48], [p.x + 4, p.y - 48], [p.x, p.y - 44]], colors[i]);
  });
  c.restore();
  const vignette = c.createLinearGradient(0, h * 0.73, 0, h);
  vignette.addColorStop(0, '#10202800');
  vignette.addColorStop(1, '#101b26b8');
  c.fillStyle = vignette;
  c.fillRect(0, h * 0.73, w, h * 0.27);
}

export function lobbyRun() {
  const run = newRun(0);
  Object.assign(run.players[0], { x: 395, y: 470 });
  Object.assign(run.players[1]!, { x: 525, y: 420, facing: -1 });
  return run;
}




