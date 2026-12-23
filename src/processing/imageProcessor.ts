/**
 * Image Preprocessing & Preview Module for Recipio OCR.
 *
 * Design philosophy:
 * Blindly applying aggressive thresholding to every photo destroys clean
 * digital screenshots and faint thermal ink. Instead, we:
 * 1. Measure image quality (brightness, contrast, sharpness, dimensions).
 * 2. Resize oversized images to a Tesseract-optimal max width/height (~2200px)
 *    so OCR stays fast and avoids browser memory exhaustion.
 * 3. Apply grayscale, percentile contrast stretching, light noise reduction,
 *    Otsu binarization, and deskewing ONLY when metrics indicate they help
 *    (or when the user explicitly selects a mode).
 */

import type { ImageQualityMetrics, PreprocessMode } from "@/types/recipio";
import { MAX_IMAGE_MEGAPIXELS } from "@/utils/validation";

const MAX_OCR_DIMENSION = 2200; // Optimal upper bound for Tesseract speed + accuracy
const MIN_OCR_WIDTH = 900; // Mildly upscale tiny screenshots for clearer glyphs
const MAX_THUMBNAIL_WIDTH = 900;

export interface LoadedImageSource {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  previewDataUrl: string;
}

export interface PreprocessedImageResult {
  canvas: HTMLCanvasElement;
  modeUsed: PreprocessMode;
  metrics: ImageQualityMetrics;
  operationsApplied: string[];
}

/** Creates an HTMLCanvasElement cleanly (throws if DOM canvas unavailable). */
function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

/**
 * Loads an uploaded image File into a canvas while respecting EXIF orientation
 * (supported by `createImageBitmap` in modern Chrome/Firefox/Safari).
 */
export async function loadImageFileToCanvas(file: File): Promise<LoadedImageSource> {
  let width = 0;
  let height = 0;
  let drawSource: CanvasImageSource | null = null;
  let cleanup: (() => void) | null = null;

  try {
    if (typeof createImageBitmap === "function") {
      try {
        const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
        width = bitmap.width;
        height = bitmap.height;
        drawSource = bitmap;
        cleanup = () => bitmap.close();
      } catch {
        // Fallback to HTMLImageElement if browser fails imageOrientation option
      }
    }

    if (!drawSource) {
      const objectUrl = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error(`Unable to decode "${file.name}". The image may be corrupted.`));
        el.src = objectUrl;
      });
      width = img.naturalWidth || img.width;
      height = img.naturalHeight || img.height;
      drawSource = img;
      cleanup = () => URL.revokeObjectURL(objectUrl);
    }

    if (width <= 0 || height <= 0) {
      throw new Error(`Image "${file.name}" has invalid dimensions.`);
    }

    const megapixels = (width * height) / 1_000_000;
    if (megapixels > MAX_IMAGE_MEGAPIXELS) {
      throw new Error(
        `Image "${file.name}" (${width}×${height}) exceeds safe browser processing limits (${MAX_IMAGE_MEGAPIXELS} MP).`
      );
    }

    // Clamp working canvas to MAX_OCR_DIMENSION so we don't blow memory on 12MP–48MP phone photos
    const scale =
      Math.max(width, height) > MAX_OCR_DIMENSION
        ? MAX_OCR_DIMENSION / Math.max(width, height)
        : 1;

    const canvas = createCanvas(width * scale, height * scale);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Could not initialize 2D canvas context.");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(drawSource, 0, 0, canvas.width, canvas.height);

    const previewDataUrl = generateThumbnailDataUrl(canvas, MAX_THUMBNAIL_WIDTH);

    return { canvas, width, height, previewDataUrl };
  } finally {
    cleanup?.();
  }
}

/** Generates a compact JPEG preview Data URL safe for storing in IndexedDB. */
export function generateThumbnailDataUrl(
  sourceCanvas: HTMLCanvasElement,
  maxWidth = MAX_THUMBNAIL_WIDTH,
  quality = 0.78
): string {
  const scale = sourceCanvas.width > maxWidth ? maxWidth / sourceCanvas.width : 1;
  const thumb = createCanvas(sourceCanvas.width * scale, sourceCanvas.height * scale);
  const ctx = thumb.getContext("2d");
  if (!ctx) return "";
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, thumb.width, thumb.height);
  ctx.drawImage(sourceCanvas, 0, 0, thumb.width, thumb.height);
  return thumb.toDataURL("image/jpeg", quality);
}

/** Converts an RGBA buffer into a single-channel luminance grayscale array (BT.601). */
function toGrayscaleArray(imageData: ImageData): Uint8ClampedArray {
  const { data, width, height } = imageData;
  const gray = new Uint8ClampedArray(width * height);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    // Handle transparent pixels by compositing over white (receipts are dark text on light paper)
    const alpha = data[i + 3] / 255;
    const r = data[i] * alpha + 255 * (1 - alpha);
    const g = data[i + 1] * alpha + 255 * (1 - alpha);
    const b = data[i + 2] * alpha + 255 * (1 - alpha);
    gray[p] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  }
  return gray;
}

/** Measures brightness, contrast, and Laplacian-variance sharpness estimate. */
export function analyzeImageQuality(canvas: HTMLCanvasElement): ImageQualityMetrics {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    return {
      width: canvas.width,
      height: canvas.height,
      meanBrightness: 128,
      contrastStdDev: 40,
      sharpnessScore: 100,
      skewAngleDeg: 0,
      isLowLight: false,
      isLowContrast: false,
      isBlurry: false,
      isOversized: false,
    };
  }

  // Downsample analysis copy for speed (max 420px wide)
  const sampleScale = Math.min(1, 420 / Math.max(1, canvas.width));
  const sw = Math.max(16, Math.round(canvas.width * sampleScale));
  const sh = Math.max(16, Math.round(canvas.height * sampleScale));
  const sampleCanvas = createCanvas(sw, sh);
  const sCtx = sampleCanvas.getContext("2d", { willReadFrequently: true });
  if (!sCtx) {
    throw new Error("Could not create quality-analysis canvas.");
  }
  sCtx.drawImage(canvas, 0, 0, sw, sh);
  const gray = toGrayscaleArray(sCtx.getImageData(0, 0, sw, sh));

  let sum = 0;
  for (let i = 0; i < gray.length; i++) sum += gray[i];
  const mean = sum / gray.length;

  let varianceSum = 0;
  for (let i = 0; i < gray.length; i++) {
    const diff = gray[i] - mean;
    varianceSum += diff * diff;
  }
  const stdDev = Math.sqrt(varianceSum / gray.length);

  // Discrete 3x3 Laplacian variance proxy for blur detection
  let lapSum = 0;
  let lapSqSum = 0;
  let count = 0;
  for (let y = 1; y < sh - 1; y++) {
    for (let x = 1; x < sw - 1; x++) {
      const idx = y * sw + x;
      const lap =
        gray[idx - sw] +
        gray[idx + sw] +
        gray[idx - 1] +
        gray[idx + 1] -
        4 * gray[idx];
      lapSum += lap;
      lapSqSum += lap * lap;
      count++;
    }
  }
  const lapMean = count > 0 ? lapSum / count : 0;
  const sharpness = count > 0 ? Math.max(0, lapSqSum / count - lapMean * lapMean) : 0;

  return {
    width: canvas.width,
    height: canvas.height,
    meanBrightness: Math.round(mean),
    contrastStdDev: Math.round(stdDev),
    sharpnessScore: Math.round(sharpness),
    skewAngleDeg: 0,
    isLowLight: mean < 115,
    isLowContrast: stdDev < 38,
    isBlurry: sharpness < 140,
    isOversized: Math.max(canvas.width, canvas.height) >= MAX_OCR_DIMENSION,
  };
}

/** Stretches grayscale intensity using 2nd & 98th histogram percentiles. */
function stretchContrast(gray: Uint8ClampedArray): void {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;

  const total = gray.length;
  const lowTarget = total * 0.02;
  const highTarget = total * 0.98;

  let low = 0;
  let acc = 0;
  while (low < 255 && acc < lowTarget) {
    acc += hist[low++];
  }

  let high = 255;
  acc = 0;
  while (high > low && acc < total - highTarget) {
    acc += hist[high--];
  }

  const range = Math.max(1, high - low);
  for (let i = 0; i < gray.length; i++) {
    const val = ((gray[i] - low) * 255) / range;
    gray[i] = val < 0 ? 0 : val > 255 ? 255 : Math.round(val);
  }
}

/** Mild 3×3 median filter to suppress salt-and-pepper thermal/camera noise. */
function denoiseMedian3x3(gray: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(gray);
  const windowVals = new Uint8Array(9);

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      let k = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          windowVals[k++] = gray[(y + dy) * width + (x + dx)];
        }
      }
      windowVals.sort();
      out[y * width + x] = windowVals[4];
    }
  }
  return out;
}

/** Computes Otsu global optimal threshold (0–255) maximizing inter-class variance. */
function computeOtsuThreshold(gray: Uint8ClampedArray): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;

  const total = gray.length;
  let sumAll = 0;
  for (let t = 0; t < 256; t++) sumAll += t * hist[t];

  let sumBg = 0;
  let weightBg = 0;
  let maxVariance = -1;
  let threshold = 140;

  for (let t = 0; t < 256; t++) {
    weightBg += hist[t];
    if (weightBg === 0) continue;
    const weightFg = total - weightBg;
    if (weightFg === 0) break;

    sumBg += t * hist[t];
    const meanBg = sumBg / weightBg;
    const meanFg = (sumAll - sumBg) / weightFg;
    const betweenVar = weightBg * weightFg * (meanBg - meanFg) * (meanBg - meanFg);
    if (betweenVar > maxVariance) {
      maxVariance = betweenVar;
      threshold = t;
    }
  }
  return threshold;
}

/** Applies adaptive local mean thresholding (handles shadows/uneven lighting well). */
function applyAdaptiveThreshold(
  gray: Uint8ClampedArray,
  width: number,
  height: number,
  windowRadius = 15,
  bias = 10
): Uint8ClampedArray {
  // Build integral image for O(1) local mean lookups
  const stride = width + 1;
  const integral = new Float64Array(stride * (height + 1));

  for (let y = 1; y <= height; y++) {
    let rowSum = 0;
    const srcOffset = (y - 1) * width;
    const dstOffset = y * stride;
    const prevOffset = (y - 1) * stride;
    for (let x = 1; x <= width; x++) {
      rowSum += gray[srcOffset + x - 1];
      integral[dstOffset + x] = integral[prevOffset + x] + rowSum;
    }
  }

  const out = new Uint8ClampedArray(gray.length);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - windowRadius);
    const y1 = Math.min(height - 1, y + windowRadius);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - windowRadius);
      const x1 = Math.min(width - 1, x + windowRadius);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum =
        integral[(y1 + 1) * stride + (x1 + 1)] -
        integral[y0 * stride + (x1 + 1)] -
        integral[(y1 + 1) * stride + x0] +
        integral[y0 * stride + x0];
      const localMean = sum / area;
      out[y * width + x] = gray[y * width + x] < localMean - bias ? 0 : 255;
    }
  }

  return out;
}

/**
 * Estimates small text skew (-8° to +8°) via horizontal projection-profile variance.
 * Text lines aligned horizontally maximize row-density variance.
 */
function estimateSkewAngle(sourceCanvas: HTMLCanvasElement): number {
  const sampleScale = Math.min(1, 320 / Math.max(1, sourceCanvas.width));
  const sw = Math.max(40, Math.round(sourceCanvas.width * sampleScale));
  const sh = Math.max(40, Math.round(sourceCanvas.height * sampleScale));

  const temp = createCanvas(sw, sh);
  const tCtx = temp.getContext("2d", { willReadFrequently: true });
  if (!tCtx) return 0;
  tCtx.fillStyle = "#ffffff";
  tCtx.fillRect(0, 0, sw, sh);
  tCtx.drawImage(sourceCanvas, 0, 0, sw, sh);

  const gray = toGrayscaleArray(tCtx.getImageData(0, 0, sw, sh));
  const threshold = computeOtsuThreshold(gray);

  // Build list of dark (ink) points sampled every 2px for fast scoring
  const inkPoints: Array<[number, number]> = [];
  const cx = sw / 2;
  const cy = sh / 2;
  for (let y = 0; y < sh; y += 2) {
    for (let x = 0; x < sw; x += 2) {
      if (gray[y * sw + x] < threshold) {
        inkPoints.push([x - cx, y - cy]);
      }
    }
  }
  if (inkPoints.length < 150) return 0;

  let bestAngle = 0;
  let bestScore = -1;

  for (let deg = -8; deg <= 8; deg += 1) {
    const rad = (deg * Math.PI) / 180;
    const sinA = Math.sin(rad);
    const cosA = Math.cos(rad);
    const rowCounts = new Int32Array(sh);

    for (let i = 0; i < inkPoints.length; i++) {
      const [px, py] = inkPoints[i];
      const ry = Math.round(px * sinA + py * cosA + cy);
      if (ry >= 0 && ry < sh) rowCounts[ry]++;
    }

    let variance = 0;
    for (let y = 1; y < sh; y++) {
      const diff = rowCounts[y] - rowCounts[y - 1];
      variance += diff * diff;
    }

    if (variance > bestScore) {
      bestScore = variance;
      bestAngle = deg;
    }
  }

  // Only correct noticeable skew (>= 2°) to avoid softening crisp digital scans
  return Math.abs(bestAngle) >= 2 ? bestAngle : 0;
}

/** Rotates a canvas around its center onto a white background without clipping corners. */
function rotateCanvas(source: HTMLCanvasElement, angleDeg: number): HTMLCanvasElement {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const nw = Math.round(source.width * cos + source.height * sin);
  const nh = Math.round(source.width * sin + source.height * cos);

  const out = createCanvas(nw, nh);
  const ctx = out.getContext("2d");
  if (!ctx) return source;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, nw, nh);
  ctx.translate(nw / 2, nh / 2);
  ctx.rotate(rad);
  ctx.drawImage(source, -source.width / 2, -source.height / 2);
  return out;
}

/** Writes single-channel grayscale array back into an RGBA canvas. */
function writeGrayscaleToCanvas(canvas: HTMLCanvasElement, gray: Uint8ClampedArray): void {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  const imgData = ctx.createImageData(canvas.width, canvas.height);
  const out = imgData.data;
  for (let p = 0, i = 0; p < gray.length; p++, i += 4) {
    const v = gray[p];
    out[i] = v;
    out[i + 1] = v;
    out[i + 2] = v;
    out[i + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);
}

/**
 * Prepares a canvas for Tesseract.js according to `mode`:
 * - `"original"`: only ensures safe max dimensions and mild upscaling if tiny.
 * - `"enhanced"`: grayscale + contrast stretch + gentle skew correction.
 * - `"high_contrast"`: grayscale + contrast stretch + denoise + adaptive thresholding.
 * - `"auto"`: analyzes image metrics and applies only helpful operations.
 */
export function preprocessCanvasForOcr(
  sourceCanvas: HTMLCanvasElement,
  mode: PreprocessMode = "auto"
): PreprocessedImageResult {
  const operationsApplied: string[] = [];
  const metrics = analyzeImageQuality(sourceCanvas);

  // Clone and normalize dimensions (upscale small screenshots slightly; never exceed MAX_OCR_DIMENSION)
  let scale = 1;
  if (Math.max(sourceCanvas.width, sourceCanvas.height) > MAX_OCR_DIMENSION) {
    scale = MAX_OCR_DIMENSION / Math.max(sourceCanvas.width, sourceCanvas.height);
    operationsApplied.push("resize-down");
  } else if (sourceCanvas.width < MIN_OCR_WIDTH && sourceCanvas.width * 2 <= MAX_OCR_DIMENSION) {
    scale = Math.min(2, MIN_OCR_WIDTH / Math.max(1, sourceCanvas.width));
    operationsApplied.push("upscale");
  }

  let working = createCanvas(sourceCanvas.width * scale, sourceCanvas.height * scale);
  const wCtx = working.getContext("2d", { willReadFrequently: true });
  if (!wCtx) throw new Error("Unable to create preprocessing canvas context.");
  wCtx.fillStyle = "#ffffff";
  wCtx.fillRect(0, 0, working.width, working.height);
  wCtx.imageSmoothingEnabled = true;
  wCtx.imageSmoothingQuality = "high";
  wCtx.drawImage(sourceCanvas, 0, 0, working.width, working.height);

  if (mode === "original") {
    return { canvas: working, modeUsed: "original", metrics, operationsApplied };
  }

  // Decide whether to apply deskew
  const skewAngle = estimateSkewAngle(working);
  metrics.skewAngleDeg = skewAngle;
  if (skewAngle !== 0) {
    working = rotateCanvas(working, skewAngle);
    operationsApplied.push(`deskew(${skewAngle}°)`);
  }

  const ctx = working.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { canvas: working, modeUsed: mode, metrics, operationsApplied };

  let gray = toGrayscaleArray(ctx.getImageData(0, 0, working.width, working.height));
  operationsApplied.push("grayscale");

  const needsContrast = mode !== "auto" || metrics.isLowContrast || metrics.isLowLight;
  if (needsContrast) {
    stretchContrast(gray);
    operationsApplied.push("contrast-stretch");
  }

  const shouldThreshold =
    mode === "high_contrast" || (mode === "auto" && (metrics.isLowLight || metrics.isLowContrast));

  if (shouldThreshold) {
    // Light denoise before adaptive thresholding prevents speckle amplification
    if (working.width * working.height <= 3_500_000) {
      gray = denoiseMedian3x3(gray, working.width, working.height);
      operationsApplied.push("denoise-3x3");
    }
    gray = applyAdaptiveThreshold(gray, working.width, working.height);
    operationsApplied.push("adaptive-threshold");
  }

  writeGrayscaleToCanvas(working, gray);

  return {
    canvas: working,
    modeUsed: mode,
    metrics,
    operationsApplied,
  };
}
