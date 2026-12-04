import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // ponytail: the React Compiler runs Babel over every file — on in the production build only, the dev server stays fast
  reactCompiler: process.env.NODE_ENV === 'production',
  compress: true,
  experimental: {
    optimizePackageImports: [
      'lucide-react',
      'recharts',
      'date-fns',
      'leaflet',
      'react-leaflet',
    ],
  },
}

export default nextConfig
