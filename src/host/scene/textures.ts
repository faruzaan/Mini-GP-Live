import * as THREE from 'three';
import type { CarConfig } from '../../shared/cars';

function canvas2d(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D not available');
  return { canvas, ctx };
}

function finishTexture(canvas: HTMLCanvasElement, anisotropy = 1): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createAsphaltTexture(anisotropy = 1): THREE.CanvasTexture {
  const { canvas, ctx } = canvas2d(512, 512);
  const rand = mulberry32(42);
  ctx.fillStyle = '#5d636d';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 26000; i += 1) {
    const x = rand() * 512;
    const y = rand() * 512;
    const size = rand() < 0.92 ? 1 : 2;
    const shade = 76 + Math.floor(rand() * 54);
    ctx.fillStyle = `rgba(${shade},${shade + 3},${shade + 8},${0.35 + rand() * 0.5})`;
    ctx.fillRect(x, y, size, size);
  }
  // Long, subtle tyre marks along the direction of travel.
  ctx.globalAlpha = 0.12;
  for (let i = 0; i < 14; i += 1) {
    const x = rand() * 512;
    ctx.fillStyle = i % 2 === 0 ? '#11151b' : '#555b64';
    ctx.fillRect(x, 0, 1 + rand() * 3, 512);
  }
  ctx.globalAlpha = 1;
  const texture = finishTexture(canvas, anisotropy);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

export function createCurbTexture(anisotropy = 1): THREE.CanvasTexture {
  const { canvas, ctx } = canvas2d(128, 128);
  ctx.fillStyle = '#f4f4ee';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#e5362f';
  ctx.fillRect(0, 0, 128, 64);
  ctx.globalAlpha = 0.2;
  for (let i = 0; i < 900; i += 1) {
    const shade = 40 + Math.random() * 80;
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
  }
  ctx.globalAlpha = 1;
  const texture = finishTexture(canvas, anisotropy);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

export function createCheckerTexture(anisotropy = 1): THREE.CanvasTexture {
  const { canvas, ctx } = canvas2d(256, 1024);
  const columns = 2;
  const rows = 16;
  const cellW = canvas.width / columns;
  const cellH = canvas.height / rows;
  for (let x = 0; x < columns; x += 1) {
    for (let y = 0; y < rows; y += 1) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#f4f5f3' : '#12151a';
      ctx.fillRect(x * cellW, y * cellH, cellW, cellH);
    }
  }
  const texture = finishTexture(canvas, anisotropy);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

export function createGlowTexture(hex: string, anisotropy = 1): THREE.CanvasTexture {
  const { canvas, ctx } = canvas2d(128, 128);
  const gradient = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255,255,255,0.95)');
  gradient.addColorStop(0.18, hex);
  gradient.addColorStop(0.55, `${hex}66`);
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  return finishTexture(canvas, anisotropy);
}

export function createNumberTexture(car: CarConfig, anisotropy = 1): THREE.CanvasTexture {
  const { canvas, ctx } = canvas2d(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  ctx.beginPath();
  ctx.arc(128, 128, 110, 0, Math.PI * 2);
  ctx.fillStyle = '#f7f7f2';
  ctx.fill();
  ctx.lineWidth = 18;
  ctx.strokeStyle = car.colorHex;
  ctx.stroke();
  ctx.fillStyle = '#0b0f16';
  ctx.font = '900 108px Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(car.number, 128, 136);
  return finishTexture(canvas, anisotropy);
}

export function createBannerTexture(anisotropy = 1): THREE.CanvasTexture {
  const { canvas, ctx } = canvas2d(2048, 320);
  const gradient = ctx.createLinearGradient(0, 0, 2048, 0);
  gradient.addColorStop(0, '#0a0e17');
  gradient.addColorStop(0.5, '#111827');
  gradient.addColorStop(1, '#0a0e17');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 2048, 320);

  ctx.fillStyle = '#ffd166';
  ctx.fillRect(0, 0, 2048, 7);
  ctx.fillRect(0, 313, 2048, 7);

  ctx.font = '900 126px Orbitron, Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f4f6fb';
  ctx.fillText('START  •  FINISH', 1024, 152);

  ctx.font = '700 42px Orbitron, Inter, sans-serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText('MINI GP LIVE', 1024, 248);

  // checkered flags at the edges
  for (let side = 0; side < 2; side += 1) {
    const startX = side === 0 ? 46 : 1950;
    for (let x = 0; x < 5; x += 1) {
      for (let y = 0; y < 3; y += 1) {
        ctx.fillStyle = (x + y) % 2 === 0 ? '#f4f6fb' : '#141924';
        ctx.fillRect(startX + x * 22, 118 + y * 22, 22, 22);
      }
    }
  }
  return finishTexture(canvas, anisotropy);
}

export function createAdWallTexture(anisotropy = 1): THREE.CanvasTexture {
  // Abstract LED/advertising panels. Deliberately wordless: the same wall is
  // seen from both sides, and mirrored type would look wrong. Separate readable
  // sponsor boards are used where orientation is controlled.
  const { canvas, ctx } = canvas2d(2048, 192);
  ctx.fillStyle = '#08101a';
  ctx.fillRect(0, 0, 2048, 192);
  const palettes = [
    ['#e8edf5', '#c72c36', '#f2c84a'],
    ['#1b2a3d', '#e8edf5', '#4d91ff'],
    ['#c72c36', '#f2c84a', '#e8edf5'],
    ['#f2c84a', '#0d1520', '#e8edf5'],
  ];
  const width = 256;
  for (let i = 0; i < 8; i += 1) {
    const x = i * width;
    const colors = palettes[i % palettes.length];
    ctx.fillStyle = colors[0];
    ctx.fillRect(x, 14, width, 164);
    ctx.fillStyle = colors[1];
    ctx.beginPath();
    ctx.moveTo(x + 14, 14);
    ctx.lineTo(x + 82, 14);
    ctx.lineTo(x + 36, 178);
    ctx.lineTo(x + 14, 178);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = colors[2];
    ctx.fillRect(x + width - 72, 14, 48, 164);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 3;
    for (let line = 0; line < 3; line += 1) {
      ctx.beginPath();
      ctx.moveTo(x + 96 + line * 26, 14);
      ctx.lineTo(x + 130 + line * 26, 178);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(x + width / 2 + 8, 96, 28, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(8,16,26,0.82)';
    ctx.fill();
    ctx.strokeStyle = colors[2];
    ctx.lineWidth = 5;
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.fillRect(0, 0, 2048, 5);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(0, 181, 2048, 11);
  const texture = finishTexture(canvas, anisotropy);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

export function createSignTexture(
  text: string,
  sub: string,
  color = '#ffd166',
  anisotropy = 1,
): THREE.CanvasTexture {
  const { canvas, ctx } = canvas2d(512, 224);
  ctx.fillStyle = '#080c14';
  ctx.fillRect(0, 0, 512, 224);
  ctx.strokeStyle = color;
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 502, 214);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 512, 9);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f5f7ff';
  ctx.font = '900 92px Orbitron, Inter, sans-serif';
  ctx.fillText(text, 256, 100);
  ctx.fillStyle = color;
  ctx.font = '700 31px Orbitron, Inter, sans-serif';
  ctx.fillText(sub, 256, 170);
  return finishTexture(canvas, anisotropy);
}

export function createUnderglowTexture(color: string, anisotropy = 1): THREE.CanvasTexture {
  const { canvas, ctx } = canvas2d(128, 128);
  const gradient = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  gradient.addColorStop(0, 'rgba(255,255,255,0.85)');
  gradient.addColorStop(0.2, color);
  gradient.addColorStop(0.6, `${color}55`);
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  return finishTexture(canvas, anisotropy);
}

export function createSmokeTexture(anisotropy = 1): THREE.CanvasTexture {
  const { canvas, ctx } = canvas2d(128, 128);
  const gradient = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  gradient.addColorStop(0, 'rgba(255,255,255,0.65)');
  gradient.addColorStop(0.45, 'rgba(210,216,226,0.24)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  return finishTexture(canvas, anisotropy);
}

export function makeSoftShadowTexture(anisotropy = 1): THREE.CanvasTexture {
  const { canvas, ctx } = canvas2d(128, 128);
  const gradient = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(0,0,0,0.55)');
  gradient.addColorStop(0.6, 'rgba(0,0,0,0.25)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  return finishTexture(canvas, anisotropy);
}

export { mulberry32 };
