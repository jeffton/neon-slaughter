import { defineConfig } from "vite";

export default defineConfig({
  server: { proxy: { "/socket": { target: "ws://127.0.0.1:3218", ws: true } } },
});
