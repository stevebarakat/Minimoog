# Unofficial Minimoog Model D Recreation

An independent browser recreation inspired by the Minimoog Model D analog synthesizer.

This is an independent, noncommercial, open-source recreation inspired by the Minimoog Model D. It is not affiliated with, endorsed by, or sponsored by Moog Music or inMusic. All trademarks belong to their respective owners.

[![Node.js](https://img.shields.io/badge/Node.js-22.13+%20%7C%2024+-green.svg)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React-19.1.0-blue.svg)](https://reactjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.5.3-blue.svg)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6.2.1-646CFF.svg)](https://vitejs.dev/)
[![Vitest](https://img.shields.io/badge/Vitest-3.1.4-green.svg)](https://vitest.dev/)
[![License: MIT + third-party terms](https://img.shields.io/badge/License-MIT%20%2B%20third--party%20terms-yellow.svg)](THIRD_PARTY_NOTICES.md)

---

## Demo

Explore this unofficial recreation in your browser:

1. **Live Demo**: [minimoog.app](https://www.minimoog.app/)
2. **Install as App**: Use a supporting browser’s install control to install this web app



<p align="center">
  <img src="public/images/minimoog-screenshot.webp" alt="Current unbranded interface of this unofficial recreation" width="100%"/><br/>
  <em>Unofficial Minimoog Model D Recreation (this project)</em>
</p>

---

## Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Quick Start](#quick-start)
- [Documentation](docs/README.md)
- [Release Checklist](docs/release-checklist.md)
- [Contributing](#contributing)
- [Third-Party Credits](#third-party-credits)
- [References](#references)
- [License](#license)

---

## Overview

This independent project explores the Minimoog Model D's control layout and subtractive-synthesis approach in the browser. It is an unofficial recreation with an unbranded instrument panel; its digital implementation and application approximations are documented, and hardware-exact fidelity is not claimed.

- **Subtractive Synthesis**: Three oscillators and a digital ladder filter inspired by the original instrument
- **Real-time Performance**: Low-latency audio processing for live performance
- **MIDI Enabled**: Works out of the box with most MIDI keyboards (plug and play).
- **Installable**: Can be installed as an app from supporting browsers and used offline after the app confirms it is ready

---

## Features

### Core Synthesis

- **Three-Oscillator Architecture**: Classic waveforms (sawtooth, triangle, square, reverse sawtooth, pulse)
- **Mixer**: Individual volume controls for oscillators, noise, and external input
- **4-Pole Ladder Filter**: Digital ladder filter using the Huovilainen WASM implementation with resonance and key tracking
- **Dual Envelope Generators**: Filter and loudness contours with adjustable response times

### Modulation & Control

- **Modulation Sources**: LFO, Noise, Oscillator 3, and Filter Envelope
- **Performance Controls**: Glide, Pitch Bend, and Modulation Wheel
- **Virtual Keyboard**: On-screen keyboard with mouse and touch support
- **QWERTY Keyboard**: Use computer keyboard to for real-time control
- **MIDI Support**: Use MIDI keyboard for real-time control

### Effects & Processing

- **Digital Delay**: Variable delay time with feedback control for echo effects
- **Convolution Reverb**: High-quality reverb with tone filtering and adjustable mix

### User Experience

- **Interactive Onboarding**: 13 step guided tour for new users
- **Learning Mode**: Shows tooltips for each control describing what it does.
- **Preset System**: Curated collection of Minimoog sounds
- **URL State Persistence**: Save and share current settings via URL parameters
- **Knob Magnification**: Option to magnify knobs for more precision control

### Installable app

- **Installable**: Install as an app on desktop and mobile from supporting browsers
- **Versioned audio**: Every release loads its own audio worklets, WASM filter and impulse response through content-versioned URLs, to identify the expected audio content
- **Offline support**: A production service worker saves the complete app, including audio assets. Offline preparation runs quietly after an online visit; setup failures and available updates appear through Notifications. Verify a successful offline reopen before relying on offline use. Browser storage can be cleared or evicted, so offline availability depends on the saved data remaining available.
- **Updates**: When online, the app downloads a complete new release in the background. An “Update and reload” button appears once it is ready; pressing it reloads all open Minimoog windows and interrupts any notes being played. Save a preset or shared URL first if needed. Closing every app window also allows a waiting update to activate.
- **Development**: `npm run dev` does not register a worker. Test offline behavior with `npm run build` and `npm run preview` on a separate origin/port from development. Keep `/sw.js` deployed at its stable URL. See [offline behavior and verification](docs/offline-updates.md).

---

## Quick Start

### Prerequisites

- **Node.js**: 22.13 or later in the 22.x line, or 24 and later. CI uses the version in `.nvmrc`; with nvm, run `nvm use`.
- **npm** or **yarn**: Package manager
- **Web Browser**: Chrome, Firefox, Safari, Edge (any modern browser with Web Audio API support)

### Installation

```bash
# Clone the repository
git clone "https://github.com/stevebarakat/minimoog"
cd minimoog

# Install dependencies
npm install

# Start development server
npm run dev
```

The application will be available at `http://localhost:5173`

---

### Development Scripts

#### Development & Build

```bash
npm run dev           # Start development server with hot reload (includes --host)
npm run typecheck:config # Check Vite/security/deployment configuration
npm run check:security   # Check the authoritative HTTP policy and Apache adapter
npm run build         # Type-check application/configuration and build production
npm run check:metadata # Validate generated HTML and manifest against actual assets
npm run preview       # Preview production build locally
```

#### Testing

```bash
npm run test          # Run tests with Vitest
npm run test:ui       # Run tests with interactive UI
npm run test:coverage # Run tests with coverage report
```

#### Code Quality & Linting

```bash
npm run lint          # Run ESLint for JavaScript/TypeScript code quality
npm run lint:css      # Run Stylelint for CSS and auto-fix issues
npm run lint:css:check # Check CSS without auto-fixing
npm run analyze:css   # Analyze CSS structure and organization
```

---

## Contributing

### How to Contribute

1. **Fork the Repository**: Create your own fork of the project
2. **Create a Branch**: Make changes in a feature branch
3. **Follow Guidelines**: Adhere to coding standards and practices
4. **Test Changes**: Ensure all tests pass
5. **Submit PR**: Create a pull request with clear description

### Areas for Contribution

- **Accessibility**: Improve UX for tabbed navigation and keyboard controls
- **Design**: Improve UI for smaller screens
- **Misc**: Any other ideas are welcome!

---

## Third-Party Credits

This project incorporates several third-party libraries, algorithms, and research contributions:

### 🎵 Audio Filter Algorithm

#### Huovilainen Filter Implementation

- **Research**: Based on work by Antti Huovilainen (2004, 2010)
- **Implementation**: Adapted from CSound5 implementation by Victor Lazzarini
- **License**: LGPL-2.1-or-later; see the [upstream source and license explanation](public/audio/moog-filters/THIRD_PARTY_NOTICES.md#huovilainen-filter-csound-derived).
- **Reference**: [Non-Linear Digital Implementation of the Moog Ladder Filter](https://dafx.de/paper-archive/2004/P_061.PDF)

### 🛠️ Core Libraries

#### State Management

- **[Zustand](https://github.com/pmndrs/zustand)** - Lightweight state management
- **License**: MIT

#### UI Components

- **[Radix UI](https://www.radix-ui.com/)** - Accessible UI primitives
  - `@radix-ui/react-toast` - Toast notifications
  - `@radix-ui/react-tooltip` - Tooltip components
  - `@radix-ui/react-dialog` - Modal component
- **[react-rnd](https://github.com/bokuweb/react-rnd)** - Resizable and draggable component
- **License**: MIT

#### Utilities

- **[clsx](https://github.com/lukeed/clsx)** - Conditional className utility
- **[loglevel](https://github.com/pimterry/loglevel)** - Lightweight logging
- **[Lucide React](https://lucide.dev/)** - Icon library
- **[Typed Storage](https://github.com/yeunoia/typed-storage)** - Type-safe localStorage wrapper
- **License**: MIT

#### Development Tools

- **[React](https://react.dev/)** - UI library
- **[TypeScript](https://www.typescriptlang.org/)** - Type safety
- **[Vite](https://vitejs.dev/)** - Build tool
- **[Vitest](https://vitest.dev/)** - Testing framework
- **License**: MIT

### 📄 License Compliance

The retained Huovilainen C/WASM filter is LGPL-2.1-or-later. Original
application/worklet code is MIT; the upstream MoogLadders Unlicense is also
preserved. Unused filter implementations, orphaned binaries, and bundled
research PDFs have been removed. See [Third-party notices](THIRD_PARTY_NOTICES.md)
for scope, upstream evidence, and corresponding source/build instructions.

---

## References

### Web Audio API

- [Web Audio API Documentation (MDN)](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API)
- [Web Audio API Performance and Debugging Notes](https://padenot.github.io/web-audio-perf/)

### Minimoog Model D

- [Minimoog Model D Manual](https://api.moogmusic.com/sites/default/files/2022-11/Minimoog_Model_D_Manual.pdf)
- [Minimoog Signal Flow](resources/minimoog-signalflow.png)

---

## License

This project's original application code is available under the [MIT License](LICENSE).
The Huovilainen filter retains its LGPL-2.1-or-later terms; the MIT grant does
not override them.

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the license map and
[the deployed filter notices](public/audio/moog-filters/THIRD_PARTY_NOTICES.md)
for the source and license information shipped with the WebAssembly filters.
Both the application and the retained filter permit commercial use under their
respective licenses. Redistribution must preserve notices and satisfy the
LGPL source and modification requirements.

---

_&copy; 2005 [Steve Barakat](https://stevebarakat.com)_

### Production policy and hosting

`vercel.json` owns the production HTTP Content Security Policy. Vite preview reads it; `.htaccess` is its generated Apache adapter (`npm run sync:security`). HTML has no second CSP meta tag. Run the complete gate before deployment; [Phase 9B policy and compatibility notes](docs/reviews/phase-9b-policy-metadata.md) describe required server headers, modern-browser WASM support and offline-update verification. Development adds HMR connections and omits HTTPS upgrading without granting JavaScript eval/inline execution.
