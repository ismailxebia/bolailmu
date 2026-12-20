import { parkMap } from './park.js';
import { kampungMap } from './kampung.js';
import { makamMap } from './makam.js';

// Playable maps, in the order the map button cycles through them.
export const MAP_LIST = [kampungMap, parkMap, makamMap];
export const MAPS = Object.fromEntries(MAP_LIST.map((m) => [m.id, m]));
