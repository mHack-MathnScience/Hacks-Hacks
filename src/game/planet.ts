import { fbm, mulberry32, valueNoise2D } from "./rng";

export const GRID_W = 72;
export const GRID_H = 36;
export const CELL_COUNT = GRID_W * GRID_H;

export type ToolId = "inspect" | "raise" | "lower" | "heat" | "cool" | "seed" | "found";
export type LayerId = "world" | "heat" | "life" | "people";
export type BiomeId =
  | "ocean"
  | "ice"
  | "tundra"
  | "taiga"
  | "grass"
  | "forest"
  | "rainforest"
  | "desert"
  | "savanna"
  | "mountain"
  | "city";

export type GoalId =
  | "shape"
  | "oceans"
  | "life"
  | "oxygen"
  | "wild"
  | "people"
  | "keep";

export type PlanetStats = {
  yearMya: number;
  tempC: number;
  co2: number;
  o2: number;
  sea: number;
  ice: number;
  land: number;
  life: number;
  biodiversity: number;
  people: number;
  habitability: number;
};

export type Planet = {
  seed: number;
  tick: number;
  yearMya: number;
  elev: Float32Array;
  temp: Float32Array;
  moist: Float32Array;
  ice: Float32Array;
  flora: Float32Array;
  fauna: Float32Array;
  civ: Float32Array;
  heatBias: Float32Array;
  co2: number;
  o2: number;
  sea: number;
  water: number;
  log: string[];
  goalsDone: GoalId[];
  won: boolean;
  lost: boolean;
  loseReason: string;
  keepStart: number | null;
};

export type SaveBlob = {
  version: 1;
  seed: number;
  tick: number;
  yearMya: number;
  elev: number[];
  temp: number[];
  moist: number[];
  ice: number[];
  flora: number[];
  fauna: number[];
  civ: number[];
  heatBias: number[];
  co2: number;
  o2: number;
  sea: number;
  water: number;
  log: string[];
  goalsDone: GoalId[];
  won: boolean;
  lost: boolean;
  loseReason: string;
  keepStart: number | null;
};

export const TOOLS: { id: ToolId; label: string; hint: string }[] = [
  { id: "inspect", label: "Look", hint: "Tap a place to read it." },
  { id: "raise", label: "Raise", hint: "Lift land out of the sea." },
  { id: "lower", label: "Lower", hint: "Sink land and open basins." },
  { id: "heat", label: "Heat", hint: "Warm a region. Ice retreats." },
  { id: "cool", label: "Cool", hint: "Chill a region. Ice can grow." },
  { id: "seed", label: "Seed", hint: "Start life on wet, mild land or sea." },
  { id: "found", label: "Found", hint: "Settle a living coast or valley." },
];

export const GOALS: { id: GoalId; title: string; detail: string }[] = [
  { id: "shape", title: "Shape the crust", detail: "Raise or lower land so continents stand out." },
  { id: "oceans", title: "Open the oceans", detail: "Keep a mild world with liquid seas." },
  { id: "life", title: "Wake life", detail: "Seed living cells and let them spread." },
  { id: "oxygen", title: "Breathe the air", detail: "Let plants lift oxygen above 12%." },
  { id: "wild", title: "Fill the wild", detail: "Grow forests, herds, and many biomes." },
  { id: "people", title: "First hearths", detail: "Found a people on a living shore." },
  { id: "keep", title: "Keep the long age", detail: "Hold a living world with people for 40 million years." },
];

const YEARS_PER_TICK = 0.05;

function idx(x: number, y: number): number {
  const xx = ((x % GRID_W) + GRID_W) % GRID_W;
  const yy = Math.max(0, Math.min(GRID_H - 1, y));
  return yy * GRID_W + xx;
}

function clamp(v: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, v));
}

function latOf(y: number): number {
  return 90 - ((y + 0.5) / GRID_H) * 180;
}

function lonOf(x: number): number {
  return ((x + 0.5) / GRID_W) * 360 - 180;
}

export function cellLatLon(i: number): { lat: number; lon: number; x: number; y: number } {
  const x = i % GRID_W;
  const y = Math.floor(i / GRID_W);
  return { lat: latOf(y), lon: lonOf(x), x, y };
}

export function latLonToIndex(lat: number, lon: number): number {
  const y = clamp(Math.floor(((90 - lat) / 180) * GRID_H), 0, GRID_H - 1);
  const wrapped = ((((lon + 180) % 360) + 360) % 360) / 360;
  const x = clamp(Math.floor(wrapped * GRID_W), 0, GRID_W - 1);
  return y * GRID_W + x;
}

function emptyField(fill = 0): Float32Array {
  const a = new Float32Array(CELL_COUNT);
  if (fill) a.fill(fill);
  return a;
}

function neighborAvg(field: Float32Array, x: number, y: number): number {
  return (
    (field[idx(x - 1, y)]! +
      field[idx(x + 1, y)]! +
      field[idx(x, y - 1)]! +
      field[idx(x, y + 1)]!) /
    4
  );
}

export function biomeOf(p: Planet, i: number): BiomeId {
  const elev = p.elev[i]!;
  const ice = p.ice[i]!;
  const temp = p.temp[i]!;
  const moist = p.moist[i]!;
  const flora = p.flora[i]!;
  const civ = p.civ[i]!;
  if (ice > 0.45 || (temp < -8 && elev >= p.sea)) return "ice";
  if (elev < p.sea) return ice > 0.25 ? "ice" : "ocean";
  if (civ > 0.35) return "city";
  if (elev > p.sea + 0.38) return "mountain";
  if (temp < -2) return "tundra";
  if (temp < 6) return flora > 0.25 ? "taiga" : "tundra";
  if (moist < 0.22 && temp > 16) return "desert";
  if (moist < 0.38 && temp > 18) return flora > 0.2 ? "savanna" : "desert";
  if (moist > 0.62 && temp > 20 && flora > 0.35) return "rainforest";
  if (flora > 0.4) return "forest";
  return "grass";
}

export function biomeLabel(b: BiomeId): string {
  switch (b) {
    case "ocean":
      return "Ocean";
    case "ice":
      return "Ice";
    case "tundra":
      return "Tundra";
    case "taiga":
      return "Taiga";
    case "grass":
      return "Grassland";
    case "forest":
      return "Forest";
    case "rainforest":
      return "Rainforest";
    case "desert":
      return "Desert";
    case "savanna":
      return "Savanna";
    case "mountain":
      return "Mountain";
    case "city":
      return "Settlement";
  }
}

function recomputeSea(p: Planet): void {
  const samples: number[] = [];
  for (let i = 0; i < CELL_COUNT; i++) samples.push(p.elev[i]!);
  samples.sort((a, b) => a - b);
  const iceLock = average(p.ice) * 0.08;
  const targetOcean = clamp(0.62 - iceLock, 0.42, 0.72);
  const cut = samples[Math.floor(targetOcean * (CELL_COUNT - 1))]!;
  p.sea = cut;
}

function average(field: Float32Array): number {
  let s = 0;
  for (let i = 0; i < field.length; i++) s += field[i]!;
  return s / field.length;
}

function landMask(p: Planet, i: number): boolean {
  return p.elev[i]! >= p.sea && p.ice[i]! < 0.5;
}

export function computeStats(p: Planet): PlanetStats {
  let temp = 0;
  let ice = 0;
  let land = 0;
  let life = 0;
  let people = 0;
  let moistLand = 0;
  const biomes = new Set<BiomeId>();
  for (let i = 0; i < CELL_COUNT; i++) {
    temp += p.temp[i]!;
    ice += p.ice[i]!;
    const living = p.flora[i]! * 0.65 + p.fauna[i]! * 0.35;
    life += living;
    people += p.civ[i]!;
    if (p.elev[i]! >= p.sea) {
      land++;
      moistLand += p.moist[i]!;
    }
    biomes.add(biomeOf(p, i));
  }
  const tempC = temp / CELL_COUNT;
  const iceF = ice / CELL_COUNT;
  const landF = land / CELL_COUNT;
  const lifeF = life / CELL_COUNT;
  const peopleF = people / CELL_COUNT;
  const bio = clamp((biomes.size / 9) * 0.55 + lifeF * 0.7, 0, 1);
  const mild = 1 - clamp(Math.abs(tempC - 15) / 28, 0, 1);
  const air = clamp(p.o2 / 0.21, 0, 1.2);
  const habitability = clamp(mild * 0.4 + air * 0.25 + lifeF * 0.2 + (1 - iceF) * 0.15, 0, 1);
  void moistLand;
  return {
    yearMya: p.yearMya,
    tempC,
    co2: p.co2,
    o2: p.o2,
    sea: 1 - landF,
    ice: iceF,
    land: landF,
    life: lifeF,
    biodiversity: bio,
    people: peopleF,
    habitability,
  };
}

function pushLog(p: Planet, line: string): void {
  p.log.unshift(line);
  if (p.log.length > 24) p.log.length = 24;
}

function markGoal(p: Planet, id: GoalId): void {
  if (p.goalsDone.includes(id)) return;
  p.goalsDone.push(id);
  const g = GOALS.find((x) => x.id === id);
  if (g) pushLog(p, `Goal: ${g.title}.`);
}

export function createPlanet(seed = (Math.random() * 1e9) >>> 0): Planet {
  const rng = mulberry32(seed);
  const nElev = valueNoise2D(mulberry32(seed ^ 0x9e3779b9), 48);
  const nMoist = valueNoise2D(mulberry32(seed ^ 0x85ebca6b), 48);
  const p: Planet = {
    seed,
    tick: 0,
    yearMya: 0,
    elev: emptyField(),
    temp: emptyField(),
    moist: emptyField(),
    ice: emptyField(),
    flora: emptyField(),
    fauna: emptyField(),
    civ: emptyField(),
    heatBias: emptyField(),
    co2: 0.62,
    o2: 0.02,
    sea: 0.48,
    water: 0.7,
    log: ["A young world cools under a thick sky."],
    goalsDone: [],
    won: false,
    lost: false,
    loseReason: "",
    keepStart: null,
  };

  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      const i = y * GRID_W + x;
      const lat = latOf(y);
      const nx = x / 9;
      const ny = y / 9;
      let e = fbm(nElev, nx, ny, 5);
      e = Math.pow(e, 1.15);
      const ridge = Math.abs(fbm(nElev, nx * 1.7 + 8, ny * 1.7, 3) - 0.5) * 0.35;
      p.elev[i] = clamp(e * 0.86 + ridge + (rng() - 0.5) * 0.03, 0.05, 0.98);
      p.moist[i] = clamp(fbm(nMoist, nx + 3, ny - 2, 4), 0.05, 0.95);
      const polar = Math.abs(lat) / 90;
      p.temp[i] = 30 - polar * 38 - (p.elev[i]! - 0.5) * 10;
    }
  }
  recomputeSea(p);
  for (let i = 0; i < CELL_COUNT; i++) {
    if (p.temp[i]! < -4) p.ice[i] = clamp((-4 - p.temp[i]!) / 18, 0, 0.75);
    if (p.elev[i]! < p.sea) p.moist[i] = 0.9;
  }
  return p;
}

export function applyTool(p: Planet, lat: number, lon: number, tool: ToolId, radius = 3.6): string {
  if (tool === "inspect") return describeCell(p, lat, lon);
  const cx = latLonToIndex(lat, lon);
  const { x: ox, y: oy } = cellLatLon(cx);
  let touched = 0;
  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      let dx = Math.abs(x - ox);
      dx = Math.min(dx, GRID_W - dx);
      const dy = y - oy;
      const d = Math.hypot(dx, dy);
      if (d > radius) continue;
      const w = 1 - d / radius;
      const i = y * GRID_W + x;
      touched++;
      if (tool === "raise") p.elev[i] = clamp(p.elev[i]! + 0.07 * w, 0.04, 0.99);
      if (tool === "lower") p.elev[i] = clamp(p.elev[i]! - 0.07 * w, 0.04, 0.99);
      if (tool === "heat") {
        p.heatBias[i] = clamp(p.heatBias[i]! + 7 * w, -18, 18);
        p.temp[i] = p.temp[i]! + 2.4 * w;
        p.ice[i] = clamp(p.ice[i]! - 0.18 * w, 0, 1);
      }
      if (tool === "cool") {
        p.heatBias[i] = clamp(p.heatBias[i]! - 7 * w, -18, 18);
        p.temp[i] = p.temp[i]! - 2.4 * w;
      }
      if (tool === "seed") {
        const wet = p.moist[i]! > 0.28 || p.elev[i]! < p.sea;
        const mild = p.temp[i]! > -6 && p.temp[i]! < 42;
        if (wet && mild) {
          p.flora[i] = clamp(p.flora[i]! + 0.62 * w, 0, 1);
          if (p.flora[i]! > 0.4) p.fauna[i] = clamp(p.fauna[i]! + 0.12 * w, 0, 1);
        }
      }
      if (tool === "found") {
        const ok =
          landMask(p, i) &&
          p.flora[i]! > 0.22 &&
          p.temp[i]! > -2 &&
          p.temp[i]! < 34 &&
          p.o2 > 0.08;
        if (ok) p.civ[i] = clamp(p.civ[i]! + 0.55 * w, 0, 1);
      }
    }
  }
  recomputeSea(p);
  if (tool === "raise" || tool === "lower") markGoal(p, "shape");
  if (tool === "seed" && average(p.flora) > 0.01) markGoal(p, "life");
  if (tool === "found" && average(p.civ) > 0.004) markGoal(p, "people");
  const verb =
    tool === "raise"
      ? "Land rose"
      : tool === "lower"
        ? "Land sank"
        : tool === "heat"
          ? "A region warmed"
          : tool === "cool"
            ? "A region cooled"
            : tool === "seed"
              ? "Life was seeded"
              : "A hearth was founded";
  const msg = `${verb} near ${lat.toFixed(0)}°, ${lon.toFixed(0)}°.`;
  if (touched) pushLog(p, msg);
  return msg;
}

export function describeCell(p: Planet, lat: number, lon: number): string {
  const i = latLonToIndex(lat, lon);
  const biome = biomeLabel(biomeOf(p, i));
  const elev = p.elev[i]! >= p.sea ? "land" : "sea";
  return `${biome} · ${p.temp[i]!.toFixed(0)}° · ${elev} · life ${(p.flora[i]! * 100).toFixed(0)}%`;
}

function diffuse(field: Float32Array, rate: number): void {
  const next = new Float32Array(CELL_COUNT);
  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      const i = y * GRID_W + x;
      next[i] = field[i]! + (neighborAvg(field, x, y) - field[i]!) * rate;
    }
  }
  field.set(next);
}

export function stepPlanet(p: Planet): void {
  if (p.won || p.lost) return;
  p.tick += 1;
  p.yearMya += YEARS_PER_TICK;

  const iceAvg = average(p.ice);
  const floraAvg = average(p.flora);
  const faunaAvg = average(p.fauna);
  const civAvg = average(p.civ);
  const greenhouse = (p.co2 - 0.28) * 16;
  const albedoCool = iceAvg * 16;

  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      const i = y * GRID_W + x;
      const lat = latOf(y);
      const polar = Math.abs(lat) / 90;
      const elev = p.elev[i]!;
      const land = elev >= p.sea;
      const target =
        28 -
        polar * 40 -
        (land ? (elev - p.sea) * 16 : 0) +
        greenhouse -
        albedoCool +
        p.heatBias[i]! +
        (land ? 0 : 1.5);
      p.temp[i] = p.temp[i]! + (target - p.temp[i]!) * 0.18;
      p.heatBias[i] *= 0.992;

      if (p.temp[i]! < -3) p.ice[i] = clamp(p.ice[i]! + 0.03, 0, 1);
      else if (p.temp[i]! > 0.5) p.ice[i] = clamp(p.ice[i]! - 0.045, 0, 1);

      if (!land) p.moist[i] = 0.92;
      else {
        const rain = 0.18 + (1 - polar) * 0.25 + neighborOcean(p, x, y) * 0.35;
        p.moist[i] = clamp(p.moist[i]! + (rain - p.moist[i]!) * 0.08 - Math.max(0, p.temp[i]! - 26) * 0.004, 0.04, 0.98);
      }

      const mild = p.temp[i]! > -4 && p.temp[i]! < 38;
      const wet = p.moist[i]! > 0.24 || !land;
      if (p.flora[i]! > 0.01 && mild && wet && p.ice[i]! < 0.55) {
        const grow = 0.028 * (0.4 + p.moist[i]!) * (p.co2 > 0.12 ? 1 : 0.4);
        p.flora[i] = clamp(p.flora[i]! + grow, 0, 1);
        spreadLife(p, x, y, "flora");
      } else if (!mild || p.ice[i]! > 0.7) {
        p.flora[i] *= 0.985;
      }

      if (p.flora[i]! > 0.18 && p.o2 > 0.05 && mild) {
        p.fauna[i] = clamp(p.fauna[i]! + 0.012 * p.flora[i]!, 0, 1);
        spreadLife(p, x, y, "fauna");
      } else {
        p.fauna[i] *= 0.99;
      }

      if (p.civ[i]! > 0.02) {
        const food = p.flora[i]! + p.fauna[i]! * 0.5;
        if (food > 0.2 && mild && p.o2 > 0.1 && land) {
          p.civ[i] = clamp(p.civ[i]! + 0.01 * food, 0, 1);
          spreadLife(p, x, y, "civ");
        } else {
          p.civ[i] *= 0.97;
        }
      }
    }
  }

  diffuse(p.temp, 0.12);
  diffuse(p.moist, 0.08);

  p.o2 = clamp(p.o2 + floraAvg * 0.0045 - faunaAvg * 0.0008 - civAvg * 0.0004 - 0.00015, 0.005, 0.35);
  p.co2 = clamp(
    p.co2 + 0.0012 + civAvg * 0.006 - floraAvg * 0.005 - (1 - averageLand(p)) * 0.0015,
    0.08,
    0.95,
  );

  recomputeSea(p);

  const stats = computeStats(p);
  if (stats.land > 0.22 && stats.land < 0.58 && stats.tempC > 4 && stats.tempC < 30 && stats.ice < 0.32) {
    markGoal(p, "oceans");
  }
  if (stats.life > 0.025) markGoal(p, "life");
  if (p.o2 >= 0.12) markGoal(p, "oxygen");
  if (stats.biodiversity > 0.48 && stats.life > 0.12) markGoal(p, "wild");
  if (stats.people > 0.008) markGoal(p, "people");

  if (
    p.goalsDone.includes("people") &&
    p.goalsDone.includes("wild") &&
    stats.people > 0.01 &&
    stats.life > 0.1 &&
    stats.habitability > 0.45
  ) {
    if (p.keepStart == null) p.keepStart = p.yearMya;
    else if (p.yearMya - p.keepStart >= 40) {
      markGoal(p, "keep");
      p.won = true;
      pushLog(p, "The long age holds. Your world is alive.");
    }
  } else {
    p.keepStart = null;
  }

  if (stats.tempC > 46) {
    p.lost = true;
    p.loseReason = "The sky ran away with heat. Oceans boiled off.";
    pushLog(p, p.loseReason);
  } else if (stats.tempC < -18 && stats.ice > 0.72) {
    p.lost = true;
    p.loseReason = "Ice locked the world. The long winter won.";
    pushLog(p, p.loseReason);
  } else if (p.goalsDone.includes("life") && stats.life < 0.008 && p.tick > 80) {
    p.lost = true;
    p.loseReason = "Life faded out. The world went quiet.";
    pushLog(p, p.loseReason);
  }

  if (p.tick % 40 === 0) {
    pushLog(
      p,
      `Age ${p.yearMya.toFixed(1)} · ${stats.tempC.toFixed(0)}° · life ${(stats.life * 100).toFixed(0)}%`,
    );
  }
}

function averageLand(p: Planet): number {
  let land = 0;
  for (let i = 0; i < CELL_COUNT; i++) if (p.elev[i]! >= p.sea) land++;
  return land / CELL_COUNT;
}

function neighborOcean(p: Planet, x: number, y: number): number {
  let n = 0;
  if (p.elev[idx(x - 1, y)]! < p.sea) n++;
  if (p.elev[idx(x + 1, y)]! < p.sea) n++;
  if (p.elev[idx(x, y - 1)]! < p.sea) n++;
  if (p.elev[idx(x, y + 1)]! < p.sea) n++;
  return n / 4;
}

function spreadLife(p: Planet, x: number, y: number, key: "flora" | "fauna" | "civ"): void {
  const src = p[key][idx(x, y)]!;
  if (src < 0.2) return;
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const;
  for (const [dx, dy] of dirs) {
    const j = idx(x + dx, y + dy);
    if (p.ice[j]! > 0.6) continue;
    if (key !== "flora" && p.elev[j]! < p.sea) continue;
    if (p[key][j]! < src * 0.55) p[key][j] = clamp(p[key][j]! + 0.02 * src, 0, 1);
  }
}

export function serializePlanet(p: Planet): SaveBlob {
  return {
    version: 1,
    seed: p.seed,
    tick: p.tick,
    yearMya: p.yearMya,
    elev: Array.from(p.elev),
    temp: Array.from(p.temp),
    moist: Array.from(p.moist),
    ice: Array.from(p.ice),
    flora: Array.from(p.flora),
    fauna: Array.from(p.fauna),
    civ: Array.from(p.civ),
    heatBias: Array.from(p.heatBias),
    co2: p.co2,
    o2: p.o2,
    sea: p.sea,
    water: p.water,
    log: p.log.slice(),
    goalsDone: p.goalsDone.slice(),
    won: p.won,
    lost: p.lost,
    loseReason: p.loseReason,
    keepStart: p.keepStart,
  };
}

function asField(raw: unknown, fallback: number): Float32Array {
  const out = emptyField(fallback);
  if (!Array.isArray(raw) || raw.length !== CELL_COUNT) return out;
  for (let i = 0; i < CELL_COUNT; i++) {
    const v = raw[i];
    out[i] = typeof v === "number" && Number.isFinite(v) ? v : fallback;
  }
  return out;
}

export function deserializePlanet(raw: unknown): Planet | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Partial<SaveBlob>;
  if (s.version !== 1) return null;
  const p = createPlanet(typeof s.seed === "number" ? s.seed : 1);
  p.tick = typeof s.tick === "number" ? s.tick : 0;
  p.yearMya = typeof s.yearMya === "number" ? s.yearMya : 0;
  p.elev = asField(s.elev, 0.5);
  p.temp = asField(s.temp, 12);
  p.moist = asField(s.moist, 0.4);
  p.ice = asField(s.ice, 0);
  p.flora = asField(s.flora, 0);
  p.fauna = asField(s.fauna, 0);
  p.civ = asField(s.civ, 0);
  p.heatBias = asField(s.heatBias, 0);
  p.co2 = typeof s.co2 === "number" ? s.co2 : 0.4;
  p.o2 = typeof s.o2 === "number" ? s.o2 : 0.04;
  p.sea = typeof s.sea === "number" ? s.sea : 0.48;
  p.water = typeof s.water === "number" ? s.water : 0.7;
  p.log = Array.isArray(s.log) ? s.log.filter((x) => typeof x === "string").slice(0, 24) : p.log;
  p.goalsDone = Array.isArray(s.goalsDone)
    ? s.goalsDone.filter((g): g is GoalId => GOALS.some((x) => x.id === g))
    : [];
  p.won = Boolean(s.won);
  p.lost = Boolean(s.lost);
  p.loseReason = typeof s.loseReason === "string" ? s.loseReason : "";
  p.keepStart = typeof s.keepStart === "number" ? s.keepStart : null;
  return p;
}

export function nextGoal(p: Planet): (typeof GOALS)[number] {
  return GOALS.find((g) => !p.goalsDone.includes(g.id)) ?? GOALS[GOALS.length - 1]!;
}
