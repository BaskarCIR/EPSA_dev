import path from "path"
import tailwindcss from "@tailwindcss/vite"
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react-swc'
import * as esbuild from 'esbuild'

function fcmServiceWorkerDevPlugin(env: Record<string, string>): Plugin {
  return {
    name: 'fcm-service-worker-dev',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url?.split('?')[0] !== '/firebase-messaging-sw.js') {
          next()
          return
        }
        const entry = path.resolve(__dirname, 'src/services/pushNotification/firebase-messaging-sw.ts')
        const define: Record<string, string> = {}
        const keys = [
          'VITE_FIREBASE_API_KEY',
          'VITE_FIREBASE_AUTH_DOMAIN',
          'VITE_FIREBASE_PROJECT_ID',
          'VITE_FIREBASE_STORAGE_BUCKET',
          'VITE_FIREBASE_MESSAGING_SENDER_ID',
          'VITE_FIREBASE_APP_ID',
          'VITE_FIREBASE_MEASUREMENT_ID',
        ] as const
        for (const k of keys) {
          define[`import.meta.env.${k}`] = JSON.stringify(env[k] ?? '')
        }
        const result = await esbuild.build({
          entryPoints: [entry],
          bundle: true,
          write: false,
          format: 'esm',
          platform: 'browser',
          define,
          sourcemap: 'inline',
        })
        const out = result.outputFiles?.[0]
        if (!out) {
          next()
          return
        }
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8')
        res.end(out.text)
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const geoserverProxyTarget = (() => {
    const configured = env.VITE_GEOSERVER_URL || 'https://epsa.app/geoserver/epsa'
    try {
      return new URL(configured).origin
    } catch {
      return 'https://epsa.app'
    }
  })()
  return {
    plugins: [react(), tailwindcss(), fcmServiceWorkerDevPlugin(env)],
    server: {
      host: '127.0.0.1', // or use '0.0.0.0' to expose on all local IPs
      port: 5173,
      proxy: {
        '/api': {
          target: 'http://localhost:8000',
          changeOrigin: true,
          secure: false,
          ws: true,
        },
        // Same-origin GeoServer in dev — avoids CORS on authenticated tile/WFS requests.
        '/geoserver': {
          target: geoserverProxyTarget,
          changeOrigin: true,
          secure: true,
        },
      }
    },
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    optimizeDeps: {
      include: ['gsap'],
    },
    define: {
      'import.meta.env.VITE_SENTRY_DSN': JSON.stringify(env.VITE_SENTRY_DSN || ''),
      'import.meta.env.VITE_SENTRY_TRACES_SAMPLE_RATE': JSON.stringify(env.VITE_SENTRY_TRACES_SAMPLE_RATE || '0.1'),
      'import.meta.env.VITE_SENTRY_ENVIRONMENT': JSON.stringify(env.VITE_SENTRY_ENVIRONMENT || env.NODE_ENV || 'development'),
    },
    build: {
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          'firebase-messaging-sw': path.resolve(__dirname, 'src/services/pushNotification/firebase-messaging-sw.ts'),
        },
        output: {
          entryFileNames: (chunkInfo) => {
            if (chunkInfo.name === 'firebase-messaging-sw') {
              return '[name].js'
            }
            return 'assets/[name]-[hash].js'
          },
          // React moves far less often than app code, so giving it its own chunk
          // keeps it cached in users' browsers across deploys. Everything else is
          // left to Rollup, which already splits per lazy route. Firebase is
          // deliberately not grouped here: the messaging service worker is a
          // separate entry and would then have to download all of Firebase.
          manualChunks(id) {
            if (/[\\/]node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/.test(id)) {
              return 'react-vendor'
            }
          },
        },
      },
    },
  }
})
