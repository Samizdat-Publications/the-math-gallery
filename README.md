# The Math Gallery

![Status: v1.0](https://img.shields.io/badge/status-v1.0-2ea043)

Eight interactive exhibits of moving mathematical geometry, from the Hopf fibration and 4D slices to hyperbolic stained glass.

![The Math Gallery](docs/media/hero.gif)

**[Play live](https://the-math-gallery.stewartgregerson.workers.dev)** · **[Samizdat Publications](https://samizdatpublications.com/)**

## What it is

The Math Gallery is a digital museum of eight real-time mathematical artworks built for the browser. Every exhibit renders directly from its underlying equations rather than pre-baked visuals, pairing a quiet dark-glass frame with its own material language: spun glass, optical quartz, cathedral stained glass, sumi ink, gold leaf, vitreous enamel, silverpoint frost, and iridescent interference bands. Each piece opens on a composed view, invites one unmistakable direct-manipulation gesture, offers keyboard equivalents and reduced-motion support, and includes a concise **How it works** plaque explaining the geometry in plain language before naming the math.

1. **Light Through Four Dimensions**: Exact 4D polytope hyperplane cross-sections (tesseract, 16-cell, 24-cell) with 4D Givens rotations and optional 4D wireframe ghost.
2. **Every Ring Links** *(Opening Piece)*: Stereographically projected Hopf fibration (`S^3 -> S^2`) with an interactive base sphere and linked-pair isolation.
3. **The Floor That Goes Forever**: Poincare disk regular hyperbolic tessellations (`{7,3}`, `{5,4}`, `{8,3}`) with infinite-precision Mobius re-centering.
4. **Draw Something Alive**: Real-time WebGL2 Gray-Scott reaction-diffusion PDE solver with sumi ink, petri dish, and indigo dye surfaces.
5. **A Crystal That Never Repeats**: Aperiodic Penrose P3 rhomb marquetry with Conway vertex-star congruence highlighting and Ammann bars.
6. **Three Destinations**: Complex cubic Newton fractal basins with live root dragging and synchronized hair's-breadth orbit stepping.
7. **A Garden of Mirrors**: Kleinian group limit sets (`SL(2,C)` parabolic commutators and Schottky circle inversions) with round stepping and progressive deepening.
8. **The Color of an Equation**: Rational complex domain coloring with perceptual iridescent phase wheels, logarithmic magnitude contours, and magnetic zero-pole cancellation.

## Screenshots

| | |
|---|---|
| ![Every Ring Links (Hopf Fibration)](docs/media/hopf.jpg) | ![The Floor That Goes Forever (Poincare Disk)](docs/media/poincare.jpg) |
| ![A Crystal That Never Repeats (Penrose P3)](docs/media/penrose.jpg) | ![Three Destinations (Newton Fractal Basins)](docs/media/newton.jpg) |

## How it was made

Built with TypeScript, React 19, Vite 6, Three.js, and a lightweight zero-dependency WebGL2 shader and ping-pong framebuffer engine. Code splitting loads `three` only for the two 3D spatial exhibits (`01` and `02`) and lazy-loads each of the eight exhibits on demand as separate chunks (`16 kB` to `28 kB`). Twenty-six Vitest unit tests verify the underlying math invariants: `S^3` normalization and circular stereographic projection for the Hopf fibration, Euler topology and hyperplane slicing for 4D polytopes, reflection-circle orthogonality and Mobius folding in the Poincare disk, Penrose thick/thin ratios and vertex-star congruence, Gray-Scott parameter ranges, Kleinian parabolic commutator traces (`tr(aba^-1b^-1) = -2`), Newton basin separation, and rational zero-pole cancellation.

## Run it locally

Requires Node.js 22+ and `pnpm` (or `npm`).

```bash
git clone https://github.com/Samizdat-Publications/the-math-gallery.git
cd the-math-gallery
pnpm install
pnpm dev
```

Build, test, and preview the static bundle:

```bash
pnpm run typecheck
pnpm test
pnpm run build
pnpm run preview
```

## Credits

| What | Who | Licence |
|---|---|---|
| Three.js | [three.js authors](https://threejs.org/) | MIT |
| React | [Meta Open Source](https://react.dev/) | MIT |
| Lucide Icons | [Lucide contributors](https://lucide.dev/) | ISC |
| Cormorant Garamond, Plus Jakarta Sans, JetBrains Mono | [Google Fonts](https://fonts.google.com/) | SIL OFL 1.1 |
| Mathematical references | Banchoff, Bielefeld University, Dunham, Sims, Tilings Encyclopedia, Mumford/Series/Wright, Farris (linked in each exhibit) | Reference works |

## Licence

Code is MIT (see [LICENSE](LICENSE)). Third-party assets listed above keep their own licences.
