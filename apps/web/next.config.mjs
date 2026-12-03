// The website on GitHub Pages lives under /<repo-name>, the Windows and Android apps load from the root.
// deploy.yml sets NEXT_PUBLIC_BASE_PATH; a local build and the app builds leave it empty.
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'export',
  images: { unoptimized: true },
  ...(basePath ? { basePath, assetPrefix: `${basePath}/` } : {}),
  // the workspace packages are TypeScript source, so Next has to compile them
  transpilePackages: ['@editor/ui', '@editor/engine', '@editor/core'],
};

export default nextConfig;
