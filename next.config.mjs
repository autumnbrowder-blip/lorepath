import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const projectDir = path.dirname(fileURLToPath(import.meta.url));
const isWindows = process.platform === "win32";

function traverseModules(compilation, callback, filterChunkGroup) {
  for (const chunkGroup of compilation.chunkGroups) {
    if (filterChunkGroup && !filterChunkGroup(chunkGroup)) continue;
    for (const chunk of chunkGroup.chunks) {
      for (const mod of compilation.chunkGraph.getChunkModulesIterable(chunk)) {
        callback(mod, chunkGroup);
        if (mod.modules) {
          for (const subMod of mod.modules) callback(subMod, chunkGroup);
        }
      }
    }
  }
}

function isNextFontLoader(mod) {
  const request = typeof mod?.request === "string" ? mod.request : "";
  return /[/\\]next-font-loader[/\\]index\.js\?/.test(request);
}

function readManifestAsset(asset) {
  if (!asset || typeof asset.source !== "function") return null;
  try {
    return JSON.parse(asset.source().toString());
  } catch {
    return null;
  }
}

/**
 * Next 14.2.35 records preload files only when the font-loader request uses
 * forward slashes. On Windows that match fails and the app manifest stays
 * empty, so the .p.woff2 files are never linked.
 *
 * Linux builds, including Netlify, already receive NextFontManifestPlugin's
 * manifest. This plugin is not registered there. On Windows it fills the
 * manifest only when Next.js left `app` empty, and it only copies assets
 * emitted by next-font-loader.
 */
function localFontManifestPlugin() {
  const webpack = require("next/dist/compiled/webpack/webpack");
  return {
    apply(compiler) {
      compiler.hooks.make.tap("LocalFontManifestPlugin", (compilation) => {
        compilation.hooks.processAssets.tap(
          {
            name: "LocalFontManifestPlugin",
            stage: webpack.webpack.Compilation.PROCESS_ASSETS_STAGE_OPTIMIZE,
          },
          (assets) => {
            const existing = readManifestAsset(assets["server/next-font-manifest.json"]);
            if (existing?.app && Object.keys(existing.app).length > 0) {
              console.info(
                "[local-fonts] Next.js font manifest already has app entries; leaving it unchanged."
              );
              return;
            }

            const nextFontManifest = {
              pages: existing?.pages ?? {},
              app: {},
              appUsingSizeAdjust: existing?.appUsingSizeAdjust === true,
              pagesUsingSizeAdjust: existing?.pagesUsingSizeAdjust === true,
            };
            const appDirBase = projectDir + path.sep;
            traverseModules(
              compilation,
              (mod, chunkGroup) => {
                if (!isNextFontLoader(mod)) return;
                const assetMap = mod.buildInfo?.assets;
                if (!assetMap) return;
                const fontFiles = Object.keys(assetMap).filter((file) =>
                  /\.(woff|woff2|eot|ttf|otf)$/.test(file)
                );
                if (fontFiles.length === 0) return;
                if (fontFiles.some((file) => file.includes("-s"))) {
                  nextFontManifest.appUsingSizeAdjust = true;
                }
                const preloaded = fontFiles.filter((file) =>
                  /\.p\.(woff|woff2|eot|ttf|otf)$/.test(file)
                );
                const chunkEntryName = (appDirBase + chunkGroup.name).replace(
                  /[\\/]/g,
                  path.sep
                );
                const listed = nextFontManifest.app[chunkEntryName] ?? [];
                for (const file of preloaded) {
                  if (!listed.includes(file)) listed.push(file);
                }
                nextFontManifest.app[chunkEntryName] = listed;
              },
              (chunkGroup) => {
                const name = chunkGroup.name || "";
                return name.startsWith("app/") || name.startsWith("app\\");
              }
            );
            if (Object.keys(nextFontManifest.app).length === 0) {
              console.warn(
                "[local-fonts] Windows font manifest is empty and no next-font-loader assets were found."
              );
              return;
            }
            const preloadedCount = Object.values(nextFontManifest.app).reduce(
              (total, files) => total + files.length,
              0
            );
            console.info(
              `[local-fonts] Repaired an empty Windows font manifest (${preloadedCount} preload entries).`
            );
            const manifest = JSON.stringify(nextFontManifest, null);
            assets["server/next-font-manifest.json"] = new webpack.sources.RawSource(
              manifest
            );
            assets["server/next-font-manifest.js"] = new webpack.sources.RawSource(
              `self.__NEXT_FONT_MANIFEST=${JSON.stringify(manifest)}`
            );
          }
        );
      });
    },
  };
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  webpack: (config, { isServer }) => {
    // next/font/local reads its own files. Italic and logo Bold are imported
    // only from lib/fonts.ts so they can share those families without preload.
    config.module.rules.push({
      test: /\.woff2$/,
      issuer: /[\\/]lib[\\/]fonts\.ts$/,
      type: "asset/resource",
      generator: {
        filename: "static/media/[name].[hash:8][ext]",
      },
    });
    if (isWindows && !isServer) config.plugins.push(localFontManifestPlugin());
    return config;
  },
  async headers() {
    return [
      {
        source: "/admin",
        headers: [
          {
            key: "Cache-Control",
            value: "private, no-store, max-age=0, must-revalidate",
          },
        ],
      },
      {
        source: "/admin/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "private, no-store, max-age=0, must-revalidate",
          },
        ],
      },
    ];
  },
  images: {
    unoptimized: true,
    minimumCacheTTL: 2678400,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "books.google.com",
      },
      {
        protocol: "http",
        hostname: "books.google.com",
      },
      {
        protocol: "https",
        hostname: "books.googleusercontent.com",
      },
      {
        protocol: "https",
        hostname: "covers.openlibrary.org",
      },
      {
        protocol: "https",
        hostname: "www.gutenberg.org",
      },
      {
        protocol: "https",
        hostname: "storage.googleapis.com",
      },
      {
        protocol: "https",
        hostname: "static01.nyt.com",
      },
      {
        protocol: "https",
        hostname: "images.isbndb.com",
      },
      {
        protocol: "https",
        hostname: "wsrv.nl",
      },
      // BookCover API (bookcover.longitood.com) returns Goodreads-hosted covers.
      {
        protocol: "https",
        hostname: "i.gr-assets.com",
      },
      {
        protocol: "https",
        hostname: "images.gr-assets.com",
      },
      {
        protocol: "https",
        hostname: "m.media-amazon.com",
      },
      {
        protocol: "https",
        hostname: "images-na.ssl-images-amazon.com",
      },
    ],
  },
};

export default nextConfig;
