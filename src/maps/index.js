import { parkMap } from './park.js';
import { kampungMap } from './kampung.js';

// Playable maps, in the order the map button cycles through them.
export const MAP_LIST = [parkMap, kampungMap];
export const MAPS = Object.fromEntries(MAP_LIST.map((m) => [m.id, m]));
