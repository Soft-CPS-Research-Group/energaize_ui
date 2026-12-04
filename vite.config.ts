import { readFileSync } from "node:fs";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";
import { communityRuntime } from './config/communityRuntime';
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
 const env = loadEnv(mode, process.cwd(), "");
 return {
  plugins: [react(), communityRuntime(), {
    name: "inline-workspace-vehicle",
    transformIndexHtml(html) {
      const artwork = new URL("./src/components/ui/", import.meta.url);
      const dataUrl = (file: string) => "data:image/webp;base64," + readFileSync(new URL(file, artwork)).toString("base64");
      const vehicle = readFileSync(new URL("workspace-vehicle.svg", artwork), "utf8")
        .replace("__STATION_IMAGE__", dataUrl("charging-station.webp"))
        .replace("__CAR_IMAGE__", dataUrl("charging-car.webp"));
      return html.replace("__WORKSPACE_VEHICLE__", () => "data:image/svg+xml," + encodeURIComponent(vehicle));
    }
  }, {
    name: "console-entry",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const gateway = /^\/(jobs|training|predictor|kpi)-api\//.exec(req.url || '');
        if (gateway) {
          try {
            const check = await fetch((env.COMMUNITY_PROXY_TARGET || 'http://127.0.0.1:8017') + '/api/identity/gateway-check?service=' + gateway[1], {headers:{Cookie:req.headers.cookie || ''}});
            if (!check.ok) {res.writeHead(check.status);res.end('Workspace access denied');return;}
          } catch {res.writeHead(503);res.end('Account service unavailable');return;}
        }
        const path = (req.url || "/").split("?", 1)[0];
        if (["/console", "/console/", "/console/index.html"].includes(path)) {
          res.writeHead(302, { Location: '/communities', "Cache-Control": "no-store" });
          res.end();
        } else next();
      });
    }
  }],
  assetsInclude: ["**/*.onnx"],
  build: {
    rollupOptions: {
      output: {
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          if (id.includes('vite/preload-helper')) return 'module-preload';
          if (id.endsWith('/src/api/identityApi.ts')) return 'identity-api';
          if (/\/node_modules\/(framer-motion|motion-dom|motion-utils)\//.test(id)) return 'motion';
          if (/\/node_modules\/@tanstack\/(query-core|react-query)\//.test(id)) return 'query';
          if (id === '\0virtual:community-runtime') return 'community-console';
          if (id === '\0virtual:community-styles' || (id.includes('/src/console/') && id.endsWith('.css?inline'))) return 'community-styles';
          if (id.includes('commonjsHelpers.js') || /\/node_modules\/(react|react-dom|scheduler|react-router|react-router-dom|@remix-run\/router)\//.test(id)) return 'react-runtime';
        }
      }
    }
  },
  server: {

    proxy: {
      "/ai-training-api": { target: env.AI_TRAINING_PROXY_TARGET || "http://127.0.0.1:8022", changeOrigin: true, rewrite: path => path.replace(/^\/ai-training-api/, "") },
      ...Object.fromEntries(Object.entries({jobs:8011,training:8000,predictor:8006,kpi:8007}).map(([name,port])=>[
        `/${name}-api`, {target:`http://193.136.62.78:${port}`,changeOrigin:true,ws:name==='predictor',rewrite:(path:string)=>path.replace(new RegExp(`^/${name}-api`),'')}
      ])),
      "/runtime-api": { target: env.RUNTIME_PROXY_TARGET || "http://127.0.0.1:8021", changeOrigin: true, rewrite: path => path.replace(/^\/runtime-api/, "") },
      "/measurement-api": { target: env.MEASUREMENT_PROXY_TARGET || "http://193.136.62.78:8000", changeOrigin: true, ws: true, rewrite: (path) => path.replace(/^\/measurement-api/, "") },
      "/community-api": {
        target: env.COMMUNITY_PROXY_TARGET || "http://127.0.0.1:8017",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/community-api/, "")
      },
      "/access-api": {
        target: env.ACCESS_PROXY_TARGET || "http://127.0.0.1:8018",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/access-api/, "")
      },
      "/telemetry-api": {
        target: env.TELEMETRY_PROXY_TARGET || "http://127.0.0.1:8019",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/telemetry-api/, "")
      },
      "/flexibility-api": {
        target: env.FLEXIBILITY_PROXY_TARGET || "http://127.0.0.1:8020",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/flexibility-api/, "")
      }
    },
    watch: {
      usePolling: true,
      interval: 500,
      ignored: ["**/example/jobs/**", "**/dist/**"]
    }
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    environment: "jsdom",
    setupFiles: "./src/test/setup.ts",
    globals: true,
    css: true
  }
};
});
