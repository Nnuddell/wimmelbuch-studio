import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ffmpegPath from 'ffmpeg-static';
import { discoverBooks } from './discover-books.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const HASH_CACHE_PATH = path.join(PROJECT_ROOT, 'scratch', 'story-audio-hashes.json');
const DEFAULT_GEMINI_TTS_MODEL = 'gemini-3.8-flash-tts';
const GEMINI_INTERACTIONS_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const MIN_MP3_BYTES = 5120;
const REQUEST_GAP_MS = 3500;
const RETRY_DELAYS_MS = [12000, 22000, 35000, 50000];

export const INTRO_COMIC_VOICE_LINES = [
  {
    id: 'doorstep',
    audio: 'src/web/assets/intro/voice-1.mp3',
    voice: 'de-de-storyteller-8',
    style: 'dry, wryly satisfied, relaxed deadpan German baritone narrator, unhurried',
    text: 'Treppenhaus überlebt, Kehrwoche abgeschüttelt. Kaffee warm, Bademantel sitzt – jetzt noch ein ruhiger Montagmorgen.',
    ttsText: 'Treppenhaus überlebt, Kehrwoche abgeschüttelt. <short pause> Kaffee warm, Bademantel sitzt – <short pause> jetzt noch ein ruhiger Montagmorgen.'
  },
  {
    id: 'thermos_hum',
    audio: 'src/web/assets/intro/voice-2.mp3',
    voice: 'de-de-storyteller-8',
    style: 'dry, conspiratorial, deadpan noir German baritone narrator, calmly amused then mildly wary',
    text: 'Taube 47 landet lässig neben mir. Sonnenbrille sitzt, Blick sagt alles – nur die gelbe Thermoskanne fängt plötzlich verdächtig an zu brummen.',
    ttsText: 'Taube siebenundvierzig landet lässig neben mir. <short pause> Sonnenbrille sitzt, Blick sagt alles – <short pause> nur die gelbe Thermoskanne fängt plötzlich verdächtig an zu brummen.'
  },
  {
    id: 'rift',
    audio: 'src/web/assets/intro/voice-3.mp3',
    voice: 'de-de-storyteller-8',
    style: 'dry, deadpan amused, understated sardonic German baritone narrator',
    text: 'Niemals öffnen, stand drauf. Tja – zu spät. Mitten auf der Straße reißt ein Zeitriss auf und zieht die halbe Welt durcheinander.',
    ttsText: 'Niemals öffnen, stand drauf. <short pause> Tja – zu spät. <short pause> Mitten auf der Straße reißt ein Zeitriss auf und zieht die halbe Welt durcheinander.'
  },
  {
    id: 'step_in',
    audio: 'src/web/assets/intro/voice-4.mp3',
    voice: 'de-de-storyteller-8',
    style: 'dry, resignedly ironic, calm confident deadpan German baritone narrator',
    text: 'Na wunderbar. Noch ein letzter Schluck Kaffee, ein Nicken zu Taube 47 – und ab mitten rein ins Chaos. Akte 01 wartet im Regal.',
    ttsText: 'Na wunderbar. <sigh> Noch ein letzter Schluck Kaffee, ein Nicken zu Taube siebenundvierzig – <short pause> und ab mitten rein ins Chaos. <short pause> Akte eins wartet im Regal.'
  }
];

function parseArgs(argv) {
  const args = { book: '', scene: '', line: 0, introOnly: false, force: false, model: DEFAULT_GEMINI_TTS_MODEL };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--book' && argv[i + 1]) {
      args.book = argv[++i];
    } else if (argv[i] === '--scene' && argv[i + 1]) {
      args.scene = argv[++i];
    } else if (argv[i] === '--line' && argv[i + 1]) {
      args.line = Number(argv[++i]) || 0;
    } else if (argv[i] === '--model' && argv[i + 1]) {
      args.model = argv[++i];
    } else if (argv[i] === '--intro-only') {
      args.introOnly = true;
    } else if (argv[i] === '--force') {
      args.force = true;
    }
  }
  return args;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function jobHash(job) {
  return createHash('sha256')
    .update(JSON.stringify({
      voice: job.voice,
      style: job.style || '',
      ttsText: job.ttsText || job.text
    }))
    .digest('hex')
    .slice(0, 16);
}

async function readGeminiApiKey() {
  const envKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (envKey && envKey !== 'HIER_DEINEN_KEY_EINFUEGEN') return envKey;

  const dotenvPath = path.join(PROJECT_ROOT, '.env');
  try {
    const raw = await fs.readFile(dotenvPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^\s*GEMINI_API_KEY\s*=\s*(.+?)\s*$/);
      if (m) {
        const val = m[1].replace(/^["']|["']$/g, '').trim();
        if (val && val !== 'HIER_DEINEN_KEY_EINFUEGEN') return val;
      }
    }
  } catch {
    // handled below
  }
  throw new Error('Kein gültiger GEMINI_API_KEY in process.env oder .env gefunden.');
}

async function loadHashCache() {
  try {
    const raw = await fs.readFile(HASH_CACHE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function saveHashCache(cache) {
  await fs.mkdir(path.dirname(HASH_CACHE_PATH), { recursive: true });
  await fs.writeFile(HASH_CACHE_PATH, `${JSON.stringify(cache, null, 2)}\n`, 'utf8');
}

function encodeWavToMp3(wavBuffer, absOut) {
  if (!ffmpegPath) {
    throw new Error('ffmpeg-static Binary-Pfad fehlt.');
  }
  return new Promise((resolve, reject) => {
    const args = [
      '-hide_banner',
      '-loglevel', 'error',
      '-y',
      '-f', 'wav',
      '-i', 'pipe:0',
      '-af', 'highpass=f=65,loudnorm=I=-16:TP=-1.5:LRA=11',
      '-codec:a', 'libmp3lame',
      '-b:a', '96k',
      '-ar', '24000',
      '-ac', '1',
      absOut
    ];
    const proc = spawn(ffmpegPath, args, { stdio: ['pipe', 'ignore', 'pipe'] });
    const stderrChunks = [];
    proc.stderr.on('data', (chunk) => stderrChunks.push(chunk));
    proc.on('error', (err) => reject(new Error(`ffmpeg Startfehler: ${err.message}`)));
    proc.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        const msg = Buffer.concat(stderrChunks).toString('utf8').trim();
        reject(new Error(`ffmpeg Exit ${code}: ${msg || 'unbekannter Fehler'}`));
      }
    });
    proc.stdin.on('error', () => {
      // ignore EPIPE if ffmpeg exits early; close handler reports the real error
    });
    proc.stdin.end(wavBuffer);
  });
}

async function requestGeminiWav(apiKey, job, modelName) {
  const annotation = { type: 'speech_metadata' };
  if (job.style) annotation.style = job.style;

  const payload = {
    model: modelName,
    store: false,
    input: [
      {
        type: 'user_input',
        content: [
          {
            type: 'text',
            text: job.ttsText || job.text,
            annotations: [annotation]
          }
        ]
      }
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [{ voice: job.voice }]
    }
  };

  let lastErr = null;
  const maxAttempts = RETRY_DELAYS_MS.length + 1;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(GEMINI_INTERACTIONS_URL, {
        method: 'POST',
        headers: {
          'x-goog-api-key': apiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });

      if (res.status === 429 || res.status === 500 || res.status === 503) {
        const errBodyText = await res.text();
        if (res.status === 429 && /per day|daily/i.test(errBodyText)) {
          throw new Error(`Tageslimit erreicht (HTTP 429) für ${modelName} bei ${job.label}: ${errBodyText.slice(0, 360)}`);
        }
        if (attempt < maxAttempts) {
          const waitMs = RETRY_DELAYS_MS[attempt - 1];
          console.warn(`  [RETRY ${attempt}/${maxAttempts - 1}] ${job.label}: HTTP ${res.status}, warte ${waitMs / 1000}s...`);
          await sleep(waitMs);
          continue;
        }
        throw new Error(`HTTP ${res.status} für ${job.label}: ${errBodyText.slice(0, 360)}`);
      }

      const bodyText = await res.text();
      let data = null;
      try {
        data = JSON.parse(bodyText);
      } catch {
        throw new Error(`HTTP ${res.status} (kein JSON) für ${job.label}: ${bodyText.slice(0, 240)}`);
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} für ${job.label}: ${JSON.stringify(data).slice(0, 360)}`);
      }

      const audioBlocks = (data.steps || [])
        .filter((s) => s.type === 'model_output')
        .flatMap((s) => s.content || [])
        .filter((c) => c.type === 'audio');
      const b64 = audioBlocks.at(-1)?.data;
      if (!b64) {
        throw new Error(`Kein Audio-Block in Gemini-Antwort für ${job.label}.`);
      }

      const wav = Buffer.from(b64, 'base64');
      if (wav.subarray(0, 4).toString('ascii') !== 'RIFF' || wav.length <= 20000) {
        throw new Error(`Ungültiges WAV für ${job.label} (${wav.length} Bytes).`);
      }
      return wav;
    } catch (err) {
      lastErr = err;
      const retryable = /fetch failed|ECONNRESET|ETIMEDOUT|socket/i.test(err.message);
      if (retryable && attempt < maxAttempts) {
        const waitMs = RETRY_DELAYS_MS[attempt - 1];
        console.warn(`  [NET-RETRY ${attempt}/${maxAttempts - 1}] ${job.label}: ${err.message}, warte ${waitMs / 1000}s...`);
        await sleep(waitMs);
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

async function synthesizeToMp3(apiKey, job, modelName) {
  const wav = await requestGeminiWav(apiKey, job, modelName);
  await fs.mkdir(path.dirname(job.absOut), { recursive: true });
  await encodeWavToMp3(wav, job.absOut);
  const st = await fs.stat(job.absOut);
  if (st.size <= MIN_MP3_BYTES) {
    throw new Error(`MP3 zu klein (${st.size} Bytes) für ${job.label}`);
  }
  return st.size;
}

async function collectJobs(args) {
  const jobs = [];

  if (!args.book && !args.scene) {
    for (let i = 0; i < INTRO_COMIC_VOICE_LINES.length; i++) {
      const line = INTRO_COMIC_VOICE_LINES[i];
      if (args.line && i + 1 !== args.line) continue;
      jobs.push({
        label: `intro-comic/${line.id}`,
        voice: line.voice,
        style: line.style || '',
        text: line.text,
        ttsText: line.ttsText || line.text,
        absOut: path.join(PROJECT_ROOT, line.audio)
      });
    }
  }

  if (args.introOnly) return jobs;

  const books = await discoverBooks(PROJECT_ROOT);
  for (const bookEntry of books) {
    if (args.book && bookEntry.id !== args.book) continue;
    for (const scene of bookEntry.config.scenes || []) {
      if (args.scene && scene.id !== args.scene) continue;
      const lines = scene.storyIntro?.lines;
      if (!Array.isArray(lines)) continue;
      for (let i = 0; i < lines.length; i++) {
        if (args.line && i + 1 !== args.line) continue;
        const line = lines[i];
        if (!line?.audio || !line?.voice || !line?.text) continue;
        jobs.push({
          label: `${bookEntry.id}/${scene.id}#${i + 1}`,
          voice: line.voice,
          style: line.style || '',
          text: line.text,
          ttsText: line.ttsText || line.text,
          absOut: path.join(bookEntry.dir, line.audio)
        });
      }
    }
  }
  return jobs;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const jobs = await collectJobs(args);
  if (!jobs.length) {
    console.log('Keine Audio-Jobs gefunden.');
    return;
  }

  const apiKey = await readGeminiApiKey();
  const cache = await loadHashCache();

  let generated = 0;
  let skipped = 0;
  let totalBytes = 0;

  for (let i = 0; i < jobs.length; i++) {
    const job = jobs[i];
    const hash = jobHash(job);
    let existingSize = 0;
    try {
      const st = await fs.stat(job.absOut);
      existingSize = st.size;
    } catch {
      existingSize = 0;
    }

    if (!args.force && existingSize > MIN_MP3_BYTES && cache[job.label] === hash) {
      skipped++;
      totalBytes += existingSize;
      console.log(`  [SKIP] ${job.label} (${(existingSize / 1024).toFixed(1)} KB)`);
      continue;
    }

    const bytes = await synthesizeToMp3(apiKey, job, args.model);
    cache[job.label] = hash;
    await saveHashCache(cache);
    generated++;
    totalBytes += bytes;
    console.log(`  [OK]   ${job.label} | ${args.model} | ${job.voice} | [${hash.slice(0, 8)}] (${(bytes / 1024).toFixed(1)} KB)`);

    if (i < jobs.length - 1) {
      await sleep(REQUEST_GAP_MS);
    }
  }

  console.log(`\nFertig: ${generated} erzeugt, ${skipped} übersprungen | Gesamt: ${(totalBytes / 1024 / 1024).toFixed(2)} MB (${jobs.length} Clips)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('generate-story-audio Fehler:', err.message);
    process.exit(1);
  });
}
