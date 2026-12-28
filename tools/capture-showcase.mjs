import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/stewa/Documents/Claude/samizdat-site/node_modules/playwright');

const ROOT = process.cwd();
const PORT = process.env.PREVIEW_PORT || '4180';
const BASE = `http://localhost:${PORT}`;
const SHOWCASE_DIR = path.join(ROOT, 'showcase');
const MEDIA_DIR = path.join(ROOT, 'docs', 'media');
const TMP_DIR = path.join(ROOT, '.tmp-capture');

fs.mkdirSync(SHOWCASE_DIR, { recursive: true });
fs.mkdirSync(MEDIA_DIR, { recursive: true });
fs.rmSync(TMP_DIR, { recursive: true, force: true });
fs.mkdirSync(TMP_DIR, { recursive: true });

function ffmpeg(args) {
  execFileSync('ffmpeg', ['-y', '-loglevel', 'warning', ...args], { stdio: 'inherit' });
}

async function waitFrames(page, count = 4) {
  await page.evaluate(
    (n) =>
      new Promise((resolve) => {
        let i = 0;
        function step() {
          if (++i >= n) resolve();
          else requestAnimationFrame(step);
        }
        requestAnimationFrame(step);
      }),
    count
  );
}

async function main() {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: [
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--disable-dev-shm-usage',
    ],
  });

  try {
    // 1. Capture high-res poster.png (2560x1440) and 4 clean README JPG stills (1280x720)
    console.log('Capturing poster and README stills...');
    const stillCtx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 2,
      reducedMotion: 'no-preference',
    });
    const stillPage = await stillCtx.newPage();

    const stills = [
      { slug: 'every-ring-links', pngOut: path.join(SHOWCASE_DIR, 'poster.png'), jpgOut: path.join(MEDIA_DIR, 'hopf.jpg'), waitMs: 1800 },
      { slug: 'the-floor-that-goes-forever', jpgOut: path.join(MEDIA_DIR, 'poincare.jpg'), waitMs: 1500 },
      { slug: 'a-crystal-that-never-repeats', jpgOut: path.join(MEDIA_DIR, 'penrose.jpg'), waitMs: 1500 },
      { slug: 'three-destinations', jpgOut: path.join(MEDIA_DIR, 'newton.jpg'), waitMs: 1500 },
    ];

    for (const s of stills) {
      await stillPage.goto(`${BASE}/?clean=1#/${s.slug}`, { waitUntil: 'networkidle' });
      await stillPage.waitForTimeout(s.waitMs);
      await waitFrames(stillPage, 6);
      if (s.pngOut) {
        await stillPage.screenshot({ path: s.pngOut, type: 'png' });
        console.log(`Saved ${path.relative(ROOT, s.pngOut)}`);
      }
      const tmpPng = path.join(TMP_DIR, `${s.slug}.png`);
      if (s.pngOut) {
        fs.copyFileSync(s.pngOut, tmpPng);
      } else {
        await stillPage.screenshot({ path: tmpPng, type: 'png' });
      }
      ffmpeg(['-i', tmpPng, '-vf', 'scale=1280:720:flags=lanczos', '-q:v', '2', s.jpgOut]);
      console.log(`Saved ${path.relative(ROOT, s.jpgOut)}`);
    }
    await stillCtx.close();

    // 2. Capture 3 distinct 4-second live WebGL scenes at 1920x1080
    const scenes = [
      { name: '01-hopf', slug: 'every-ring-links', settleMs: 1800, recMs: 4600 },
      { name: '02-poincare', slug: 'the-floor-that-goes-forever', settleMs: 1600, recMs: 4600 },
      { name: '03-four-d', slug: 'light-through-four-dimensions', settleMs: 1800, recMs: 4600 },
    ];

    const segPaths = [];
    for (const scene of scenes) {
      console.log(`Recording scene ${scene.name}...`);
      const recDir = path.join(TMP_DIR, `rec-${scene.name}`);
      fs.mkdirSync(recDir, { recursive: true });
      const ctx = await browser.newContext({
        viewport: { width: 1920, height: 1080 },
        deviceScaleFactor: 1,
        reducedMotion: 'no-preference',
        recordVideo: { dir: recDir, size: { width: 1920, height: 1080 } },
      });
      const page = await ctx.newPage();
      const t0 = Date.now();
      await page.goto(`${BASE}/?clean=1#/${scene.slug}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(scene.settleMs);
      await waitFrames(page, 6);
      const startSec = Math.max(0.5, (Date.now() - t0) / 1000);
      await page.waitForTimeout(scene.recMs);
      const video = page.video();
      await ctx.close();
      const rawWebm = await video.path();

      const segMp4 = path.join(TMP_DIR, `${scene.name}.mp4`);
      ffmpeg([
        '-ss', startSec.toFixed(2),
        '-i', rawWebm,
        '-t', '4.0',
        '-vf', 'fps=30,scale=1920:1080:flags=lanczos',
        '-c:v', 'libx264',
        '-preset', 'medium',
        '-crf', '18',
        '-pix_fmt', 'yuv420p',
        '-an',
        segMp4,
      ]);
      segPaths.push(segMp4);
      console.log(`Trimmed ${scene.name} starting at ${startSec.toFixed(2)}s`);
    }

    // 3. Concatenate with hard cuts into showcase/film.mp4 (12s, 30fps, +faststart)
    const concatList = path.join(TMP_DIR, 'concat.txt');
    fs.writeFileSync(
      concatList,
      segPaths.map((p) => `file '${p.replace(/\\/g, '/')}'`).join('\n') + '\n'
    );
    const filmOut = path.join(SHOWCASE_DIR, 'film.mp4');
    ffmpeg([
      '-f', 'concat',
      '-safe', '0',
      '-i', concatList,
      '-c:v', 'libx264',
      '-preset', 'medium',
      '-crf', '18',
      '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      '-an',
      filmOut,
    ]);
    const filmBytes = fs.statSync(filmOut).size;
    console.log(`Saved showcase/film.mp4 (${(filmBytes / 1048576).toFixed(2)} MB)`);

    // 4. Generate README hero.gif (640px wide, 12fps, under 10 MB)
    const palettePath = path.join(TMP_DIR, 'palette.png');
    const gifOut = path.join(MEDIA_DIR, 'hero.gif');
    ffmpeg([
      '-i', filmOut,
      '-vf', 'fps=12,scale=640:-1:flags=lanczos,palettegen=stats_mode=diff:max_colors=192',
      palettePath,
    ]);
    ffmpeg([
      '-i', filmOut,
      '-i', palettePath,
      '-lavfi', 'fps=12,scale=640:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=4',
      gifOut,
    ]);
    const gifBytes = fs.statSync(gifOut).size;
    console.log(`Saved docs/media/hero.gif (${(gifBytes / 1048576).toFixed(2)} MB)`);

    // 5. Generate contact sheet (3 scene frames: 1s, 6s, 10s + center crops of poster)
    const sheetFrames = [
      { t: '1.0', out: path.join(TMP_DIR, 'f1.png') },
      { t: '6.0', out: path.join(TMP_DIR, 'f2.png') },
      { t: '10.0', out: path.join(TMP_DIR, 'f3.png') },
    ];
    for (const f of sheetFrames) {
      ffmpeg(['-ss', f.t, '-i', filmOut, '-frames:v', '1', '-vf', 'scale=640:360', f.out]);
    }
    const sheetOut = path.join(TMP_DIR, 'contact-sheet.png');
    ffmpeg([
      '-i', sheetFrames[0].out,
      '-i', sheetFrames[1].out,
      '-i', sheetFrames[2].out,
      '-filter_complex', 'hstack=inputs=3',
      sheetOut,
    ]);
    console.log(`Saved ${path.relative(ROOT, sheetOut)}`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
