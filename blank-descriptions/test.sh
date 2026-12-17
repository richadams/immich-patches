#!/bin/bash

# Default to 3.4.2, but allow passing in new value for testing future versions.
VERSION="${1:-3.4.2}"

docker run --rm \
  --network none \
  -v "$PWD/immich-blank-descriptions-patch.mjs:/patches/blank-descriptions.mjs:ro" \
  -v "$PWD/immich-blank-descriptions-patch.tests.mjs:/patches/blank-descriptions.tests.mjs:ro" \
  --entrypoint sh \
  ghcr.io/immich-app/immich-server:v${VERSION} \
  -c '
    set -eu
    node /patches/blank-descriptions.mjs
    NODE_NO_WARNINGS=1 node /patches/blank-descriptions.tests.mjs
  '
