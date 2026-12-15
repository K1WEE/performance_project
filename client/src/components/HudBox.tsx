import React from 'react';
import type { StatBarStyle, WallBoxStyle } from '@shared/types';
import { resolveTextTone } from '@shared/boxStyles';

interface HudBoxProps {
  boxStyle: WallBoxStyle;
  /** Layout classes (size, padding, rounding) — applied in both looks */
  className?: string;
  /** Extra classes for the default white panel only (e.g. hud-panel-danger) */
  panelClassName?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}

/**
 * A wall HUD box: the default frosted white panel, or the uploaded frame image
 * stretched to the box. Hidden boxes are handled by the caller so layout can keep its slot.
 */
export const HudBox: React.FC<HudBoxProps> = ({ boxStyle, className = '', panelClassName = '', style, children }) => {
  const tone = resolveTextTone(boxStyle);
  const toneClass = tone === 'light' ? 'hud-light' : '';
  if (boxStyle.frameSrc) {
    return (
      <div
        className={`hud-framed ${toneClass} ${className}`}
        style={{ ...style, backgroundImage: `url("${boxStyle.frameSrc}")` }}
      >
        {children}
      </div>
    );
  }
  return (
    <div className={`hud-panel ${panelClassName} ${toneClass} ${className}`} style={style}>
      {children}
    </div>
  );
};

interface StatBarProps {
  value: number;
  barStyle: StatBarStyle;
  /** Tailwind gradient classes used when there is no custom colour / image */
  defaultFillClass: string;
  heightClass: string;
  danger?: boolean;
  ticks?: boolean;
}

/** A stat bar whose track / fill can be replaced by uploaded images or a solid colour */
export const StatBar: React.FC<StatBarProps> = ({
  value,
  barStyle,
  defaultFillClass,
  heightClass,
  danger = false,
  ticks = false,
}) => {
  const pct = Math.max(0, Math.min(100, value));
  const hasTrackImage = Boolean(barStyle.trackSrc);
  return (
    <div
      className={`relative ${heightClass} w-full rounded-full overflow-hidden ${
        hasTrackImage ? '' : `bg-slate-200 border ${danger ? 'border-red-500' : 'border-slate-300'}`
      } ${danger ? 'animate-danger-pulse' : ''}`}
      style={
        hasTrackImage
          ? { backgroundImage: `url("${barStyle.trackSrc}")`, backgroundSize: '100% 100%' }
          : undefined
      }
    >
      {barStyle.fillSrc ? (
        // The fill picture keeps its full-bar size and is revealed from the left as the value grows
        <img
          src={barStyle.fillSrc}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-fill transition-[clip-path] duration-700 ease-out"
          style={{ clipPath: `inset(0 ${100 - pct}% 0 0)` }}
        />
      ) : (
        <div
          className={`h-full transition-all duration-700 ease-out rounded-full ${
            barStyle.fillColor ? '' : `bg-gradient-to-r ${defaultFillClass}`
          }`}
          style={{ width: `${pct}%`, backgroundColor: barStyle.fillColor }}
        />
      )}
      {ticks && !hasTrackImage && !barStyle.fillSrc && (
        <div className="pointer-events-none absolute inset-0 flex justify-evenly">
          <span className="w-px h-full bg-white/55" />
          <span className="w-px h-full bg-white/55" />
          <span className="w-px h-full bg-white/55" />
        </div>
      )}
    </div>
  );
};
