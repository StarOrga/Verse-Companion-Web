/**
 * Keeps an app-wide layer reachable while one element is in full screen (admin feedback #496).
 *
 * The Fullscreen API shows only the fullscreen element and what is inside it; everything else
 * of the page is not rendered at all. The feedback tool (the "Feedback am Ort" dock, the capture
 * flash) sits in the shell, so with the gallery lightbox in full screen an admin could neither
 * see nor use it. `followFullscreen` moves the element into the fullscreen element while it is
 * up and puts it back where it was (a comment marks the spot) when full screen ends. The element
 * keeps its Angular state, only its DOM parent changes.
 *
 * While inside, the element is taken out of the flow (`position: fixed`, no size): the
 * fullscreen element may be a grid or flex container (the lightbox is), and a guest box there
 * would shift its layout. The element's own layers are `position: fixed` already and keep
 * their viewport coordinates.
 *
 * A fullscreen element that cannot hold children (a video, an image, a canvas) is left alone.
 * Returns the function that stops following and puts the element back.
 */
const LEAF_TAGS = new Set(['VIDEO', 'IMG', 'CANVAS', 'IFRAME', 'AUDIO', 'EMBED', 'OBJECT', 'svg', 'SVG']);

/**
 * The inline styles a guest gets while it is inside the fullscreen element. The fixed box is a
 * stacking context of its own: 1400 is the dock's layer, above the popups (1300) and below the
 * CDK overlay container (1500, styles.scss), which `FullscreenOverlayContainer` moves in as well,
 * so a tooltip or a confirm of the guest still stands over it.
 */
const GUEST_STYLE: Readonly<Record<string, string>> = {
  position: 'fixed',
  top: '0',
  left: '0',
  width: '0',
  height: '0',
  'z-index': '1400',
};

export function followFullscreen(el: HTMLElement, doc: Document = el.ownerDocument): () => void {
  let home: Comment | null = null;
  let saved: Record<string, string> = {};

  const enter = (host: Element): void => {
    if (!home) {
      if (!el.parentNode) return;
      home = doc.createComment('fullscreen-follow');
      el.before(home);
      saved = {};
      for (const [prop, value] of Object.entries(GUEST_STYLE)) {
        saved[prop] = el.style.getPropertyValue(prop);
        el.style.setProperty(prop, value);
      }
    }
    host.appendChild(el);
  };

  const leave = (): void => {
    if (!home) return;
    if (home.isConnected) home.replaceWith(el);
    else {
      // Our old place is gone (the page around it was torn down): do not leave the element behind.
      home.remove();
      el.remove();
    }
    home = null;
    for (const [prop, value] of Object.entries(saved)) {
      if (value) el.style.setProperty(prop, value);
      else el.style.removeProperty(prop);
    }
    saved = {};
  };

  const place = (): void => {
    const fs = doc.fullscreenElement;
    if (fs && !LEAF_TAGS.has(fs.tagName) && (home || !fs.contains(el))) enter(fs);
    else leave();
  };

  doc.addEventListener('fullscreenchange', place);
  place();
  return () => {
    doc.removeEventListener('fullscreenchange', place);
    leave();
  };
}
