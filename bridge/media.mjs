import {execFileSync, spawn} from 'node:child_process';
import {closeSync, ftruncateSync, mkdtempSync, openSync, readSync, renameSync, rmSync, statSync} from 'node:fs';
import {dirname, extname, join, resolve} from 'node:path';
import {transformBox} from './vector.mjs';
import {layout, drawBox, pixels} from './layout.mjs';

const ffmpeg = ['-nostdin', '-v', 'error', '-xerror', '-filter_threads', '1'];

export function mediaRuntime({React, Time, Box, Sequence, muted: silent, draw, resolveStyle, background}) {
  const dimensions = new Map();
  function sourceInfo(src) {
    if (!dimensions.has(src)) {
      const info = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0',
        '-show_streams', '-of', 'json', src]);
      const stream = JSON.parse(info).streams[0];
      if (!stream?.width || !stream.height) throw new Error('Unable to read media dimensions');
      // FFmpeg autorotates before the scale filter. Older containers expose
      // rotation through a tag instead of display matrix side data.
      const matrix = stream.side_data_list?.find(item => item.rotation != null);
      const rotation = Number(matrix?.rotation ?? stream.tags?.rotate ?? 0);
      const {width, height, color_space} = stream;
      const rotated = Math.abs(rotation % 180) === 90;
      dimensions.set(src, {
        width: rotated ? height : width,
        height: rotated ? width : height,
        untaggedHD: !color_space && Math.max(width, height) >= 1280,
      });
    }
    return dimensions.get(src);
  }

  function naturalSize(src, style, parent) {
    if (parent.stretchWidth && style.position == null) style.width ??= parent.width;
    if (style.width != null && style.height != null) return false;
    const {width, height} = sourceInfo(src);
    // Round only the inferred axis to the nearest I420 chroma boundary.
    if (style.width == null) {
      style.width = style.height == null ? width : 2 * Math.round(pixels(style.height, parent.height) * width / height / 2);
    }
    style.height ??= 2 * Math.round(pixels(style.width, parent.width) * height / width / 2);
    return pixels(style.width, parent.width) > width;
  }

  const tracks = [];
  const visuals = [];
  let current = [];
  let previous = [];
  let frame;

  function record(kind, props) {
    const {src, style = {}, muted: mutedProp = false, volume = 1, trimBefore = 0, trimAfter = Infinity,
      name, showInTimeline, alt, className, ...other} = props;
    const muted = silent || mutedProp;
    const time = React.useContext(Time);
    const parent = React.useContext(Box);
    if (Object.keys(other).length || typeof src !== 'string' || !src.startsWith('/') ||
        !Number.isFinite(volume) || volume < 0 || !Number.isInteger(trimBefore) || trimBefore < 0 ||
        (trimAfter !== Infinity && !Number.isInteger(trimAfter)) || trimAfter <= trimBefore) {
      throw new Error('Expected local media, integer trims and constant volume');
    }
    const still = kind === 'image';
    const offset = still ? 0 : time.frame + trimBefore;
    if (!still && (time.frozen || time.rate !== 1 || !Number.isInteger(offset))) {
      throw new Error('Use normal playback speed for native media');
    }
    if (offset >= trimAfter || (kind === 'audio' && muted)) return null;
    let box;
    let fit;
    let upscale = false;
    if (kind !== 'audio') {
      const {objectFit = 'fill', ...styles} = resolveStyle(className, style);
      const autoHeight = styles.height == null;
      upscale = naturalSize(src, styles, parent);
      fit = objectFit;
      // Video sound continues while the picture fades through zero opacity.
      box = layout(parent, styles, false);
      if (!box || !box.width || !box.height) {
        if (kind === 'video' && !muted) throw new Error('Use opacity to hide a video with audio');
        return null;
      }
      if (!['contain', 'cover', 'fill'].includes(fit)) throw new Error('Use contain, cover or fill');
      // An untransformed background covers the original CSS box, even
      // when only the top of the decoded image is needed.
      if (!box.transformed) drawBox(draw(), box, '');
      // Stretching a portrait clip across a landscape frame can put most
      // rows below the canvas. Keep the natural aspect ratio and top edge.
      if (autoHeight && box.height > box.screenHeight && box.y >= 0 && !box.transformed && !box.radius) {
        box.height = box.screenHeight;
        fit = 'crop-top';
      }
      if (box.width % 2 || box.height % 2 || box.width > 4096 || box.height > 4096) {
        throw new Error('Use even media dimensions up to 4096 and contain, cover or fill');
      }
      transformBox(parent, box);
      if (box.background && box.transformed) background(box);
    }
    const sound = kind !== 'image' && !muted;
    const key = JSON.stringify([src, kind, sound, volume, fit, box?.width, box?.height, upscale]);
    // Continue a track only when both its source clock and output clock advance.
    // Matching consumes one entry, so identical simultaneous layers stay distinct.
    const index = previous.findIndex(t => t.key === key && (still || t.offset + t.length === offset));
    let track;
    if (index >= 0) {
      track = previous.splice(index, 1)[0];
    } else {
      if (tracks.length >= 64) throw new Error('Native limit: 64 media spans in total');
      if (!statSync(src).isFile()) throw new Error('Expected a local media file');
      track = {key, kind, src, sound, volume, start: frame, offset, length: 0,
        width: box?.width, height: box?.height, fit, upscale,
        untaggedHD: kind === 'video' && sourceInfo(src).untaggedHD};
      tracks.push(track);
    }
    if (box) {
      const {cx, cy, width, height, radius, alpha} = box;
      const command = {x: Math.round(cx - width / 2), y: Math.round(cy - height / 2),
        width, height, radius, color: 0, source: track.source,
        rotation: Math.round((box.rotation % 360) * 1000), scale: Math.round(box.scale * 10000),
        reuse: still && track.length > 0 ? 1 : 0, alpha};
      draw().push(command);
      if (!track.source) track.firstDraw = command;
    }
    track.length++;
    current.push(track);
    return null;
  }

  function component(kind) {
    const Layer = props => record(kind, props);
    return ({from, durationInFrames, hidden, playbackRate = 1, ...props}) => {
      if (playbackRate !== 1) throw new Error('Use normal playback speed for native media');
      return React.createElement(Sequence, {from, durationInFrames, hidden, layout: 'none'},
        React.createElement(Layer, props));
    };
  }
  const Audio = component('audio');
  const Video = component('video');
  return {
    begin(i) {
      frame = i;
      previous = current;
      current = [];
    },
    end() {
      // Only after rendering all layers do we know which old spans ended.
      // Keep continuing layers in place even when their draw order changes.
      for (const track of current) {
        if (!track.firstDraw) continue;
        // Let a second decoder prepare the next small clip while encoding
        // the previous one. Keep larger footage on a single buffer per layer.
        const prefetch = track.kind === 'video' && track.width * track.height <= 1280 * 720;
        let index = -1;
        for (const [i, queue] of visuals.entries()) {
          const last = queue.at(-1);
          const end = last.start + last.length;
          if (end > frame) continue;
          if (prefetch && end === frame && last.kind === 'video' && visuals.length === 1) continue;
          index = i;
          if (!prefetch || end < frame) break;
        }
        if (index < 0) {
          if (visuals.length >= 8) throw new Error('Native limit: 8 simultaneous visual layers');
          index = visuals.push([]) - 1;
        }
        visuals[index].push(track);
        track.source = index + 1;
        track.firstDraw.source = track.source;
        delete track.firstDraw;
      }
    },
    api: {
      staticFile: path => resolve('public', path.replace(/^\/+/, '')),
      Audio, Html5Audio: Audio, Video, Html5Video: Video, OffthreadVideo: Video,
      Img: component('image'),
    },
    tracks, visuals,
  };
}

function decodeArgs(track, fps) {
  const {width, height, fit, kind, src, offset, length} = track;
  const filters = [];
  // Keep preroll from the preceding keyframe. The image covering a cut
  // can start *before* that timestamp when the two frame rates differ.
  const seek = [];
  if (kind === 'video') {
    // Seek by whole seconds to avoid rounding in the source time base.
    const seconds = Math.floor(offset / fps);
    if (seconds) seek.push('-ss', String(seconds), '-noaccurate_seek');
    filters.push('fps=' + fps + ':round=up', 'trim=start_pts=' + (offset % fps), 'setpts=PTS-STARTPTS');
  }
  // For auto-sized enlargements interpolate in RGB like the browser before
  // subsampling chroma. Keep ordinary and downscaled video in planar YUV.
  // Interpret untagged HD consistently across all layouts. The canvas
  // blends planar YUV in BT.601, including pixels converted via RGBA.
  if (track.untaggedHD) filters.push('scale=in_color_matrix=bt709:out_color_matrix=bt601');
  filters.push(track.upscale ? 'format=rgba' : 'format=yuva420p');
  const flags = track.upscale ? ':flags=bilinear' : '';
  const scale = 'scale=' + width + ':' + height + flags;
  if (fit === 'crop-top') {
    // Crop the source first to avoid allocating the full enlarged frame.
    // Round up, then remove the spare rows after proportional scaling.
    filters.push('crop=iw:ceil(iw*' + height + '/' + width + '):0:0:exact=1',
      'scale=' + width + ':-2' + flags, 'crop=' + width + ':' + height + ':0:0');
  } else if (fit === 'fill') {
    filters.push(scale);
  } else if (fit === 'contain') {
    filters.push(scale + ':force_original_aspect_ratio=decrease',
      'pad=' + width + ':' + height + ':(ow-iw)/2:(oh-ih)/2:black@0');
  } else {
    filters.push(scale + ':force_original_aspect_ratio=increase', 'crop=' + width + ':' + height);
  }
  return [...ffmpeg, '-threads', '1', ...seek, '-i', src, '-an',
    '-vf', filters.join(','), '-frames:v', String(kind === 'image' ? 1 : length),
    '-threads', '1', '-pix_fmt', 'yuva420p', '-f', 'rawvideo', 'pipe:1'];
}

function hasSound(track) {
  if (!track.sound || track.kind === 'audio') return track.sound;
  const streams = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0',
    '-show_entries', 'stream=index', '-of', 'csv=p=0', track.src]);
  return streams.length > 0;
}

function mix(video, tracks, first, count, fps, output) {
  const args = [...ffmpeg, '-i', video];
  const samples = frames => Math.round(frames * 48000 / fps);
  const filters = [];
  const inputs = [];
  for (const [i, track] of tracks.entries()) {
    args.push('-ss', String(track.offset / fps), '-i', track.src);
    const start = samples(track.start - first);
    const length = samples(track.start - first + track.length) - start;
    filters.push('[' + (i + 1) + ':a:0]aresample=48000,atrim=end_sample=' + length +
      ',asetpts=PTS-STARTPTS,volume=' + track.volume + ',adelay=' + start + 'S:all=1[a' + i + ']');
    inputs.push('[a' + i + ']');
  }
  filters.push(inputs.join('') + 'amix=inputs=' + tracks.length +
    ':normalize=0,apad,atrim=end_sample=' + samples(count) + '[sound]');
  execFileSync('ffmpeg', [...args, '-filter_complex', filters.join(';'), '-map', '0:v:0',
    '-map', '[sound]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ac', '2', output]);
}

// The encoder reads one frame at a time from each pipe. Backpressure keeps
// decoded movies off disk and prevents a long video from filling the JS heap.
async function encode(ctx, queues, fps, count, video) {
  const children = new Set();
  let stopped = false;
  function start(program, args, stdio) {
    const child = spawn(program, args, {stdio});
    children.add(child);
    const done = new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', code => {
        children.delete(child);
        if (code === 0) resolve();
        else reject(new Error(program + ' failed with ' + code));
      });
    });
    return {child, done};
  }
  async function decode(queue, pipe) {
    try {
      for (const track of queue) {
        if (stopped) return;
        await start('ffmpeg', decodeArgs(track, fps), ['ignore', pipe, 'inherit']).done;
      }
    } finally {
      pipe.destroy();
    }
  }
  const pending = [];
  const fd = openSync('/proc/self/fd/' + ctx.planFd, 'r');
  try {
    if (readSync(fd, Buffer.alloc(4)) !== 4) throw new Error('Missing media plan');
    const encoder = start(ctx.binary, ['--media-stream', String(count), String(queues.length), video],
      [fd, 'inherit', 'inherit', ...queues.map(() => 'pipe')]);
    pending.push(encoder.done);
    queues.forEach((queue, i) => pending.push(decode(queue, encoder.child.stdio[i + 3])));
    await Promise.all(pending);
  } finally {
    stopped = true;
    closeSync(fd);
    for (const child of children) child.kill();
    await Promise.allSettled(pending);
  }
}

export function saveStill(input, output, config) {
  const staging = mkdtempSync(join(dirname(output), '.bloodmotion-'));
  try {
    const image = join(staging, 'still' + extname(output));
    const format = config ? ['-f', 'rawvideo', '-pixel_format', 'yuv420p', '-video_size',
      config.width + 'x' + config.height] : [];
    execFileSync('ffmpeg', [...ffmpeg, ...format, '-i', input, '-frames:v', '1', '-q:v', '2', image]);
    renameSync(image, output);
  } finally {
    rmSync(staging, {recursive: true, force: true});
  }
}

export async function renderMedia(ctx, media, config, first, last) {
  const {fps} = config;
  const still = ctx.command === 'still';
  const output = ctx.positional[1];
  const staging = mkdtempSync(join(dirname(output), '.bloodmotion-'));
  const video = join(staging, still ? 'frame.yuv' : 'video.mp4');
  const mixed = join(staging, 'mixed.mp4');
  const count = last - first + 1;
  try {
    const tracks = still ? [] : media.tracks.filter(hasSound);
    await encode(ctx, media.visuals, fps, count, video);
    if (tracks.length) mix(video, tracks, first, count, fps, mixed);
    // An empty plan tells the parent the adapter has already encoded the video.
    ftruncateSync(ctx.planFd);
    if (still) saveStill(video, output, config);
    else renameSync(tracks.length ? mixed : video, output);
  } finally {
    rmSync(staging, {recursive: true, force: true});
  }
}
