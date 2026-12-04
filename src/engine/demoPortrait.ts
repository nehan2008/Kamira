export function generateDemoPortrait(srcCanvas: HTMLCanvasElement, w = 640, h = 800) {
  srcCanvas.width = w;
  srcCanvas.height = h;
  const c = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!c) return { lx: 0.41, ly: 0.42, rx: 0.59, ry: 0.42 };

  const bg = c.createRadialGradient(w * 0.5, h * 0.36, w * 0.05, w * 0.5, h * 0.45, w * 0.85);
  bg.addColorStop(0, '#4a3d33');
  bg.addColorStop(0.55, '#231d19');
  bg.addColorStop(1, '#0c0a09');
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);

  // Warm analog tungsten practical bokeh lights
  const bokehSpots: [number, number, number, string][] = [
    [0.14, 0.22, 18, 'rgba(255, 205, 130, 0.62)'],
    [0.84, 0.26, 22, 'rgba(251, 176, 98, 0.52)'],
    [0.18, 0.64, 15, 'rgba(234, 156, 88, 0.48)'],
    [0.86, 0.58, 19, 'rgba(244, 132, 102, 0.46)'],
  ];
  for (const [bx, by, br, col] of bokehSpots) {
    const g = c.createRadialGradient(w * bx, h * by, 1, w * bx, h * by, br);
    g.addColorStop(0, '#fff7ed');
    g.addColorStop(0.45, col);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(w * bx, h * by, br, 0, Math.PI * 2);
    c.fill();
  }

  const rim = c.createRadialGradient(w * 0.5, h * 0.41, w * 0.14, w * 0.5, h * 0.41, w * 0.42);
  rim.addColorStop(0, 'rgba(248, 228, 198, 0.24)');
  rim.addColorStop(1, 'rgba(248, 228, 198, 0)');
  c.fillStyle = rim;
  c.fillRect(0, 0, w, h);

  // Coat & collar
  c.fillStyle = '#1b1815';
  c.beginPath();
  c.ellipse(w * 0.5, h * 0.94, w * 0.44, h * 0.26, 0, Math.PI, Math.PI * 2);
  c.fill();

  c.fillStyle = '#dfd7ca';
  c.beginPath();
  c.moveTo(w * 0.38, h * 0.72);
  c.lineTo(w * 0.5, h * 0.88);
  c.lineTo(w * 0.62, h * 0.72);
  c.closePath();
  c.fill();

  const neckGrad = c.createLinearGradient(w * 0.41, 0, w * 0.59, 0);
  neckGrad.addColorStop(0, '#8d644c');
  neckGrad.addColorStop(0.45, '#c99778');
  neckGrad.addColorStop(1, '#7a523c');
  c.fillStyle = neckGrad;
  c.fillRect(w * 0.425, h * 0.58, w * 0.15, h * 0.18);

  c.fillStyle = 'rgba(35, 20, 14, 0.38)';
  c.beginPath();
  c.ellipse(w * 0.5, h * 0.61, w * 0.11, h * 0.045, 0, 0, Math.PI * 2);
  c.fill();

  c.fillStyle = '#b48265';
  c.beginPath();
  c.ellipse(w * 0.305, h * 0.44, w * 0.028, w * 0.056, -0.1, 0, Math.PI * 2);
  c.ellipse(w * 0.695, h * 0.44, w * 0.028, w * 0.056, 0.1, 0, Math.PI * 2);
  c.fill();

  const faceGrad = c.createRadialGradient(w * 0.45, h * 0.37, w * 0.02, w * 0.5, h * 0.43, w * 0.25);
  faceGrad.addColorStop(0, '#f3cbb0');
  faceGrad.addColorStop(0.55, '#d49e7e');
  faceGrad.addColorStop(0.88, '#9d6c50');
  faceGrad.addColorStop(1, '#6f4833');
  c.fillStyle = faceGrad;
  c.beginPath();
  c.ellipse(w * 0.5, h * 0.425, w * 0.195, h * 0.225, 0, 0, Math.PI * 2);
  c.fill();

  c.fillStyle = 'rgba(255, 236, 220, 0.22)';
  c.beginPath();
  c.ellipse(w * 0.4, h * 0.47, w * 0.045, w * 0.028, -0.25, 0, Math.PI * 2);
  c.ellipse(w * 0.6, h * 0.47, w * 0.045, w * 0.028, 0.25, 0, Math.PI * 2);
  c.fill();

  c.fillStyle = '#181517';
  c.beginPath();
  c.ellipse(w * 0.5, h * 0.255, w * 0.21, h * 0.105, 0, Math.PI, Math.PI * 2);
  c.fill();
  for (let i = -5; i <= 5; i++) {
    c.beginPath();
    c.arc(w * (0.5 + i * 0.032), h * (0.235 + Math.abs(i) * 0.008), w * 0.048, 0, Math.PI * 2);
    c.fill();
  }

  c.strokeStyle = '#231b18';
  c.lineWidth = w * 0.014;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(w * 0.355, h * 0.382);
  c.quadraticCurveTo(w * 0.41, h * 0.368, w * 0.455, h * 0.384);
  c.moveTo(w * 0.545, h * 0.384);
  c.quadraticCurveTo(w * 0.59, h * 0.368, w * 0.645, h * 0.382);
  c.stroke();

  const drawEye = (ex: number, ey: number) => {
    c.fillStyle = 'rgba(65, 38, 28, 0.28)';
    c.beginPath();
    c.ellipse(ex, ey, w * 0.048, w * 0.028, 0, 0, Math.PI * 2);
    c.fill();

    c.fillStyle = '#f8fafc';
    c.beginPath();
    c.ellipse(ex, ey, w * 0.038, w * 0.019, 0, 0, Math.PI * 2);
    c.fill();

    c.fillStyle = '#3b281e';
    c.beginPath();
    c.arc(ex, ey, w * 0.0165, 0, Math.PI * 2);
    c.fill();

    c.fillStyle = '#090a0d';
    c.beginPath();
    c.arc(ex, ey, w * 0.0085, 0, Math.PI * 2);
    c.fill();

    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(ex - w * 0.005, ey - w * 0.005, w * 0.0038, 0, Math.PI * 2);
    c.fill();

    c.strokeStyle = '#1b1412';
    c.lineWidth = w * 0.006;
    c.beginPath();
    c.ellipse(ex, ey, w * 0.039, w * 0.019, 0, Math.PI * 1.08, Math.PI * 1.92);
    c.stroke();
  };

  drawEye(w * 0.41, h * 0.42);
  drawEye(w * 0.59, h * 0.42);

  c.strokeStyle = 'rgba(92, 56, 38, 0.48)';
  c.lineWidth = w * 0.008;
  c.beginPath();
  c.moveTo(w * 0.488, h * 0.42);
  c.lineTo(w * 0.482, h * 0.495);
  c.quadraticCurveTo(w * 0.5, h * 0.512, w * 0.518, h * 0.495);
  c.stroke();

  c.fillStyle = 'rgba(255, 232, 214, 0.35)';
  c.beginPath();
  c.arc(w * 0.5, h * 0.492, w * 0.014, 0, Math.PI * 2);
  c.fill();

  c.fillStyle = '#9e584c';
  c.beginPath();
  c.ellipse(w * 0.5, h * 0.555, w * 0.056, w * 0.014, 0, 0, Math.PI * 2);
  c.fill();

  c.strokeStyle = '#5e2f28';
  c.lineWidth = w * 0.0045;
  c.beginPath();
  c.moveTo(w * 0.444, h * 0.554);
  c.quadraticCurveTo(w * 0.5, h * 0.56, w * 0.556, h * 0.554);
  c.stroke();

  return detectPupils(srcCanvas);
}

export function detectPupils(srcCanvas: HTMLCanvasElement) {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  if (w < 32 || h < 32) return { lx: 0.41, ly: 0.42, rx: 0.59, ry: 0.42 };
  const c = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!c) return { lx: 0.41, ly: 0.42, rx: 0.59, ry: 0.42 };
  const img = c.getImageData(0, 0, w, h).data;

  const findDarkest = (x0: number, x1: number, y0: number, y1: number) => {
    let bestScore = Infinity;
    let bx = (x0 + x1) * 0.5;
    let by = (y0 + y1) * 0.5;
    const step = Math.max(1, Math.floor(w / 160));
    for (let y = Math.floor(y0 * h); y < Math.floor(y1 * h); y += step) {
      for (let x = Math.floor(x0 * w); x < Math.floor(x1 * w); x += step) {
        const i = (y * w + x) * 4;
        const l = 0.299 * img[i] + 0.587 * img[i + 1] + 0.114 * img[i + 2];
        const dx = (x / w - (x0 + x1) * 0.5) * 140;
        const dy = (y / h - (y0 + y1) * 0.5) * 140;
        const score = l + Math.hypot(dx, dy);
        if (score < bestScore) {
          bestScore = score;
          bx = x / w;
          by = y / h;
        }
      }
    }
    return [bx, by];
  };

  const [lx, ly] = findDarkest(0.26, 0.47, 0.3, 0.52);
  const [rx, ry] = findDarkest(0.53, 0.74, 0.3, 0.52);
  return { lx, ly, rx, ry };
}
