# Third-party notices

The [MIT License](LICENSE) applies to original Minimoog application and worklet
code. The Huovilainen C implementation and compiled WebAssembly module retain
**LGPL-2.1-or-later** terms from Victor Lazzarini's Csound implementation.

The dated C-source modification history and deployed filter notices include
Minimoog PR #29 (2026-12-27): single-owner cutoff composition, normalized contour,
release/transition corrections and note tracking, with actual envelope sample
time supplied by the worklets. These modifications retain the filter's
LGPL-2.1-or-later terms and do not change the application's/worklets' MIT grant.

See the complete [filter notices and upstream evidence](public/audio/moog-filters/THIRD_PARTY_NOTICES.md),
[LGPL 2.1 license](public/audio/moog-filters/COPYING.LESSER), and
[corresponding source and build instructions](public/audio/moog-filters/huovilainen/README.md).
The [MoogLadders default Unlicense](public/audio/moog-filters/UNLICENSE) is
preserved as upstream context; it does not override the filter's LGPL terms.
The same notices, license texts, C source, build script, and worklet interfaces
are shipped with the web application. The footer links to a readable notice page.

The unused reference collection, alternative filters, research PDFs, and
unmatched backup binaries are not included in the current tree or deployments.
They were removed rather than relicensed or declared cleared for redistribution.
This does not retroactively change earlier releases or repository history.

Packages installed through npm retain their own licenses and notices.

## Retired GitHub ribbon credit

The former GitHub ribbon stylesheet carried this upstream notice, preserved
here after the ribbon's removal:

> "Fork me on GitHub" CSS ribbon v0.2.3 | MIT License
> https://github.com/simonwhitaker/ribbon-css

The ribbon component and stylesheet are no longer shipped. This historical
credit does not change any existing license assignment or attribution.

## 2026-12-27 sample-rate correction

Minimoog now normalizes ladder coefficients to the actual rendering rate and preserves 44.1 kHz DC-blocking/block-smoothing time constants through a validated atomic `setSampleRate` export. Polynomial, resonance and oversampling calibration remain unchanged. The retained worklet file is renamed to `huovilainen-worklet-processor.js`; its registered identifier remains `huovilainen-worklet-processor-optimized`. Upstream attribution, LGPL-2.1-or-later C/WASM terms and MIT original application/worklet/build assignments above are unchanged.
