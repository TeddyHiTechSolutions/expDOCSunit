import fs from 'fs';
import path from 'path';
import { build } from 'esbuild';

const rootDir = process.cwd();
const distDir = path.resolve(rootDir, 'dist');

async function buildProductionServer() {
  if (!fs.existsSync(distDir)) {
    fs.mkdirSync(distDir, { recursive: true });
  }

  await build({
    entryPoints: [path.resolve(rootDir, 'server.ts')],
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    external: ['vite', 'node:sqlite'],
    banner: {
      js: 'var __exportDocsImportMetaUrl = require("url").pathToFileURL(__filename).href;',
    },
    define: {
      'process.env.IS_PROD_BUNDLE': '"true"',
      'process.env.NODE_ENV': '"production"',
      'import.meta.url': '__exportDocsImportMetaUrl',
    },
    outfile: path.resolve(distDir, 'server.cjs'),
    logLevel: 'info',
  });

  // Copy PDFKit font metrics, ICC profiles, and standard font chunks next to dist/server.cjs
  // so PDF generation works inside dist/ without node_modules
  const pdfkitDataSrc = path.resolve(rootDir, 'node_modules/pdfkit/js/data');
  const pdfkitDataDest = path.resolve(distDir, 'data');
  if (!fs.existsSync(pdfkitDataSrc)) {
    throw new Error(`PDFKit font data directory not found at ${pdfkitDataSrc}`);
  }
  fs.cpSync(pdfkitDataSrc, pdfkitDataDest, { recursive: true, force: true });

  const pdfkitFontsSrc = path.resolve(rootDir, 'node_modules/pdfkit/js/standard-fonts');
  const pdfkitFontsDest = path.resolve(distDir, 'standard-fonts');
  if (!fs.existsSync(pdfkitFontsSrc)) {
    throw new Error(`PDFKit standard-fonts directory not found at ${pdfkitFontsSrc}`);
  }
  fs.cpSync(pdfkitFontsSrc, pdfkitFontsDest, { recursive: true, force: true });

  // Copy .env.example into dist/ for deployment reference
  const envExampleSrc = path.resolve(rootDir, '.env.example');
  if (fs.existsSync(envExampleSrc)) {
    fs.copyFileSync(envExampleSrc, path.resolve(distDir, '.env.example'));
  }

  // Generate standalone dist/package.json so `cd dist && npm start` and PDFKit subpath imports work independently
  const distPkg = {
    name: 'exportdocs-edms',
    private: true,
    version: '1.0.0',
    main: 'server.cjs',
    imports: {
      '#standard-fonts/*': './standard-fonts/*.cjs',
    },
    scripts: {
      start: 'node server.cjs',
    },
  };
  fs.writeFileSync(
    path.resolve(distDir, 'package.json'),
    `${JSON.stringify(distPkg, null, 2)}\n`,
    'utf8'
  );

  // Clean up legacy root server.js if present
  const legacyServerJs = path.resolve(rootDir, 'server.js');
  if (fs.existsSync(legacyServerJs)) {
    fs.rmSync(legacyServerJs, { force: true });
  }

  console.log('Standalone production server bundle created at dist/server.cjs');
}

buildProductionServer().catch((err) => {
  console.error('Failed to build standalone production server:', err);
  process.exit(1);
});
