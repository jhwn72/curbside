import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

// The API runs separately (apps/api). In dev, /v1 and /dev are proxied to it.
// Set CURBSIDE_API_URL if it doesn't run on the default port.
const API = process.env.CURBSIDE_API_URL ?? "http://localhost:8787";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: {
    port: Number(process.env.PORT) || 5173,
    proxy: { "/v1": API, "/dev": API },
  },
});
