/**
 * The site header's New clip, and the home page that answers it: what the home page offers to
 * do when asked (focus its paste box), while it shows. One per page load, the home page being
 * one.
 */
let answer: (() => void) | null = null;
/** New clip was pressed away from the home page, which answers once it shows. */
let pending = false;

/**
 * Asks for a new clip: the home page showing answers at once; otherwise `goHome` runs, and the
 * home page answers as it shows (`answerNewClip`).
 */
export function requestNewClip(goHome: () => void) {
  if (answer) return answer();
  pending = true;
  goHome();
}

/**
 * Answers New clip by `focus` while the caller shows (call it from an effect, returning what it
 * returns): at once if it was pressed on the way here.
 */
export function answerNewClip(focus: () => void): () => void {
  answer = focus;
  if (pending) {
    pending = false;
    focus();
  }
  return () => {
    if (answer === focus) answer = null;
  };
}
