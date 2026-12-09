import path from "path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
	output: "standalone",
	outputFileTracingRoot: path.join(__dirname),
	allowedDevOrigins: ["*.aakashdhakal.com.np"],
	typescript: {
		// In CI we run TS 7 native `npx tsc --noEmit` (0.7s) as a dedicated step
		// before `next build` to avoid running TS 6 typecheck twice.
		ignoreBuildErrors: process.env.SKIP_NEXT_TYPECHECK === "1",
	},
};

export default nextConfig;
