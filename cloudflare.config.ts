import { bindings, defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "dominal-cloud-pos",
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-12-19",
    domains: ["resto.dominal.in"],
    observability: {
      enabled: true,
      traces: {
        enabled: true,
      },
    },
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    env: {
      ASSETS: bindings.assets(),
      VINEXT_KV_CACHE: bindings.kv(),
      NEXT_PUBLIC_SUPABASE_URL: bindings.secret(),
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: bindings.secret(),
      SUPABASE_SECRET_KEY: bindings.secret(),
      PLATFORM_ADMIN_BOOTSTRAP_SECRET: bindings.secret(),
      DOMINAL_LICENSE_PRIVATE_KEY: bindings.secret(),
      DOMINAL_LICENSE_PUBLIC_KEY: bindings.secret(),
      DOMINAL_OFFLINE_MASTER_KEY: bindings.secret(),
    },
  }),
});
