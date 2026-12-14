# The game server built with AddressSanitizer + UBSan + libstdc++ assertions, for the fuzzer
# (scripts/loadtest/fuzzbot.cpp). Test stacks only - never deployed.
FROM --platform=linux/amd64 ubuntu:24.04 AS build
RUN apt-get update && apt-get install -y --no-install-recommends build-essential libssl-dev libmariadb-dev && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY server/ ./
RUN make -j"$(nproc)" BUILD_MODE=sanitize

FROM --platform=linux/amd64 ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends libssl3t64 libmariadb3 ca-certificates libasan8 libubsan1 && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
COPY --from=build /src/main.out ./main.out
COPY server/items.dat server/server_data.php ./
COPY server/resources ./resources
COPY docker/server-entrypoint.sh ./entrypoint.sh
ENV ASAN_OPTIONS=abort_on_error=0:detect_leaks=0:halt_on_error=1:print_stacktrace=1 UBSAN_OPTIONS=print_stacktrace=1:halt_on_error=1
ENTRYPOINT ["sh", "./entrypoint.sh"]
