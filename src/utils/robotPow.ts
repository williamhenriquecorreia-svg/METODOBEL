const encoder = new TextEncoder();

export function hasLeadingZeroBits(bytes: Uint8Array, requiredBits: number): boolean {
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

export async function solvePowMainThreadAsync(
  challengeId: string,
  nonce: string,
  difficulty: number,
  signal?: AbortSignal
): Promise<number> {
  const BATCH_SIZE = 64;
  let counter = 0;

  while (true) {
    if (signal?.aborted) {
      throw new Error('POW_ABORTED');
    }

    const batchInputs: Array<{ c: number; promise: Promise<ArrayBuffer> }> = [];
    for (let i = 0; i < BATCH_SIZE; i += 1) {
      const c = counter + i;
      batchInputs.push({
        c,
        promise: crypto.subtle.digest(
          'SHA-256',
          encoder.encode(`${challengeId}:${nonce}:${c}`)
        ),
      });
    }

    const digests = await Promise.all(batchInputs.map((item) => item.promise));
    for (let i = 0; i < digests.length; i += 1) {
      if (hasLeadingZeroBits(new Uint8Array(digests[i]), difficulty)) {
        return batchInputs[i].c;
      }
    }

    counter += BATCH_SIZE;
    // Yield cooperatively so the UI stays responsive on mobile devices
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

export async function solveRobotPow(
  challengeId: string,
  nonce: string,
  difficulty: number,
  signal?: AbortSignal
): Promise<number> {
  if (signal?.aborted) {
    throw new Error('POW_ABORTED');
  }

  if (typeof Worker !== 'undefined') {
    try {
      return await new Promise<number>((resolve, reject) => {
        const worker = new Worker(new URL('../workers/robotPow.worker.ts', import.meta.url), {
          type: 'module',
        });

        let settled = false;
        const cleanup = () => {
          signal?.removeEventListener('abort', onAbort);
          worker.terminate();
        };

        const onAbort = () => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new Error('POW_ABORTED'));
        };

        signal?.addEventListener('abort', onAbort, { once: true });

        worker.onmessage = (event: MessageEvent<{ ok: boolean; counter?: number; error?: string }>) => {
          if (settled) return;
          settled = true;
          cleanup();
          if (event.data?.ok && typeof event.data.counter === 'number') {
            resolve(event.data.counter);
          } else {
            reject(new Error(event.data?.error || 'POW_WORKER_FAILED'));
          }
        };

        worker.onerror = () => {
          if (settled) return;
          settled = true;
          cleanup();
          // Fallback transparently to cooperative main-thread async Web Crypto
          solvePowMainThreadAsync(challengeId, nonce, difficulty, signal).then(resolve, reject);
        };

        worker.postMessage({ challengeId, nonce, difficulty });
      });
    } catch {
      return solvePowMainThreadAsync(challengeId, nonce, difficulty, signal);
    }
  }

  return solvePowMainThreadAsync(challengeId, nonce, difficulty, signal);
}
