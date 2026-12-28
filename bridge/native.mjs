import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {drawBox, layout} from './layout.mjs';

function readProps(options) {
  const props = options.filter(arg => arg.startsWith('--props='));
  if (props.length > 1 || options.length !== props.length + 1) {
    throw new Error('Native mode accepts --props only');
  }
  const raw = props[0]?.slice(8) ?? '{}';
  const parsed = JSON.parse(existsSync(raw) ? readFileSync(raw, 'utf8').replace(/^\uFEFF/, '') : raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Expected an input props object');
  return parsed;
}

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
    bundle: true, packages: 'external', write: false, logLevel: 'silent',
    jsx: 'automatic', jsxImportSource: 'bloodmotion-jsx',
  });
  await esbuild.stop?.();
  if (bundle.outputFiles.length !== 1) throw new Error('External styles/assets require Remotion');
  const local = createRequire(entry);
  function load(name) {
    if (name === 'remotion') return runtime.remotion;
    if (name === 'bloodmotion-jsx/jsx-runtime' || name === 'react/jsx-runtime') return runtime.jsx;
    return local(name);
  }
  const module = {exports: {}};
  const evaluate = new Function('require', 'module', 'exports', bundle.outputFiles[0].text);
  evaluate(load, module, module.exports);
}

function makeRuntime(project, inputProps) {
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

  function Sequence({children, from = 0, durationInFrames, layout = 'absolute-fill', name, ...other}) {
    const parent = React.useContext(Time);
    if (Object.keys(other).length || !['absolute-fill', 'none'].includes(layout)) {
      throw new Error('Unsupported Sequence options');
    }
    const frame = parent.frame - from;
    const duration = Math.min(durationInFrames ?? Infinity, parent.duration - from);
    if (frame < 0 || frame >= duration) return null;
    return h(Time.Provider, {value: {frame, duration}}, children);
  }

  function Element({children, style = {}, fill = false, ...other}) {
    if (Object.keys(other).length) throw new Error('Only inline style and children are supported');
    const box = layout(React.useContext(Box), style, fill);
    if (!box) return null;
    const items = React.Children.toArray(children);
    const strings = items.filter(item => typeof item === 'string' || typeof item === 'number');
    if (strings.length && strings.length !== items.length) throw new Error('Mixed text and nested elements');
    if (!fill && box.background !== null && style.height == null) throw new Error('Set an explicit rectangle height');
    drawBox(commands, box, strings.join('').trim());
    if (strings.length) return null;
    return h(Box.Provider, {value: box}, children);
  }

  function nativeType(type) {
    if (typeof type === 'string') {
      if (type !== 'div' && type !== 'span') throw new Error('Unsupported native element <' + type + '>');
      type = Element;
    }
    return type;
  }

  const runtime = project('react/jsx-runtime');
  const api = {
    Composition, Sequence,
    AbsoluteFill: props => h(Element, {...props, fill: true}),
    Folder: ({children}) => children,
    registerRoot: component => {
      if (root) throw new Error('Duplicate registerRoot()');
      root = component;
    },
    useCurrentFrame: () => React.useContext(Time).frame,
    useVideoConfig: () => ({...config, durationInFrames: React.useContext(Time).duration}),
    getInputProps: () => inputProps,
    interpolate: remotion.interpolate, spring: remotion.spring, Easing: remotion.Easing,
    random: remotion.random, interpolateColors: remotion.interpolateColors,
  };
  return {
    jsx: {
      jsx: (type, props, key) => runtime.jsx(nativeType(type), props, key),
      jsxs: (type, props, key) => runtime.jsxs(nativeType(type), props, key),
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
      if (renderToStaticMarkup(h(root))) throw new Error('Unsupported content outside Composition');
      return compositions;
    },
    draw(composition, frame) {
      config = composition;
      commands = [];
      const time = {frame, duration: config.durationInFrames};
      const box = {x: 0, y: 0, width: config.width, height: config.height, color: 0, size: 16, alpha: 255};
      const markup = renderToStaticMarkup(h(Time.Provider, {value: time},
        h(Box.Provider, {value: box}, h(config.component, config.props))));
      if (markup) throw new Error('Unsupported DOM output');
      return commands;
    },
  };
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
function writePlan(fd, runtime, config) {
  const {width, height, fps, durationInFrames} = config;
  const header = Buffer.alloc(4);
  header.writeUInt32LE(durationInFrames);
  writeFileSync(fd, header);
  const batchSize = 32;
  for (let start = 0; start < durationInFrames; start += batchSize) {
    const frames = [];
    const end = Math.min(start + batchSize, durationInFrames);
    for (let i = start; i < end; i++) frames.push(runtime.draw(config, i));
    writeFileSync(fd, JSON.stringify({width, height, fps, frames}) + '\n');
  }
}

export async function nativeProject(ctx) {
  const [id, output] = ctx.positional;
  if (output && !output.endsWith('.mp4')) throw new Error('Native output must end in .mp4');
  const inputProps = readProps(ctx.options);
  // Match the working directory of the project's CLI for relative asset reads.
  process.chdir(ctx.cwd);
  const runtime = makeRuntime(ctx.project, inputProps);
  await loadProject(ctx, runtime);
  const compositions = runtime.discover();
  if (!id) {
    for (const item of compositions.values()) {
      const config = await resolveComposition(item, inputProps);
      console.log(item.id, config.width + 'x' + config.height, config.fps + 'fps', config.durationInFrames + ' frames');
    }
    return;
  }
  if (!compositions.has(id)) throw new Error('Unknown composition ' + id);
  const config = await resolveComposition(compositions.get(id), inputProps);
  const {width, height, fps, durationInFrames} = config;
  // Projects exported before the rename use the original adapter property.
  const adapter = config.component?.bloodmotionTimeline ?? config.component?.splitframeTimeline;
  const timeline = adapter?.(config.props);
  if (!timeline) return writePlan(ctx.planFd, runtime, config);

  const length = timeline.scenes.reduce((sum, scene) => sum + scene.frames, 0);
  if (width !== 1280 || height !== 720 || fps !== 30 || durationInFrames !== length) {
    throw new Error('Bloodmotion timelines require matching duration and 1280x720 at 30fps');
  }
  const dir = mkdtempSync(join(tmpdir(), 'bloodmotion-'));
  try {
    const path = join(dir, 'input.json');
    writeFileSync(path, JSON.stringify(timeline));
    const result = spawnSync(ctx.binary, [path, output], {stdio: 'inherit'});
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}
