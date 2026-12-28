# Bloodmotion

[Download v0.2.0 for Linux x86-64](https://github.com/potatoman03/bloodmotion/releases/download/v0.2.0/Bloodmotion-linux-x86_64-v0.2.0.zip) · [Launch video](https://github.com/potatoman03/bloodmotion/releases/download/v0.2.0/Bloodmotion-launch.mp4)

**Five minutes of 4K60 in 2 min 6 s.** The source build rendered 18,000 frames of animated charts with 90.1 MiB sampled peak process-tree memory on an 8-vCPU Linux VM. [Reproduce the stress test](#five-minute-4k-stress-test)

Render existing Remotion projects, move clips between projects or turn a JSON timeline into a silent 1280 × 720, 30 fps H.264 MP4. The Linux x86-64 executable includes the font, video encoder and muxer. It uses the system C and math libraries. Tested on Ubuntu 22.04 with an x86-64-v3 CPU.

```sh
./bloodmotion examples/race.json video.mp4
```

Run `./build.sh` first when working from source. See [Rebuild](#rebuild) for prerequisites. Edit the JSON and run again. A successful render replaces the destination atomically. Exit status 2 indicates invalid input and 1 indicates an output or encoder failure.

## Existing Remotion projects

Use Node.js 22 and keep the extracted directory together for the project commands. Point the CLI at the file calling `registerRoot`. Use trusted projects, since loading a project executes its code. Install the project's dependencies as usual, including a matching `@remotion/cli`.

```sh
./bloodmotion compositions ../my-project/src/index.ts
./bloodmotion render ../my-project/src/index.ts HelloWorld out.mp4 --props='{"titleText":"Welcome"}'
```

**Default mode** runs the project's own Remotion CLI from the nearest package root, preserving its configuration, browser, styles, assets, codecs and hooks. It uses the project's rendering pipeline and performance. Entry, output and props-file paths resolve from your working directory. Other flags are passed through to Remotion, including `--frames` and `--concurrency`. Tested with Remotion 4.0.550 and 4.0.551.

**Native mode** samples React frames in Node and draws them in the Blood/C renderer without Chrome. Install `esbuild` in the target project if needed. The included multi-file TSX example uses the same source for either path.

```sh
npm ci --prefix bench
./bloodmotion compositions bench/fixture/index.tsx --native
./bloodmotion render bench/fixture/index.tsx Reel reel.mp4 --native --props='{"title":"One take.","seconds":5}'
./bloodmotion render bench/fixture/index.tsx Square square.mp4 --native
```

- The native adapter supports local JS, JSX, TS and TSX imports, synchronous React components, `registerRoot`, `Folder`, `Composition`, `defaultProps`, JSON input props, `calculateMetadata`, `Sequence`, `useCurrentFrame`, `useVideoConfig`, `spring` and `interpolate`.
- Use `AbsoluteFill`, absolutely positioned rectangles and single-line text in divs or spans. Inline styles include pixel/percentage dimensions, left/top, solid backgrounds, colors, font size, simple centering, opacity and translation along one axis. Text uses the embedded Geist face. Placement, blending and font metrics are approximate.
- Native TSX outputs silent MP4 at even dimensions from 16 to 4096 pixels per side, 1–120 integer fps and up to 18,000 frames. Node writes drawing commands to an anonymous temporary file in batches of 32 frames. Node exits before the native encoder starts. Temporary storage scales with the total number of drawing commands, and each batch fits in memory independently.
- Use the default path for external CSS, normal document flow, DOM effects, custom fonts, SVG, audio, images, video or arbitrary Remotion APIs. Native mode reports many unsupported constructs, but server-rendered React can also omit browser-only behavior. Compare a preview before relying on visual fidelity.

## Move a composition to another Remotion project

Use `clip` to render a composition once and reuse it in another Remotion 4 project. Install FFmpeg's `ffprobe` on the exporting machine for timing metadata. Choose a new folder in the destination project. The parent directory must exist.

```sh
./bloodmotion clip bench/fixture/index.tsx Reel ../other-project/src/Guest --props='{"seconds":5}'
```

This creates a folder with an MP4, a React component and TypeScript declarations. Move the folder as a unit. Import it from a sibling root file and add the composition inside your existing root.

```tsx
import {Clip, metadata, framesAt} from './Guest';

// Keep the original size, duration and frame rate.
<Composition id="Guest" component={Clip} {...metadata} />

// Or place it inside a video with a different frame rate.
// Get fps from useVideoConfig() in the receiving video.
<Sequence from={60} durationInFrames={framesAt(fps)}>
  <Clip muted fit="contain" />
</Sequence>
```

The receiving project uses its own Remotion installation and MP4 bundler support. The component uses `OffthreadVideo`, so render the receiving project in default mode. The clip contains the rendered picture and any rendered audio. Change layers or props in the source project and export a new clip to update it. For supported TSX, pass `--native` when creating the clip for silent output without Chrome.

## Export an editable Bloodmotion timeline

```sh
./bloodmotion export examples/race.json editable
(cd editable && npm ci && npm start)
```

The destination must be new. Edit `timeline.json` in the generated project, use Studio, or run `npm run render` inside it. To render that same project back through the native renderer, use the following command from the Bloodmotion directory.

```sh
./bloodmotion render editable/index.jsx Bloodmotion roundtrip.mp4 --native
```

The exported component exposes a timeline adapter that maps its resolved props to the original renderer. For custom changes to the JSX drawing logic, use the default Remotion path. To reuse the component elsewhere, copy `BloodmotionVideo.jsx`, `timeline.json`, `public/Geist.ttf` and `OFL.txt` into your Remotion project. Use the generated composition registration from `index.jsx` inside your existing root, choosing a unique composition ID. Keep one `registerRoot` call per project.

## Timeline

The prototype supports title cards and two-bar comparisons with animated values, captions and orange wipe transitions. Direct JSON rendering runs with just the executable.

- Set `series` to a name of up to 50 characters. Supply 1–20 objects in `scenes`.
- Each scene takes `frames` (45–900 including the transition), `title` (up to 42 characters) and `caption` (up to 84).
- For a title card, add `subtitle` (up to 32 characters). Opening cards use blue and later cards use lime.
- For a comparison, add `unit` (up to 10 characters) and a `bars` array of exactly two objects. Each requires a `label` (up to 32 characters) and an integer `value` from 0 to 999999999. The bars share a zero baseline and scale to the larger value.
- Use printable ASCII. Long lines shrink to fit. The renderer validates the whole timeline before opening the output.

`examples/race.json` contains the illustrative build data used for the workload. `examples/results.json` charts the actual benchmark results, with memory rounded to whole MiB.

## Rebuild

Use Blood 0.0.25, Clang 18, GCC, binutils, xxd and Ubuntu's libx264-dev. See [Blood installation](https://github.com/anomalyco/blood/tree/v0.0.25). Set BLOOD_CC if clang is versioned. The build script also accepts an unpacked multiarch development tree via X264_DIR (defaults to /usr).

```sh
./build.sh
blood check
blood test
blood lint
```

Blood handles JSON decoding, validation, timeline sampling, typography placement, chart geometry, easing and transitions. The Canvas service calls C for I420 rasterization, text masks, x264 encoding and minimp4 output. Direct JSON rendering runs in a single process. The optional project bridge starts Node.js.

The current encoder uses integer motion search, fixed frame timing and direct I420 drawing. Up to 1920 × 1080 pixels by area, it uses three frame threads and CRF 18. Larger renders share one frame across six slice threads, disable scene-cut detection and use fixed QP 14. This reduces x264 analysis memory and can increase output size.

## Reproduce the comparison

The benchmark needs Linux, Node 22, npm, Python 3.12, psutil, FFmpeg with ffprobe and Remotion's Chrome Headless Shell. After installing the benchmark dependencies, run `python3 bench/compat.py` to check both project rendering paths, input overrides, unsupported features, clip transfer, export and a byte-for-byte native round trip.

```sh
npm ci --prefix bench
(cd bench && node_modules/.bin/remotion browser ensure)
python3 -m pip install psutil==7.1.3
python3 bench/measure.py
ffmpeg -i build/Bloodmotion.mp4 -i build/Remotion.mp4 -lavfi ssim -f null -
```

The two implementations read the same 450-frame timeline and use the same Geist instance, composition, colors and animation formulas. Remotion 4.0.550 uses a React canvas with concurrency 4. The original v0.2.0 comparison used H.264 CRF 18 and the veryfast preset for both renderers, with four encoder threads in Bloodmotion. The final measured pair scored 0.9952 SSIM with FFmpeg and occupied about 651 KiB and 421 KiB respectively.

On an 8-vCPU Intel Xeon Linux VM, one warm-up per program preceded three alternating runs. Each timing starts at CLI launch and ends at exit, including setup, bundling where applicable, rendering and encoding. Memory is the highest observed sum of process-tree proportional set size (PSS), with a 50 ms wait between samples. Sampling can miss short peaks. These are medians for this template and machine.

| Renderer | Wall time | Sampled peak PSS |
| --- | ---: | ---: |
| Bloodmotion | 1.098 s | 59.5 MiB |
| Remotion | 12.328 s | 1,247.6 MiB |

The measurements were collected before the project was renamed to Bloodmotion. The renamed build produced a byte-identical MP4 on the chart workload. These figures apply to the direct JSON renderer on this workload. The Remotion bridge has separate costs. Raw results are in `bench/results.json`. A new run writes both MP4s and `build/results.json`.

## Five-minute 4K stress test

Build from source and install the benchmark dependencies above. The native TSX fixture animates 32 bars, a progress line, changing colors and a frame counter at 3840 × 2160. Each run renders five minutes of silent H.264 video, checks timing and dimensions with ffprobe, then decodes and counts every frame with FFmpeg.

```sh
python3 bench/uhd.py --fps 30
python3 bench/uhd.py --fps 60
```

Pass `--binary /path/to/bloodmotion` to test another build with its own adjacent bridge. Use `--output build/baseline.mp4` to retain that video for comparison. The script writes a JSON result beside each MP4.

| Build | FPS | Decoded frames | Export time | Sampled peak PSS | MP4 |
| --- | ---: | ---: | ---: | ---: | ---: |
| v0.2.0 | 30 | 9,000 | 183.546 s | 628.0 MiB | 28.2 MB |
| Source | 30 | 9,000 | 56.712 s | 81.5 MiB | 45.1 MB |
| Source | 60 | 18,000 | 125.556 s | 90.1 MiB | 78.5 MB |

These are single CLI runs on an 8-vCPU Intel Xeon Linux VM. The timer includes React evaluation and MP4 encoding. Verification runs after the timer stops. Memory is the highest sampled sum of process-tree PSS with a 100 ms wait between samples. PSS excludes temporary file storage and sampling can miss brief peaks. Drawing plans used about 26 MB of temporary space at 30 fps and 51 MB at 60 fps. FFmpeg measured 0.99986 mean SSIM across all 9,000 frame pairs against v0.2.0.

## Batch stress test

After building the CLI, run `python3 bench/stress.py` with FFmpeg on your PATH. This creates 100 unique variants of the chart timeline by changing the series and one bar value. It runs up to eight Bloodmotion processes at once. The timer starts after input generation and ends when every process exits. A separate pass decodes every output with FFmpeg and checks the frame counts. The script removes temporary media and writes per-job times to `build/stress.json`.

The [recorded run](bench/stress.json) took 44.4649 seconds to export 25 minutes of footage. All 100 MP4s decoded at 450 frames each. This batch measures Bloodmotion alone.

## License and components

Bloodmotion is released under the [GNU General Public License, version 2 or later](LICENSE) (GPL-2.0-or-later). Third-party components retain their licenses.

- The executable incorporates x264 under GPL-2.0-or-later. See `vendor/x264` for the license, credits and corresponding Ubuntu source archives and packaging. The source for the Bloodmotion renderer is included with the executable.
- Geist at weight 650 comes from [Google Fonts](https://github.com/google/fonts/tree/main/ofl/geist) under the SIL Open Font License in `vendor/OFL.txt`.
- The vendored stb_truetype and minimp4 headers contain their license notices. Blood and Unicode notices are in `vendor`.
- The Remotion comparison uses separately installed npm packages under their respective terms.
