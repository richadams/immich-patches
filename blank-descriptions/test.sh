#!/bin/bash

docker run --rm \
  --network none \
  -v "$PWD/immich-blank-descriptions-patch.mjs:/patches/blank-descriptions.mjs:ro" \
  -v "$PWD/immich-blank-descriptions-patch.tests.mjs:/patches/blank-descriptions.tests.mjs:ro" \
  --entrypoint sh \
  ghcr.io/immich-app/immich-server:v3.4.2 \
  -c '
    set -eu
    node /patches/blank-descriptions.mjs
    NODE_NO_WARNINGS=1 node /patches/blank-descriptions.tests.mjs
  '
