# Third-party licences and attributions

`film-dust` itself is under the MIT licence ([LICENSE](LICENSE)). This file lists what
it builds on, what a distribution of it must carry, and where the model weights come
from.

## ONNX Runtime

- Project: <https://github.com/microsoft/onnxruntime>
- Licence: MIT, Copyright (c) Microsoft Corporation.
- Use: the network runs in ONNX Runtime **1.23.2**, which `film-dust` opens at run
  time (`ort`'s `load-dynamic`). This repository neither contains nor downloads it,
  and the build links nothing from it.
- **Redistribution:** a package that ships `libonnxruntime.so`, `libonnxruntime.dylib`
  or `onnxruntime.dll` beside `film-dust` must include ONNX Runtime's `LICENSE` and
  its `ThirdPartyNotices.txt`, both found in the official release archives.

## FILM-AA and FilmDamageSimulator (training data behind `r17-ultra`, `r15-ultra`, `r14-gated`, `r8-rgb-syn` and `r4-mixed`)

The v8 colour decoder was fine-tuned from v7. Versions 6 and 7 inherit
the v5 colour branch, so the training data attribution below also applies
to these later versions.

The `r17-ultra` (v5), `r15-ultra` (v4), `r14-gated` (v3), `r8-rgb-syn` (v2) and
`r4-mixed` (v1) weights all derive from synthetic training pairs in which 70% of defect
shapes are cut from the FILM-AA dataset's annotated dust, dirt and hair (`r8-rgb-syn`
was warm-started from `r4-mixed`, and `r17-ultra` / `r15-ultra` / `r14-gated` freeze
`r8-rgb-syn` as their base and composite training-partition FILM-AA shapes onto real
clean film crops for their colour refiners).

- D. Ivanova, J. Williamson, P. Henderson, *Simulating analogue film damage to analyse
  and improve artefact restoration on high-resolution scans*, Computer Graphics Forum
  42(2), Eurographics 2023. <https://doi.org/10.1111/cgf.14749>
- Code: <https://github.com/daniela997/FilmDamageSimulator> (MIT licence).
- Dataset: FILM-AA on Figshare, <https://doi.org/10.6084/m9.figshare.21803292.v1>.
  The Figshare record has **no separate licence field**. The authors' repository is
  MIT-licensed. The dataset's own terms for training and for distributing weights
  derived from it are therefore not stated separately. Anyone redistributing the
  `r17-ultra`, `r15-ultra`, `r14-gated`, `r8-rgb-syn` or `r4-mixed` weights should cite
  the paper above, and should decide for themselves whether that is enough for their use.
- No FILM-AA images, masks or derived shapes are in this repository; the weights
  are not in it either.
- **Alternative:** the `r4-procedural` pack was trained on procedural shapes only:
  none of its training samples contains a FILM-AA image, mask or shape. It finds less
  real dust (dice 0.56 against 0.64 at scanner scale on held-out real shapes). It loads
  and runs exactly as `r4-mixed` does. It is the choice where weights trained on
  FILM-AA shapes are unwanted. Two indirect links remain, and anyone with a strict
  requirement should weigh them:
  - the defect counts per mm² of its synthetic data were drawn from FILM-AA's
    annotation densities;
  - its checkpoint was selected on validation sets that include FILM-AA validation
    shapes.

## RAWmakase

- Project: RAWmakase (`pch/rawmakase`), MIT licence.
- `film-dust` shares RAWmakase's model pack contract (`rawmakase-film-dust-pack`
  version 1), its scanner RGB and intensity preprocessing, and its tiling rules. Its
  contract, intensity, tiler, ONNX Runtime loader, SilverFast TIFF/DNG reader and `.npy`
  code were ported from RAWmakase's sources. The SciPy-exact contrast filter, the TIFF
  directory reader and the CLI are new here.

## Rust crates

All crates are fetched from crates.io at build time; none are vendored. Direct
dependencies:

| Crate | Version | Licence |
|---|---|---|
| `ort` | =2.0.0-rc.15 | MIT OR Apache-2.0 |
| `image` (PNG and TIFF only) | 0.25.10 | MIT OR Apache-2.0 |
| `clap` | 4 | MIT OR Apache-2.0 |
| `roxmltree` | 0.21 | MIT OR Apache-2.0 |
| `serde`, `serde_json` | 1 | MIT OR Apache-2.0 |
| `sha2` | 0.11 | MIT OR Apache-2.0 |
| `rayon` | 1.12 | MIT OR Apache-2.0 |
| `anyhow` | 1 | MIT OR Apache-2.0 |
| `tempfile` (tests only) | 3 | MIT OR Apache-2.0 |

Transitive dependencies of a normal build are permissively licensed. Most are
`MIT OR Apache-2.0`. The rest:

- MIT: `tiff`, `fax`, `simd-adler32`, `strsim`, `zmij`
- `0BSD OR MIT OR Apache-2.0`: `adler2`
- ISC: `libloading`
- `BSD-3-Clause OR Apache-2.0`: `moxcms`, `pxfm`
- `BSD-2-Clause OR Apache-2.0 OR MIT`: `zerocopy`
- `Unlicense OR MIT`: `memchr`, `byteorder-lite`
- Zlib options: `miniz_oxide`, `bytemuck`, `zune-core`, `zune-jpeg`
- `(MIT OR Apache-2.0) AND Unicode-3.0`: `unicode-ident`

`cargo tree -e normal -f "{p} {l}"` prints the full list for the build you make.
