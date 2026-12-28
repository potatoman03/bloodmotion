"""Time a five-minute TSX render, then decode and count every frame."""
import argparse
import json
import subprocess
from pathlib import Path

from measure import BENCH, BUILD, ROOT, timed


def verify(output, fps):
    frames = 300 * fps
    probe = subprocess.check_output([
        "ffprobe", "-v", "error", "-of", "json", "-show_entries",
        "stream=codec_name,width,height,r_frame_rate,duration,nb_frames", output,
    ])
    streams = json.loads(probe)["streams"]
    expected = dict(codec_name="h264", width=3840, height=2160, r_frame_rate=f"{fps}/1",
                    duration="300.000000", nb_frames=str(frames))
    if streams != [expected]:
        raise ValueError(f"Unexpected output streams: {streams}")
    progress = subprocess.check_output([
        "ffmpeg", "-v", "error", "-xerror", "-i", output, "-map", "0:v:0",
        "-vsync", "0", "-progress", "pipe:1", "-f", "null", "-",
    ], text=True)
    fields = dict(line.split("=", 1) for line in progress.splitlines())
    if fields["progress"] != "end" or int(fields["frame"]) != frames:
        raise ValueError(f"Incomplete decode: {fields}")
    return int(fields["frame"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    renderer = parser.add_mutually_exclusive_group()
    renderer.add_argument("--binary", type=Path, default=ROOT / "bloodmotion")
    renderer.add_argument("--remotion", action="store_true")
    parser.add_argument("--fps", type=int, choices=[30, 60], default=30)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    BUILD.mkdir(exist_ok=True)
    name = "remotion" if args.remotion else "uhd"
    output = (args.output or BUILD / f"{name}-{args.fps}.mp4").resolve()
    props = json.dumps({"fps": args.fps})
    command = ["render", BENCH / "fixture/uhd.tsx", "Wave", output, "--props=" + props]
    if args.remotion:
        command = [BENCH / "node_modules/.bin/remotion", *command, "--concurrency=4",
                   "--codec=h264", "--crf=18", "--x264-preset=veryfast", "--overwrite"]
    else:
        command = [args.binary.resolve(), *command, "--native"]
    result = timed(command, interval=0.1)
    result["fps"] = args.fps
    result["bytes"] = output.stat().st_size
    print(result, flush=True)
    result["decoded_frames"] = verify(output, args.fps)
    output.with_suffix(".mp4.json").write_text(json.dumps(result, indent=2) + "\n")
    print("Decoded", result["decoded_frames"], "frames")


if __name__ == "__main__":
    main()
