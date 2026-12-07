# The Math Gallery

An interactive museum of moving mathematical art for [samizdatpublications.com](https://samizdatpublications.com), presenting eight real-time geometric exhibits driven directly by their underlying mathematics.

## Exhibits

1. **Light Through Four Dimensions**: Exact 4D polytope hyperplane cross-sections (Tesseract, 16-cell, 24-cell) with 4D Givens rotations.
2. **Every Ring Links** *(Opening Exhibit)*: Stereographically projected Hopf fibration (`S^3 -> S^2`) with an interactive base sphere and linked-pair isolation.
3. **The Floor That Goes Forever**: Poincare disk regular hyperbolic tessellations (`{7,3}`, `{5,4}`, `{8,3}`) with infinite-precision Mobius re-centering.
4. **Draw Something Alive**: Real-time WebGL2 Gray-Scott reaction-diffusion PDE solver with tactile ink, petri-dish, and indigo dye surfaces.
5. **A Crystal That Never Repeats**: Aperiodic Penrose P3 rhomb marquetry with Conway vertex-star congruence highlighting and Ammann bars.
6. **Three Destinations**: Complex cubic Newton fractal basins with live root dragging and synchronized orbit stepping.
7. **A Garden of Mirrors**: Kleinian group limit sets (`SL(2,C)` parabolic commutators and Schottky circle inversions) with progressive deepening.
8. **The Color of an Equation**: Rational complex domain coloring with iridescent phase wheels, logarithmic magnitude contours, and zero-pole cancellation.

## Running Locally

Requires Node.js 20+ and `pnpm` (or `npm`).

```bash
pnpm install
pnpm dev
```

Open the local URL printed by Vite (by default `http://localhost:5173/`).

### Verification & Tests

```bash
pnpm run typecheck
pnpm test
pnpm run build
pnpm run preview
```

## Static Hosting

`pnpm run build` outputs a self-contained static bundle in `dist/` configured with relative asset paths (`base: './'`) and hash-based direct exhibit routes (`#/every-ring-links`, `#/gallery`, etc.). Deploy `dist/` directly to Cloudflare Pages, GitHub Pages, Netlify, or any static file server without server-side URL rewrites.
