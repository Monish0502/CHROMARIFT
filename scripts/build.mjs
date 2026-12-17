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

  // Sync built assets & index.html into dist/ for local dev/preview and Actions
  await fs.copyFile(
    path.join(rootAssetsDir, 'game.js'),
    path.join(distAssetsDir, 'game.js')
  );
  await fs.copyFile(
    path.join(rootAssetsDir, 'game.css'),
    path.join(distAssetsDir, 'game.css')
  );
  await fs.copyFile(
    path.join(rootDir, 'index.html'),
    path.join(distDir, 'index.html')
  );
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve('scripts/build.mjs');
if (isMain) {
  buildGame(true)
    .then(() => {
      console.log('CHROMARIFT build complete -> assets/ & dist/');
      process.exit(0);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
