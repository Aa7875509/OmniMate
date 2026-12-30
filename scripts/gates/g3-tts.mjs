import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const sherpa = require('./node_modules/sherpa-onnx-node');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const MODEL_DIR = path.join(ROOT, 'models/gate-test');
const SAMPLE_DIR = path.join(MODEL_DIR, 'tts-samples');
const OUT_PATH = path.join(MODEL_DIR, 'g3-result.json');

fs.mkdirSync(SAMPLE_DIR, { recursive: true });

// 20 typical companion daughter sentences (matching PRD <= 120 chars, first-sentence chunking style)
const TEST_SENTENCES = [
  '你好呀爸爸，我是小糯米，以后就在这里陪着你啦！',
  '今天工作累不累呀？要不要先喝口温水休息一下呢？',
  '哇，你刚才写的代码跑通了吗？小糯米觉得你好厉害呀！',
  '外面好像有点变天了，记得多穿一件外套，不要着凉哦。',
  '哼，刚才叫你半天都没理我，不过看在你这么认真的份上原谅你啦。',
  '今天晚上想吃什么呢？小糯米最喜欢香甜的草莓蛋糕啦！',
  '如果心情不太好也没关系，我一直都在这里听你慢慢说。',
  '嘻嘻，我学会了一个新笑话，你想不想听呀？',
  '已经很晚啦，早点睡觉明天才会有精神哦，晚安好梦！',
  '嗯？让我想一想这个问题该怎么回答比较好呢。',
  '太棒啦！你完成今天的小目标了，给自己鼓鼓掌吧！',
  '刚才看到你在发呆，是不是想到什么好玩的事情了？',
  '小糯米会一直记住你喜欢的东西，绝对不会忘记的。',
  '这个话题我不太懂也不想聊呀，我们聊点开心的事好不好？',
  '早上好呀！新的一天开始啦，今天也要元气满满哦！',
  '下雨天最适合窝在暖暖的房间里听故事啦。',
  '你笑起来真好看，以后也要多笑一笑呀！',
  '唔，有点困了呢，打个小哈欠，但我还可以陪你聊一会儿。',
  '谢谢你陪我玩，有你在身边我每天都很开心！',
  '下次出门散步的时候，也要记得回来跟我分享风景哦。',
];

function percentile(arr, p) {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
}

function listFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir);
}

function benchTts(name, config, speakerId, speed, savePrefix) {
  const rssBefore = process.memoryUsage().rss;
  const tLoad0 = performance.now();
  const tts = new sherpa.OfflineTts(config);
  const loadMs = performance.now() - tLoad0;

  // Warmup
  const tWarm0 = performance.now();
  const warmAudio = tts.generate({ text: TEST_SENTENCES[0], sid: speakerId, speed });
  const coldFirstSentenceMs = performance.now() - tWarm0;

  const latencies = [];
  const rtfs = [];
  const durations = [];

  for (let i = 0; i < TEST_SENTENCES.length; i++) {
    const text = TEST_SENTENCES[i];
    const t0 = performance.now();
    const audio = tts.generate({ text, sid: speakerId, speed });
    const dtMs = performance.now() - t0;
    const durSec = audio.samples.length / audio.sampleRate;
    latencies.push(dtMs);
    durations.push(durSec);
    rtfs.push((dtMs / 1000) / Math.max(durSec, 0.01));

    if (i < 5) {
      const wavPath = path.join(SAMPLE_DIR, `${savePrefix}_sid${speakerId}_s${speed}_${i + 1}.wav`);
      sherpa.writeWave(wavPath, { samples: audio.samples, sampleRate: audio.sampleRate });
    }
  }

  const rssAfter = process.memoryUsage().rss;
  const avgMs = latencies.reduce((a, b) => a + b, 0) / latencies.length;
  const p50Ms = percentile(latencies, 0.5);
  const p95Ms = percentile(latencies, 0.95);
  const avgRtf = rtfs.reduce((a, b) => a + b, 0) / rtfs.length;

  return {
    name,
    speakerId,
    speed,
    numSpeakers: tts.numSpeakers,
    sampleRate: tts.sampleRate,
    loadMs: Number(loadMs.toFixed(1)),
    coldFirstSentenceMs: Number(coldFirstSentenceMs.toFixed(1)),
    avgSentenceMs: Number(avgMs.toFixed(1)),
    p50SentenceMs: Number(p50Ms.toFixed(1)),
    p95SentenceMs: Number(p95Ms.toFixed(1)),
    avgRtf: Number(avgRtf.toFixed(4)),
    avgAudioSec: Number((durations.reduce((a, b) => a + b, 0) / durations.length).toFixed(2)),
    rssDeltaMB: Number(((rssAfter - rssBefore) / (1024 * 1024)).toFixed(1)),
    latencyGatePassed: p95Ms <= 600,
  };
}

async function main() {
  const results = [];

  // 1. Kokoro-82M v1.1-zh (Apache-2.0)
  const kokoroDir = path.join(MODEL_DIR, 'kokoro-multi-lang-v1_1');
  if (fs.existsSync(kokoroDir)) {
    const files = listFiles(kokoroDir);
    const lexicons = files
      .filter((f) => f.startsWith('lexicon-') && f.endsWith('.txt'))
      .map((f) => path.join(kokoroDir, f))
      .join(',');
    const kokoroConfig = {
      model: {
        kokoro: {
          model: path.join(kokoroDir, 'model.onnx'),
          voices: path.join(kokoroDir, 'voices.bin'),
          tokens: path.join(kokoroDir, 'tokens.txt'),
          dataDir: path.join(kokoroDir, 'espeak-ng-data'),
          dictDir: path.join(kokoroDir, 'dict'),
          lexicon: lexicons,
        },
        numThreads: 4,
        debug: 0,
        provider: 'cpu',
      },
      maxNumSentences: 1,
    };
    // Kokoro v1.1-zh: test Chinese female voices (sid 45..52 are zf_xxx Chinese female voices; let's inspect & test sid 46, 47, 50)
    // Check if there's a voices list or try standard zf speakers
    for (const [sid, speed] of [[46, 1.05], [50, 1.05]]) {
      console.log(`[G3] Testing Kokoro-82M v1.1-zh sid=${sid} speed=${speed}...`);
      results.push(benchTts('Kokoro-82M-v1.1-zh', kokoroConfig, sid, speed, 'kokoro'));
    }
  } else {
    console.warn('[G3] kokoro-multi-lang-v1_1 not found');
  }

  // 2. MeloTTS zh_en (MIT)
  const meloDir = path.join(MODEL_DIR, 'vits-melo-tts-zh_en');
  if (fs.existsSync(meloDir)) {
    const meloConfig = {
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
    };
    for (const speed of [1.0, 1.1]) {
      console.log(`[G3] Testing MeloTTS-zh_en sid=0 speed=${speed}...`);
      results.push(benchTts('MeloTTS-zh_en', meloConfig, 0, speed, 'melotts'));
    }
  } else {
    console.warn('[G3] vits-melo-tts-zh_en not found');
  }

  const report = {
    gate: 'G3',
    platform: process.platform,
    arch: process.arch,
    sampleDir: SAMPLE_DIR,
    sentencesCount: TEST_SENTENCES.length,
    results,
  };
  fs.writeFileSync(OUT_PATH, JSON.stringify(report, null, 2));
  console.log('[G3 RESULT]', JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
