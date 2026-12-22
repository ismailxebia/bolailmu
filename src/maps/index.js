import { parkMap } from './park.js';
import { kampungMap } from './kampung.js';
import { makamMap } from './makam.js';
import { pesisirMap } from './pesisir.js';
import { tehMap } from './teh.js';

// Playable maps in HUD menu order.
export const MAP_LIST = [kampungMap, parkMap, makamMap, pesisirMap, tehMap];
export const MAPS = Object.fromEntries(MAP_LIST.map((m) => [m.id, m]));
