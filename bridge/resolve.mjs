import {existsSync, statSync} from 'node:fs';
import {basename, extname, join, resolve} from 'node:path';

// esbuild can match ./Guest to the importing guest.jsx on Linux. Respect
// an exact directory match for local index modules, including exported clips.
export const localDirectories = {
  name: 'local-directories',
  setup(build) {
    const extensions = ['.tsx', '.ts', '.jsx', '.js', '.css', '.json'];
    build.onResolve({filter: /^\.\.?\//}, ({path, resolveDir, importer}) => {
      const name = basename(importer, extname(importer));
      if (basename(path).toLowerCase() !== name.toLowerCase()) return;
      const target = resolve(resolveDir, path);
      if (!statSync(target, {throwIfNoEntry: false})?.isDirectory()) return;
      if (existsSync(join(target, 'package.json')) || extensions.some(ext => existsSync(target + ext))) return;
      for (const ext of extensions) {
        const index = join(target, 'index' + ext);
        if (statSync(index, {throwIfNoEntry: false})?.isFile()) return {path: index};
      }
    });
  },
};
