import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@worksphere/shared'],
  async rewrites() {
    const internalApi = process.env.INTERNAL_API_URL?.trim();
    if (!internalApi) {
      return [];
    }
    return [
      {
        source: '/api/v1/:path*',
        destination: `${internalApi}/:path*`,
      },
    ];
  },
};

export default nextConfig;
