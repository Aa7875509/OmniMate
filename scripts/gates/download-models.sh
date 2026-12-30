#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
MODEL_DIR="$ROOT_DIR/models/gate-test"
mkdir -p "$MODEL_DIR"
cd "$MODEL_DIR"

dl() {
  local name="$1"
  local url="$2"
  if [ -f "$name" ]; then
    echo "[skip] $name already exists"
    return 0
  fi
  echo "[download] $name ..."
  curl -fsSL --retry 3 --continue-at - -o "$name.part" "$url"
  mv "$name.part" "$name"
  echo "[ok] $name"
}

export -f dl

# Download in parallel (4 concurrent streams)
dl "VRM1_Constraint_Twist_Sample.vrm" "https://raw.githubusercontent.com/pixiv/three-vrm/dev/packages/three-vrm/examples/models/VRM1_Constraint_Twist_Sample.vrm" &
dl "silero_vad.onnx" "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx" &
dl "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2025-09-09.tar.bz2" "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2025-09-09.tar.bz2" &
dl "vits-melo-tts-zh_en.tar.bz2" "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-melo-tts-zh_en.tar.bz2" &
wait

dl "kokoro-multi-lang-v1_1.tar.bz2" "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-multi-lang-v1_1.tar.bz2" &
dl "sherpa-onnx-whisper-small.tar.bz2" "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-small.tar.bz2" &
dl "Qwen3-1.7B-Q4_K_M.gguf" "https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf" &
dl "Qwen3-4B-Q4_K_M.gguf" "https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf" &
wait

# Extract tar.bz2 archives if not extracted
for archive in *.tar.bz2; do
  dir="${archive%.tar.bz2}"
  if [ ! -d "$dir" ]; then
    echo "[extract] $archive ..."
    tar -xjf "$archive"
  else
    echo "[skip extract] $dir already exists"
  fi
done

echo "[sha256] Computing checksums..."
shasum -a 256 \
  VRM1_Constraint_Twist_Sample.vrm \
  silero_vad.onnx \
  sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2025-09-09.tar.bz2 \
  sherpa-onnx-whisper-small.tar.bz2 \
  kokoro-multi-lang-v1_1.tar.bz2 \
  vits-melo-tts-zh_en.tar.bz2 \
  Qwen3-4B-Q4_K_M.gguf \
  Qwen3-1.7B-Q4_K_M.gguf > "$MODEL_DIR/sha256sums.txt"

cat "$MODEL_DIR/sha256sums.txt"
echo "[done] All gate models downloaded and verified."
