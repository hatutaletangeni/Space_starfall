# Frame pacing · 17 December 2026

One foreground desktop trial per mode in headless Chromium 158 on Linux, 9 logical cores, ANGLE Vulkan SwiftShader, 800 × 500 CSS pixels, chase view near star-0-p0. Adaptive pixel ratio ranged from 0.70 to 0.75. Trials exclude the first second. Each ran for about 15 seconds. Values are browser frame intervals in milliseconds, including scheduling delays.

| Mode | Output | Intervals | Median | 95th percentile | Worst |
|---|---|---:|---:|---:|---:|
| Classic | Direct | 543 | 16.7 | 50.0 | 83.3 |
| Enhanced | RGBA16F | 420 | 33.3 | 66.7 | 133.3 |
| Cinematic | RGBA16F | 404 | 33.3 | 66.7 | 116.7 |

Classic stayed smoother in this software run and remains the default. Short runs cannot establish sustained performance or distinguish small differences between the enhanced modes.

On a laptop or phone open **Mission → Navigate → Graphics & photo → Measure frame times**. Choose 90 seconds and start. Stay in the foreground with the same scene, settings and viewport. Reopen the panel and save JSON. Repeat each mode three times with the same starting save, device power state and resolution. Record the GPU separately if the browser hides its name. Repeat during landing, surface driving and dense wildlife. Keep hardware and software results separate.
