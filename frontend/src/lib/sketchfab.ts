/**
 * Loads Sketchfab's official Viewer API script (once) so we can control the
 * embedded 3D viewer: transparent background and a camera that fits the car.
 *
 * The version is pinned and checked with Subresource Integrity, so the browser
 * refuses the script if the file on Sketchfab's servers ever changes.
 * To upgrade: change both the URL and the hash
 *   (hash = "sha384-" + base64 of the file's SHA-384 digest).
 */
const SCRIPT_URL = "https://static.sketchfab.com/api/sketchfab-viewer-1.12.1.js";
const SCRIPT_INTEGRITY = "sha384-9zoKPFaCdLZWOanLWfvsW1wp8ElBsVLSumafwhJrv3OzVRd41q3iDZmXhWiinYP5";

/** The small part of the Viewer API we use. */
export interface SketchfabApi {
  start(): void;
  addEventListener(event: "viewerready", handler: () => void): void;
  /** Fired as the model and its textures load; progress reaches 1 at the end of each loading pass. */
  addEventListener(event: "modelLoadProgress" | "textureLoadProgress", handler: (data: { progress: number }) => void): void;
  setBackground(options: { transparent: boolean }, callback?: (error?: unknown) => void): void;
  setPostProcessing(options: { vignetteEnable?: boolean }, callback?: (error?: unknown) => void): void;
  recenterCamera(callback?: (error?: unknown) => void): void;
  getCameraLookAt(callback: (error: unknown, camera: { position: number[]; target: number[] }) => void): void;
  setCameraLookAt(position: number[], target: number[], duration: number, callback?: (error?: unknown) => void): void;
}

export interface SketchfabClient {
  init(uid: string, options: Record<string, unknown> & { success: (api: SketchfabApi) => void; error: () => void }): void;
}

type SketchfabConstructor = new (iframe: HTMLIFrameElement) => SketchfabClient;

let loading: Promise<SketchfabConstructor> | null = null;

export function loadSketchfab(): Promise<SketchfabConstructor> {
  const existing = (window as unknown as { Sketchfab?: SketchfabConstructor }).Sketchfab;
  if (existing) return Promise.resolve(existing);

  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.integrity = SCRIPT_INTEGRITY;
    script.crossOrigin = "anonymous";
    script.async = true;
    script.onload = () => resolve((window as unknown as { Sketchfab: SketchfabConstructor }).Sketchfab);
    script.onerror = () => {
      loading = null; // allow a retry later
      reject(new Error("Could not load the 3D viewer"));
    };
    document.head.appendChild(script);
  });
  return loading;
}
