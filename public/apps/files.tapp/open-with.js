import { extractZip } from "./fs-ops.js";
import { tb } from "./state.js";
import { getExt, readJSON } from "./utils.js";

let extensionsCache = null;
let handlersCache = null;

export async function loadExtensions() {
	if (extensionsCache) return extensionsCache;
	extensionsCache = (await readJSON("/apps/system/files.tapp/extensions.json")) || {};
	return extensionsCache;
}

export async function loadFileHandlers() {
	const settings = (await readJSON("/system/etc/terbium/settings.json")) || {};
	handlersCache = settings.fileAssociatedApps || {};
	return handlersCache;
}

export function invalidateFileHandlers() {
	handlersCache = null;
}

const SETTINGS_PATH = "/system/etc/terbium/settings.json";

async function loadDeclinedDefaultPrompts() {
	const settings = (await readJSON(SETTINGS_PATH)) || {};
	return Array.isArray(settings.declinedDefaultPrompts) ? settings.declinedDefaultPrompts : [];
}

async function declineDefaultPrompt(ext) {
	const settings = (await readJSON(SETTINGS_PATH)) || {};
	const declined = new Set(Array.isArray(settings.declinedDefaultPrompts) ? settings.declinedDefaultPrompts : []);
	declined.add(ext);
	settings.declinedDefaultPrompts = [...declined];
	await tb.fs.promises.writeFile(SETTINGS_PATH, JSON.stringify(settings, null, 2), "utf8");
}

function normalizeHandlerAppName(value) {
	return String(value || "")
		.trim()
		.toLowerCase()
		.replace(/[\s._-]+/g, "");
}

function isBuiltInOpenWithApp(appName) {
	const n = normalizeHandlerAppName(appName);
	return n === "texteditor" || n === "texteditortapp" || n === "mediaviewer" || n === "mediaviewertapp" || n === "browser" || n === "browsertapp" || n === "webview";
}

export function buildOpenWithHandlerOptions(handlers) {
	const entries = Object.entries(handlers || {});
	const seen = new Set();
	const options = [];
	for (const [type, app] of entries) {
		const handlerType = String(type || "")
			.trim()
			.toLowerCase();
		const appName = String(app || "").trim();
		if (!handlerType || !appName) continue;
		if (isBuiltInOpenWithApp(appName)) continue;
		const key = normalizeHandlerAppName(appName);
		if (!key || seen.has(key)) continue;
		seen.add(key);
		options.push({ text: appName, value: handlerType });
	}
	return options;
}

export function categoryForExt(ext, extensions) {
	if (extensions.image?.includes(ext)) return "image";
	if (extensions.video?.includes(ext)) return "video";
	if (extensions.audio?.includes(ext)) return "audio";
	if (extensions.pdf?.includes(ext)) return "pdf";
	if (extensions.text?.includes(ext)) return "text";
	return null;
}

export async function openFile(path, opts = {}) {
	const name = opts.name || path.split("/").pop();
	const ext = getExt(name);
	const extensions = await loadExtensions();
	const handlers = await loadFileHandlers();

	if (ext === "tapp.zip") {
		await installTappZip(path);
		return;
	}

	if (extensions.extractables?.includes(ext) || ext === "app.zip" || ext === "lib.zip") {
		const target = path.replace(/\.zip$/i, "");
		const fileName = path.split("/").pop();
		await tb.notification.Installing(
			{
				message: `Extracting ${fileName}...`,
				application: "Files",
				iconSrc: "/fs/apps/system/files.tapp/icon.svg",
			},
			async () => {
				await extractZip(path, target);
			},
			{ message: `${fileName} extracted successfully!` },
			{ message: `Failed to extract ${fileName}` },
		);
		opts.onAfterExtract?.();
		return;
	}

	const category = categoryForExt(ext, extensions);
	if (handlers[ext] || (category && handlers[category])) {
		await tb.file.handler.openFile(path, ext);
		return;
	}
	if (category) {
		await tb.file.handler.openFile(path, category);
		return;
	}

	await showOpenWithDialog(path, extensions, handlers);
}

export async function showOpenWithDialog(path, extensions, handlers) {
	const exts = extensions || (await loadExtensions());
	const hndlrs = handlers || (await loadFileHandlers());
	const hands = buildOpenWithHandlerOptions(hndlrs);
	const name = path.split("/").pop();
	const ext = getExt(name);
	const rememberDefault = async appName => {
		if ((await loadDeclinedDefaultPrompts()).includes(ext)) return;
		let answered = false;
		await tb.dialog.Permissions({
			title: "Set default application",
			message: `Use ${appName} as the default application for .${ext} files?`,
			onOk: async () => {
				answered = true;
				await tb.file.handler.addHandler(appName, ext);
				invalidateFileHandlers();
				setTimeout(() => {
					tb.file.handler.openFile(path, ext);
				}, 125)
			},
			onCancel: async () => {
				answered = true;
				await declineDefaultPrompt(ext);
				setTimeout(() => {
					tb.file.handler.openFile(path, ext);
				}, 125)
			},
		});
		// Permissions dialogs can be dismissed by clicking outside as well.
		// Treat any non-confirmation as a decline to avoid repeatedly prompting.
		if (!answered) await declineDefaultPrompt(ext);
	};
	await tb.dialog.Select({
		title: `Select an application to open: ${name}`,
		options: [{ text: "Text Editor", value: "text" }, { text: "Media Viewer", value: "media" }, { text: "Webview", value: "webview" }, ...hands, { text: "Other", value: "other" }],
		onOk: async val => {
			switch (val) {
				case "text":
					tb.file.handler.openFile(path, ext);
					await rememberDefault("text-editor");
					break;
				case "media": {
					const ext = getExt(name);
					const cat = categoryForExt(ext, exts) || "image";
					tb.file.handler.openFile(path, ext);
					await rememberDefault("media-viewer");
					break;
				}
				case "webview":
					tb.file.handler.openFile(path, ext);
					await rememberDefault("browser");
					break;
				case "other":
					tb.dialog.DirectoryBrowser({
						title: "Select an application",
						filter: ".tapp",
							onOk: async appPath => {
								try {
									const app = JSON.parse(await tb.fs.promises.readFile(`${appPath}/.tbconfig`, "utf8"));
									tb.window.create({ ...app.wmArgs, message: { type: "process", path } });
									const appName = typeof app.title === "string" ? app.title : app.title?.text || app.name || appPath.split("/").pop();
									await rememberDefault(appName);
							} catch (e) {
								console.error(e);
							}
						},
					});
					break;
				default:
					if (hands.length === 0) tb.file.handler.openFile(path, "text");
					else {
						const selected = hands.find(option => option.value === val);
						if (selected) {
							await tb.system.openApp(selected.text, { message: { type: "process", path } });
							await rememberDefault(selected.text);
						}
					}
					break;
			}
		},
	});
}

async function installTappZip(path) {
	try {
		await tb.dialog.Permissions({
			title: "Install application",
			message: `Would you like to install the application: ${path}?`,
			onOk: async () => {
				const user = sessionStorage.getItem("currAcc");
				const appName = path
					.replace(`/home/${user}/`, "")
					.replace(/\//g, ".")
					.replace(/\.zip$/, "");

				await tb.notification.Installing(
					{
						message: `Installing ${appName}...`,
						application: "Files",
						iconSrc: "/fs/apps/system/files.tapp/icon.svg",
					},
					async () => {
						const targetDir = `/apps/user/${user}/${appName}`;
						await extractZip(path, targetDir);
						const appConf = await tb.fs.promises.readFile(`${targetDir}/.tbconfig`, "utf8");
						const appData = JSON.parse(appConf);
						await tb.launcher.addApp({
							name: appData.title,
							icon: appData.icon?.includes("http") ? appData.icon : `/fs/${targetDir}/${appData.icon}`,
							title: appData.wmArgs.title,
							src: `/fs/${targetDir}/${appData.wmArgs.src}`,
							size: appData.wmArgs.size,
							single: appData.wmArgs.single,
							resizable: appData.wmArgs.resizable,
							controls: appData.wmArgs.controls,
							message: appData.wmArgs.message,
							snapable: appData.wmArgs.snapable,
							advanced: appData.wmArgs.advanced,
							user,
						});
						try {
							const apps = JSON.parse(await tb.fs.promises.readFile("/apps/installed.json", "utf8"));
							apps.push({ name: appName, user, config: `/apps/user/${user}/${appName}/.tbconfig` });
							await tb.fs.promises.writeFile("/apps/installed.json", JSON.stringify(apps));
						} catch {
							await tb.fs.promises.writeFile("/apps/installed.json", JSON.stringify([{ name: appName, user, config: `/apps/user/${user}/${appName}/.tbconfig` }]));
						}
					},
					{ message: `${appName} installed successfully!` },
					{ message: `Failed to install ${appName}` },
				);
			},
		});
	} catch (e) {
		tb.dialog.Alert({ title: "Unexpected Error", message: `Failed to install: ${e}` });
	}
}
