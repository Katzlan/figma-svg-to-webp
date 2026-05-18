import * as esbuild from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const watch = process.argv.includes("--watch");

const distDir = join(__dirname, "dist");
mkdirSync(distDir, { recursive: true });

const shared = {
  bundle: true,
  target: "es2017",
  logLevel: "info",
};

function buildUiHtml(uiJs) {
  const template = readFileSync(join(__dirname, "src", "ui.html"), "utf8");
  const html = template.replace(
    '<script src="ui.js"></script>',
    `<script>${uiJs}</script>`
  );
  writeFileSync(join(distDir, "ui.html"), html);
  return html;
}

async function buildAll() {
  const uiResult = await esbuild.build({
    ...shared,
    entryPoints: [join(__dirname, "src", "ui.ts")],
    outfile: join(distDir, "ui.js"),
    platform: "browser",
    write: false,
  });

  const uiJs = new TextDecoder().decode(uiResult.outputFiles[0].contents);
  const uiHtml = buildUiHtml(uiJs);

  await esbuild.build({
    ...shared,
    entryPoints: [join(__dirname, "src", "code.ts")],
    outfile: join(distDir, "code.js"),
    platform: "neutral",
    define: {
      __html__: JSON.stringify(uiHtml),
    },
  });
}

async function run() {
  if (watch) {
    const uiCtx = await esbuild.context({
      ...shared,
      entryPoints: [join(__dirname, "src", "ui.ts")],
      platform: "browser",
      write: false,
    });

    const codeCtx = await esbuild.context({
      ...shared,
      entryPoints: [join(__dirname, "src", "code.ts")],
      outfile: join(distDir, "code.js"),
      platform: "neutral",
    });

    const rebuild = async () => {
      const uiResult = await uiCtx.rebuild();
      const uiJs = new TextDecoder().decode(uiResult.outputFiles[0].contents);
      const uiHtml = buildUiHtml(uiJs);
      await codeCtx.rebuild({
        define: { __html__: JSON.stringify(uiHtml) },
      });
    };

    await rebuild();
    await Promise.all([uiCtx.watch(), codeCtx.watch()]);
    console.log("Watching...");
  } else {
    await buildAll();
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
