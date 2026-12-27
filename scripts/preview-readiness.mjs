import { build } from "esbuild";
import { writeFileSync } from "node:fs";
const { outputFiles } = await build({
  stdin: {
    contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {ReadinessLab} from './src/operations/planner/ReadinessLab';createRoot(document.getElementById('root')).render(React.createElement(ReadinessLab))`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  minify: true,
  write: false,
  outfile: "demo.js",
  define: { "process.env.NODE_ENV": '"production"' },
});
const file = (ext) => outputFiles.find((f) => f.path.endsWith(ext)).text;
writeFileSync(
  process.argv[2] || "readiness.html",
  `<!doctype html><html lang="vi"><meta charset=utf-8><meta name="viewport" content="width=device-width,initial-scale=1"><title>Audio Hub · Readiness Lab</title><style>body{margin:0;background:#f1f5fc}${file(".css")}</style><div id="root"></div><script>${file(".js").replaceAll("</script", "<\\/script")}</script></html>`,
);
