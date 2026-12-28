# Bloodmotion

## Render an existing Remotion project

Keep the project's React components, Remotion imports and composition IDs. Change the CLI command used to render. Bloodmotion has no drop-in JavaScript API for `@remotion/renderer` calls such as `renderMedia()`.

Use the current Linux x86-64 build with its `bridge/` directory. The v0.2.0 ZIP predates `--fast` and the expanded native renderer. Use Node 22, install the trusted project's dependencies and add `esbuild` in that project for either optimized mode.

From the Bloodmotion directory, point to the entry that calls `registerRoot`. Replace the example path, ID and frame numbers with values from the project.

```sh
./bloodmotion compositions ../my-project/src/index.ts --native
./bloodmotion still ../my-project/src/index.ts HelloWorld preview.png --native --frame=60
./bloodmotion render ../my-project/src/index.ts HelloWorld sample.mp4 --native --frames=0-89
./bloodmotion render ../my-project/src/index.ts HelloWorld output.mp4 --native
```

Use the same `--props=props.json` throughout when supplying props. Paths resolve from the working directory. Frames start at zero and both range endpoints are included.

### Choose one rendering path

- **`--native`** renders supported TSX without Chrome. Prefer it for absolute layouts, simple animation, SVG and local media. Set fonts explicitly. Native stills need FFmpeg and local media also needs ffprobe. See [native compatibility](README.md#native-compatibility) for graphics dependencies and limits.
- **`--fast`** uses Chrome and the project's Remotion renderer. Switch to it for browser APIs, complex CSS, remote assets, unsupported native features or a mismatched preview.
- **No mode flag** runs the project's installed Remotion CLI. Use this for custom webpack loaders, CLI configuration or version issues with `--fast`. Install `@remotion/cli` matching the project's Remotion version.

Before a full export, inspect a representative still and a short range for fonts, clipping, timing and sound. Compare with the project CLI if fidelity matters. Check the final dimensions, fps, duration and expected audio with `ffprobe`. Report which mode produced the file.

## Render a standalone chart

Run `./bloodmotion examples/race.json demo.mp4` for a silent 720p chart with the binary alone. The [JSON timeline](README.md#timeline) supports title cards and two-bar comparisons.

## Work on this repository

This is a Blood package (`package.blood` + `.blood` files). Run `blood guide` for syntax and laws, `blood guide std` for typed stdlib signatures and `blood guide list` for all topics.

Follow [Rebuild](README.md#rebuild) and run `./build.sh` to build the native libraries before testing. After edits, run `blood check`, `blood test` (both auto-sync disk) and `blood lint`. For bridge changes, install the [benchmark prerequisites](README.md#reproduce-the-comparison) and run `python3 bench/compat.py`.
