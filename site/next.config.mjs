/** @type {import('next').NextConfig} */
const nextConfig = {
  /**
   * NextAuth uses NEXTAUTH_URL for OAuth redirect_uri.
   * Google rejects redirect URIs on private IPs (10.x, 192.168.x, etc.) with
   * "device_id and device_name are required for private IP" — use localhost,
   * a tunnel URL (ngrok, Cloudflare Tunnel), or a real HTTPS domain instead.
   *
   * Precedence: explicit NEXTAUTH_URL, else NEXT_PUBLIC_API_URL (trimmed), else unset.
   */
  env: {
    NEXTAUTH_URL: (() => {
      const fromNextAuth = process.env.NEXTAUTH_URL?.replace(/\/$/, "");
      if (fromNextAuth) return fromNextAuth;
      const fromPublic = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "");
      return fromPublic || undefined;
    })(),
  },
  async redirects() {
    return [
      {
        source: "/about",
        destination: "/",
        permanent: true,
      },
      {
        source: "/about/:path*",
        destination: "/",
        permanent: true,
      },
      {
        source: "/customer",
        destination: "/",
        permanent: true,
      },
      {
        source: "/customer/vendors",
        destination: "/vendors",
        permanent: true,
      },
      {
        source: "/customer/vendors/:path*",
        destination: "/vendors/:path*",
        permanent: true,
      },
      {
        source: "/customer/user-profile",
        destination: "/user-profile",
        permanent: true,
      },
      {
        source: "/customer/user-profile/:path*",
        destination: "/user-profile/:path*",
        permanent: true,
      },
      {
        source: "/customer/store/:path*",
        destination: "/store/:path*",
        permanent: true,
      },
      {
        source: "/entrepreneur/:id/privacy-policy",
        destination: "/privacy-policy",
        permanent: true,
      },
      {
        source: "/customer/:id/privacy-policy",
        destination: "/privacy-policy",
        permanent: true,
      },
      {
        source: "/entrepreneur/:id/terms-of-use",
        destination: "/terms-of-use",
        permanent: true,
      },
      {
        source: "/customer/:id/terms-of-use",
        destination: "/terms-of-use",
        permanent: true,
      },
      {
        source: "/entrepreneur/:id/about",
        destination: "/",
        permanent: true,
      },
      {
        source: "/customer/:id/about",
        destination: "/",
        permanent: true,
      },
      {
        source: "/entrepreneur/:id/legal",
        destination: "/legal",
        permanent: true,
      },
      {
        source: "/customer/:id/legal",
        destination: "/legal",
        permanent: true,
      },
      {
        source: "/customer/:id/:path*",
        destination: "/:id/:path*",
        permanent: true,
      },
      {
        source: "/customer/:id",
        destination: "/:id",
        permanent: true,
      },
    ];
  },
  webpack: (config) => {
    config.module.rules.push({
      test: /\.(mp4|webm|ogg|mp3|wav|flac|aac)$/i,
      use: [
        {
          loader: "file-loader",
          options: {
            publicPath: "/_next/static/videos",
            outputPath: "static/videos",
            name: "[name].[hash].[ext]",
          },
        },
      ],
    });
    return config;
  },
};

export default nextConfig;
