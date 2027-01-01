import type { HostBinaryContext, HostBinaryResult, StreamingHostBinary, StreamingHostBinaryContext } from "@nightnetwork/dusk";
import { Buffer as BrowserBuffer } from "buffer/";
import git, { type GitAuth, type GitHttpRequest, type GitHttpResponse } from "isomorphic-git";

if (typeof globalThis.Buffer === "undefined") {
	Object.defineProperty(globalThis, "Buffer", { configurable: true, value: BrowserBuffer });
}

type GitDialog = {
	WebAuth(props: { title: string; onOk: (username: string, password: string) => void; onCancel?: () => void }): void;
};

type GitRuntime = {
	fs: typeof window.tb.fs;
	user: { username(): Promise<string> };
	libcurl: { fetch(url: string, options?: RequestInit): Promise<Response> };
	dialog?: GitDialog;
	system: { openApp(pkg: string): Promise<void> };
};

const HELP = `${[
	"usage: git [-c <name>=<value>] [--version] [--help] <command> [<args>]",
	"",
	"Start a working area:",
	"  clone <repository> [directory]    Clone a repository",
	"  init [directory]                   Create an empty repository",
	"",
	"Work on the current change:",
	"  add <file> [directory]             Add file contents to the index",
	"  rm <file> [directory]              Remove file from working tree and index",
	"  commit -m <message>                Record staged changes",
	"  checkout <branch> [directory]      Switch branches",
	"  status [directory]                 Show working tree status",
	"  config --global <key> [<value>]    Read or write a global setting",
	"  config --global --list             List global settings",
	"",
	"Collaborate:",
	"  fetch [remote] [directory]          Download objects and refs",
	"  pull [remote] [branch] [directory] Fetch and integrate changes",
	"  push [remote] [branch] [directory] Update remote refs",
	"",
	"  gui                                Open GitGUI",
].join("\n")}\n`;

const api = (): GitRuntime => {
	const runtime = (globalThis as typeof globalThis & { window?: { tb?: GitRuntime } }).window?.tb;
	if (!runtime) throw new Error("Terbium API is unavailable (git must run inside TerbiumOS)");
	return runtime;
};

const normalize = (path: string): string => {
	const parts: string[] = [];
	for (const part of path.replaceAll("\\", "/").split("/")) {
		if (!part || part === ".") continue;
		if (part === "..") parts.pop();
		else parts.push(part);
	}
	return `/${parts.join("/")}` || "/";
};

const join = (...parts: string[]): string => normalize(parts.join("/"));
const basename = (path: string): string => normalize(path).split("/").filter(Boolean).at(-1) ?? "repository";
const dirname = (path: string): string => {
	const normalized = normalize(path);
	const index = normalized.lastIndexOf("/");
	return index <= 0 ? "/" : normalized.slice(0, index);
};

const homePath = (context: HostBinaryContext): string => normalize(context.env.HOME || `/home/${context.env.USER || "terbium"}`);
const resolvePath = (raw: string | undefined, cwd: string, home: string): string => {
	if (!raw || raw === ".") return normalize(cwd);
	if (raw === "~") return home;
	if (raw.startsWith("~/")) return join(home, raw.slice(2));
	return raw.startsWith("/") ? normalize(raw) : join(cwd, raw);
};

const authCallback =
	(runtime: GitRuntime, preset?: GitAuth) =>
	async (_url: string, auth: GitAuth): Promise<GitAuth> => {
		if (preset?.username || preset?.password || preset?.headers) return { ...auth, ...preset };
		const showAuth = runtime.dialog?.WebAuth;
		if (!showAuth) throw new Error("Authentication required; no Terbium authentication dialog is available");
		return new Promise((resolve, reject) => {
			showAuth({
				title: "Git authentication",
				onOk: (username, password) => resolve({ ...auth, username, password }),
				onCancel: () => reject(new Error("Authentication was canceled")),
			});
		});
	};

const httpAdapter = (runtime: GitRuntime) => ({
	request: async (request: GitHttpRequest): Promise<GitHttpResponse> => {
		const headers = new Headers(request.headers);
		let body: BodyInit | undefined;
		if (request.body) {
			const chunks: Uint8Array[] = [];
			for await (const chunk of request.body) chunks.push(chunk);
			const size = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
			const bytes = new Uint8Array(size);
			let offset = 0;
			for (const chunk of chunks) {
				bytes.set(chunk, offset);
				offset += chunk.byteLength;
			}
			body = bytes;
		}
		const response = await runtime.libcurl.fetch(request.url, {
			method: request.method ?? "GET",
			headers,
			body,
			redirect: "follow",
		});
		const responseHeaders: Record<string, string> = {};
		response.headers.forEach((value, key) => {
			responseHeaders[key] = value;
		});
		return {
			url: response.url || request.url,
			method: request.method,
			headers: responseHeaders,
			body: (async function* () {
				yield new Uint8Array(await response.arrayBuffer());
			})(),
			statusCode: response.status,
			statusMessage: response.statusText,
		};
	},
});

const repoOptions = (runtime: GitRuntime, dir: string, auth?: GitAuth) => ({
	fs: window.tb.fs,
	dir,
	...(auth ? { onAuth: authCallback(runtime, auth) } : {}),
});

const statusText = async (runtime: GitRuntime, dir: string): Promise<string> => {
	const statuses = await git.statusMatrix(repoOptions(runtime, dir));
	if (!statuses.length) return `On branch ${await currentBranch(runtime, dir)}\n\nnothing to commit, working tree clean\n`;
	const lines = [`On branch ${await currentBranch(runtime, dir)}`, ""];
	const staged: string[] = [];
	const unstaged: string[] = [];
	const untracked: string[] = [];
	for (const [filepath, head, workdir, stage] of statuses) {
		if (head === 0 && workdir === 2 && stage === 0) untracked.push(filepath);
		else if (head !== stage) staged.push(`${stage === 0 ? "deleted" : head === 0 ? "new file" : "modified"}: ${filepath}`);
		if (head !== 0 && workdir !== head) unstaged.push(`${workdir === 0 ? "deleted" : "modified"}: ${filepath}`);
	}
	if (staged.length) lines.push("Changes to be committed:", ...staged.map(line => `  ${line}`), "");
	if (unstaged.length) lines.push("Changes not staged for commit:", ...unstaged.map(line => `  ${line}`), "");
	if (untracked.length) lines.push("Untracked files:", ...untracked.map(file => `  ${file}`), "");
	if (!staged.length && !unstaged.length && !untracked.length) lines.push("nothing to commit, working tree clean");
	return `${lines.join("\n")}\n`;
};

const currentBranch = async (runtime: GitRuntime, dir: string): Promise<string> => {
	try {
		return (await git.currentBranch(repoOptions(runtime, dir))) ?? "HEAD (detached)";
	} catch {
		return "HEAD";
	}
};

const findRepositoryRoot = async (start: string): Promise<string | undefined> => {
	let dir = normalize(start);
	while (true) {
		if (await window.tb.fs.promises.exists(join(dir, ".git"))) return dir;
		if (dir === "/") return undefined;
		dir = dirname(dir);
	}
};

const requireArg = (value: string | undefined, usage: string): string => {
	if (!value) throw new Error(`Usage: ${usage}`);
	return value;
};

const repoDirectory = (args: string[], cwd: string, home: string): { dir: string; values: string[] } => {
	const directoryIndex = args.findIndex(value => value.startsWith("--directory="));
	if (directoryIndex !== -1) {
		const option = args[directoryIndex];
		if (!option) return { dir: cwd, values: args };
		const dir = resolvePath(option.slice("--directory=".length), cwd, home);
		return { dir, values: args.filter((_, index) => index !== directoryIndex) };
	}
	const directoryFlag = args.findIndex(value => value === "-C" || value === "--directory");
	if (directoryFlag !== -1) {
		const dir = resolvePath(args[directoryFlag + 1], cwd, home);
		return { dir, values: args.filter((_, index) => index !== directoryFlag && index !== directoryFlag + 1) };
	}
	return { dir: cwd, values: args };
};

const output = (status = 0, stdout = ""): HostBinaryResult => ({ status, stdout });

type GitConfig = Record<string, string>;

const parseGlobalOptions = (args: string[]): { overrides: GitConfig; directory?: string; argv: string[]; error?: string } => {
	const overrides: GitConfig = {};
	let directory: string | undefined;
	let i = 0;
	while (args[i] === "-c" || args[i] === "-C") {
		const value = args[i + 1];
		if (args[i] === "-C") {
			if (!value) return { overrides, argv: [], error: "-C expects a <path> argument" };
			directory = value;
			i += 2;
			continue;
		}
		const separator = value?.indexOf("=") ?? -1;
		if (!value || separator <= 0) return { overrides, argv: [], error: "-c expects a <name>=<value> argument" };
		overrides[value.slice(0, separator).trim().toLowerCase()] = value.slice(separator + 1);
		i += 2;
	}
	return { overrides, directory, argv: args.slice(i) };
};

const configPath = async (runtime: GitRuntime): Promise<string> => `/apps/user/${await runtime.user.username()}/terminal/git.config`;

const readStoredConfig = async (runtime: GitRuntime): Promise<GitConfig> => {
	const path = await configPath(runtime);
	if (!(await window.tb.fs.promises.exists(path))) return {};
	try {
		const parsed: unknown = JSON.parse(await window.tb.fs.promises.readFile(path, "utf8"));
		return parsed && typeof parsed === "object" ? (parsed as GitConfig) : {};
	} catch {
		return {};
	}
};

const writeStoredConfig = async (runtime: GitRuntime, config: GitConfig): Promise<void> => {
	const path = await configPath(runtime);
	const dir = dirname(path);
	if (!(await window.tb.fs.promises.exists(dir))) await window.tb.fs.promises.mkdir(dir);
	await window.tb.fs.promises.writeFile(path, JSON.stringify(config, null, 2), "utf8");
};

const identityOf = (username: string, config: GitConfig): { name: string; email: string } => ({
	name: config["user.name"] || username,
	email: config["user.email"] || `${username}@terbiumon.top`,
});

const errorMessage = (error: unknown): string => {
	if (typeof error === "string") return error;
	if (!error || typeof error !== "object") return String(error);
	const detail = error as { message?: unknown; code?: unknown; data?: unknown; caller?: unknown };
	const parts: string[] = [];
	if (typeof detail.message === "string" && detail.message.length) parts.push(detail.message);
	if (typeof detail.code === "string" && detail.code.length) parts.push(`[${detail.code}]`);
	if (typeof detail.caller === "string" && detail.caller.length) parts.push(`in ${detail.caller}`);
	if (detail.data !== undefined && detail.data !== null) {
		const data = typeof detail.data === "string" ? detail.data : JSON.stringify(detail.data);
		if (data) parts.push(data);
	}
	return parts.join(" ") || Object.prototype.toString.call(error);
};

const run = async ({ args, cwd, env }: HostBinaryContext, write: (text: string) => void): Promise<HostBinaryResult> => {
	const runtime = api();
	const { overrides, directory, argv, error: optionError } = parseGlobalOptions(args);
	if (optionError) return { status: 1, stderr: `fatal: ${optionError}\n` };
	const command = argv[0] ?? "help";
	const rest = argv.slice(1);
	const home = homePath({ args, cwd, env });
	const workdir = directory === undefined ? resolvePath(cwd, "/", home) : resolvePath(directory, cwd, home);
	const message = (text: string): void => {
		write(`${text}\n`);
	};
	const progress = (text: string): void => {
		write(text);
	};
	try {
		const config: GitConfig = { ...(await readStoredConfig(runtime)), ...overrides };
		if (command === "--version" || command === "version") return output(0, `git version ${git.version()}\n`);
		if (command === "--help" || command === "-h" || command === "help") return output(0, HELP);
		if (command === "gui") {
			await runtime.system.openApp("com.tb.gitgui");
			return output(0, "Opening GitGUI app...\n");
		}
		if (command === "clone") {
			const url = requireArg(rest[0], "git clone <repository> [directory]");
			const target = resolvePath(rest[1] ?? basename(url.replace(/\.git$/, "")), workdir, home);
			if (await window.tb.fs.promises.exists(target)) throw new Error(`destination path '${target}' already exists`);
			await window.tb.fs.promises.mkdir(dirname(target));
			message(`Cloning into '${basename(target)}'...`);
			const auth = authCallback(runtime);
			const http = httpAdapter(runtime);
			await git.clone({
				fs: window.tb.fs,
				http,
				dir: target,
				url,
				singleBranch: true,
				depth: 1,
				onAuth: auth,
				onMessage: progress,
			});
			const identity = identityOf(await runtime.user.username(), config);
			await git.setConfig({ ...repoOptions(runtime, target), path: "user.name", value: identity.name });
			await git.setConfig({ ...repoOptions(runtime, target), path: "user.email", value: identity.email });
			return output(0, `Cloned ${url} into ${target}\n`);
		}
		if (command === "init") {
			const target = resolvePath(rest[0] ?? ".", workdir, home);
			await window.tb.fs.promises.mkdir(target);
			await git.init({ ...repoOptions(runtime, target), defaultBranch: "master" });
			return output(0, `Initialized empty Git repository in ${join(target, ".git")}/\n`);
		}
		if (command === "remote") {
			const action = rest[0];
			const dir = resolvePath(rest.find(value => value.startsWith("/")) ?? ".", workdir, home);
			if (action === "add") {
				const remoteName = requireArg(rest[1], "git remote add <name> <url>");
				const url = requireArg(rest[2], "git remote add <name> <url>");
				await git.addRemote(repoOptions(runtime, dir), { remote: remoteName, url });
				return output(0, "");
			}
			if (!action || action === "-v" || action === "--verbose") {
				const remotes = await git.listRemotes(repoOptions(runtime, dir));
				return output(0, remotes.map(remote => `${remote.remote}\t${remote.url} (fetch)\n${remote.remote}\t${remote.url} (push)`).join("\n") + (remotes.length ? "\n" : ""));
			}
			throw new Error("Usage: git remote [-v] | git remote add <name> <url>");
		}
		if (command === "status") return output(0, await statusText(runtime, resolvePath(rest[0] ?? ".", workdir, home)));
		if (command === "add") {
			const { dir, values } = repoDirectory(rest, workdir, home);
			if (!values.length) throw new Error("Nothing specified, nothing added.");
			for (const file of values) await git.add(repoOptions(runtime, dir), { filepath: file });
			return output(0, `Added ${values.map(file => `'${file}'`).join(" ")} to staging area\n`);
		}
		if (command === "rm") {
			const { dir, values } = repoDirectory(rest, workdir, home);
			if (!values.length) throw new Error("Usage: git rm <file>...");
			for (const file of values) await git.remove(repoOptions(runtime, dir), { filepath: file });
			return output(0, `Removed ${values.map(file => `'${file}'`).join(" ")} from the working tree and index\n`);
		}
		if (command === "commit") {
			let commitMessage: string | undefined;
			for (let i = 0; i < rest.length; i++) {
				if (rest[i] === "-m" || rest[i] === "--message") commitMessage = rest[++i];
				else if (rest[i] && !rest[i].startsWith("-")) commitMessage = rest[i];
			}
			commitMessage = requireArg(commitMessage, "git commit -m <message>");
			const identity = identityOf(await runtime.user.username(), config);
			const oid = await git.commit({
				...repoOptions(runtime, workdir),
				author: identity,
				committer: identity,
				message: commitMessage,
			});
			return output(0, `[${await currentBranch(runtime, workdir)} ${oid.slice(0, 7)}] ${commitMessage}\n`);
		}
		if (command === "checkout" || command === "switch") {
			const branch = requireArg(rest[0], "git checkout <branch>");
			const target = resolvePath(rest[1] ?? ".", workdir, home);
			await git.checkout({ ...repoOptions(runtime, target), ref: branch, onMessage: progress });
			return output(0, `Switched to branch '${branch}'\n`);
		}
		if (command === "fetch") {
			const remote = rest[0] && !rest[0].startsWith("-") ? rest[0] : "origin";
			const target = resolvePath(rest.find(value => value.startsWith("/")) ?? ".", workdir, home);
			const url = await git.getConfig({ ...repoOptions(runtime, target), path: `remote.${remote}.url` });
			if (!url) throw new Error(`'${remote}' does not appear to be a git repository`);
			await git.fetch({ ...repoOptions(runtime, target), http: httpAdapter(runtime), remote, onAuth: authCallback(runtime), onMessage: progress, tags: rest.includes("--tags") });
			return output(0, `Fetch successful from ${remote} (${url})\n`);
		}
		if (command === "pull") {
			const remote = rest[0] && !rest[0].startsWith("-") ? rest[0] : "origin";
			const branch = rest[1] && !rest[1].startsWith("/") && !rest[1].startsWith("-") ? rest[1] : undefined;
			const target = resolvePath(rest.find(value => value.startsWith("/")) ?? ".", workdir, home);
			const result = await git.pull({
				...repoOptions(runtime, target),
				http: httpAdapter(runtime),
				remote,
				...(branch ? { ref: branch } : {}),
				author: identityOf(await runtime.user.username(), config),
				onAuth: authCallback(runtime),
				onMessage: progress,
			});
			return output(0, result.alreadyUpToDate ? "Already up to date.\n" : "Pull successful.\n");
		}
		if (command === "push") {
			const remote = rest[0] && !rest[0].startsWith("-") ? rest[0] : "origin";
			const branch = rest[1] && !rest[1].startsWith("/") && !rest[1].startsWith("-") ? rest[1] : undefined;
			const target = resolvePath(rest.find(value => value.startsWith("/")) ?? ".", workdir, home);
			const result = await git.push({
				...repoOptions(runtime, target),
				http: httpAdapter(runtime),
				remote,
				...(branch ? { ref: branch } : {}),
				onAuth: authCallback(runtime),
				onMessage: progress,
			});
			return output(0, result.ok ? `Pushed to ${remote}.\n` : `Push to ${remote} completed with errors.\n`);
		}
		if (command === "config") {
			if (!rest.includes("--global")) throw new Error("only 'git config --global' is supported");
			const operands = rest.filter(value => !value.startsWith("-"));
			const stored = await readStoredConfig(runtime);
			if (rest.includes("--list") || rest.includes("-l"))
				return output(
					0,
					Object.entries(stored)
						.map(([key, value]) => `${key}=${value}\n`)
						.join(""),
				);
			const [key, value] = operands;
			if (!key) throw new Error("Usage: git config --global <key> [<value>]");
			if (value === undefined) return stored[key.toLowerCase()] === undefined ? output(1, "") : output(0, `${stored[key.toLowerCase()]}\n`);
			await writeStoredConfig(runtime, { ...stored, [key.toLowerCase()]: value });
			return output(0, "");
		}
		if (command === "rev-parse") {
			const root = await findRepositoryRoot(workdir);
			const queries: string[] = [];
			for (let i = 0; i < rest.length; i++) {
				const value = rest[i]!;
				if (value === "--abbrev-ref") {
					if (rest[i + 1] && !rest[i + 1]!.startsWith("-")) queries.push(`abbrev:${rest[++i]}`);
					else queries.push("abbrev:HEAD");
				} else queries.push(value);
			}
			const lines: string[] = [];
			for (const query of queries) {
				if (query === "--is-inside-work-tree") lines.push(root ? "true" : "false");
				else if (query === "--show-toplevel") {
					if (!root) throw new Error("not a git repository (or any of the parent directories): .git");
					lines.push(root);
				} else if (query === "--git-dir") {
					if (!root) throw new Error("not a git repository (or any of the parent directories): .git");
					lines.push(join(root, ".git"));
				} else if (query.startsWith("abbrev:")) {
					const ref = query.slice("abbrev:".length);
					if (ref === "HEAD") lines.push(await currentBranch(runtime, workdir));
					else lines.push(ref);
				} else if (query.startsWith("-")) {
					throw new Error(`unsupported rev-parse option: ${query}`);
				} else {
					if (!root) throw new Error("not a git repository (or any of the parent directories): .git");
					lines.push(await git.resolveRef({ ...repoOptions(runtime, root), ref: query }));
				}
			}
			return output(0, lines.map(line => `${line}\n`).join(""));
		}
		if (command === "log") {
			const commits = await git.log({ ...repoOptions(runtime, workdir), depth: 20 });
			return output(0, commits.map(entry => `commit ${entry.oid}\nAuthor: ${entry.commit.author.name} <${entry.commit.author.email}>\nDate:   ${new Date(entry.commit.author.timestamp * 1000).toISOString()}\n\n    ${entry.commit.message.trim()}\n`).join("\n"));
		}
		if (command === "branch") {
			const branches = await git.listBranches(repoOptions(runtime, workdir));
			const current = await currentBranch(runtime, workdir);
			return output(0, `${branches.map(branch => `${branch === current ? "*" : " "} ${branch}`).join("\n")}\n`);
		}
		return { status: 2, stderr: `git: '${command}' is not a git command. See 'git --help'.\n` };
	} catch (error) {
		return {
			status: 1,
			stderr: `fatal: ${errorMessage(error)}\n`,
		};
	}
};

export const gitBinary: StreamingHostBinary = (context: StreamingHostBinaryContext) => {
	const encoder = new TextEncoder();
	let stop!: (status: number) => void;
	const stopped = new Promise<number>(resolve => {
		stop = resolve;
	});
	let queue: Promise<void> = Promise.resolve();
	const write = (text: string): void => {
		queue = queue.then(() => context.stderr(encoder.encode(text)));
	};
	const work = (async (): Promise<number> => {
		const result = await run({ args: context.args, cwd: context.cwd, env: context.env }, write);
		await queue;
		if (result.stdout) await context.stdout(encoder.encode(result.stdout));
		if (result.stderr) await context.stderr(encoder.encode(result.stderr));
		return result.status ?? 0;
	})();
	return { exit: Promise.race([work, stopped]), kill: () => stop(130) };
};
export default gitBinary;
