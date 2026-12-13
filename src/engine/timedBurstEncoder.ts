export class TimedBurstCancelledError extends Error {
  constructor(message = 'Video generation cancelled') {
    super(message);
    this.name = 'TimedBurstCancelledError';
  }
}

export interface EncodedSampleChunk {
  data: Uint8Array;
  isKey: boolean;
  durationTicks: number;
}

export interface Mp4MuxInput {
  width: number;
  height: number;
  fps: number;
  avcDecoderConfigDescription?: Uint8Array | null;
  chunks: EncodedSampleChunk[];
}

export interface TimedBurstVideoResult {
  blob: Blob;
  mimeType: string;
  extension: 'mp4' | 'webm';
  width: number;
  height: number;
  durationSec: number;
  encoderMethod: 'webcodecs-h264-mp4' | 'mediarecorder-mp4' | 'mediarecorder-webm';
}

export interface TimedBurstEncodeProgress {
  processedFrames: number;
  totalFrames: number;
  percent: number;
  estimatedRemainingSec: number | null;
  statusText: string;
}

export function makeEvenDimension(value: number): number {
  const safe = Math.max(16, Math.round(value));
  return safe % 2 === 0 ? safe : safe - 1;
}

export function drawAspectContain(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource & { width: number; height: number },
  targetW: number,
  targetH: number
): void {
  const sw = Math.max(1, source.width);
  const sh = Math.max(1, source.height);
  if (sw === targetW && sh === targetH) {
    ctx.drawImage(source, 0, 0, targetW, targetH);
    return;
  }
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, targetW, targetH);
  const scale = Math.min(targetW / sw, targetH / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  const dx = (targetW - dw) * 0.5;
  const dy = (targetH - dh) * 0.5;
  ctx.drawImage(source, dx, dy, dw, dh);
}

// ---------- Pure-TypeScript ISO-BMFF (MP4) Muxer for H.264 / AVC ----------

function concatUint8Arrays(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.byteLength;
  }
  return out;
}

function asciiBytes(text: string): Uint8Array {
  const arr = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    arr[i] = text.charCodeAt(i) & 0xff;
  }
  return arr;
}

function u16be(v: number): Uint8Array {
  const b = new Uint8Array(2);
  b[0] = (v >>> 8) & 0xff;
  b[1] = v & 0xff;
  return b;
}

function u32be(v: number): Uint8Array {
  const b = new Uint8Array(4);
  b[0] = (v >>> 24) & 0xff;
  b[1] = (v >>> 16) & 0xff;
  b[2] = (v >>> 8) & 0xff;
  b[3] = v & 0xff;
  return b;
}

function u64be(v: number): Uint8Array {
  const hi = Math.floor(v / 0x100000000);
  const lo = v >>> 0;
  return concatUint8Arrays([u32be(hi), u32be(lo)]);
}

function makeBox(type: string, ...payloads: Uint8Array[]): Uint8Array {
  let size = 8;
  for (const p of payloads) size += p.byteLength;
  return concatUint8Arrays([u32be(size), asciiBytes(type), ...payloads]);
}

function makeFullBox(type: string, version: number, flags: number, ...payloads: Uint8Array[]): Uint8Array {
  const header = new Uint8Array(4);
  header[0] = version & 0xff;
  header[1] = (flags >>> 16) & 0xff;
  header[2] = (flags >>> 8) & 0xff;
  header[3] = flags & 0xff;
  return makeBox(type, header, ...payloads);
}

/**
 * Splits Annex-B start-code stream into individual NAL units when WebCodecs
 * supplies Annex-B instead of AVCC length-prefixed samples.
 */
function parseAnnexBNalUnits(bytes: Uint8Array): Uint8Array[] {
  const nalus: Uint8Array[] = [];
  let i = 0;
  let start = -1;
  while (i < bytes.length) {
    const is4 = i + 3 < bytes.length && bytes[i] === 0 && bytes[i + 1] === 0 && bytes[i + 2] === 0 && bytes[i + 3] === 1;
    const is3 = !is4 && i + 2 < bytes.length && bytes[i] === 0 && bytes[i + 1] === 0 && bytes[i + 2] === 1;
    if (is4 || is3) {
      if (start >= 0 && i > start) {
        nalus.push(bytes.subarray(start, i));
      }
      i += is4 ? 4 : 3;
      start = i;
    } else {
      i++;
    }
  }
  if (start >= 0 && start < bytes.length) {
    nalus.push(bytes.subarray(start));
  }
  return nalus;
}

function buildAvcDecoderConfigFromSpsPps(sps: Uint8Array, pps: Uint8Array): Uint8Array {
  const profileIdc = sps.length > 1 ? sps[1] : 0x42;
  const profileCompat = sps.length > 2 ? sps[2] : 0x00;
  const levelIdc = sps.length > 3 ? sps[3] : 0x1f;
  return concatUint8Arrays([
    new Uint8Array([1, profileIdc, profileCompat, levelIdc, 0xff, 0xe1]),
    u16be(sps.byteLength),
    sps,
    new Uint8Array([1]),
    u16be(pps.byteLength),
    pps,
  ]);
}

function normalizeAvcChunksAndConfig(
  chunks: EncodedSampleChunk[],
  description?: Uint8Array | null
): { avcConfig: Uint8Array; normalizedChunks: EncodedSampleChunk[] } {
  if (description && description.byteLength >= 7) {
    return { avcConfig: description, normalizedChunks: chunks };
  }

  let sps: Uint8Array | null = null;
  let pps: Uint8Array | null = null;
  const normalizedChunks: EncodedSampleChunk[] = [];

  for (const ch of chunks) {
    const nalus = parseAnnexBNalUnits(ch.data);
    if (nalus.length === 0) {
      normalizedChunks.push(ch);
      continue;
    }
    const prefixed: Uint8Array[] = [];
    for (const nalu of nalus) {
      const naluType = nalu[0] & 0x1f;
      if (naluType === 7 && !sps) sps = nalu;
      else if (naluType === 8 && !pps) pps = nalu;
      prefixed.push(u32be(nalu.byteLength), nalu);
    }
    normalizedChunks.push({
      ...ch,
      data: concatUint8Arrays(prefixed),
    });
  }

  const avcConfig =
    sps && pps
      ? buildAvcDecoderConfigFromSpsPps(sps, pps)
      : new Uint8Array([1, 0x42, 0x00, 0x1f, 0xff, 0xe0, 0x00]);
  return { avcConfig, normalizedChunks };
}

export function muxAvcToMp4(input: Mp4MuxInput): Uint8Array {
  const { width, height, fps } = input;
  const { avcConfig, normalizedChunks } = normalizeAvcChunksAndConfig(
    input.chunks,
    input.avcDecoderConfigDescription
  );

  const movieTimescale = 1000;
  const mediaTimescale = Math.max(1, Math.round(fps)) * 1000;
  const defaultSampleDurationTicks = 1000;

  let totalMediaTicks = 0;
  for (const c of normalizedChunks) {
    totalMediaTicks += Math.max(1, c.durationTicks || defaultSampleDurationTicks);
  }
  const totalMovieTicks = Math.max(1, Math.round((totalMediaTicks / mediaTimescale) * movieTimescale));

  const ftyp = makeBox(
    'ftyp',
    asciiBytes('isom'),
    u32be(512),
    asciiBytes('isom'),
    asciiBytes('iso2'),
    asciiBytes('avc1'),
    asciiBytes('mp41')
  );

  // Build mdat payload
  let mdatDataSize = 0;
  for (const c of normalizedChunks) mdatDataSize += c.data.byteLength;
  const mdatHeaderSize = 8;
  const mdatOffsetInFile = ftyp.byteLength;
  const firstSampleOffset = mdatOffsetInFile + mdatHeaderSize;

  const chunkOffsets: number[] = [];
  const sampleSizes: number[] = [];
  const syncSamples: number[] = [];
  const sttsEntries: Array<{ count: number; delta: number }> = [];

  let cursorOffset = firstSampleOffset;
  for (let i = 0; i < normalizedChunks.length; i++) {
    const ch = normalizedChunks[i];
    chunkOffsets.push(cursorOffset);
    sampleSizes.push(ch.data.byteLength);
    cursorOffset += ch.data.byteLength;
    if (ch.isKey) syncSamples.push(i + 1);

    const delta = Math.max(1, ch.durationTicks || defaultSampleDurationTicks);
    const last = sttsEntries[sttsEntries.length - 1];
    if (last && last.delta === delta) {
      last.count += 1;
    } else {
      sttsEntries.push({ count: 1, delta });
    }
  }

  const mvhdMatrix = concatUint8Arrays([
    u32be(0x00010000), u32be(0), u32be(0),
    u32be(0), u32be(0x00010000), u32be(0),
    u32be(0), u32be(0), u32be(0x40000000),
  ]);

  const mvhd = makeFullBox(
    'mvhd',
    0,
    0,
    u32be(0), // creation_time
    u32be(0), // modification_time
    u32be(movieTimescale),
    u32be(totalMovieTicks),
    u32be(0x00010000), // rate 1.0
    u16be(0x0100), // volume 1.0
    u16be(0), // reserved
    u32be(0), u32be(0), // reserved
    mvhdMatrix,
    new Uint8Array(24), // pre_defined
    u32be(2) // next_track_ID
  );

  const tkhd = makeFullBox(
    'tkhd',
    0,
    0x000003, // enabled + in_movie
    u32be(0),
    u32be(0),
    u32be(1), // track_ID
    u32be(0),
    u32be(totalMovieTicks),
    u32be(0), u32be(0),
    u16be(0), // layer
    u16be(0), // alternate_group
    u16be(0), // volume 0 for video
    u16be(0),
    mvhdMatrix,
    u32be(width << 16),
    u32be(height << 16)
  );

  const mdhd = makeFullBox(
    'mdhd',
    0,
    0,
    u32be(0),
    u32be(0),
    u32be(mediaTimescale),
    u32be(totalMediaTicks),
    u16be(0x55c4), // und
    u16be(0)
  );

  const hdlr = makeFullBox(
    'hdlr',
    0,
    0,
    u32be(0),
    asciiBytes('vide'),
    u32be(0), u32be(0), u32be(0),
    asciiBytes('Kamira VideoHandler\0')
  );

  const vmhd = makeFullBox('vmhd', 0, 1, u16be(0), u16be(0), u16be(0), u16be(0));
  const urlBox = makeFullBox('url ', 0, 1);
  const dref = makeFullBox('dref', 0, 0, u32be(1), urlBox);
  const dinf = makeBox('dinf', dref);

  const compressorName = new Uint8Array(32);
  const label = 'Kamira TimedBurst AVC';
  compressorName[0] = Math.min(31, label.length);
  for (let i = 0; i < compressorName[0]; i++) {
    compressorName[i + 1] = label.charCodeAt(i);
  }

  const avcCBox = makeBox('avcC', avcConfig);
  const avc1Box = makeBox(
    'avc1',
    new Uint8Array(6), // reserved
    u16be(1), // data_reference_index
    u16be(0), u16be(0),
    u32be(0), u32be(0), u32be(0),
    u16be(width),
    u16be(height),
    u32be(0x00480000), // 72 dpi
    u32be(0x00480000), // 72 dpi
    u32be(0),
    u16be(1), // frame_count
    compressorName,
    u16be(0x0018), // depth 24
    u16be(0xffff), // pre_defined -1
    avcCBox
  );

  const stsd = makeFullBox('stsd', 0, 0, u32be(1), avc1Box);

  const sttsParts: Uint8Array[] = [u32be(sttsEntries.length)];
  for (const e of sttsEntries) {
    sttsParts.push(u32be(e.count), u32be(e.delta));
  }
  const stts = makeFullBox('stts', 0, 0, ...sttsParts);

  const stssParts: Uint8Array[] = [u32be(syncSamples.length)];
  for (const idx of syncSamples) stssParts.push(u32be(idx));
  const stss = syncSamples.length > 0 ? makeFullBox('stss', 0, 0, ...stssParts) : null;

  // 1 sample per chunk simplifies chunk offset alignment & stays compact for <= 600 frames
  const stsc = makeFullBox('stsc', 0, 0, u32be(1), u32be(1), u32be(1), u32be(1));

  const stszParts: Uint8Array[] = [u32be(0), u32be(sampleSizes.length)];
  for (const sz of sampleSizes) stszParts.push(u32be(sz));
  const stsz = makeFullBox('stsz', 0, 0, ...stszParts);

  const needs64 = cursorOffset > 0xffffffff;
  const stcoParts: Uint8Array[] = [u32be(chunkOffsets.length)];
  for (const off of chunkOffsets) {
    stcoParts.push(needs64 ? u64be(off) : u32be(off));
  }
  const stco = makeFullBox(needs64 ? 'co64' : 'stco', 0, 0, ...stcoParts);

  const stblChildren = [stsd, stts, ...(stss ? [stss] : []), stsc, stsz, stco];
  const stbl = makeBox('stbl', ...stblChildren);
  const minf = makeBox('minf', vmhd, dinf, stbl);
  const mdia = makeBox('mdia', mdhd, hdlr, minf);
  const trak = makeBox('trak', tkhd, mdia);
  const moov = makeBox('moov', mvhd, trak);

  // Assemble final file: ftyp + mdat + moov (mdat offsets remain untouched)
  const totalBytes = ftyp.byteLength + 8 + mdatDataSize + moov.byteLength;
  const out = new Uint8Array(totalBytes);
  let pos = 0;
  out.set(ftyp, pos);
  pos += ftyp.byteLength;

  out.set(u32be(8 + mdatDataSize), pos);
  pos += 4;
  out.set(asciiBytes('mdat'), pos);
  pos += 4;
  for (const ch of normalizedChunks) {
    out.set(ch.data, pos);
    pos += ch.data.byteLength;
  }
  out.set(moov, pos);
  return out;
}

// ---------- Encoder & Verification ----------

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function resolveSupportedH264Config(
  width: number,
  height: number,
  fps: number
): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }
  const bitrate = Math.max(1_500_000, Math.min(12_000_000, Math.round(width * height * fps * 0.14)));
  const candidates = ['avc1.42001f', 'avc1.42E01F', 'avc1.4D001F', 'avc1.640028'];
  for (const codec of candidates) {
    for (const hardwareAcceleration of ['prefer-hardware', 'no-preference'] as const) {
      const cfg: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration,
        avc: { format: 'avc' },
      };
      try {
        const res = await VideoEncoder.isConfigSupported(cfg);
        if (res.supported) return res.config || cfg;
      } catch {
        // try next codec profile
      }
    }
  }
  return null;
}

export async function verifyPlayableVideoBlob(blob: Blob): Promise<{
  ok: boolean;
  width: number;
  height: number;
  durationSec: number;
}> {
  if (!blob || blob.size <= 0) {
    return { ok: false, width: 0, height: 0, durationSec: 0 };
  }
  if (typeof document === 'undefined') {
    return { ok: true, width: 0, height: 0, durationSec: 0 };
  }
  const url = URL.createObjectURL(blob);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';

  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean, width = 0, height = 0, durationSec = 0) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      resolve({ ok, width, height, durationSec });
    };

    const timeout = setTimeout(() => {
      finish(false);
    }, 6000);

    video.onloadedmetadata = () => {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const dur = Number.isFinite(video.duration) ? video.duration : 0;
      finish(vw > 0 && vh > 0, vw, vh, dur);
    };
    video.onerror = () => {
      finish(false);
    };
    video.src = url;
  });
}

async function encodeViaWebCodecsMp4(params: {
  totalFrames: number;
  fps: number;
  width: number;
  height: number;
  encoderConfig: VideoEncoderConfig;
  loadFrameBlob: (index: number) => Promise<Blob>;
  onProgress: (p: TimedBurstEncodeProgress) => void;
  shouldAbort: () => boolean;
}): Promise<TimedBurstVideoResult> {
  const { totalFrames, fps, width, height, encoderConfig, loadFrameBlob, onProgress, shouldAbort } = params;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('Could not initialize video frame compositor canvas.');
  }

  const encodedChunks: EncodedSampleChunk[] = [];
  let avcDescription: Uint8Array | null = null;
  let encoderError: Error | null = null;

  const frameDurationUs = Math.round(1_000_000 / Math.max(1, fps));
  const keyFrameInterval = Math.max(1, fps);

  const encoder = new VideoEncoder({
    output: (chunk, metadata) => {
      if (!avcDescription && metadata?.decoderConfig?.description) {
        const desc = metadata.decoderConfig.description;
        avcDescription =
          desc instanceof ArrayBuffer
            ? new Uint8Array(desc.slice(0))
            : ArrayBuffer.isView(desc)
            ? new Uint8Array(desc.buffer.slice(desc.byteOffset, desc.byteOffset + desc.byteLength))
            : null;
      }
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      encodedChunks.push({
        data,
        isKey: chunk.type === 'key',
        durationTicks: 1000,
      });
    },
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });

  try {
    encoder.configure(encoderConfig);
    const encodeStartedAt = performance.now();

    for (let i = 1; i <= totalFrames; i++) {
      if (shouldAbort()) {
        throw new TimedBurstCancelledError();
      }
      if (encoderError) throw encoderError;

      while (encoder.encodeQueueSize >= 3) {
        if (shouldAbort()) throw new TimedBurstCancelledError();
        if (encoderError) throw encoderError;
        await sleep(8);
      }

      const blob = await loadFrameBlob(i);
      const bitmap = await createImageBitmap(blob);
      try {
        drawAspectContain(ctx, bitmap, width, height);
      } finally {
        bitmap.close();
      }

      const timestampUs = (i - 1) * frameDurationUs;
      const frame = new VideoFrame(canvas, {
        timestamp: timestampUs,
        duration: frameDurationUs,
      });
      try {
        encoder.encode(frame, { keyFrame: (i - 1) % keyFrameInterval === 0 });
      } finally {
        frame.close();
      }

      const elapsedSec = (performance.now() - encodeStartedAt) / 1000;
      const perFrameSec = elapsedSec / i;
      const remainingSec = i < totalFrames ? perFrameSec * (totalFrames - i) : 0;
      onProgress({
        processedFrames: i,
        totalFrames,
        percent: Math.min(95, Math.round((i / totalFrames) * 95)),
        estimatedRemainingSec: i >= 2 ? remainingSec : null,
        statusText: `Encoding frame ${i} of ${totalFrames}...`,
      });
    }

    if (shouldAbort()) throw new TimedBurstCancelledError();
    onProgress({
      processedFrames: totalFrames,
      totalFrames,
      percent: 96,
      estimatedRemainingSec: 0,
      statusText: 'Finalizing MP4 container...',
    });

    await encoder.flush();
    if (encoderError) throw encoderError;
    if (encodedChunks.length === 0) {
      throw new Error('No video frames were produced by hardware encoder.');
    }

    const mp4Bytes = muxAvcToMp4({
      width,
      height,
      fps,
      avcDecoderConfigDescription: avcDescription,
      chunks: encodedChunks,
    });
    const outBlob = new Blob([mp4Bytes as BlobPart], { type: 'video/mp4' });
    return {
      blob: outBlob,
      mimeType: 'video/mp4',
      extension: 'mp4',
      width,
      height,
      durationSec: totalFrames / fps,
      encoderMethod: 'webcodecs-h264-mp4',
    };
  } finally {
    try {
      if (encoder.state !== 'closed') encoder.close();
    } catch {
      // ignore close error
    }
  }
}

async function encodeViaMediaRecorderFallback(params: {
  totalFrames: number;
  fps: number;
  width: number;
  height: number;
  loadFrameBlob: (index: number) => Promise<Blob>;
  onProgress: (p: TimedBurstEncodeProgress) => void;
  shouldAbort: () => boolean;
}): Promise<TimedBurstVideoResult> {
  const { totalFrames, fps, width, height, loadFrameBlob, onProgress, shouldAbort } = params;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx || typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
    throw new Error('This browser does not support client-side video encoding.');
  }

  const mimeCandidates = [
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  const selectedMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';
  const isMp4 = selectedMime.startsWith('video/mp4');

  // Capture stream at 0 FPS when requestFrame is available so every frame gets deterministic duration
  const stream = canvas.captureStream(fps);
  const track = stream.getVideoTracks()[0] as MediaStreamTrack & { requestFrame?: () => void };
  const chunks: Blob[] = [];
  const bitrate = Math.max(2_000_000, Math.min(10_000_000, Math.round(width * height * fps * 0.14)));

  const recorder = new MediaRecorder(stream, {
    mimeType: selectedMime,
    videoBitsPerSecond: bitrate,
  });

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const stopPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: selectedMime }));
    recorder.onerror = () => reject(new Error('MediaRecorder encoding failed.'));
  });

  const frameDelayMs = Math.max(16, Math.round(1000 / Math.max(1, fps)));
  recorder.start(250);
  const startedAt = performance.now();

  try {
    for (let i = 1; i <= totalFrames; i++) {
      if (shouldAbort()) {
        throw new TimedBurstCancelledError();
      }
      const blob = await loadFrameBlob(i);
      const bitmap = await createImageBitmap(blob);
      try {
        drawAspectContain(ctx, bitmap, width, height);
      } finally {
        bitmap.close();
      }
      track?.requestFrame?.();

      const elapsedSec = (performance.now() - startedAt) / 1000;
      const perFrameSec = elapsedSec / i;
      onProgress({
        processedFrames: i,
        totalFrames,
        percent: Math.min(95, Math.round((i / totalFrames) * 95)),
        estimatedRemainingSec: i < totalFrames ? perFrameSec * (totalFrames - i) : 0,
        statusText: `Encoding frame ${i} of ${totalFrames}...`,
      });
      await sleep(frameDelayMs);
    }

    if (shouldAbort()) throw new TimedBurstCancelledError();
    onProgress({
      processedFrames: totalFrames,
      totalFrames,
      percent: 97,
      estimatedRemainingSec: 0,
      statusText: 'Finalizing video file...',
    });

    if (recorder.state !== 'inactive') recorder.stop();
    const finalBlob = await stopPromise;
    return {
      blob: finalBlob,
      mimeType: isMp4 ? 'video/mp4' : 'video/webm',
      extension: isMp4 ? 'mp4' : 'webm',
      width,
      height,
      durationSec: totalFrames / fps,
      encoderMethod: isMp4 ? 'mediarecorder-mp4' : 'mediarecorder-webm',
    };
  } finally {
    try {
      if (recorder.state !== 'inactive') recorder.stop();
    } catch {
      // ignore
    }
    stream.getTracks().forEach((t) => t.stop());
  }
}

export async function encodeTimedBurstFramesToVideo(params: {
  totalFrames: number;
  fps: number;
  loadFrameBlob: (index: number) => Promise<Blob>;
  onProgress: (p: TimedBurstEncodeProgress) => void;
  shouldAbort: () => boolean;
}): Promise<TimedBurstVideoResult> {
  const { totalFrames, fps, loadFrameBlob, onProgress, shouldAbort } = params;
  if (totalFrames < 1) {
    throw new Error('At least 1 captured frame is required to build a video.');
  }

  onProgress({
    processedFrames: 0,
    totalFrames,
    percent: 1,
    estimatedRemainingSec: null,
    statusText: 'Preparing frames for video encoding...',
  });

  // Inspect frame 1 dimensions without decoding everything at once
  const firstBlob = await loadFrameBlob(1);
  const firstBitmap = await createImageBitmap(firstBlob);
  const width = makeEvenDimension(firstBitmap.width);
  const height = makeEvenDimension(firstBitmap.height);
  firstBitmap.close();

  const wcConfig = await resolveSupportedH264Config(width, height, fps);
  let result: TimedBurstVideoResult;

  if (wcConfig) {
    try {
      result = await encodeViaWebCodecsMp4({
        totalFrames,
        fps,
        width,
        height,
        encoderConfig: wcConfig,
        loadFrameBlob,
        onProgress,
        shouldAbort,
      });
    } catch (err) {
      if (err instanceof TimedBurstCancelledError) throw err;
      // Fallback safely if hardware H.264 encoder hits a platform quirk
      result = await encodeViaMediaRecorderFallback({
        totalFrames,
        fps,
        width,
        height,
        loadFrameBlob,
        onProgress,
        shouldAbort,
      });
    }
  } else {
    result = await encodeViaMediaRecorderFallback({
      totalFrames,
      fps,
      width,
      height,
      loadFrameBlob,
      onProgress,
      shouldAbort,
    });
  }

  onProgress({
    processedFrames: totalFrames,
    totalFrames,
    percent: 99,
    estimatedRemainingSec: 0,
    statusText: 'Verifying playable video output...',
  });

  const verification = await verifyPlayableVideoBlob(result.blob);
  if (!verification.ok) {
    throw new Error('Generated video failed playback verification. Temporary frames were kept safely so you can retry.');
  }

  onProgress({
    processedFrames: totalFrames,
    totalFrames,
    percent: 100,
    estimatedRemainingSec: 0,
    statusText: 'Video ready',
  });

  return {
    ...result,
    width: verification.width || result.width,
    height: verification.height || result.height,
  };
}
