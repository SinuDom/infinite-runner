import { Terrain } from './terrain.ts';
/** Fetches and unpacks the baked mountain, reporting progress from 0 to 1. */
export async function loadTerrain(url: string, progress: (k: number) => void): Promise<Terrain> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error('The mountain could not be downloaded.');
  const total = Number(res.headers.get('content-length')) || 900000;
  const parts: Uint8Array[] = []; let got = 0;
  const rd = res.body.getReader();
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; progress(Math.min(0.99, got / total)); }
  let blob = new Blob(parts as BlobPart[]);
  const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  // Some servers unpack gzip on the way, others hand the file over as it is.
  if (head[0] === 0x1f && head[1] === 0x8b) blob = await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).blob();
  progress(1);
  return new Terrain(new Uint8Array(await blob.arrayBuffer()));
}
