import { scramjetPath } from "@mercuryworkshop/scramjet/path";
import react from "@vitejs/plugin-react-swc";
import config from "dotenv";
import { defineConfig } from "vite";
import { viteStaticCopy } from "vite-plugin-static-copy";
import { tfsPath } from "@terbiumos/tfs";
import path from "node:path";
import { wispurr } from "wispurr";
import { getWispConfig } from "./wisp.config.ts";

config.config();

// https://vitejs.dev/config/
export default defineConfig({
	define: {
		"import.meta.env.VITE_EDITION": JSON.stringify(process.env.Edition?.toLowerCase() === "lite" ? "lite" : "normal"),
	},
	json: {
		namedExports: true,
		stringify: false,
	},
	plugins: [
		react(),
		viteStaticCopy({
			targets: [
				// These are copied so that Terbium will still work statically
				{
					src: `${scramjetPath}/**/*`.replace(/\\/g, "/"),
					dest: "scram",
					overwrite: false,
				},
				{
					src: `${tfsPath}/**/*`.replace(/\\/g, "/"),
					dest: "tfs",
					overwrite: false,
				},
				{
					src: `${path.resolve("node_modules/@mercuryworkshop/scramjet-controller/dist/")}/**/*.{js,js.map}`.replace(/\\/g, "/"),
					dest: "sj-control",
					overwrite: false,
				},
			],
		}),
		{
			name: "vite-wisp-server",
			async configureServer(server) {
				const wisp = new wispurr(getWispConfig());
				await wisp.start();
				server.httpServer?.on("upgrade", (req, socket, head) => (req.url?.startsWith("/wisp") ? wisp.route(req, socket, head) : undefined));
				server.httpServer?.on("close", () => void wisp.stop());
			},
		},
	],
	server: {
		port: process.env.port || 3001,
		watch: {
			ignored: ["**/public/apps/terminal.tapp/**"],
		},
	},
});
