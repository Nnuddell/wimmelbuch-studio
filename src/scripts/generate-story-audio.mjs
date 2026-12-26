import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { discoverBooks } from './discover-books.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');

export const INTRO_COMIC_VOICE_LINES = [
  {
    id: 'monday',
    audio: 'src/web/assets/intro/voice-1.mp3',
    voice: 'de-DE-ConradNeural',
    rate: '-6%',
    pitch: '-10Hz',
    text: 'Montag, acht Uhr eins. Aktenberge, Dauerregen, Wartemarke viertausendsiebenhundertzwölf. Reicht jetzt.'
  },
  {
    id: 'bathrobe',
    audio: 'src/web/assets/intro/voice-2.mp3',
    voice: 'de-DE-ConradNeural',
    rate: '-6%',
    pitch: '-10Hz',
    text: 'Krawatte ab, Bademantel an. Kaffee, Alukoffer und die brummende gelbe Thermoskanne – mehr braucht kein Mensch.'
  },
  {
    id: 'pigeon',
    audio: 'src/web/assets/intro/voice-3.mp3',
    voice: 'de-DE-ConradNeural',
    rate: '-6%',
    pitch: '-10Hz',
    text: 'Vor der Haustür landet Taube siebenundvierzig. Sonnenbrille auf, Blick sagt alles – wir sind im Geschäft.'
  },
  {
    id: 'portal',
    audio: 'src/web/assets/intro/voice-4.mp3',
    voice: 'de-DE-ConradNeural',
    rate: '-6%',
    pitch: '-10Hz',
    text: 'Und dann reißt dieser Zeitriss auf. Na wunderbar – auf durch alle Epochen. Fangen wir erstmal im Treppenhaus an.'
  }
];

function parseArgs(argv) {
  const args = { book: '', scene: '', introOnly: false, force: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--book' && argv[i + 1]) {
      args.book = argv[++i];
    } else if (argv[i] === '--scene' && argv[i + 1]) {
      args.scene = argv[++i];
    } else if (argv[i] === '--intro-only') {
      args.introOnly = true;
    } else if (argv[i] === '--force') {
      args.force = true;
    }
  }
  return args;
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function lineHash(job) {
  return createHash('sha256')
    .update(JSON.stringify({ voice: job.voice, rate: job.rate, pitch: job.pitch, text: job.text }))
    .digest('hex')
    .slice(0, 12);
}

async function synthesizeToMp3(job) {
  const tts = new MsEdgeTTS();
  try {
    await tts.setMetadata(job.voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const prosody = {};
    if (job.rate) prosody.rate = job.rate;
    if (job.pitch) prosody.pitch = job.pitch;
    const safeText = escapeXml(job.text);
    const { audioStream } = tts.toStream(safeText, prosody);
    const chunks = [];
    for await (const chunk of audioStream) {
      chunks.push(chunk);
    }
    const buf = Buffer.concat(chunks);
    if (buf.length <= 1024) {
      throw new Error(`Audio-Stream zu klein (${buf.length} Bytes) für ${job.label}`);
    }
    await fs.mkdir(path.dirname(job.absOut), { recursive: true });
    await fs.writeFile(job.absOut, buf);
    return buf.length;
  } finally {
    try {
      tts.close?.();
    } catch {
      // ignore close errors
    }
  }
}

async function synthesizeWithRetry(job, maxAttempts = 3) {
  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await synthesizeToMp3(job);
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts) {
        console.warn(`  Retry ${attempt}/${maxAttempts - 1} für ${job.label}: ${err.message}`);
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
  }
  throw lastErr;
}

async function collectJobs(args) {
  const jobs = [];

  if (!args.book && !args.scene) {
    for (const line of INTRO_COMIC_VOICE_LINES) {
      jobs.push({
        label: `intro-comic/${line.id}`,
        voice: line.voice,
        rate: line.rate || '0%',
        pitch: line.pitch || '0Hz',
        text: line.text,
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
        const line = lines[i];
        if (!line?.audio || !line?.voice || !line?.text) continue;
        jobs.push({
          label: `${bookEntry.id}/${scene.id}#${i + 1}`,
          voice: line.voice,
          rate: line.rate || '0%',
          pitch: line.pitch || '0Hz',
          text: line.text,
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

  let generated = 0;
  let skipped = 0;
  let totalBytes = 0;

  for (const job of jobs) {
    let existingSize = 0;
    try {
      const st = await fs.stat(job.absOut);
      existingSize = st.size;
    } catch {
      existingSize = 0;
    }

    if (!args.force && existingSize > 1024) {
      skipped++;
      totalBytes += existingSize;
      console.log(`  [SKIP] ${job.label} (${(existingSize / 1024).toFixed(1)} KB)`);
      continue;
    }

    const bytes = await synthesizeWithRetry(job);
    generated++;
    totalBytes += bytes;
    console.log(`  [OK]   ${job.label} [${lineHash(job)}] (${(bytes / 1024).toFixed(1)} KB)`);
  }

  console.log(`\nFertig: ${generated} erzeugt, ${skipped} übersprungen | Gesamt: ${(totalBytes / 1024 / 1024).toFixed(2)} MB (${jobs.length} Clips)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('generate-story-audio Fehler:', err);
    process.exit(1);
  });
}
