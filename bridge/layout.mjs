// Conservative subset of inline CSS. Reject unimplemented properties before encoding.
const supported = new Set([
  'position', 'left', 'top', 'height', 'width', 'background', 'backgroundColor',
  'display', 'alignItems', 'justifyContent', 'flexDirection', 'textAlign', 'fontSize',
  'color', 'fontFamily', 'fontWeight', 'transform', 'opacity',
]);

function pixels(value, base) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const match = /^(-?\d+(?:\.\d+)?)(px|%)?$/.exec(value);
  if (!match) throw new Error('Expected a pixel or percentage length. Received ' + value);
  return Number(match[1]) * (match[2] === '%' ? base / 100 : 1);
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

export function layout(parent, style, fill) {
  for (const [key, value] of Object.entries(style)) {
    if (value != null && !supported.has(key)) throw new Error('Unsupported style ' + key);
  }
  if (style.display === 'none' || style.opacity === 0) return null;
  const opacity = Number(style.opacity ?? 1);
  if (!Number.isFinite(opacity)) throw new Error('Invalid opacity');
  if (style.position && style.position !== 'absolute') throw new Error('Expected absolute positioning');
  if (style.display && !['flex', 'block'].includes(style.display)) throw new Error('Unsupported display');
  if (style.fontFamily && style.fontFamily !== 'Geist') throw new Error('Native text uses Geist');
  if (style.fontWeight && ![600, 650, 700, 'bold'].includes(style.fontWeight)) {
    throw new Error('Native text uses Geist semibold');
  }
  let x = parent.x + pixels(style.left ?? 0, parent.width);
  let y = parent.y + pixels(style.top ?? 0, parent.height);
  if (style.transform && style.transform !== 'none') {
    const match = /^translate([XY])\((-?[\d.]+)px\)$/.exec(style.transform);
    if (!match) throw new Error('Only translateX(px) and translateY(px) are supported');
    const delta = pixels(match[2], 0);
    if (match[1] === 'X') x += delta;
    else y += delta;
  }
  const width = Math.round(pixels(style.width ?? parent.width, parent.width));
  const height = Math.round(pixels(style.height ?? parent.height, parent.height));
  if (width < 0 || height < 0) throw new Error('Negative dimensions');
  const column = (style.flexDirection ?? (fill ? 'column' : 'row')) === 'column';
  const horizontal = column ? style.alignItems : style.justifyContent;
  const vertical = column ? style.justifyContent : style.alignItems;
  if (vertical && !['center', 'flex-start'].includes(vertical)) throw new Error('Unsupported vertical alignment');
  const align = style.textAlign ?? horizontal ?? 'left';
  if (!['left', 'center', 'right', 'flex-start', 'flex-end'].includes(align)) throw new Error('Unsupported text alignment');
  const background = style.backgroundColor ?? style.background;
  return {
    x: Math.round(x), y: Math.round(y), width, height,
    alpha: Math.round(parent.alpha * Math.min(1, Math.max(0, opacity))),
    background: background && background !== 'transparent' ? color(background) : null,
    color: style.color == null ? parent.color : color(style.color),
    size: Math.round(pixels(style.fontSize ?? parent.size, parent.size)),
    align: align === 'center' ? 2 : ['right', 'flex-end'].includes(align) ? 1 : 0,
    centered: vertical === 'center',
  };
}

export function drawBox(commands, box, text) {
  const {x, y, width, height, background, alpha, color, size, align, centered} = box;
  if (background !== null) commands.push({x, y, width, height, alpha, color: background});
  if (!text || !width || !height) return;
  if (!/^[ -~]{1,512}$/.test(text) || size < 1 || size > 160) {
    throw new Error('Expected printable ASCII text at 1-160 px');
  }
  const pen = x + (align === 2 ? width / 2 : align === 1 ? width : 0);
  const baseline = y + (centered ? (height - size) / 2 : 0) + size * 0.87;
  commands.push({x: Math.round(pen), y: Math.round(baseline), width, height: size, color, text, align, alpha});
}
