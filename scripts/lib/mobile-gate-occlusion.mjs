/** Runs inside the audited page (serialised by scripts/mobile-gate.mjs): keep it self-contained. */
export function pageOcclusionAudit(opts) {
  const findings = [];
  const dedupe = new Set();
  const INTERACTIVE =
    'a[href],button,input:not([type="hidden"]),select,textarea,summary,' +
    '[role="button"],[role="link"],[role="tab"],[role="switch"],[role="checkbox"],[role="radio"],[role="menuitem"],' +
    '[tabindex]:not([tabindex="-1"])';

  function cssPath(el) {
    if (!el || el.nodeType !== 1) return null;
    const parts = [];
    let node = el;
    let depth = 0;
    while (node && node.nodeType === 1 && depth < 5) {
      let part = node.tagName.toLowerCase();
      if (node.id) { parts.unshift(part + '#' + node.id); break; }
      const cls = (node.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean).slice(0, 2);
      if (cls.length) part += '.' + cls.join('.');
      parts.unshift(part);
      node = node.parentElement;
      depth++;
    }
    return parts.join(' > ');
  }
  function label(el) {
    const t = (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').trim();
    return t.length > 40 ? t.slice(0, 37) + '…' : t;
  }

  // An open modal/overlay legitimately covers the page behind it.
  const overlay = document.querySelector(
    'dialog[open],[role="dialog"]:not([aria-hidden="true"]),[role="alertdialog"],.cdk-overlay-pane,.cdk-global-scrollblock',
  );
  if (overlay) return { findings: findings, skipped: 'overlay-open' };

  /** Scrolled out of its own strip (a tab row that scrolls sideways): not on screen, so nothing covers it. */
  function clippedAway(el, x, y) {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (!/auto|scroll/.test(getComputedStyle(p).overflowX + getComputedStyle(p).overflowY)) continue;
      const b = p.getBoundingClientRect();
      if (x < b.left || x > b.right || y < b.top || y > b.bottom) return true;
    }
    return false;
  }
  function freeWhenScrolled(el) {
    const x = window.scrollX;
    const y = window.scrollY;
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    window.scrollTo({ left: x, top: y, behavior: 'instant' });
    return !!top && (top === el || el.contains(top) || top.contains(el));
  }

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const controls = document.querySelectorAll(INTERACTIVE);
  for (let i = 0; i < controls.length; i++) {
    const el = controls[i];
    if (el.disabled) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
    if (el.closest('[aria-hidden="true"],[inert]')) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    if (r.bottom <= 2 || r.top >= vh - 2 || r.right <= 2 || r.left >= vw - 2) continue;
    const cx = Math.min(Math.max(r.left + r.width / 2, 2), vw - 2);
    const cy = Math.min(Math.max(r.top + r.height / 2, 2), vh - 2);
    if (cy < r.top - 1 || cy > r.bottom + 1) continue; // center scrolled out of view
    if (clippedAway(el, cx, cy)) continue;
    const top = document.elementFromPoint(cx, cy);
    if (!top || top === el || el.contains(top) || top.contains(el)) continue;
    let anc = top;
    let kind = 'overlapping-content';
    let coverer = top;
    while (anc && anc !== document.documentElement) {
      const pos = getComputedStyle(anc).position;
      if (pos === 'fixed' || pos === 'sticky') { kind = 'fixed-overlay-covers-control'; coverer = anc; break; }
      anc = anc.parentElement;
    }
    const key = kind + '|' + cssPath(el);
    if (dedupe.has(key)) continue;
    // Every sticky header covers what scrolls under it. The defect is a control that stays covered wherever the page
    // is scrolled to, so try the middle of the screen before calling it out.
    if (kind === 'fixed-overlay-covers-control' && freeWhenScrolled(el)) continue;
    dedupe.add(key);
    findings.push({
      check: kind,
      message:
        (kind === 'fixed-overlay-covers-control' ? 'fixed/sticky element ' : 'another element ') +
        '"' + cssPath(coverer) + '" covers this control at its center point',
      selector: cssPath(el),
      text: label(el),
      detail: cssPath(coverer),
      scrollY: Math.round(window.scrollY),
    });
    if (findings.length >= opts.maxFindingsPerCheck * 2) break;
  }
  return { findings: findings, skipped: null };
}
