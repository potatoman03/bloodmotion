import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {drawBox, layout, lineHeight, pixels} from './layout.mjs';
import {mediaRuntime, renderMedia, saveStill} from './media.mjs';
import {localDirectories} from './resolve.mjs';
import {renderOptions, printComposition, resolveRange} from './options.mjs';
import {vectorRuntime, transformBox} from './vector.mjs';
import {classStyles} from './css.mjs';
import {timing} from './timing.mjs';

// Evaluate trusted project code in Node. Keep the project's React and Remotion math helpers.
async function loadProject({project, entry, cwd}, runtime) {
  let esbuild;
  try {
    esbuild = project('esbuild');
  } catch {
    throw new Error('Install esbuild in the Remotion project to use --native');
  }
  const bundle = await esbuild.build({
    absWorkingDir: cwd, entryPoints: [entry], platform: 'node', format: 'cjs',
    bundle: true, packages: 'external', write: false, outfile: 'bundle.js', logLevel: 'silent',
    jsx: 'automatic', jsxImportSource: 'bloodmotion-jsx',
    plugins: [localDirectories, {
      name: 'local-media',
      setup(build) {
        build.onResolve({filter: /\.(mp4|webm|mov|mp3|wav|ogg|m4a|flac|png|jpe?g|webp)$/i},
          ({resolveDir, path}) => ({path: resolve(resolveDir, path), namespace: 'media'}));
        build.onLoad({filter: /.*/, namespace: 'media'}, ({path}) => ({
          contents: 'export default ' + JSON.stringify(path),
        }));
      },
    }],
  });
  await esbuild.stop?.();
  const script = bundle.outputFiles.find(file => file.path.endsWith('.js'));
  const css = bundle.outputFiles.find(file => file.path.endsWith('.css'));
  runtime.styles = classStyles(project, css?.text);
  const local = createRequire(entry);
  function load(name) {
    if (name === 'remotion') return runtime.remotion;
    if (name === '@remotion/media') {
      local.resolve(name + '/package.json');
      const {Audio, Video} = runtime.media.api;
      return {Audio, Video: ({objectFit, style, ...props}) =>
        Video({...props, style: {...style, objectFit: objectFit ?? style?.objectFit}})};
    }
    if (name === 'bloodmotion-jsx/jsx-runtime' || name === 'react/jsx-runtime') return runtime.jsx;
    return local(name);
  }
  const module = {exports: {}};
  const evaluate = new Function('require', 'module', 'exports', script.text);
  evaluate(load, module, module.exports);
}

function makeRuntime(project, inputProps, muted) {
  const React = project('react');
  const {renderToStaticMarkup} = project('react-dom/server');
  const remotion = project('remotion');
  const h = React.createElement;
  const Time = React.createContext(null);
  const Box = React.createContext(null);
  const compositions = new Map();
  let root;
  let commands;
  let config;

  function Composition(props) {
    if (compositions.has(props.id)) throw new Error('Duplicate composition ' + props.id);
    compositions.set(props.id, props);
    return null;
  }

  function Element({children, className, style = {}, fill = false, heading = false, ...other}) {
    if (Object.keys(other).length) throw new Error('Expected style, className and children on native elements');
    const parent = React.useContext(Box);
    style = runtime.styles(className, style);
    const items = React.Children.toArray(children);
    const strings = items.filter(item => typeof item === 'string' || typeof item === 'number');
    const fontFamily = style.fontFamily ?? parent.fontFamily;
    const fontWeight = style.fontWeight ?? parent.fontWeight;
    const systemFont = (fontFamily && fontFamily !== 'Geist') ||
      (fontWeight != null && ![600, 650, 700, 'bold'].includes(fontWeight));
    const unicode = strings.some(text => /[^ -~]/.test(text));
    const rich = heading || (strings.length > 0 && (strings.length !== items.length || systemFont || unicode));
    const bottomLabel = strings.length && style.bottom != null && style.top == null;
    const styles = rich || bottomLabel ? {...style} : style;
    let lineSize;
    if (rich || bottomLabel) {
      const size = pixels(style.fontSize ?? parent.size, parent.size);
      // Inline runs share a baseline. A span's transform changes its paint,
      // while its unscaled font size contributes to the line box.
      lineSize = items.reduce((largest, item) => {
        const fontSize = item.props?.style?.fontSize;
        return fontSize == null ? largest : Math.max(largest, pixels(fontSize, size));
      }, size);
      if (!fill && styles.height == null && styles.inset == null &&
          (style.top == null || style.bottom == null)) {
        styles.height = lineHeight(lineSize);
        if (heading && styles.bottom != null) styles.marginTop = -Math.round(size * 0.67);
      }
    }
    const box = layout(parent, styles, fill);
    if (!box) return null;
    if (rich || box.transformed) {
      transformBox(parent, box);
      if (box.background) vectors.background(box);
      if (rich || strings.length) {
        vectors.inlineText(box, items, {...style, fontFamily, fontWeight}, heading, lineSize);
        return null;
      }
    }
    const hasHeight = style.height != null || style.inset != null || (style.top != null && style.bottom != null);
    if (!fill && box.background !== null && !hasHeight) throw new Error('Set an explicit rectangle height');
    if (!box.transformed) drawBox(commands, box, strings.join('').trim());
    if (strings.length) return null;
    return h(Box.Provider, {value: box}, children);
  }

  function nativeType(type) {
    if (typeof type !== 'string') return type;
    if (type === 'div' || type === 'span') return Element;
    if (type === 'h1') return Heading;
    return vectors.type(type);
  }

  const vectors = vectorRuntime(React, Box, Time, renderToStaticMarkup, () => commands, Element);
  const Heading = props => h(Element, {...props, heading: true});
  const clock = timing(React, Time, Element);
  function timed(Component) {
    return ({from, durationInFrames, name, showInTimeline, trimBefore, playbackRate, loop,
      freeze, hidden, ...props}) => h(clock.Sequence,
      {from, durationInFrames, name, showInTimeline, trimBefore, playbackRate, loop, freeze, hidden},
      h(Component, props));
  }
  const Interactive = {
    Div: timed(Element), H1: timed(Heading),
    withSchema: ({Component, wrapInSequence}) => wrapInSequence ? timed(Component) : Component,
  };
  const jsxRuntime = project('react/jsx-runtime');
  const media = mediaRuntime({
    React, Time, Box, Sequence: clock.Sequence, muted, draw: () => commands,
    resolveStyle: (name, style) => runtime.styles(name, style), background: vectors.background,
  });
  const environment = () => ({
    isStudio: false, isRendering: true, isClientSideRendering: false,
    isPlayer: false, isReadOnlyStudio: false,
  });
  const api = {
    ...media.api,
    Composition, Interactive, ...clock,
    Still: props => h(Composition, {...props, durationInFrames: 1, fps: 1}),
    getRemotionEnvironment: environment,
    useRemotionEnvironment: environment,
    useCurrentScale: () => 1,
    AbsoluteFill: timed(props => h(Element, {...props, fill: true})),
    Folder: ({children}) => children,
    registerRoot: component => {
      if (root) throw new Error('Duplicate registerRoot()');
      root = component;
    },
    useCurrentFrame: () => React.useContext(Time).frame,
    useVideoConfig: () => {
      const {duration, width, height} = React.useContext(Time);
      return {...config, durationInFrames: duration, width, height};
    },
    getInputProps: () => inputProps,
    interpolate: remotion.interpolate, spring: remotion.spring, Easing: remotion.Easing,
    measureSpring: remotion.measureSpring,
    random: remotion.random, interpolateColors: remotion.interpolateColors,
  };
  const runtime = {
    media,
    jsx: {
      jsx: (type, props, key) => jsxRuntime.jsx(nativeType(type), props, key),
      jsxs: (type, props, key) => jsxRuntime.jsxs(nativeType(type), props, key),
      Fragment: React.Fragment,
    },
    remotion: new Proxy(api, {
      get(target, key) {
        if (typeof key === 'string' && key !== '__esModule' && !(key in target)) {
          throw new Error('Unsupported Remotion API ' + key);
        }
        return target[key];
      },
    }),
    discover() {
      if (!root) throw new Error('Missing registerRoot()');
      if (renderToStaticMarkup(h(root)).trim()) throw new Error('Unsupported content outside Composition');
      return compositions;
    },
    draw(composition, frame) {
      config = composition;
      commands = [];
      media.begin(frame);
      const time = {frame, duration: config.durationInFrames, rate: 1, width: config.width, height: config.height};
      const box = {x: 0, y: 0, width: config.width, height: config.height,
        screenWidth: config.width, screenHeight: config.height, color: 0, size: 16, alpha: 255};
      const markup = renderToStaticMarkup(h(Time.Provider, {value: time},
        h(Box.Provider, {value: box}, h(config.component, config.props))));
      if (markup.trim()) throw new Error('Unsupported DOM output');
      media.end();
      return commands;
    },
  };
  return runtime;
}

async function resolveComposition(item, inputProps) {
  const {defaultProps = {}, calculateMetadata} = item;
  const props = {...defaultProps, ...inputProps};
  const metadata = await calculateMetadata?.({
    props, defaultProps, compositionId: item.id, isRendering: true,
    abortSignal: new AbortController().signal,
  });
  const config = {...item, props, ...metadata};
  const {width, height, fps, durationInFrames} = config;
  if (![width, height].every(n => Number.isInteger(n) && n >= 16 && n <= 4096 && n % 2 === 0)
      || !Number.isInteger(fps) || fps < 1 || fps > 120
      || !Number.isInteger(durationInFrames) || durationInFrames < 1 || durationInFrames > 18000) {
    throw new Error('Expected even 16-4096 px dimensions, 1-120 integer fps and 1-18000 frames');
  }
  return config;
}

// The parent owns an anonymous temporary file. Write the declared frame
// count followed by newline-delimited batches, bounding both JSON heaps.
function writePlan(fd, runtime, config, first, last) {
  const {width, height, fps} = config;
  const header = Buffer.alloc(4);
  header.writeUInt32LE(last - first + 1);
  writeFileSync(fd, header);
  const batchSize = 32;
  for (let start = first; start <= last; start += batchSize) {
    const frames = [];
    const end = Math.min(start + batchSize, last + 1);
    for (let i = start; i < end; i++) frames.push(runtime.draw(config, i));
    writeFileSync(fd, JSON.stringify({width, height, fps, frames}) + '\n');
  }
}

export async function nativeProject(ctx) {
  const [id, output] = ctx.positional;
  const still = ctx.command === 'still';
  if (still) {
    if (!/\.(?:png|jpe?g)$/.test(output)) throw new Error('Use a PNG or JPEG output path');
  } else if (output && !output.endsWith('.mp4')) {
    throw new Error('Native output must end in .mp4');
  }
  const {inputProps, frameRange, settings} = renderOptions(ctx.options, '--native', ctx.command);
  // Match the working directory of the project's CLI for relative asset reads.
  process.chdir(ctx.cwd);
  const runtime = makeRuntime(ctx.project, inputProps, settings.muted || still);
  await loadProject(ctx, runtime);
  const compositions = runtime.discover();
  if (!id) {
    for (const item of compositions.values()) {
      const config = await resolveComposition(item, inputProps);
      printComposition(config);
    }
    return;
  }
  if (!compositions.has(id)) throw new Error('Unknown composition ' + id);
  const config = await resolveComposition(compositions.get(id), inputProps);
  const {width, height, fps, durationInFrames} = config;
  // Projects exported before the rename use the original adapter property.
  const adapter = config.component?.bloodmotionTimeline ?? config.component?.splitframeTimeline;
  const timeline = adapter?.(config.props);
  const [first, last] = resolveRange(frameRange ?? (still ? [0, 0] : undefined), durationInFrames);
  if (!timeline) {
    writePlan(ctx.planFd, runtime, config, first, last);
    if (still || runtime.media.tracks.length) {
      return renderMedia(ctx, runtime.media, config, first, last);
    }
    return;
  }

  const length = timeline.scenes.reduce((sum, scene) => sum + scene.frames, 0);
  if (width !== 1280 || height !== 720 || fps !== 30 || durationInFrames !== length) {
    throw new Error('Bloodmotion timelines require matching duration and 1280x720 at 30fps');
  }
  const dir = mkdtempSync(join(tmpdir(), 'bloodmotion-'));
  try {
    const path = join(dir, 'input.json');
    writeFileSync(path, JSON.stringify(timeline));
    const target = still ? join(dir, 'frame.mp4') : output;
    const args = [path, target];
    if (still || frameRange) args.push('--frames=' + first + '-' + last);
    const result = spawnSync(ctx.binary, args, {stdio: 'inherit'});
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
    if (still && result.status === 0) saveStill(target, output);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}
