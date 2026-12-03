import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@worksphere/shared'],
  async rewrites() {
    const internalApi = process.env.INTERNAL_API_URL ?? 'http://localhost:4000/api/v1';
    return [
      {
        source: '/api/v1/:path*',
        destination: `${internalApi}/:path*`,
      },
    ];
  },
};

export default nextConfig;
