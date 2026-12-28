import {copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

export function exportProject(input, target) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const template = join(root, 'bench');
  mkdirSync(target);
  try {
    const publicDir = join(target, 'public');
    mkdirSync(publicDir);
    copyFileSync(join(root, 'vendor/Geist.ttf'), join(publicDir, 'Geist.ttf'));
    copyFileSync(join(root, 'vendor/OFL.txt'), join(target, 'OFL.txt'));
    copyFileSync(input, join(target, 'timeline.json'));
    for (const filename of ['BloodmotionVideo.jsx', 'package-lock.json']) {
      copyFileSync(join(template, filename), join(target, filename));
    }
    const manifest = JSON.parse(readFileSync(join(template, 'package.json'), 'utf8'));
    manifest.private = true;
    manifest.scripts = {
      start: 'remotion studio index.jsx',
      render: 'remotion render index.jsx Bloodmotion out.mp4',
    };
    writeFileSync(join(target, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
    const entry = readFileSync(join(template, 'index.jsx'), 'utf8')
      .replace('../examples/race.json', './timeline.json')
      .replace('id="Race"', 'id="Bloodmotion"');
    writeFileSync(join(target, 'index.jsx'), entry);
  } catch (error) {
    rmSync(target, {recursive: true, force: true});
    throw error;
  }
  console.log('Created ' + target + '. Run npm ci, then npm start or npm run render.');
}
