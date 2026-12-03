import localFont from "next/font/local";
import cormorantItalicFile from "../fonts/cormorant-garamond/CormorantGaramond-Italic-Variable.woff2";
import cinzelDecorativeBoldFile from "../fonts/cinzel-decorative/CinzelDecorative-Bold.woff2";

/**
 * Self-hosted OFL faces. Nothing in this module fetches Google Fonts.
 *
 * Next.js 14.2 localFont applies one preload flag to every file in a call.
 * First-paint faces are separate calls: Cormorant roman, Cinzel, and Cinzel
 * Decorative Regular (the navbar logo is font-weight 400). Italianno keeps
 * --font-wordmark, but it is not preloaded: no committed page applies
 * font-wordmark. Italic and Cinzel Decorative Bold are attached in
 * localFontFaceCss() so they share those families without being preloaded.
 * A second family would not be used when CSS asks for italic or weight 700.
 *
 * Cormorant Garamond's file axis is wght 300–700, default 300. The
 * "400 600" range is required so CSS weights 400, 500, and 600 map onto the
 * axis instead of the Light default. Chrome clamps font-weight 700 to 600,
 * which matches the previous static files (400, 500, 600 only).
 * Cinzel's file axis is wght 400–900, default 400. It is registered at 400
 * only, matching the previous single static file.
 *
 * display is left at the next/font default, swap. Cormorant and Cinzel use
 * Times New Roman fallback metrics because next/font/google treats those
 * families as serif. Italianno (handwriting) and Cinzel Decorative (display)
 * keep localFont's Arial metrics, which is the non-serif Google fallback.
 */
export const italianno = localFont({
  src: "../fonts/italianno/Italianno-Regular.woff2",
  weight: "400",
  style: "normal",
  variable: "--font-wordmark",
  preload: false,
});

export const cormorant = localFont({
  src: "../fonts/cormorant-garamond/CormorantGaramond-Variable.woff2",
  weight: "400 600",
  style: "normal",
  variable: "--font-heading",
  adjustFontFallback: "Times New Roman",
  preload: true,
});

export const cinzel = localFont({
  src: "../fonts/cinzel/Cinzel-Variable.woff2",
  weight: "400",
  style: "normal",
  variable: "--font-label",
  adjustFontFallback: "Times New Roman",
  preload: true,
});

export const cinzelDecorative = localFont({
  src: "../fonts/cinzel-decorative/CinzelDecorative-Regular.woff2",
  weight: "400",
  style: "normal",
  variable: "--font-logo",
  preload: true,
});

function assetUrl(asset: string | { src: string }): string {
  return typeof asset === "string" ? asset : asset.src;
}

function primaryFamily(fontFamily: string): string {
  return fontFamily.split(",")[0].trim();
}

/** Italic and logo Bold. Same families as the preloaded faces, not preloaded. */
export function localFontFaceCss(): string {
  const heading = primaryFamily(cormorant.style.fontFamily);
  const logo = primaryFamily(cinzelDecorative.style.fontFamily);
  const italic = assetUrl(cormorantItalicFile);
  const bold = assetUrl(cinzelDecorativeBoldFile);

  return [
    "@font-face {",
    `  font-family: ${heading};`,
    `  src: url("${italic}") format("woff2");`,
    "  font-weight: 400 600;",
    "  font-style: italic;",
    "  font-display: swap;",
    "}",
    "@font-face {",
    `  font-family: ${logo};`,
    `  src: url("${bold}") format("woff2");`,
    "  font-weight: 700;",
    "  font-style: normal;",
    "  font-display: swap;",
    "}",
  ].join("\n");
}
