import React from 'react';
import {AbsoluteFill, Composition, Img, OffthreadVideo, Sequence, registerRoot, staticFile} from 'remotion';
import clip from './source.mp4';

function Cuts() {
  return <AbsoluteFill style={{background: '#162642'}}>
    {Array.from({length: 12}, (_, i) => (
      <Sequence key={i} from={i * 8} durationInFrames={8}>
        <OffthreadVideo src={clip} muted trimBefore={i * 3} style={{
          position: 'absolute', top: 0, left: 0,
          width: i % 2 ? 640 : 480, height: i % 2 ? 360 : 270,
        }} />
      </Sequence>
    ))}
    <Img src={staticFile('mark.png')} style={{position: 'absolute', bottom: 10, right: 10}} />
  </AbsoluteFill>;
}

registerRoot(() => <Composition id="Cuts" component={Cuts} width={640} height={360}
  fps={24} durationInFrames={96} />);
