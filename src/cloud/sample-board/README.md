# Sample board recordings

Real EasyEDA Pro responses for a small ESP32-C3 sensor board with six planted faults. They are the
data source of the Hosted Cloud sample board, which people can try without installing anything
(`src/cloud/sample-editor.ts`). The build copies this folder to `dist/cloud/sample-board`.

This is a deliberately faulty design. Do not manufacture it.

| File             | Content                                                                   |
| ---------------- | ------------------------------------------------------------------------- |
| `manifest.json`  | Versions, ids, planted faults, how each one is found, known false results |
| `schematic.json` | Bridge responses while the schematic page had focus                       |
| `pcb.json`       | Bridge responses while the PCB had focus                                  |
| `images/`        | Canvas captures; responses refer to them as `{ "$file": "images/…" }`     |

- Responses were recorded at the bridge (`method`, `params`, `result` or `error`), not after the
  tools. A later fix to a rule therefore shows up when the same recording is replayed.
- EasyEDA answers depend on the focused document. A PCB read with the schematic in focus fails, and
  those refusals are recorded too. Do not merge the two files.
- Account data was replaced: the project id, the team id and the account name in the project name.
  Nothing else was edited. Repeated identical calls were stored once.
- `images/preview.webp` is a smaller crop of `pcb.png` for the public sample report.
- `board.preview3d` is recorded as an error because the OBJ export with component models (1.2 MB) was
  over the 700 KB limit that the extension had at that time.
- Supplier lookups are not part of the recording: they do not go through the bridge.

`tests/unit/tools/sample-board-recording.test.ts` replays the recordings through the real tools and
checks every entry of `plantedFaults` and `knownFalseFindings`. When a rule is fixed, move the entry
in the manifest and update that test.
