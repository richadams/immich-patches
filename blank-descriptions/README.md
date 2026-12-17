# Immich Blank Descriptions Patch

_This patch makes it so that an embedded description of just whitespace characters doesn't override one from an XMP sidecar that has actual content._

## Why?

My Sony a7 camera embeds an `ImageDescription` of 31 blank spaces into EXIF metadata (why?!?!). When I add descriptions in my photo management tool, it does so in an XMP sidecar. Immich ends up showing a blank description in this scenario, rather than the value from the sidecar.

## Usage

Update your `docker-compose.yml` to mount the patch file and call it in an `entrypoint`.

```yaml
  immich-server:
    container_name: immich_server
    image: ghcr.io/immich-app/immich-server:${IMMICH_VERSION:-release}
    volumes:
      # ...existing volumes...
      - ./blank-descriptions-patch.mjs:/patches/blank-descriptions/immich-blank-descriptions-patch.mjs:ro
    entrypoint:
      - /bin/sh
      - -c
      - |
        set -eu
        echo "Applying patches..."
        node /patches/blank-descriptions/immich-blank-descriptions-patch.mjs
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

## More Notes

Specifically, this patch changes [this line](https://github.com/immich-app/immich/blob/b6b4b80df113656bfa4872cab31c7319e89438a9/server/src/services/metadata.service.ts#L308) from this,

```javascript
description: String(exifTags.ImageDescription || exifTags.Description || '').trim(),
```

to this,

```javascript
description: String(exifTags.ImageDescription || '').trim() || String(exifTags.Description || '').trim(),
```

In the case of my Sony camera what was happening was that `ImageDescription` had 31 spaces (considered truthy), which was being selected and them trimmed to nothing. The `exif.Description` (from the sidecar) never got considered.

In the patched version the `ImageDescription` gets trimmed to an empty string (non-truthy) _before_ being considered, so then `Description` is given a chance to pass through.

I don't know if this has any other side effects, but it worked to solve my particular problem. YMMV.
