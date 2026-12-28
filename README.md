# Bloodmotion

[Download v0.2.0 for Linux x86-64](https://github.com/potatoman03/bloodmotion/releases/download/v0.2.0/Bloodmotion-linux-x86_64-v0.2.0.zip) · [v0.2.0 launch video](https://github.com/potatoman03/bloodmotion/releases/download/v0.2.0/Bloodmotion-launch.mp4)

Render existing Remotion projects, move clips between projects or turn a JSON timeline into a silent 1280 × 720, 30 fps H.264 MP4. The Linux x86-64 executable includes the font, video encoder and muxer. It uses the system C and math libraries. Tested on Ubuntu 22.04 with an x86-64-v3 CPU.

```sh
./bloodmotion examples/race.json video.mp4
```

Run `./build.sh` first when working from source. See [Rebuild](#rebuild) for prerequisites. Edit the JSON and run again. A successful render replaces the destination atomically. Exit status 2 indicates invalid input and 1 indicates an output or encoder failure.

## Benchmarks

**Bloodmotion used 92.9–97.2% less sampled peak memory on the four compositions below.** Speed varied by scene. Native rendering was 9.5× faster on the 4K60 chart, while Remotion was 2.1× faster on the 30-second launch film.

| Composition | Bloodmotion `--native` | Remotion CLI | Faster renderer | Native memory savings |
| --- | ---: | ---: | ---: | ---: |
| [5 min chart, 4K60](#five-minute-4k-stress-test) | 157.63 s / 90.0 MiB | 1,493.64 s / 3,201.0 MiB | Bloodmotion **9.5×** | **97.2%** |
| [28 s vertical launch video](#launch-video-benchmark) | 25.02 s / 210.3 MiB | 37.78 s / 2,967.4 MiB | Bloodmotion **1.51×** | **92.9%** |
| [10 s waveform, M5 Pro](#m5-pro-benchmarks) | 1.65 s / 77.2 MiB | 8.30 s / 1,842.3 MiB | Bloodmotion **5.02×** | **95.8%** |
| [30 s launch film, M5 Pro](#m5-pro-benchmarks) | 86.34 s / 279.6 MiB | 41.04 s / 5,620.7 MiB | Remotion **2.10×** | **95.0%** |

The table shows CLI wall time and sampled peak process-tree memory (PSS). The first two rows are single runs on an 8-vCPU Linux VM. The last two show medians of five runs in Linux ARM64 containers on a shared M5 Pro. Ratios use unrounded timings. These tests used builds newer than v0.2.0. The 4K encoders used different quality settings, and other checks shared the VM during part of Remotion’s run.

Across [six shorter projects](#remotion-project-benchmarks), `--native` rendered **2.8–12.6× faster** than Remotion with **90–95% lower peak PSS**. The Chrome-based `--fast` mode rendered **1.2–3.2× faster** with **26–55% lower peak PSS** and matched Remotion’s decoded video hashes on all six. These comparisons use medians of three runs after warm-up.

## Existing Remotion projects

Use Node.js 22 and keep the extracted directory together for the project commands. Point the CLI at the file calling `registerRoot`. Use trusted projects, since loading a project executes its code. Install the project's dependencies as usual, including a matching `@remotion/cli`.

```sh
./bloodmotion compositions ../my-project/src/index.ts
./bloodmotion render ../my-project/src/index.ts HelloWorld out.mp4 --props='{"titleText":"Welcome"}'
```

**Default mode** runs the project's own Remotion CLI from the nearest package root, preserving its configuration, browser, styles, assets, codecs and hooks. It uses the project's rendering pipeline and performance. Entry, output and props-file paths resolve from your working directory. Other flags are passed through to Remotion, including `--frames` and `--concurrency`. Tested with Remotion 4.0.550 and 4.0.551.

**Fast mode** uses esbuild, one Chrome instance for composition discovery and rendering, and the project's Remotion renderer. It supports imported stylesheets, public assets, local media imports and browser APIs. Install `esbuild` alongside the project's Remotion packages. This path uses internal Studio entry points tested with 4.0.550 and 4.0.551. Use default mode for custom webpack loaders, Remotion CLI configuration and other versions.

**Native mode** evaluates React in Node with esbuild and draws supported frames in Blood and C without Chrome. Both optional modes work with `compositions`, `render`, `still` and `clip`. The source build contains these changes. The v0.2.0 download predates fast mode and the extended native renderer.

```sh
npm ci --prefix bench
./bloodmotion compositions bench/fixture/index.tsx --native
./bloodmotion render bench/fixture/index.tsx Reel reel.mp4 --native --props='{"title":"One take.","seconds":5}'
./bloodmotion render bench/fixture/timing.tsx Timing cut.mp4 --fast --frames=47-77
./bloodmotion still bench/fixture/timing.tsx Timing preview.png --native --frame=67
./bloodmotion still bench/fixture/vector.tsx Cover cover.jpg --fast
./bloodmotion examples/race.json sample.mp4 --frames=103-140
```

Frame numbers start at zero. Ranges include both endpoints. Stills default to frame zero and accept PNG or JPEG. Both optional modes accept `--props` as a JSON object or file and `--muted` on video renders. Fast mode accepts `--scale` for renders and stills, plus `--concurrency`, `--crf` and `--x264-preset` for renders. Its H.264 defaults are CRF 18, veryfast and up to four workers. It sets 128 MiB and 64 MiB budgets for off-thread video and media caches respectively. Total memory includes Chrome, bundling, encoding and other processes.

### Native compatibility

- **Projects and timing.** Local JS, JSX, TS and TSX imports, synchronous React components, `registerRoot`, `Folder`, `Composition`, `Still`, default props, `calculateMetadata`, `useCurrentFrame`, `useVideoConfig`, `spring`, `interpolate`, `Sequence`, `Series`, `Loop` and `Freeze`. Sequences support offsets, trims, loops and playback rates. The Hello World starter uses the supported `Interactive.Div`, `Interactive.H1` and `Interactive.withSchema` wrappers.
- **Layout.** Use `AbsoluteFill` and absolute positioning, pixel or percentage lengths, simple centering, opacity, rounded corners, solid colors, two-stop linear gradients, translation, rotation and uniform scaling. Imported CSS needs `postcss` in the project and supports simple class selectors with inline overrides.
- **Graphics.** Plain single-line ASCII text uses embedded Geist. Styled text, system fonts, transformed boxes and SVG use the system's librsvg 2.46+ and Cairo (Ubuntu package `librsvg2-2`). SVG supports common primitives, paths, groups, gradients and text. Font availability, spacing, antialiasing and blending affect fidelity.
- **Media.** Install FFmpeg with ffprobe for local media and FFmpeg for stills. Use local imports or `staticFile` for `Img`, `Audio`, `Video`, `Html5Audio`, `Html5Video` and `OffthreadVideo`. The adapter also handles basic `Audio` and `Video` imports from `@remotion/media`. Use even display dimensions up to 4096, `contain`, `cover` or `fill`, integer trims, normal playback speed and constant volume. Match video spans to the available footage. Native mode supports eight simultaneous visual layers and 64 total media spans. Separate appearances, resizes or cuts can create additional spans. Sequential clips share decoder pipes and frame buffers. For adjacent small video clips up to 720p by area, a second decoder can prepare the next cut while the first is encoding. Audio mixes to stereo AAC at 48 kHz.
- **Resources.** Native compositions support even dimensions from 16 to 4096 on each axis, 1–120 integer fps and up to 18,000 frames. Node writes batches of 32 frame plans to an anonymous temporary file under the system temp directory. Disk usage grows with drawing commands. For ordinary graphics Node exits before x264 starts. Media renders keep Node active while FFmpeg streams decoded frames directly to the native process. Stills use a single raw I420 frame for TSX or a one-frame encode for exported JSON timelines.

Use a browser path for normal document flow, complex selectors, DOM effects, remote media and unsupported APIs. Native mode reports many unsupported constructs. React server rendering can silently omit browser behavior, so check a representative frame before a long export.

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

The receiving project uses its own Remotion installation and MP4 bundler support. The component uses `OffthreadVideo` and works with the browser paths or native local media support. The clip contains the rendered picture and any rendered audio. Change layers or props in the source project and export a new clip to update it. Add `--native` or `--fast` to select the clip renderer.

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

The benchmark needs Linux, Node 22, npm, Python 3.12, psutil, FFmpeg with ffprobe and Remotion's Chrome Headless Shell. After installing the benchmark dependencies, run `python3 bench/compat.py` to check all three project rendering paths, input overrides, unsupported features, clip transfer, export and a byte-for-byte native round trip.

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

## Remotion project benchmarks

Run each command from the repository root after installing the dependencies above. The default fixture generates a local MP4, PNG and WAV and combines them with CSS, a rotated video layer, vector animation and text. The tracks fixture tests timed sound, motion, portrait orientation, frame ranges, muting and a corrupted asset. Cuts uses twelve sequential clips at alternating sizes with a continuous image overlay.

```sh
python3 bench/compare.py --native
python3 bench/compare.py --native --tracks
python3 bench/compare.py --native --cuts
python3 bench/compare.py --native --entry bench/fixture/timing.tsx --id Timing
python3 bench/compare.py --native --entry bench/fixture/vector.tsx --id Vector
python3 bench/compare.py --native --entry ../template-helloworld/src/index.ts --id HelloWorld
```

Omit `--native` to compare only the browser paths. The last example requires a separate [Hello World project](https://github.com/remotion-dev/template-helloworld) with dependencies installed. Each command overwrites `build/comparison.json` with timings, process-tree PSS, stream metadata, decoded hashes and native video SSIM. The script runs one warm-up followed by three trials per mode, reversing the order each trial. It compares decoded video and audio hashes between the two browser paths. Native video uses a different rasterizer and encoder. The audio fixtures check decoded tone frequency, level and timing with tolerance for AAC padding.

Medians on the 8-vCPU Linux VM, with 50 ms between process-tree PSS samples. HelloWorld used Remotion 4.0.551 and the other fixtures used 4.0.550. The two browser paths used concurrency four, CRF 18 and the veryfast preset. All six pairs had identical decoded video hashes and both projects with sound also had matching decoded audio hashes. The final column compares native frames to the Remotion CLI, with 1.0 indicating identical images.

| Project | Remotion | Bloodmotion fast | Bloodmotion native | Native SSIM |
| --- | ---: | ---: | ---: | ---: |
| HelloWorld | 5.332 s / 1,292.0 MiB | 4.301 s / 954.7 MiB | 1.905 s / 68.9 MiB | 0.9938 |
| Media | 5.587 s / 1,251.5 MiB | 2.290 s / 775.7 MiB | 1.059 s / 126.6 MiB | 0.9941 |
| Tracks | 5.782 s / 1,331.8 MiB | 2.085 s / 724.4 MiB | 0.514 s / 111.4 MiB | 0.9972 |
| Timing | 5.035 s / 1,025.9 MiB | 2.003 s / 490.2 MiB | 0.400 s / 63.0 MiB | 0.9951 |
| Vector | 4.706 s / 1,003.3 MiB | 1.450 s / 452.0 MiB | 0.399 s / 63.0 MiB | 0.9937 |
| Cuts | 6.364 s / 1,458.9 MiB | 2.569 s / 852.2 MiB | 1.291 s / 110.4 MiB | 0.9958 |

## Launch video benchmark

We rendered the same vertical launch composition (1080 × 1920 at 30 fps) once per renderer. It combines animated SVG titles, two local video clips and stereo audio. The timer covered CLI startup through MP4 export, with 50 ms between process-tree PSS samples. Remotion used four workers and the veryfast preset. Both encoders used H.264 CRF 18.

FFmpeg decoded all 840 frames of both exports and measured **0.99747 mean video SSIM**. Both MP4s contained 48 kHz stereo AAC. The native file was 13.2 MB and the Remotion file was 6.1 MB.

## M5 Pro benchmarks

On a shared Apple M5 Pro, Docker Desktop exposed 18 logical CPUs to Debian 12 ARM64. Bloodmotion `f94007e` used `--native` and Remotion 4.0.550 used four Chromium workers. Both exported H.264 at CRF 18 and 1920 × 1080 at 30 fps. Each renderer warmed up once before five timed runs per composition. PSS sampling used a 50 ms interval. FFmpeg verified the outputs after timing.

| Composition | Native time range | Remotion time range | Native MP4 | Remotion MP4 | Mean video SSIM |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pulse, 300 frames | 1.58–1.72 s | 7.52–8.51 s | 1.84 MB | 2.42 MB | 0.99196 |
| Launch, 900 frames | 81.52–148.93 s | 36.87–49.38 s | 22.1 MB | 15.4 MB | 0.98528 |

Pulse is a silent waveform animation. Launch combines animated SVG gradients, embedded videos and stereo audio. Bloodmotion finished first in all five Pulse trials. Remotion finished first in all five Launch trials.

## Five-minute 4K stress test

Build from source and install the benchmark dependencies above. The native TSX fixture animates 32 bars, a progress line, changing colors and a frame counter at 3840 × 2160. Each run renders five minutes of silent H.264 video, checks timing and dimensions with ffprobe, then decodes and counts every frame with FFmpeg.

```sh
python3 bench/uhd.py --fps 30
python3 bench/uhd.py --fps 60
python3 bench/uhd.py --remotion --fps 60
```

Pass `--binary /path/to/bloodmotion` to test another build with its own adjacent bridge. Use `--output build/baseline.mp4` to retain that video for comparison. The script writes a JSON result beside each MP4.

| Build | FPS | Decoded frames | Export time | Sampled peak PSS | MP4 |
| --- | ---: | ---: | ---: | ---: | ---: |
| v0.2.0 | 30 | 9,000 | 183.546 s | 628.0 MiB | 28.2 MB |
| Source | 30 | 9,000 | 56.712 s | 81.5 MiB | 45.1 MB |
| Native (source build) | 60 | 18,000 | 128.117 s | 90.1 MiB | 78.5 MB |
| Native (packaged build) | 60 | 18,000 | 157.625 s | 90.0 MiB | 78.5 MB |
| Remotion 4.0.550 | 60 | 18,000 | 1,493.641 s | 3,201.0 MiB | 29.8 MB |

The [benchmark summary](#benchmarks) uses the slower 4K60 run from the unpacked Linux build. Both native 4K60 runs produced byte-identical MP4s.

These are single CLI runs on an 8-vCPU Intel Xeon Linux VM. The timer includes React evaluation and MP4 encoding. Verification runs after the timer stops. Memory is the highest sampled sum of process-tree PSS with a 100 ms wait between samples. PSS excludes temporary file storage and sampling can miss brief peaks. Drawing plans used about 26 MB of temporary space at 30 fps and 51 MB at 60 fps. FFmpeg measured 0.99986 mean SSIM across all 9,000 frame pairs against v0.2.0.

The 60 fps runs used different encoder settings. Bloodmotion used fixed QP 14 and Remotion used CRF 18, veryfast and four workers. Development checks shared the VM during part of the Remotion run, which can increase its elapsed time. Earlier native runs took 125.556 s, 146.056 s and 141.386 s and produced byte-identical files. Across all 18,000 frames the native video scored 0.98625 mean SSIM against Remotion. The fixture leaves the typeface unspecified, so Chrome used a serif face while Bloodmotion drew embedded Geist. The frame counter and title show the difference.

```sh
ffmpeg -xerror -i build/remotion-60.mp4 -i build/uhd-60.mp4 -lavfi ssim -f null -
```

## Batch stress test

After building the CLI, run `python3 bench/stress.py` with FFmpeg on your PATH. This creates 100 unique variants of the chart timeline by changing the series and one bar value. It runs up to eight Bloodmotion processes at once. The timer starts after input generation and ends when every process exits. A separate pass decodes every output with FFmpeg and checks the frame counts. The script removes temporary media and writes per-job times to `build/stress.json`.

The [recorded run](bench/stress.json) took 44.4649 seconds to export 25 minutes of footage. All 100 MP4s decoded at 450 frames each. This batch measures Bloodmotion alone.

## License and components

Bloodmotion is released under the [GNU General Public License, version 2 or later](LICENSE) (GPL-2.0-or-later). Third-party components retain their licenses.

- The executable incorporates x264 under GPL-2.0-or-later. See `vendor/x264` for the license, credits and corresponding Ubuntu source archives and packaging. The source for the Bloodmotion renderer is included with the executable.
- Geist at weight 650 comes from [Google Fonts](https://github.com/google/fonts/tree/main/ofl/geist) under the SIL Open Font License in `vendor/OFL.txt`.
- The vendored stb_truetype and minimp4 headers contain their license notices. Blood and Unicode notices are in `vendor`.
- The Remotion comparison uses separately installed npm packages under their respective terms.
