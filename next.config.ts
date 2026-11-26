import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  webpack(config, { isServer, webpack }) {
    if (!isServer) {
      // PptxGenJS 4 uses node: imports in its Node-only branches. Its browser
      // mappings disable these modules after removing the protocol prefix.
      config.plugins.push(new webpack.NormalModuleReplacementPlugin(/^node:/, (resource: { context: string; request: string }) => {
        const context = resource.context.replaceAll('\\', '/');
        if (context.includes('/node_modules/pptxgenjs/') && ['node:fs', 'node:https'].includes(resource.request)) {
          resource.request = resource.request.slice(5);
        }
      }));
    }
    return config;
  },
  async headers() {
    return [{ source: '/:path*', headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }] }];
  },
};

export default nextConfig;
