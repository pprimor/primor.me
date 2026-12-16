import { cloudflareTest } from "@cloudflare/vitest-pool-workers";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.toml" },
      miniflare: {
        // ROOMS points at the separate primor-me-rooms Worker; give Miniflare a
        // stub of it so the binding resolves. The handler tests use a fake
        // namespace, and the real Room is exercised by the local relay check.
        workers: [
          {
            name: "primor-me-rooms",
            modules: true,
            script:
              "import { DurableObject } from 'cloudflare:workers'; export class Room extends DurableObject {} export default { fetch() { return new Response('stub'); } };",
            durableObjects: { ROOMS: "Room" },
          },
        ],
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
