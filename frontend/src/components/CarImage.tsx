import { useId } from "react";
import { bodyTypeFor, type BodyType } from "./carBodyTypes";

/**
 * Illustration of the customer's car, drawn to match its body style.
 * Works for any make and model: carBodyTypes.ts decides the style from the name.
 */
export function CarImage({ make, model }: { make?: string | null; model?: string | null }) {
  const label = [make, model].filter(Boolean).join(" ") || "Car";
  return <CarIllustration type={bodyTypeFor(make, model)} label={label} />;
}

// // Shapes (side view, facing right, in a 420 x 180 drawing area)
interface Shape {
  body: string; // outline of the car, wheel arches cut out
  glass: string; // side windows
  pillars: number[]; // x positions of the posts between windows
  wheels: [number, number]; // x of rear and front wheel centres
  wheelY: number;
  wheelR: number;
  beltY: number; // the line under the windows
}

const SHAPES: Record<BodyType, Shape> = {
  hatchback: {
    body: "M38,132 L38,104 Q38,90 52,84 L70,78 Q96,46 140,40 L250,38 Q284,40 314,70 L366,82 Q388,88 390,108 L390,128 Q390,138 380,138 L344,138 A32,32 0 0 0 280,138 L142,138 A32,32 0 0 0 78,138 L48,138 Q38,138 38,132 Z",
    glass: "M86,80 Q108,52 142,47 L246,46 Q274,48 298,75 Z",
    pillars: [200], wheels: [110, 312], wheelY: 138, wheelR: 27, beltY: 96,
  },
  saloon: {
    body: "M34,130 L36,102 Q38,92 50,90 L96,86 Q120,52 160,44 L246,42 Q276,44 306,72 L366,82 Q390,88 392,108 L392,128 Q392,138 382,138 L348,138 A32,32 0 0 0 284,138 L142,138 A32,32 0 0 0 78,138 L44,138 Q34,138 34,130 Z",
    glass: "M106,86 Q128,58 162,50 L244,49 Q268,51 290,77 Z",
    pillars: [202], wheels: [110, 316], wheelY: 138, wheelR: 27, beltY: 98,
  },
  estate: {
    body: "M36,132 L36,92 Q38,78 52,74 L60,46 Q64,38 76,37 L250,36 Q284,38 314,68 L366,80 Q388,86 390,106 L390,128 Q390,138 380,138 L344,138 A32,32 0 0 0 280,138 L142,138 A32,32 0 0 0 78,138 L46,138 Q36,138 36,132 Z",
    glass: "M66,76 L70,49 Q72,43 80,43 L246,43 Q272,45 296,74 Z",
    pillars: [140, 212], wheels: [110, 312], wheelY: 138, wheelR: 27, beltY: 94,
  },
  suv: {
    body: "M36,128 L36,94 Q36,80 50,76 L66,72 Q90,36 136,31 L246,30 Q276,32 298,62 L362,74 Q388,80 390,100 L390,124 Q390,136 378,136 L348,136 A36,36 0 0 0 276,136 L148,136 A36,36 0 0 0 76,136 L48,136 Q36,136 36,128 Z",
    glass: "M80,72 Q100,42 136,37 L242,36 Q266,38 284,66 Z",
    pillars: [192], wheels: [112, 312], wheelY: 136, wheelR: 31, beltY: 90,
  },
  coupe: {
    body: "M38,130 L38,108 Q40,98 54,96 L96,90 Q140,50 190,46 L238,46 Q272,50 304,78 L368,88 Q390,94 392,112 L392,128 Q392,138 382,138 L348,138 A32,32 0 0 0 284,138 L144,138 A32,32 0 0 0 80,138 L48,138 Q38,138 38,130 Z",
    glass: "M108,90 Q146,56 190,52 L236,52 Q262,56 288,82 Z",
    pillars: [206], wheels: [112, 316], wheelY: 138, wheelR: 27, beltY: 100,
  },
  mpv: {
    body: "M36,132 L36,60 Q38,34 64,30 L250,28 Q274,30 300,58 L360,78 Q388,86 390,108 L390,128 Q390,138 380,138 L346,138 A32,32 0 0 0 282,138 L140,138 A32,32 0 0 0 76,138 L46,138 Q36,138 36,132 Z",
    glass: "M46,78 L48,48 Q50,38 64,37 L246,36 Q266,38 286,72 Z",
    pillars: [130, 210], wheels: [108, 314], wheelY: 138, wheelR: 28, beltY: 86,
  },
  van: {
    body: "M30,132 L30,34 Q30,22 44,22 L290,22 Q306,22 316,40 L338,74 L372,84 Q390,90 390,108 L390,128 Q390,138 380,138 L350,138 A32,32 0 0 0 286,138 L132,138 A32,32 0 0 0 68,138 L40,138 Q30,138 30,132 Z",
    glass: "M282,30 L294,30 Q306,32 312,44 L330,74 L282,74 Z",
    pillars: [], wheels: [100, 318], wheelY: 138, wheelR: 28, beltY: 80,
  },
  pickup: {
    body: "M30,132 L30,82 L188,82 L190,40 Q192,30 204,30 L262,30 Q282,32 300,60 L362,74 Q388,80 390,102 L390,126 Q390,136 378,136 L350,136 A34,34 0 0 0 282,136 L138,136 A34,34 0 0 0 70,136 L40,136 Q30,136 30,132 Z",
    glass: "M198,74 L198,42 Q200,36 208,36 L258,36 Q276,38 290,66 L290,74 Z",
    pillars: [242], wheels: [104, 316], wheelY: 136, wheelR: 30, beltY: 84,
  },
};

// // Drawing: silver paint with a shoulder highlight, darker sills, tinted glass
// with a reflection, shadowed wheel arches, alloy wheels and a soft ground shadow.
function CarIllustration({ type, label }: { type: BodyType; label: string }) {
  const id = useId().replace(/:/g, "");
  const s = SHAPES[type];
  const ref = (name: string) => `url(#${name}-${id})`;
  const firstPillar = s.pillars[0] ?? 230;

  return (
    <svg className="car-image" viewBox="0 0 420 180" role="img" aria-label={label}>
      <defs>
        <linearGradient id={`paint-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fbfcfe" />
          <stop offset="0.35" stopColor="#dde1e7" />
          <stop offset="0.7" stopColor="#b3b9c2" />
          <stop offset="1" stopColor="#7d838d" />
        </linearGradient>
        <linearGradient id={`sill-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.32" />
        </linearGradient>
        <linearGradient id={`glass-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6a7586" />
          <stop offset="0.5" stopColor="#272e39" />
          <stop offset="1" stopColor="#3d4755" />
        </linearGradient>
        <radialGradient id={`tyre-${id}`}>
          <stop offset="0.7" stopColor="#2a2d33" />
          <stop offset="1" stopColor="#111216" />
        </radialGradient>
        <radialGradient id={`rim-${id}`} cx="0.4" cy="0.35">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.6" stopColor="#c4c9d0" />
          <stop offset="1" stopColor="#8a919b" />
        </radialGradient>
        <filter id={`blur-${id}`} x="-20%" y="-200%" width="140%" height="500%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
        <clipPath id={`body-${id}`}>
          <path d={s.body} />
        </clipPath>
        <clipPath id={`glassclip-${id}`}>
          <path d={s.glass} />
        </clipPath>
      </defs>

      {/* soft ground shadow */}
      <ellipse cx="212" cy={s.wheelY + s.wheelR - 1} rx="178" ry="7" fill="rgba(0,0,0,0.35)" filter={ref("blur")} />

      {/* body and its shading */}
      <path d={s.body} fill={ref("paint")} />
      <g clipPath={ref("body")}>
        <rect x="0" y={s.wheelY - 18} width="420" height="60" fill={ref("sill")} />
        <rect x="0" y={s.beltY - 1} width="420" height="5" fill="rgba(255,255,255,0.55)" />
        {s.wheels.map((x) => (
          <circle key={x} cx={x} cy={s.wheelY} r={s.wheelR + 5} fill="rgba(20,22,28,0.55)" />
        ))}
      </g>
      <path d={s.body} fill="none" stroke="rgba(70,76,86,0.55)" strokeWidth="1" />

      {/* windows with a diagonal reflection, and the posts between them */}
      <path d={s.glass} fill={ref("glass")} />
      <g clipPath={ref("glassclip")}>
        <path d="M120,20 L170,20 L120,110 L70,110 Z" fill="rgba(255,255,255,0.14)" />
        <path d="M200,20 L218,20 L168,110 L150,110 Z" fill="rgba(255,255,255,0.08)" />
      </g>
      {s.pillars.map((x) => (
        <rect key={x} x={x - 3} y="20" width="6" height={s.beltY - 20} fill={ref("paint")} clipPath={ref("glassclip")} />
      ))}

      {/* door line, handle, lights */}
      <path d={`M${firstPillar},${s.beltY + 4} L${firstPillar + 2},${s.wheelY - 12}`} stroke="rgba(60,66,76,0.35)" strokeWidth="1.2" />
      <rect x={firstPillar + 30} y={s.beltY + 8} width="18" height="4" rx="2" fill="rgba(60,66,76,0.5)" />
      <path d="M370,92 Q386,96 389,106 L366,103 Z" fill="#fdfeff" stroke="#9aa1ab" strokeWidth="0.8" />
      <path d="M36,98 L52,94 L52,106 L36,108 Z" fill="#c8354a" />

      {/* wheels */}
      {s.wheels.map((x) => (
        <g key={x}>
          <circle cx={x} cy={s.wheelY} r={s.wheelR} fill={ref("tyre")} />
          <circle cx={x} cy={s.wheelY} r={s.wheelR * 0.64} fill={ref("rim")} />
          {[0, 72, 144, 216, 288].map((angle) => {
            const rad = ((angle - 90) * Math.PI) / 180;
            return (
              <line
                key={angle}
                x1={x + Math.cos(rad) * s.wheelR * 0.14}
                y1={s.wheelY + Math.sin(rad) * s.wheelR * 0.14}
                x2={x + Math.cos(rad) * s.wheelR * 0.6}
                y2={s.wheelY + Math.sin(rad) * s.wheelR * 0.6}
                stroke="#6f7680"
                strokeWidth={s.wheelR * 0.13}
                strokeLinecap="round"
              />
            );
          })}
          <circle cx={x} cy={s.wheelY} r={s.wheelR * 0.15} fill="#4b515a" />
        </g>
      ))}
    </svg>
  );
}
