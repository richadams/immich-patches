# Immich Default Timezone Patch

_This patch reverses the regression in default timezone handling that causes Immich to hardcode any unknown timezone to UTC instead of local time._

## Why?

Immich previously allowed setting the `TZ` environment variable to specify the default for when EXIF didn't have timezone metadata.

That behavior was [changed in v2.3.0 to hardcode UTC instead](https://github.com/immich-app/immich/pull/23561). This broke timeline ordering for old photos whenever I refreshed metadata, and for any new photos on cameras that don't store timezone metadata.

The [recommended "solution"](https://github.com/immich-app/immich/discussions/24116) was to manually add timezone data to every photo.

Patching the server to restore the old behavior was an easier path for me than editing 100,000+ archival photos. Allowing the user to define the default makes way more sense to me than arbitrarily dictating UTC 🤷‍♂️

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

You can optionally pass in a server version to test against. It will default to 3.4.2 if you don't specify one.

```bash
./test.sh 4.0.0-rc.3
```

The script will launch a temporary standalone container using the official server image for the version you chose, run the patch and tests, then remove the container once execution finishes. It will error out immediately if there are any problems.
