// @ts-check
/**
 * Tiny DOM helpers. Text is always set with textContent; nothing in the
 * extension assigns HTML strings to the DOM.
 */

/**
 * @param {string} id
 * @returns {HTMLElement}
 */
export function $(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} missing`);
  return el;
}

/**
 * Create an element with optional class, text and children.
 * @param {string} tag
 * @param {{ cls?: string, text?: string, attrs?: Record<string, string> }} [opts]
 * @param {(Node | string)[]} [children]
 * @returns {HTMLElement}
 */
export function h(tag, opts = {}, children = []) {
  const el = document.createElement(tag);
  if (opts.cls) el.className = opts.cls;
  if (opts.text !== undefined) el.textContent = opts.text;
  for (const [k, v] of Object.entries(opts.attrs || {})) el.setAttribute(k, v);
  for (const c of children) el.append(c);
  return el;
}

/**
 * Parse an SVG string produced by our own (escaping) exporter into a node.
 * DOMParser never executes scripts, and our SVG contains none.
 * @param {string} svg
 * @returns {Node}
 */
export function svgNode(svg) {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  return document.importNode(doc.documentElement, true);
}

/**
 * Trigger a download of generated content without the downloads permission.
 * @param {string} filename
 * @param {string} content
 * @param {string} mime
 */
export function download(filename, content, mime) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
