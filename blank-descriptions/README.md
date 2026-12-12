# Immich Blank Descriptions Patch

This patch makes it so that embedded descriptions that are just all spaces don't override sidecar descriptions.

My Sony a7 camera embeds an `ImageDescription` of 31 blank spaces into EXIF metadata (why?!?!). When I add descriptions in my photo management tool, it does so in an XMP sidecar. Immich ends up showing a blank description in this scenario, rather than the value from the sidecar.

This patch changes it so that a description of just whitespace doesn't override one that has actual content.

## What?

It changes [this line](https://github.com/immich-app/immich/blob/b6b4b80df113656bfa4872cab31c7319e89438a9/server/src/services/metadata.service.ts#L308) from this,

```javascript
description: String(exifTags.ImageDescription || exifTags.Description || '').trim(),
```

to this,

```javascript
description: String(exifTags.ImageDescription || '').trim() || String(exifTags.Description || '').trim(),
```

In the case of my Sony camera what was happening was that `ImageDescription` had 31 spaces (considerd truthy), which was being selected and them trimmed to nothing. The `exif.Description` (from the sidecar) never got considered.

In the patched version the `ImageDescription` gets trimmed to an empty string (non-truthy) before being considered, so then `Description` is given a chance to pass through.

I don't know if this has any other side effects, but it worked to solve my particular problem.

## Usage

Update your `docker-compose.yml` to mount the patch file and call it in an `entrypoint`.

```yaml
  immich-server:
    container_name: immich_server
    working_dir: /usr/src/app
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

It'll launch a temporary standalone container using the official 3.4.2 server image, run the patch and tests, then remove the container once execution finishes.
