// A shareable Orb: one memoir's shape with nothing that could identify it.
// The drawing keeps the tree, the other links between pages, a coarse recent
// flag and, for --growth, the order in which pages appear. Titles, names, page
// IDs, bodies, sources, dates and the memoir's name never enter it. Images and
// videos are painted from that drawing by a local headless browser.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { shapeOf } from './orb.mjs';

export const SHARE_FORMATS = ['html', 'png', 'gif', 'mp4', 'webm'];

export function shareFormat(out) {
  const ext = /\.([a-z0-9]+)$/i.exec(out ?? '')?.[1]?.toLowerCase();
  if (!SHARE_FORMATS.includes(ext)) throw Error('Name the shared file .mp4, .webm, .gif, .png or .html.');
  return ext;
}

// Pages are renumbered breadth first from the index, so a number says only where a page sits.
// With growth, b is the page's place in the server's listing, which current servers keep in
// the order pages were first written.
export function shareMemoir(snapshot, {growth = false} = {}) {
  const {nodes, links} = shapeOf(snapshot);
  if (!nodes.length) throw Error('This memoir has no pages to share yet.');
  let root = snapshot.pages.findIndex(page => page.id === snapshot.memoir?.index);
  if (root < 0) root = Math.max(0, nodes.findIndex(([parent]) => parent < 0));
  const kids = nodes.map(() => []);
  const parentOf = i => i === root ? -1 : nodes[i][0] >= 0 && nodes[i][0] !== i ? nodes[i][0] : root;
  nodes.forEach((_, i) => { if (i !== root) kids[parentOf(i)].push(i); });
  const order = [root], seen = new Set(order), hang = new Map();
  for (let next = 0; order.length < nodes.length || next < order.length;) {
    if (next === order.length) {
      // A page whose parents form a loop is drawn hanging from the index.
      const stray = nodes.findIndex((_, i) => !seen.has(i));
      hang.set(stray, root); seen.add(stray); order.push(stray);
    }
    for (const child of kids[order[next++]]) if (!seen.has(child)) { seen.add(child); order.push(child); }
  }
  const number = new Map(order.map((i, n) => [i, n]));
  const id = i => String(number.get(i) + 1);
  const pages = order.map(i => {
    const parent = hang.get(i) ?? parentOf(i), recent = nodes[i][1];
    return {id: id(i), t: '', p: parent < 0 ? null : id(parent), recent, u: recent ? 'recent' : 'undated', l: [],
      ...(growth && {b: i === root ? 0 : i < root ? i + 1 : i})};
  });
  for (const [a, b] of links) pages[number.get(a)].l.push([id(b), 0]);
  return {name: '', index: '1', portable: true, share: true, pages};
}

export function shareDrawing(snapshot, {growth = false, seconds = 12} = {}) {
  // generatedAt: null keeps the moment of export out of the file.
  return {generatedAt: null, cross: [],
    share: {growth, seconds, turn: 36000, grow: Math.round(seconds * 1000 * 0.72)},
    memoirs: {share: shareMemoir(snapshot, {growth})}};
}

// ---------- capture ----------

const BROWSERS = {
  darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'],
  win32: ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'],
};
const onPath = names => {
  for (const dir of (process.env.PATH ?? '').split(delimiter)) for (const name of names) {
    const file = join(dir, name);
    if (dir && existsSync(file)) return file;
  }
  return null;
};
export function findBrowser(given = process.env.MEMOIR_BROWSER) {
  if (given) return existsSync(given) ? given : null;
  return (BROWSERS[process.platform] ?? []).find(existsSync) ??
    onPath(['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge']);
}
export function findFfmpeg(given = process.env.MEMOIR_FFMPEG) {
  if (given) return existsSync(given) ? given : null;
  return onPath(process.platform === 'win32' ? ['ffmpeg.exe'] : ['ffmpeg']);
}

// The page runs on a clock the capture advances one frame at a time, so every
// frame is drawn completely whatever the speed of the computer.
const CLOCK = `(()=>{let t=0,q=[];
Object.defineProperty(performance,'now',{value:()=>t,configurable:true});
window.requestAnimationFrame=cb=>{q.push(cb);return q.length;};window.cancelAnimationFrame=()=>{};
window.__orbStep=ms=>{t+=ms;const run=q;q=[];for(const cb of run)cb(t);return t;};})();`;

async function devtools(url) {
  const ws = new WebSocket(url), pending = new Map(), waiters = [];
  let next = 0;
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(Error('The browser closed its debugging connection.')); });
  ws.onmessage = ({data}) => {
    const message = JSON.parse(data);
    if (message.id && pending.has(message.id)) {
      const {resolve, reject} = pending.get(message.id); pending.delete(message.id);
      if (message.error) reject(Error(message.error.message)); else resolve(message.result);
    } else for (const w of waiters.splice(0)) if (w.method === message.method) w.resolve(message.params); else waiters.push(w);
  };
  return {
    send: (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++next; pending.set(id, {resolve, reject}); ws.send(JSON.stringify({id, method, params}));
    }),
    once: method => new Promise(resolve => waiters.push({method, resolve})),
    close: () => ws.close(),
  };
}

function launch(browser, profile, width, height) {
  const child = spawn(browser, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile,
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-component-update',
    '--disable-sync', '--disable-extensions', '--disable-default-apps', '--no-pings', '--mute-audio', '--hide-scrollbars',
    '--force-device-scale-factor=1', '--window-size=' + width + ',' + height, 'about:blank'], {stdio: ['ignore', 'ignore', 'pipe']});
  const ready = new Promise((resolve, reject) => {
    let log = '';
    const timer = setTimeout(() => reject(Error('The browser did not start within 30 seconds.')), 30000);
    child.stderr.on('data', chunk => {
      log += chunk;
      const found = /DevTools listening on (ws:\/\/\S+)/.exec(log);
      if (found) { clearTimeout(timer); resolve(new URL(found[1]).port); }
    });
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('exit', () => { clearTimeout(timer); reject(Error('The browser stopped before it could draw the Orb.')); });
  });
  return {child, ready};
}

function encoder(ffmpeg, format, fps, width, file) {
  const video = {
    mp4: ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'medium', '-movflags', '+faststart'],
    webm: ['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuv420p', '-b:v', '0', '-crf', '32'],
    gif: ['-vf', `fps=${Math.min(fps, 15)},scale=${Math.min(width, 600)}:-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4`],
  }[format];
  const child = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-i', '-',
    ...video, '-an', '-map_metadata', '-1', '-fflags', '+bitexact', file], {stdio: ['pipe', 'ignore', 'pipe']});
  let log = '';
  child.stderr.on('data', chunk => { log += chunk; });
  const done = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', code => code === 0 ? resolve() : reject(Error('ffmpeg could not make the ' + format + ' file: ' + log.trim().slice(0, 400))));
  });
  return {child, done};
}

// Paints the share HTML in a headless browser and returns the image or video bytes.
export async function captureShare(html, {format, seconds = 12, fps = 30, width = 1080, height = 1080, browser, ffmpeg} = {}) {
  if (format === 'html') return Buffer.from(html);
  const chrome = findBrowser(browser);
  if (!chrome) throw Error('Saving an image or video needs Google Chrome, Chromium or Microsoft Edge on this computer. Point --browser at one, or save --out NAME.html and use its Save video button.');
  const ff = format === 'png' ? null : findFfmpeg(ffmpeg);
  if (format !== 'png' && !ff) throw Error('Saving a ' + format + ' needs ffmpeg (https://ffmpeg.org). Point --ffmpeg at it, or save a .png or .html instead.');
  width = Math.max(64, Math.round(width / 2) * 2); height = Math.max(64, Math.round(height / 2) * 2);
  const work = await mkdtemp(join(tmpdir(), 'memoir-orb-share-'));
  const page = join(work, 'orb.html'), result = join(work, 'out.' + format);
  await writeFile(page, html);
  const {child, ready} = launch(chrome, join(work, 'profile'), width, height);
  let cdp, enc;
  try {
    const port = await ready;
    const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
    const target = targets.find(t => t.type === 'page');
    if (!target) throw Error('The browser opened no page to draw in.');
    cdp = await devtools(target.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: false});
    await cdp.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'no-preference'}]});
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {source: CLOCK});
    const loaded = cdp.once('Page.loadEventFired');
    await cdp.send('Page.navigate', {url: pathToFileURL(page).href});
    await loaded;
    const evaluate = async expression => {
      const {result: value, exceptionDetails} = await cdp.send('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true});
      if (exceptionDetails) throw Error('The Orb could not draw: ' + (exceptionDetails.exception?.description ?? exceptionDetails.text));
      return value.value;
    };
    if (!await evaluate("typeof window.__orbStep==='function'&&document.documentElement.classList.contains('share')")) {
      throw Error('The Orb page did not open in its share view.');
    }
    const step = 1000 / fps, frames = Math.max(1, Math.round(seconds * fps));
    const frame = async () => Buffer.from((await evaluate(`__orbStep(${step});document.getElementById('cv').toDataURL('image/png')`)).split(',')[1], 'base64');
    if (format === 'png') {
      // The still is taken once the drawing has fully grown.
      let last;
      for (let i = 0; i < frames; i++) last = await frame();
      await writeFile(result, last);
    } else {
      enc = encoder(ff, format, fps, width, result);
      for (let i = 0; i < frames; i++) {
        const png = await frame();
        if (!enc.child.stdin.write(png)) await new Promise(resolve => enc.child.stdin.once('drain', resolve));
      }
      enc.child.stdin.end();
      await enc.done;
    }
    return await readFile(result);
  } finally {
    cdp?.close();
    if (enc && enc.child.exitCode === null) enc.child.kill();
    child.kill();
    await new Promise(resolve => child.exitCode !== null ? resolve() : child.once('exit', resolve));
    await rm(work, {recursive: true, force: true});
  }
}
