import {existsSync, readFileSync} from 'node:fs';

export function renderOptions(options, mode, command) {
  const render = command === 'render';
  const fast = mode === '--fast';
  const still = command === 'still';
  let inputProps = {};
  let frameRange;
  const settings = {};
  const seen = new Set();
  for (const option of options) {
    const key = option.split('=', 1)[0];
    if (seen.has(key)) throw new Error('Duplicate option ' + key);
    seen.add(key);
    if (option === mode) continue;
    if (option.startsWith('--props=')) {
      const raw = option.slice(8);
      inputProps = JSON.parse(existsSync(raw) ? readFileSync(raw, 'utf8').replace(/^\uFEFF/, '') : raw);
      if (!inputProps || typeof inputProps !== 'object' || Array.isArray(inputProps)) {
        throw new Error('Expected an input props object');
      }
    } else if (render && /^--frames=\d+(-\d*)?$/.test(option)) {
      const [first, last = first] = option.slice(9).split('-');
      frameRange = [Number(first), last === '' ? null : Number(last)];
      if (frameRange[1] !== null && frameRange[0] > frameRange[1]) throw new Error('Invalid frame range');
    } else if (still && /^--frame=\d+$/.test(option)) {
      settings.frame = Number(option.slice(8));
      frameRange = [settings.frame, settings.frame];
    } else if (fast && (render || still) && /^--scale=\d+(?:\.\d+)?$/.test(option)) {
      settings.scale = Number(option.slice(8));
    } else if (fast && render && /^--concurrency=[1-9]\d*$/.test(option)) {
      settings.concurrency = Number(option.slice(14));
      if (!Number.isSafeInteger(settings.concurrency)) throw new Error('Invalid concurrency');
    } else if (fast && render && /^--crf=\d+$/.test(option)) {
      settings.crf = Number(option.slice(6));
    } else if (fast && render && /^--x264-preset=[a-z]+$/.test(option)) {
      settings.x264Preset = option.slice(14);
    } else if (render && option === '--muted') {
      settings.muted = true;
    } else {
      throw new Error('Unsupported option for ' + mode + ': ' + key);
    }
  }
  return {inputProps, frameRange, settings};
}

export function printComposition({id, width, height, fps, durationInFrames}) {
  console.log(id, width + 'x' + height, fps + 'fps', durationInFrames + ' frames');
}

export function resolveRange(range, duration) {
  const [start, end] = range ?? [0, null];
  if (start >= duration || end >= duration) throw new Error('Frame range exceeds composition duration');
  return [start, end ?? duration - 1];
}
