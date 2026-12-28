import React from 'react';
import {AbsoluteFill, Composition, registerRoot, useCurrentFrame, useVideoConfig} from 'remotion';

const palettes = [
  ['#141522', '#f3f4ec', '#dafe52', '#4857ff'],
  ['#2736df', '#fafae8', '#ddff57', '#111538'],
  ['#f3f4ec', '#171722', '#2935e9', '#ff592f'],
  ['#ddff57', '#10111b', '#2834eb', '#ff592f'],
];

function Wave(_props: {fps: number}) {
  const frame = useCurrentFrame();
  const {fps, durationInFrames, width} = useVideoConfig();
  const seconds = frame / fps;
  const [background, color, primary, accent] = palettes[Math.floor(seconds / 15) % palettes.length];
  const columns = 32;
  const step = (width - 320) / columns;
  return (
    <AbsoluteFill style={{background, color, fontWeight: 700}}>
      <div style={{position: 'absolute', left: 160, top: 128, fontSize: 144}}>Bloodmotion</div>
      <div style={{position: 'absolute', top: 170, width: width - 160, textAlign: 'right', fontSize: 76}}>
        {"3840 x 2160 / " + fps + " FPS"}
      </div>
      {Array.from({length: columns}, (_, i) => {
        const phase = seconds * 2 + i * 0.3;
        const height = Math.round(720 + 400 * Math.sin(phase) + 240 * Math.cos(phase * 1.7));
        return <div key={i} style={{
          position: 'absolute', left: 160 + i * step, top: 1770 - height,
          width: step - 14, height, background: i % 8 === 7 ? accent : primary,
        }} />;
      })}
      <div style={{position: 'absolute', left: 160, top: 1880, fontSize: 88}}>
        {String(frame + 1).padStart(String(durationInFrames).length, '0') + ' / ' + durationInFrames}
      </div>
      <div style={{position: 'absolute', left: 1020, top: 1926, width: 2660, height: 22, background: accent}} />
      <div style={{
        position: 'absolute', left: 1020, top: 1926,
        width: Math.round(2660 * (frame + 1) / durationInFrames), height: 22, background: color,
      }} />
    </AbsoluteFill>
  );
}

registerRoot(() => (
  <Composition id="Wave" component={Wave} width={3840} height={2160} fps={30}
    durationInFrames={9000} defaultProps={{fps: 30}}
    calculateMetadata={({props}) => ({fps: props.fps, durationInFrames: 300 * props.fps})} />
));
