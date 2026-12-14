/** Read decoded response bytes with a hard bound, including chunked/gzip bodies. */
export async function readAssetBody(response: Response, maxBytes: number): Promise<Buffer | null> {
  if (!response.ok || Number(response.headers.get("content-length") ?? 0) > maxBytes) {
    await response.body?.cancel();
    return null;
  }
  if (!response.body) return null;

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let bytes = 0;
  let complete = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        complete = true;
        return bytes ? Buffer.concat(chunks, bytes) : null;
      }
      bytes += value.byteLength;
      if (bytes > maxBytes) return null;
      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
    }
  } finally {
    // Rejected bodies must stop downloading rather than occupy an upstream socket.
    if (!complete) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

/** Reserve before awaiting I/O so concurrent writes share the same hard budget. */
export function createCacheWriteBudget(maxBytes: number) {
  let usedBytes = 0;
  return async (bytes: number, write: () => Promise<void>): Promise<boolean> => {
    if (usedBytes + bytes > maxBytes) return false;
    usedBytes += bytes;
    try {
      await write();
      return true;
    } catch (error) {
      usedBytes -= bytes;
      throw error;
    }
  };
}
