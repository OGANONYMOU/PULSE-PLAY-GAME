import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';

/**
 * Social crawlers don't run JS, so canonical/OG tags must exist in the static HTML — and
 * og:image must be an absolute URL. `%SITE_URL%` placeholders in index.html are filled
 * from VITE_SITE_URL; when it is unset those tags are dropped rather than emitted broken.
 * Also emits robots.txt and sitemap.xml for the same origin.
 */
const PUBLIC_PATHS = ['/', '/games', '/tournaments', '/community', '/clips', '/clubs', '/organizers', '/about', '/terms', '/privacy'];

function siteUrlPlugin(siteUrl: string): Plugin {
  return {
    name: 'pulseplay-site-url',
    transformIndexHtml(html) {
      if (siteUrl) return html.replace(/%SITE_URL%/g, siteUrl);
      return html.replace(/^[ \t]*<(?:meta|link) [^>]*%SITE_URL%[^>]*>\n?/gm, '');
    },
    generateBundle() {
      const lines = ['User-agent: *', 'Allow: /', 'Disallow: /admin', 'Disallow: /wallet', 'Disallow: /auth/',
        'Disallow: /reset-password', 'Disallow: /forgot-password'];
      if (siteUrl) lines.push('', `Sitemap: ${siteUrl}/sitemap.xml`);
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: lines.join('\n') + '\n' });
      if (siteUrl) {
        const urls = PUBLIC_PATHS.map((p) => `  <url><loc>${siteUrl}${p === '/' ? '' : p}</loc></url>`).join('\n');
        this.emitFile({ type: 'asset', fileName: 'sitemap.xml',
          source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n` });
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const siteUrl = (env.VITE_SITE_URL ?? '').trim().replace(/\/+$/, '');
  return {
  base: '/',

  plugins: [
    react(),
    siteUrlPlugin(siteUrl),
  ],

  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },

  build: {
    target: 'es2020',
    minify: 'esbuild',
    cssMinify: 'esbuild',
    sourcemap: false,
    // Keep CSS in one file — prevents async CSS loading race conditions on Vercel CDN
    cssCodeSplit: false,
    chunkSizeWarningLimit: 800,

    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          // Group only the big, always-needed libraries. Everything else (notably recharts
          // and its d3 dependencies, used only by admin pages) is left to automatic
          // splitting so it loads lazily with the admin routes instead of being preloaded
          // on every first visit.
          if (id.includes('@supabase'))     return 'supabase';
          if (id.includes('framer-motion')) return 'framer';
          if (id.includes('@radix-ui'))     return 'radix';
          if (id.includes('lucide-react'))  return 'icons';
          if (id.includes('date-fns'))      return 'datefns';
          return undefined;
        },
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },

  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-router-dom',
      'framer-motion',
      '@supabase/supabase-js',
      'lucide-react',
      'sonner',
      'date-fns',
    ],
  },

  server: {
    headers: {
      'Cache-Control': 'no-cache',
    },
  },
};
});
