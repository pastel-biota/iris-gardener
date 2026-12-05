import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, loadEnv } from "vite";

import { harnessPlugin, parseAllowedIps } from "./server/harness-plugin";

export default defineConfig(({ mode }) => {
  // Vite doesn't put .env into process.env while evaluating this file, so load the
  // HARNESS_* keys explicitly. Variables set in the shell take precedence over .env.
  // These stay server-side: only VITE_* variables reach the client bundle.
  const env = loadEnv(mode, process.cwd(), "HARNESS_");

  return {
    plugins: [
      // Dev-server only: reads / writes the agent harness of a local repository checkout.
      // HARNESS_ALLOWED_IPS: extra clients (IPs / CIDRs, comma-separated) besides loopback.
      harnessPlugin({
        repo: env.HARNESS_REPO || "../iris",
        allowedIps: parseAllowedIps(env.HARNESS_ALLOWED_IPS),
      }),
      tailwindcss(),
      reactRouter(),
    ],
    resolve: {
      tsconfigPaths: true,
    },
  };
});
