#!/bin/bash
set -e

# Default to 3.4.2, but allow passing in new value for testing future versions.
VERSION="${1:-3.4.2}"

# Loop over each patch directory and trigger the test.sh file if it exists.
for dir in */; do
  if [[ -f "$dir/test.sh" ]]; then
    echo "$dir v${VERSION}"
    (cd "$dir" && ./test.sh ${VERSION})
    echo ""
  fi
done
