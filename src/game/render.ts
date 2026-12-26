import {
  GRID_H,
  GRID_W,
  biomeOf,
  latLonToIndex,
  type LayerId,
  type Planet,
} from "./planet";

export type GlobeView = {
  yaw: number;
  pitch: number;
  layer: LayerId;
  hoverLat: number | null;
  hoverLon: number | null;
  brush: number;
  time: number;
};

type RGB = [number, number, number];

function mix(a: RGB, b: RGB, t: number): RGB {
  const k = Math.max(0, Math.min(1, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function shade(c: RGB, light: number): RGB {
  return [c[0] * light, c[1] * light, c[2] * light];
}

function biomeColor(p: Planet, i: number): RGB {
  const biome = biomeOf(p, i);
  const flora = p.flora[i]!;
  switch (biome) {
    case "ocean": {
      const depth = Math.max(0, p.sea - p.elev[i]!);
      return mix([46, 112, 128], [18, 52, 78], Math.min(1, depth * 3.2));
    }
    case "ice":
      return [226, 234, 238];
    case "tundra":
      return mix([138, 146, 132], [168, 176, 164], flora);
    case "taiga":
      return [62, 96, 78];
    case "grass":
      return mix([132, 142, 78], [86, 128, 64], flora);
    case "forest":
      return [46, 102, 62];
    case "rainforest":
      return [28, 92, 58];
    case "desert":
      return [176, 148, 96];
    case "savanna":
      return [150, 138, 72];
    case "mountain":
      return mix([112, 108, 102], [168, 164, 158], Math.min(1, p.elev[i]!));
    case "city":
      return [196, 168, 112];
  }
}

function heatColor(temp: number): RGB {
  const t = Math.max(0, Math.min(1, (temp + 30) / 70));
  if (t < 0.45) return mix([36, 72, 128], [196, 206, 198], t / 0.45);
  if (t < 0.7) return mix([196, 206, 198], [168, 150, 88], (t - 0.45) / 0.25);
  return mix([168, 150, 88], [156, 64, 48], (t - 0.7) / 0.3);
}

function lifeColor(p: Planet, i: number): RGB {
  const life = p.flora[i]! * 0.7 + p.fauna[i]! * 0.3;
  if (p.elev[i]! < p.sea) return mix([18, 42, 58], [36, 110, 96], life);
  return mix([48, 46, 42], [52, 140, 86], life);
}

function peopleColor(p: Planet, i: number): RGB {
  if (p.elev[i]! < p.sea) return [22, 40, 56];
  return mix([40, 44, 48], [214, 176, 96], p.civ[i]!);
}

function cellColor(p: Planet, i: number, layer: LayerId): RGB {
  if (layer === "heat") return heatColor(p.temp[i]!);
  if (layer === "life") return lifeColor(p, i);
  if (layer === "people") return peopleColor(p, i);
  return biomeColor(p, i);
}

function sampleColor(p: Planet, lat: number, lon: number, layer: LayerId): RGB {
  const fy = ((90 - lat) / 180) * GRID_H - 0.5;
  const fx = ((((lon + 180) % 360) + 360) % 360) / 360 * GRID_W - 0.5;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const i00 = latLonToIndex(90 - ((y0 + 0.5) / GRID_H) * 180, ((x0 + 0.5) / GRID_W) * 360 - 180);
  const i10 = latLonToIndex(90 - ((y0 + 0.5) / GRID_H) * 180, ((x0 + 1.5) / GRID_W) * 360 - 180);
  const y1 = Math.max(0, Math.min(GRID_H - 1, y0 + 1));
  const i01 = latLonToIndex(90 - ((y1 + 0.5) / GRID_H) * 180, ((x0 + 0.5) / GRID_W) * 360 - 180);
  const i11 = latLonToIndex(90 - ((y1 + 0.5) / GRID_H) * 180, ((x0 + 1.5) / GRID_W) * 360 - 180);
  const c00 = cellColor(p, i00, layer);
  const c10 = cellColor(p, i10, layer);
  const c01 = cellColor(p, i01, layer);
  const c11 = cellColor(p, i11, layer);
  return mix(mix(c00, c10, tx), mix(c01, c11, tx), ty);
}

function rotate(
  x: number,
  y: number,
  z: number,
  yaw: number,
  pitch: number,
): [number, number, number] {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const x1 = x * cy + z * sy;
  const z1 = -x * sy + z * cy;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const y2 = y * cp - z1 * sp;
  const z2 = y * sp + z1 * cp;
  return [x1, y2, z2];
}

export function screenToLatLon(
  px: number,
  py: number,
  cx: number,
  cy: number,
  radius: number,
  yaw: number,
  pitch: number,
): { lat: number; lon: number } | null {
  const nx = (px - cx) / radius;
  const ny = (cy - py) / radius;
  const rr = nx * nx + ny * ny;
  if (rr > 1) return null;
  const nz = Math.sqrt(1 - rr);
  const [x, y, z] = rotate(nx, ny, nz, -yaw, -pitch);
  const lat = (Math.asin(Math.max(-1, Math.min(1, y))) * 180) / Math.PI;
  const lon = (Math.atan2(x, z) * 180) / Math.PI;
  return { lat, lon };
}

export function drawGlobe(
  ctx: CanvasRenderingContext2D,
  planet: Planet,
  view: GlobeView,
  cssWidth: number,
  cssHeight: number,
): void {
  const canvas = ctx.canvas;
  const width = canvas.width;
  const height = canvas.height;
  const scale = cssWidth > 0 ? width / cssWidth : 1;

  // putImageData ignores the current transform, so paint in buffer pixels.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#07090c";
  ctx.fillRect(0, 0, width, height);

  const starRng = (n: number) => {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  for (let i = 0; i < 90; i++) {
    const sx = starRng(i) * width;
    const sy = starRng(i + 40) * height;
    const a = 0.25 + starRng(i + 80) * 0.55;
    ctx.fillStyle = `rgba(232,237,242,${a})`;
    ctx.fillRect(sx, sy, 1.2 * scale, 1.2 * scale);
  }

  const radius = Math.min(width, height) * 0.38;
  const cx = width * 0.5;
  const cy = height * 0.5;
  const img = ctx.createImageData(width, height);
  const data = img.data;
  const sunYaw = view.yaw + view.time * 0.08;
  const sun: [number, number, number] = [Math.cos(sunYaw) * 0.72, 0.28, Math.sin(sunYaw) * 0.72];

  const x0 = Math.max(0, Math.floor(cx - radius - 2 * scale));
  const x1 = Math.min(width - 1, Math.ceil(cx + radius + 2 * scale));
  const y0 = Math.max(0, Math.floor(cy - radius - 2 * scale));
  const y1 = Math.min(height - 1, Math.ceil(cy + radius + 2 * scale));

  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const nx = (px + 0.5 - cx) / radius;
      const ny = (cy - (py + 0.5)) / radius;
      const rr = nx * nx + ny * ny;
      const di = (py * width + px) * 4;
      if (rr > 1.02) continue;
      if (rr > 1) {
        const rim = 1 - (rr - 1) / 0.02;
        data[di] = 90;
        data[di + 1] = 150;
        data[di + 2] = 158;
        data[di + 3] = Math.floor(90 * rim);
        continue;
      }
      const nz = Math.sqrt(1 - rr);
      const [wx, wy, wz] = rotate(nx, ny, nz, -view.yaw, -view.pitch);
      const lat = (Math.asin(Math.max(-1, Math.min(1, wy))) * 180) / Math.PI;
      const lon = (Math.atan2(wx, wz) * 180) / Math.PI;
      let col = sampleColor(planet, lat, lon, view.layer);
      const ndot = Math.max(0.08, wx * sun[0] + wy * sun[1] + wz * sun[2]);
      const light = 0.38 + ndot * 0.78;
      col = shade(col, light);
      const fres = Math.pow(1 - nz, 2.4);
      col = mix(col, [120, 176, 184], fres * 0.35);
      data[di] = col[0];
      data[di + 1] = col[1];
      data[di + 2] = col[2];
      data[di + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  ctx.beginPath();
  ctx.arc(cx, cy, radius + 7 * scale, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(90, 150, 156, 0.28)";
  ctx.lineWidth = 10 * scale;
  ctx.stroke();

  if (view.hoverLat != null && view.hoverLon != null) {
    drawBrush(ctx, planet, view, cx, cy, radius, scale);
  }

  void GRID_W;
  void GRID_H;
  void cssHeight;
}

function project(
  lat: number,
  lon: number,
  yaw: number,
  pitch: number,
): [number, number, number] {
  const la = (lat * Math.PI) / 180;
  const lo = (lon * Math.PI) / 180;
  const x = Math.cos(la) * Math.sin(lo);
  const y = Math.sin(la);
  const z = Math.cos(la) * Math.cos(lo);
  return rotate(x, y, z, yaw, pitch);
}

function drawBrush(
  ctx: CanvasRenderingContext2D,
  planet: Planet,
  view: GlobeView,
  cx: number,
  cy: number,
  radius: number,
  scale: number,
): void {
  const lat = view.hoverLat!;
  const lon = view.hoverLon!;
  ctx.beginPath();
  let started = false;
  for (let a = 0; a <= 36; a++) {
    const ang = (a / 36) * Math.PI * 2;
    const dLat = Math.cos(ang) * view.brush * 2.4;
    const dLon = (Math.sin(ang) * view.brush * 2.4) / Math.max(0.25, Math.cos((lat * Math.PI) / 180));
    const [x, y, z] = project(lat + dLat, lon + dLon, view.yaw, view.pitch);
    if (z < 0.05) {
      started = false;
      continue;
    }
    const sx = cx + x * radius;
    const sy = cy - y * radius;
    if (!started) {
      ctx.moveTo(sx, sy);
      started = true;
    } else ctx.lineTo(sx, sy);
  }
  ctx.strokeStyle = "rgba(232, 237, 242, 0.7)";
  ctx.lineWidth = 1.5 * scale;
  ctx.stroke();
  void planet;
}
