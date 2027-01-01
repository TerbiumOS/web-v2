// @ts-expect-error types
import type { SpawnOptions } from "@nightnetwork/dusk";
import * as fflate from "fflate";
import { net as libcurl } from "./nova";
import apps from "../apps.json";
import { hash } from "../hash.json";
import paths from "../installer.json";
import pwd from "./apis/Crypto";
import { setDialogFn } from "./apis/Dialogs";
import { hideFn, isExistingFn, setMusicFn, setVideoFn } from "./apis/Mediaisland";
import { dismissNotifFn, setNotifFn } from "./apis/Notifications";
import { registry } from "./apis/Registry";
import { System } from "./apis/System";
import { addStartupProc, disableProc, enableProc, launchProcs, removeStartupProc } from "./apis/utils/startupHandler";
import { TSLParser } from "./apis/utils/TSLParser";
import { auth, getinfo, setinfo } from "./apis/utils/tauth";
import { XOR } from "./apis/Xor";
import { type AppIslandProps, clearControls, clearInfo, updateControls } from "./gui/AppIsland";
import type { TDockItem } from "./gui/Dock";
import { createWindow } from "./gui/WindowArea";
import { Lemonade } from "./lemonade";
import { AliceWM } from "./liquor/AliceWM";
import { Anura } from "./liquor/Anura";
import { LocalFS } from "./liquor/api/LocalFS";
import { ExternalApp } from "./liquor/coreapps/ExternalApp";
import { ExternalLib } from "./liquor/libs/ExternalLib";
import { WebContainerShim } from "./Node/compatibility/nodeShim";
import { getDuskInstance, getServerRegistry, initializeDusk, stopDusk } from "./Node/runtimes/Dusk/duskRuntime";
import { useWindowStore } from "./Store";
import { ScramjetHandler } from "./scramjet-handler";
import { type COM, type cmprops, type dialogProps, fileExists, type launcherProps, type MediaProps, type NotificationProps, type SysSettings, type User, type UserSettings, type WindowConfig, wispServerUrl } from "./types";
import { vFS } from "./vFS";

const { Controller } = $scramjetController;

const system = new System();
const pw = new pwd();

function stableStringify(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
	if (value && typeof value === "object") {
		return `{${Object.entries(value as Record<string, unknown>)
			.sort(([left], [right]) => left.localeCompare(right))
			.map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`)
			.join(",")}}`;
	}
	return JSON.stringify(value);
}
declare global {
	const tb: COM;
	interface Window {
		tb: COM;
		Filer: FilerType;
	}
	var sjint: boolean;
}

export default async function Api() {
	window.sjint = true;
	window.tb = {
		registry: registry,
		sh: window.tb.sh,
		buffer: window.tb.buffer,
		battery: {
			async showPercentage() {
				const settings: UserSettings = JSON.parse(await window.tb.fs.promises.readFile(`/home/${await window.tb.user.username()}/settings.json`, "utf8"));
				settings["battery-percent"] = true;
				await window.tb.fs.promises.writeFile(`/home/${await window.tb.user.username()}/settings.json`, JSON.stringify(settings));
				window.dispatchEvent(new CustomEvent("controlBatteryPercentVisibility", { detail: true }));
				return "Success";
			},
			async hidePercentage() {
				const settings: UserSettings = JSON.parse(await window.tb.fs.promises.readFile(`/home/${await window.tb.user.username()}/settings.json`, "utf8"));
				settings["battery-percent"] = false;
				await window.tb.fs.promises.writeFile(`/home/${await window.tb.user.username()}/settings.json`, JSON.stringify(settings));
				window.dispatchEvent(new CustomEvent("controlBatteryPercentVisibility", { detail: false }));
				return "Success";
			},
			async canUse() {
				if ("BatteryManager" in window) {
					const battery = await navigator.getBattery();
					return !!battery;
				}
				return false;
			},
		},
		launcher: {
			async addApp(props: launcherProps) {
				const apps: any = JSON.parse(await window.tb.fs.promises.readFile("/system/var/terbium/start.json", "utf8"));
				if (!props.name) throw new Error("Name is required");
				if (!props.icon) throw new Error("Icon is required");
				if (!Array.isArray(apps.system_apps)) apps.system_apps = [];
				const normalizeName = (value: unknown) =>
					String(value ?? "")
						.replace(/[^a-zA-Z0-9]/g, "")
						.toLowerCase();
				const targetName = normalizeName(props.name);
				const existingIndex = apps.system_apps.findIndex((app: any) => normalizeName(app.name || app.title) === targetName);
				if (existingIndex !== -1) {
					const refreshed = { ...apps.system_apps[existingIndex], ...props };
					apps.system_apps = apps.system_apps.filter((app: any) => normalizeName(app.name || app.title) !== targetName);
					apps.system_apps.push(refreshed);
				} else {
					apps.system_apps.push(props);
				}
				await window.tb.fs.promises.writeFile("/system/var/terbium/start.json", JSON.stringify(apps, null, 2));
				window.dispatchEvent(new Event("updApps"));
				return true;
			},
			async removeApp(name: string) {
				if (!name) throw new Error("Name is required");
				const data: any = JSON.parse(await window.tb.fs.promises.readFile("/system/var/terbium/start.json", "utf8"));
				const apps = data.system_apps;
				const realName = String(name)
					.replace(/[^a-zA-Z0-9]/g, "")
					.toLowerCase();
				if (!Array.isArray(apps)) throw new Error("Launcher app list is invalid");
				const appIndex = apps.findIndex((app: any) => {
					const n =
						app.name || app.title
							? String(app.name || app.title)
									.replace(/[^a-zA-Z0-9]/g, "")
									.toLowerCase()
							: "";
					return n === realName;
				});
				if (appIndex !== -1) {
					for (let index = apps.length - 1; index >= 0; index--) {
						const entryName = String(apps[index].name || apps[index].title || "")
							.replace(/[^a-zA-Z0-9]/g, "")
							.toLowerCase();
						if (entryName === realName) apps.splice(index, 1);
					}
				} else {
					throw new Error(`App with name '${name}' not found`);
				}
				await window.tb.fs.promises.writeFile("/system/var/terbium/start.json", JSON.stringify(data, null, 2));
				window.dispatchEvent(new Event("updApps"));
				return true;
			},
		},
		theme: {
			async get() {
				return JSON.parse(await window.tb.fs.promises.readFile("/system/etc/terbium/settings.json", "utf8")).theme;
			},
			async set(data: string) {
				return new Promise(async resolve => {
					const settings: SysSettings = JSON.parse(await window.tb.fs.promises.readFile("/system/etc/terbium/settings.json", "utf8"));
					settings.theme = data;
					await window.tb.fs.promises.writeFile("/system/etc/terbium/settings.json", JSON.stringify(settings), "utf8");
					resolve(true);
				});
			},
		},
		desktop: {
			preferences: {
				async setTheme(color: string) {
					color.toString().includes('"') ? (color = color.replace(/"/g, "")) : (color = color);
					document.body.setAttribute("theme", color);
					const settings: SysSettings = JSON.parse(await window.tb.fs.promises.readFile("/system/etc/terbium/settings.json", "utf8"));
					settings.theme = color;
					await window.tb.fs.promises.writeFile("/system/etc/terbium/settings.json", JSON.stringify(settings), "utf8");
				},
				async theme() {
					const settings: SysSettings = JSON.parse(await window.tb.fs.promises.readFile("/system/etc/terbium/settings.json", "utf8"));
					return settings.theme;
				},
				async setAccent(color: string) {
					const settings: UserSettings = JSON.parse(await window.tb.fs.promises.readFile(`/home/${await window.tb.user.username()}/settings.json`, "utf8"));
					settings.accent = color;
					await window.tb.fs.promises.writeFile(`/home/${await window.tb.user.username()}/settings.json`, JSON.stringify(settings), "utf8");
				},
				async getAccent() {
					return JSON.parse(await window.tb.fs.promises.readFile(`/home/${await window.tb.user.username()}/settings.json`, "utf8")).accent;
				},
			},
			wallpaper: {
				async set(path: string) {
					const settings: UserSettings = JSON.parse(await window.tb.fs.promises.readFile(`/home/${await window.tb.user.username()}/settings.json`, "utf8"));
					settings.wallpaper = path;
					await window.tb.fs.promises.writeFile(`/home/${await window.tb.user.username()}/settings.json`, JSON.stringify(settings));
					window.dispatchEvent(new Event("updWallpaper"));
				},
				async contain() {
					const settings: UserSettings = JSON.parse(await window.tb.fs.promises.readFile(`/home/${await window.tb.user.username()}/settings.json`, "utf8"));
					settings.wallpaperMode = "contain";
					await window.tb.fs.promises.writeFile(`/home/${await window.tb.user.username()}/settings.json`, JSON.stringify(settings), "utf8");
					window.dispatchEvent(new Event("updWallpaper"));
				},
				async stretch() {
					const settings: UserSettings = JSON.parse(await window.tb.fs.promises.readFile(`/home/${await window.tb.user.username()}/settings.json`, "utf8"));
					settings.wallpaperMode = "stretch";
					await window.tb.fs.promises.writeFile(`/home/${await window.tb.user.username()}/settings.json`, JSON.stringify(settings), "utf8");
					window.dispatchEvent(new Event("updWallpaper"));
				},
				async cover() {
					const settings: UserSettings = JSON.parse(await window.tb.fs.promises.readFile(`/home/${await window.tb.user.username()}/settings.json`, "utf8"));
					settings.wallpaperMode = "cover";
					await window.tb.fs.promises.writeFile(`/home/${await window.tb.user.username()}/settings.json`, JSON.stringify(settings), "utf8");
					window.dispatchEvent(new Event("updWallpaper"));
				},
				async fillMode() {
					return new Promise(async resolve => {
						resolve(JSON.parse(await window.tb.fs.promises.readFile(`/home/${await window.tb.user.username()}/settings.json`, "utf8")).wallpaperMode);
					});
				},
			},
			dock: {
				async pin(app: TDockItem) {
					const apps: Array<TDockItem> = JSON.parse(await window.tb.fs.promises.readFile("/system/var/terbium/dock.json"));
					apps.push(app);
					await window.tb.fs.promises.writeFile("/system/var/terbium/dock.json", JSON.stringify(apps));
					window.dispatchEvent(new Event("updPins"));
					return "Success";
				},
				async unpin(app: string) {
					let apps: Array<TDockItem> = JSON.parse(await window.tb.fs.promises.readFile("/system/var/terbium/dock.json"));
					const appExists = apps.some(appIndex => appIndex.title === app);
					if (!appExists) {
						throw new Error(`App with title "${app}" not found in the dock.`);
					}
					apps = apps.filter(appIndex => appIndex.title !== app);
					apps.filter(appIndex => appIndex.title !== app);
					await window.tb.fs.promises.writeFile("/system/var/terbium/dock.json", JSON.stringify(apps));
					window.dispatchEvent(new Event("updPins"));
					return "Success";
				},
			},
		},
		window: {
			getId() {
				return useWindowStore.getState().currentPID;
			},
			create(props: any) {
				createWindow(props);
			},
			content: {
				get() {
					return new Promise(resolve => {
						const getContent = (e: CustomEvent) => {
							window.removeEventListener("curr-win-content", getContent as EventListener);
							resolve(e.detail);
						};
						window.addEventListener("curr-win-content", getContent as EventListener);
						window.dispatchEvent(new CustomEvent("get-content", { detail: useWindowStore.getState().currentPID }));
					});
				},
				set(html: string | HTMLElement) {
					const msg = {
						currWin: useWindowStore.getState().currentPID,
						content: html,
					};
					window.dispatchEvent(new CustomEvent("upd-wincont", { detail: JSON.stringify(msg) }));
				},
			},
			titlebar: {
				setColor(hex: string) {
					const msg = {
						currWin: useWindowStore.getState().currentPID,
						color: hex,
					};
					window.dispatchEvent(new CustomEvent("upd-winbarcol", { detail: JSON.stringify(msg) }));
				},
				setText(text: string) {
					const msg = {
						currWin: useWindowStore.getState().currentPID,
						txt: text,
					};
					window.dispatchEvent(new CustomEvent("upd-winbartxt", { detail: JSON.stringify(msg) }));
				},
				setBackgroundColor(hex: string) {
					const msg = {
						currWin: useWindowStore.getState().currentPID,
						color: hex,
					};
					window.dispatchEvent(new CustomEvent("upd-winbarbg", { detail: JSON.stringify(msg) }));
				},
			},
			island: {
				addControl(args: AppIslandProps) {
					if (!args.text) throw new Error("text is required");
					if (!args.click) throw new Error("click function is required");
					if (!args.appname) throw new Error("appname is required");
					if (!args.id) throw new Error("control_id is required");
					updateControls({
						text: args.text,
						appname: args.appname,
						id: args.id,
						click: () => {
							if (args.click) {
								args.click();
							}
						},
					});
				},
				removeControl(control_id: string) {
					if (!control_id) throw new Error("control_id is required");
					clearControls(control_id);
				},
			},
			changeSrc(src: string) {
				const currWin = useWindowStore.getState().currentPID;
				window.dispatchEvent(new CustomEvent("upd-src", { detail: JSON.stringify({ pid: currWin, url: src }) }));
			},
			reload() {
				const currWin = useWindowStore.getState().currentPID;
				window.dispatchEvent(new CustomEvent("reload-win", { detail: currWin }));
			},
			minimize() {
				const currWin = useWindowStore.getState().currentPID;
				window.dispatchEvent(new CustomEvent("min-win", { detail: currWin }));
			},
			maximize() {
				const currWin = useWindowStore.getState().currentPID;
				window.dispatchEvent(new CustomEvent("max-win", { detail: currWin }));
			},
			close() {
				const currWin = useWindowStore.getState().currentPID;
				clearInfo();
				useWindowStore.getState().killWindow(currWin);
			},
		},
		contextmenu: {
			create(props: cmprops) {
				let adjustedX = props.x;
				let adjustedY = props.y;
				let shouldAdjust = false;
				if (props.iframe === true) {
					shouldAdjust = true;
				} else if (props.iframe === false) {
					shouldAdjust = false;
				} else {
					try {
						const stack = new Error().stack || "";
						const isCalledFromIframe =
							stack.includes("about:srcdoc") ||
							/at\s+.*?\/apps\/.*?\.tapp\//.test(stack) ||
							stack.split("\n").some(line => {
								return line.includes("blob:") || line.includes("/apps/");
							});
						shouldAdjust = isCalledFromIframe;
					} catch (err) {
						console.warn("Could not detect iframe context for context menu:", err);
					}
				}
				if (shouldAdjust) {
					try {
						const currentPID = useWindowStore.getState().currentPID;
						const windows = useWindowStore.getState().windows;
						if (currentPID && windows) {
							const windowConfig = windows.find((w: any) => w.pid === currentPID);
							if (windowConfig?.wid && windowConfig?.src) {
								const windowElement = document.getElementById(windowConfig.wid);
								if (windowElement) {
									const iframe = windowElement.querySelector("iframe");
									if (iframe) {
										const rect = iframe.getBoundingClientRect();
										adjustedX = props.x + rect.left;
										adjustedY = props.y + rect.top;
									}
								}
							}
						}
					} catch (err) {
						console.warn("Could not calculate iframe offset for context menu:", err);
					}
				}
				window.dispatchEvent(
					new CustomEvent("ctxm", {
						detail: {
							props: {
								titlebar: props.titlebar || false,
								x: adjustedX,
								y: adjustedY,
								options: props.options,
							},
						},
					}),
				);
			},
			close() {
				window.dispatchEvent(new Event("close-ctxm"));
			},
		},
		user: {
			async username() {
				try {
					const username = JSON.parse(await window.tb.fs.promises.readFile(`/home/${sessionStorage.getItem("currAcc")}/user.json`, "utf8")).username;
					return username || "Guest";
				} catch (error) {
					console.error("Error Fetching username:", error);
					return "Guest";
				}
			},
			async pfp() {
				try {
					return JSON.parse(await window.tb.fs.promises.readFile(`/home/${sessionStorage.getItem("currAcc")}/user.json`, "utf8")).pfp || "/assets/img/defualt - blue.png";
				} catch (error) {
					console.error("Error Fetching pfp:", error);
					return "/assets/img/defualt - blue.png";
				}
			},
		},
		proxy: {
			async get() {
				const settings: UserSettings = JSON.parse(await window.tb.fs.promises.readFile(`/home/${await window.tb.user.username()}/settings.json`, "utf8"));
				return settings.proxy;
			},
			async set(proxy: "Ultraviolet" | "Scramjet") {
				const settings: UserSettings = JSON.parse(await window.tb.fs.promises.readFile(`/home/${await window.tb.user.username()}/settings.json`, "utf8"));
				settings.proxy = proxy;
				await window.tb.fs.promises.writeFile(`/home/${await window.tb.user.username()}/settings.json`, JSON.stringify(settings, null, 2), "utf8");
				window.tb.proxy.updateSWs();
				return true;
			},
			async updateSWs() {
				await navigator.serviceWorker.getRegistrations().then(registrations => {
					registrations.forEach(registration => {
						registration.unregister().catch(error => {
							console.error("Error unregistering service worker:", error);
						});
					});
				});
				const sw = await navigator.serviceWorker.register("/anura-sw.js");
				const settings: UserSettings = JSON.parse(await window.tb.fs.promises.readFile(`/home/${await window.tb.user.username()}/settings.json`));
				const scramjetHandler = new ScramjetHandler(Controller, sw, window.__scramjet$config, window.__scramjet$flags);
				scramjetHandler.setTransports();
				// @ts-expect-error
				window.scramjetTb = scramjetHandler;
				if (settings.wispServer === null) {
					window.tb.libcurl.set_websocket(wispServerUrl);
				} else {
					window.tb.libcurl.set_websocket(settings.wispServer);
				}
				return true;
			},
			async encode(url: string, encoder: string) {
				if (encoder === "xor" || encoder === "XOR") {
					const enc = await XOR.encode(url);
					return enc;
				}
				throw new Error("Encoder not found");
				// Stubbed for future addition of say AES
			},
			async decode(url: string, decoder: string) {
				if (decoder === "xor" || decoder === "XOR") {
					const dec = await XOR.decode(url);
					return dec;
				}
				throw new Error("Encoder not found");
				// Stubbed for future addition of say AES
			},
		},
		notification: {
			async Message(props: NotificationProps) {
				const settingsData = await window.tb.fs.promises.readFile(`/home/${sessionStorage.getItem("currAcc")}/settings.json`, "utf8");
				const settings: UserSettings = JSON.parse(settingsData);
				if (settings.notificationMode === "dnd") return;
				if (settings.notificationMode === "snooze-10") {
					if (settings.notificationSnoozeUntil && Date.now() < settings.notificationSnoozeUntil) {
						return;
					}
				}
				if (settings.notificationMode === "allow-apps") {
					if (!settings.notificationAllowList?.includes(props.application)) {
						return;
					}
				}
				setNotifFn("message", props);
			},
			async Toast(props: NotificationProps) {
				const settingsData = await window.tb.fs.promises.readFile(`/home/${sessionStorage.getItem("currAcc")}/settings.json`, "utf8");
				const settings: UserSettings = JSON.parse(settingsData);
				if (settings.notificationMode === "dnd") return;
				if (settings.notificationMode === "snooze-10") {
					if (settings.notificationSnoozeUntil && Date.now() < settings.notificationSnoozeUntil) {
						return;
					}
				}
				if (settings.notificationMode === "allow-apps") {
					if (!settings.notificationAllowList?.includes(props.application)) {
						return;
					}
				}
				setNotifFn("toast", props);
			},
			async Installing<T>(props: NotificationProps, task?: Promise<T> | (() => Promise<T>), doneToast?: Partial<NotificationProps> | null, failToast?: Partial<NotificationProps> | null) {
				const settingsData = await window.tb.fs.promises.readFile(`/home/${sessionStorage.getItem("currAcc")}/settings.json`, "utf8");
				const settings: UserSettings = JSON.parse(settingsData);
				if (settings.notificationMode === "dnd") return;
				if (settings.notificationMode === "snooze-10") {
					if (settings.notificationSnoozeUntil && Date.now() < settings.notificationSnoozeUntil) {
						return;
					}
				}
				if (settings.notificationMode === "allow-apps") {
					if (!settings.notificationAllowList?.includes(props.application)) {
						return;
					}
				}
				if (!task) {
					setNotifFn("installing", props);
					return;
				}
				const notifId = setNotifFn("installing", props);
				const runTask = typeof task === "function" ? task() : task;
				return Promise.resolve(runTask)
					.then(result => {
						dismissNotifFn(notifId);
						if (doneToast !== null) {
							setNotifFn("toast", {
								application: doneToast?.application || props.application,
								iconSrc: doneToast?.iconSrc || props.iconSrc,
								message: doneToast?.message || `${props.message} complete`,
								time: doneToast?.time,
							});
						}
						return result;
					})
					.catch(error => {
						dismissNotifFn(notifId);
						if (failToast !== null) {
							setNotifFn("toast", {
								application: failToast?.application || props.application,
								iconSrc: failToast?.iconSrc || props.iconSrc,
								message: failToast?.message || `${props.message} failed`,
								time: failToast?.time,
							});
						}
						throw error;
					});
			},
		},
		dialog: {
			Alert(props: dialogProps) {
				setDialogFn("alert", props);
			},
			Message(props: dialogProps) {
				setDialogFn("message", props);
			},
			Select(props: dialogProps) {
				setDialogFn("select", props);
			},
			Auth(props: dialogProps, options: { sudo: boolean }) {
				setDialogFn("auth", props, options);
			},
			Permissions(props: dialogProps) {
				setDialogFn("permissions", props);
			},
			FileBrowser(props: dialogProps) {
				setDialogFn("filebrowser", props);
			},
			DirectoryBrowser(props: dialogProps) {
				setDialogFn("directorybrowser", props);
			},
			SaveFile(props: dialogProps) {
				setDialogFn("savefile", props);
			},
			Cropper(props: dialogProps) {
				setDialogFn("cropper", props);
			},
			WebAuth(props: dialogProps) {
				setDialogFn("webauth", props);
			},
		},
		system: {
			version: () => {
				return system.version("string");
			},
			instance: system.instance,
			edition: system.edition,
			openApp: async (pkg: string, options?: Partial<WindowConfig>) => {
				const apps = JSON.parse(await window.tb.fs.promises.readFile("/apps/installed.json", "utf8"));
				const app = apps.find((a: any) => a.name.toLowerCase() === pkg.toLowerCase());
				if (!app) throw new Error(`App "${pkg}" not found`);
				let type: "anura" | "terbium";
				if (app.config.endsWith("manifest.json") || app.config.endsWith(`${pkg}.json`)) {
					type = "anura";
				} else {
					type = "terbium";
				}
				let config: any;
				if (type === "anura") {
					let aPath = app.config;
					if (aPath.endsWith("manifest.json")) {
						aPath = aPath.replace(/manifest\.json$/, "");
						config = JSON.parse(await window.tb.fs.promises.readFile(app.config, "utf8"));
					} else if (aPath.endsWith(`${pkg}.json`)) {
						config = JSON.parse(await window.tb.fs.promises.readFile(app.config, "utf8")).manifest;
						aPath = aPath.replace(new RegExp(`${pkg}\\.json$`), "");
					}
					const src = config.index || config.src || "index.html";
					config.title = config.name;
					config.src = src.startsWith(".") || src.startsWith("/") ? `/fs${aPath}${src.replace(/^\.\//, "")}` : `/fs${aPath}${src}`;
					config.icon = config.icon ? (config.icon.startsWith(".") || config.icon.startsWith("/") ? `/fs${aPath}${config.icon.replace(/^\.\//, "")}` : `/fs${aPath}${config.icon}`) : undefined;
				} else {
					const conf: WindowConfig = JSON.parse(await window.tb.fs.promises.readFile(app.config, "utf8")).wmArgs || JSON.parse(await window.tb.fs.promises.readFile(app.config, "utf8")).config;
					const aPath = app.config.replace(/[^/]+$/, "");
					let src = conf.src || "index.html";
					if (src.startsWith("./")) {
						src = `/fs${aPath}${src.slice(2)}`;
					} else if (!src.startsWith("/")) {
						src = `/fs${aPath}${src}`;
					}
					conf.src = src;
					let icon = conf.icon || "icon.png";
					if (icon.startsWith("./")) {
						icon = `/fs${aPath}${icon.slice(2)}`;
					} else if (!icon.startsWith("/")) {
						icon = `/fs${aPath}${icon}`;
					}
					conf.icon = icon;
					config = conf;
				}
				window.tb.window.create({ ...options, ...config });
			},
			download: async (url: string, location: string) => {
				try {
					const response: Response = await window.tb.libcurl.fetch(url);
					if (!response.ok) {
						throw new Error(`Failed to download the file. Status: ${response.status}`);
					}
					const content = await response.arrayBuffer();
					await window.tb.fs.promises.writeFile(location, window.tb.buffer.from(content), "arraybuffer");
					console.log(`File saved successfully at: ${location}`);
				} catch (error) {
					console.error(error);
				}
			},
			exportfs: async (startPath = "/", filename = "tbfs.backup.zip") => {
				const files: Record<string, Uint8Array> = {};
				const normalizeZipPath = (p: string) => p.replace(/^\/+/, "");
				const toUint8 = (raw: any): Uint8Array => {
					if (raw instanceof Uint8Array) return raw;
					if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
					if (typeof raw === "string") return new TextEncoder().encode(raw);
					if (raw?.buffer instanceof ArrayBuffer) return new Uint8Array(raw.buffer);
					return new Uint8Array(raw);
				};
				const walk = async (fsPath: string, zipPrefix: string) => {
					try {
						const stat = await window.tb.fs.promises.stat(fsPath);
						if (stat?.type === "DIRECTORY") {
							const entries = await window.tb.fs.promises.readdir(fsPath);
							const dirName = normalizeZipPath(zipPrefix);
							if (entries.length === 0 && dirName) {
								files[dirName.endsWith("/") ? dirName : `${dirName}/`] = new Uint8Array(0);
							}
							await Promise.all(
								entries.map(async entry => {
									const childFsPath = `${fsPath.endsWith("/") ? fsPath : `${fsPath}/`}${entry}`;
									const childZipPath = zipPrefix ? `${zipPrefix}/${entry}` : entry;
									await walk(childFsPath, childZipPath);
								}),
							);
						} else {
							const raw = await window.tb.fs.promises.readFile(fsPath, "arraybuffer");
							const name = normalizeZipPath(zipPrefix || fsPath.split("/").pop() || "file");
							files[name] = toUint8(raw);
						}
					} catch (err) {
						console.warn("exportfs: skipping path", fsPath, err);
					}
				};
				try {
					const normalizedStart = normalizeZipPath(startPath);
					await walk(startPath, normalizedStart === "" || normalizedStart === "." ? "" : normalizedStart);
					const zipped = fflate.zipSync(files, { level: 1 });
					const blob = new Blob([zipped], { type: "application/zip" });
					const url = URL.createObjectURL(blob);
					const a = document.createElement("a");
					a.href = url;
					a.download = filename;
					a.click();
					setTimeout(() => URL.revokeObjectURL(url), 100);
					return url;
				} catch (err) {
					console.error("exportfs failed", err);
					throw err;
				}
			},
			scanintegrity: async () => {
				const invalid = [];
				for (const path of paths) {
					if (path.toString().endsWith("/")) continue;
					if (path.toString().includes("browser.tapp/") && !path.toString().endsWith("browser.tapp/index.json")) continue;
					const content = await window.tb.fs.promises.readFile(`/apps/system/${path.toString()}`, "utf8");
					const remoteContent = await fetch(`/apps/${path.toString()}`);
					const remoteText = await remoteContent.text();
					if (content !== remoteText) {
						invalid.push(`/apps/system/${path.toString()}`);
					}
				}
				const systemFiles = ["/system/etc/terbium/settings.json", "/system/var/terbium/dock.json", "/system/var/terbium/start.json", "/system/etc/terbium/file-icons.json"];
				for (const file of systemFiles) {
					if (!(await fileExists(file))) {
						invalid.push(file);
					}
				}
				return invalid;
			},
			TSLParser: new TSLParser(),
			users: {
				async list() {
					const usersDir = await window.tb.fs.promises.readdir("/home/");
					const users: string[] = [];
					for (const user of usersDir) {
						if (await fileExists(`/home/${user}/user.json`)) {
							const userData: User = JSON.parse(await window.tb.fs.promises.readFile(`/home/${user}/user.json`, "utf8"));
							users.push(userData.username);
						}
					}
					return users;
				},
				async add(user: User) {
					const { username, password, pfp, perm, securityQuestion } = user;
					const userDir = `/home/${username}`;
					await window.tb.fs.promises.mkdir(userDir);
					const userJson: User = {
						id: username,
						username: username,
						password: password,
						pfp: pfp,
						perm: perm,
					};
					if (securityQuestion) {
						userJson.securityQuestion = {
							question: securityQuestion.question,
							answer: securityQuestion.answer,
						};
					}
					await window.tb.fs.promises.writeFile(`${userDir}/user.json`, JSON.stringify(userJson));
					const userSettings: UserSettings = {
						wallpaper: "/assets/wallpapers/1.png",
						wallpaperMode: "cover",
						animations: true,
						proxy: "Scramjet",
						transport: "Default (Libcurl)",
						wispServer: wispServerUrl,
						"battery-percent": false,
						accent: "#32ae62",
						times: {
							format: "12h",
							internet: false,
							showSeconds: false,
						},
						showFPS: false,
						windowOptimizations: false,
						notificationMode: "all",
						window: {
							winAccent: "#ffffff",
							blurlevel: 18,
							alwaysMaximized: false,
							alwaysFullscreen: false,
						},
					};
					await window.tb.fs.promises.writeFile(`${userDir}/settings.json`, JSON.stringify(userSettings));
					const defaultDirs = ["desktop", "documents", "downloads", "music", "pictures", "videos"];
					defaultDirs.forEach(async dir => {
						await window.tb.fs.promises.mkdir(`${userDir}/${dir}`);
					});
					await window.tb.fs.promises.mkdir(`/apps/user/${username}`);
					await window.tb.fs.promises.mkdir(`/apps/user/${username}/files`);
					await window.tb.fs.promises.writeFile(
						`/apps/user/${username}/files/config.json`,
						JSON.stringify({
							"quick-center": true,
							"sidebar-width": 180,
							drives: {
								"File System": `/home/${username}/`,
							},
							storage: {
								"File System": "storage-device",
								localStorage: "storage-device",
							},
							"open-collapsibles": {
								"quick-center": true,
								drives: true,
							},
						}),
						"utf8",
					);
					await window.tb.fs.promises.writeFile(`/apps/user/${username}/files/davs.json`, JSON.stringify([]));
					const response = await fetch("/apps/files.tapp/icons.json");
					const dat = await response.json();
					await window.tb.fs.promises.writeFile(`/apps/user/${username}/files/icns.json`, JSON.stringify(dat));
					await window.tb.fs.promises.writeFile(
						`/apps/user/${username}/files/quick-center.json`,
						JSON.stringify({
							paths: {
								Documents: `/home/${username}/documents`,
								Images: `/home/${username}/images`,
								Videos: `/home/${username}/videos`,
								Music: `/home/${username}/music`,
								Trash: "/system/trash",
							},
						}),
						"utf8",
					);
					const items: any[] = [];
					const r2 = [];
					for (let i = 0; i < apps.length; i++) {
						const app = apps[i];
						const name = app.name.toLowerCase();
						var topPos = 0;
						var leftPos = 0;
						if (i % 12 === 0) {
							topPos = 0;
						} else {
							topPos = i % 12;
						}
						if (i < 12) {
							leftPos = 0;
						} else {
							leftPos = 1;
						}
						if (topPos * 66 > parent.innerHeight - 130) {
							leftPos = 1.15;
							if (r2.length === 0) {
								topPos = 0;
							} else {
								topPos = r2.length % 12;
							}
							r2.push({
								name: app.name,
							});
						}
						items.push({
							name: app.name,
							item: `/home/${username}/desktop/${name}.lnk`,
							position: {
								custom: false,
								top: topPos,
								left: leftPos,
							},
						});
						await window.tb.fs.promises.symlink(`/apps/system/${name}.tapp/index.json`, `/home/${username}/desktop/${name}.lnk`);
					}
					await window.tb.fs.promises.writeFile(`/home/${username}/desktop/.desktop.json`, JSON.stringify(items));
					await window.tb.fs.promises.writeFile(
						`/apps/user/${username}/app store/repos.json`,
						JSON.stringify([
							{
								name: "TB App Repo",
								url: "https://raw.githubusercontent.com/TerbiumOS/tb-repo/refs/heads/main/manifest.json",
							},
							{
								name: "XSTARS XTRAS",
								url: "https://raw.githubusercontent.com/Notplayingallday383/app-repo/refs/heads/main/manifest.json",
							},
							{
								name: "Anura App Repo",
								url: "https://raw.githubusercontent.com/MercuryWorkshop/anura-repo/refs/heads/master/manifest.json",
								icon: "https://anura.pro/icon.png",
							},
						]),
					);
					return true;
				},
				async remove(id: string) {
					const userDir = `/home/${id}`;
					try {
						const uDir = await window.tb.fs.promises.stat(userDir);
						if (uDir && uDir.type === "DIRECTORY") {
							await window.tb.sh.promises.rm(userDir, { recursive: true });
						}
					} catch (err: any) {
						throw new Error(err.message);
					}
					try {
						const appDir = await window.tb.fs.promises.stat(`/apps/user/${id}`);
						if (appDir && appDir.type === "DIRECTORY") {
							await window.tb.sh.promises.rm(`/apps/user/${id}`, { recursive: true });
						}
					} catch (err: any) {
						throw new Error(err.message);
					}
					const sudoUsers: string[] = JSON.parse(await window.tb.fs.promises.readFile("/system/etc/terbium/sudousers.json", "utf8"));
					const users = await window.tb.fs.promises.readdir("/home/");
					const idx = sudoUsers.indexOf(id);
					if (idx !== -1) {
						sudoUsers.splice(idx, 1);
						await window.tb.fs.promises.writeFile("/system/etc/terbium/sudousers.json", JSON.stringify(sudoUsers, null, 2), "utf8");
						if (sudoUsers.length === 0) {
							window.tb.dialog.Select({
								title: "Select new sudo user",
								message: "Please select a new sudo user",
								options: users.map(u => ({ text: u, value: u })),
								onOk: async (selected: string) => {
									await window.tb.fs.promises.writeFile("/system/etc/terbium/sudousers.json", JSON.stringify({ id: selected }), "utf8");
									window.tb.notification.Toast({
										application: "System",
										iconSrc: "/fs/apps/system/about.tapp/icon.svg",
										message: `Sudo user changed to ${selected}`,
									});
									const syssettings: SysSettings = JSON.parse(await window.tb.fs.promises.readFile("/system/etc/terbium/settings.json", "utf8"));
									if (id === syssettings.defaultUser) {
										syssettings.defaultUser = selected;
										await window.tb.fs.promises.writeFile("/system/etc/terbium/settings.json", JSON.stringify(syssettings, null, 2), "utf8");
									}
									if (id === sessionStorage.getItem("currAcc")) {
										sessionStorage.setItem("logged-in", "false");
										sessionStorage.removeItem("currAcc");
										window.location.reload();
									}
								},
							});
						}
					}
					return true;
				},
				async update(user: User) {
					const { username, password, pfp, perm, securityQuestion } = user;
					const userDir = `/home/${username}`;
					const userConfig = JSON.parse(await window.tb.fs.promises.readFile(`${userDir}/user.json`, "utf8"));
					await window.tb.fs.promises.writeFile(
						`${userDir}/user.json`,
						JSON.stringify({
							id: userConfig.id,
							username: username === userConfig.username ? userConfig.username : username,
							password: password === userConfig.password ? userConfig.password : password,
							pfp: pfp === userConfig.pfp ? userConfig.pfp : pfp,
							perm: perm === userConfig.perm ? userConfig.perm : perm,
							...(securityQuestion !== undefined ? { securityQuestion: securityQuestion === userConfig.securityQuestion ? userConfig.securityQuestion : securityQuestion } : userConfig.securityQuestion !== undefined ? { securityQuestion: userConfig.securityQuestion } : {}),
						}),
					);
				},
				async renameUser(olduser: string, newuser: string) {
					const userData = JSON.parse(await window.tb.fs.promises.readFile(`/home/${olduser}/user.json`, "utf8"));
					userData.username = newuser;
					await window.tb.fs.promises.writeFile(`/home/${olduser}/user.json`, JSON.stringify(userData));
					const linkpaths = [];
					for (const item of await window.tb.fs.promises.readdir(`/home/${olduser}/desktop/`)) {
						const stat = await window.tb.fs.promises.stat(`/home/${olduser}/desktop/${item}`);
						if (stat && stat.type === "SYMLINK") {
							linkpaths.push(await window.tb.fs.promises.readlink(`/home/${olduser}/desktop/${item}`));
							try {
								await window.tb.fs.promises.unlink(`/home/${olduser}/desktop/${item}`);
							} catch (e) {
								console.log(e);
							}
						}
					}
					await window.tb.fs.promises.rename(`/home/${olduser}`, `/home/${newuser}`);
					sessionStorage.setItem("currAcc", newuser);
					for (const link of linkpaths) {
						const tappMatch = link.match(/([^/]+)(?=\.tapp(?:\/|$))/);
						const parts = link.split("/").filter(Boolean);
						let linkName = "";
						if (tappMatch) {
							linkName = tappMatch[1];
						} else if (parts.length > 1) {
							const last = parts[parts.length - 1];
							linkName = last.includes(".") ? parts[parts.length - 2] : last;
						} else {
							linkName = parts[0] || "";
						}
						linkName = linkName.replace(/\.tapp$/, "");
						await window.tb.fs.promises.symlink(link, `/home/${newuser}/desktop/${linkName}.lnk`);
					}
					const desktopItems = JSON.parse(await window.tb.fs.promises.readFile(`/home/${newuser}/desktop/.desktop.json`, "utf8"));
					for (const item of desktopItems) {
						if (item.position && item.name) {
							const name = item.name.toLowerCase();
							item.item = `/home/${newuser}/desktop/${name}.lnk`;
						}
					}
					await window.tb.fs.promises.writeFile(`/home/${newuser}/desktop/.desktop.json`, JSON.stringify(desktopItems), "utf8");
					await window.tb.fs.promises.rename(`/apps/user/${olduser}`, `/apps/user/${newuser}`);
					const sysSettings: SysSettings = JSON.parse(await window.tb.fs.promises.readFile("/system/etc/terbium/settings.json", "utf8"));
					if (sysSettings.defaultUser === olduser) {
						sysSettings.defaultUser = newuser;
					}
					const sudousers = JSON.parse(await window.tb.fs.promises.readFile("/system/etc/terbium/sudousers.json", "utf8"));
					const idx = sudousers.indexOf(olduser);
					if (idx !== -1) {
						sudousers[idx] = newuser;
						await window.tb.fs.promises.writeFile("/system/etc/terbium/sudousers.json", JSON.stringify(sudousers), "utf8");
					}
					await window.tb.fs.promises.writeFile("/system/etc/terbium/settings.json", JSON.stringify(sysSettings));
					const fcfg = JSON.parse(await window.tb.fs.promises.readFile(`/apps/user/${newuser}/files/config.json`, "utf8"));
					fcfg.drives["File System"] = `/home/${newuser}/`;
					await window.tb.fs.promises.writeFile(`/apps/user/${newuser}/files/config.json`, JSON.stringify(fcfg));
					const qcfg = JSON.parse(await window.tb.fs.promises.readFile(`/apps/user/${newuser}/files/quick-center.json`, "utf8"));
					for (const key in qcfg.paths) {
						if (Object.hasOwn(qcfg.paths, key)) {
							qcfg.paths[key] = qcfg.paths[key].replace(olduser, newuser);
						}
					}
					await window.tb.fs.promises.writeFile(`/apps/user/${newuser}/files/quick-center.json`, JSON.stringify(qcfg));
					window.location.reload();
				},
			},
			bootmenu: {
				async addEntry(name: string, file: string) {
					const data = JSON.parse(await window.tb.fs.promises.readFile("/bootentries.json", "utf8"));
					data.push({
						name: name,
						file: file,
					});
					await window.tb.fs.promises.writeFile("/bootentries.json", JSON.stringify(data, null, 2));
				},
				async removeEntry(name: string) {
					const data = JSON.parse(await window.tb.fs.promises.readFile("/bootentries.json", "utf8"));
					const dat = data.filter((entry: any) => entry.name !== name);
					await window.tb.fs.promises.writeFile("/bootentries.json", JSON.stringify(dat, null, 2));
				},
			},
			startup: {
				async addProc(pkgorname: string, target: "System" | "User", cmd?: string) {
					await addStartupProc(pkgorname, target, cmd);
				},
				async removeProc(pkgorname: string, target: "System" | "User") {
					await removeStartupProc(pkgorname, target);
				},
				async enable(pkgorname: string, target: "System" | "User") {
					await enableProc(pkgorname, target);
				},
				async disable(pkgorname: string, target: "System" | "User") {
					await disableProc(pkgorname, target);
				},
				async list() {
					const procs = JSON.parse(await window.tb.fs.promises.readFile("/system/var/terbium/startup.json", "utf8"));
					return procs;
				},
			},
		},
		libcurl: libcurl,
		net: libcurl,
		fflate: fflate,
		fs: window.tb.fs,
		vfs: await vFS.create(),
		tauth: {
			client: auth,
			signIn: () => {
				return new Promise<any>((resolve, reject) => {
					window.tb.dialog.WebAuth({
						title: "Terbium Cloud Sign In",
						message: "Please sign in to your Terbium Cloud Account to continue.",
						onOk: async (username: string, password: string) => {
							await window.tb.tauth.client.signIn.email({
								email: username,
								password: password,
								rememberMe: true,
								fetchOptions: {
									onSuccess: async response => {
										const exists = await window.tb.fs.promises.exists("/system/etc/terbium/taccs.json");
										if (!exists) {
											await window.tb.fs.promises.writeFile("/system/etc/terbium/taccs.json", JSON.stringify([], null, 2), "utf8");
										}
										const conf = JSON.parse(await window.tb.fs.promises.readFile("/system/etc/terbium/taccs.json", "utf8"));
										const existingIndex = conf.findIndex((acc: any) => acc && (acc.id === response.data.user.id || acc.email === response.data.user.email));
										if (existingIndex !== -1) {
											conf[existingIndex] = {
												username: response.data.user.name,
												perm: "admin",
												pfp: response.data.user.image,
												email: response.data.user.email,
												id: response.data.user.id,
											};
											console.log("[TAUTH] Updated existing Account Info in FS");
										} else {
											conf.push({
												username: response.data.user.name,
												perm: "admin",
												pfp: response.data.user.image,
												email: response.data.user.email,
												id: response.data.user.id,
											});
											console.log("[TAUTH] Saved Account Info to FS");
										}
										await window.tb.fs.promises.writeFile("/system/etc/terbium/taccs.json", JSON.stringify(conf, null, 2), "utf8");
										const info = response;
										info.data.user.password = password;
										resolve(info);
									},
									onError: error => {
										reject(error);
									},
								},
							});
						},
						onCancel: () => {
							reject(new Error("User cancelled the sign-in process"));
						},
					});
				});
			},
			signOut: async () => {
				let conf = JSON.parse(await window.tb.fs.promises.readFile("/system/etc/terbium/taccs.json", "utf8"));
				if (!Array.isArray(conf)) {
					if (conf && typeof conf === "object") {
						conf = Object.values(conf);
					} else {
						conf = [];
					}
				}
				const currUser = sessionStorage.getItem("currAcc");
				const idx = conf.findIndex((acc: any) => acc && acc.username === currUser);
				if (idx !== -1) {
					conf.splice(idx, 1);
					await window.tb.fs.promises.writeFile("/system/etc/terbium/taccs.json", JSON.stringify(conf, null, 2), "utf8");
					console.log("[TAUTH] Removed Account Info from FS");
				}
			},
			isTACC(username?: string) {
				return new Promise<boolean>(async resolve => {
					if (!username) {
						username = sessionStorage.getItem("currAcc") || "Guest";
					}
					const conf = JSON.parse(await window.tb.fs.promises.readFile("/system/etc/terbium/taccs.json", "utf8"));
					const exists = conf.some((acc: any) => acc && acc.username === username);
					resolve(exists);
				});
			},
			updateInfo: async (user: Partial<User>) => {
				const target = (user as any).id || user.username || sessionStorage.getItem("currAcc");
				if (!target) throw new Error("No target account specified");
				let conf = JSON.parse(await window.tb.fs.promises.readFile("/system/etc/terbium/taccs.json", "utf8"));
				const exists = await window.tb.fs.promises.exists("/system/etc/terbium/taccs.json");
				if (!exists) {
					await window.tb.fs.promises.writeFile("/system/etc/terbium/taccs.json", JSON.stringify([], null, 2), "utf8");
				}
				if (!Array.isArray(conf)) {
					if (conf && typeof conf === "object") conf = Object.values(conf);
					else conf = [];
				}
				const idx = conf.findIndex((acc: any) => acc && (acc.username === target || acc.id === target));
				if (idx === -1) throw new Error(`Account '${target}' not found`);
				const existing = conf[idx] || {};
				const updated = { ...existing, ...user };
				if (!updated.id && existing.id) updated.id = existing.id;
				conf[idx] = updated;
				await window.tb.fs.promises.writeFile("/system/etc/terbium/taccs.json", JSON.stringify(conf, null, 2), "utf8");
				if (existing.username && updated.username && existing.username !== updated.username && sessionStorage.getItem("currAcc") === existing.username) {
					sessionStorage.setItem("currAcc", updated.username);
				}
				const run = async () => {
					const updobj = {
						name: updated.username,
						image: updated.pfp,
						...(updated.email ? { email: updated.email } : {}),
						...(updated.password ? { password: updated.password } : {}),
					};
					if (updated.email) {
						console.log("[TAUTH] Updating email is not currently supported");
						delete updobj.email;
					}
					await window.tb.tauth.client.updateUser(updobj);
					console.log("[TAUTH] Updated TACC info successfully");
				};
				try {
					await run();
				} catch (error) {
					// @ts-expect-error
					if (error.error.message.toLowerCase() === "unauthorized") {
						window.tb.dialog.WebAuth({
							title: "Verify Identity to Update Account",
							message: "Please sign in to your Terbium Cloud Account to verify it's you.",
							onOk: async (username: string, password: string) => {
								await window.tb.tauth.client.signIn.email({
									email: username,
									password: password,
									fetchOptions: {
										onSuccess: async () => {
											await run();
										},
										onError: error => {
											throw new Error(error.error.message);
										},
									},
								});
							},
							onCancel: () => {
								return new Error("User cancelled the sign-in process");
							},
						});
					}
				}
			},
			reauth: async () => {
				return new Promise<any>((resolve, reject) => {
					window.tb.dialog.WebAuth({
						title: "Verify Identity",
						message: "Please sign in to your Terbium Cloud Account to verify it's you.",
						onOk: async (username: string, password: string) => {
							await window.tb.tauth.client.signIn.email({
								email: username,
								password: password,
								rememberMe: true,
								fetchOptions: {
									onSuccess: async () => {
										await window.tb.tauth.sync.retreive();
										resolve(true);
									},
									onError: error => {
										reject(new Error(error.error.message));
									},
								},
							});
						},
						onCancel: () => {
							reject(new Error("User cancelled the sign-in process"));
						},
					});
				});
			},
			sync: {
				retreive: async () => {
					const info = await window.tb.tauth.getInfo();
					if (!info) throw new Error("No TACC info found");
					window.tb.tauth.sync.isSyncing = true;
					try {
						const data = await getinfo(null, null, "tbs");
						if (!data.settings?.[0]) throw new Error("Terbium Cloud returned no valid sync data");
						console.log("[TAUTH] Retrieved synced data from cloud");
						await window.tb.fs.promises.writeFile(`/home/${info.username}/settings.json`, JSON.stringify(data.settings[0].settings, null, 2), "utf8");
						await window.tb.fs.promises.writeFile(`/apps/user/${info.username}/files/davs.json`, JSON.stringify(data.settings[0].davs, null, 2), "utf8");
						await window.tb.fs.promises.writeFile(`/apps/user/${info.username}/app store/repos.json`, JSON.stringify(data.settings[0].apps.repos || [], null, 2), "utf8");
						if (data.settings[0].apps.installed && Array.isArray(data.settings[0].apps.installed)) {
							const cloudAppUrls = data.settings[0].apps.installed;
							console.log("[TAUTH] Cloud app URLs:", cloudAppUrls);
							const installedApps = JSON.parse(await window.tb.fs.promises.readFile("/apps/installed.json", "utf8"));
							const installedUrls: string[] = [];
							for (const app of installedApps) {
								try {
									const config = JSON.parse(await window.tb.fs.promises.readFile(app.config, "utf8"));
									if (config["pkg-download"]) {
										installedUrls.push(config["pkg-download"]);
									} else if (config["anura-pkg"]) {
										installedUrls.push(config["anura-pkg"]);
									}
								} catch (err) {
									console.error(err);
								}
							}
							const appsToInstall = cloudAppUrls.filter((url: string) => !installedUrls.includes(url));
							if (appsToInstall.length > 0) {
								console.log("[TAUTH] Installing missing apps from cloud:", appsToInstall);
								await window.tb.notification.Installing(
									{
										message: `Syncing ${appsToInstall.length} app${appsToInstall.length > 1 ? "s" : ""} from Terbium Cloud`,
										application: "System",
										iconSrc: "/fs/apps/system/about.tapp/icon.svg",
									},
									async () => {
										for (const appUrl of appsToInstall) {
											try {
												const fileName = appUrl.split("/").pop() || "app.zip";
												const appName = fileName.replace(/\.(zip|tapp)$/, "");
												await window.tb.system.download(appUrl, `/apps/system/${appName}.zip`);
												const response = await fetch(`/fs/apps/system/${appName}.zip`);
												const zipFileContent = await response.arrayBuffer();
												const targetDir = `/apps/system/${appName}.tapp/`;
												// @ts-expect-error
												await window.tb.fs.promises.mkdir(targetDir, { recursive: true });
												const compressedFiles = window.tb.fflate.unzipSync(new Uint8Array(zipFileContent));
												for (const [relativePath, content] of Object.entries(compressedFiles)) {
													const fullPath = `${targetDir}${relativePath}`;
													if (!relativePath.endsWith("/")) {
														const pathParts = fullPath.split("/");
														let currentPath = "";
														for (let i = 0; i < pathParts.length - 1; i++) {
															currentPath += `${pathParts[i]}/`;
															try {
																await window.tb.fs.promises.mkdir(currentPath);
															} catch {}
														}
														await window.tb.fs.promises.writeFile(fullPath, window.tb.buffer.from(content));
													}
												}
												await window.tb.fs.promises.unlink(`/apps/system/${appName}.zip`);
												const appData = JSON.parse(await window.tb.fs.promises.readFile(`${targetDir}.tbconfig`, "utf8"));
												await window.tb.launcher.addApp({
													// @ts-expect-error
													title:
														typeof appData.wmArgs.title === "object"
															? {
																	text: appData.wmArgs.title.text,
																	weight: appData.wmArgs.title.weight,
																	html: appData.wmArgs.title.html,
																}
															: appData.wmArgs.title,
													name: appData.title,
													icon: `/fs/apps/system/${appName}.tapp/${appData.icon}`,
													src: `/fs/apps/system/${appName}.tapp/${appData.wmArgs.src}`,
													size: {
														width: appData.wmArgs.size.width,
														height: appData.wmArgs.size.height,
													},
													single: appData.wmArgs.single,
													resizable: appData.wmArgs.resizable,
													controls: appData.wmArgs.controls,
													message: appData.wmArgs.message,
													snapable: appData.wmArgs.snapable,
													advanced: appData.wmArgs.advanced,
												});
												installedApps.push({
													name: appData.title,
													user: await window.tb.user.username(),
													config: `${targetDir}.tbconfig`,
												});
												console.log(`[TAUTH] Installed ${appData.title} from cloud`);
											} catch (err) {
												console.error(`[TAUTH] Failed to install app from ${appUrl}:`, err);
											}
										}
										await window.tb.fs.promises.writeFile("/apps/installed.json", JSON.stringify(installedApps, null, 2));
									},
									{
										message: "Synced apps from Terbium Cloud",
										application: "System",
										iconSrc: "/fs/apps/system/about.tapp/icon.svg",
										time: 3000,
									},
									{
										message: "Failed to sync apps from cloud",
										application: "System",
										iconSrc: "/fs/apps/system/about.tapp/icon.svg",
										time: 3000,
									},
								);
							} else {
								console.log("[TAUTH] All cloud apps are already installed");
							}
						}
						window.dispatchEvent(new Event("updWallpaper"));
						window.dispatchEvent(new CustomEvent("proxy-change"));
						window.dispatchEvent(new Event("upd-accent"));
					} finally {
						window.tb.tauth.sync.isSyncing = false;
					}
				},
				upload: async (force = false) => {
					const info = await window.tb.tauth.getInfo();
					if (!info) throw new Error("No TACC info found");
					window.tb.tauth.sync.isSyncing = true;
					try {
						const settings: UserSettings = JSON.parse(await window.tb.fs.promises.readFile(`/home/${info.username}/settings.json`, "utf8"));
						const davs = JSON.parse(await window.tb.fs.promises.readFile(`/apps/user/${info.username}/files/davs.json`, "utf8"));
						if (!settings.wallpaper.startsWith("/assets/wallpapers") && !settings.wallpaper.startsWith("data:")) {
							const res = await fetch(`/fs/${settings.wallpaper}`);
							const blob = await res.blob();
							const reader = new FileReader();
							const dataURL: Promise<string> = new Promise((resolve, reject) => {
								reader.onloadend = () => {
									if (typeof reader.result === "string") {
										resolve(reader.result);
									} else {
										reject(new Error("Failed to convert wallpaper to data URL"));
									}
								};
								reader.onerror = () => {
									reject(new Error("Failed to read wallpaper blob"));
								};
							});
							reader.readAsDataURL(blob);
							settings.wallpaper = await dataURL;
						}
						const installedApps = JSON.parse(await window.tb.fs.promises.readFile("/apps/installed.json", "utf8"));
						const appUrls: string[] = [];
						for (const app of installedApps) {
							try {
								const configContent = await window.tb.fs.promises.readFile(app.config, "utf8");
								const config = JSON.parse(configContent);
								if (config["pkg-download"]) {
									appUrls.push(config["pkg-download"]);
								} else if (config["anura-pkg"]) {
									appUrls.push(config["anura-pkg"]);
								}
							} catch (err) {
								console.warn(`[TAUTH] Could not read config for ${app.name}:`, err);
							}
						}
						const repos = JSON.parse(await window.tb.fs.promises.readFile(`/apps/user/${info.username}/app store/repos.json`, "utf8"));
						const toupload = [
							{
								settings: settings,
								apps: {
									repos,
									installed: appUrls,
								},
								davs: davs,
							},
						];
						let changedSections = ["settings", "davs", "app repositories", "installed apps"];
						if (!force) {
							try {
								const cloudData = await getinfo(null, null, "tbs");
								const cloud = cloudData.settings?.[0];
								if (cloud) {
									const cloudApps: { repos?: unknown; installed?: unknown } = cloud.apps && !Array.isArray(cloud.apps) ? cloud.apps : {};
									const cloudRepos = Array.isArray(cloudApps.repos) ? cloudApps.repos : [];
									const cloudInstalled = Array.isArray(cloudApps.installed) ? cloudApps.installed : [];
									changedSections = [];
									if (stableStringify(cloud.settings) !== stableStringify(settings)) changedSections.push("settings");
									if (stableStringify(cloud.davs) !== stableStringify(davs)) changedSections.push("davs");
									if (stableStringify(cloudRepos) !== stableStringify(repos)) changedSections.push("app repositories");
									if (stableStringify([...cloudInstalled].sort()) !== stableStringify([...appUrls].sort())) changedSections.push("installed apps");
								}
							} catch (error) {
								// If the comparison request fails, retain the default list so
								// local changes are not lost and retry the complete upload.
								console.warn("[TAUTH] Could not compare cloud sync state; uploading all sections:", error);
							}
						}
						if (changedSections.length === 0) {
							console.log("[TAUTH] Cloud sync already current; skipped upload");
							return;
						}
						await setinfo(null, null, "tbs", toupload);
						console.log(`[TAUTH] Uploaded changed sync sections: ${changedSections.join(", ")}`);
					} finally {
						window.tb.tauth.sync.isSyncing = false;
					}
				},
				isSyncing: false,
			},
			getInfo: async (username?: string) => {
				const conf = JSON.parse(await window.tb.fs.promises.readFile("/system/etc/terbium/taccs.json", "utf8"));
				if (!conf.find((acc: any) => acc && acc.username === username)) {
					username = sessionStorage.getItem("currAcc") || "Guest";
				}
				const account = conf.find((acc: any) => acc && acc.username === username) || null;
				return account;
			},
		},
		node: {
			// @ts-expect-error
			_shimInstance: null as WebContainerShim | null,
			get webContainer() {
				if (!window.tb.dusk.isReady) {
					return {};
				}
				// @ts-expect-error
				if (!this._shimInstance) {
					// @ts-expect-error
					this._shimInstance = new WebContainerShim();
				}
				// @ts-expect-error
				return this._shimInstance;
			},
			get servers(): Map<number, string> {
				return window.tb.dusk.servers;
			},
			get isReady(): boolean {
				return window.tb.dusk.isReady;
			},
			start() {
				console.warn("[tb.node] DEPRECATED: Use tb.dusk.start() instead. tb.node will be removed in v3.0.");
				return window.tb.dusk.start();
			},
			stop() {
				console.warn("[tb.node] DEPRECATED: Use tb.dusk.stop() instead. tb.node will be removed in v3.0.");
				return window.tb.dusk.stop();
			},
		},
		dusk: {
			get runtime() {
				return getDuskInstance();
			},
			get processManager() {
				return getDuskInstance()?.processManager ?? null;
			},
			get isReady() {
				return getDuskInstance() !== null;
			},
			get servers() {
				return getServerRegistry()?.getAll() ?? new Map<number, string>();
			},
			async start() {
				try {
					await initializeDusk();
				} catch (error) {
					console.error("[Dusk] start failed:", error);
					throw new Error(`Dusk start failed: ${error instanceof Error ? error.message : "Unknown error"}`);
				}
			},
			async stop() {
				try {
					return await stopDusk();
				} catch (error) {
					console.error("[Dusk] stop failed:", error);
					throw new Error(`Dusk stop failed: ${error instanceof Error ? error.message : "Unknown error"}`);
				}
			},
			async spawn(cmd: string, args?: string[], options?: SpawnOptions) {
				const instance = getDuskInstance();
				if (!instance) {
					throw new Error("Dusk runtime not initialized. Call tb.dusk.start() first.");
				}
				try {
					return await instance.processManager.spawn(cmd, args, options);
				} catch (error) {
					console.error(`[Dusk] Failed to spawn ${cmd}:`, error);
					throw new Error(`Process spawn failed: ${error instanceof Error ? error.message : "Unknown error"}`);
				}
			},
			async spawnSync(cmd: string, args?: string[], options?: SpawnOptions) {
				const instance = getDuskInstance();
				if (!instance) {
					throw new Error("Dusk runtime not initialized. Call tb.dusk.start() first.");
				}
				try {
					return await instance.processManager.spawnSync(cmd, args, options);
				} catch (error) {
					console.error(`[Dusk] Failed to spawnSync ${cmd}:`, error);
					throw new Error(`Process spawnSync failed: ${error instanceof Error ? error.message : "Unknown error"}`);
				}
			},
			async command(cmd: string, args: string[] = [], options?: SpawnOptions) {
				return await window.tb.dusk.spawnSync(cmd, args, options);
			},
			async feed(line: string) {
				const instance = getDuskInstance();
				if (!instance) {
					throw new Error("Dusk runtime not initialized. Call tb.dusk.start() first.");
				}
				try {
					return await instance.feed(line);
				} catch (error) {
					console.error("[Dusk] feed failed:", error);
					throw new Error(`feed failed: ${error instanceof Error ? error.message : "Unknown error"}`);
				}
			},
			node: {
				async spawn(args?: string[], options?: SpawnOptions) {
					return await window.tb.dusk.spawn("/bin/node", args, options);
				},
			},
			shell: {
				async spawn(command?: string, options?: SpawnOptions) {
					const shellArgs = command ? ["-c", command] : [];
					return await window.tb.dusk.spawn("/bin/dsh", shellArgs, options);
				},
			},
			python: {
				async spawn(script?: string, options?: SpawnOptions) {
					const pythonArgs = script ? ["-c", script] : [];
					return await window.tb.dusk.spawn("/bin/python3", pythonArgs, options);
				},
			},
			sqlite: {
				async spawn(database?: string, options?: SpawnOptions) {
					const sqliteArgs = database ? [database] : [];
					return await window.tb.dusk.spawn("/bin/sqlite3", sqliteArgs, options);
				},
			},
			resizePty(pid: number, cols: number, rows: number) {
				const instance = getDuskInstance();
				if (!instance) {
					throw new Error("Dusk runtime not initialized. Call tb.dusk.start() first.");
				}
				instance.processManager.resizePty(pid, cols, rows);
			},
			killProcess(pid: number) {
				const instance = getDuskInstance();
				if (!instance) {
					throw new Error("Dusk runtime not initialized. Call tb.dusk.start() first.");
				}
				const proc = instance.processManager.getProcess(pid);
				if (proc) {
					proc.kill();
				}
			},
			listProcesses() {
				const instance = getDuskInstance();
				if (!instance) return [];
				return instance.processManager.activePids();
			},
		},
		crypto: async (pass: string, file?: string) => {
			const newpw = pw.harden(pass);
			if (file) {
				await window.tb.fs.promises.writeFile(file, newpw);
				return "Complete";
			}
			return newpw;
		},
		platform: {
			async getPlatform() {
				const mobileuas =
					/(android|bb\d+|meego).+mobile|armv7l|avantgo|bada\/|blackberry|blazer|compal|elaine|fennec|hiptop|iemobile|ip(hone|od)|iris|kindle|lge |maemo|midp|mmp|mobile.+firefox|netfront|opera m(ob|in)i|palm( os)?|phone|p(ixi|re)\/|plucker|pocket|psp|series[46]0|samsungbrowser.*mobile|symbian|treo|up\.(browser|link)|vodafone|wap|windows (ce|phone)|xda|xiino|android|ipad|playbook|silk|iPhone|iPad/i;
				const crosua = /CrOS/;
				if (mobileuas.test(navigator.userAgent) && !crosua.test(navigator.userAgent)) {
					return "mobile";
				}
				if (!mobileuas.test(navigator.userAgent) && navigator.maxTouchPoints > 1 && navigator.userAgent.indexOf("Macintosh") !== -1 && navigator.userAgent.indexOf("Safari") !== -1) {
					return "mobile";
				}
				return "desktop";
			},
		},
		process: {
			procs: {
				0: {
					name: "Terbium Service Worker",
					wid: null,
					pid: 0,
					src: null,
					size: null,
					icon: null,
					type: "runtime",
					onKill: async () => {
						await window.tb.proxy.updateSWs();
						window.location.reload();
					},
				},
				1: {
					name: "Terbium Alexa Desktop Experience",
					wid: null,
					pid: 1,
					src: null,
					size: null,
					icon: null,
					type: "runtime",
					onKill: () => {
						window.location.reload();
					},
				},
			} as Record<number, any>,
			kill(pid: string | number) {
				const pd = Number(pid);
				const proc = Object.values(window.tb.process.list()).find((p: any) => {
					return Number(p.pid) === pd;
				});
				if (proc) {
					if (proc.type === "window") {
						clearInfo();
						useWindowStore.getState().killWindow(String(pd));
					} else if (proc.type === "runtime") {
						delete window.tb.process.procs[proc.pid];
						if (proc.onKill) proc.onKill();
					}
				} else {
					throw new Error(`Process with PID ${pid} not found`);
				}
			},
			list() {
				return window.tb.process.procs;
			},
			parse: {
				build(_src: string) {
					throw new Error("TML (Terbium Markup Language) has been deprecated and removed in Terbium v2.5. Please use the new WindowConfig.advanced system for custom window chrome. For more information, visit: https://corporate.terbiumon.top/support/kb/41827563");
				},
			},
			create(type: "window" | "runtime", config: any) {
				if (type === "window") {
					createWindow({
						title: {
							text: "Generic Window",
						},
						src: "about:blank",
					});
				} else {
					const latestProcId = Math.max(...Object.keys(window.tb.process.procs).map(Number)) + 1;
					window.tb.process.procs[latestProcId] = { ...config, pid: latestProcId, type: "runtime" };
					return latestProcId;
				}
			},
		},
		screen: {
			async captureScreen() {
				if (!navigator.mediaDevices.getDisplayMedia) throw new Error("API Not Avalible on your browser");
				// @ts-expect-error
				const stream = await navigator.mediaDevices.getDisplayMedia({ preferCurrentTab: true });
				const capture = new ImageCapture(stream.getVideoTracks()[0]);
				const frame = await capture.grabFrame();
				stream.getVideoTracks()[0].stop();
				const canvas: HTMLCanvasElement = document.createElement("canvas");
				const ctx: any = canvas.getContext("2d");
				canvas.width = frame.width;
				canvas.height = frame.height;
				ctx.drawImage(frame, 0, 0, frame.width, frame.height);
				const dataURI = await new Promise(res => {
					canvas.toBlob(blobImage => {
						res(blobImage);
					});
				});
				canvas.remove();
				const obj = await new Promise<ArrayBuffer>((resolve, reject) => {
					const reader = new FileReader();
					reader.onloadend = () => resolve(reader.result as ArrayBuffer);
					reader.onerror = () => reject(new Error("Failed to read blob"));
					// @ts-expect-error
					reader.readAsArrayBuffer(dataURI);
				});
				tb.dialog.SaveFile({
					title: "Save screenshot",
					filename: "screenshot.png",
					onOk: async (filePath: string) => {
						await window.tb.fs.promises.writeFile(filePath, window.tb.buffer.from(obj));
					},
				});
			},
		},
		mediaplayer: {
			music(props: MediaProps) {
				setMusicFn(props);
			},
			video(props: MediaProps) {
				setVideoFn(props);
			},
			hide: () => {
				hideFn();
			},
			pauseplay: () => {
				window.dispatchEvent(new Event("tb-pause-isl"));
			},
			isExisting: () => {
				return new Promise(resolve => {
					const getContent = (e: CustomEvent) => {
						window.removeEventListener("isExistingMP", getContent as EventListener);
						resolve(e.detail);
					};
					window.addEventListener("isExistingMP", getContent as EventListener);
					isExistingFn();
				});
			},
		},
		file: {
			handler: {
				openFile: async (path: string, type: string) => {
					const message = { type: "process", path: path };
					const fileName = path.split("/").pop() || "";
					const extension = fileName.includes(".") ? fileName.split(".").pop()!.toLowerCase() : "";
					const settings = JSON.parse(await window.tb.fs.promises.readFile("/system/etc/terbium/settings.json", "utf8"));
					const fApps = settings.fileAssociatedApps;
					const normalizedType = String(type || "")
						.toLowerCase()
						.replace(/^\./, "");
					let fileExts: Record<string, string[]> = {};
					try {
						fileExts = JSON.parse(await window.tb.fs.promises.readFile("/apps/system/files.tapp/extensions.json", "utf8"));
					} catch {
						fileExts = {};
					}
					const lookupExtension = ["text", "image", "video", "audio", "pdf", "webpage", "media"].includes(normalizedType) ? extension : normalizedType;
					const category = ["text", "image", "video", "audio", "pdf", "webpage"].includes(normalizedType)
						? normalizedType
						: fileExts.text?.includes(lookupExtension)
							? "text"
							: fileExts.image?.includes(lookupExtension)
								? "image"
								: fileExts.video?.includes(lookupExtension)
									? "video"
									: fileExts.audio?.includes(lookupExtension)
										? "audio"
										: fileExts.pdf?.includes(lookupExtension)
											? "pdf"
											: normalizedType;
					const customHandler = fApps?.[lookupExtension] || fApps?.[category];
					if (customHandler) {
						try {
							const builtinHandlers: Record<string, { title: string; src: string; icon: string; size: { width: number; height: number } }> = {
								"text-editor": {
									title: "Text Editor",
									src: "/fs/apps/system/text editor.tapp/index.html",
									icon: "/fs/apps/system/text editor.tapp/icon.svg",
									size: { width: 460, height: 460 },
								},
								"media-viewer": {
									title: "Media Viewer",
									src: "/fs/apps/system/media viewer.tapp/index.html",
									icon: "/fs/apps/system/media viewer.tapp/icon.svg",
									size: { width: 1000, height: 650 },
								},
								browser: {
									title: "Browser",
									src: "/fs/apps/system/browser.tapp/index.html",
									icon: "/fs/apps/system/browser.tapp/icon.svg",
									size: { width: 1000, height: 700 },
								},
							};
							const builtin = builtinHandlers[String(customHandler).trim().toLowerCase()];
							if (builtin) {
								createWindow({ ...builtin, message: JSON.stringify(message) });
								return;
							}
							const anuraFileManager = String(customHandler).trim().toLowerCase() === "anura file manager";
							if (anuraFileManager) {
								throw new Error("Anura File Manager is not a supported per-file handler; use its own file-opening integrations.");
							}
							const installed = JSON.parse(await window.tb.fs.promises.readFile("/apps/installed.json", "utf8"));
							const normalizedHandler = String(customHandler).trim().toLowerCase();
							let appInfo = installed.find((a: any) => String(a.name || "").toLowerCase() === normalizedHandler || String(a.name || "").toLowerCase() === `${normalizedHandler}.tapp`);
							if (!appInfo) {
								for (const entry of installed) {
									if (!entry.config) continue;
									try {
										const candidate = JSON.parse(await window.tb.fs.promises.readFile(entry.config, "utf8"));
										const configuredName = String(candidate.name || candidate.config?.name || "")
											.trim()
											.toLowerCase();
										const configuredTitle = candidate.config?.title || candidate.title;
										const displayName = String(typeof configuredTitle === "string" ? configuredTitle : configuredTitle?.text || "")
											.trim()
											.toLowerCase();
										if (configuredName === normalizedHandler || displayName === normalizedHandler) {
											appInfo = entry;
											break;
										}
									} catch {
										// Ignore unrelated or malformed app entries.
									}
								}
							}
							if (!appInfo?.config) throw new Error(`No installed app matches file handler "${customHandler}"`);
							const appConfigRaw = JSON.parse(await window.tb.fs.promises.readFile(appInfo.config, "utf8"));
							// User apps use `.tbconfig.wmArgs`; system apps use the
							// generated `index.json.config` shape.
							const appConfig = appConfigRaw.wmArgs ? appConfigRaw.wmArgs : appConfigRaw.config?.wmArgs || appConfigRaw.config || appConfigRaw;
							let windowConfig = { ...appConfig };
							if (windowConfig) {
								const configDir = appInfo.config.replace(/\/(\.tbconfig|index\.json)$/, "");
								if (windowConfig.src && !windowConfig.src.startsWith("/")) {
									windowConfig.src = `/fs/${configDir}/${windowConfig.src}`;
								}
								if (windowConfig.icon && !windowConfig.icon.startsWith("/")) {
									windowConfig.icon = `/fs/${configDir}/${windowConfig.icon}`;
								}
							}

							createWindow({
								...windowConfig,
								message: JSON.stringify(message),
							});
							return;
						} catch (error) {
							console.error(`[FILE] Could not launch configured handler "${customHandler}":`, error);
						}
					}
					switch (category) {
						case "text":
							createWindow({
								title: "Text Editor",
								src: "/fs/apps/system/text editor.tapp/index.html",
								size: {
									width: 460,
									height: 460,
									minWidth: 160,
									minHeight: 160,
								},
								icon: "/fs/apps/system/text editor.tapp/icon.svg",
								message: JSON.stringify(message),
							});
							break;
						case "image":
						case "video":
						case "audio":
						case "pdf":
							createWindow({
								title: {
									text: "Media Viewer",
									html: '<div id="mv-titlebar-search" style="display:flex;align-items:center;gap:8px;height:34px;width:100%;max-width:520px;padding:0 2px;margin-left:auto;"><div style="flex:1;display:flex;align-items:center;gap:8px;padding:0 10px;height:28px;border-radius:8px;background:#ffffff1e;box-shadow:inset 0 0 0 1px #ffffff10;"><input id="mv-search-input" type="search" placeholder="Search Gallery" style="width:100%;background:transparent;border:none;outline:none;color:#ffffffd9;font-size:12px;font-weight:700;text-align:center;" /><span id="mv-search-icon" style="display:inline-flex;align-items:center;justify-content:center;color:#ffffff72;font-size:14px;">&#8981;</span></div></div>',
								},
								src: "/fs/apps/system/media viewer.tapp/index.html",
								size: {
									width: 1000,
									height: 650,
									minWidth: 640,
									minHeight: 420,
								},
								icon: "/fs/apps/system/media viewer.tapp/icon.svg",
								message: JSON.stringify(message),
							});
							break;
						case "webpage":
						case "html":
							createWindow({
								title: "Terbium Webview",
								src: `/fs/${path}`,
								size: {
									width: 460,
									height: 460,
									minWidth: 160,
									minHeight: 160,
								},
								icon: "/apps/browser.tapp/icon.svg",
							});
							break;
						default:
							break;
					}
				},
				addHandler: async (app: string, ext: string) => {
					const settings: SysSettings = JSON.parse(await window.tb.fs.promises.readFile("/system/etc/terbium/settings.json", "utf8"));
					const normalizedKey = String(ext || "")
						.toLowerCase()
						.replace(/^\./, "");
					(settings.fileAssociatedApps as Record<string, string>)[normalizedKey] = app;
					await window.tb.fs.promises.writeFile("/system/etc/terbium/settings.json", JSON.stringify(settings, null, 2), "utf8");
					return true;
				},
				removeHandler: async (ext: string) => {
					const settings: SysSettings = JSON.parse(await window.tb.fs.promises.readFile("/system/etc/terbium/settings.json", "utf8"));
					const normalizedKey = String(ext || "")
						.toLowerCase()
						.replace(/^\./, "");
					delete (settings.fileAssociatedApps as Record<string, string>)[normalizedKey];
					await window.tb.fs.promises.writeFile("/system/etc/terbium/settings.json", JSON.stringify(settings, null, 2), "utf8");
					return true;
				},
			},
			icons: {
				get: async (ext: string) => {
					const fileExts = JSON.parse(await window.tb.fs.promises.readFile("/system/etc/terbium/file-icons.json", "utf8"));
					const extName = fileExts["ext-to-name"][ext.toLowerCase()];
					if (extName && fileExts["name-to-path"][extName]) {
						return fileExts["name-to-path"][extName];
					}
					return fileExts["name-to-path"].Unknown;
				},
				set: async (ext: string, iconPath: string) => {
					const fileExts = JSON.parse(await window.tb.fs.promises.readFile("/system/etc/terbium/file-icons.json", "utf8"));
					const normalizedExt = ext.toLowerCase().replace(/^\./, "");
					const extName = normalizedExt.charAt(0).toUpperCase() + normalizedExt.slice(1);
					fileExts["ext-to-name"][normalizedExt] = extName;
					fileExts["name-to-path"][extName] = iconPath;
					await window.tb.fs.promises.writeFile("/system/etc/terbium/file-icons.json", JSON.stringify(fileExts, null, 2), "utf8");
					return true;
				},
				remove: async (ext: string) => {
					const fileExts = JSON.parse(await window.tb.fs.promises.readFile("/system/etc/terbium/file-icons.json", "utf8"));
					const normalizedExt = ext.toLowerCase().replace(/^\./, "");
					const extName = fileExts["ext-to-name"][normalizedExt];
					if (extName) {
						delete fileExts["ext-to-name"][normalizedExt];
						delete fileExts["name-to-path"][extName];
						await window.tb.fs.promises.writeFile("/system/etc/terbium/file-icons.json", JSON.stringify(fileExts, null, 2), "utf8");
					}
					return true;
				},
			},
		},
	};

	if (window.loadLock)
		// this function seems to be called twice, anura doesn't like initing twice, so well, this is the weird fix I chose instead of tackling the root problem - Rafflesia
		return;
	window.loadLock = true;

	const anura =
		import.meta.env.VITE_EDITION === "lite"
			? null
			: await Anura.new({
					milestone: 5,
					FileExts: {
						txt: { handler_type: "module", id: "anura.fileviewer" },
						mp3: { handler_type: "module", id: "anura.fileviewer" },
						flac: { handler_type: "module", id: "anura.fileviewer" },
						wav: { handler_type: "module", id: "anura.fileviewer" },
						ogg: { handler_type: "module", id: "anura.fileviewer" },
						mp4: { handler_type: "module", id: "anura.fileviewer" },
						mov: { handler_type: "module", id: "anura.fileviewer" },
						webm: { handler_type: "module", id: "anura.fileviewer" },
						gif: { handler_type: "module", id: "anura.fileviewer" },
						png: { handler_type: "module", id: "anura.fileviewer" },
						jpg: { handler_type: "module", id: "anura.fileviewer" },
						jpeg: { handler_type: "module", id: "anura.fileviewer" },
						svg: { handler_type: "module", id: "anura.fileviewer" },
						pdf: { handler_type: "module", id: "anura.fileviewer" },
						py: { handler_type: "module", id: "anura.fileviewer" },
						js: { handler_type: "module", id: "anura.fileviewer" },
						mjs: { handler_type: "module", id: "anura.fileviewer" },
						cjs: { handler_type: "module", id: "anura.fileviewer" },
						json: { handler_type: "module", id: "anura.fileviewer" },
						html: { handler_type: "module", id: "anura.fileviewer" },
						css: { handler_type: "module", id: "anura.fileviewer" },
						default: { handler_type: "module", id: "anura.fileviewer" },
					},
					"handler-migration-complete": true,
					apps: ["apps/fsapp.app"],
					defaultsettings: {
						"use-sw-cache": true,
						applist: ["anura.browser", "anura.settings", "anura.fsapp", "anura.term"],
						"relay-url": "wss://relay.widgetry.org/",
						directories: {
							apps: "/apps/anura/",
							libs: "/system/lib/anura/",
							init: "/system/etc/anura/init/",
							bin: "/system/bin/anura/",
						},
					},
					x86: {
						debian: {
							bzimage: "/images/debian-boot/vmlinuz-6.1.0-11-686",
							initrd: "/images/debian-boot/initrd.img-6.1.0-11-686",
							rootfs: [
								"images/debian-rootfs/aa",
								"images/debian-rootfs/ab",
								"images/debian-rootfs/ac",
								"images/debian-rootfs/ad",
								"images/debian-rootfs/ae",
								"images/debian-rootfs/af",
								"images/debian-rootfs/ag",
								"images/debian-rootfs/ah",
								"images/debian-rootfs/ai",
								"images/debian-rootfs/aj",
								"images/debian-rootfs/ak",
								"images/debian-rootfs/al",
								"images/debian-rootfs/am",
								"images/debian-rootfs/an",
								"images/debian-rootfs/ao",
								"images/debian-rootfs/ap",
								"images/debian-rootfs/aq",
								"images/debian-rootfs/ar",
								"images/debian-rootfs/as",
								"images/debian-rootfs/at",
								"images/debian-rootfs/au",
								"images/debian-rootfs/av",
								"images/debian-rootfs/aw",
								"images/debian-rootfs/ax",
								"images/debian-rootfs/ay",
								"images/debian-rootfs/az",
								"images/debian-rootfs/ba",
								"images/debian-rootfs/bb",
								"images/debian-rootfs/bc",
								"images/debian-rootfs/bd",
								"images/debian-rootfs/be",
								"images/debian-rootfs/bf",
								"images/debian-rootfs/bg",
								"images/debian-rootfs/bh",
								"images/debian-rootfs/bi",
								"images/debian-rootfs/bj",
								"images/debian-rootfs/bk",
								"images/debian-rootfs/bl",
								"images/debian-rootfs/bm",
								"images/debian-rootfs/bn",
								"images/debian-rootfs/bo",
							],
						},
					},
				});
	if (anura) window.anura = anura;
	// @ts-expect-error For backwards compatibility
	if (anura) window.anura.fs.Shell = window.tfs.sh;
	window.AliceWM = AliceWM;
	window.LocalFS = LocalFS;
	window.ExternalApp = ExternalApp;
	window.ExternalLib = ExternalLib;
	window.electron = new Lemonade();
	await libcurl.readyPromise();
	const getupds = async () => {
		if (hash !== (await window.tb.fs.promises.readFile("/system/etc/terbium/hash.cache", "utf8"))) {
			await window.tb.fs.promises.writeFile("/system/etc/terbium/hash.cache", "invalid");
			window.tb.notification.Toast({
				application: "System",
				iconSrc: "/fs/apps/system/about.tapp/icon.svg",
				message: "A new version of terbium is ready to install",
				onOk: async () => {
					window.location.reload();
				},
			});
		}
	};
	if (!(await fileExists("/system/etc/terbium/hash.cache"))) {
		await window.tb.fs.promises.writeFile("/system/etc/terbium/hash.cache", "invalid");
		window.tb.notification.Toast({
			application: "System",
			iconSrc: "/fs/apps/system/about.tapp/icon.svg",
			message: "A new version of terbium is ready to install",
			onOk: async () => {
				window.location.reload();
			},
		});
	} else {
		getupds();
	}
	setInterval(() => {
		getupds();
	}, 300000);
	const libcurlload = (srv: any) => {
		window.tb.libcurl.set_websocket(srv);
	};
	const wsld = async () => {
		const settings: UserSettings = JSON.parse(await window.tb.fs.promises.readFile(`/home/${await window.tb.user.username()}/settings.json`, "utf8"));
		if (settings.wispServer === null) {
			libcurlload(wispServerUrl);
		} else {
			libcurlload(settings.wispServer);
		}
	};
	let triggered = false;
	const down = (e: KeyboardEvent) => {
		if (e.altKey && e.shiftKey) {
			if (!triggered) {
				window.tb.screen.captureScreen();
				triggered = true;
			}
		}
	};
	const up = (e: KeyboardEvent) => {
		if (!e.altKey || !e.shiftKey) {
			triggered = false;
		}
	};
	document.addEventListener("keydown", down);
	document.addEventListener("keyup", up);
	wsld();
	await window.tb.proxy.updateSWs();
	await window.tb.vfs.mountAll();
	const getchangelog = async () => {
		const reCache: Record<string, { hash: string; changeFile: string }> = await (await window.tb.libcurl.fetch("https://cdn.terbiumon.top/changelogs/versions.json")).json();
		const vInf = reCache[system.version("string") as string];
		if (hash === vInf.hash) {
			window.tb.window.create({
				title: "Changelog",
				src: vInf.changeFile,
				icon: "/fs/apps/system/about.tapp/icon.svg",
				size: {
					width: 600,
					height: 400,
				},
				proxy: true,
			});
		}
	};
	if (sessionStorage.getItem("justUpdated") === "true") {
		getchangelog();
		sessionStorage.removeItem("justUpdated");
	}
	if (await window.tb.tauth.isTACC()) {
		await window.tb.tauth.sync.retreive();
		window.tb.fs.watch(`/home/${await window.tb.user.username()}/settings.json`, { recursive: true }, (e: string, _f: string) => {
			if (e === "change" && window.tb.tauth.sync.isSyncing === false) {
				window.tb.tauth.sync.upload();
			}
		});
		window.tb.fs.watch(`/apps/user/${await window.tb.user.username()}/files/davs.json`, { recursive: true }, (e: string, _f: string) => {
			if (e === "change" && window.tb.tauth.sync.isSyncing === false) {
				window.tb.tauth.sync.upload();
			}
		});
		window.tb.fs.watch(`/apps/user/${await window.tb.user.username()}/app store/repos.json`, { recursive: true }, (e: string, _f: string) => {
			if (e === "change" && window.tb.tauth.sync.isSyncing === false) {
				window.tb.tauth.sync.upload();
			}
		});
	}
	launchProcs();
	document.addEventListener("libcurl_load", wsld);
	window.tb.dusk.start();
}
