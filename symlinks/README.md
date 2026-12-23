# Immich Symlinks Patch

_This patch adds back symlink following for external libraries._

## Why?

Immich [removed symlink following in v3.4.0](https://github.com/immich-app/immich/pull/32614) due to a [security advisory](https://github.com/immich-app/immich/security/advisories/GHSA-wp5v-5wj6-j2fh).

I use symlinks in my external libraries, and am fine with the security implications within my environment.

While there is a [feature request](https://github.com/immich-app/immich/discussions/33245) to add back the functionality in a way that still resolves the security issue, I didn't want to wait.

> [!CAUTION]
> Symlink support was removed due to a [security advisory](https://github.com/immich-app/immich/security/advisories/GHSA-wp5v-5wj6-j2fh). The vuln relies on untrusted write access to external library paths. While this isn't applicable in my environment, it might be for yours! Make sure you are **very OK** with the security implications before applying this patch.

> [!WARNING]
> This patch is unlikely to work for later versions of Immich as v4.0.0 introduced new library scanning code. A better more long-term solution is probably to add the symlinked diredtories as bind mounts in your Docker compose file.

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

You can optionally pass in a server version to test against. It will default to 3.4.2 if you don't specify one.

```bash
./test.sh 4.0.0-rc.3
```

The script will launch a temporary standalone container using the official server image for the version you chose, run the patch and tests, then remove the container once execution finishes. It will error out immediately if there are any problems.
