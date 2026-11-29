# BRUISEWORKS deployment

`https://bruiseworks.roybot.se` is canonical. `https://arcspool.roybot.se` remains a full alias without redirects between names. Both use the existing wildcard DNS and TLS certificate and proxy `/socket` to the same match. The internal `arcspool.service` and `/var/www/arcspool` stay in place. Nginx serves the browser build from `current/dist`; `/healthz` remains loopback only on `127.0.0.1:3161`.

## Stage the approved commit (no activation)

Run as the normal user. Staging uses only files tracked in that commit, builds the Vite client and prunes development dependencies. It does not touch Nginx or systemd.

```bash
cd /home/roy/github/arcspool
rev=REPLACE_WITH_FULL_APPROVED_COMMIT_SHA
stage=$(git show "$rev:scripts/deploy-arcspool" | bash -s -- stage "$rev")
```

## Activate only after release approval

Use `activate-client` for the BRUISEWORKS rename. It requires `current` to point to the running release and verifies that the running release's server, shared simulation and dependency manifests are unchanged. Activation swaps `current` atomically and gracefully reloads Nginx only if routing changes. It checks the same Node PID and working directory before and after the public probes. The old host keeps its sockets; an existing tab keeps its client code until reloaded, and its hashed assets remain available from the running release. Opening the canonical address starts a distinct browser-origin session in the same match.

```bash
set -o pipefail
unit_sha=$(git show "$rev:ops/arcspool.service" | sha256sum | cut -d' ' -f1)
nginx_sha=$(git show "$rev:ops/arcspool.nginx" | sha256sum | cut -d' ' -f1)
git show "$rev:scripts/deploy-arcspool" | sudo bash -s -- activate-client "$stage" "$rev" "$unit_sha" "$nginx_sha"
```

Before activation, check both names resolve to the VPS, the wildcard certificate covers both, and no other vhost claims either name. Record `systemctl show -p MainPID arcspool.service`, `readlink /var/www/arcspool/current`, and established loopback connections (`sudo ss -Htn state established '( sport = :3161 )'`). Active matches are not a blocker for `activate-client`. The script validates Nginx before reloading and probes both public names for exact built bytes and a same-origin WSS route. The route probe stops before admission so it cannot affect a match, even at capacity. Remove a successful stage with `trash -- "$stage"`.

Use `activate` for first install or server updates requiring a restart and match reset. On an existing host it requires the staged unit and vhost to match the installed definitions. No other site or service is restarted.

## Rollback

A failed client-only update restores `current` and the previous vhost if replaced, without restarting the match. It verifies the previous public bytes, WSS route and running PID before quarantining the candidate. A failed server update restores the former `current` and restarts it. A failed first activation removes only its installed unit and vhost. After successful automatic rollback the failed release is kept under `/var/www/arcspool/failed/<COMMIT>.<ATTEMPT>/release`; the same commit can be retried. If rollback fails, inspect routing before retrying.

For an approved manual rollback of a browser-only update, under `/run/lock/arcspool-deploy.lock` restore the prior `current` atomically. If the target's `ops/arcspool.nginx` differs from the installed `/etc/nginx/sites-available/arcspool.roybot.se`, atomically restore that file as well, run `nginx -t` and reload Nginx. Verify the prior public assets and WSS on the target vhost's names and confirm the Node PID is unchanged. Reverting the rename removes the canonical hostname route, but the legacy hostname and established sockets continue serving the old match.
