import puppeteer from 'puppeteer-core';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';

export const EXTENSION_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
export const CHROMIUM = process.env.CHROMIUM_PATH || '/usr/bin/chromium';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function makeProfile() {
  return mkdtemp(path.join(tmpdir(), 'cdg-profile-'));
}

export async function removeProfile(dir) {
  await rm(dir, { recursive: true, force: true });
}

// Uruchamia Chromium z rozszerzeniem i zwraca { browser, sw, extensionId, process }.
// Przeglądarka jest uruchamiana bezpośrednio (a nie przez puppeteer.launch), bo
// flagi Puppeteera wyłączają przekazywanie adresów z innych procesów (link
// z innego programu). --ozone-platform=headless ukrywa okna.
export async function launch({ profile, lang = 'en', args = [] } = {}) {
  const portFile = path.join(profile, 'DevToolsActivePort');
  await rm(portFile, { force: true });
  const proc = spawn(CHROMIUM, [
    `--user-data-dir=${profile}`,
    '--ozone-platform=headless',
    '--remote-debugging-port=0',
    `--disable-extensions-except=${EXTENSION_PATH}`,
    `--load-extension=${EXTENSION_PATH}`,
    `--lang=${lang}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--password-store=basic',
    '--window-size=1280,900',
    ...args,
    'about:blank',
  ], { stdio: 'ignore', env: { ...process.env, LANGUAGE: lang, LC_ALL: lang === 'pl' ? 'pl_PL.UTF-8' : 'en_US.UTF-8' } });

  const port = await waitFor(async () => {
    try { return (await readFile(portFile, 'utf8')).split('\n')[0].trim() || null; } catch { return null; }
  }, { timeout: 15000 });
  if (!port) { proc.kill(); throw new Error('Chromium nie wystartował'); }
  const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null });

  const sw = await waitFor(async () => {
    for (const target of browser.targets()) {
      if (target.type() !== 'service_worker' || !target.url().startsWith('chrome-extension://')) continue;
      const worker = await target.worker();
      const name = await worker.evaluate(() => chrome.runtime.getManifest().default_locale && chrome.runtime.getManifest().background?.service_worker).catch(() => null);
      if (name === 'background.js' && await worker.evaluate(() => typeof chrome.tabGroups !== 'undefined' && chrome.runtime.getManifest().permissions.includes('tabGroups'))) {
        return { worker, url: target.url() };
      }
    }
    return null;
  }, { timeout: 15000, interval: 200 });
  if (!sw) { proc.kill(); throw new Error('Nie znaleziono service workera rozszerzenia'); }

  const close = async () => {
    const exited = new Promise((r) => proc.once('exit', r));
    await browser.close().catch(() => proc.kill());
    await Promise.race([exited, sleep(5000).then(() => proc.kill('SIGKILL'))]);
  };
  return { browser, sw: sw.worker, extensionId: new URL(sw.url).host, process: proc, close };
}

// Wywołuje funkcję w kontekście service workera rozszerzenia (ma dostęp do chrome.*).
export function inSW(sw, fn, ...args) {
  return sw.evaluate(fn, ...args);
}

// Prosty serwer HTTP ze stroną z linkami.
export async function startServer() {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><title>${req.url}</title>
      <a id="link" href="/target${Date.now()}" style="display:block;font-size:40px">link</a>
      <a id="blank" href="/blank${Date.now()}" target="_blank" style="display:block;font-size:40px">blank</a>`);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { server, base, close: () => new Promise((r) => server.close(r)) };
}

export async function waitFor(fn, { timeout = 5000, interval = 100 } = {}) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    last = await fn();
    if (last) return last;
    await sleep(interval);
  }
  return last;
}
