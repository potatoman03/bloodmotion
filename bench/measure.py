"""Linux CLI-to-file comparison. Install psutil 7.1.3 and run npm ci in bench/ first."""
import json
import shutil
import statistics
import subprocess
import time
from pathlib import Path

import psutil

BENCH = Path(__file__).resolve().parent
ROOT = BENCH.parent
BUILD = ROOT / "build"
FIXTURE = ROOT / "examples/race.json"
FRAMES = sum(scene["frames"] for scene in json.loads(FIXTURE.read_text())["scenes"])


def sample_tree(parent):
    total = 0
    try:
        children = parent.children(recursive=True)
    except psutil.NoSuchProcess:
        return 0
    for process in [parent, *children]:
        try:
            total += process.memory_full_info().pss
        except psutil.NoSuchProcess:
            pass
    return total


def timed(command, interval=0.05, cwd=BENCH):
    start = time.perf_counter()
    process = subprocess.Popen(command, cwd=cwd)
    parent = psutil.Process(process.pid)
    peak = 0
    while process.poll() is None:
        peak = max(peak, sample_tree(parent))
        try:
            process.wait(timeout=interval)
        except subprocess.TimeoutExpired:
            pass
    elapsed = time.perf_counter() - start
    if process.returncode:
        raise subprocess.CalledProcessError(process.returncode, command)
    return {"seconds": round(elapsed, 3), "peak_pss_mib": round(peak / 2**20, 1)}


def render(name, command):
    out = BUILD / (name + ".mp4")
    out.unlink(missing_ok=True)
    result = timed([*command, out])
    probe = subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "v:0", "-of", "json",
        "-show_entries", "stream=width,height,nb_frames,codec_name,r_frame_rate", out
    ])
    stream = json.loads(probe)["streams"][0]
    assert stream["codec_name"] == "h264" and stream["r_frame_rate"] == "30/1"
    assert (stream["width"], stream["height"], int(stream["nb_frames"])) == (1280, 720, FRAMES)
    print(name, result, flush=True)
    return result


def main():
    BUILD.mkdir(exist_ok=True)
    (BENCH / "public").mkdir(exist_ok=True)
    shutil.copyfile(ROOT / "vendor/Geist.ttf", BENCH / "public/Geist.ttf")
    commands = {
        "Bloodmotion": [ROOT / "bloodmotion", FIXTURE],
        "Remotion": [BENCH / "node_modules/.bin/remotion", "render", "index.jsx", "Race",
                     "--concurrency=4", "--crf=18", "--x264-preset=veryfast", "--log=error"],
    }
    results = {name: [] for name in commands}
    print("Warm-up", flush=True)
    for name, cmd in commands.items():
        render(name, cmd)
    for trial in range(3):
        print(f"Trial {trial + 1}", flush=True)
        for name, cmd in commands.items():
            results[name].append(render(name, cmd))
    for name, runs in results.items():
        print(name, {key: statistics.median(run[key] for run in runs) for key in runs[0]})
    (BUILD / "results.json").write_text(json.dumps(results, indent=2) + "\n")


if __name__ == "__main__":
    main()
