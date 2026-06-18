import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/canvas-calendar-feed.ics": {
        target: "https://canvas.tamu.edu",
        changeOrigin: true,
        rewrite: () => "/feeds/calendars/user_qXQKTsYKYqT3Br0xw2N8fRbX5b2gn1D8G4iQkkST.ics"
      }
    }
  }
});
