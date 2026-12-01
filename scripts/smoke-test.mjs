/**
 * End-to-end smoke test against a running server.
 *
 *   npm run smoke
 *   BASE_URL=https://your-domain.example npm run smoke
 *
 * Requires a Chromium binary. Set CHROME_PATH if Chrome is not at the default
 * Playwright/Chrome location.
 */
import { chromium } from 'playwright-core';
import { io } from 'socket.io-client';

const base = (process.env.BASE_URL || 'http://127.0.0.1:3300').replace(/\/+$/, '');
const chromePath = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

console.log(`[smoke] base: ${base}`);

// 1. Socket.IO must upgrade to a real WebSocket.
await new Promise((resolve, reject) => {
  const socket = io(base, { transports: ['websocket'], reconnection: false, timeout: 10000 });
  const timer = setTimeout(() => {
    socket.close();
    reject(new Error('WebSocket transport timed out'));
  }, 12000);
  socket.on('connect', () => {
    clearTimeout(timer);
    assert(socket.io.engine.transport.name === 'websocket', 'transport is not websocket');
    socket.close();
    resolve();
  });
  socket.on('connect_error', (error) => {
    clearTimeout(timer);
    reject(error);
  });
});
console.log('[smoke] websocket ok');

const browser = await chromium.launch({
  executablePath: chromePath,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-webgl', '--ignore-gpu-blocklist'],
});

const errors = [];
const host = await browser.newPage({ viewport: { width: 1280, height: 720 } });
host.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`host: ${msg.text()}`);
});
host.on('pageerror', (error) => errors.push(`host: ${error.message}`));

const player = await browser.newPage({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});
player.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`player: ${msg.text()}`);
});
player.on('pageerror', (error) => errors.push(`player: ${error.message}`));

try {
  await host.goto(`${base}/?qa=1`, { waitUntil: 'domcontentloaded' });
  await host.waitForFunction(() => typeof window.__miniRaceFreeze === 'function', { timeout: 30000 });
  // Pause software WebGL rendering on the headless box; DOM and Socket.IO keep
  // running, so the game logic can still be tested.
  await host.evaluate(() => window.__miniRaceFreeze?.());
  await host.waitForFunction(
    () => document.querySelector('#room-code')?.textContent !== '----',
    { timeout: 30000 },
  );
  const room = (await host.locator('#room-code').textContent()).trim();
  assert(/^[A-Z0-9]{4}$/.test(room), 'invalid room code');
  const joinUrl = (await host.locator('#join-url').textContent()).trim();
  assert(joinUrl.includes(`/play?room=${room}`), 'QR URL does not contain the room');
  console.log(`[smoke] room ${room} ok`);

  await player.goto(`${base}/play?room=${room}`, { waitUntil: 'domcontentloaded' });
  await player.waitForSelector('#pick:not([hidden])', { timeout: 30000 });
  await player.locator('[data-car="merah"]').click();
  await player.waitForTimeout(350);
  assert(await player.locator('#pick-note').isVisible(), 'pick confirmation missing');

  await host.locator('#start-btn').click();
  await player.waitForTimeout(5600);
  await player.bringToFront();
  assert(
    (await player.locator('#p-status').textContent()).includes('Tap'),
    'player did not enter racing state',
  );

  for (let i = 0; i < 35; i += 1) {
    await player.locator('#boost').dispatchEvent('pointerdown');
    await player.waitForTimeout(50);
  }
  await player.waitForTimeout(700);
  const energy = await player.locator('#energy-pct').textContent();
  assert(energy !== '0%', 'boost energy did not increase');
  assert((await player.locator('#p-supporters').textContent()).includes('1'), 'supporter count wrong');
  console.log(`[smoke] boost ok (${energy})`);

  await host.bringToFront();
  await host.keyboard.press('r');
  await host.waitForTimeout(1000);
  assert(await host.locator('#lobby').isVisible(), 'reset did not return to lobby');
  console.log('[smoke] reset ok');

  assert(errors.length === 0, `browser errors: ${errors.join('; ')}`);
  console.log('[smoke] PASS');
} finally {
  await browser.close();
  await delay(100);
}
