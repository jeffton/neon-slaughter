# ARC SPOOL network design

**Predict control, confirm consequences.** The camera follows local aim immediately. Simulate local movement with the shared fixed step, reconcile against the last server-applied sequence, and replay only unacknowledged input from the same life. Interpolate remote players between server snapshots. Death, spawn and reconnect are discontinuities, not paths to interpolate.

**Transport.** The server steps at 60 Hz and offers snapshots at 30 Hz over WebSocket. As in KOH’s `server/index.ts`, skipping a snapshot when the socket has queued bytes prevents adding obsolete state. It cannot cancel bytes already sent: TCP loss can stall later packets. `bufferedAmount === 0` does not mean the peer is current. Never speed up a player to drain a burst of commands; discard obsolete intent rather than retaining a permanent queue delay. Bound the lifetime of movement and fire during silence. KOH’s `client/world-connection.ts` illustrates detecting a half-open connection from snapshot silence rather than relying solely on the close event.

**Combat and cover.** Resolve the first unobstructed hit on the server. Local muzzle effects can start immediately; damage, hit confirmation, death and score cannot. Server-present hit testing favors cover but makes moving targets harder to hit at high latency. Historical hit testing instead favors what the shooter saw: if introduced, clamp rewind to server-observed timing and never rewind through death or respawn. Do not promise both perfect hit registration and immunity immediately behind cover.

**World ownership.** Only the server awards a pickup, expires a weapon, chooses a respawn and updates kills minus deaths. A reconnect starts a fresh session; remove the old actor on disconnect. Bots provide opponents, not a second combat system: use the same collision, cover and damage rules. Render them distinctly.

**Evidence.** Compare two clients' authoritative outcomes, not just the shooter's animation. Exercise a moving target crossing cover, simultaneous pickup, death with input pending, disconnect while firing, and a stalled connection returning in a burst. Report actual RTT and imposed delay separately; localhost is not an Internet latency test.

References: [MDN: WebSocket send buffer](https://developer.mozilla.org/en-US/docs/Web/API/WebSocket/bufferedAmount) · [Valve: lag compensation](https://developer.valvesoftware.com/wiki/Lag_Compensation).
