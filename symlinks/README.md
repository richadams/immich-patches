# Immich Symlinks Patch

This patch adds back symlink following.

* Issue: https://github.com/immich-app/immich/pull/32614
* Discussion: https://github.com/immich-app/immich/discussions/33245

> [!WARNING]
> Symlink support was removed due to a [security advisory](https://github.com/immich-app/immich/security/advisories/GHSA-wp5v-5wj6-j2fh). The vuln relies on untrusted write access to external library paths, which isn't applicable in my environment. But it might be for yours! Make sure you are very OK with the security implications before applying this patch.

## Usage

Update your `docker-compose.yml` to mount the patch file and call it in an `entrypoint`.

```yaml
  immich-server:
    container_name: immich_server
    image: ghcr.io/immich-app/immich-server:${IMMICH_VERSION:-release}
    volumes:
      # ...existing volumes...
      - ./immich-symlinks-patch.mjs:/patches/immich-symlinks-patch.mjs:ro
    entrypoint:
      - /bin/sh
      - -c
      - |
        set -eu
        echo "Applying patches..."
        node /patches/immich-symlinks-patch.mjs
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
