import type {NextConfig} from "next";
const config:NextConfig={
  serverExternalPackages:["playwright-core"],
  // scripts/deploy.sh builds into a separate dir and swaps it in, so the running site is never half-built.
  distDir:process.env.NEXT_DIST_DIR||".next",async headers(){return [{source:"/:path*",headers:[{key:"X-Content-Type-Options",value:"nosniff"},{key:"X-Frame-Options",value:"DENY"},{key:"Referrer-Policy",value:"strict-origin-when-cross-origin"},{key:"Permissions-Policy",value:"camera=(), microphone=(), geolocation=()"}]}];}};
export default config;
