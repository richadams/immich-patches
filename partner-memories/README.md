# Immich Partner Memories Patch

_This patch adds back partner memories._

## Why?

Immich [removed the partner memories feature in v2.4](https://github.com/immich-app/immich/pull/24151), which showed memories for partner shared assets.

It was removed as it was [causing a bug in mobile syncing](https://github.com/immich-app/immich/discussions/26298), with the intention of adding it back in a future release.

I don't use mobile syncing, but do heavily rely on partner sharing as a core feature for my family, so I wanted to add the feature back.

> [!CAUTION]
> This patch will re-introduce a mobile sync bug! I am OK with that, you might not be. Consider ye warned.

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

You can optionally pass in a server version to test against. It will default to 3.4.2 if you don't specify one.

```bash
./test.sh 4.0.0-rc.3
```

The script will launch a temporary standalone container using the official server image for the version you chose, run the patch and tests, then remove the container once execution finishes. It will error out immediately if there are any problems.
