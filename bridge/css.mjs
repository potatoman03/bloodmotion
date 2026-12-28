// A solid shorthand and backgroundColor target the same property. A gradient
// is an image and remains visible over a later background color.
function apply(style, key, value) {
  if (key === 'background' && typeof value === 'string') {
    if (value.startsWith('linear-gradient(')) {
      delete style.backgroundColor;
    } else {
      delete style.background;
      key = 'backgroundColor';
    }
  }
  style[key] = value;
}

// Resolve plain class selectors in stylesheet order, then apply inline overrides.
// Reject rules whose cascade would need a DOM or a browser layout engine.
export function classStyles(project, css) {
  const rules = [];
  if (css) {
    const sheet = project('postcss').parse(css, {from: undefined});
    for (const rule of sheet.nodes) {
      if (rule.type === 'comment') continue;
      if (rule.type !== 'rule' || rule.selectors.some(s => !/^\.[\w-]+$/.test(s))) {
        throw new Error('Native CSS requires simple class selectors');
      }
      const declarations = [];
      for (const node of rule.nodes) {
        if (node.type === 'comment') continue;
        if (node.type !== 'decl' || node.important) throw new Error('Unsupported native CSS declaration');
        const {prop, value} = node;
        if (prop === 'font') {
          const font = /^(?:(bold|normal|[1-9]00)\s+)?(\d+(?:\.\d+)?px)\s+(.+)$/.exec(value);
          if (!font) throw new Error('Use a font weight, pixel size and family');
          declarations.push(['fontWeight', font[1] ?? 'normal'], ['fontSize', font[2]], ['fontFamily', font[3]]);
        } else {
          const name = prop.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
          if (!/^[a-z][a-zA-Z]*$/.test(name)) throw new Error('Unsupported CSS property ' + prop);
          declarations.push([name, value]);
        }
      }
      rules.push({classes: rule.selectors.map(s => s.slice(1)), declarations});
    }
  }
  return (className, inline) => {
    if (!className && (inline.background == null || inline.backgroundColor == null)) return inline;
    const names = className ? className.trim().split(/\s+/) : [];
    const style = {};
    for (const rule of rules) {
      if (!rule.classes.some(name => names.includes(name))) continue;
      for (const [key, value] of rule.declarations) apply(style, key, value);
    }
    if (className && !Object.keys(style).length) throw new Error('Missing CSS for ' + className);
    for (const [key, value] of Object.entries(inline)) {
      if (value != null) apply(style, key, value);
    }
    return style;
  };
}
