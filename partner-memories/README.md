# Immich Partner Memories Patch

This patch adds back partner memories.

* Issue: https://github.com/immich-app/immich/pull/24151
* Discussion: https://github.com/immich-app/immich/discussions/26298

Immich removed the feature that showed memories for partner shared assets, as it caused a bug in mobile syncing. I don't use mobile syncing, but do heavily rely on partner sharing, so I wanted the feature back.

> [!WARNING]
> This patch will re-introduce the mobile sync bug! I am OK with that, you might not be. Consider ye warned.

## Usage

Update your `docker-compose.yml` to mount the patch file and call it in an `entrypoint`.

```yaml
  immich-server:
    container_name: immich_server
    image: ghcr.io/immich-app/immich-server:${IMMICH_VERSION:-release}
    volumes:
      # ...existing volumes...
      - ./immich-partner-memories-patch.mjs:/patches/partner-memories/immich-partner-memories-patch.mjs:ro
    entrypoint:
      - /bin/sh
      - -c
      - |
        set -eu
        echo "Applying patches..."
        node /patches/partner-memories/immich-partner-memories-patch.mjs
        echo "Starting Immich..."
        exec start.sh "$@"
      - --
    env_file:
    # ... rest of your normal compose file, etc.
```

Then apply the changes with `docker compose up -d`.

## Testing

Run [test.sh](test.sh).

It'll launch a temporary standalone container using the official 3.4.2 server image, run the patch and tests, then remove the container once execution finishes.
