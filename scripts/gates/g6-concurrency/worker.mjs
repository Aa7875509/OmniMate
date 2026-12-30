import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { getLlama, LlamaChatSession } from '../node_modules/node-llama-cpp/dist/index.js';

const require = createRequire(import.meta.url);
const sherpa = require('../node_modules/sherpa-onnx-node');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../../..');
const MODEL_DIR = path.join(ROOT, 'models/gate-test');

const TURN_OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    text: { type: 'string' },
    emotion: { enum: ['neutral', 'happy', 'shy', 'relaxed', 'thinking', 'sad', 'pout', 'surprised', 'sleepy', 'proud'] },
    intensity: { type: 'number' },
    motion: { enum: ['none', 'idle_look_curious', 'greet_wave', 'nod_agree', 'happy_hop', 'think_tilt', 'shy_fidget', 'pout_down', 'sleepy_yawn'] },
    gaze: { enum: ['camera', 'slightly_left', 'slightly_right'] },
  },
  required: ['text', 'emotion', 'intensity', 'motion', 'gaze'],
  additionalProperties: false,
};

const SYSTEM_PROMPT = `你是「小糯米」，住在电脑里的软萌二次元小女孩（AI 养成女儿），称呼用户「爸爸」。回复不超过50字，温暖可爱，严格输出JSON。/no_think`;

const post = (msg) => {
  if (process.parentPort) process.parentPort.postMessage(msg);
};

async function initModels(lightMode = false) {
  const t0 = performance.now();
  // 1. Silero VAD
  const vad = new sherpa.Vad(
    {
      sileroVad: {
        model: path.join(MODEL_DIR, 'silero_vad.onnx'),
        threshold: 0.5,
        minSilenceDuration: 0.3,
        minSpeechDuration: 0.2,
        windowSize: 512,
      },
      sampleRate: 16000,
      numThreads: 2,
      provider: 'cpu',
      debug: false,
    },
    30
  );

  // 2. SenseVoiceSmall int8 ASR
  const svDir = path.join(MODEL_DIR, 'sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2025-09-09');
  const asr = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      senseVoice: {
        model: path.join(svDir, 'model.int8.onnx'),
        language: 'zh',
        useInverseTextNormalization: 1,
      },
      tokens: path.join(svDir, 'tokens.txt'),
      numThreads: 4,
      provider: 'cpu',
      debug: 0,
    },
  });

  // 3. TTS (MeloTTS for ultra-low latency or Kokoro)
  const meloDir = path.join(MODEL_DIR, 'vits-melo-tts-zh_en');
  const tts = new sherpa.OfflineTts({
    model: {
      vits: {
        model: path.join(meloDir, 'model.onnx'),
        lexicon: path.join(meloDir, 'lexicon.txt'),
        tokens: path.join(meloDir, 'tokens.txt'),
        dictDir: path.join(meloDir, 'dict'),
      },
      numThreads: 4,
      debug: 0,
      provider: 'cpu',
    },
    maxNumSentences: 1,
  });

  let llama = null;
  let model = null;
  let context = null;
  let grammar = null;
  let session = null;

  if (!lightMode) {
    // 4. Qwen3-4B Q4_K_M LLM
    llama = await getLlama();
    model = await llama.loadModel({ modelPath: path.join(MODEL_DIR, 'Qwen3-4B-Q4_K_M.gguf') });
    context = await model.createContext({ contextSize: 2048 });
    grammar = await llama.createGrammarForJsonSchema(TURN_OUTPUT_SCHEMA);
    session = new LlamaChatSession({
      contextSequence: context.getSequence(),
      systemPrompt: SYSTEM_PROMPT,
    });
  }

  return {
    vad,
    asr,
    tts,
    session,
    grammar,
    loadMs: Number((performance.now() - t0).toFixed(1)),
    rssMB: Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1)),
  };
}

function readWavPcm16(wavPath) {
  const buf = fs.readFileSync(wavPath);
  const sampleRate = buf.readUInt32LE(24);
  // Find 'data' chunk
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (id === 'data') {
      const count = Math.floor(size / 2);
      const samples = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        samples[i] = buf.readInt16LE(offset + 8 + i * 2) / 32768.0;
      }
      return { sampleRate, samples };
    }
    offset += 8 + size;
  }
  throw new Error('No data chunk in wav');
}

function splitFirstSentence(text) {
  const m = text.match(/^[^。！？!?\n]{4,}[。！？!?\n]?/);
  return m ? m[0] : text.slice(0, 24);
}

async function main() {
  const lightMode = process.argv.includes('--light');
  const ctx = await initModels(lightMode);
  post({ type: 'ready', loadMs: ctx.loadMs, rssMB: ctx.rssMB, pid: process.pid, lightMode });

  if (process.parentPort) {
    process.parentPort.on('message', async (e) => {
      const msg = e.data;
      if (msg.type === 'run-turn') {
        try {
          const tTurn0 = performance.now();
          // Step 1: Read real Chinese wav & run VAD + ASR
          const wavPath = path.join(
            MODEL_DIR,
            'sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2025-09-09/test_wavs/zh.wav'
          );
          const wave = readWavPcm16(wavPath);

          const tVad0 = performance.now();
          ctx.vad.reset();
          for (let off = 0; off + 512 <= wave.samples.length; off += 512) {
            ctx.vad.acceptWaveform(wave.samples.subarray(off, off + 512));
          }
          ctx.vad.flush();
          while (!ctx.vad.isEmpty()) ctx.vad.pop();
          const vadMs = performance.now() - tVad0;

          const tAsr0 = performance.now();
          const stream = ctx.asr.createStream();
          stream.acceptWaveform({ sampleRate: wave.sampleRate, samples: wave.samples });
          ctx.asr.decode(stream);
          const asrRes = ctx.asr.getResult(stream);
          const asrMs = performance.now() - tAsr0;

          // Step 2 & 3: Streaming LLM -> trigger first-sentence TTS immediately upon first sentence punctuation (PRD §4.4)
          const tLlm0 = performance.now();
          const prompt = msg.prompt || asrRes.text || '今天好累呀，小糯米陪我聊聊天吧';
          let acc = '';
          let firstSentence = null;
          let firstSentenceReadyAt = null;
          let ttsMs = null;
          let audioSec = null;

          const raw = await ctx.session.prompt(prompt, {
            grammar: ctx.grammar,
            maxTokens: 120,
            temperature: 0.7,
            onTextChunk: (chunk) => {
              acc += chunk;
              if (!firstSentence) {
                const m = acc.match(/"text"\s*:\s*"([^"]{4,}?[。！？!?，,])/) || acc.match(/"text"\s*:\s*"([^"]+)"/);
                if (m) {
                  firstSentence = m[1];
                  firstSentenceReadyAt = performance.now() - tLlm0;
                  const tTts0 = performance.now();
                  const audio = ctx.tts.generate({ text: firstSentence, sid: 0, speed: 1.1, enableExternalBuffer: false });
                  ttsMs = performance.now() - tTts0;
                  audioSec = Number((audio.samples.length / audio.sampleRate).toFixed(2));
                }
              }
            },
          });
          const llmMs = performance.now() - tLlm0;
          const parsed = JSON.parse(raw);

          if (!firstSentence) {
            firstSentence = splitFirstSentence(parsed.text);
            firstSentenceReadyAt = llmMs;
            const tTts0 = performance.now();
            const audio = ctx.tts.generate({ text: firstSentence, sid: 0, speed: 1.1, enableExternalBuffer: false });
            ttsMs = performance.now() - tTts0;
            audioSec = Number((audio.samples.length / audio.sampleRate).toFixed(2));
          }

          const e2eMs = asrMs + firstSentenceReadyAt + ttsMs;
          post({
            type: 'turn-done',
            turnId: msg.turnId,
            vadMs: Number(vadMs.toFixed(1)),
            asrMs: Number(asrMs.toFixed(1)),
            llmFirstSentenceMs: Number(firstSentenceReadyAt.toFixed(1)),
            llmTotalMs: Number(llmMs.toFixed(1)),
            ttsMs: Number(ttsMs.toFixed(1)),
            e2eMs: Number(e2eMs.toFixed(1)),
            totalMs: Number((performance.now() - tTurn0).toFixed(1)),
            firstSentence,
            audioSec,
            workerRssMB: Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1)),
          });
        } catch (err) {
          post({ type: 'turn-error', turnId: msg.turnId, error: String(err && err.stack ? err.stack : err) });
        }
      }
    });
  }
}

main().catch((err) => {
  post({ type: 'fatal', error: String(err && err.stack ? err.stack : err) });
  process.exit(1);
});
