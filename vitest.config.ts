import { cloudflareTest } from "@cloudflare/vitest-pool-workers";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.toml" },
      miniflare: {
        bindings: {
          RESEND_API_KEY: "re_test_contact_vitest",
          TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA",
        },
      },
    }),
  ],
  test: {
    include: ["**/*.{test,spec}.ts"],
    exclude: ["node_modules", "dist", "dist-ssr", ".lighthouseci"],
  },
});
