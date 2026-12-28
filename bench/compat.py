"""Integration checks for Remotion and native rendering. Run after npm ci --prefix bench."""
import json
import os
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
    return score


def check_svg_order(folder):
    # Reuse slots at different sizes, skip frames and paint a second layer
    # inline. A moving transparent region exposes stale pixels from prior jobs.
    def layer(size, x, color):
        svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}">'
               f'<rect x="{x}" width="80" height="200" fill="{color}"/></svg>')
        return dict(x=0, y=0, width=size, height=size, color=0, svg=svg)

    frames = []
    for i in range(35):
        frame = [dict(x=0, y=0, width=640, height=640, color=0x112233)]
        if i % 5:
            frame.append(layer(512 + 2 * i, 10 * i, 'red'))
            frame.append(layer(128, i, 'blue'))
        frames.append(frame)
    plan = dict(width=640, height=640, fps=30, frames=frames)
    source = folder / 'vectors.json'
    source.write_text(json.dumps(plan))
    output = folder / 'vectors.mp4'
    cpus = os.sched_getaffinity(0)
    try:
        os.sched_setaffinity(0, {min(cpus)})
        run('--frame-plan', source, output)
    finally:
        os.sched_setaffinity(0, cpus)
    serial = output.read_bytes()
    run('--frame-plan', source, output)
    assert output.read_bytes() == serial
    inspect(output, 640, 640, 30, len(frames))

    # Fail with other jobs still in flight and preserve the previous export.
    frames[2][1]['svg'] = '<svg'
    source.write_text(json.dumps(plan))
    run('--frame-plan', source, output, fail=True)
    assert output.read_bytes() == serial
    assert not list(folder.glob(output.name + '.tmp.*'))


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


def check_grouped_labels(project):
    entry = project / 'labels.jsx'
    (project / 'labels.css').write_text('.card { background: #dd1111; }')
    entry.write_text("""import {AbsoluteFill, Composition, Loop, Sequence, Series, registerRoot} from 'remotion';
import './labels.css';
function Label() {
  const active = Loop.useLoop()?.iteration === 2;
  return <AbsoluteFill className="card" style={{backgroundColor: active ? '#122293' : '#11aa11'}}>
    <div style={{position: 'absolute', bottom: 80, fontSize: 32}}>Label</div>
    <div style={{fontFamily: 'Arial'}}>
      <span style={{position: 'absolute', top: 20, bottom: 20}}>
        Title <span style={{fontSize: 36}}>BIG</span>
      </span>
      <span style={{position: 'absolute', top: 20, bottom: 20, left: 180,
        display: 'flex', alignItems: 'center'}}>Center</span>
    </div>
  </AbsoluteFill>;
}
const Scene = () => <Series><>
  <Series.Sequence durationInFrames={2}><AbsoluteFill /></Series.Sequence>
  <Series.Sequence durationInFrames={12}>
    <Loop durationInFrames={12}><Sequence loop durationInFrames={4}><Label /></Sequence></Loop>
  </Series.Sequence>
</></Series>;
registerRoot(() => <Composition id="Labels" component={Scene}
  width={320} height={180} fps={24} durationInFrames={14} />);
""")
    # Compare the blue background and text bounds directly. The two paths
    # use different default fonts for the bottom label.
    baselines = []
    for mode in ('native', 'fast'):
        image = project / (mode + '.png')
        run('still', entry, 'Labels', image, '--' + mode, '--frame=11')
        rgb = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', image,
                                       '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'])
        assert all(abs(a - b) < 5 for a, b in zip(rgb[:3], (18, 34, 147)))
        blue = rgb[2::3]
        rows = [y for y in range(180) if min(blue[y*320:y*320+160]) < 60]
        centered = [y for y in range(180) if min(blue[y*320+160:(y+1)*320]) < 60]
        assert abs((min(centered) + max(centered)) / 2 - 90) <= 4
        title = [y for y in rows if y < 62]
        assert 23 <= min(title) <= 31 and 50 <= max(title) <= 56
        assert 85 <= max(rows) <= 100
        baselines.append(max(rows))
    assert abs(baselines[0] - baselines[1]) <= 4


def check_ranges(folder, project, film):
    direct = folder / 'direct.mp4'
    native = folder / 'range.mp4'
    run(film, direct, '--frames=103-140')
    run('render', project / 'index.jsx', 'Bloodmotion', native, '--native', '--frames=103-140')
    inspect(direct, 1280, 720, 30, 38)
    assert native.read_bytes() == direct.read_bytes()
    for frames in ['--frames=15-12', '--frames=0-450']:
        run(film, direct, frames, fail=True)
        run('render', ENTRY, 'Reel', native, '--native', frames, fail=True)
        assert native.read_bytes() == direct.read_bytes()

    entry = ENTRY.with_name('timing.tsx')
    for mode, target in [('--native', native), ('--fast', direct)]:
        run('render', entry, 'Timing', target, mode, '--frames=47-77')
        inspect(target, 768, 432, 30, 31)
    compare(native, direct)
    still = folder / 'still.png'
    run('still', entry, 'Timing', still, '--native', '--frame=67')
    preview = folder / 'preview.png'
    run('still', entry, 'Timing', preview, '--fast', '--frame=67')
    compare(still, preview)
    before = preview.read_bytes()
    run('still', entry, 'Timing', preview, '--native', '--frame=90', fail=True)
    assert preview.read_bytes() == before

    cover = ENTRY.with_name('vector.tsx')
    assert 'Cover 640x360 1fps 1 frames' in run('compositions', cover, '--native')
    photo = folder / 'cover.jpg'
    run('still', cover, 'Cover', photo, '--native')
    run('still', cover, 'Cover', preview, '--fast')
    compare(photo, preview)


def check(folder):
    check_svg_order(folder)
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
    check_grouped_labels(project)
    check_ranges(folder, project, film)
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
    run('render', guest, 'Guest', native, '--native')
    inspect(native, 640, 360, 24, 24)
    compare(native, browser)
    print('Remotion compatibility checks passed')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix='bloodmotion test ') as tmp:
        check(Path(tmp))
