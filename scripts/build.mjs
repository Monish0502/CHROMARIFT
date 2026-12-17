import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as esbuild from 'esbuild-wasm';

const rootDir = process.cwd();
const distDir = path.join(rootDir, 'dist');
const assetsDir = path.join(distDir, 'assets');

export async function buildGame(minify = true) {
  await fs.mkdir(assetsDir, { recursive: true });

  await esbuild.build({
    entryPoints: [path.join(rootDir, 'src', 'main.ts')],
    bundle: true,
    format: 'esm',
    target: ['es2022'],
    outfile: path.join(assetsDir, 'game.js'),
    minify,
    sourcemap: !minify,
    logLevel: 'info',
  });

  const rawHtml = await fs.readFile(path.join(rootDir, 'index.html'), 'utf8');
  const builtHtml = rawHtml
    .replace(
      '</head>',
      '    <link rel="stylesheet" href="./assets/game.css" />\n  </head>'
    )
    .replace(
      '<script type="module" src="/src/main.ts"></script>',
      '<script type="module" src="./assets/game.js"></script>'
    );

  await fs.writeFile(path.join(distDir, 'index.html'), builtHtml, 'utf8');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve('scripts/build.mjs');
if (isMain) {
  buildGame(true)
    .then(() => {
      console.log('CHROMARIFT build complete -> dist/');
      process.exit(0);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
