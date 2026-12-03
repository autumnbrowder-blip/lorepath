# Font sources

These files are the SIL Open Font License 1.1 families previously loaded with `next/font/google`. They were downloaded from the official [google/fonts](https://github.com/google/fonts) repository and repackaged from the upstream TTF (or variable TTF) to WOFF2. No glyphs were added or removed. They were not subset. Cinzel Decorative Black (weight 900) was not downloaded.

The converter was [wawoff2](https://www.npmjs.com/package/wawoff2) 2.0.1, run once from a temporary directory. It is not a dependency of this app. Decompressed WOFF2 bytes are not always identical to the TTF because WOFF2 normalizes non-rendering tables. Glyph counts, encoded codepoints, advance widths, and variation axes match the upstream TTF.

## Italianno

- License: SIL Open Font License, Version 1.1 (`fonts/italianno/OFL.txt`)
- Copyright: Copyright 2009 The Italianno Project Authors (https://github.com/googlefonts/italianno)
- Reserved font name: none in the copyright statement
- Font version: 1.100 (name table), ttfautohint 1.8.3
- Upstream family repository named by google/fonts: https://github.com/googlefonts/italianno at `3e3995ef5b90bd2b9dc587fb8f831f3a158cb95b`
- Downloaded from google/fonts commit `0b58fb370093f9a9f4ff785d94405710b79de67c` (2026-03-03, "Add upstream_info.md for 42 families (homemadeapple to itim)")
- Source URL: https://github.com/google/fonts/blob/0b58fb370093f9a9f4ff785d94405710b79de67c/ofl/italianno/Italianno-Regular.ttf
- Upstream file: `Italianno-Regular.ttf` (223,708 bytes, sha256 `f6ae96dea0da46c73370eb0575848ab0eda190315bdfda3f5b252bba3dc9173c`)
- Vendored file: `fonts/italianno/Italianno-Regular.woff2` (80,656 bytes, sha256 `0ca4128765832a854c4584a407b235d83e2eb65d49a0c0e90fde6b4c91003e0d`)
- Face: static Roman, weight 400. CSS variable `--font-wordmark`. Not preloaded. No committed page applies `font-wordmark`; the family stays available for later use.

## Cormorant Garamond

- License: SIL Open Font License, Version 1.1 (`fonts/cormorant-garamond/OFL.txt`)
- Copyright: Copyright 2015 The Cormorant Project Authors (github.com/CatharsisFonts/Cormorant)
- Reserved font name: none in the copyright statement
- Font version: 4.001
- Upstream repository named by google/fonts: https://github.com/CatharsisFonts/Cormorant at `6d210fd3550b7358ca62d6ba3e354ec1ec940813` (also recorded as https://github.com/googlefonts/Cormorant at the same commit)
- Downloaded from google/fonts commit `28bc5f04830e4c1355ed94d407e545c36f412a9e` (2026-12-02, "Cormorant Garamond: point at the googlefonts/Cormorant fork")
- Roman source URL: https://github.com/google/fonts/blob/28bc5f04830e4c1355ed94d407e545c36f412a9e/ofl/cormorantgaramond/CormorantGaramond%5Bwght%5D.ttf
- Italic source URL: https://github.com/google/fonts/blob/28bc5f04830e4c1355ed94d407e545c36f412a9e/ofl/cormorantgaramond/CormorantGaramond-Italic%5Bwght%5D.ttf
- Upstream roman file: `CormorantGaramond[wght].ttf` (1,195,560 bytes, sha256 `b20b7d9626dd956b2c5e558692ad328b1f19e3275e2782db4fa07670d83f35e0`)
- Upstream italic file: `CormorantGaramond-Italic[wght].ttf` (715,644 bytes, sha256 `0f48ea6abb2084537854f7174c470991a463b13036309e3b50a81511611c530d`)
- Vendored roman file: `fonts/cormorant-garamond/CormorantGaramond-Variable.woff2` (209,428 bytes, sha256 `1477688bded85a50142027e63b791235111c13e2c8eadfcb60769b273ec6d050`)
- Vendored italic file: `fonts/cormorant-garamond/CormorantGaramond-Italic-Variable.woff2` (143,880 bytes, sha256 `a089d20d630be3109f6cc6949f043b942624764ca60672588707b420c036af1f`)
- Axis: `wght` 300–700, default 300. Named instances include Regular 400, Medium 500, SemiBold 600, and Bold 700. CSS exposes 400–600. Roman is preloaded. Italic is not.

## Cinzel

- License: SIL Open Font License, Version 1.1 (`fonts/cinzel/OFL.txt`)
- Copyright: Copyright 2020 The Cinzel Project Authors (https://github.com/NDISCOVER/Cinzel)
- Reserved font name: none in the copyright statement
- Font version: 2.000
- Upstream repository named by google/fonts: https://github.com/NDISCOVER/Cinzel at `8271e162a7c6064ff1e539ba86011b16b6a6184f` (also recorded as https://github.com/googlefonts/Cinzel at the same commit)
- Downloaded from google/fonts commit `c64935d1d8d5d77cdc359e99f57ee2252e6ce07d` (2026-12-02, "Cinzel: point at the googlefonts/Cinzel fork")
- Source URL: https://github.com/google/fonts/blob/c64935d1d8d5d77cdc359e99f57ee2252e6ce07d/ofl/cinzel/Cinzel%5Bwght%5D.ttf
- Upstream file: `Cinzel[wght].ttf` (125,468 bytes, sha256 `f4d83d34d1f6c741193e4acf4b3dff9531e5a67b6aa65228d00a7db72a4e0f34`)
- Vendored file: `fonts/cinzel/Cinzel-Variable.woff2` (47,976 bytes, sha256 `022cdb8573c65837dbd41d7a3023597f870c2b9dbe70afe7f0fbf814e516351f`)
- Axis: `wght` 400–900, default 400. CSS registers weight 400 only. Preloaded. CSS variable `--font-label`.

## Cinzel Decorative

- License: SIL Open Font License, Version 1.1 (`fonts/cinzel-decorative/OFL.txt`)
- Copyright: Copyright (c) 2012 Natanael Gama (info@ndiscovered.com), with Reserved Font Name 'Cinzel'
- Name-table copyright: Copyright © 2012 Natanael Gama (info@ndiscovered.com), with Reserved Font Name 'Cinzel'
- Font version: 1.002
- Upstream repository named by google/fonts: https://github.com/NDISCOVER/Cinzel at `1c62abfb8d5e27ea0a09169d621b32d24fdb8691`
- Downloaded from google/fonts commit `5d2cc6c36247e1cc7077899a7f12eb92471a7d00` (2026-12-02, "Cinzel Decorative: point at the googlefonts/Cinzel fork")
- Regular source URL: https://github.com/google/fonts/blob/5d2cc6c36247e1cc7077899a7f12eb92471a7d00/ofl/cinzeldecorative/CinzelDecorative-Regular.ttf
- Bold source URL: https://github.com/google/fonts/blob/5d2cc6c36247e1cc7077899a7f12eb92471a7d00/ofl/cinzeldecorative/CinzelDecorative-Bold.ttf
- Upstream regular file: `CinzelDecorative-Regular.ttf` (60,408 bytes, sha256 `5b862be329103ad287a10f0a53e27a40e8cc519999253f1a0223e2dc330b10b8`)
- Upstream bold file: `CinzelDecorative-Bold.ttf` (62,300 bytes, sha256 `e854e68a388aa50d742a4415c1ae5c17a617ef7956c95a70021d0a4a44f20518`)
- Vendored regular file: `fonts/cinzel-decorative/CinzelDecorative-Regular.woff2` (21,012 bytes, sha256 `b0d364537e2cd6d701c98fcc1ca77704a9e9e1b61773c3f91f2baf26ca5912f0`)
- Vendored bold file: `fonts/cinzel-decorative/CinzelDecorative-Bold.woff2` (22,548 bytes, sha256 `92bc2c6848def75467474d693f8c959d985ffcdb1842a8c951ffb9d648170e70`)
- Faces: static Regular 400 (preloaded, navbar logo) and static Bold 700 (not preloaded). CSS variable `--font-logo`. `CinzelDecorative-Black.ttf` was not included.

## Loading

`lib/fonts.ts` is the only module that calls `next/font/local`. `app/layout.tsx` and `components/Navbar.tsx` import it. Neither imports `next/font/google`.
