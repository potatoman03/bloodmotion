import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

function metadata(path) {
  const data = execFileSync('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0', '-of', 'json',
    '-show_entries', 'stream=width,height,avg_frame_rate,nb_frames', path,
  ], {encoding: 'utf8'});
  const [video] = JSON.parse(data).streams;
  if (!video) throw new Error('Expected a video stream');
  const [num, den] = video.avg_frame_rate.split('/').map(Number);
  const fps = num / den;
  const durationInFrames = Number(video.nb_frames);
  if (!Number.isFinite(fps) || fps <= 0 || !Number.isSafeInteger(durationInFrames) || durationInFrames < 1) {
    throw new Error('Cannot determine the timing of this video');
  }
  return {width: video.width, height: video.height, fps, durationInFrames};
}

function component(video) {
  return `import React from 'react';
import {OffthreadVideo, Sequence, useVideoConfig} from 'remotion';
import src from './clip.mp4';

export const metadata = ${JSON.stringify(video, null, 2)};

export function framesAt(fps) {
  return Math.ceil(metadata.durationInFrames * fps / metadata.fps);
}

export function Clip({muted = false, fit = 'contain'}) {
  const {fps} = useVideoConfig();
  return (
    <Sequence durationInFrames={framesAt(fps)}>
      <OffthreadVideo
        src={src}
        muted={muted}
        style={{width: '100%', height: '100%', objectFit: fit}}
      />
    </Sequence>
  );
}
`;
}

const types = `import type {FC} from 'react';

export const metadata: {width: number; height: number; fps: number; durationInFrames: number};
export function framesAt(fps: number): number;
export const Clip: FC<{muted?: boolean; fit?: 'contain' | 'cover' | 'fill'}>;
`;

export async function exportClip(target, render) {
  if (existsSync(target)) throw new Error('Choose a new directory for the clip');
  try {
    execFileSync('ffprobe', ['-version'], {stdio: 'ignore'});
  } catch {
    throw new Error('Install ffprobe (FFmpeg) to read rendered clip timing');
  }
  mkdirSync(target);
  const path = join(target, 'clip.mp4');
  try {
    await render(path);
    if (process.exitCode) throw new Error('Clip rendering failed');
    const video = metadata(path);
    writeFileSync(join(target, 'index.jsx'), component(video));
    writeFileSync(join(target, 'index.d.ts'), types);
  } catch (error) {
    rmSync(target, {recursive: true, force: true});
    throw error;
  }
  console.log('Created ' + target + '. Import {Clip, metadata, framesAt} from the folder.');
}
