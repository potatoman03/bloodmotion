import {existsSync, readFileSync, statSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname, join, resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const binary = fileURLToPath(new URL('../bloodmotion', import.meta.url));

function run(program, args, cwd) {
  const child = spawnSync(program, args, {cwd, stdio: 'inherit'});
  if (child.error) throw child.error;
  if (child.status !== 0) process.exitCode = child.status ?? 1;
}

function projectRoot(entry) {
  if (!statSync(entry).isFile()) throw new Error('Specify a project entry file.');
  let dir = dirname(entry);
  while (!existsSync(join(dir, 'package.json'))) {
    if (dir === dirname(dir)) throw new Error('No package.json above ' + entry);
    dir = dirname(dir);
  }
  return dir;
}

function normalizeOptions(options) {
  const result = [];
  for (let i = 0; i < options.length; i++) {
    let option = options[i];
    if (option === '--props') {
      if (!options[i + 1]) throw new Error('Missing --props value');
      option = '--props=' + options[++i];
    }
    if (option.startsWith('--props=')) {
      const value = option.slice(8);
      if (existsSync(value)) option = '--props=' + resolve(value);
    }
    result.push(option);
  }
  return result;
}

async function main([command, input, ...args]) {
  const entry = resolve(input);
  if (command === 'export') {
    if (args.length !== 1) throw new Error('Expected a new output directory');
    run(binary, ['check', entry]);
    if (process.exitCode) return;
    const {exportProject} = await import('./export.mjs');
    return exportProject(entry, resolve(args[0]));
  }
  const cwd = projectRoot(entry);
  const project = createRequire(join(cwd, 'package.json'));
  const positional = [];
  if (command === 'render' || command === 'clip' || command === 'still') {
    const [id, output] = args.splice(0, 2);
    if (!id || !output || id.startsWith('-') || output.startsWith('-')) {
      throw new Error('Usage: bloodmotion ' + command + ' ENTRY ID OUTPUT [options]');
    }
    if (entry === resolve(output)) throw new Error('Output would replace the entry file');
    positional.push(id, resolve(output));
  }
  const options = normalizeOptions(args);
  if (options.includes('--native') && options.includes('--fast')) {
    throw new Error('Choose one renderer: --native or --fast');
  }
  if (command === 'clip') {
    if (options.some(option => option !== '--native' && option !== '--fast' && !option.startsWith('--props='))) {
      throw new Error('Clip accepts --props, --fast or --native');
    }
    if (!options.includes('--native') && !options.includes('--fast')) options.push('--codec=h264');
    const {exportClip} = await import('./clip.mjs');
    if (options.includes('--native')) {
      return exportClip(positional[1], path => run(binary, ['render', entry, positional[0], path, ...options]));
    }
    return exportClip(positional[1], path => execute({
      command: 'render', project, cwd, entry, positional: [positional[0], path], options,
    }));
  }
  return execute({command, project, cwd, entry, positional, options});
}

async function execute({command, project, cwd, entry, positional, options}) {
  if (options.includes('--native')) {
    const {nativeProject} = await import('./native.mjs');
    return nativeProject({command, binary, planFd: Number(process.argv[3]), project, cwd, entry, positional, options});
  }
  if (options.includes('--fast')) {
    const {fastProject} = await import('./fast.mjs');
    return fastProject({command, project, cwd, entry, positional, options});
  }
  let cli;
  try {
    const manifest = project.resolve('@remotion/cli/package.json');
    const {bin} = JSON.parse(readFileSync(manifest, 'utf8'));
    cli = resolve(dirname(manifest), bin.remotion);
  } catch {
    throw new Error('Install @remotion/cli matching the Remotion version in ' + cwd);
  }
  run(process.execPath, [cli, command, entry, ...positional, ...options], cwd);
}

const args = JSON.parse(process.argv[2]);
main(args).catch(error => {
  console.error('bloodmotion:', error.message);
  if (args.includes('--fast')) {
    console.error('Retry without --fast for the project CLI and its configuration.');
  } else if (args.includes('--native')) {
    console.error('Retry without --native for full Remotion rendering.');
  }
  process.exitCode = 1;
});
