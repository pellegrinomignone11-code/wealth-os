// Phase 07 M6 (D150) — text follows the size the person chose on the device, up to 200 %. --u (tokens.css) is one pixel
// at the default size: every font size declared in pixels becomes a multiple of it, so the approved look does not move.
export const scaled = css => css.replace(/(font(?:-size)?|--t-[a-z]+):[^;}]*/g, rule => rule.replace(/(\d*\.?\d+)px/g, 'calc($1 * var(--u))'))
