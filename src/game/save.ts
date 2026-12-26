import { deserializePlanet, serializePlanet, type Planet } from "./planet";

const KEY = "worldloom-save-v1";
const BACKUP = "worldloom-save-v1-bak";

export type Settings = {
  muted: boolean;
  speed: 1 | 2 | 4;
};

const SETTINGS_KEY = "worldloom-settings-v1";

export function loadPlanet(): Planet | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    return deserializePlanet(JSON.parse(raw) as unknown);
  } catch {
    try {
      const bak = localStorage.getItem(BACKUP);
      if (!bak) return null;
      return deserializePlanet(JSON.parse(bak) as unknown);
    } catch {
      return null;
    }
  }
}

export function savePlanet(planet: Planet): boolean {
  try {
    const prev = localStorage.getItem(KEY);
    if (prev) localStorage.setItem(BACKUP, prev);
    localStorage.setItem(KEY, JSON.stringify(serializePlanet(planet)));
    return true;
  } catch {
    return false;
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* private mode */
  }
}

export function hasSave(): boolean {
  try {
    return Boolean(localStorage.getItem(KEY));
  } catch {
    return false;
  }
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { muted: false, speed: 1 };
    const parsed = JSON.parse(raw) as Partial<Settings>;
    const speed = parsed.speed === 2 || parsed.speed === 4 ? parsed.speed : 1;
    return { muted: Boolean(parsed.muted), speed };
  } catch {
    return { muted: false, speed: 1 };
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* ignore */
  }
}
