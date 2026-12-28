import React from 'react';
import {
  AbsoluteFill, Audio, Composition, Img, OffthreadVideo, Sequence,
  registerRoot, staticFile, useCurrentFrame,
} from 'remotion';
import clip from './source.mp4';
import './media.css';

function Media({title}: {title: string}) {
  const frame = useCurrentFrame();
  return <AbsoluteFill className="backdrop">
    <Audio src={staticFile('tone.wav')} volume={0.3} />
    <Sequence from={12} durationInFrames={48}>
      <OffthreadVideo muted src={clip} style={{
        position: 'absolute', left: 48, top: 48, width: 640, height: 360,
        borderRadius: 40, transform: 'rotate(' + (frame / 6 - 5) + 'deg)',
      }} />
    </Sequence>
    <Img src={staticFile('mark.png')} style={{position: 'absolute', right: 48, top: 48}} />
    <svg width="160" height="160" style={{position: 'absolute', left: 720, top: 240}}>
      <circle cx="80" cy="80" r={40 + 30 * Math.sin(frame / 10)} fill="#eaff52" />
    </svg>
    <div className="caption">{title}</div>
  </AbsoluteFill>;
}

registerRoot(() => <Composition id="Media" component={Media} width={960} height={540}
  fps={24} durationInFrames={72} defaultProps={{title: 'Bloodmotion'}} />);
