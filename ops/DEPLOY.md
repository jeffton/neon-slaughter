# NEON SLAUGHTER deployment

`https://neonslaughter.roybot.se` is canonical. `https://bruiseworks.roybot.se` and `https://arcspool.roybot.se` remain full aliases without redirects between names. Both use the existing wildcard DNS and TLS certificate and proxy `/socket` to the same match. The internal `arcspool.service` and `/var/www/arcspool` stay in place. Nginx serves the browser build from `current/dist`; `/healthz` remains loopback only on `127.0.0.1:3161`.

## Stage the approved commit (no activation)

Run as the normal user. Staging uses only files tracked in that commit, builds the Vite client and prunes development dependencies. It does not touch Nginx or systemd.

```bash
cd /home/roy/github/arcspool
rev=REPLACE_WITH_FULL_APPROVED_COMMIT_SHA
stage=$(git show "$rev:scripts/deploy-arcspool" | bash -s -- stage "$rev")
```

## Activate only after release approval

Use `activate-client` for the NEON SLAUGHTER rename and browser-only updates. It compares the candidate's server, shared simulation and dependency manifests against the installed release behind the running process, regardless of where `current` points. Activation swaps `current` atomically and gracefully reloads Nginx only if routing changes. It checks the same Node PID and working directory before and after the public probes. Opening the canonical address starts a distinct browser-origin session in the same match.

Existing tabs keep their socket and client code. Before switching `current`, the deploy hard-links immutable `/assets/` files into `asset-history` on the same filesystem. Nginx checks `current` first, then that archive, so older tabs and tabs that loaded during a rollback can still fetch their files. Each asset URL must identify one byte sequence; reusing an archived URL for different bytes fails before cutover. When pruning old releases, keep `asset-history`, `current`, and the release at `/proc/<MainPID>/cwd`.

```bash
set -o pipefail
unit_sha=$(git show "$rev:ops/arcspool.service" | sha256sum | cut -d' ' -f1)
nginx_sha=$(git show "$rev:ops/arcspool.nginx" | sha256sum | cut -d' ' -f1)
git show "$rev:scripts/deploy-arcspool" | sudo bash -s -- activate-client "$stage" "$rev" "$unit_sha" "$nginx_sha"
```

Before activation, check that all three names resolve to the VPS, the wildcard certificate covers them, and no other vhost claims them. Record `systemctl show -p MainPID arcspool.service`, `readlink /var/www/arcspool/current`, and established loopback connections (`sudo ss -Htn state established '( sport = :3161 )'`). Active matches are not a blocker for `activate-client`. The script validates Nginx before reloading and probes all three public names for exact built bytes, the NEON SLAUGHTER vhost marker and a same-origin WSS route. The route probe stops before admission so it cannot affect a match, even at capacity. Remove a successful stage with `trash -- "$stage"`.

Use `activate-runtime` in the same command for server changes. It briefly pauses new `/socket` admissions with a 503 on this vhost and restarts the arena once. Open clients reconnect automatically; the old match and session scores reset. Other sites and their connections are unaffected.

The guarded deploy pins the service to the exact runtime release using a systemd drop-in, starts the new runtime, switches the client, and checks health, bytes and routing without joining production. It then reopens `/socket`. Use `activate` only for a first install.

## Rollback

A failed client-only update restores `current` and the previous vhost if replaced, without restarting the match. It verifies the previous public bytes, WSS route and running PID before quarantining the candidate. Runtime rollback re-pauses admission if needed, restores the old runtime working directory independently of the old static `current`, reopens the previous vhost, and verifies its public routes. If the new runtime had started, rollback requires another restart. A failed first activation removes only its installed unit and vhost. After successful automatic rollback the failed release is kept under `/var/www/arcspool/failed/<COMMIT>.<ATTEMPT>/release`; the same commit can be retried. If rollback fails, inspect routing before retrying.

For an approved manual rollback of a browser-only update, under `/run/lock/arcspool-deploy.lock` restore the prior `current` atomically. If the target's `ops/arcspool.nginx` differs from the installed `/etc/nginx/sites-available/arcspool.roybot.se`, atomically restore that file as well, run `nginx -t` and reload Nginx. Verify the prior public assets and WSS on the target vhost's names and confirm the Node PID is unchanged. Reverting the rename restores the BRUISEWORKS vhost and checks the old build and vhost marker at both existing names. The explicit NEON SLAUGHTER hostname is removed; any response there comes from the default vhost. The asset archive and established sockets remain available on the existing names.
