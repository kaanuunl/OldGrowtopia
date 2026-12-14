# Speech-to-text for the Discord bot's voice moderation (discord-bot/lib/voice.mjs).
#
# whisper.cpp's HTTP server with a multilingual model (Turkish and English;
# base-q5_1: on the Mac test it heard Turkish and English test clips word for
# word in ~3 s, small-q5_1 the same in ~11 s with twice the memory):
# POST /inference with a 16 kHz mono WAV -> {"text": "..."}. Audio never leaves
# the VPS and nothing is stored: the bot sends a few seconds of speech, keeps
# only the lines that break the rules.
#
# Built once on the VPS by `ogt prepare` (docker/vps.sh whisper_image) under a
# fixed tag, not per release: compiling it takes minutes of CPU next to the
# live game. GGML_NATIVE: built on the machine that runs it.
#
#   docker build -t oldgrowtopia-whisper:v1.8.2-base-q5_1 -f docker/whisper.Dockerfile docker
FROM debian:bookworm-slim AS build
ARG WHISPER_VERSION=v1.8.2
ARG WHISPER_MODEL=base-q5_1
# ON on the VPS (built where it runs); OFF for a portable build elsewhere
ARG GGML_NATIVE=ON
RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential cmake git ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /src
RUN git clone --depth 1 --branch "$WHISPER_VERSION" https://github.com/ggml-org/whisper.cpp.git .
RUN cmake -B build -DCMAKE_BUILD_TYPE=Release -DGGML_NATIVE="$GGML_NATIVE" -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_EXAMPLES=ON \
 && cmake --build build -j 2 --target whisper-server
RUN mkdir -p /src/models \
 && curl -fsSL --retry 3 -o /src/models/model.bin "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-$WHISPER_MODEL.bin" \
 && test "$(stat -c %s /src/models/model.bin)" -gt 50000000

FROM debian:bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends libgomp1 \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 whisper
COPY --from=build /src/build/bin/whisper-server /usr/local/bin/whisper-server
COPY --from=build /src/models/model.bin /models/model.bin
USER whisper
EXPOSE 8080
# -l auto: Turkish or English, whatever is spoken; two threads leave the rest of the CPU to the game
ENTRYPOINT ["whisper-server", "-m", "/models/model.bin", "--host", "0.0.0.0", "--port", "8080", "-t", "2", "-l", "auto"]
