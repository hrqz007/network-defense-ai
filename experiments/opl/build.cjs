// Build next to a clean, pinned checkout in ./upstream. No network access.
const fs = require("node:fs"),
  cp = require("node:child_process"),
  esbuild = require("esbuild");
process.chdir(__dirname);
const rev = "38aff47724178091911491c5fc2221f8007c941c";
const repo = (...args) =>
  cp
    .execFileSync("git", ["-C", "upstream", ...args], {
      encoding: "utf8",
      windowsHide: true,
    })
    .trim();
if (
  repo("rev-parse", "HEAD") !== rev ||
  repo("status", "--porcelain", "--", "src")
)
  throw Error("Use a clean upstream at " + rev);
for (const entry of [
  "worker",
  "services.test",
  "redundancy.test",
  "bridge.test",
]) {
  const result = esbuild.buildSync({
    entryPoints: [entry + ".ts"],
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node24",
    outfile: entry + ".cjs",
    metafile: true,
    legalComments: "inline",
    logLevel: "error",
    banner: {
      js: "// Includes OpenPacketLab, Copyright 2026 The OpenPacketLab contributors, Apache-2.0. See OPL-LICENSE and OPL-NOTICE.",
    },
  });
  const deps = Object.values(result.metafile.outputs).flatMap((x) =>
    x.imports.map((v) => v.path),
  );
  if (
    entry === "worker" &&
    deps.some((x) => !["node:crypto", "node:fs"].includes(x))
  )
    throw Error("Unexpected worker import");
}
for (const txt of ["LICENSE", "NOTICE"])
  fs.copyFileSync("upstream/" + txt, "OPL-" + txt);
