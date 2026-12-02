/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'export',
  images: { unoptimized: true },
  basePath: '/Audio-Video-Editor',
  assetPrefix: '/Audio-Video-Editor/',
  // the workspace packages are TypeScript source, so Next has to compile them
  transpilePackages: ['@editor/ui', '@editor/engine', '@editor/core'],
};

export default nextConfig;
