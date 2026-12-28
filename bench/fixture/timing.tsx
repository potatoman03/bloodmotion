import React from 'react';
import {
  AbsoluteFill, Composition, Freeze, Loop, Series, registerRoot,
  useCurrentFrame, useVideoConfig,
} from 'remotion';

function Marker() {
  const frame = useCurrentFrame();
  const {durationInFrames} = useVideoConfig();
  const iteration = Loop.useLoop()?.iteration ?? 0;
  return <div style={{
    position: 'absolute', left: 64, top: '50%', width: 128, height: 128,
    borderRadius: '50%', background: iteration % 2 ? '#ff5353' : '#dcff52',
    transform: 'translate(' + Math.round(frame * 512 / durationInFrames) + 'px, -50%)',
  }} />;
}

function Timing() {
  return <AbsoluteFill style={{background: '#0d1429'}}>
    <Series>
      <Series.Sequence durationInFrames={60}>
        <AbsoluteFill style={{background: 'linear-gradient(to right, #2233ee, #ff5522)'}} />
        <Loop durationInFrames={20} times={3}>
          <Freeze frame={10} active={frame => frame >= 10 && frame < 16}>
            <Marker />
          </Freeze>
        </Loop>
      </Series.Sequence>
      <Series.Sequence durationInFrames={72} offset={-6} playbackRate={2}>
        <div style={{position: 'absolute', inset: 24, borderRadius: 48,
          background: 'linear-gradient(to top, #3300ff, #9966cc)'}} />
        <Marker />
        <div style={{position: 'absolute', right: 50, bottom: 50, width: 112, height: 48,
          borderRadius: 24, background: '#fff'}} />
      </Series.Sequence>
    </Series>
  </AbsoluteFill>;
}

registerRoot(() => <Composition id="Timing" component={Timing} width={768} height={432}
  fps={30} durationInFrames={90} />);
