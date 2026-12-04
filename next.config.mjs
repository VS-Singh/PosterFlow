/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Lets a verification build use a separate output folder (NEXT_DIST_DIR=.next-verify)
  // without disturbing a running `next dev`. Default is unchanged.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  eslint: { ignoreDuringBuilds: true },
  env: {
    NEXT_PUBLIC_APP_TIMEZONE: process.env.APP_TIMEZONE || 'UTC',
  },
  // Large Node-only packages (sharp has native binaries); keep them out of the bundler.
  serverExternalPackages: ['googleapis', 'sharp'],
  experimental: {
    serverActions: { bodySizeLimit: '25mb' },
  },
};

export default nextConfig;
