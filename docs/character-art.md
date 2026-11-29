# Character art

| Game asset | Source | License |
| --- | --- | --- |
| Riveter and Riveter hair | [Quaternius, Universal Base Characters (Standard)](https://quaternius.com/packs/universalbasecharacters.html), `Superhero_Male_FullBody` and `Hair_SimpleParted` | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| Yard loader | [Quaternius, Sci-Fi Essentials Kit (Standard)](https://quaternius.com/packs/scifiessentialskit.html), `Enemy_Trilobite` | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |

Both author ZIPs include `License_Standard.txt`. Archive SHA-256:

```text
fdbf1804c90dfc1ea03e992bff7da2dfd1a79318e13270a660180f9308455f40  Universal Base Characters[Standard].zip
a08346d538aa39fbea9fa492e03620d1860fc6214eedd62a4f5db373ac6fca01  Sci-Fi Essentials Kit[Standard].zip
```

Riveter uses the source skin weights and face geometry. The exporter paints workwear onto the source UV atlas and fits the body mesh to wider work trousers and boots. The yard loader uses the source idle, run, and power-down clips with a repaint and reduced width. The client uses banded lighting, an ink shell and a presentation-only weapon pose; neither model changes the existing hit volume.

The distant Riveter uses 1,952 triangles instead of 15,619 for body, eyes, brows and hair. Meshoptimizer weighs normals, UVs and grouped skin influences during simplification. Both levels use the same vertex streams, textures, and animated skeleton. The alternate indices are bundled in the two existing GLBs, without additional downloads or loaders. The distant mesh starts at 7.5 m and returns to full detail inside 6.8 m.

With both free standard archives unpacked, use Python with NumPy, Pillow and SciPy:

```sh
python scripts/bake-characters.py \
  'Universal Base Characters[Standard]' 'Sci-Fi Essentials Kit' client/character-art
npm ci --prefix scripts/character-tools
node scripts/character-tools/bake-riveter-lod.mjs
```

The first input points to the directory containing `Base Characters`; the second points to the directory containing `glTF`.
