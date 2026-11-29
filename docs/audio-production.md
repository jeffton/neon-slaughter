# NEON SLAUGHTER audio

All cues are original outputs from [ElevenLabs Sound Effects v3 via fal](https://fal.ai/models/elevenlabs/sound-effects/v3), generated on 2026-11-29. ElevenLabs identifies this SFX model as `eleven_text_to_sound_v3`. The generation key stays server-side; the game packages only audio files. No existing recording, artist reference, or voice was supplied.

- [Rate](https://fal.ai/docs/platform-apis/v1/models/pricing): $0.002 per generated second. 11 successful jobs, 15.26 requested seconds, $0.03052 at list rate, no retries or credit purchase. The API key can query the rate but does not have billing-ledger access. Direct ElevenLabs credit rates do not apply to fal.
- License: fal labels the [SFX v3 endpoint](https://fal.ai/models/elevenlabs/sound-effects/v3) “Commercial use”; generated output is subject to the [fal Terms of Service](https://fal.ai/terms). These cues use the paid SFX API, not the free ElevenLabs website plan or the separate music model.
- Generations used `mp3_44100_128` and `prompt_influence: 0.55`; only `exchange` used `loop: true`. Packaged as 32 kHz mono 16-bit PCM WAV. One-shots have trimmed silence, short edge fades and peak matching. The exchange bed has a 120 ms overlap at the loop seam.

The title screen decodes one-shots before enabling entry; the ambient bed loads in parallel without blocking play. Match play uses local shot prediction and spatial remote shots. The master compressor controls stacked peaks and suspend clears transient voices. PLAY opens the live audio context directly in the input handler. On browsers with the Audio Session API, an audible game requests `playback`, so iOS media volume rather than the silent switch controls the output ([WebKit](https://bugs.webkit.org/show_bug.cgi?id=237322)). Muting, leaving, or hiding the game suspends audio and releases the playback session. A subsequent in-game tap or keypress retries an interrupted context.

A blind machine listening pass on an unlabeled 14.56 s palette heard all 11 sounds and no speech. It flagged the thin STITCH snap as the weakest and most confusable with FAN’s sharper whip crack; it read ORB as a mechanical latch. This was not a human or in-match listening test. [fal Audio Understanding](https://fal.ai/models/fal-ai/audio-understanding), job `01a22883-086d-7610-bace-2697cd0872fc`, about $0.03 at list rate.

## Generation receipts

| Cue | fal request ID | Requested | Packaged | API elapsed |
| --- | --- | ---: | ---: | ---: |
| stitch | `01a2287d-35d0-7991-aabf-fb6c29103fe5` | 0.5 s | 0.19 s | 4.05 s |
| fan | `01a2287d-61ec-74c2-992f-92a8c177ac8d` | 0.85 s | 0.83 s | 6.22 s |
| lance | `01a2287d-61ea-7660-aa55-b626366986fe` | 0.72 s | 0.34 s | 6.32 s |
| orb | `01a2287d-61ea-7033-b776-640b722a6936` | 0.95 s | 0.92 s | 6.33 s |
| hit | `01a2287d-61e5-7b00-9c51-9a95e33cafeb` | 0.5 s | 0.32 s | 6.30 s |
| kill | `01a2287d-7a2a-7ba2-bd1f-7f9174aa4fba` | 0.72 s | 0.51 s | 6.30 s |
| injury | `01a2287d-7a72-7380-8f72-df6984b1a905` | 0.65 s | 0.41 s | 3.99 s |
| death | `01a2287d-7a88-79d0-9664-85d4f94ea0a0` | 0.82 s | 0.45 s | 6.25 s |
| respawn | `01a2287d-7a93-7a83-8ac7-269e49c3dd9d` | 0.9 s | 0.62 s | 4.07 s |
| pickup | `01a2287d-8a03-7a42-bbaa-8cb2bdf5445d` | 0.65 s | 0.47 s | 4.08 s |
| exchange | `01a2287d-8a76-7370-9a9b-1373b7673c11` | 8 s | 7.88 s | 6.68 s |

## Prompts

- **stitch:** Single dry fictional comic arena sidearm pulse: razor sharp compressed-air snap, short punch of hard industrial metal, instant mechanical tick, dies quickly. Not a real-world gun recording; close dry centered isolated sound, no music or voice.
- **fan:** One exaggerated fictional arena scatter blast: huge near-field tearing sheet metal WHACK, compact distorted low-mid impact and six tiny fragments scattering as one textured tail. Hit immediately from frame one. Dry hard inked cartoon combat, no voice, no music.
- **lance:** One fictional industrial rail tool discharge, starts instantly with sharp ceramic crack then a fast descending tungsten ziiiP, narrow high-mid metallic streak, short clean tail. A devastating pinpoint comic arena shot. Close dry one-shot, no music or voice.
- **orb:** One enormous fictional magnetic cannon discharge, a tight low-mid pressurized thump at once followed by a heavy distorted bass coil folding downward, short rattling iron tail. Clean close-mic first-person comic arena sound. No voice, no music, no additional impacts.
- **hit:** One tiny dry confirmed-hit accent for an inked industrial arcade game, sharp gritty metal punch with a short low-mid knock and no pitched beep. The impact begins immediately, no music, no voice.
- **kill:** One punchy dramatic comic arena frag-confirmation stamp: brutal chunky steel slam with a short sub hit and a clipped rising metallic scrape. Modern industrial percussion, no melody or chiptune, no voice. Start instantly, end tight.
- **injury:** Single close first-person comic fight damage sting, muffled heavy padded body impact layered with a quick fabric scrunch, blunt uncomfortable bass and sharp transient, ends quickly. No voice, breath, music or repeated hits.
- **death:** One close comic arena knockout, an emphatic leather-and-steel floor body slam followed by a short descending gritty pressure collapse. No vocals or music, starts with immediate transient, an isolated stylized game accent.
- **respawn:** Instant fictional industrial arena teleport rebuild: first a tight metallic magnetic clap, followed by a rising gritty hydraulic draw-in and decisive short mechanical lock. Modern dry game sound, no music, no voice, no cute beep.
- **pickup:** Single crunchy magnetic weapon pickup and latch, distinctive immediate two-part metallic ka-chak with a punchy grip slap and quick reversed coil tail, close and clean, no music or voice, no beeps.
- **exchange:** Seamless ambient loop for a hard industrial cargo arena: distant dock ventilation, low substation magnet hum and quiet cavern air, soft steel vibration. Continuous and dark, almost static, no rhythm, transient hits, voice or music. Recede under action.
