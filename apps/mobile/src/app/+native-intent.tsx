/** Share-intent deep links (scoutbrain://dataUrl=…) are handled by ShareHandler; land on Home. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  return path.includes("dataUrl=") ? "/" : path;
}
