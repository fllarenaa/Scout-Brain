import { Directory, File, Paths } from "expo-file-system";
import Storage from "expo-sqlite/kv-store";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { Alert } from "react-native";
import type { ApiClient } from "@scout/api-client";
import type { SyncEngine } from "@scout/sync-engine";

export interface LocalAsset {
  uri: string;
  name: string;
  mimeType: string;
}

/** Uploads a local file; the server extracts text (PDF / OCR / transcription) and creates a synced note. */
export async function uploadAsset(api: ApiClient, engine: SyncEngine | null, asset: LocalAsset, extra: Record<string, string> = {}) {
  const form = new FormData();
  form.append("file", { uri: asset.uri, name: asset.name, type: asset.mimeType } as unknown as Blob);
  for (const [k, v] of Object.entries(extra)) form.append(k, v);
  const res = await api.files.upload(form);
  await engine?.sync();
  return res;
}

export async function pickDocuments(): Promise<LocalAsset[]> {
  const r = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true, type: ["application/pdf", "image/*", "audio/*", "text/*"] });
  if (r.canceled) return [];
  return r.assets.map((a) => ({ uri: a.uri, name: a.name, mimeType: a.mimeType ?? "application/octet-stream" }));
}

/** Opens the camera to photograph a document. The server runs OCR on the photo. */
export async function scanDocument(): Promise<LocalAsset | null> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) {
    Alert.alert("Camera access needed", "Allow camera access in Settings to scan documents.");
    return null;
  }
  const r = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.85, allowsEditing: true });
  if (r.canceled || !r.assets[0]) return null;
  const a = r.assets[0];
  return { uri: a.uri, name: a.fileName ?? `Scan ${new Date().toISOString().slice(0, 16).replace("T", " ")}.jpg`, mimeType: a.mimeType ?? "image/jpeg" };
}

export async function pickPhoto(): Promise<LocalAsset | null> {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.85 });
  if (r.canceled || !r.assets[0]) return null;
  const a = r.assets[0];
  return { uri: a.uri, name: a.fileName ?? "photo.jpg", mimeType: a.mimeType ?? "image/jpeg" };
}

/* ------------------------------------------------------------------ */
/* Offline upload queue: voice notes and scans recorded without a      */
/* connection are kept on the device and uploaded when back online.    */
/* ------------------------------------------------------------------ */


const QUEUE_KEY = "scout.uploadQueue";
type Queued = LocalAsset & { id: string; extra: Record<string, string> };

function readQueue(): Queued[] {
  try {
    return JSON.parse(Storage.getItemSync(QUEUE_KEY) ?? "[]") as Queued[];
  } catch {
    return [];
  }
}

export function pendingUploads(): number {
  return readQueue().length;
}

/** Copies the file into app storage (temp files may be purged) and queues it. */
export function queueUpload(asset: LocalAsset, extra: Record<string, string> = {}): void {
  const dir = new Directory(Paths.document, "pending-uploads");
  if (!dir.exists) dir.create({ intermediates: true });
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const dest = new File(dir, `${id}-${asset.name.replace(/[^\w.-]+/g, "_")}`);
  new File(asset.uri).copy(dest);
  Storage.setItemSync(QUEUE_KEY, JSON.stringify([...readQueue(), { ...asset, uri: dest.uri, id, extra }]));
}

let draining = false;
/** Uploads queued files. Stops at the first network failure and retries next time. */
export async function drainUploads(api: ApiClient, engine: SyncEngine | null): Promise<number> {
  if (draining) return 0;
  draining = true;
  let done = 0;
  try {
    for (const item of readQueue()) {
      try {
        await uploadAsset(api, engine, item, item.extra);
      } catch (e) {
        if ((e as Error).name === "NetworkError") break;
        // Non-network failure (e.g. unsupported file): drop it so the queue can't get stuck.
      }
      Storage.setItemSync(QUEUE_KEY, JSON.stringify(readQueue().filter((q) => q.id !== item.id)));
      try {
        const f = new File(item.uri);
        if (f.exists) f.delete();
      } catch {
        /* ignore */
      }
      done++;
    }
  } finally {
    draining = false;
  }
  return done;
}
