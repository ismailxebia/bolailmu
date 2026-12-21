import { parkMap } from './park.js';
import { kampungMap } from './kampung.js';
import { makamMap } from './makam.js';
import { pesisirMap } from './pesisir.js';

// Playable maps, in the order the map button cycles through them.
export const MAP_LIST = [kampungMap, parkMap, makamMap, pesisirMap];
export const MAPS = Object.fromEntries(MAP_LIST.map((m) => [m.id, m]));
