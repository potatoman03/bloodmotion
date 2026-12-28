import {layout, lineHeight, pixels} from './layout.mjs';

const shapes = new Set([
  'path', 'defs', 'g', 'circle', 'ellipse', 'rect', 'line', 'polygon', 'polyline',
  'text', 'tspan', 'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask', 'title',
]);

function scaling(value = 1) {
  const factor = Number(value);
  if (!Number.isFinite(factor)) throw new Error('Expected a uniform scale');
  return factor;
}

// Compose rotations and uniform scales about each element's center. Store
// the center in output coordinates so the native surface can be clipped.
export function transformBox(parent, box) {
  const rotation = parent.rotation ?? 0;
  const scale = parent.scale ?? 1;
  const radians = rotation * Math.PI / 180;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const dx = (x - (parent.x + parent.width / 2)) * scale;
  const dy = (y - (parent.y + parent.height / 2)) * scale;
  box.cx = (parent.cx ?? parent.x + parent.width / 2) + dx * Math.cos(radians) - dy * Math.sin(radians);
  box.cy = (parent.cy ?? parent.y + parent.height / 2) + dy * Math.cos(radians) + dx * Math.sin(radians);
  box.scale = scale * box.zoom;
  box.rotation = rotation + box.angle;
}

export function vectorRuntime(React, Box, Time, render, draw, Element) {
  const h = React.createElement;
  const Code = () => { throw new Error('Use code inside inline text'); };

  function emit(box, content) {
    if (!box.alpha || !box.width || !box.height || !box.scale) return;
    const {cx, cy, width, height, rotation, scale} = box;
    const radians = rotation * Math.PI / 180;
    const cos = Math.abs(Math.cos(radians) * scale);
    const sin = Math.abs(Math.sin(radians) * scale);
    const halfWidth = (cos * width + sin * height) / 2;
    const halfHeight = (sin * width + cos * height) / 2;
    const x = Math.max(0, 2 * Math.floor((cx - halfWidth) / 2));
    const y = Math.max(0, 2 * Math.floor((cy - halfHeight) / 2));
    const surfaceWidth = Math.min(box.screenWidth, 2 * Math.ceil((cx + halfWidth) / 2)) - x;
    const surfaceHeight = Math.min(box.screenHeight, 2 * Math.ceil((cy + halfHeight) / 2)) - y;
    if (surfaceWidth <= 0 || surfaceHeight <= 0) return;
    const transform = 'translate(' + (cx-x) + ' ' + (cy-y) + ') rotate(' + rotation +
      ') scale(' + scale + ') translate(' + (-width/2) + ' ' + (-height/2) + ')';
    const svg = render(h('svg', {xmlns: 'http://www.w3.org/2000/svg', width: surfaceWidth, height: surfaceHeight},
      h('g', {transform, opacity: box.alpha / 255}, content)));
    draw().push({x, y, width: surfaceWidth, height: surfaceHeight, color: 0, svg});
  }

  function Svg({style = {}, width, height, children, ...attrs}) {
    const parent = React.useContext(Box);
    const time = React.useContext(Time);
    const box = layout(parent, {width, height, ...style}, false);
    if (!box) return null;
    transformBox(parent, box);
    if (box.background) throw new Error('Use an SVG rect for the background');
    emit(box, h(Time.Provider, {value: time},
      h('svg', {...attrs, width: box.width, height: box.height}, children)));
    return null;
  }

  function background(box) {
    const {color, radius, axis, end_color, rotation} = box.background;
    const hex = rgb => '#' + rgb.toString(16).padStart(6, '0');
    const fill = hex(color);
    const solid = !axis;
    const rect = h('rect', {width: box.width, height: box.height, rx: radius,
      fill: solid ? fill : 'url(#paint)'});
    if (solid) return emit(box, rect);
    // CSS measures angles clockwise from up and projects the two opposite
    // corners onto a gradient line through the center of the box.
    const degrees = axis === 3 ? rotation / 1000 : axis === 1 ? 90 : 180;
    const radians = degrees * Math.PI / 180;
    const dx = Math.sin(radians);
    const dy = -Math.cos(radians);
    const half = (box.width * Math.abs(dx) + box.height * Math.abs(dy)) / 2;
    const gradient = h('linearGradient', {id: 'paint', gradientUnits: 'userSpaceOnUse',
      x1: box.width / 2 - dx * half, y1: box.height / 2 - dy * half,
      x2: box.width / 2 + dx * half, y2: box.height / 2 + dy * half},
      h('stop', {offset: 0, stopColor: fill}), h('stop', {offset: 1, stopColor: hex(end_color)}));
    emit(box, h('g', null, h('defs', null, gradient), rect));
  }

  function inlineText(box, items, style, heading, lineSize = box.size) {
    const size = box.size;
    const family = style.fontFamily === 'sans-serif' ? 'Arial' : style.fontFamily ?? 'sans-serif';
    const weight = style.fontWeight ?? (heading ? 'bold' : 'normal');
    const align = box.align;
    const anchor = ['start', 'end', 'middle'][align];
    let x = [0, box.width, box.width / 2][align];
    const spans = items.map((item, key) => {
      if (!React.isValidElement(item)) return String(item);
      const {style: run = {}, children, ...other} = item.props;
      if (![Element, Code].includes(item.type) || Object.keys(other).length ||
          !['number', 'string'].includes(typeof children)) throw new Error('Unsupported inline text');
      const {color, fontFamily, fontSize = size, marginLeft = 0, marginRight = 0,
        scale, display, ...rest} = run;
      if (Object.keys(rest).length || (display && display !== 'inline-block')) {
        throw new Error('Unsupported text span style');
      }
      const code = item.type === Code;
      const factor = scaling(scale);
      const spacing = pixels(marginLeft, box.width) + pixels(marginRight, box.width);
      // librsvg applies the first dx to the entire anchored chunk.
      if (key === 0 && align === 2) x -= spacing;
      return h('tspan', {key, fill: color, fontFamily: code ? 'monospace' : fontFamily,
        fontSize: Math.max(0.01, factor * pixels(fontSize, size)), dx: spacing || undefined,
        opacity: factor === 0 ? 0 : 1}, children);
    });
    const ascent = style.fontFamily === 'sans-serif' ? 0.87 : 0.83;
    const height = box.centered ? box.height : lineHeight(lineSize);
    emit(box, h('text', {x, y: Math.round((height - lineSize) / 2 + lineSize * ascent),
      textAnchor: anchor, fontFamily: family, fontSize: size, fontWeight: weight,
      fill: '#' + box.color.toString(16).padStart(6, '0'), xmlSpace: 'preserve'}, spans));
  }

  function type(tag) {
    if (tag === 'svg') return Svg;
    if (tag === 'code') return Code;
    if (shapes.has(tag)) return tag;
    throw new Error('Unsupported native element <' + tag + '>');
  }
  return {type, inlineText, background};
}
