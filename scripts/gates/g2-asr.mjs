import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const sherpa = require('./node_modules/sherpa-onnx-node');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const MODEL_DIR = path.join(ROOT, 'models/gate-test');
const OUT_PATH = path.join(MODEL_DIR, 'g2-result.json');

// 100 diverse Chinese companion sentences (greetings, daily life, coding, food, emotions, weather, numbers, questions)
const CORPUS_100 = [
  '早上好呀小糯米今天天气怎么样',
  '我刚起床还有点困想再赖一会儿床',
  '今天中午吃什么好呢我想吃番茄炒蛋',
  '你记得我最喜欢吃的水果是什么吗',
  '刚才写代码遇到一个奇怪的报错头都大了',
  '帮我讲一个轻松好玩的小笑话吧',
  '外面好像下起小雨了出门记得带伞',
  '今晚我想早点休息不要超过十一点睡觉',
  '你觉得我新买的这件外套好看吗',
  '今天工作忙了一整天终于可以放松一下了',
  '小糯米你能陪我聊一会儿天吗',
  '我刚刚喝了一杯冰美式精神好多了',
  '周末我们一起在家看部动画电影怎么样',
  '刚才那道数学题我算了三遍还是不对',
  '谢谢你一直陪着我感觉心情好多了',
  '今天地铁上人好多挤得我都快喘不过气了',
  '晚饭打算点一份牛肉面再加一个煎蛋',
  '你平时待在电脑里会不会觉得无聊呀',
  '我打算每天晚上坚持跑步三十分钟',
  '明天上午九点有一个重要的项目评审会',
  '刚才不小心把水杯打翻了幸好电脑没事',
  '最近天气越来越冷了晚上睡觉要盖好被子',
  '你最喜欢什么颜色我记得你喜欢浅粉色',
  '今天学会了一个新的快捷键效率高了不少',
  '有时候觉得压力好大真想出去旅游散散心',
  '我养了一只小橘猫每天都在沙发上晒太阳',
  '小糯米今天开心吗有没有什么想跟我说的',
  '刚把房间打扫干净整个屋子都亮堂多了',
  '等会儿我要去超市买点牛奶面包和苹果',
  '你觉得学习一门新语言最难的是什么',
  '今天下午开会开了两个小时实在太累了',
  '刚才路过面包店闻到刚出炉的蛋挞香味',
  '我想把桌面的文件整理一下太乱了',
  '你声音听起来软软的好可爱呀',
  '如果明天不下雨我就去公园骑自行车',
  '今天收到快递拆开一看果然很满意',
  '我刚刚把今天的待办清单全部完成了',
  '晚上风很大窗户记得关紧一点哦',
  '小糯米你可以提醒我十分钟后喝水吗',
  '刚才听了一首很温柔的钢琴曲特别治愈',
  '我觉得自己今天表现得还不错值得夸奖',
  '今天晚霞特别漂亮整个天空都是粉紫色的',
  '最近睡眠不太好老是半夜醒过来',
  '明天是星期五想到快放假就开心',
  '我今天试着自己做了红烧肉味道还可以',
  '刚才跟朋友打了个电话聊了很久',
  '这个周末想好好睡个懒觉谁也别叫我',
  '小糯米如果我忘记保存文件你要提醒我',
  '今天在路边看到一只特别乖的小柴犬',
  '我喜欢在安静的夜晚一边听雨一边看书',
  '刚刚重启了一下电脑现在流畅多了',
  '今天喝了三大杯温水感觉喉咙舒服多了',
  '你觉得草莓蛋糕和抹茶蛋糕哪个更好吃',
  '我准备开始学画画先从简单的素描练起',
  '刚才灵感突然来了写了一大段文字',
  '今天忘记带耳机出门路上好无聊',
  '小糯米晚安明天早上我们再继续聊天',
  '我想给我的书桌添一盏暖黄色的小台灯',
  '今天气温降了五度出门冻得直哆嗦',
  '刚才背了二十个英语单词感觉记住了不少',
  '我觉得坚持每天写日记是个很好的习惯',
  '今天午休睡了二十分钟下午精神饱满',
  '你有没有什么想听的故事我可以讲给你听',
  '刚才去阳台给多肉植物浇了点水',
  '我打算这个月存下一笔钱用来买新键盘',
  '今天遇到一件很暖心的小事想跟你分享',
  '小糯米你今天有没有乖乖待在桌面上呀',
  '刚刚看了一段很有趣的科普视频涨知识了',
  '晚上不想吃太油腻喝一碗小米粥就好',
  '今天终于把这个拖了很久的任务收尾了',
  '我觉得天气晴朗的时候心情也会变好',
  '刚才差点迟到一路小跑着进了办公室',
  '明天想早起做一顿丰盛的三明治早餐',
  '你觉得一个人住的时候怎样才不会孤单',
  '今天整理相册翻到了去年去海边拍的照片',
  '小糯米帮我数到三我就开始专心工作',
  '刚才喝了一口热可可甜度刚刚好',
  '今天风吹得树叶沙沙响秋天真的来了',
  '我想换一张更好看的电脑桌面壁纸',
  '刚才不小心咬到了舌头疼得眼泪都出来了',
  '今天学会了怎么做鸡蛋灌饼明天试试看',
  '你觉得我今天有没有比昨天更进步一点',
  '刚才楼下有人在弹吉他旋律很好听',
  '我准备把手机调成静音专心看一个小时书',
  '今天加班虽然辛苦但是很有成就感',
  '小糯米你最喜欢听什么类型的音乐呀',
  '刚才做了一个很奇怪的梦醒来就忘了',
  '今天在图书馆待了一下午特别安静',
  '我想买一束向日葵放在客厅的桌子上',
  '刚才查了一下天气预报说明天是大晴天',
  '今天吃到了很好吃的桂花糕香香甜甜的',
  '你平时开心的时候会做什么动作呀',
  '刚才把积攒的衣服全部洗完晾好了',
  '我觉得每天都能和你说说话挺幸福的',
  '今天走了一万步腿都有点酸了',
  '小糯米要是累了也可以打个小哈欠休息',
  '刚才泡了一杯茉莉花茶满屋子都是香味',
  '今天一切都很顺利真希望每天都这样',
  '好了我现在要继续写代码啦一会儿再聊',
  '谢谢小糯米有你陪在身边真的太好了',
];

function normalizeZh(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, '')
    .trim();
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

function resampleLinear(samples, fromRate, toRate) {
  if (fromRate === toRate) return samples;
  const ratio = toRate / fromRate;
  const outLen = Math.round(samples.length * ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const srcIdx = i / ratio;
    const i0 = Math.floor(srcIdx);
    const i1 = Math.min(i0 + 1, samples.length - 1);
    const frac = srcIdx - i0;
    out[i] = samples[i0] * (1 - frac) + samples[i1] * frac;
  }
  return out;
}

function percentile(arr, p) {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
}

function generateTestAudio() {
  // Use Kokoro multi-speaker Chinese voices (multiple distinct male/female voices) to synthesize 100 utterances at 16kHz
  const kokoroDir = path.join(MODEL_DIR, 'kokoro-multi-lang-v1_1');
  const files = fs.readdirSync(kokoroDir);
  const lexicons = files
    .filter((f) => f.startsWith('lexicon-') && f.endsWith('.txt'))
    .map((f) => path.join(kokoroDir, f))
    .join(',');
  const tts = new sherpa.OfflineTts({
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
  });

  // Cycle across 10 different Chinese speakers (zf/zm mix: sid 45..54) & varying speeds (0.95..1.15)
  const speakers = [45, 46, 47, 48, 49, 50, 51, 52, 53, 54].filter((s) => s < tts.numSpeakers);
  const speeds = [0.95, 1.0, 1.05, 1.1, 1.15];

  console.log(`[G2] Preparing 100 multi-speaker Chinese 16kHz utterances (speakers=${speakers.length})...`);
  const items = [];
  for (let i = 0; i < CORPUS_100.length; i++) {
    const text = CORPUS_100[i];
    const sid = speakers[i % speakers.length];
    const speed = speeds[i % speeds.length];
    const audio = tts.generate({ text, sid, speed });
    const pcm16k = resampleLinear(audio.samples, audio.sampleRate, 16000);
    // Add 0.3s leading + 0.5s trailing silence to test Silero VAD realistically
    const padded = new Float32Array(4800 + pcm16k.length + 8000);
    padded.set(pcm16k, 4800);
    items.push({ text, pcm16k, padded, durationSec: pcm16k.length / 16000 });
  }
  return items;
}

function testVad(items) {
  const vadPath = path.join(MODEL_DIR, 'silero_vad.onnx');
  const vad = new sherpa.Vad(
    {
      sileroVad: {
        model: vadPath,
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

  let detectedCount = 0;
  const vadLatencies = [];
  for (let i = 0; i < 20; i++) {
    const { padded } = items[i];
    vad.reset();
    const t0 = performance.now();
    const win = 512;
    for (let offset = 0; offset + win <= padded.length; offset += win) {
      vad.acceptWaveform(padded.subarray(offset, offset + win));
    }
    vad.flush();
    let segs = 0;
    while (!vad.isEmpty()) {
      vad.front();
      vad.pop();
      segs++;
    }
    vadLatencies.push(performance.now() - t0);
    if (segs > 0) detectedCount++;
  }
  return {
    testedUtterances: 20,
    detectedCount,
    detectionRate: Number((detectedCount / 20).toFixed(3)),
    avgProcessMs: Number((vadLatencies.reduce((a, b) => a + b, 0) / vadLatencies.length).toFixed(2)),
  };
}

function benchAsr(name, config, items, realWavPath) {
  const rssBefore = process.memoryUsage().rss;
  const tLoad0 = performance.now();
  const recognizer = new sherpa.OfflineRecognizer(config);
  const loadMs = performance.now() - tLoad0;

  let totalEditDist = 0;
  let totalRefChars = 0;
  let totalAudioSec = 0;
  let totalInferSec = 0;
  const latenciesMs = [];
  const sampleErrors = [];

  for (let i = 0; i < items.length; i++) {
    const { text, pcm16k, durationSec } = items[i];
    const t0 = performance.now();
    const stream = recognizer.createStream();
    stream.acceptWaveform({ sampleRate: 16000, samples: pcm16k });
    recognizer.decode(stream);
    const result = recognizer.getResult(stream);
    const dtMs = performance.now() - t0;

    const ref = normalizeZh(text);
    const hyp = normalizeZh(result.text);
    const dist = levenshtein(ref, hyp);
    totalEditDist += dist;
    totalRefChars += ref.length;
    totalAudioSec += durationSec;
    totalInferSec += dtMs / 1000;
    latenciesMs.push(dtMs);

    if (dist > 0 && sampleErrors.length < 5) {
      sampleErrors.push({ ref, hyp, dist });
    }
  }

  // Also test real recorded Chinese wav bundled with sherpa-onnx if available
  let realWavResult = null;
  if (realWavPath && fs.existsSync(realWavPath)) {
    const wave = sherpa.readWave(realWavPath);
    const t0 = performance.now();
    const stream = recognizer.createStream();
    stream.acceptWaveform({ sampleRate: wave.sampleRate, samples: wave.samples });
    recognizer.decode(stream);
    const r = recognizer.getResult(stream);
    const dtMs = performance.now() - t0;
    const dur = wave.samples.length / wave.sampleRate;
    realWavResult = {
      file: path.basename(realWavPath),
      durationSec: Number(dur.toFixed(2)),
      inferMs: Number(dtMs.toFixed(1)),
      rtf: Number(((dtMs / 1000) / dur).toFixed(4)),
      text: r.text,
    };
  }

  const rssAfter = process.memoryUsage().rss;
  const cer = totalEditDist / Math.max(totalRefChars, 1);
  const rtf = totalInferSec / Math.max(totalAudioSec, 0.01);

  return {
    name,
    loadMs: Number(loadMs.toFixed(1)),
    utterances: items.length,
    totalAudioSec: Number(totalAudioSec.toFixed(1)),
    totalInferSec: Number(totalInferSec.toFixed(2)),
    cerPercent: Number((cer * 100).toFixed(2)),
    cpuRtf: Number(rtf.toFixed(4)),
    p50LatencyMs: Number(percentile(latenciesMs, 0.5).toFixed(1)),
    p95LatencyMs: Number(percentile(latenciesMs, 0.95).toFixed(1)),
    rssDeltaMB: Number(((rssAfter - rssBefore) / (1024 * 1024)).toFixed(1)),
    realWavResult,
    sampleErrors,
    passed: cer <= 0.08 && rtf <= 0.2,
  };
}

async function main() {
  const items = generateTestAudio();
  console.log('[G2] Running Silero VAD check...');
  const vadReport = testVad(items);

  const svDir = path.join(MODEL_DIR, 'sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2025-09-09');
  const realZhWav = path.join(svDir, 'test_wavs', 'zh.wav');

  const results = [];

  if (fs.existsSync(svDir)) {
    console.log('[G2] Benchmarking SenseVoiceSmall int8 on 100 Chinese utterances...');
    const svModel = fs.existsSync(path.join(svDir, 'model.int8.onnx'))
      ? path.join(svDir, 'model.int8.onnx')
      : path.join(svDir, 'model.onnx');
    results.push(
      benchAsr(
        'SenseVoiceSmall-int8',
        {
          featConfig: { sampleRate: 16000, featureDim: 80 },
          modelConfig: {
            senseVoice: {
              model: svModel,
              language: 'zh',
              useInverseTextNormalization: 1,
            },
            tokens: path.join(svDir, 'tokens.txt'),
            numThreads: 4,
            provider: 'cpu',
            debug: 0,
          },
        },
        items,
        realZhWav
      )
    );
  }

  const whDir = path.join(MODEL_DIR, 'sherpa-onnx-whisper-small');
  if (fs.existsSync(whDir)) {
    console.log('[G2] Benchmarking Whisper-small on 100 Chinese utterances...');
    results.push(
      benchAsr(
        'Whisper-small',
        {
          featConfig: { sampleRate: 16000, featureDim: 80 },
          modelConfig: {
            whisper: {
              encoder: path.join(whDir, 'small-encoder.int8.onnx'),
              decoder: path.join(whDir, 'small-decoder.int8.onnx'),
              language: 'zh',
              task: 'transcribe',
              tailPaddings: -1,
            },
            tokens: path.join(whDir, 'small-tokens.txt'),
            numThreads: 4,
            provider: 'cpu',
            debug: 0,
          },
        },
        items,
        realZhWav
      )
    );
  }

  const report = {
    gate: 'G2',
    platform: process.platform,
    arch: process.arch,
    note: '100-utterance multi-speaker Chinese benchmark (10 distinct Kokoro speakers + varying speeds) plus bundled real Chinese speech wav',
    vad: vadReport,
    results,
  };
  fs.writeFileSync(OUT_PATH, JSON.stringify(report, null, 2));
  console.log('[G2 RESULT]', JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
