const encoder = new TextEncoder();

function hasLeadingZeroBits(bytes: Uint8Array, requiredBits: number): boolean {
  if (!Number.isInteger(requiredBits) || requiredBits < 0) return false;
  if (requiredBits === 0) return true;
  const fullBytes = Math.floor(requiredBits / 8);
  const remainingBits = requiredBits % 8;
  if (bytes.length < fullBytes + (remainingBits > 0 ? 1 : 0)) {
    return false;
  }

  for (let i = 0; i < fullBytes; i += 1) {
    if (bytes[i] !== 0) return false;
  }

  if (remainingBits > 0) {
    const mask = (0xff << (8 - remainingBits)) & 0xff;
    if ((bytes[fullBytes] & mask) !== 0) return false;
  }

  return true;
}

const workerPostMessage = (
  payload: { ok: true; counter: number } | { ok: false; error: string }
) => {
  (self as unknown as { postMessage: (data: unknown) => void }).postMessage(payload);
};

self.addEventListener(
  'message',
  async (event: MessageEvent<{ challengeId?: string; nonce?: string; difficulty?: number }>) => {
    try {
      const challengeId = typeof event.data?.challengeId === 'string' ? event.data.challengeId : '';
      const nonce = typeof event.data?.nonce === 'string' ? event.data.nonce : '';
      const difficulty = Number(event.data?.difficulty ?? 16);

      if (!challengeId || !nonce || !Number.isInteger(difficulty) || difficulty < 1 || difficulty > 28) {
        workerPostMessage({ ok: false, error: 'INVALID_POW_INPUT' });
        return;
      }

      const BATCH_SIZE = 128;
      let counter = 0;

      while (true) {
        const batch: Array<Promise<ArrayBuffer>> = [];
        for (let i = 0; i < BATCH_SIZE; i += 1) {
          batch.push(
            crypto.subtle.digest(
              'SHA-256',
              encoder.encode(`${challengeId}:${nonce}:${counter + i}`)
            )
          );
        }

        const digests = await Promise.all(batch);
        for (let i = 0; i < digests.length; i += 1) {
          if (hasLeadingZeroBits(new Uint8Array(digests[i]), difficulty)) {
            workerPostMessage({ ok: true, counter: counter + i });
            return;
          }
        }

        counter += BATCH_SIZE;
      }
    } catch (err) {
      workerPostMessage({
        ok: false,
        error: err instanceof Error ? err.message : 'POW_ERROR',
      });
    }
  }
);
