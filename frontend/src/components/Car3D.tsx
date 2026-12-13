import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { apiFetch, type Vehicle3D } from "../lib/api";
import { loadSketchfab } from "../lib/sketchfab";
import { CarImage } from "./CarImage";
import "./Car3D.css";

/** Viewer options: quiet UI, slow spin, transparent, no tracking cookies (dnt). */
const VIEWER_OPTIONS = {
  autostart: 1,
  autospin: 0.2,
  transparent: 1,
  dnt: 1,
  ui_infos: 0,
  ui_controls: 0,
  ui_stop: 0,
  ui_inspector: 0,
  ui_settings: 0,
  ui_help: 0,
  ui_vr: 0,
  ui_ar: 0,
  ui_annotations: 0,
  ui_hint: 0,
  ui_animations: 0,
  ui_loading: 0,
  ui_watermark: 0,
  ui_watermark_link: 0, // the author is credited by our own small link instead
  ui_fullscreen: 0,
  ui_general_controls: 0,
  ui_sound: 0,
  ui_start: 0,
  ui_fadeout: 0,
  ui_ar_help: 0,
  scrollwheel: 0, // no mouse-wheel zoom: it pushed the car out of frame and hijacked page scrolling
  double_click: 0, // no double-click zoom either; dragging to rotate still works
};

/** Trims Sketchfab's roomy centred view so the car fills the box. */
const MARGIN = 0.82;
/** Camera height above the car, in degrees (a low "showroom" view). */
const ELEVATION_DEG = 18;
/** Show the car once loading has been quiet this long (no half-loaded close-ups)... */
const SHOW_AFTER_QUIET_MS = 2500;
/** ...but never keep it hidden longer than this. */
const SHOW_AT_LATEST_MS = 9000;
/** The viewer is drawn this much larger than its box and the edges cut off, hiding controls that can't be switched off. */
const BLEED_PX = 72;
/** Wait for recenterCamera's animation to finish. */
const RECENTER_SETTLE_MS = 1200;
/** Wait this long after a loading pass before framing (passes come in bursts). */
const LOAD_QUIET_MS = 400;

interface Props {
  make: string | null;
  model: string | null;
  year?: number | null;
}

/**
 * The claimant's car in 3D (Sketchfab), sitting straight on the card with no backdrop.
 * The small ⓘ link credits the model's author (required by its CC licence).
 * The drawn car shows instead if there is no model or the viewer can't load.
 */
export function Car3D({ make, model, year }: Props) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  const lookup = useQuery({
    queryKey: ["vehicle-3d", make, model, year],
    queryFn: () => {
      const params = new URLSearchParams({ make: make!, model: model! });
      if (year) params.set("year", String(year));
      return apiFetch<Vehicle3D | null>(`/api/vehicle-3d?${params}`);
    },
    enabled: Boolean(make && model),
    staleTime: Infinity, // the same car always gets the same model
  });

  const found = lookup.data?.uid && !failed ? lookup.data : null;

  useEffect(() => {
    if (!found || !iframeRef.current) return;
    let cancelled = false;
    setReady(false);

    loadSketchfab()
      .then((Sketchfab) => {
        if (cancelled || !iframeRef.current) return;
        new Sketchfab(iframeRef.current).init(found.uid, {
          ...VIEWER_OPTIONS,
          success(api) {
            api.start();

            // Remove the model's backdrop (background and vignette) and fit the whole car,
            // as many models start close up. recenterCamera fits the car from anywhere,
            // so re-framing after each loading pass never drifts.
            let shown = false;
            let showTimer: number | undefined;
            const show = () => {
              if (shown || cancelled) return;
              shown = true;
              setReady(true);
            };
            window.setTimeout(show, SHOW_AT_LATEST_MS);

            const frameCar = () => {
              api.setBackground({ transparent: true });
              api.setPostProcessing({ vignetteEnable: false });
              api.recenterCamera(() => {
                window.setTimeout(() => {
                  api.getCameraLookAt((error, camera) => {
                    if (!error) api.setCameraLookAt(showroomView(camera), camera.target, shown ? 0.6 : 0);
                    window.clearTimeout(showTimer);
                    showTimer = window.setTimeout(show, SHOW_AFTER_QUIET_MS);
                  });
                }, RECENTER_SETTLE_MS);
              });
            };

            // Same side of the car, lowered to ELEVATION_DEG, pulled back by MARGIN and the
            // hidden border (BLEED_PX) so it fits the visible box. Sketchfab scenes are Z-up.
            const showroomView = ({ position, target }: { position: number[]; target: number[] }) => {
              const visible = stageRef.current?.clientHeight || 1;
              const bleed = (visible + 2 * BLEED_PX) / visible;
              const [dx, dy, dz] = position.map((p, i) => p - target[i]);
              const distance = Math.hypot(dx, dy, dz) * MARGIN * bleed;
              const flat = Math.hypot(dx, dy) || 1;
              const angle = (ELEVATION_DEG * Math.PI) / 180;
              return [
                target[0] + (dx / flat) * distance * Math.cos(angle),
                target[1] + (dy / flat) * distance * Math.cos(angle),
                target[2] + distance * Math.sin(angle),
              ];
            };

            // Models load in passes, and a late pass can restore the creator's camera and
            // backdrop, so frame again after every pass once loading goes quiet.
            let viewerReady = false;
            let timer: number | undefined;
            const frameSoon = () => {
              if (!viewerReady || cancelled) return;
              window.clearTimeout(timer);
              window.clearTimeout(showTimer); // more is loading: wait for the next framing before showing
              timer = window.setTimeout(frameCar, LOAD_QUIET_MS);
            };
            const onProgress = ({ progress }: { progress: number }) => progress >= 1 && frameSoon();
            api.addEventListener("modelLoadProgress", onProgress);
            api.addEventListener("textureLoadProgress", onProgress);
            api.addEventListener("viewerready", () => {
              viewerReady = true;
              frameSoon();
            });
          },
          error() {
            if (!cancelled) setFailed(true);
          },
        });
      })
      .catch(() => !cancelled && setFailed(true));

    return () => {
      cancelled = true;
    };
  }, [found]);

  // While the model loads, a soft shimmer shows; the drawn car is the fallback.
  const noModel = !make || !model || lookup.isError || failed || (lookup.isSuccess && !lookup.data?.uid);
  const loading = !noModel && !ready;

  return (
    <figure className="vehicle-3d">
      <div className="vehicle-3d-stage" ref={stageRef} style={{ ["--bleed" as string]: `${BLEED_PX}px` }}>
        {noModel && (
          <div className="vehicle-3d-fallback">
            <CarImage make={make} model={model} />
          </div>
        )}
        {loading && <div className="vehicle-3d-loading" role="status" aria-label="Loading 3D model" />}
        {found && (
          <iframe
            ref={iframeRef}
            key={found.uid}
            className={ready ? "is-ready" : ""}
            title={`3D model: ${found.name} by ${found.author}${found.license ? `, ${found.license}` : ""}, on Sketchfab`}
            allow="autoplay; fullscreen; xr-spatial-tracking"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        )}
      </div>
      {found && ready && (
        <a className="vehicle-3d-credit" href={found.viewer_url ?? "https://sketchfab.com"} target="_blank" rel="noopener noreferrer"
          title={`3D model: ${found.name} by ${found.author}${found.license ? ` (${found.license})` : ""}, on Sketchfab`}
          aria-label={`3D model by ${found.author} on Sketchfab`}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9.5" />
            <path d="M12 11v6M12 7.5v.5" />
          </svg>
        </a>
      )}
    </figure>
  );
}
