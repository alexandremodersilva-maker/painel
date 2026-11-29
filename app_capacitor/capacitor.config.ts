import type { CapacitorConfig } from "@capacitor/cli";
import { FRONTEND_HOST, FRONTEND_URL, RAILWAY_HOST } from "./src/config.ts";

const config: CapacitorConfig = {
  appId: "info.tigerbot.app",
  appName: "TigerBot",
  webDir: "www",
  loggingBehavior: "production",
  backgroundColor: "#000000",
  server: {
    url: FRONTEND_URL,
    cleartext: false,
    allowNavigation: [FRONTEND_HOST, RAILWAY_HOST, "tigerbot.info", "www.tigerbot.info"],
    androidScheme: "https",
  },
  android: {
    backgroundColor: "#000000",
    allowMixedContent: false,
    captureInput: true,
  },
  plugins: {
    StatusBar: {
      overlaysWebView: true,
      style: "LIGHT",
      backgroundColor: "#000000",
    },
  },
};

export default config;
