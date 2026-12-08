import { ProviderError } from "./stream";

export interface TranscriptionConfig {
  /** OpenAI-compatible endpoint base, e.g. a local faster-whisper / whisper.cpp server (http://localhost:8000/v1). */
  whisperUrl?: string;
  whisperApiKey?: string;
  whisperModel?: string;
  /** Gemini can transcribe audio when a key is configured. */
  geminiApiKey?: string;
  geminiModel?: string;
  fetch?: typeof fetch;
}

export function transcriptionAvailable(cfg: TranscriptionConfig): boolean {
  return !!(cfg.whisperUrl || cfg.geminiApiKey);
}

/** Transcribes audio with the first available backend: local/OpenAI-compatible Whisper, then Gemini. */
export async function transcribe(
  cfg: TranscriptionConfig,
  audio: { bytes: Uint8Array; filename: string; mimeType: string; language?: string },
): Promise<{ text: string; provider: string }> {
  const f = cfg.fetch ?? fetch;
  if (cfg.whisperUrl) {
    const form = new FormData();
    form.append("file", new Blob([audio.bytes as BlobPart], { type: audio.mimeType }), audio.filename);
    form.append("model", cfg.whisperModel ?? "whisper-1");
    if (audio.language) form.append("language", audio.language);
    const res = await f(`${cfg.whisperUrl.replace(/\/+$/, "")}/audio/transcriptions`, {
      method: "POST",
      headers: cfg.whisperApiKey ? { authorization: `Bearer ${cfg.whisperApiKey}` } : {},
      body: form,
    });
    if (!res.ok) throw new ProviderError(`Whisper returned ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const j = (await res.json()) as { text?: string };
    return { text: (j.text ?? "").trim(), provider: "whisper" };
  }
  if (cfg.geminiApiKey) {
    const model = cfg.geminiModel ?? "gemini-2.5-flash";
    let b64 = "";
    const chunk = 0x8000;
    for (let i = 0; i < audio.bytes.length; i += chunk) b64 += String.fromCharCode(...audio.bytes.subarray(i, i + chunk));
    const res = await f(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": cfg.geminiApiKey },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              { text: "Transcribe this audio verbatim. Return only the transcript text, in the spoken language." },
              { inlineData: { mimeType: audio.mimeType, data: btoa(b64) } },
            ],
          },
        ],
      }),
    });
    if (!res.ok) throw new ProviderError(`Gemini transcription returned ${res.status}`);
    const j = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    return { text: (j.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "").trim(), provider: "gemini" };
  }
  throw new ProviderError("No transcription service configured. Set WHISPER_URL (free, self-hosted) or GEMINI_API_KEY.");
}
