/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    instrumentationHook: true,
    serverComponentsExternalPackages: ["pdfjs-dist", "@prisma/client", "bcryptjs", "exceljs"],
  },
};
export default nextConfig;
