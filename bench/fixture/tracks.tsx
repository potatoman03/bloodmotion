import React from 'react';
import {
  AbsoluteFill, Audio, Composition, Img, OffthreadVideo, Sequence, registerRoot,
  staticFile, useCurrentFrame,
} from 'remotion';
import clip from './source.mp4';

function Tracks() {
  const frame = useCurrentFrame();
  return <AbsoluteFill style={{background: '#bb7711'}}>
    <Sequence from={12} durationInFrames={48}>
      <OffthreadVideo src={clip} style={{
        position: 'absolute', left: 20, top: 20, width: 640, height: 360,
      }} />
      <Audio src={staticFile('tone.wav')} volume={0.3} />
    </Sequence>
    <Img src={staticFile('mark.png')} style={{
      position: 'absolute', top: 30 + frame, left: 620, width: 144, height: 80,
    }} />
  </AbsoluteFill>;
}

registerRoot(() => <Composition id="Tracks" component={Tracks} width={800} height={400}
  fps={24} durationInFrames={72} />);
