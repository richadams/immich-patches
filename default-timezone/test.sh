#!/bin/bash

docker run --rm \
  --network none \
  -v "$PWD/immich-default-timezone-patch.mjs:/patches/timezone.mjs:ro" \
  -v "$PWD/immich-defualt-timezone-patch.tests.mjs:/patches/timezone.tests.mjs:ro" \
  --entrypoint sh \
  ghcr.io/immich-app/immich-server:v3.4.2 \
  -c '
    set -eu
    node /patches/timezone.mjs
    NODE_NO_WARNINGS=1 node /patches/timezone.tests.mjs
  '
