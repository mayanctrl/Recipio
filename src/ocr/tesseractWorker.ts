/**
 * Managed Tesseract.js v7 Worker Service.
 *
 * Why a singleton queue instead of calling `Tesseract.recognize()` directly?
 * - Calling `Tesseract.recognize()` repeatedly spawns a new Web Worker and
 *   reloads the WASM engine + `eng.traineddata` every time (slow & heavy RAM).
 * - Sharing one lazily initialized worker keeps subsequent scans fast.
 * - Serializing jobs through a promise queue ensures two concurrent calls
 *   never interleave their progress logs or corrupt worker state.
 * - Explicit termination lets the app release WASM memory cleanly on demand
 *   or after extended inactivity.
 */

import { createWorker, PSM, type Worker } from "tesseract.js";

export interface OcrRecognizeOutput {
  text: string;
  confidence: number; // 0-100
  rotateRadians: number | null;
}

type ProgressListener = (progress: number, statusMessage: string) => void;

const IDLE_TERMINATE_MS = 5 * 60 * 1000; // Release worker RAM after 5 min idle

class TesseractWorkerManager {
  private worker: Worker | null = null;
  private initializing: Promise<Worker> | null = null;
  private jobQueue: Promise<unknown> = Promise.resolve();
  private activeProgressListener: ProgressListener | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  private clearIdleTimer() {
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private scheduleIdleTermination() {
    this.clearIdleTimer();
    this.idleTimer = setTimeout(() => {
      void this.terminate();
    }, IDLE_TERMINATE_MS);
  }

  private async ensureWorker(): Promise<Worker> {
    if (this.worker) return this.worker;
    if (this.initializing) return this.initializing;

    this.initializing = (async () => {
      try {
        const w = await createWorker("eng", undefined, {
          logger: (msg) => {
            if (!this.activeProgressListener) return;
            const pct = typeof msg.progress === "number" ? Math.round(msg.progress * 100) : 0;
            this.activeProgressListener(pct, msg.status || "Recognizing text");
          },
          errorHandler: () => {
            // Errors are surfaced via rejected promises in recognize(); keep console clean
          },
        });

        // AUTO_OSD handles mildly rotated pages while preserving receipt column spacing
        await w.setParameters({
          tessedit_pageseg_mode: PSM.AUTO,
          preserve_interword_spaces: "1",
        });

        this.worker = w;
        return w;
      } catch (err) {
        this.worker = null;
        const message = err instanceof Error ? err.message : String(err);
        throw new Error(
          `OCR engine failed to initialize (${message}). Check your internet connection for first-time language model loading.`
        );
      } finally {
        this.initializing = null;
      }
    })();

    return this.initializing;
  }

  /**
   * Queues a recognition job onto the shared worker.
   * Accepts HTMLCanvasElement, File, Blob, or ImageData URL.
   */
  public recognize(
    image: HTMLCanvasElement | File | Blob | string,
    onProgress?: ProgressListener,
    options?: { rotateAuto?: boolean }
  ): Promise<OcrRecognizeOutput> {
    const task = this.jobQueue.then(async () => {
      this.clearIdleTimer();
      this.activeProgressListener = onProgress ?? null;

      try {
        onProgress?.(5, "Initializing OCR engine...");
        const worker = await this.ensureWorker();

        onProgress?.(12, "Running text recognition...");
        const result = await worker.recognize(image, {
          rotateAuto: options?.rotateAuto ?? true,
        });

        return {
          text: result.data.text ?? "",
          confidence: Number.isFinite(result.data.confidence)
            ? Math.round(Math.max(0, Math.min(100, result.data.confidence)))
            : 0,
          rotateRadians: result.data.rotateRadians ?? null,
        };
      } catch (err) {
        // Recover from crashed/corrupted worker on next invocation
        await this.terminate();
        const message = err instanceof Error ? err.message : "OCR recognition failed.";
        throw new Error(message);
      } finally {
        this.activeProgressListener = null;
        this.scheduleIdleTermination();
      }
    });

    // Ensure a failed job never breaks subsequent queued jobs
    this.jobQueue = task.catch(() => undefined);
    return task;
  }

  /** Terminates the active worker and frees WASM memory. Safe to call multiple times. */
  public async terminate(): Promise<void> {
    this.clearIdleTimer();
    const current = this.worker;
    this.worker = null;
    this.initializing = null;
    this.activeProgressListener = null;
    if (current) {
      try {
        await current.terminate();
      } catch {
        // Worker may already be terminated
      }
    }
  }

  public isActive(): boolean {
    return this.worker !== null;
  }
}

export const tesseractWorkerManager = new TesseractWorkerManager();

/** Ensures worker cleanup on page unload if supported by the browser. */
if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", () => {
    void tesseractWorkerManager.terminate();
  });
}
