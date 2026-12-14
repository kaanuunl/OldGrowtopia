/**
 * Page background.
 *
 * One fixed layer with two soft radial glows (blue and teal), like the light
 * of a Growtopia night sky. The faint 32px block grid lives on the body
 * itself (`globals.css`).
 *
 * The earlier blurred blobs used `filter: blur(130px)` on large elements,
 * which is expensive to paint on phones; plain gradients look the same and
 * cost nothing. Nothing is downloaded.
 */
export function WorldBackdrop() {
  return <div aria-hidden className="world-backdrop" />;
}
