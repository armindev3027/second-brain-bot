/**
 * scripts/build-webapp.js — Zero-Dependency Static Asset Builder for Telegram Mini App
 * Copies and bundles webapp/* into dist/* for `tgcloud push`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcDir = path.join(rootDir, 'webapp');
const distDir = path.join(rootDir, 'dist');

if (!fs.existsSync(distDir)) {
  fs.mkdirSync(distDir, { recursive: true });
}

const files = ['index.html', 'styles.css', 'app.js'];
for (const file of files) {
  const srcPath = path.join(srcDir, file);
  const dstPath = path.join(distDir, file);
  fs.copyFileSync(srcPath, dstPath);
}

console.log('✅ Telegram Mini App built successfully to dist/');
