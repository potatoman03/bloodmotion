"""Paired, warm-cache CLI benchmark for real Remotion projects on Linux."""
import argparse
import array
import hashlib
import json
import shutil
import statistics
import subprocess
import tempfile
from pathlib import Path

from compat import compare, run as invoke
from measure import BENCH, BUILD, ROOT, timed


def media_project(folder):
    for name in ('media.tsx', 'media.css', 'tracks.tsx', 'cuts.tsx'):
        shutil.copy(BENCH / 'fixture' / name, folder)
    shutil.copy(BENCH / 'package.json', folder)
    (folder / 'node_modules').symlink_to(BENCH / 'node_modules', target_is_directory=True)
    (folder / 'public').mkdir()
    for source, filename, args in [
        ('testsrc2=size=640x360:rate=24:duration=2', 'source.mp4', ['-c:v', 'libx264']),
        ('sine=frequency=440:duration=3:sample_rate=48000', 'public/tone.wav', []),
        ('color=c=cyan:size=144x80', 'public/mark.png', ['-frames:v', '1']),
    ]:
        subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', source, *args, folder / filename], check=True)
    return folder / 'media.tsx'


def decode(path, stream, frames=None):
    codec = 'rawvideo' if stream == 'v' else 'pcm_s16le'
    result = subprocess.run([
        'ffmpeg', '-v', 'error', '-xerror', '-i', path, '-map', '0:' + stream + ':0',
        '-progress', 'pipe:2', '-vsync', '0', '-c', codec, '-f', 'hash', '-hash', 'sha256', '-',
    ], capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
    fields = dict(line.split('=', 1) for line in result.stderr.splitlines() if '=' in line)
    assert fields['progress'] == 'end'
    if frames is not None:
        assert int(fields['frame']) == int(frames)
    return result.stdout.strip()


def inspect(path):
    streams = json.loads(subprocess.check_output([
        'ffprobe', '-v', 'error', '-of', 'json', '-show_entries',
        'stream=codec_name,width,height,nb_frames,r_frame_rate,sample_rate,channels,duration', path,
    ]))['streams']
    return streams


def check_audio(path, timed_track=True):
    # Tracks uses a 0.5–2.5 s tone. Media plays it throughout. Allow for AAC padding.
    samples = array.array('h', subprocess.check_output([
        'ffmpeg', '-v', 'error', '-xerror', '-i', path, '-map', '0:a:0',
        '-ar', '48000', '-ac', '1', '-f', 's16le', '-',
    ]))
    assert abs(len(samples) - 144000) < 2048
    if timed_track:
        assert max(map(abs, samples[:21000])) < 32
        assert max(map(abs, samples[123000:])) < 32
    # A 100 ms window of 440 Hz audio has about 44 rising zero crossings.
    first, last = (27000, 116000) if timed_track else (1200, 138000)
    for start in range(first, last, 4800):
        peak = max(map(abs, samples[start:start + 4800]))
        assert 650 < peak < 1600, peak
        rises = sum(samples[i-1] <= 0 < samples[i] for i in range(start, start + 4800))
        assert abs(rises - 44) < 3, rises


def check_portrait(folder):
    # The display matrix changes the intrinsic size from 640x360 to 360x640.
    subprocess.run(['ffmpeg', '-v', 'error', '-i', folder / 'source.mp4', '-c', 'copy',
                    '-metadata:s:v:0', 'rotate=90', folder / 'portrait.mp4'], check=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i',
                    'color=black@0:size=100x400,format=rgba', '-frames:v', '1',
                    folder / 'clear.png'], check=True)
    entry = folder / 'portrait.tsx'
    entry.write_text("""import {AbsoluteFill, Composition, Img, OffthreadVideo, registerRoot} from 'remotion';
import video from './portrait.mp4';
import clear from './clear.png';
const Gradient = () => <AbsoluteFill>
  <Img src={clear} style={{background: 'linear-gradient(#ffffff,#000000)'}} />
</AbsoluteFill>;
const Scene = ({stretch}) => <AbsoluteFill style={{background: '#101133'}}>
  <OffthreadVideo muted src={video} style={stretch ? {} : {position: 'absolute'}} />
</AbsoluteFill>;
registerRoot(() => <>
  <Composition id="Portrait" component={Scene} width={640} height={640}
    fps={24} durationInFrames={12} defaultProps={{stretch: false}} />
  <Composition id="Wide" component={Scene} width={3840} height={2160}
    fps={24} durationInFrames={12} defaultProps={{stretch: true}} />
  <Composition id="Gradient" component={Gradient} width={640} height={640}
    fps={24} durationInFrames={12} />
</>);
""")
    for scene, minimum in [('Portrait', 0.99), ('Wide', 0.98), ('Gradient', 0.99)]:
        for mode in ('native', 'fast'):
            invoke('still', entry, scene, folder / (mode + '.png'), '--' + mode, '--frame=9')
        assert compare(folder / 'native.png', folder / 'fast.png') > minimum


def check_hd_color(folder):
    # Untagged HD footage should retain its color across the source width
    # and when both dimensions are specified.
    subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i',
                    'color=yellow:size=1280x720:duration=0.2', '-c:v', 'libx264',
                    folder / 'yellow.mp4'], check=True)
    entry = folder / 'colors.tsx'
    entry.write_text("""import React from 'react';
import {Composition, OffthreadVideo, registerRoot} from 'remotion';
import video from './yellow.mp4';
const Scene = () => <>{[1278, 1280, 1282, 1282].map((width, i) =>
  <OffthreadVideo key={i} muted src={video} style={{position: 'absolute',
    top: i * 60, width, height: i === 3 ? 722 : undefined}} />)}</>;
registerRoot(() => <Composition id="Colors" component={Scene} width={320} height={240}
  fps={24} durationInFrames={4} />);
""")
    samples = []
    for mode in ('native', 'fast'):
        image = folder / (mode + '.png')
        invoke('still', entry, 'Colors', image, '--' + mode)
        rgb = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', image,
                                       '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'])
        samples.append([rgb[3 * (row * 320 + 160) + 1] for row in (30, 90, 150, 210)])
    assert max(samples[0]) - min(samples[0]) <= 2
    assert all(abs(a - b) <= 4 for a, b in zip(*samples))


def check_cut(entry):
    # Cutting the 24 fps source between frames at a different composition
    # rate must select the same source image as rendering from frame zero.
    folder = entry.parent
    check_portrait(folder)
    check_hd_color(folder)
    full = folder / 'full.mp4'
    cut = folder / 'cut.mp4'
    cross_rate = folder / 'cross-rate.tsx'
    cross_rate.write_text(entry.read_text().replace('fps={24}', 'fps={30}'))
    invoke('render', cross_rate, 'Tracks', full, '--native')
    invoke('render', cross_rate, 'Tracks', cut, '--native', '--frames=48-57')
    assert inspect(cut)[0]['nb_frames'] == '10'
    reference = folder / 'reference.mp4'
    subprocess.run(['ffmpeg', '-v', 'error', '-xerror', '-i', full,
                    '-vf', 'trim=start_frame=48:end_frame=58,setpts=PTS-STARTPTS',
                    '-an', '-c:v', 'libx264', '-crf', '0', reference], check=True)
    assert compare(reference, cut) > 0.995

    invoke('render', entry, 'Tracks', cut, '--native', '--muted')
    assert [stream['codec_name'] for stream in inspect(cut)] == ['h264']
    # The ESM-only media package exposes separate Audio and Video components.
    modern = folder / 'modern.tsx'
    modern.write_text(entry.read_text()
                      .replace('Audio, ', '').replace('OffthreadVideo, ', '')
                      .replace('OffthreadVideo', 'Video')
                      .replace('import clip', "import {Audio, Video} from '@remotion/media';\nimport clip"))
    invoke('render', modern, 'Tracks', cut, '--native')
    check_audio(cut)
    before = cut.read_bytes()
    (folder / 'public/mark.png').write_bytes(b'corrupt')
    invoke('render', entry, 'Tracks', cut, '--native', fail=True)
    assert cut.read_bytes() == before and not list(folder.glob('.bloodmotion-*'))


def run(entry, composition, modes, trials, media):
    cwd = entry.parent
    while not (cwd / 'package.json').is_file():
        if cwd.parent == cwd:
            raise ValueError('Missing project package.json')
        cwd = cwd.parent
    outputs = {name: BUILD / f'compare-{name}.mp4' for name in modes}
    cli = cwd / 'node_modules/.bin/remotion'
    runs = {mode: [] for mode in modes}
    for trial in range(trials + 1):
        for mode in modes if trial % 2 == 0 else reversed(modes):
            out = outputs[mode]
            out.unlink(missing_ok=True)
            if mode == 'remotion':
                cmd = [cli, 'render', entry, composition, out, '--log=error', '--concurrency=4',
                       '--codec=h264', '--crf=18', '--x264-preset=veryfast']
            else:
                cmd = [ROOT / 'bloodmotion', 'render', entry, composition, out, '--' + mode]
                if mode == 'fast':
                    cmd.append('--concurrency=4')
            result = timed(cmd, cwd=cwd)
            print(mode, trial or 'warm-up', result, flush=True)
            if trial:
                runs[mode].append(result)

    reference = outputs['remotion']
    streams = inspect(reference)
    if media:
        assert [s['codec_name'] for s in streams] == ['h264', 'aac'], streams
        assert int(streams[0]['nb_frames']) == 72
    metadata = {}
    hashes = {}
    ssim = {}
    for mode, path in outputs.items():
        result = inspect(path)
        metadata[mode] = result
        if mode == 'native' and media:
            assert result[0] == streams[0] and result[1]['codec_name'] == 'aac'
        else:
            assert result == streams, result
        if media:
            check_audio(path, timed_track=composition == 'Tracks')
        hashes[mode] = {'video': decode(path, 'v', result[0]['nb_frames'])}
        if any('channels' in s for s in streams):
            hashes[mode]['audio'] = decode(path, 'a')
        if mode == 'native':
            ssim[mode] = compare(reference, path)
        elif mode == 'fast':
            assert hashes[mode] == hashes['remotion'], hashes
        with path.open('rb') as file:
            print(mode, 'MP4', hashlib.file_digest(file, 'sha256').hexdigest())
        print(mode, 'median', {k: statistics.median(row[k] for row in runs[mode]) for k in runs[mode][0]})
    (BUILD / 'comparison.json').write_text(json.dumps({
        'composition': composition, 'streams': metadata, 'runs': runs, 'decoded': hashes, 'ssim': ssim,
    }, indent=2) + '\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group()
    source.add_argument('--entry', type=Path)
    parser.add_argument('--id')
    parser.add_argument('--native', action='store_true')
    source.add_argument('--tracks', action='store_true', help='Test timed tracks and cross-rate cuts')
    source.add_argument('--cuts', action='store_true', help='Test twelve sequential clips with a persistent overlay')
    parser.add_argument('--trials', type=int, default=3)
    args = parser.parse_args()
    if bool(args.entry) != bool(args.id) or args.trials < 1:
        parser.error('Specify --entry and --id together, and at least one trial')
    BUILD.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        entry = args.entry.resolve() if args.entry else media_project(Path(tmp))
        composition = args.id or 'Media'
        if args.tracks:
            entry = entry.with_name('tracks.tsx')
            composition = 'Tracks'
        if args.cuts:
            entry = entry.with_name('cuts.tsx')
            composition = 'Cuts'
        modes = ['remotion', 'fast']
        if args.native:
            modes.append('native')
        run(entry, composition, modes, args.trials, not args.entry and not args.cuts)
        if args.tracks and args.native:
            check_cut(entry)
