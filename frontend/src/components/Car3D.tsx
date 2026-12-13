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

/** Sketchfab's centred view already leaves room around the car; this trims it so the car fills the box. */
const MARGIN = 0.82;
/** Camera height above the car, in degrees: a low three-quarter "showroom" view. */
const ELEVATION_DEG = 18;
/** Show the car only after loading has been quiet this long, so a half-loaded close-up never shows. */
const SHOW_AFTER_QUIET_MS = 2500;
/** ...but never keep it hidden longer than this. */
const SHOW_AT_LATEST_MS = 9000;
/** The viewer is drawn larger than the visible box and its edges are cut off (see the CSS), because
 *  some built-in controls (a loading/timeline bar, the logo) can't be switched off. */
const BLEED_PX = 72;
/** recenterCamera animates; wait for it to settle before adding the margin. */
const RECENTER_SETTLE_MS = 1200;
/** Wait this long after a loading pass finishes before framing (passes often arrive in bursts). */
const LOAD_QUIET_MS = 400;

interface Props {
  make: string | null;
  model: string | null;
  year?: number | null;
}

/**
 * Interactive 3D model of the claimant's car (from Sketchfab).
 * Credit (required by the models' CC licences) is a small, faint link to the model's
 * page naming the author and licence; the iframe's accessible title says the same.
 * The viewer's own controls are switched off, and its edges are cut off so none can show.
 * Shown without a box: the model's own scene background is switched off, so the car
 * sits directly on the card. The drawn illustration shows while it loads, and stays
 * if no suitable model exists or the viewer cannot load.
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

            // Our framing: remove the model's backdrop (background AND vignette, which
            // alone still paints dark box-like edges) and centre the camera on the whole
            // car, since many models save a close-up starting view.
            // recenterCamera fits the whole car (as loaded so far), wherever the camera was,
            // so re-framing after each pass never drifts further away.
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

            // Same direction around the car, lowered to ELEVATION_DEG, at the fitted distance.
            // The viewer is taller than the visible box (see BLEED_PX), so pull back by that much
            // too, to keep the car inside the box. Sketchfab scenes are Z-up.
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

            // A model loads in several passes, and a late pass (e.g. high-resolution
            // textures) re-applies the creator's own camera and backdrop. So frame the
            // car when the viewer is ready AND again after every later pass, waiting
            // briefly for loading to go quiet first.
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

  // The drawn car is only a fallback: when there is no 3D model for this car,
  // or the viewer could not load. While the 3D model loads, a soft shimmer shows.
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
