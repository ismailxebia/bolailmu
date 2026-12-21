// The ball leaves above the forehead. Phase 1 is the end of the arm
// extension, so the wrists keep travelling after the ball is in flight.
export const THROW_IN_RELEASE = .37;
const EXTENSION = .46;
export const THROW_IN_END = EXTENSION + .32;

export function throwInPhase(seconds) {
  return seconds <= EXTENSION ? seconds / EXTENSION
    : 1 + (seconds - EXTENSION) / (THROW_IN_END - EXTENSION);
}
