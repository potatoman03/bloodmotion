import React from 'react';
import {AbsoluteFill, interpolate, interpolateColors, spring, useCurrentFrame, useVideoConfig} from 'remotion';

export function Intro({title}: {title: string}) {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const rise = Math.round((1 - spring({frame, fps})) * 200);
  return <AbsoluteFill style={{
    backgroundColor: '#2834eb', fontSize: 86, fontWeight: 700,
    opacity: Math.min(1, frame / 12),
    color: interpolateColors(frame, [0, 24], ['#ffffff', '#e1ff61']),
    alignItems: 'center', justifyContent: 'center', transform: 'translateY(' + rise + 'px)',
  }}>{title}</AbsoluteFill>;
}

export function Bars() {
  const frame = useCurrentFrame();
  const {width, height} = useVideoConfig();
  return <AbsoluteFill style={{backgroundColor: '#e1ff61'}}>
    {Array.from({length: 9}, (_, i) => {
      const bar = interpolate(frame - i * 2, [0, 22], [0, height * (0.23 + i * 0.07)],
        {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
      return <div key={i} style={{
        position: 'absolute', top: height - bar, left: i * width / 9, width: width / 9 - 8,
        height: bar, backgroundColor: i === 8 ? '#ff592f' : '#2834eb',
      }} />;
    })}
  </AbsoluteFill>;
}
