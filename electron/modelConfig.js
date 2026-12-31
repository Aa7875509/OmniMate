const fs = require('fs')
const os = require('os')
const path = require('path')

const REQUIRED_RELATIVE_FILES = {
  vadModel: 'silero_vad.onnx',
  asrModel: path.join('sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2025-09-09', 'model.int8.onnx'),
  asrTokens: path.join('sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2025-09-09', 'tokens.txt'),
  ttsModel: path.join('kokoro-multi-lang-v1_1', 'model.onnx'),
  ttsVoices: path.join('kokoro-multi-lang-v1_1', 'voices.bin'),
  ttsTokens: path.join('kokoro-multi-lang-v1_1', 'tokens.txt'),
  ttsLexicon: path.join('kokoro-multi-lang-v1_1', 'lexicon-zh.txt'),
  ttsLexiconEn: path.join('kokoro-multi-lang-v1_1', 'lexicon-us-en.txt'),
  ttsPhoneFst: path.join('kokoro-multi-lang-v1_1', 'phone-zh.fst'),
  ttsDateFst: path.join('kokoro-multi-lang-v1_1', 'date-zh.fst'),
  ttsNumberFst: path.join('kokoro-multi-lang-v1_1', 'number-zh.fst'),
  ttsDataDir: path.join('kokoro-multi-lang-v1_1', 'espeak-ng-data'),
  ttsDictDir: path.join('kokoro-multi-lang-v1_1', 'dict'),
}

const LLM_FILES = {
  recommended: 'Qwen3-4B-Q4_K_M.gguf',
  lowSpec: 'Qwen3-1.7B-Q4_K_M.gguf',
}

/**
 * 解析本地开源可商用模型目录、硬件档位与缺失清单。
 * @param {object} [options]
 * @param {string | null} [options.customDir] 用户手动选择的模型目录（最高优先级，不静默回退）
 * @param {string | null} [options.envDir]
 * @param {string} [options.repoRoot]
 * @param {string | null} [options.userDataDir]
 * @param {string | null} [options.resourcesDir] 打包后应用的 Resources 目录，可放置 models
 * @param {number} [options.totalMemBytes]
 * @param {string} [options.arch]
 * @param {(filePath: string) => boolean} [options.existsSync]
 * @param {boolean} [options.requireLocalLlm] 使用外部 API 时传 false，不检查本地大模型文件
 */
function resolveModelPaths(options = {}) {
  const {
    customDir = null,
    envDir = process.env.OMNI_MODEL_DIR || null,
    repoRoot = path.resolve(__dirname, '..'),
    userDataDir = null,
    resourcesDir = null,
    totalMemBytes = os.totalmem(),
    arch = process.arch,
    existsSync = fs.existsSync,
    requireLocalLlm = true,
  } = options

  const candidates = [
    envDir || null,
    repoRoot ? path.join(repoRoot, 'models', 'gate-test') : null,
    userDataDir ? path.join(userDataDir, 'OmniMate', 'models') : null,
    resourcesDir ? path.join(resourcesDir, 'models') : null,
  ].filter(Boolean)

  let modelDir = ''
  if (typeof customDir === 'string' && customDir.trim()) {
    modelDir = customDir.trim()
  } else {
    modelDir = candidates[0] || ''
    for (const dir of candidates) {
      if (existsSync(path.join(dir, REQUIRED_RELATIVE_FILES.vadModel))) {
        modelDir = dir
        break
      }
    }
  }

  const isRecommended = arch === 'arm64' || totalMemBytes >= 16 * 1024 ** 3
  const tier = isRecommended ? 'recommended' : 'low-spec'
  const primaryLlm = isRecommended ? LLM_FILES.recommended : LLM_FILES.lowSpec
  const fallbackLlm = isRecommended ? LLM_FILES.lowSpec : LLM_FILES.recommended

  const primaryLlmPath = path.join(modelDir, primaryLlm)
  const fallbackLlmPath = path.join(modelDir, fallbackLlm)
  const useFallback = !existsSync(primaryLlmPath) && existsSync(fallbackLlmPath)
  const llmFile = useFallback ? fallbackLlm : primaryLlm
  const llmName = llmFile.replace(/\.gguf$/i, '')

  const paths = {}
  const missing = []
  for (const [key, rel] of Object.entries(REQUIRED_RELATIVE_FILES)) {
    const full = path.join(modelDir, rel)
    paths[key] = full
    if (!existsSync(full)) {
      missing.push(rel)
    }
  }

  paths.llmModel = path.join(modelDir, llmFile)
  if (requireLocalLlm && !existsSync(paths.llmModel)) {
    missing.push(llmFile)
  }

  return {
    ok: missing.length === 0,
    modelDir,
    tier,
    llmName,
    paths,
    missing,
  }
}

module.exports = {
  REQUIRED_RELATIVE_FILES,
  LLM_FILES,
  resolveModelPaths,
}
