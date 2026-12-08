import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { extractPdfText, ocrImage } from "../src/services/extract";

const fixture = (p: string) => (existsSync(p) ? new Uint8Array(readFileSync(p)) : null);

describe("document extraction", () => {
  it("extracts text from a multi-page PDF", async () => {
    const pdf = fixture(process.env.PDF_FIXTURE ?? "/tmp/contract.pdf");
    if (!pdf) return;
    const text = await extractPdfText(pdf);
    expect(text).toMatch(/1800 reais/);
    expect(text).toMatch(/Page 2/);
  });

  it("OCRs a photographed document with bundled language data", async () => {
    const img = fixture(process.env.IMG_FIXTURE ?? "/tmp/receipt.png");
    if (!img) return;
    const text = await ocrImage(img, "eng+por", mkdtempSync(join(tmpdir(), "ocr-")));
    expect(text).toMatch(/349/);
  }, 120_000);
});
