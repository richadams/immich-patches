# Immich Patches

_Some custom patches for Immich to add back features that were removed, or to fix things that impacted me._

I didn't want to deal with maintaining my own fork or using custom images, so I went down the route of adding scripts into `docker-compose.yml` with a custom `entrypoint` instead. An idea I shamelessly stole from [this comment](https://github.com/immich-app/immich/discussions/11777#discussioncomment-15569820).

These are specific to how I use Immich, but I figured other folks might find them useful. If nothing else, it's a decent example of how to patch in a relatively safe way for folks who want to patch other things.

> [!WARNING]
> These are provided as-is. They worked for me, they might not for you. Consider ye warned.

## Table of Contents

- [Patches](#patches)
  - [Default Timezone Patch](#default-timezone-patch)
  - [Partner Memories Patch](#partner-memories-patch)
  - [Blank Descriptions Patch](#blank-descriptions-patch)
  - [Hidden People Memories Patch](#hidden-people-memories-patch)
  - [Symlinks Patch](#symlinks-patch)
- [Testing](#testing)
- [Usage](#usage)

## Patches

All the patches are independent (can mix and match them, and run them in any order), idempotent (if you run them multiple times, it shouldn't cause issues), and will bail out if something isn't right (to avoid starting up in an unexpected state).

### Default Timezone Patch

See [default-timezone](default-timezone).

This reverts the change which made Immich treat files without an EXIF timezone as always being UTC. Previously it used local time, which made much more sense to me.

### Partner Memories Patch

See [partner-memories](partner-memories).

This adds back the partner memories feature, whereby assets you can view via partner sharing will also appear in your memories. This was a core feature for my family, so something I wanted to keep.

> [!CAUTION]
> This feature was removed by the Immich devs because it caused a mobile sync bug. The patch will re-introduce that bug! I am OK with that, you might not be.

### Blank Descriptions Patch

See [blank-descriptions](blank-descriptions).

This makes it so that am embedded EXIF description of just whitespace characters doesn't override a decription from an XMP sidecar, something I was encountering with photos from my Sony a7 camera.

### Hidden People Memories Patch

See [hidden-person-memories](hidden-person-memories).

This reverts the change which removed photos containing hidden people from memories. I hide people just to declutter the UI, not because I don't want to see photos with them in.

### Symlinks Patch

See [symlinks](symlinks).

This reverts the change which removed symlink following support. I use symlinks in my external libraries, so wanted to add back support.

> [!CAUTION]
> This patch will re-introduce the [security issue](https://github.com/immich-app/immich/security/advisories/GHSA-wp5v-5wj6-j2fh) that caused support to be removed in the first place. Make sure you are very OK with that before applying.

## Testing

Tests are included for each patch (see the `test.sh` files), but **they're  tested against server version 3.4.2 only.** There are zero guarantees they'll work in other versions.

There is also a `test-all.sh` file that will just run all of the individual patch tests in sequence.

In either case, you can pass a version number to the scripts to test against future releases. If no version is specified, they'll default to 3.4.2.

So if you want to test all the patches against 3.4.3 for example,

```bash
./test-all.sh 3.4.3
```

## Usage

Basically you want to mount the patch file(s) into your container, then use a custom `entrypoint` to call the patch(es) before starting the server.

1. Clone this repo to a `patches` directory in the same place you keep your `docker-compose.yml` file. It should look something like this,

```text
├── docker-compose.yml
├── library
│   ├── encoded-video
│   ├── ...etc...
│   └── upload
├── patches
│   ├── partner-memories
│   └── default-timezone
└── postgres
```

2. Edit your `docker-compose.yml` to mount the `patches` path and call the specific patch(es) you want in a custom `entrypoint` section. They have no specific ordering and work independently of each other.

```yaml
  immich-server:
    container_name: immich_server
    image: ghcr.io/immich-app/immich-server:${IMMICH_VERSION:-release}
    volumes:
      # ...existing volumes...
      - ./patches:/patches:ro
    entrypoint:
      - /bin/sh
      - -c
      - |
        set -eu
        echo "Applying patches..."
        node /patches/default-timezone/immich-default-timezone-patch.mjs
        node /patches/partner-memories/immich-partner-memories-patch.mjs
        node /patches/blank-descriptions/immich-blank-descriptions-patch.mjs
        node /patches/hidden-person-memories/immich-hidden-person-memories-patch.mjs
        node /patches/symlinks/immich-symlinks-patch.mjs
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
