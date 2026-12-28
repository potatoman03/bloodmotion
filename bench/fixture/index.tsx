import React from 'react';
import {AbsoluteFill, Composition, Folder, Sequence, registerRoot} from 'remotion';
import {Intro, Bars} from './scenes';

const Reel: React.FC<{title: string; seconds: number}> = ({title}) => (
  <AbsoluteFill style={{backgroundColor: '#191a28'}}>
    <Sequence durationInFrames={48}>
      <Intro title={title} />
    </Sequence>
    <Sequence from={48}>
      <Bars />
    </Sequence>
  </AbsoluteFill>
);

function Root() {
  return <Folder name="Social">
    <Composition id="Reel" component={Reel} width={720} height={1280} fps={24}
      durationInFrames={96} defaultProps={{title: 'Fresh frames', seconds: 4}}
      calculateMetadata={({props}) => ({durationInFrames: props.seconds * 24})} />
    <Composition id="Square" component={Bars} width={720} height={720} fps={30} durationInFrames={60} />
    <Composition id="BrowserOnly" width={640} height={360} fps={30} durationInFrames={30}
      component={() => <AbsoluteFill style={{background: 'linear-gradient(to right, #2233ee, #ff5522)'}} />} />
  </Folder>;
}
registerRoot(Root);
