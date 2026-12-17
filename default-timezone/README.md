# Immich Default Timezone Patch

This patch reverses the regression in default timezone handling that causes Immich to hardcode any unknown timezone to UTC instead of local time.

* Issue: https://github.com/immich-app/immich/pull/23561
* Discussion: https://github.com/immich-app/immich/discussions/24116

Immich previously allowed setting the `TZ` environment variable to specify the default for when EXIF didn't have timezone metadata. That behavior was changed to hardcode UTC instead, which broke timeline ordering for old photos whenever I refreshed metadata. The recommended "solution" was to manually add timezone data to every photo without it. Patching the server was an easier path than editing 100,000+ archival photos.

## Usage

Update your `docker-compose.yml` to mount the patch file and call it in an `entrypoint`.

```yaml
  immich-server:
    container_name: immich_server
    image: ghcr.io/immich-app/immich-server:${IMMICH_VERSION:-release}
    volumes:
      # ...existing volumes...
      - ./immich-default-timezone-patch.mjs:/patches/default-timezone/immich-default-timezone-patch.mjs:ro
    entrypoint:
      - /bin/sh
      - -c
      - |
        set -eu
        echo "Applying patches..."
        node /patches/default-timezone/immich-default-timezone-patch.mjs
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
