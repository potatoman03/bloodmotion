"""Time 100 distinct 15-second chart exports, then decode and count every frame."""
import json
import subprocess
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "build"
N = 100
WORKERS = 8


def verify(path):
    # Decode outside the timed batch. Each frame produces one framecrc record.
    records = subprocess.check_output([
        "ffmpeg", "-v", "error", "-xerror", "-threads", "1", "-i", path,
        "-map", "0:v:0", "-vsync", "0", "-threads", "1", "-f", "framecrc", "-"
    ])
    frames = sum(line.startswith(b"0,") for line in records.splitlines())
    if frames != 450:
        raise ValueError(f"{path.name}: decoded {frames} frames, expected 450")
    return frames


def batch(folder):
    film = json.loads((ROOT / "examples/race.json").read_text())
    outputs = [folder / f"job-{i:03}.mp4" for i in range(1, N + 1)]
    for i, path in enumerate(outputs, 1):
        film["series"] = f"Bloodmotion   /   Export {i:03}"
        film["scenes"][1]["bars"][0]["value"] = i
        path.with_suffix(".json").write_text(json.dumps(film))

    def export(path):
        start = time.monotonic()
        subprocess.run([ROOT / "bloodmotion", path.with_suffix(".json"), path], check=True)
        return {
            "job": path.stem,
            "start": round(start - origin, 4),
            "finish": round(time.monotonic() - origin, 4),
        }

    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        origin = time.monotonic()
        timings = list(pool.map(export, outputs))
        elapsed = round(time.monotonic() - origin, 4)
        print(f"{N} exports in {elapsed}s. Verifying...", flush=True)
        frames = sum(pool.map(verify, outputs))
    return dict(exports=N, workers=WORKERS, seconds=elapsed, decoded_frames=frames, timings=timings)


if __name__ == "__main__":
    BUILD.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=BUILD) as tmp:
        results = batch(Path(tmp))
    (BUILD / "stress.json").write_text(json.dumps(results, indent=2) + "\n")
    print("Decoded", results["decoded_frames"], "frames")
