export const STYLE_LABELS = {
  normal: 'Normal',
  anime: 'Anime',
  pixel: '3D Pixel Art',
  watercolor: 'Cat Air',
};
export const STYLE_NAMES = Object.keys(STYLE_LABELS);
// Keep the other renderers available for isolated tests and future work.
// The live match, including restored views and old links, uses this list.
export const DEFAULT_STYLE = 'anime';
export const MATCH_STYLES = [DEFAULT_STYLE, 'normal'];
export function matchStyle(name) {
  return MATCH_STYLES.includes(name) ? name : DEFAULT_STYLE;
}
