import * as fs from 'node:fs/promises';
import * as fsSync from 'node:fs';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as esbuild from 'esbuild-wasm';

const rootDir = process.cwd();
const androidDir = path.join(rootDir, 'android');
const appDir = path.join(androidDir, 'app');
const resDir = path.join(appDir, 'src', 'main', 'res');
const wwwDir = path.join(appDir, 'src', 'main', 'assets', 'www');
const buildDir = path.join(androidDir, 'build');
const outApk = path.join(rootDir, 'assets', 'CHROMARIFT.apk');
const distApk = path.join(rootDir, 'dist', 'assets', 'CHROMARIFT.apk');

function resolveJdkBin() {
  const candidates = [
    process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin') : '',
    'C:\\Program Files\\Android\\Android Studio1\\jbr\\bin',
    'C:\\Program Files\\Android\\Android Studio\\jbr\\bin',
  ].filter(Boolean);

  for (const dir of candidates) {
    if (
      fsSync.existsSync(path.join(dir, 'javac.exe')) &&
      fsSync.existsSync(path.join(dir, 'keytool.exe'))
    ) {
      return { jdkBin: dir, jdkHome: path.dirname(dir) };
    }
  }
  throw new Error('Could not find JDK with javac.exe and keytool.exe');
}

function resolveAndroidSdk() {
  const sdk =
    process.env.ANDROID_HOME ||
    process.env.ANDROID_SDK_ROOT ||
    path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk');
  if (!fsSync.existsSync(sdk)) {
    throw new Error(`Android SDK not found at ${sdk}`);
  }
  const platforms = fsSync.readdirSync(path.join(sdk, 'platforms')).sort().reverse();
  const buildTools = fsSync.readdirSync(path.join(sdk, 'build-tools')).sort().reverse();
  const platformJar = path.join(sdk, 'platforms', platforms[0], 'android.jar');
  const btDir = path.join(sdk, 'build-tools', buildTools[0]);
  return { sdk, platformJar, btDir };
}

function run(cmd, args, extraEnv = {}) {
  console.log(`> ${path.basename(cmd)} ${args.join(' ')}`);
  execFileSync(cmd, args, {
    stdio: 'inherit',
    env: { ...process.env, ...extraEnv },
  });
}

async function prepareIcons() {
  const icon192 = path.join(rootDir, 'assets', 'icon-192.png');
  const icon512 = path.join(rootDir, 'assets', 'icon-512.png');
  for (const bucket of ['mipmap-hdpi', 'mipmap-xhdpi']) {
    const dir = path.join(resDir, bucket);
    await fs.mkdir(dir, { recursive: true });
    await fs.copyFile(icon192, path.join(dir, 'ic_launcher.png'));
  }
  for (const bucket of ['mipmap-xxhdpi', 'mipmap-xxxhdpi']) {
    const dir = path.join(resDir, bucket);
    await fs.mkdir(dir, { recursive: true });
    await fs.copyFile(icon512, path.join(dir, 'ic_launcher.png'));
  }
}

async function prepareWebAssets() {
  await fs.mkdir(wwwDir, { recursive: true });
  const iifeResult = await esbuild.build({
    entryPoints: [path.join(rootDir, 'src', 'main.ts')],
    bundle: true,
    format: 'iife',
    target: ['es2020'],
    outdir: wwwDir,
    write: false,
    minify: true,
    sourcemap: false,
    logLevel: 'silent',
  });

  let jsText = '';
  let cssText = '';
  for (const f of iifeResult.outputFiles) {
    if (f.path.endsWith('.js')) jsText = f.text;
    else if (f.path.endsWith('.css')) cssText = f.text;
  }

  await fs.writeFile(path.join(wwwDir, 'game.js'), jsText, 'utf8');
  await fs.writeFile(path.join(wwwDir, 'game.css'), cssText, 'utf8');

  const rawHtml = await fs.readFile(path.join(rootDir, 'index.html'), 'utf8');
  const apkHtml = rawHtml
    .replace('<link rel="manifest" href="./manifest.webmanifest" />', '')
    .replace('./assets/game.css', './game.css')
    .replace(
      '<script type="module" src="./assets/game.js"></script>',
      '<script defer src="./game.js"></script>'
    );
  await fs.writeFile(path.join(wwwDir, 'index.html'), apkHtml, 'utf8');
}

async function main() {
  const { jdkBin, jdkHome } = resolveJdkBin();
  const { platformJar, btDir } = resolveAndroidSdk();
  const toolEnv = {
    JAVA_HOME: jdkHome,
    PATH: `${jdkBin}${path.delimiter}${process.env.PATH || ''}`,
  };

  const javac = path.join(jdkBin, 'javac.exe');
  const keytool = path.join(jdkBin, 'keytool.exe');
  const aapt2 = path.join(btDir, 'aapt2.exe');
  const d8 = path.join(btDir, 'd8.bat');
  const zipalign = path.join(btDir, 'zipalign.exe');
  const apksigner = path.join(btDir, 'apksigner.bat');

  await fs.rm(buildDir, { recursive: true, force: true });
  await fs.mkdir(path.join(buildDir, 'gen'), { recursive: true });
  await fs.mkdir(path.join(buildDir, 'obj'), { recursive: true });
  await fs.mkdir(path.join(buildDir, 'dex'), { recursive: true });

  await prepareIcons();
  await prepareWebAssets();

  // 1. Compile Android resources with aapt2
  const resZip = path.join(buildDir, 'res.zip');
  run(aapt2, ['compile', '--dir', resDir, '-o', resZip]);

  // 2. Link resources + AndroidManifest + assets into unaligned APK
  const manifest = path.join(appDir, 'src', 'main', 'AndroidManifest.xml');
  const unalignedApk = path.join(buildDir, 'unaligned.apk');
  run(aapt2, [
    'link',
    '-o', unalignedApk,
    '-I', platformJar,
    '--manifest', manifest,
    '-A', path.join(appDir, 'src', 'main', 'assets'),
    '--java', path.join(buildDir, 'gen'),
    '--min-sdk-version', '24',
    '--target-sdk-version', '35',
    resZip,
  ]);

  // 3. Compile Java sources (Java 11 bytecode for Android d8 compatibility)
  const mainJava = path.join(appDir, 'src', 'main', 'java', 'com', 'monish', 'chromarift', 'MainActivity.java');
  const rJava = path.join(buildDir, 'gen', 'com', 'monish', 'chromarift', 'R.java');
  run(javac, [
    '--release', '11',
    '-classpath', platformJar,
    '-d', path.join(buildDir, 'obj'),
    mainJava,
    rJava,
  ]);

  // 4. Convert .class files to Dalvik classes.dex using d8
  const classFiles = [];
  function walk(dir) {
    for (const entry of fsSync.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.class')) classFiles.push(full);
    }
  }
  walk(path.join(buildDir, 'obj'));

  run('cmd.exe', [
    '/c',
    d8,
    '--release',
    '--min-api', '24',
    '--lib', platformJar,
    '--output', path.join(buildDir, 'dex'),
    ...classFiles,
  ], toolEnv);

  // 5. Add classes.dex into unaligned APK via zip/python zipfile
  const classesDex = path.join(buildDir, 'dex', 'classes.dex');
  run('python', [
    '-c',
    `import zipfile; z = zipfile.ZipFile(r'${unalignedApk}', 'a', zipfile.ZIP_DEFLATED); z.write(r'${classesDex}', 'classes.dex'); z.close()`,
  ]);

  // 6. Zipalign APK
  const alignedApk = path.join(buildDir, 'aligned.apk');
  run(zipalign, ['-f', '-p', '4', unalignedApk, alignedApk]);

  // 7. Ensure local signing keystore exists (gitignored)
  const keystore = path.join(androidDir, 'debug.keystore');
  if (!fsSync.existsSync(keystore)) {
    run(keytool, [
      '-genkeypair',
      '-v',
      '-keystore', keystore,
      '-storepass', 'android',
      '-alias', 'chromarift',
      '-keypass', 'android',
      '-keyalg', 'RSA',
      '-keysize', '2048',
      '-validity', '10000',
      '-dname', 'CN=CHROMARIFT,O=Monish,C=IN',
    ]);
  }

  // 8. Sign and verify APK (v1 + v2 + v3)
  await fs.mkdir(path.dirname(outApk), { recursive: true });
  run('cmd.exe', [
    '/c',
    apksigner,
    'sign',
    '--ks', keystore,
    '--ks-pass', 'pass:android',
    '--key-pass', 'pass:android',
    '--ks-key-alias', 'chromarift',
    '--out', outApk,
    alignedApk,
  ], toolEnv);

  run('cmd.exe', ['/c', apksigner, 'verify', '--verbose', outApk], toolEnv);
  await fs.mkdir(path.dirname(distApk), { recursive: true });
  await fs.copyFile(outApk, distApk);

  const stat = await fs.stat(outApk);
  console.log(`\nAPK ready: ${outApk} (${(stat.size / 1024).toFixed(1)} KB)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
