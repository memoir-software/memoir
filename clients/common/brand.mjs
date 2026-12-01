// Shared by the Atlas build and the single-file Orb exporter.
import { readFile } from 'node:fs/promises';

export async function applyViewerBrand(template, viewer) {
  const [css, icon] = await Promise.all([
    readFile(new URL('./brand.css', import.meta.url), 'utf8'),
    readFile(new URL('../../public/icon.svg', import.meta.url)),
  ]);
  const head = `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${icon.toString('base64')}">
    <style>${css}</style>`;
  // The four-node symbol and the lowercase wordmark from the October 2026 homepage.
  const signature = `<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><path d="M6 24 10 8l12 4 4 12M6 24l16-12M10 8l16 16"/><circle cx="10" cy="8" r="2.5"/><circle cx="22" cy="12" r="2.5"/><circle cx="6" cy="24" r="2.5"/><circle cx="26" cy="24" r="2.5"/></svg><span>memoir</span><span class="viewer-name">${viewer}</span>`;
  return template.replace('<!-- Memoir brand -->', () => head)
    .replace('<!-- Memoir signature -->', () => signature);
}
