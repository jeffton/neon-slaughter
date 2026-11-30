# Runtime profile

`node scripts/profile-simulation.js` drives the real arena for 60 simulated seconds per roster size. Every client submits life-tagged movement and held-fire commands at 60 Hz. The first ten seconds warm up the simulation; the remaining samples include movement, bot AI when alone, combat and serialization via the transport's snapshot encoder. Bandwidth is per receiving client at 30 snapshots/s, before TLS/TCP overhead.

| Humans | Simulation + serialization p99 | Snapshot traffic per client |
| ---: | ---: | ---: |
| 1 (plus two bots) | 0.55 ms | 36 kB/s |
| 2 | 0.16 ms | 33 kB/s |
| 8 | 0.80 ms | 114 kB/s |
| 16 | 2.03 ms | 222 kB/s |
| 32 | 6.56 ms | 442 kB/s |
| 48 | 9.57 ms | 664 kB/s |
| 64 | 12.03 ms | 887 kB/s |
| 72 | **22.90 ms** | 999 kB/s |
| 80 | **97.91 ms** | 1,113 kB/s |
| 96 | **233.40 ms** | 1,341 kB/s |

Measured on the shared deployment VPS. Run `node scripts/profile-simulation.js 32 48 64 72 80 96` to probe larger rosters. At 64 humans the simulation met its 16.67 ms tick budget at p99; at 72, 80 and 96 it missed. These historical measurements exercise one simulation, not the production matchmaking setup of independent rooms with up to eight players each. They do not measure aggregate room capacity, client frame rates or Internet latency.
