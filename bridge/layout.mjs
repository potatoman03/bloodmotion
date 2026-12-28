// Conservative subset of inline CSS. Reject unimplemented properties before encoding.
const supported = new Set([
  'position', 'left', 'top', 'right', 'bottom', 'inset', 'borderRadius', 'height', 'width', 'background', 'backgroundColor',
  'marginLeft', 'marginTop', 'rotate', 'scale',
  'display', 'alignItems', 'justifyContent', 'flexDirection', 'textAlign', 'fontSize',
  'color', 'fontFamily', 'fontWeight', 'transform', 'translate', 'opacity',
]);

export function pixels(value, base) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const match = /^(-?\d+(?:\.\d+)?)(px|%)?$/.exec(value);
  if (!match) throw new Error('Expected a pixel or percentage length. Received ' + value);
  return Number(match[1]) * (match[2] === '%' ? base / 100 : 1);
}

export function lineHeight(size) {
  return Math.ceil(size * 1.15);
}

function color(value) {
  const rgb = /^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*1(?:\.0+)?)?\)$/.exec(value);
  if (rgb && rgb.slice(1).every(n => Number(n) <= 255)) {
    return (Number(rgb[1]) << 16) | (Number(rgb[2]) << 8) | Number(rgb[3]);
  }
  if (value === 'white') return 0xffffff;
  if (value === 'black') return 0;
  if (/^#[0-9a-f]{3}$/i.test(value)) value = value.replace(/[0-9a-f]/gi, c => c + c);
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error('Unsupported color ' + value);
  return parseInt(value.slice(1), 16);
}

function paint(value) {
  if (value == null || value === 'transparent') return null;
  const gradient = /^linear-gradient\(\s*(?:(to (?:right|left|top|bottom)|-?\d+(?:\.\d+)?deg)\s*,\s*)?([#\w]+)\s*,\s*([#\w]+)\s*\)$/.exec(value);
  if (gradient) {
    const [, direction = 'to bottom', from, to] = gradient;
    if (direction.endsWith('deg') && !['0deg', '90deg', '180deg', '270deg'].includes(direction)) {
      return {color: color(from), end_color: color(to), axis: 3, rotation: Math.round((degrees(direction) % 360) * 1000)};
    }
    const horizontal = ['to left', 'to right', '90deg', '270deg'].includes(direction);
    const reverse = ['to left', 'to top', '0deg', '270deg'].includes(direction);
    return {color: color(reverse ? to : from), end_color: color(reverse ? from : to),
      axis: horizontal ? 1 : 2};
  }
  return {color: color(value)};
}

function bounds(start, end, length, parent) {
  const leading = pixels(start ?? 0, parent);
  const trailing = pixels(end ?? 0, parent);
  const stretch = start != null && end != null;
  const size = length == null ? (stretch ? parent - leading - trailing : parent) : pixels(length, parent);
  if (length != null && size < 0) throw new Error('Negative dimensions');
  const origin = start == null && end != null ? parent - trailing - size : leading;
  return [origin, Math.max(0, Math.round(size))];
}

function degrees(value) {
  const angle = /^(-?\d+(?:\.\d+)?)deg$/.exec(value);
  if (!angle) throw new Error('Use degrees for rotation');
  return Number(angle[1]);
}

function transforms(style, width, height) {
  const parts = style.translate && style.translate !== 'none' ? String(style.translate).trim().split(/\s+/) : [];
  if (parts.length > 2) throw new Error('Unsupported 3D translation');
  let x = pixels(parts[0] ?? 0, width);
  let y = pixels(parts[1] ?? 0, height);
  let rotation = style.rotate == null ? 0 : degrees(style.rotate);
  let scale = Number(style.scale ?? 1);
  let transform = style.transform?.trim() ?? '';
  if (transform === 'none') transform = '';
  while (transform) {
    const match = /^(translate[XY]?|scale|rotate)\(\s*([^,\s)]+)\s*(?:,\s*([^,\s)]+)\s*)?\)\s*/.exec(transform);
    if (!match || (match[1] !== 'translate' && match[3])) throw new Error('Unsupported transform ' + transform);
    const [, name, first, second] = match;
    if (name === 'scale') scale *= Number(first);
    else if (name === 'rotate') rotation += degrees(first);
    else {
      const dx = name === 'translateY' ? 0 : pixels(first, width);
      const dy = pixels(name === 'translateY' ? first : second ?? 0, height);
      const radians = rotation * Math.PI / 180;
      x += scale * (dx * Math.cos(radians) - dy * Math.sin(radians));
      y += scale * (dy * Math.cos(radians) + dx * Math.sin(radians));
    }
    transform = transform.slice(match[0].length);
  }
  if (!Number.isFinite(scale)) throw new Error('Expected a uniform scale');
  return [x, y, rotation, scale];
}

export function layout(parent, style, fill) {
  for (const [key, value] of Object.entries(style)) {
    if (value != null && !supported.has(key)) throw new Error('Unsupported style ' + key);
  }
  if (style.display === 'none') return null;
  const opacity = Number(style.opacity ?? 1);
  if (!Number.isFinite(opacity)) throw new Error('Invalid opacity');
  if (style.position && style.position !== 'absolute') throw new Error('Expected absolute positioning');
  if (style.display && !['flex', 'block'].includes(style.display)) throw new Error('Unsupported display');
  const [left, width] = bounds(style.left ?? style.inset, style.right ?? style.inset, style.width, parent.width);
  const [top, height] = bounds(style.top ?? style.inset, style.bottom ?? style.inset, style.height, parent.height);
  const [dx, dy, angle, zoom] = transforms(style, width, height);
  const x = parent.x + left + dx + pixels(style.marginLeft ?? 0, parent.width);
  const y = parent.y + top + dy + pixels(style.marginTop ?? 0, parent.width);
  if (width !== height && String(style.borderRadius).includes('%')) {
    throw new Error('Percentage corner radii require square boxes');
  }
  const radius = Math.min(Math.floor(Math.min(width, height) / 2),
    Math.round(pixels(style.borderRadius ?? 0, width)));
  if (radius < 0) throw new Error('Negative border radius');
  const column = (style.flexDirection ?? (fill ? 'column' : 'row')) === 'column';
  const horizontal = column ? style.alignItems : style.justifyContent;
  const vertical = column ? style.justifyContent : style.alignItems;
  if (vertical && !['center', 'flex-start'].includes(vertical)) throw new Error('Unsupported vertical alignment');
  const align = style.textAlign ?? horizontal ?? 'left';
  if (!['left', 'center', 'right', 'flex-start', 'flex-end'].includes(align)) throw new Error('Unsupported text alignment');
  const background = paint(style.background ?? style.backgroundColor);
  if (background && radius) background.radius = radius;
  return {
    screenWidth: parent.screenWidth, screenHeight: parent.screenHeight, angle, zoom, radius,
    stretchWidth: column && (style.display === 'flex' || (fill && style.display == null)) && !style.alignItems,
    transformed: parent.transformed || angle !== 0 || zoom !== 1,
    x: Math.round(x), y: Math.round(y), width, height,
    alpha: Math.round(parent.alpha * Math.min(1, Math.max(0, opacity))),
    background,
    color: style.color == null ? parent.color : color(style.color),
    fontFamily: style.fontFamily ?? parent.fontFamily,
    fontWeight: style.fontWeight ?? parent.fontWeight,
    size: Math.round(pixels(style.fontSize ?? parent.size, parent.size)),
    align: align === 'center' ? 2 : ['right', 'flex-end'].includes(align) ? 1 : 0,
    centered: vertical === 'center',
  };
}

export function drawBox(commands, box, text) {
  const {x, y, width, height, background, alpha, color, size, align, centered} = box;
  if (background !== null) commands.push({x, y, width, height, alpha, ...background});
  if (!text || !width || !height) return;
  if (!/^[ -~]{1,512}$/.test(text) || size < 1 || size > 160) {
    throw new Error('Expected printable ASCII text at 1-160 px');
  }
  const pen = x + (align === 2 ? width / 2 : align === 1 ? width : 0);
  const baseline = y + (centered ? (height - size) / 2 : 0) + size * 0.87;
  commands.push({x: Math.round(pen), y: Math.round(baseline), width, height: size, color, text, align, alpha});
}
