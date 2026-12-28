// Time is measured in the local frames exposed by useCurrentFrame(). A
// sequence's declared length stays visible even when its parent cuts it off.
export function timing(React, Time, Element) {
  const h = React.createElement;
  const Iteration = React.createContext(null);

  // A nested rate can put an integral boundary just below an integer.
  function snap(value) {
    const nearest = Math.round(value);
    return Math.abs(value - nearest) <= Number.EPSILON * Math.max(1, Math.abs(value)) * 8
      ? nearest : value;
  }

  function Sequence({children, from = 0, durationInFrames = Infinity, playbackRate = 1,
    layout = 'absolute-fill', style, width, height, name, showInTimeline, hidden = false,
    loop = false, freeze, trimBefore = 0, ...other}) {
    const parent = React.useContext(Time);
    if (Object.keys(other).length || !['absolute-fill', 'none'].includes(layout) ||
        (style && layout === 'none')) throw new Error('Unsupported Sequence options');
    if (!Number.isFinite(from) || !(durationInFrames > 0) || typeof durationInFrames !== 'number' ||
        !Number.isFinite(playbackRate) || playbackRate <= 0) throw new Error('Invalid Sequence timing');
    if (!Number.isInteger(trimBefore) || trimBefore < 0 ||
        (freeze != null && !Number.isFinite(freeze)) || (loop && !Number.isFinite(durationInFrames))) {
      throw new Error('Invalid Sequence trim, freeze or loop');
    }
    const local = snap((parent.frame - from) * playbackRate);
    if (hidden || local < 0 || (!loop && local >= durationInFrames)) return null;
    const frame = freeze ?? (trimBefore + (loop ? local % durationInFrames : local));
    const duration = durationInFrames === Infinity ? parent.duration : durationInFrames;
    const time = {frame, duration, rate: parent.rate * playbackRate, frozen: parent.frozen || freeze != null,
      width: width ?? parent.width, height: height ?? parent.height};
    let content = children;
    if (layout !== 'none' && (style || width != null || height != null)) {
      content = h(Element, {fill: true, style: {width, height, ...style}}, children);
    }
    if (loop) {
      const iteration = Math.floor(snap(local / durationInFrames));
      content = h(Iteration.Provider, {value: {iteration, durationInFrames}}, content);
    }
    return h(Time.Provider, {value: time}, content);
  }

  function Freeze({children, frame, active = true}) {
    const parent = React.useContext(Time);
    if (!Number.isFinite(frame)) throw new Error('Invalid Freeze frame');
    const enabled = typeof active === 'function' ? active(parent.frame) : active;
    if (!enabled) return children;
    return h(Time.Provider, {value: {...parent, frame, frozen: true}}, children);
  }

  function Loop({children, durationInFrames, times = Infinity, playbackRate = 1, ...props}) {
    const parent = React.useContext(Time);
    if (!Number.isInteger(durationInFrames) || durationInFrames <= 0 ||
        (times !== Infinity && (!Number.isInteger(times) || times < 0)) ||
        !Number.isFinite(playbackRate) || playbackRate <= 0) throw new Error('Invalid Loop timing');
    const iteration = Math.floor(snap(parent.frame * playbackRate / durationInFrames));
    if (iteration >= times) return null;
    const from = iteration * durationInFrames / playbackRate;
    return h(Iteration.Provider, {value: {iteration, durationInFrames}},
      h(Sequence, {...props, durationInFrames, playbackRate, from}, children));
  }
  Loop.useLoop = () => React.useContext(Iteration);

  function flattenScenes(children) {
    return React.Children.toArray(children).flatMap(item =>
      item.type === React.Fragment ? flattenScenes(item.props.children) : [item]);
  }

  function Series({children, ...props}) {
    let start = 0;
    const items = flattenScenes(children);
    const scenes = items.map((item, index) => {
      if (item.type !== Series.Sequence) throw new Error('Expected Series.Sequence inside Series');
      const {durationInFrames, offset = 0, playbackRate = 1, ...rest} = item.props;
      if (!Number.isInteger(offset) || (!Number.isInteger(durationInFrames) &&
          !(durationInFrames === Infinity && index === items.length - 1))) {
        throw new Error('Invalid Series.Sequence timing');
      }
      const from = start + offset;
      start = from + durationInFrames / playbackRate;
      return h(Sequence, {...rest, key: index, playbackRate, durationInFrames, from});
    });
    return h(Sequence, {layout: 'none', ...props}, scenes);
  }
  Series.Sequence = () => { throw new Error('Use Series.Sequence inside Series'); };
  return {Sequence, Freeze, Loop, Series};
}
