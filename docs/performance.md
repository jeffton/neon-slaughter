# Runtime profile

`node scripts/profile-simulation.js` drives the real arena for 60 simulated seconds per roster size. Every client submits life-tagged movement and held-fire commands at 60 Hz. The first ten seconds warm up the simulation; the remaining samples include movement, bot AI when alone, combat and serialization via the transport's snapshot encoder. Bandwidth is per receiving client at 30 snapshots/s, before TLS/TCP overhead.

| Humans | Simulation + serialization p99 | Snapshot traffic per client |
| ---: | ---: | ---: |
| 1 (plus two bots) | 0.55 ms | 36 kB/s |
| 2 | 0.16 ms | 33 kB/s |
| 8 | 0.80 ms | 114 kB/s |
| 16 | 2.03 ms | 222 kB/s |

Measured on the deployment VPS, at revision `fd5253c` with the integrated live-input and wire-serialization code. At 16 humans, that traffic corresponds to about 28.5 Mbit/s of aggregate application payload. The simulation has a 16.67 ms tick budget. These numbers are neither client frame rates nor a promise of Internet latency.
