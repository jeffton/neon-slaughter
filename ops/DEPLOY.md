# ARC SPOOL deployment

ARC SPOOL is one Node process on `127.0.0.1:3161`. Nginx forwards pages and `/socket` from `https://arcspool.roybot.se`; `/healthz` is loopback only. The hostname resolves to this VPS and uses its existing `roybot.se-wildcard` certificate; no DNS or certificate changes are needed. `arcspool.service` runs as a dynamic user with a read-only filesystem. There is no persistent match state; updating restarts the process and disconnects active matches.

## Stage the approved commit (no activation)

Run in the ARC SPOOL checkout as the normal user. Staging uses only files tracked in that commit, installs from its lockfile, builds the Vite client and prunes development dependencies using the VPS Node and npm. It does not touch Nginx or systemd.

```bash
cd /home/roy/github/arcspool
rev=REPLACE_WITH_FULL_APPROVED_COMMIT_SHA
stage=$(git show "$rev:scripts/deploy-arcspool" | bash -s -- stage "$rev")
```

## Activate only after release approval

```bash
set -o pipefail
unit_sha=$(git show "$rev:ops/arcspool.service" | sha256sum | cut -d' ' -f1)
nginx_sha=$(git show "$rev:ops/arcspool.nginx" | sha256sum | cut -d' ' -f1)
git show "$rev:scripts/deploy-arcspool" | sudo bash -s -- activate "$stage" "$rev" "$unit_sha" "$nginx_sha"
```

Activation checks the port and paths before first install, copies an immutable-by-service release to `/var/www/arcspool/releases/<COMMIT>`, and switches `current` atomically. It starts the isolated service, checks loopback health and every built file, validates and reloads Nginx on first install, then enables the unit after public verification. The unprivileged public check matches every staged file byte-for-byte, waits for the first WebSocket `hello` and admitted player state, then disconnects without sending gameplay input. The privileged helper and system configuration checksums come from the approved commit, not from the stage directory. Remove the successful stage with `trash -- "$stage"`. Later app-only updates use the same commands with a new commit; changing either installed config requires a separately reviewed host change. No other site or service is restarted.

A failed update restores the former `current` and restarts it. A failed first activation disables ARC SPOOL and removes only its installed unit and vhost. After a successful rollback, the failed copy is preserved under `/var/www/arcspool/failed/<COMMIT>.<ATTEMPT>/release`; rerun the same activation command to retry that commit. If rollback fails, the script leaves the candidate in place and refuses to overwrite it. Resolve routing manually before moving the candidate aside or retrying.

## Restore a previous release

When no activation is running:

```bash
rev=REPLACE_WITH_FULL_PREVIOUS_COMMIT_SHA
sudo flock /run/lock/arcspool-deploy.lock bash -se -- "$rev" <<'BASH'
cd /var/www/arcspool
test -d "releases/$1"
ln -s "releases/$1" .current-next
mv -Tf .current-next current
systemctl restart arcspool.service
curl --fail --retry 5 --retry-connrefused http://127.0.0.1:3161/healthz
runuser -u nobody -- /usr/bin/node current/ops/smoke.mjs https://arcspool.roybot.se
BASH
```
