# Third-Party Notices & Open-Source Credits

This repository builds upon and bundles components from the following open-source projects:

## 1. Live2D Zero-SDK WebGL2 Architecture Inspiration
- **Project**: [Misakago / langcore-live2d-studio](https://github.com/Misakago/langcore-live2d-studio)
- **Acknowledgment**: Inspired the zero-SDK WebGL2 ArtMesh rendering pipeline, hardware stencil masking workflow, and local browser face-tracking studio architecture.

## 2. Google MediaPipe Tasks Vision (`@mediapipe/tasks-vision`)
- **Copyright**: Google LLC
- **License**: Apache License 2.0 (`https://www.apache.org/licenses/LICENSE-2.0`)
- **Bundled Local Runtime Files**: `studio/public/mediapipe/vision_wasm_*.{js,wasm}` and `face_landmarker.task`
- **Privacy Note**: Bundled locally to guarantee 100% offline in-browser ARKit 52 facial landmark inference with zero external CDN requests or camera data transmission.

## 3. Frontend Libraries (installed via `studio/package.json`)
- **React & React DOM** — MIT License (Meta Platforms, Inc.)
- **Vite & `@vitejs/plugin-react`** — MIT License (Evan You & Vite Contributors)
- **Lucide React** — ISC License (Lucide Contributors)
- **TypeScript** — Apache License 2.0 (Microsoft Corporation)
