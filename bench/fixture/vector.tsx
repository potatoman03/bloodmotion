import React from 'react';
import {
  AbsoluteFill, Composition, Interactive, Sequence, Still, registerRoot, useCurrentFrame, useVideoConfig,
} from 'remotion';

function Orbit() {
  const frame = useCurrentFrame();
  const {width, height} = useVideoConfig();
  return <Interactive.Div style={{position: 'absolute', width, height, rotate: frame * 5 + 'deg'}}>
    <svg viewBox="0 0 200 200" width="100%" height="100%" style={{scale: 0.7 + frame / 100}}>
      <defs>
        <linearGradient id="light">
          <stop offset="0%" stopColor="#ffe875" />
          <stop offset="100%" stopColor="#ed7743" />
        </linearGradient>
      </defs>
      <path d="M25 100 Q100 -35 175 100 Q100 235 25 100Z" fill="url(#light)" />
      <circle cx={100} cy={100} r={34} fill="#161624" />
      <ellipse cx={175} cy={100} rx={14} ry={14} fill="white" />
    </svg>
  </Interactive.Div>;
}

function Vector() {
  return <AbsoluteFill style={{background: '#161624'}}>
    <Sequence from={-4} playbackRate={1.5}>
      <Sequence width={240} height={240} durationInFrames={30} trimBefore={1} loop
        style={{left: 200, top: 36}}>
        <Orbit />
      </Sequence>
    </Sequence>
    <Interactive.Div from={10} style={{position: 'absolute', width: '100%', bottom: 24,
      textAlign: 'center', fontSize: 32, fontFamily: 'Arial', color: 'white'}}>
      Phase <code style={{color: '#ffe875'}}>01</code>
    </Interactive.Div>
  </AbsoluteFill>;
}

registerRoot(() => <>
  <Composition id="Vector" component={Vector} width={640} height={360}
    fps={24} durationInFrames={48} />
  <Still id="Cover" component={Vector} width={640} height={360} />
</>);
