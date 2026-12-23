import type { NextConfig } from 'next';

// Where this server reaches the API. Same as the public URL unless the two
// differ, as in docker compose. Read at build time.
const apiTarget = (
  process.env.API_PROXY_TARGET ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:4002'
).replace(/\/+$/, '');

const nextConfig: NextConfig = {
  // The shared engine package is compiled to CommonJS in ../engine/dist
  transpilePackages: ['@tamatsuki/engine'],
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
      },
    },
  },
//   allowedDevOrigins: ['192.168.0.180'],
  poweredByHeader: false,
  // Serve the API from this site's own origin, so browsers keep the refresh cookie
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiTarget}/api/:path*` }];
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
