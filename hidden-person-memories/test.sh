#!/bin/bash

docker run --rm \
  --network none \
  -v "$PWD/immich-hidden-person-memories-patch.mjs:/patches/hidden-person-memories.mjs:ro" \
  -v "$PWD/immich-hidden-person-memories-patch.tests.mjs:/patches/hidden-person-memories.tests.mjs:ro" \
  --entrypoint sh \
  ghcr.io/immich-app/immich-server:v3.4.2 \
  -c '
    set -eu
    node /patches/hidden-person-memories.mjs
    NODE_NO_WARNINGS=1 node /patches/hidden-person-memories.tests.mjs
  '
