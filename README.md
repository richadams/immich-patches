# Immich Patches

These are some custom patches for Immich to add back features that were removed, or to fix things that impacted me.

I didn't want to deal with maintaining my own fork or relying on non-official images from others. I went down the route of adding scripts and putting them into my `docker-compose.yml` with a custom `entrypoint` instead. An idea I shamelessly stole from [this comment](https://github.com/immich-app/immich/discussions/11777#discussioncomment-15569820).

> [!WARNING]
> These are provided as-is. They worked for me, they might not for you. Consider ye warned.

## Patches

All the patches are idempotent (if you run them multiple times, it shouldn't cause issues), and will bail out if something isn't right (to avoid starting up in an unexpected state).

### Default Timezone Patch

See [timezone-patch](timezone-patch).

This reverts the change which made Immich treat files without an EXIF timezone as always being UTC. Previously it used local time, which made much more sense to me.

### Partner Memories Patch

See [partner-memories](partner-memories).

This adds back the partner memories feature, whereby assets you can view via partner sharing will also appear in your memories. This was a core feature for my family, so something I wanted to keep.

> [!WARNING]
> This feature was removed by the Immich devs because it caused a mobile sync bug. The patch will re-introduce that bug! I am OK with that, you might not be.

## Testing

Tests are included for each patch (see the `test.sh` files), but **they're  tested against server version 3.4.2 only.** There are zero guarantees they'll work in other versions.

## Usage

This is if you want all the patches. If you only care about specific ones, look at the README for the patch you want to see more streamlined instructions.

1. Clone this repo to a `patches` directory in the same place you keep your `docker-compose.yml` file. It should look like this,

```text
├── docker-compose.yml
├── library
│   ├── encoded-video
│   ├── ...etc...
│   └── upload
├── patches
│   ├── partner-memories
│   └── timezone
└── postgres
```

2. Edit your `docker-compose.yml` to mount the `patches` path and call the specific patch(es) you want in a custom `entrypoint` section.

```yaml
  immich-server:
    container_name: immich_server
    working_dir: /usr/src/app
    volumes:
      # ...existing volumes...
      - ./patches:/patches:ro
    entrypoint:
      - /bin/sh
      - -c
      - |
        set -eu
        echo "Applying patches..."
        node /patches/timezone/immich-timezone-patch.mjs
        node /patches/partner-memories/immich-partner-memories-patch.mjs
        echo "Starting Immich..."
        exec start.sh "$@"
      - --
    env_file:
    # ... etc
```

3. Apply the changes and you're all done.

```bash
docker compose up -d
```
