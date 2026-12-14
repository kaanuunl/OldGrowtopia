# C++ game server - Linux build.
#
# linux/amd64 is REQUIRED: include/enet/lib/libenet.a is a prebuilt x86_64
# library. The production VDS is x86_64 too.
FROM ubuntu:24.04 AS build
RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential libssl-dev libmariadb-dev \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY server/ ./
RUN make -j"$(nproc)"

FROM ubuntu:24.04
RUN apt-get update \
 && apt-get install -y --no-install-recommends libssl3t64 libmariadb3 ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
COPY --from=build /src/main.out ./main.out
COPY server/items.dat server/server_data.php ./
COPY server/resources ./resources
COPY docker/server-entrypoint.sh ./entrypoint.sh
EXPOSE 17091/udp
ENTRYPOINT ["sh", "./entrypoint.sh"]
