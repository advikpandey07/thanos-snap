[THIRD_PARTY.md](https://github.com/user-attachments/files/36951533/THIRD_PARTY.md)
# Third-party files

All are part of Google MediaPipe, licensed under Apache-2.0 (full text: `vendor/LICENSE-apache-2.0.txt`).

| File | Source | Changes |
|---|---|---|
| `vendor/vision_bundle.js` | npm `@mediapipe/tasks-vision` 0.10.14 | Wrapped to load as a plain script |
| `vendor/vision_wasm.js`, `vendor/vision_wasm.wasm` | same package | Renamed |
| `models/selfie_segmentation.tflite` | npm `@mediapipe/selfie_segmentation` | Metadata added |
| `models/hand_landmarker.task` | npm `ptmaker-vision-models`, which republishes Google's file | None |
