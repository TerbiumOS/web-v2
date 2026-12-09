/**
 * @file src/sys/types.ts
 * @description This file contains all the types and interfaces used in the Terbium system.
 */

import type { ProxyTransport } from "@mercuryworkshop/proxy-transports";
import type * as ScramjetControllerGlobal from "@mercuryworkshop/scramjet-controller";
import type { FSType, ShellType, TFSType } from "@terbiumos/tfs";
import type { createAuthClient } from "better-auth/client";
import * as fflate from "fflate";
import type { NovaFacadeType } from "./nova";
import type { System } from "./apis/System";
import type { TSLParser } from "./apis/utils/TSLParser";
import type { WindowInformation } from "./liquor/AliceWM";
import type { ExternalApp } from "./liquor/coreapps/ExternalApp";
import type { ServerInfo, vFS } from "./vFS";

declare global {
	namespace React.JSX {
		interface IntrinsicElements {
			"window-area": React.DetailedHTMLProps<React.HTMLAttributes<HTMLDivElement>, HTMLDivElement>;
			window: React.HTMLAttributes<HTMLDivElement>;
			region: React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement>;
			"dock-item": React.DetailedHTMLProps<React.HTMLAttributes<HTMLDivElement>, HTMLDivElement>;
		}
	}
	interface Window {
		AliceWM: any;
		LocalFS: any;
		ExternalApp: any;
		ExternalLib: any;
		electron: any;
		tfs: TFSType;
		loadLock: boolean;
		libcurlLock: boolean;
		libcurlSession: any;
		__scramjet$config: SJConfig;
		__scramjet$flags: SJFlags;
		scramjetTb: SJController;
	}
}

export const isURL = /https?:\/\/(www\.)?[-a-zA-Z0-9@:%._+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_+.~#?&//=]*)/;
export const wispServerUrl = (import.meta.env.VITE_WISP_SERVER_URL as string) || `${location.protocol.replace("http", "ws")}//${location.hostname}:${location.port}/wisp/`;

export const dirExists = async (path: string): Promise<boolean> => {
	return new Promise(resolve => {
		if (!window.tb.fs) return resolve(false);
		window.tb.fs.exists(path, (exists: boolean) => {
			resolve(exists);
		});
	});
};

export const fileExists = async (path: string): Promise<boolean> => {
	return new Promise(resolve => {
		if (!window.tb.fs) return resolve(false);
		window.tb.fs.exists(path, (exists: boolean) => {
			resolve(exists);
		});
	});
};

export async function unzip(path: string, target: string) {
	const response = await fetch("/fs/" + path);
	const zipFileContent = await response.arrayBuffer();
	if (!(await dirExists(target))) {
		// @ts-expect-error types
		await window.tb.fs.promises.mkdir(target, { recursive: true });
	}
	const compressedFiles = fflate.unzipSync(new Uint8Array(zipFileContent));
	for (const [relativePath, content] of Object.entries(compressedFiles)) {
		const fullPath = `${target}/${relativePath}`;
		const pathParts = fullPath.split("/");
		let currentPath = "";
		for (let i = 0; i < pathParts.length; i++) {
			currentPath += pathParts[i] + "/";
			if (i === pathParts.length - 1 && !relativePath.endsWith("/")) {
				await window.tb.fs.promises.writeFile(currentPath.slice(0, -1), window.tb.buffer.from(content), "arraybuffer");
			} else if (!(await dirExists(currentPath))) {
				await window.tb.fs.promises.mkdir(currentPath);
			}
		}
		if (relativePath.endsWith("/")) {
			await window.tb.fs.promises.mkdir(fullPath);
		}
	}
	return "Done!";
}

/**
 * @interface User
 * @description The information about a user.
 * @property `id` The user ID.
 * @property `username` The username of the user.
 * @property `password` The password of the user.
 * @property `email` The email of the user.
 * @property `permissions` The permissions of the user.
 * @property `groups` The groups the user is in.
 */
export interface User {
	id: string;
	username: string;
	password: string | boolean;
	pfp: string;
	perm: Perm[];
	securityQuestion?: { question: string; answer: string };
	email?: string;
	groups?: string[];
}

/**
 * @interface Group
 * @description The information about a group.
 * @property `id` The group ID.
 * @property `name` The name of the group.
 * @property `permissions` The permissions of the group.
 * @property `users` The users in the group.
 */
export interface Group {
	id: string;
	name: string;
	perm: Perm[];
	users: string[];
}

/**
 * @enum Perm
 * @description The permissions that can be assigned to a user or group.
 * @constant `sys` The system permission. This is the highest level of permission and can only be assigned to the system administrator.
 * @constant `usr` The user permission. This is the default permission level for a user.
 * @constant `grp` The group permission. This is the default permission level for a group.
 * @constant `pub` The public permission. This is the lowest level of permission and is assigned to all users by default.
 */
export enum Perm {
	sys = 0,
	usr = 1,
	grp = 2,
	pub = 3,
}

export enum Errors {
	ENOENT = "ENOENT",
	EEXIST = "EEXIST",
	EISDIR = "EISDIR",
	ENOTDIR = "ENOTDIR",
	EPERM = "EPERM",
	EACCES = "EACCES",
	ENOTEMPTY = "ENOTEMPTY",
	EBUSY = "EBUSY",
	EROFS = "EROFS",
	ENOTFOUND = "ENOTFOUND",
	EINVALID = "EINVALID",
	EUNKNOWN = "EUNKNOWN",
	ECONFLICT = "ECONFLICT",
	EINVALIDARGS = "EINVALIDARGS",
	EINVALIDTYPE = "EINVALIDTYPE",
	EINVALIDNAME = "EINVALIDNAME",
	EINVALIDVALUE = "EINVALIDVALUE",
	EINVALIDPATH = "EINVALIDPATH",
	EINVALIDDATA = "EINVALIDDATA",
	EINVALIDSTATE = "EINVALIDSTATE",
	EINVALIDFORMAT = "EINVALIDFORMAT",
	EINVALIDLENGTH = "EINVALIDLENGTH",
	EINVALIDINDEX = "EINVALIDINDEX",
	EINVALIDKEY = "EINVALIDKEY",
	EINVALIDID = "EINVALIDID",
	EINVALIDDATE = "EINVALIDDATE",
	EINVALIDTIME = "EINVALIDTIME",
	EINVALIDDATETIME = "EINVALIDDATETIME",
	EINVALIDCHAR = "EINVALIDCHAR",
	EINVALIDCHARSET = "EINVALIDCHARSET",
	EINVALIDENCODING = "EINVALIDENCODING",
}

export enum ExitCodes {
	SUCCESS = 0,
	FAILURE = 1,
	FORBIDDEN = 2,
	INVALID = 3,
	ERROR = 4,
	TIMEOUT = 5,
	INTERRUPT = 6,
	ABORTED = 7,
}

/**
 * @interface ProcessInfo
 * @description The information about a process.
 * @property `name` The name of the process.
 * @property `pid` The process ID.
 * @property `token` The token of the process.
 * @property `parent` The parent process ID.
 * @property `children` The child process IDs.
 * @property `status` The status of the process.
 * @property `memory` The memory usage of the process.
 * @property `cpu` The CPU usage of the process.
 * @property `uptime` The time the process has been running.
 * @property `startTime` The time the process started.
 * @property `exitCode` The exit code of the process.
 */
export interface ProcessInfo {
	name: string;
	pid: number;
	parent: number;
	children: number[];
	status: "running" | "stopped";
	memory: number;
	cpu: number;
	uptime: number;
	startTime: number;
	exitCode: ExitCodes;
}

/**
 * @interface WindowConfig
 * @description The configuration for a window.
 * @property `title` The title of the window.
 * @property `icon` The icon of the window.
 * @property `src` The source of the window.
 * @property `size` The size of the window.
 * @property `controls` The controls of the window.
 * @property `resizable` Whether the window is resizable.
 * @property `maximizable` Whether the window is maximizable.
 * @property `minimizable` Whether the window is minimizable.
 * @property `closable` Whether the window is closable.
 * @property `snapable` Whether the window is snapable.
 */
export interface WindowConfig {
	title:
		| string
		| {
				text: string;
				weight?: number;
				html?: string;
		  };
	src: string;
	icon?: string;
	size?: {
		width?: number;
		height?: number;
		minWidth?: number;
		minHeight?: number;
	};
	single?: boolean;
	controls?: Array<"minimize" | "maximize" | "close">;
	resizable?: boolean;
	maximizable?: boolean;
	minimizable?: boolean;
	closable?: boolean;
	snapable?: boolean;
	message?: any;
	proxy?: boolean;

	// non window affecting properties
	pid?: string;
	wid?: string;
	zIndex?: number;
	focused?: boolean;

	/**
	 * Advanced window customization (experimental, opt-in)
	 * Enables custom window chrome and behaviors
	 */
	advanced?: {
		enabled: boolean;
		/**
		 * Window mode determines chrome behavior
		 * - frameless: App provides full titlebar in iframe
		 * - hybrid: App provides titlebar, OS provides controls
		 * - themed: OS chrome with custom styling
		 * - standard: Default Alexa chrome (fallback)
		 */
		titlebar?: {
			/**
			 * Height of custom titlebar area (px)
			 * Default: 40 (matches current chrome)
			 */
			height?: number;
			/**
			 * Whether OS should provide drag handler
			 * Default: true (makes titlebar draggable)
			 */
			draggable?: boolean;
			/**
			 * Whether double-click should maximize the window
			 * Default: true (enables double-click to maximize)
			 * Only applies to frameless windows
			 */
			doubleClickMaximize?: boolean;
			/**
			 * CSS classes to apply to titlebar region
			 */
			className?: string;
		};
	};
}

declare let props: any;

export interface NotificationProps {
	message: string;
	application: string;
	iconSrc: string;
	time?: number;
	onOk?: void | any;
	onCancel?: void | any;
	txt?: string;
}

export interface launcherProps {
	name: string;
	icon: string;
	src: string;
	user?: string;
}

export interface dialogProps {
	title: string;
	options?: {
		text: string;
		value: string;
	}[];
	message?: string;
	defaultValue?: string;
	filter?: string;
	defaultUsername?: string;
	defualtDir?: string;
	filename?: string;
	img?: string;
	onOk: void | any;
	onCancel?: void | any;
	sudo?: boolean;
	local?: boolean;
}

export interface cmprops {
	titlebar?: string | React.ReactNode;
	x: number;
	y: number;
	options: {
		text: string;
		color?: string;
		click: () => void;
	}[];
	iframe?: boolean;
}

export interface AppData {
	wmArgs: {
		app_id: string;
		title: {
			text: string;
			weight: number;
		};
		icon?: string;
		src: string;
		native: boolean;
		size: {
			width: number | string;
			height: number | string;
			minWidth?: number | string;
			minHeight?: number | string;
		};
		single: boolean;
		resizable?: boolean;
		snappable?: boolean;
	};
	icon: string;
	name: string;
	title: string;
}

export interface MediaProps {
	artist: string;
	track_name: string;
	creator: string;
	video_name: string;
	album?: string;
	time?: number;
	background?: string;
	endtime: number;
	onPausePlay: void;
	onSeek?: void;
	onNext?: void;
	onBack?: void;
}

export interface SJConfig {
	prefix: string;
	injectPath: string;
	scramjetPath: string;
	virtualWasmPath: string;
	wasmPath: string;
	codec: {
		encode: (url: string) => string;
		decode: (url: string) => string;
	};
}

export interface SJFlags {
	globals: {
		wrapfn: string;
		wrappropertybase: string;
		wrappropertyfn: string;
		cleanrestfn: string;
		importfn: string;
		rewritefn: string;
		metafn: string;
		wrappostmessagefn: string;
		pushsourcemapfn: string;
		trysetfn: string;
		templocid: string;
		tempunusedid: string;
	};
	flags: {
		syncxhr: boolean;
		strictRewrites: boolean;
		rewriterLogs: boolean;
		captureErrors: boolean;
		cleanErrors: boolean;
		scramitize: boolean;
		sourcemaps: boolean;
		destructureRewrites: boolean;
		allowInvalidJs: boolean;
		debugTrampolines: boolean;
		allowFailedIntercepts: boolean;
		encapsulateWorkers: boolean;
		debugSourceURL: boolean;
	};
	siteFlags: Record<string, any>;
	maskedfiles: string[];
}

export interface SJController {
	id: string;
	config: SJConfig;
	scramjetConfig: SJFlags;
	frames: ScramjetControllerGlobal.Frame[];
	serviceWorkerController: ServiceWorker | null;
	rpc: any;
	transport: ProxyTransport | null;
	controller: {
		createFrame: (e?: any) => ScramjetControllerGlobal.Frame;
	};
}

export type websocketUrl = `wss://${string}` | `ws://${string}`;

export interface UserSettings {
	wallpaper: string;
	wallpaperMode: "cover" | "contain" | "stretch";
	animations: boolean;
	/** @deprecated The proxy switching API is deprecated as Ultraviolet has reached End of Life and has been replaced with the latest scramjet version. It remains as a stub for legacy applications and will be removed in the future */
	proxy: "Ultraviolet" | "Scramjet";
	transport: "Default (Libcurl)" | "Anura BCC" | string;
	wispServer: websocketUrl | string | any;
	"battery-percent": boolean;
	accent: string;
	windowOptimizations?: boolean;
	showFPS?: boolean;
	notificationMode: "all" | "dnd" | "snooze-10" | "allow-apps";
	notificationAllowList?: string[];
	notificationSnoozeUntil?: number;
	times: {
		format: "12h" | "24h";
		internet: boolean;
		showSeconds: boolean;
	};
	window: {
		winAccent: string;
		blurlevel: number;
		alwaysMaximized: boolean;
		alwaysFullscreen: boolean;
	};
	scramjetFlags?: SJFlags;
}

export interface SysSettings {
	theme: string;
	"system-blur": boolean;
	"dock-full": boolean;
	fileAssociatedApps: Record<string, string>;
	location: string;
	weather: {
		unit: string;
	};
	"host-name": string;
	setup: boolean;
	defaultUser: string;
}

export interface ProcInf {
	name: string;
	size: { width: number | string; height: number | string };
	icon: string;
	pid: number;
	src: string;
	type: "window" | "runtime";
	onKill?: () => void;
}

export interface COM {
	registry: any;
	sh: ShellType;
	buffer: any;
	battery: {
		showPercentage(): void;
		hidePercentage(): void;
		canUse(): Promise<boolean>;
	};
	launcher: {
		addApp(props: launcherProps): Promise<boolean>;
		removeApp(name: string): Promise<boolean>;
	};
	/** @deprecated API Stub for legacy applications */
	theme: {
		get(): Promise<any>;
		set(data: any): Promise<boolean>;
	};
	desktop: {
		preferences: {
			setTheme(color: string): Promise<void>;
			theme(): void;
			setAccent(color: string): Promise<void>;
			getAccent(): Promise<string>;
		};
		wallpaper: {
			set(path: string): Promise<void>;
			contain(): Promise<void>;
			stretch(): Promise<void>;
			cover(): Promise<void>;
			fillMode(): Promise<any>;
		};
		dock: {
			pin(app: any): void;
			unpin(app: any): void;
		};
	};
	window: {
		getId(): void;
		create(props: WindowConfig): void;
		content: {
			get(): void;
			set(html: string | HTMLElement): void;
		};
		titlebar: {
			setColor(hex: string): void;
			setText(text: string): void;
			setBackgroundColor(hex: string): void;
		};
		island: {
			addControl(args: any): void;
			removeControl(control_id: string): void;
		};
		changeSrc(src: string): void;
		reload(): void;
		minimize(): void;
		maximize(): void;
		close(): void;
	};
	contextmenu: {
		create(props: cmprops): void;
		close(): void;
	};
	user: {
		username(): Promise<string>;
		pfp(): Promise<string>;
	};
	proxy: {
		/**
		 * @deprecated The Proxy switching APIs is deprecated as Ultraviolet has reached End of Life and has been replaced with the latest scramjet version. It remains as a stub for legacy applications and will be removed in the future
		 */
		get(): Promise<"Ultraviolet" | "Scramjet">;
		/**
		 * @deprecated The Proxy switching APIs is deprecated as Ultraviolet has reached End of Life and has been replaced with the latest scramjet version. It remains as a stub for legacy applications and will be removed in the future
		 */
		set(proxy: string): Promise<boolean>;
		updateSWs(): Promise<boolean>;
		encode(url: string, encoder: string): Promise<string>;
		decode(url: string, decoder: string): Promise<string>;
	};
	notification: {
		Message(props: NotificationProps): void | Promise<void>;
		Toast(props: NotificationProps): void | Promise<void>;
		Installing<T>(props: NotificationProps, task?: Promise<T> | (() => Promise<T>), doneToast?: Partial<NotificationProps> | null, failToast?: Partial<NotificationProps> | null): Promise<T | undefined> | void;
	};
	dialog: {
		Alert(props: dialogProps): void;
		Message(props: dialogProps): void;
		Select(props: dialogProps): void;
		Auth(iprops: dialogProps, options: { sudo: boolean }): void;
		Permissions(props: dialogProps): void;
		FileBrowser(props: dialogProps): void;
		DirectoryBrowser(props: dialogProps): void;
		SaveFile(props: dialogProps): void;
		Cropper(props: dialogProps): void;
		WebAuth(props: dialogProps): void;
	};
	system: {
		version(): string | number | unknown;
		instance: System["instance"];
		edition(): "normal" | "lite";
		openApp(pkg: string, options?: Partial<WindowConfig>): Promise<void>;
		download(url: string, location: string): Promise<void>;
		exportfs(): void;
		scanintegrity(): void;
		TSLParser: TSLParser;
		users: {
			list(): Promise<string[]>;
			add(user: User): Promise<boolean>;
			remove(id: string): Promise<boolean>;
			update(user: User): Promise<void>;
			renameUser(olduser: string, newuser: string): Promise<void>;
		};
		bootmenu: {
			addEntry(name: string, file: string): void;
			removeEntry(name: string): void;
		};
		startup: {
			addProc(apporname: string, target: "System" | "User", cmd?: string): Promise<void>;
			removeProc(apporname: string, target: "System" | "User"): Promise<void>;
			enable(apporname: string, target: "System" | "User"): Promise<void>;
			disable(apporname: string, target: "System" | "User"): Promise<void>;
			list(): Promise<string[]>;
		};
	};
	libcurl: NovaFacadeType;
	net: NovaFacadeType;
	fflate: typeof fflate;
	fs: FSType;
	vfs: vFS;
	tauth: {
		client: ReturnType<typeof createAuthClient>;
		signIn(email: string, password: string): Promise<any>;
		signOut(): Promise<void>;
		isTACC(username?: string): Promise<boolean>;
		updateInfo(data: any): Promise<void>;
		reauth(): Promise<void>;
		sync: {
			retreive: () => Promise<void>;
			upload: () => Promise<void>;
			isSyncing: boolean;
		};
		getInfo(username?: string): Promise<any>;
	};
	crypto(pass: string, file: string): Promise<string>;
	platform: {
		getPlatform(): Promise<"desktop" | "mobile">;
	};
	process: {
		procs: Record<number, ProcInf>;
		kill(config: string | number | any): void;
		list(): Record<number, ProcInf>;
		create(type: "window" | "runtime", config: any): void;
		parse: {
			build(src: string): void;
		};
	};
	screen: {
		captureScreen(): Promise<void>;
	};
	mediaplayer: {
		music(props: MediaProps): void;
		video(props: MediaProps): void;
		hide(): void;
		pauseplay(): void;
		isExisting(): void | boolean | Promise<boolean>;
	};
	file: {
		handler: {
			openFile(path: string, type: string): void | Promise<void>;
			addHandler(app: string, ext: string): boolean | Promise<boolean>;
			removeHandler(ext: string): boolean | Promise<boolean>;
		};
		icons: {
			get(ext: string): Promise<string>;
			set(ext: string, iconPath: string): Promise<boolean>;
			remove(ext: string): Promise<boolean>;
		};
	};
	node: {
		webContainer: object;
		servers: Map<number, string>;
		isReady: boolean;
		start: () => void;
		stop(): Promise<boolean>;
	};
	dusk: import("./Node/runtimes/Dusk/types").TerbiumDuskAPI;
}

export interface AnuraWMWeakRef {
	element: HTMLDivElement | Element | null;
	content: HTMLDivElement | undefined | null;
	app: ExternalApp;
	dragForceX: 0;
	dragForceY: 0;
	dragging: false;
	height: number | string;
	width: number | string;
	pid: number | null;
	state: null;
	maximized: false;
	minimizing: false;
	mouseLeft: null;
	mouseTop: null;
	onclose: () => null;
	onfocus: () => null;
	onresize: (_w: number, _h: number) => null;
	onsnap: (_side: string) => null;
	onunmaximize: () => null;
	restoreSvg: null | SVGElement | ChildNode;
	kill: () => void;
	alive: boolean;
	maximizeImg: null | SVGElement | ChildNode;
	maximizeSvg: null | SVGElement | ChildNode;
	wininfo: WindowInformation;
	title: string;
}

export interface TAuthReturnType {
	user: any;
	settings: [
		{
			settings: UserSettings;
			apps: {
				repos: string[];
				installed: string[];
			};
			davs: ServerInfo[];
		},
	];
}

export interface TAuthSSData {
	settings: {
		settings: UserSettings;
		apps: {
			repos: string[];
			installed: string[];
		};
		davs: ServerInfo[];
	}[];
}
