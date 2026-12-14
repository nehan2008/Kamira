import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const app = express();
app.use(express.json({ limit: '8mb' }));

function createAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const AVAILABLE_MODES = [
  'super8', 'polaroid79', 'disposable96', 'vhs87', 'vhs_hifi', 'vhs_wide',
  'kodak_gold', 'kodak_portra', 'kodachrome64',
  'film_grain', 'light_leaks', 'monochrome_film', 'cinematic_teal_amber',
  'noir', 'warmth', 'colour_grading', 'split_toning',
  'tonal_contrast', 'vignette', 'comic_book',
  'mono', 'phosphor', 'amber', 'invert', 'braille', 'sketch',
  'claymation', 'pixel_hush', 'pixel16', 'ps1', 'gameboy', 'dither_noir',
  'cyberpunk', 'thermal'
];

const RETRO_SHIFT_PROFILES = ['off', 'kodachrome_drift', 'super8_celluloid', 'vhs_magnetics', 'chromatic_prism'];

app.post('/api/analyze-scene', async (req, res) => {
  try {
    const ai = createAiClient();
    if (!ai) {
      res.status(500).json({ error: 'Gemini API key is not configured in Secrets.' });
      return;
    }

    const { imageBase64, mimeType = 'image/jpeg' } = req.body ?? {};
    if (typeof imageBase64 !== 'string' || imageBase64.length < 32) {
      res.status(400).json({ error: 'Valid base64 viewfinder image is required.' });
      return;
    }

    const cleanData = imageBase64.replace(/^data:image\/\w+;base64,/, '');

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: typeof mimeType === 'string' && mimeType.startsWith('image/') ? mimeType : 'image/jpeg',
              data: cleanData,
            },
          },
          {
            text:
              'You are a master analog cinematographer and darkroom colorist. ' +
              'Inspect the lighting, contrast, skin tones, highlights, and mood of this camera viewfinder frame. ' +
              'Recommend the ideal vintage film stock filter and analog camera calibration from the allowed choices.\n' +
              `Allowed mode values: ${AVAILABLE_MODES.join(', ')}.\n` +
              `Allowed retroShift values: ${RETRO_SHIFT_PROFILES.join(', ')}.`,
          },
        ],
      },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            stockTitle: {
              type: Type.STRING,
              description: 'Evocative short film recipe name (2-4 words, e.g. Golden Kodak Portra).',
            },
            lightDiagnosis: {
              type: Type.STRING,
              description: 'Concise 1-sentence light meter assessment of the scene.',
            },
            mode: {
              type: Type.STRING,
              description: 'Exact filter mode ID from the allowed mode values list.',
            },
            retroShift: {
              type: Type.STRING,
              description: 'Exact retroShift profile ID from the allowed retroShift values list.',
            },
            exposureEv: {
              type: Type.NUMBER,
              description: 'Exposure compensation in EV from -2.0 to +2.0.',
            },
            contrast: {
              type: Type.NUMBER,
              description: 'Tone contrast adjustment from -40 to +45.',
            },
            temperature: {
              type: Type.NUMBER,
              description: 'Color temperature warmth adjustment from -45 to +55.',
            },
            grainIso: {
              type: Type.INTEGER,
              description: 'Recommended ISO grain level: 100, 400, 800, or 3200.',
            },
            halation: {
              type: Type.INTEGER,
              description: 'Halation intensity 0 to 80.',
            },
            vignette: {
              type: Type.INTEGER,
              description: 'Vignette intensity 0 to 70.',
            },
            captionNote: {
              type: Type.STRING,
              description: 'Short 4-7 word contact-sheet stamp note.',
            },
          },
          required: [
            'stockTitle',
            'lightDiagnosis',
            'mode',
            'retroShift',
            'exposureEv',
            'contrast',
            'temperature',
            'grainIso',
            'halation',
            'vignette',
            'captionNote',
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    if (!AVAILABLE_MODES.includes(parsed.mode)) {
      parsed.mode = 'kodak_gold';
    }
    if (!RETRO_SHIFT_PROFILES.includes(parsed.retroShift)) {
      parsed.retroShift = 'kodachrome_drift';
    }
    res.json(parsed);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to analyze frame with Gemini.';
    console.error('Gemini /api/analyze-scene error:', err);
    res.status(502).json({ error: message });
  }
});

app.post('/api/caption-frame', async (req, res) => {
  try {
    const ai = createAiClient();
    if (!ai) {
      res.status(500).json({ error: 'Gemini API key is not configured in Secrets.' });
      return;
    }

    const { imageBase64, mimeType = 'image/jpeg', filmMode = 'super8' } = req.body ?? {};
    if (typeof imageBase64 !== 'string' || imageBase64.length < 32) {
      res.status(400).json({ error: 'Valid base64 image is required.' });
      return;
    }
    const cleanData = imageBase64.replace(/^data:image\/\w+;base64,/, '');

    const response = await ai.models.generateContent({
      model: 'gemini-3.1-flash-lite',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: typeof mimeType === 'string' && mimeType.startsWith('image/') ? mimeType : 'image/jpeg',
              data: cleanData,
            },
          },
          {
            text: `Write a short, poetic 35mm contact-sheet caption (max 8 words, no hashtags, no quotes) matching a "${filmMode}" aesthetic for this frame.`,
          },
        ],
      },
    });

    const caption = (response.text ?? '').trim().replace(/^["']|["']$/g, '').slice(0, 72);
    res.json({ caption: caption || '35MM FRAME // ARCHIVE' });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to caption frame with Gemini.';
    console.error('Gemini /api/caption-frame error:', err);
    res.status(502).json({ error: message });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false, watch: null },
      appType: 'spa',
    });
    // Middleware mode with hmr/ws disabled still emits /@vite/client which attempts a WebSocket
    // connection to hmrPort 24678. Serve a compatible ESM shim with CSS style helpers and no WS.
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript');
      res.send([
        'import "/@vite/env";',
        'const sheetsMap = new Map();',
        'const linkSheetsMap = new Map();',
        'if ("document" in globalThis) {',
        '  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {',
        '    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);',
        '  });',
        '  document.querySelectorAll(\'link[rel="stylesheet"][data-vite-dev-id]\').forEach((el) => {',
        '    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);',
        '  });',
        '}',
        'let lastInsertedStyle;',
        'export function updateStyle(id, content) {',
        '  if (linkSheetsMap.has(id)) return;',
        '  let style = sheetsMap.get(id);',
        '  if (!style) {',
        '    style = document.createElement("style");',
        '    style.setAttribute("type", "text/css");',
        '    style.setAttribute("data-vite-dev-id", id);',
        '    style.textContent = content;',
        '    if (!lastInsertedStyle) {',
        '      document.head.appendChild(style);',
        '      setTimeout(() => { lastInsertedStyle = void 0; }, 0);',
        '    } else {',
        '      lastInsertedStyle.insertAdjacentElement("afterend", style);',
        '    }',
        '    lastInsertedStyle = style;',
        '  } else if (style.textContent !== content) {',
        '    style.textContent = content;',
        '  }',
        '  sheetsMap.set(id, style);',
        '}',
        'export function removeStyle(id) {',
        '  if (linkSheetsMap.has(id)) {',
        '    document.querySelectorAll(\'link[rel="stylesheet"][data-vite-dev-id="\' + CSS.escape(id) + \'"]\').forEach((el) => el.remove());',
        '    linkSheetsMap.delete(id);',
        '  }',
        '  const style = sheetsMap.get(id);',
        '  if (style) {',
        '    document.head.removeChild(style);',
        '    sheetsMap.delete(id);',
        '  }',
        '}',
        'const noop = () => {};',
        'export function createHotContext() {',
        '  return {',
        '    data: {},',
        '    accept: noop,',
        '    acceptExports: noop,',
        '    dispose: noop,',
        '    prune: noop,',
        '    invalidate: noop,',
        '    decline: noop,',
        '    on: noop,',
        '    off: noop,',
        '    send: noop,',
        '  };',
        '}',
        'export function injectQuery(url, queryToInject) {',
        '  if (url[0] !== "." && url[0] !== "/") return url;',
        '  const pathname = url.replace(/[?#].*$/, "");',
        '  const { search, hash } = new URL(url, "http://vite.dev");',
        '  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");',
        '}',
        'export class ErrorOverlay {}',
      ].join('\n'));
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Kamira Vintage Film Lab listening on http://localhost:${PORT}`);
  });
}

startServer();
