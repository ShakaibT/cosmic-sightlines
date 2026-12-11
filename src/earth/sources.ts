/**
 * Where the close view of Earth gets its pictures, and which one to use when.
 *  - "daily": NASA's satellite view of one particular day, clouds and all. It exists only for days that
 *    have happened, and is too coarse to use close to the ground.
 *  - "cloudless": a cloud-free composite used close in, and whenever no daily view applies.
 */
import { ttToDate } from '../core/time';

const MS_PER_DAY = 86_400_000;
import type { Tile } from './tiles';

export interface TileSource {
  id: string;
  label: string;
  credit: string;
  maxZ: number;
  /** Lowest level worth drawing: below it the built-in globe map is as sharp. */
  minZ: number;
  url: (t: Tile, day: string) => string;
}
const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best';
export const DAILY: TileSource = {
  id: 'viirs', label: 'NASA VIIRS (NOAA-20) satellite view', credit: 'NASA Global Imagery Browse Services (GIBS), part of NASA’s ESDIS', maxZ: 9, minZ: 2,
  url: (t, day) => `${GIBS}/VIIRS_NOAA20_CorrectedReflectance_TrueColor/default/${day}/GoogleMapsCompatible_Level9/${t.z}/${t.y}/${t.x}.jpg`,
};
/** EOX Sentinel-2 cloudless 2016: the one year of that map licensed CC BY 4.0. Its own data stops at level 14. */
export const S2_CLOUDLESS: TileSource = {
  id: 's2cloudless2016', label: 'Sentinel-2 cloudless 2016', maxZ: 14, minZ: 6,
  credit: 'EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017)',
  url: (t) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${t.z}/${t.y}/${t.x}.jpg`,
};
/** NASA's Black Marble: Earth's lights at night, composited from 2016. Shown on the night side. */
export const NIGHT: TileSource = {
  id: 'blackmarble2016', label: 'NASA Black Marble 2016 night lights', credit: 'NASA Global Imagery Browse Services (GIBS), part of NASA’s ESDIS', maxZ: 8, minZ: 4,
  url: (t) => `${GIBS}/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/${t.z}/${t.y}/${t.x}.png`,
};
/** USGS aerial and satellite imagery: sharp over the United States, absent elsewhere. Public domain. */
export const USGS: TileSource = {
  id: 'usgs', label: 'USGS aerial imagery', credit: 'Map services and data available from U.S. Geological Survey, National Geospatial Program', maxZ: 16, minZ: 13,
  url: (t) => `https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/${t.z}/${t.y}/${t.x}`,
};
/** Rough boxes round the United States (the lower 48, Alaska, Hawaii, Puerto Rico), degrees: [south, north, west, east]. Outside them the USGS map is not asked for. */
const US_BOXES: [number, number, number, number][] = [[24.4, 49.5, -125.1, -66.8], [51, 71.6, -170, -129.9], [18.8, 22.4, -160.4, -154.7], [17.8, 18.6, -67.4, -65.2]];
export function inUnitedStates(latRad: number, lonRad: number): boolean {
  const lat = (latRad * 180) / Math.PI, lon = (lonRad * 180) / Math.PI;
  return US_BOXES.some(([s, n, w, e]) => lat >= s && lat <= n && lon >= w && lon <= e);
}
/** The continuous level at which the aerial imagery starts to show over the ground map. */
export const AERIAL_FADE_START = USGS.minZ + 0.5;
/** First day of the daily view (NOAA-20 VIIRS in GIBS). */
export const DAILY_FIRST_DAY = '2018-01-05';

/** The UTC calendar day of a moment, as YYYY-MM-DD; null for times too far off for a calendar date. */
export function utcDay(ttDays: number): string | null {
  const d = ttToDate(ttDays);
  return d && d.getUTCFullYear() >= 1000 && d.getUTCFullYear() <= 9999 ? d.toISOString().slice(0, 10) : null;
}
const dayBefore = (day: string): string => new Date(Date.parse(`${day}T00:00:00Z`) - MS_PER_DAY).toISOString().slice(0, 10);

/**
 * The day whose satellite view to show for the day on the clock, or null when there is none. A day still
 * in progress is only partly photographed, so the day before stands in for it; days that have not
 * happened, and days before the satellite's record begins, have no view.
 */
export function dailyViewDay(clockDay: string, today: string): string | null {
  if (clockDay > today || clockDay < DAILY_FIRST_DAY) return null;
  const day = clockDay === today ? dayBefore(today) : clockDay;
  return day < DAILY_FIRST_DAY ? null : day;
}

export interface ImageryPlan {
  /** The day's satellite view: which day, and the level to draw it at. Null when there is no day to show. */
  daily: { day: string; z: number } | null;
  /** The cloud-free ground map: its level, and how strongly it is drawn over whatever is beneath (0 to 1). Null when it is not wanted yet. */
  ground: { z: number; opacity: number } | null;
  /** Aerial imagery over the United States, laid over the ground map close in. Null elsewhere and higher up. */
  aerial: { z: number; opacity: number } | null;
  /** The sharper map of night lights, drawn on the night side: its level and strength. Null when the built-in globe's lights are as sharp. */
  night: { z: number; opacity: number } | null;
  note: string;
  credit: string;
  source: string;
}
/** The detail level, counted continuously, at which the ground map starts to show through the day's clouds, and through the built-in globe when there is no day's view. */
export const GROUND_FADE_START = { overDaily: DAILY.maxZ + 1.5, overGlobe: S2_CLOUDLESS.minZ - 1 };
/** How many levels before it shows that the ground map starts loading, so it is there when wanted. */
export const GROUND_LEAD = 1.5;
/** The continuous level at which the sharper night lights start to replace the built-in globe's. */
export const NIGHT_FADE_START = NIGHT.minZ + 0.5;

/**
 * What to draw for a wanted level of detail. `level` is the continuous level that matches the screen
 * (it rises by one each time the camera's height halves); `clouds` is whether the visitor wants weather;
 * `steady` is false while the clock runs too fast for one day's view to mean anything.
 *
 * The day's view is drawn at every distance it exists for. The ground map is laid over it and fades in
 * over one level as the camera comes down, so the clouds thin out to show the ground instead of switching.
 */
export function planImagery(level: number, clockDay: string, today: string, clouds: boolean, steady: boolean, inUs = false): ImageryPlan | null {
  const day = clouds && steady ? dailyViewDay(clockDay, today) : null;
  const daily = day ? { day, z: Math.max(DAILY.minZ, Math.min(DAILY.maxZ, Math.ceil(level))) } : null;
  const start = day ? GROUND_FADE_START.overDaily : GROUND_FADE_START.overGlobe;
  const opacity = Math.max(0, Math.min(1, level - start));
  const ground = level > start - GROUND_LEAD ? { z: Math.max(S2_CLOUDLESS.minZ, Math.min(S2_CLOUDLESS.maxZ, Math.ceil(level))), opacity } : null;
  const nightOpacity = Math.max(0, Math.min(1, level - NIGHT_FADE_START));
  const night = level > NIGHT_FADE_START - GROUND_LEAD ? { z: Math.max(NIGHT.minZ, Math.min(NIGHT.maxZ, Math.ceil(level))), opacity: nightOpacity } : null;
  if (!daily && !(ground && opacity > 0)) {
    if (!ground && !night) return null;
    return { daily, ground, night, aerial: null, note: nightOpacity > 0 ? 'night lights composited from 2016' : '', credit: nightOpacity > 0 ? NIGHT.credit : '', source: nightOpacity > 0 ? NIGHT.label : '' };
  }
  const dayNote = day ? (day === clockDay ? `satellite view of ${day}, clouds as they were` : `satellite view of ${day}, the latest complete day`) : '';
  const groundNote = 'cloud-free composite, not a single day';
  const aerialOpacity = Math.max(0, Math.min(1, level - AERIAL_FADE_START));
  const aerial = inUs && level > AERIAL_FADE_START - GROUND_LEAD ? { z: Math.max(USGS.minZ, Math.min(USGS.maxZ, Math.ceil(level))), opacity: aerialOpacity } : null;
  const both = daily && opacity > 0 && opacity < 1;
  const plan: ImageryPlan = {
    daily, ground, night, aerial,
    note: both ? `${dayNote}, over a ${groundNote}` : opacity > 0 ? groundNote : dayNote,
    source: both ? `${DAILY.label} and ${S2_CLOUDLESS.label}` : opacity > 0 ? S2_CLOUDLESS.label : DAILY.label,
    // The ground map's licence asks for its credit whenever any of it is on screen.
    credit: both ? `${DAILY.credit}. ${S2_CLOUDLESS.credit}` : opacity > 0 ? (nightOpacity > 0 ? `${S2_CLOUDLESS.credit}. Night lights: ${NIGHT.credit}` : S2_CLOUDLESS.credit) : DAILY.credit,
  };
  if (aerial && aerialOpacity > 0) {
    plan.note = aerialOpacity < 1 ? `${plan.note}, with aerial imagery` : 'aerial imagery, not a single day';
    plan.source = aerialOpacity < 1 ? `${plan.source} and ${USGS.label}` : USGS.label;
    plan.credit = `${plan.credit}. ${USGS.credit}`;
  }
  return plan;
}

/** How strongly the close-up pictures are drawn for a globe this many pixels in radius: nothing while it is a dot, everything once it is a small disc. */
export function opacityForSize(radiusPx: number): number {
  const t = Math.max(0, Math.min(1, (radiusPx - 5) / 13));
  return t * t * (3 - 2 * t);
}
