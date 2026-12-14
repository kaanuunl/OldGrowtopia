# The load test bot and the protocol fuzzer (scripts/loadtest/*.cpp) - built against the server's own ENet fork.
FROM --platform=linux/amd64 ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends build-essential libssl-dev && rm -rf /var/lib/apt/lists/*
WORKDIR /bot
COPY server/include/enet ./include/enet
COPY scripts/loadtest/loadbot.cpp scripts/loadtest/fuzzbot.cpp ./
RUN g++ -std=c++20 -O2 -Iinclude loadbot.cpp -Linclude/enet/lib -lenet -lssl -lcrypto -o loadbot \
 && g++ -std=c++20 -O2 -Iinclude fuzzbot.cpp -Linclude/enet/lib -lenet -lssl -lcrypto -o fuzzbot
ENTRYPOINT ["./loadbot"]
