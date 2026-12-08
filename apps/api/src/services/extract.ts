import { createRequire } from "node:module";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

/** Extracts text from PDFs (unpdf / pdf.js, pure JS). */
export async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { text } = await extractText(pdf, { mergePages: false });
  const pages = Array.isArray(text) ? text : [text];
  return pages
    .map((p, i) => (pages.length > 1 ? `## Page ${i + 1}\n\n${p.trim()}` : p.trim()))
    .join("\n\n")
    .trim();
}

type Worker = { recognize(img: Buffer): Promise<{ data: { text: string } }>; terminate(): Promise<unknown> };
let workerPromise: Promise<Worker> | null = null;

/** Copies the npm-bundled Tesseract language files into one folder (no runtime downloads). */
function prepareTessdata(langs: string[], dataDir: string): string {
  const require = createRequire(import.meta.url);
  const dir = join(dataDir, "tessdata");
  mkdirSync(dir, { recursive: true });
  for (const lang of langs) {
    const target = join(dir, `${lang}.traineddata.gz`);
    if (existsSync(target)) continue;
    const pkgDir = dirname(require.resolve(`@tesseract.js-data/${lang}/package.json`));
    const candidates = ["4.0.0_best_int", "4.0.0", "4.0.0_fast"].map((v) => join(pkgDir, v, `${lang}.traineddata.gz`));
    const src = candidates.find((c) => existsSync(c));
    if (!src) throw new Error(`Tesseract language data for '${lang}' not found. Install @tesseract.js-data/${lang}.`);
    copyFileSync(src, target);
  }
  return dir;
}

/**
 * OCR for photographed / scanned documents using Tesseract (pure WASM). The worker is created
 * lazily on first use and reused.
 */
export async function ocrImage(bytes: Uint8Array, langs: string, dataDir: string): Promise<string> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const codes = langs.split("+").filter(Boolean);
      const langPath = prepareTessdata(codes, dataDir);
      const { createWorker } = await import("tesseract.js");
      return (await createWorker(codes, 1, { langPath, cachePath: langPath, cacheMethod: "readOnly", gzip: true })) as unknown as Worker;
    })();
    workerPromise.catch(() => (workerPromise = null));
  }
  const worker = await workerPromise;
  const { data } = await worker.recognize(Buffer.from(bytes));
  return data.text.trim();
}

export function isPdf(mime: string, name: string) {
  return mime === "application/pdf" || /\.pdf$/i.test(name);
}
export function isImage(mime: string) {
  return /^image\/(png|jpe?g|webp|bmp|tiff|gif)$/i.test(mime);
}
export function isAudio(mime: string, name: string) {
  return mime.startsWith("audio/") || /\.(m4a|mp3|wav|ogg|webm|aac|caf|3gp)$/i.test(name);
}
export function isText(mime: string, name: string) {
  return mime.startsWith("text/") || /\.(md|txt|markdown|csv|json)$/i.test(name);
}
