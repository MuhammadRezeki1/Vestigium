/** @type {import('next').NextConfig} */
const apiProxyOrigin = (process.env.API_PROXY_ORIGIN || 'http://127.0.0.1:3001').replace(/\/$/, '');
if (process.env.VERCEL && !process.env.API_PROXY_ORIGIN) {
  throw new Error('API_PROXY_ORIGIN must be set for Vercel deployments');
}
if (process.env.VERCEL && !apiProxyOrigin.startsWith('https://')) {
  throw new Error('API_PROXY_ORIGIN must use HTTPS on Vercel');
}

const nextConfig = {
  reactStrictMode: true,
  // Keep production builds from replacing assets served by a running dev server.
  distDir: process.env.NODE_ENV === 'development' ? '.next-dev' : '.next',
  transpilePackages: ['@fleetops/contracts'],
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: `${apiProxyOrigin}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;

