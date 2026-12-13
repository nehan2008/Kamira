import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const androidPublicDir = path.join(rootDir, 'android', 'app', 'src', 'main', 'assets', 'public');

if (!fs.existsSync(distDir)) {
  console.error('Missing dist/ directory. Run "npm run build" first.');
  process.exit(1);
}

fs.rmSync(androidPublicDir, { recursive: true, force: true });
fs.mkdirSync(androidPublicDir, { recursive: true });

fs.cpSync(distDir, androidPublicDir, {
  recursive: true,
  filter: (src) => {
    const rel = path.relative(distDir, src).replace(/\\/g, '/');
    return !rel.startsWith('assets/aistudio');
  },
});

console.log(`Synced offline web bundle from ${distDir} -> ${androidPublicDir}`);
