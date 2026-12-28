import {existsSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync} from 'node:fs';
import {availableParallelism, tmpdir} from 'node:os';
import {basename, dirname, extname, join} from 'node:path';
import {localDirectories} from './resolve.mjs';
import {renderOptions, printComposition, resolveRange} from './options.mjs';

// Use the project's own HTML generator and render entry so Chrome runs the
// same React and Remotion code as the CLI, including its media asset handling.
function listAssets(folder) {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, {recursive: true}).flatMap(name => {
    const stat = statSync(join(folder, name));
    if (!stat.isFile()) return [];
    const src = './public/' + name.split('/').map(encodeURIComponent).join('/');
    return [{name, src, sizeInBytes: stat.size, lastModified: Math.floor(stat.mtimeMs)}];
  });
}

async function bundle({project, entry, cwd}, dir) {
  const esbuild = project('esbuild');
  const {studioHtml} = project('@remotion/studio-shared/studio-html');
  const loaders = {};
  for (const ext of 'png jpg jpeg webp gif svg avif mp4 webm mov mp3 wav m4a ogg flac woff woff2 ttf otf'.split(' ')) {
    loaders['.' + ext] = 'file';
  }
  const source = [
    'import ' + JSON.stringify(entry),
    'import "@remotion/studio/renderEntry"',
  ].join(';\n');
  try {
    await esbuild.build({
      absWorkingDir: cwd, bundle: true, platform: 'browser', jsx: 'automatic',
      // The render entry imports the Studio editor only outside headless mode.
      plugins: [localDirectories, {
        name: 'render-only',
        setup(build) {
          build.onResolve({filter: /^\.\/internals\.mjs$/}, ({importer, path, kind}) => {
            if (kind === 'dynamic-import' && importer.endsWith('/@remotion/studio/dist/esm/renderEntry.mjs')) {
              return {path, external: true};
            }
          });
        },
      }],
      stdin: {contents: source, resolveDir: cwd}, outfile: join(dir, 'bundle.js'),
      banner: {js: 'window.process = {env: {...JSON.parse(window.remotion_envVariables || "{}"), NODE_ENV: "production"}};'},
      define: {'process.env.NODE_ENV': '"production"'}, loader: loaders, logLevel: 'silent',
    });
  } finally {
    await esbuild.stop?.();
  }
  const assets = join(cwd, 'public');
  if (existsSync(assets)) symlinkSync(assets, join(dir, 'public'), 'dir');
  let html = studioHtml({
    mode: 'bundle', publicPath: './', staticHash: './public', outputHash: null,
    publicFolderExists: './public', publicFiles: listAssets(assets),
    projectName: basename(cwd), remotionRoot: cwd, title: 'Bloodmotion',
    importMap: null, numberOfAudioTags: 0, audioLatencyHint: 'playback',
    audioContextMode: 'suspend-when-idle', sampleRate: 48000,
    fileSystemPlatform: null, installedDependencies: null, packageManager: 'unknown',
    supportsNativeFilePicker: false,
  });
  if (existsSync(join(dir, 'bundle.css'))) {
    html = html.replace('</head>', '<link rel="stylesheet" href="./bundle.css"></head>');
  }
  writeFileSync(join(dir, 'index.html'), html);
}

async function render(ctx, serveUrl, browser, renderer, options) {
  const [id, output] = ctx.positional;
  const common = {serveUrl, puppeteerInstance: browser, inputProps: options.inputProps};
  if (!id) {
    for (const config of await renderer.getCompositions(common)) printComposition(config);
    return;
  }
  const composition = await renderer.selectComposition({...common, id});
  const staging = mkdtempSync(join(dirname(output), '.bloodmotion-'));
  try {
    const outputLocation = join(staging, 'render' + extname(output));
    if (ctx.command === 'still') {
      const imageFormat = output.endsWith('.png') ? 'png' : 'jpeg';
      await renderer.renderStill({
        ...common, ...options.settings, composition, output: outputLocation, imageFormat,
        licenseKey: process.env.REMOTION_LICENSE_KEY,
      });
    } else {
      await renderer.renderMedia({
        ...common, composition, outputLocation, codec: 'h264', crf: 18, x264Preset: 'veryfast',
        licenseKey: process.env.REMOTION_LICENSE_KEY,
        frameRange: resolveRange(options.frameRange, composition.durationInFrames),
        concurrency: Math.min(4, availableParallelism()),
        offthreadVideoCacheSizeInBytes: 128 * 1024 * 1024,
        mediaCacheSizeInBytes: 64 * 1024 * 1024,
        ...options.settings,
      });
    }
    renameSync(outputLocation, output);
  } finally {
    rmSync(staging, {recursive: true, force: true});
  }
}

export async function fastProject(ctx) {
  const output = ctx.positional[1];
  if (ctx.command === 'still') {
    if (!/\.(?:png|jpe?g)$/.test(output)) throw new Error('Use a PNG or JPEG output path');
  } else if (output && !output.endsWith('.mp4')) {
    throw new Error('Fast output must end in .mp4');
  }
  const options = renderOptions(ctx.options, '--fast', ctx.command);
  process.chdir(ctx.cwd);
  const dir = mkdtempSync(join(tmpdir(), 'bloodmotion-'));
  try {
    await bundle(ctx, dir);
    const renderer = ctx.project('@remotion/renderer');
    const browser = await renderer.openBrowser('chrome');
    try {
      await render(ctx, dir, browser, renderer, options);
    } finally {
      await browser.close({silent: true});
    }
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}
