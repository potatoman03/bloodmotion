"""Integration checks for both Remotion paths. Run after npm ci --prefix bench."""
import json
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENTRY = ROOT / 'bench/fixture/index.tsx'


def run(*args, fail=False):
    result = subprocess.run([ROOT / 'bloodmotion', *args], capture_output=True, text=True)
    assert (result.returncode != 0) == fail, result.stdout + result.stderr
    return result.stdout + result.stderr


def inspect(path, width, height, fps, frames):
    data = subprocess.check_output([
        'ffprobe', '-v', 'error', '-select_streams', 'v:0', '-of', 'json',
        '-show_entries', 'stream=width,height,r_frame_rate,nb_frames', path,
    ])
    info = json.loads(data)['streams'][0]
    assert (info['width'], info['height']) == (width, height)
    assert info['r_frame_rate'] == f'{fps}/1' and int(info['nb_frames']) == frames
    subprocess.run(['ffmpeg', '-v', 'error', '-xerror', '-i', path, '-f', 'null', '-'], check=True)


def compare(first, second):
    result = subprocess.run([
        'ffmpeg', '-nostats', '-i', first, '-i', second, '-lavfi', 'ssim', '-f', 'null', '-'
    ], text=True, capture_output=True, check=True)
    score = float(result.stderr.rsplit('All:', 1)[1].split()[0])
    print('Full-video SSIM', score, flush=True)
    assert score > 0.97


def check_partial_render(project, output):
    # Throw after a complete batch has been written to the plan.
    entry = project / 'failure.jsx'
    entry.write_text("""import {AbsoluteFill, Composition, registerRoot, useCurrentFrame} from 'remotion';
function LateError() {
  if (useCurrentFrame() === 50) throw new Error('late frame error');
  return <AbsoluteFill style={{background: '#cc5511'}} />;
}
registerRoot(() => <Composition id="LateError" component={LateError}
  width={320} height={180} fps={30} durationInFrames={67} />);
""")
    before = output.read_bytes()
    assert 'late frame error' in run('render', entry, 'LateError', output, '--native', fail=True)
    assert output.read_bytes() == before
    assert not list(output.parent.glob(output.name + '.tmp.*'))


def check(folder):
    props = folder / 'custom props.json'
    props.write_text(json.dumps({'title': 'One take.', 'seconds': 5}))
    listed = run('compositions', ENTRY, '--native', '--props', props)
    assert 'Reel 720x1280 24fps 120 frames' in listed and 'Square' in listed
    native, browser = folder / 'native.mp4', folder / 'browser.mp4'
    for target, flags in [(native, ['--native']), (browser, ['--concurrency=4', '--log=error'])]:
        run('render', ENTRY, 'Reel', target, '--props', props, *flags)
        inspect(target, 720, 1280, 24, 120)
    compare(native, browser)
    before = native.read_bytes()
    assert 'Unsupported' in run('render', ENTRY, 'BrowserOnly', native, '--native', fail=True)
    assert 'Unknown composition' in run('render', ENTRY, 'Missing', native, '--native', fail=True)
    assert native.read_bytes() == before
    native_clip = folder / 'NativeGuest'
    run('clip', ENTRY, 'Reel', native_clip, '--native', '--props', props)
    assert (native_clip / 'clip.mp4').read_bytes() == before
    clip = folder / 'Guest'
    run('clip', ENTRY, 'BrowserOnly', clip, '--native', fail=True)
    assert not clip.exists()
    run('clip', ENTRY, 'BrowserOnly', clip)
    run('clip', ENTRY, 'BrowserOnly', clip, fail=True)
    inspect(clip / 'clip.mp4', 640, 360, 30, 30)
    # Match Node's lexical path resolution even if a symlink precedes '..'.
    nested = folder / 'other' / 'nested'
    nested.mkdir(parents=True)
    link = folder / 'link'
    link.symlink_to(nested)
    protected = nested.parent / native.name
    protected.write_bytes(b'original')
    run('render', ENTRY, 'Square', link / '..' / native.name, '--native')
    assert protected.read_bytes() == b'original'
    inspect(native, 720, 720, 30, 60)

    # Use the same dependencies as bench without another network install.
    project = folder / 'Editable project'
    film = ROOT / 'examples/race.json'
    run('export', film, project)
    run('export', film, project, fail=True)
    (project / 'node_modules').symlink_to(ROOT / 'bench/node_modules', target_is_directory=True)
    check_partial_render(project, native)
    invalid = json.loads(film.read_text())
    invalid['series'] = 'x' * 51
    result = subprocess.run([
        ROOT / 'bloodmotion', 'render', project / 'index.jsx', 'Bloodmotion', browser,
        '--native', '--props', json.dumps({'film': invalid}),
    ], capture_output=True)
    assert result.returncode == 2, result.stderr
    run(film, native)
    run('render', project / 'index.jsx', 'Bloodmotion', browser, '--native')
    assert native.read_bytes() == browser.read_bytes()
    run('render', project / 'index.jsx', 'Bloodmotion', browser, '--log=error', '--concurrency=4')
    inspect(browser, 1280, 720, 30, 450)
    compare(native, browser)

    clip.rename(project / 'Guest')
    guest = project / 'guest.jsx'
    guest.write_text("""import {Composition, registerRoot} from 'remotion';
import {Clip, framesAt, metadata} from './Guest';
registerRoot(() => <Composition id="Guest" component={Clip} {...metadata}
  fps={24} durationInFrames={framesAt(24)} />);
""")
    run('render', guest, 'Guest', browser, '--log=error')
    inspect(browser, 640, 360, 24, 24)
    compare(project / 'Guest/clip.mp4', browser)
    print('Remotion compatibility checks passed')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix='bloodmotion test ') as tmp:
        check(Path(tmp))
