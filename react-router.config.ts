import type { Config } from "@react-router/dev/config";

export default {
  // The console talks to a user-specified Iris origin directly from the browser,
  // so there is nothing to render on the server.
  ssr: false,
} satisfies Config;
