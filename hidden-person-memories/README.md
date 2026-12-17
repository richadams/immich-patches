# Immich Hidden Person Memories Patch

_This patch reverts [the change which removed hidden people from memories](https://github.com/immich-app/immich/pull/20877)._

## Why?

While I can understand why some folks will want the functionality to remove certain people from memories, I use the hide functionality just to clean up the UI and still want those people to show up in my memories.

For example in big group photos (or when there's a poster with a face in the background, etc.) I'll "hide" some people in the UI because they're not someone I care about being listed under people. But I still want those photos in my memories.

## Usage

Update your `docker-compose.yml` to mount the patch file and call it in an `entrypoint`.

```yaml
  immich-server:
    container_name: immich_server
    image: ghcr.io/immich-app/immich-server:${IMMICH_VERSION:-release}
    volumes:
      # ...existing volumes...
      - ./immich-hidden-person-memories-patch.mjs:/patches/hidden-person-memories/immich-hidden-person-memories-patch.mjs:ro
    entrypoint:
      - /bin/sh
      - -c
      - |
        set -eu
        echo "Applying patches..."
        node /patches/hidden-person-memories/immich-hidden-person-memories-patch.mjs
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
