import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as esbuild from 'esbuild-wasm';

const rootDir = process.cwd();
const rootAssetsDir = path.join(rootDir, 'assets');
const distDir = path.join(rootDir, 'dist');
const distAssetsDir = path.join(distDir, 'assets');

export async function buildGame(minify = true) {
  await fs.mkdir(rootAssetsDir, { recursive: true });
  await fs.mkdir(distAssetsDir, { recursive: true });

  // 1. Standard ESM bundle for Web & GitHub Pages
  await esbuild.build({
    entryPoints: [path.join(rootDir, 'src', 'main.ts')],
    bundle: true,
    format: 'esm',
    target: ['es2022'],
    outfile: path.join(rootAssetsDir, 'game.js'),
    minify,
    sourcemap: false,
    logLevel: 'info',
  });

  // 2. Self-contained single-file offline HTML (IIFE works even over file://)
  const iifeResult = await esbuild.build({
    entryPoints: [path.join(rootDir, 'src', 'main.ts')],
    bundle: true,
    format: 'iife',
    target: ['es2020'],
    outdir: rootAssetsDir,
    write: false,
    minify: true,
    sourcemap: false,
    logLevel: 'silent',
  });

  let inlineJs = '';
  let inlineCss = '';
  for (const f of iifeResult.outputFiles) {
    if (f.path.endsWith('.js')) inlineJs = f.text;
    else if (f.path.endsWith('.css')) inlineCss = f.text;
  }

  const rawHtml = await fs.readFile(path.join(rootDir, 'index.html'), 'utf8');
  const safeJs = inlineJs.replace(/<\/script/gi, '<\\/script');
  const offlineHtml = rawHtml
    .replace('<link rel="manifest" href="./manifest.webmanifest" />', '')
    .replace(
      '<link rel="stylesheet" href="./assets/game.css" />',
      `<style>\n${inlineCss}\n</style>`
    )
    .replace(
      '<script type="module" src="./assets/game.js"></script>',
      `<script>\n${safeJs}\n</script>`
    );

  await fs.writeFile(
    path.join(rootAssetsDir, 'CHROMARIFT-offline.html'),
    offlineHtml,
    'utf8'
  );

  // 3. Sync everything to dist/ for local dev & GitHub Actions Pages
  const assetFiles = await fs.readdir(rootAssetsDir);
  for (const file of assetFiles) {
    await fs.copyFile(
      path.join(rootAssetsDir, file),
      path.join(distAssetsDir, file)
    );
  }
  await fs.copyFile(
    path.join(rootDir, 'index.html'),
    path.join(distDir, 'index.html')
  );
  for (const rootStatic of ['manifest.webmanifest', 'sw.js']) {
    try {
      await fs.copyFile(
        path.join(rootDir, rootStatic),
        path.join(distDir, rootStatic)
      );
    } catch {
      // Optional during incremental builds
    }
  }
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve('scripts/build.mjs');
if (isMain) {
  buildGame(true)
    .then(() => {
      console.log('CHROMARIFT build complete -> assets/ (including offline HTML) & dist/');
      process.exit(0);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
