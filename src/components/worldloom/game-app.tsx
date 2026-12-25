import {
  Compass,
  Flame,
  Landmark,
  Leaf,
  Mountain,
  Pause,
  Play,
  Snowflake,
  Volume2,
  VolumeX,
  Waves,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  resumeAudioIfNeeded,
  setMuted,
  sfxBad,
  sfxGoal,
  sfxTool,
  unlockAudio,
} from "@/game/audio";
import {
  GOALS,
  TOOLS,
  applyTool,
  computeStats,
  createPlanet,
  describeCell,
  nextGoal,
  stepPlanet,
  type LayerId,
  type Planet,
  type ToolId,
} from "@/game/planet";
import { drawGlobe, screenToLatLon, type GlobeView } from "@/game/render";
import {
  clearSave,
  hasSave,
  loadPlanet,
  loadSettings,
  savePlanet,
  saveSettings,
} from "@/game/save";

type Phase = "title" | "play";

const LAYERS: { id: LayerId; label: string }[] = [
  { id: "world", label: "World" },
  { id: "heat", label: "Climate" },
  { id: "life", label: "Life" },
  { id: "people", label: "People" },
];

function toolIcon(id: ToolId) {
  switch (id) {
    case "inspect":
      return Compass;
    case "raise":
      return Mountain;
    case "lower":
      return Waves;
    case "heat":
      return Flame;
    case "cool":
      return Snowflake;
    case "seed":
      return Leaf;
    case "found":
      return Landmark;
  }
}

export function GameApp() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const planetRef = useRef<Planet | null>(null);
  const viewRef = useRef<GlobeView>({
    yaw: 0.6,
    pitch: 0.18,
    layer: "world",
    hoverLat: null,
    hoverLon: null,
    brush: 3.2,
    time: 0,
  });
  const playRef = useRef({
    phase: "title" as Phase,
    paused: false,
    speed: 1 as 1 | 2 | 4,
    tool: "raise" as ToolId,
    dragging: false,
    lastX: 0,
    lastY: 0,
    moved: false,
  });
  const hudTick = useRef(0);

  const [phase, setPhase] = useState<Phase>("title");
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const [tool, setTool] = useState<ToolId>("raise");
  const [layer, setLayer] = useState<LayerId>("world");
  const [muted, setMutedState] = useState(false);
  const [canContinue, setCanContinue] = useState(false);
  const [inspect, setInspect] = useState("Drag to spin the world. Pick a tool, then tap.");
  const [savedFlash, setSavedFlash] = useState(false);
  const [, setHud] = useState(0);

  const planet = planetRef.current;
  const stats = planet ? computeStats(planet) : null;
  const goal = planet ? nextGoal(planet) : GOALS[0]!;

  const syncHud = useCallback(() => setHud((n) => n + 1), []);

  const persist = useCallback(() => {
    const p = planetRef.current;
    if (!p) return;
    if (savePlanet(p)) {
      setSavedFlash(true);
      window.setTimeout(() => setSavedFlash(false), 900);
    }
  }, []);

  const startWorld = useCallback(
    (resume: boolean) => {
      unlockAudio();
      const loaded = resume ? loadPlanet() : null;
      planetRef.current = loaded ?? createPlanet();
      if (!resume) clearSave();
      playRef.current.phase = "play";
      playRef.current.paused = false;
      setPhase("play");
      setPaused(false);
      setInspect("Drag to spin. Tap with a tool to shape the world.");
      persist();
      syncHud();
    },
    [persist, syncHud],
  );

  useEffect(() => {
    const api = {
      getStats: () => (planetRef.current ? computeStats(planetRef.current) : null),
      getPhase: () => playRef.current.phase,
      getGoals: () => planetRef.current?.goalsDone ?? [],
      apply: (toolId: ToolId, lat = 10, lon = 20) => {
        const p = planetRef.current;
        if (!p) return null;
        const msg = applyTool(p, lat, lon, toolId);
        syncHud();
        return msg;
      },
      step: (n = 1) => {
        const p = planetRef.current;
        if (!p) return;
        for (let i = 0; i < n; i++) stepPlanet(p);
        syncHud();
      },
    };
    (window as unknown as { __worldloom?: typeof api }).__worldloom = api;
  }, [syncHud]);

  useEffect(() => {
    const settings = loadSettings();
    setMutedState(settings.muted);
    setMuted(settings.muted);
    setSpeed(settings.speed);
    playRef.current.speed = settings.speed;
    setCanContinue(hasSave());
  }, []);

  useEffect(() => {
    playRef.current.paused = paused;
  }, [paused]);
  useEffect(() => {
    playRef.current.speed = speed;
    saveSettings({ muted, speed });
  }, [speed, muted]);
  useEffect(() => {
    playRef.current.tool = tool;
  }, [tool]);
  useEffect(() => {
    viewRef.current.layer = layer;
  }, [layer]);
  useEffect(() => {
    setMuted(muted);
    saveSettings({ muted, speed });
  }, [muted, speed]);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "hidden") persist();
      else resumeAudioIfNeeded();
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", persist);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", persist);
    };
  }, [persist]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(280, Math.floor(rect.width));
      const h = Math.max(280, Math.floor(rect.height));
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const ctx = canvas.getContext("2d");
      const p = planetRef.current;
      const view = viewRef.current;
      view.time += dt;
      if (playRef.current.phase === "title" && !p) {
        planetRef.current = createPlanet(42);
      }
      const world = planetRef.current;
      if (ctx && world) {
        if (playRef.current.phase === "play" && !playRef.current.paused && !world.won && !world.lost) {
          acc += dt * playRef.current.speed;
          const step = 0.18;
          let guard = 0;
          while (acc >= step && guard < 8) {
            const before = world.goalsDone.length;
            const wasLost = world.lost;
            stepPlanet(world);
            if (world.goalsDone.length > before) sfxGoal();
            if (!wasLost && world.lost) sfxBad();
            acc -= step;
            guard++;
          }
          hudTick.current += dt;
          if (hudTick.current > 0.2) {
            hudTick.current = 0;
            syncHud();
          }
        } else if (playRef.current.phase === "title") {
          view.yaw += dt * 0.12;
        }
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawGlobe(ctx, world, view, canvas.width / dpr, canvas.height / dpr);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const autosave = window.setInterval(() => {
      if (playRef.current.phase === "play") persist();
    }, 4000);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.clearInterval(autosave);
    };
  }, [persist, syncHud]);

  const pointerPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top, w: rect.width, h: rect.height };
  };

  const hitGlobe = (x: number, y: number, w: number, h: number) => {
    const radius = Math.min(w, h) * 0.38;
    return screenToLatLon(x, y, w * 0.5, h * 0.5, radius, viewRef.current.yaw, viewRef.current.pitch);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    unlockAudio();
    (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
    const { x, y } = pointerPos(e);
    playRef.current.dragging = true;
    playRef.current.moved = false;
    playRef.current.lastX = x;
    playRef.current.lastY = y;
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { x, y, w, h } = pointerPos(e);
    const hit = hitGlobe(x, y, w, h);
    viewRef.current.hoverLat = hit?.lat ?? null;
    viewRef.current.hoverLon = hit?.lon ?? null;
    if (!playRef.current.dragging) return;
    const dx = x - playRef.current.lastX;
    const dy = y - playRef.current.lastY;
    if (Math.hypot(dx, dy) > 3) playRef.current.moved = true;
    if (playRef.current.moved) {
      viewRef.current.yaw += dx * 0.008;
      viewRef.current.pitch = Math.max(-1.1, Math.min(1.1, viewRef.current.pitch + dy * 0.008));
    }
    playRef.current.lastX = x;
    playRef.current.lastY = y;
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { x, y, w, h } = pointerPos(e);
    const hit = hitGlobe(x, y, w, h);
    const p = planetRef.current;
    if (playRef.current.phase === "play" && p && hit && !playRef.current.moved && !p.won && !p.lost) {
      const msg = applyTool(p, hit.lat, hit.lon, playRef.current.tool);
      setInspect(playRef.current.tool === "inspect" ? msg : describeCell(p, hit.lat, hit.lon));
      if (playRef.current.tool !== "inspect") sfxTool();
      persist();
      syncHud();
    } else if (hit && p) {
      setInspect(describeCell(p, hit.lat, hit.lon));
    }
    playRef.current.dragging = false;
  };

  const toolMeta = TOOLS.find((t) => t.id === tool)!;

  return (
    <div className="worldloom relative flex min-h-dvh flex-col overflow-hidden bg-void text-star">
      <div ref={wrapRef} className="absolute inset-0">
        <canvas
          ref={canvasRef}
          className="block h-full w-full touch-none"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />
      </div>

      {phase === "title" ? (
        <div className="relative z-10 flex min-h-dvh flex-col justify-end bg-void/35 px-5 pb-8 pt-16 sm:justify-center sm:px-10">
          <div className="mx-auto w-full max-w-lg rounded-xl border border-void-line bg-panel/95 p-6 shadow-panel sm:p-8">
            <p className="text-xs font-medium tracking-[0.18em] text-mist uppercase">A planet in your hands</p>
            <h1 className="mt-2 font-display text-5xl font-semibold tracking-tight text-star">Worldloom</h1>
            <p className="mt-3 text-base leading-relaxed text-mist">
              Shepherd a young world across deep time. Raise continents, tend the climate, seed life, and keep a
              people alive without cooking the sky.
            </p>
            <ul className="mt-4 space-y-1.5 text-sm text-mist">
              <li>Drag to spin the planet. Tap to use the selected tool.</li>
              <li>Watch heat, ice, oxygen, and life push on each other.</li>
              <li>Follow the goal card. Progress stays on this device.</li>
            </ul>
            <div className="mt-6 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                className="inline-flex h-12 items-center justify-center rounded-lg bg-tide px-5 text-base font-medium text-void"
                onClick={() => startWorld(false)}
              >
                Begin a world
              </button>
              {canContinue ? (
                <button
                  type="button"
                  className="inline-flex h-12 items-center justify-center rounded-lg border border-void-line bg-panel-2 px-5 text-base font-medium text-star"
                  onClick={() => startWorld(true)}
                >
                  Continue
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : (
        <>
          <header className="relative z-10 flex items-start justify-between gap-3 px-3 pt-3 sm:px-5">
            <div className="rounded-xl border border-void-line bg-panel/92 px-3 py-2">
              <p className="font-display text-lg leading-none text-star">Worldloom</p>
              <p className="mt-1 text-xs tabular-nums text-mist">
                Age {stats ? stats.yearMya.toFixed(1) : "0.0"} million years
                {savedFlash ? " · Saved" : ""}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className="inline-flex size-11 items-center justify-center rounded-lg border border-void-line bg-panel/92 text-star"
                aria-label={paused ? "Play time" : "Pause time"}
                onClick={() => setPaused((v) => !v)}
              >
                {paused ? <Play className="size-4" /> : <Pause className="size-4" />}
              </button>
              {([1, 2, 4] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  className={`inline-flex h-11 min-w-11 items-center justify-center rounded-lg border px-2 text-sm tabular-nums ${
                    speed === n
                      ? "border-tide bg-tide text-void"
                      : "border-void-line bg-panel/92 text-star"
                  }`}
                  onClick={() => setSpeed(n)}
                >
                  {n}x
                </button>
              ))}
              <button
                type="button"
                className="inline-flex size-11 items-center justify-center rounded-lg border border-void-line bg-panel/92 text-star"
                aria-label={muted ? "Unmute" : "Mute"}
                onClick={() => setMutedState((v) => !v)}
              >
                {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
              </button>
            </div>
          </header>

          <div className="relative z-10 mt-3 grid grid-cols-3 gap-1.5 px-3 sm:flex sm:flex-wrap sm:px-5">
            <Stat label="Temp" value={stats ? `${stats.tempC.toFixed(0)}°` : "—"} />
            <Stat label="CO₂" value={stats ? `${Math.round(stats.co2 * 1000)}` : "—"} />
            <Stat label="O₂" value={stats ? `${(stats.o2 * 100).toFixed(0)}%` : "—"} />
            <Stat label="Ice" value={stats ? `${(stats.ice * 100).toFixed(0)}%` : "—"} />
            <Stat label="Life" value={stats ? `${(stats.life * 100).toFixed(0)}%` : "—"} />
            <Stat label="People" value={stats ? `${(stats.people * 100).toFixed(1)}%` : "—"} />
          </div>

          <div className="relative z-10 mx-3 mt-3 max-w-md rounded-xl border border-void-line bg-panel/92 p-3 sm:mx-5">
            <p className="text-xs tracking-[0.14em] text-mist uppercase">Goal</p>
            <p className="mt-1 font-medium text-star">{goal.title}</p>
            <p className="mt-0.5 text-sm text-mist">{goal.detail}</p>
            <p className="mt-2 text-xs text-mist">{inspect}</p>
          </div>

          <div className="relative z-10 mt-auto px-3 pb-3 sm:px-5">
            <div className="mb-2 flex gap-1.5 overflow-x-auto">
              {LAYERS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`h-11 shrink-0 rounded-lg border px-3 text-sm ${
                    layer === item.id
                      ? "border-tide bg-tide text-void"
                      : "border-void-line bg-panel/92 text-star"
                  }`}
                  onClick={() => setLayer(item.id)}
                >
                  {item.label}
                </button>
              ))}
              <button
                type="button"
                className="ml-auto h-11 shrink-0 rounded-lg border border-void-line bg-panel/92 px-3 text-sm text-star"
                onClick={() => startWorld(false)}
              >
                New world
              </button>
            </div>
            <p className="mb-2 text-xs text-mist">{toolMeta.hint}</p>
            <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
              {TOOLS.map((item) => {
                const Icon = toolIcon(item.id);
                const active = tool === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`flex h-14 flex-col items-center justify-center gap-0.5 rounded-lg border text-xs ${
                      active ? "border-tide bg-tide text-void" : "border-void-line bg-panel/92 text-star"
                    }`}
                    onClick={() => setTool(item.id)}
                  >
                    <Icon className="size-4" />
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {planet?.won || planet?.lost ? (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-void/70 px-5">
              <div className="w-full max-w-md rounded-xl border border-void-line bg-panel p-6">
                <h2 className="font-display text-3xl text-star">{planet.won ? "A living world" : "The age broke"}</h2>
                <p className="mt-2 text-sm leading-relaxed text-mist">
                  {planet.won
                    ? "People, forests, and a steady sky held together across the long age."
                    : planet.loseReason}
                </p>
                <button
                  type="button"
                  className="mt-5 inline-flex h-12 items-center justify-center rounded-lg bg-tide px-5 font-medium text-void"
                  onClick={() => startWorld(false)}
                >
                  Begin another world
                </button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-void-line bg-panel/90 px-2 py-1.5">
      <p className="text-xs tracking-wide text-mist uppercase">{label}</p>
      <p className="text-sm tabular-nums text-star">{value}</p>
    </div>
  );
}
