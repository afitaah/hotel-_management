import React, { useState } from "react";
import { branding } from "./config";

const SIZE = {
  sm: { height: 28, mark: 28, font: 18 },
  md: { height: 36, mark: 36, font: 24 },
  lg: { height: 42, mark: 42, font: 26 },
  icon: { height: 32, mark: 32, font: 0 },
};

function FallbackMark({ size }) {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M4 21V3h16v18 M2 21h20 M8 7h2 M14 7h2 M8 11h2 M14 11h2 M10 21v-5h4v5" />
      </svg>
    </span>
  );
}

/**
 * Reusable HotelHub logo.
 * Official PNG already includes wordmark — only show text fallback when image fails.
 */
export function BrandLogo({
  size = "md",
  variant = "default",
  showWordmark = true,
  showTagline = true,
  className = "",
  alt = branding.name,
}) {
  const [imgState, setImgState] = useState("loading");
  const dims = SIZE[size] || SIZE.md;
  const src =
    variant === "dark"
      ? branding.logoDark
      : variant === "icon"
        ? branding.icon
        : branding.logo;
  const showImage = imgState === "ok";
  const showFallback = imgState !== "ok";
  // Full lockup PNG already has HotelHub text — never duplicate it beside a loaded image.
  const showText = showWordmark && size !== "icon" && !showImage;

  return (
    <div className={"brand brand-logo " + className}>
      {imgState !== "fail" && (
        <img
          className="brand-logo-img"
          src={src}
          alt={alt}
          height={dims.height}
          decoding="async"
          style={{ display: showImage ? "block" : "none" }}
          onLoad={() => setImgState("ok")}
          onError={() => setImgState("fail")}
        />
      )}
      {showFallback && (
        <FallbackMark size={Math.round(dims.mark * 0.55)} />
      )}
      {showText && (
        <span className="brand-wordmark" style={{ fontSize: dims.font }}>
          {branding.name}
          {showTagline && <small>{branding.tagline}</small>}
        </span>
      )}
    </div>
  );
}

export default BrandLogo;
