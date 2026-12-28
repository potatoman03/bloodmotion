import React from 'react';
import {Composition, registerRoot} from 'remotion';
import {duration, BloodmotionVideo} from './BloodmotionVideo';
import film from '../examples/race.json';

function Root() {
  return <Composition
    id="Race"
    component={BloodmotionVideo}
    width={1280}
    height={720}
    fps={30}
    defaultProps={{film}}
    durationInFrames={duration(film)}
    calculateMetadata={({props}) => ({durationInFrames: duration(props.film)})}
  />;
}

registerRoot(Root);
