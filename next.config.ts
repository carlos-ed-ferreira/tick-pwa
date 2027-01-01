import { randomUUID } from 'node:crypto';
import type { NextConfig } from 'next';
import withSerwistInit from '@serwist/next';

const revision = process.env.VERCEL_GIT_COMMIT_SHA ?? randomUUID();

const withSerwist = withSerwistInit({
  swSrc: 'src/app/sw.ts',
  swDest: 'public/sw.js',
  additionalPrecacheEntries: [
    '/',
    '/calendar',
    '/goals',
    '/recurring',
    '/~offline',
  ].map((url) => ({ url, revision })),
  disable: process.env.NODE_ENV === 'development',
});

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_TICK_RELEASE: process.env.NEXT_PUBLIC_TICK_RELEASE ?? revision,
  },
  experimental: {
    agentUpgrade: 'security',
    useTypeScriptCli: false,
  },
  reactStrictMode: true,
  async headers() {
    return [
      {
        source: '/oauth/:path*',
        headers: [
          { key: 'Cache-Control', value: 'no-store' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
      {
        source: '/sw.js',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=0, must-revalidate',
          },
        ],
      },
      {
        source: '/manifest.webmanifest',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=0, must-revalidate',
          },
        ],
      },
    ];
  },
};

export default withSerwist(nextConfig);
