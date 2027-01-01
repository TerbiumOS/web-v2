import { LibCurl, type NovaHTTPSession } from "@nightnetwork/nova";
import initNova from "@nightnetwork/nova";
import { version } from "../../package.json";

type NovaLike = InstanceType<typeof LibCurl>;

/**
 * Nova-backed libcurl.js compatibility surface. Nova's WASM is initialized
 * once and all callers share this handle, just like the old libcurl singleton.
 */
class NovaFacade {
	private instance: NovaLike | null = null;
	private initPromise: Promise<void>;
	private websocket?: string;
	onload?: () => void;

	constructor() {
		this.initPromise = this.initialize();
	}

	private async initialize() {
		await initNova();
		this.instance = new LibCurl();
		this.instance.setopt("user-agent", `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/165.0.0 Safari/537.36 Terbium-Browser/${version}`);
		if (this.websocket) this.instance.set_websocket(this.websocket);
		this.onload?.();
	}

	async readyPromise() {
		await this.initPromise;
	}

	get ready() {
		return this.instance !== null;
	}

	async load_wasm(_url?: string | null) {
		await this.initPromise;
	}

	async fetch(input: any, options?: RequestInit) {
		await this.readyPromise();
		return this.instance!.fetch(input, options ?? {});
	}

	set_websocket(url: string) {
		this.websocket = url;
		if (this.instance) this.instance.set_websocket(url);
	}

	get version() {
		return this.instance?.version ?? { lib: "nova" };
	}

	get transport() {
		return this.instance?.transport ?? "wisp";
	}

	set transport(value: string) {
		void value;
	}

	get HTTPSession() {
		const facade = this;
		return class Session {
			private session: NovaHTTPSession | null = null;
			private cookies = "";
			constructor(private readonly options: any = {}) {}
			private async get() {
				await facade.readyPromise();
				if (!this.session) {
					const SessionConstructor = facade.instance!.HTTPSession;
					this.session = new SessionConstructor(this.options);
					if (this.cookies) this.session.import_cookies(this.cookies);
				}
				return this.session;
			}
			async fetch(input: any, options: any) {
				return (await this.get()).fetch(input, options);
			}
			import_cookies(cookies?: string) {
				const source = cookies ?? this.options.cookie_jar ?? "";
				this.cookies = source;
				if (this.session && source) this.session.import_cookies(source);
			}
			export_cookies() {
				return this.session?.export_cookies() ?? this.cookies;
			}
			close() {
				this.session?.close();
				this.session = null;
			}
			set_connections() {}
		};
	}

	get WebSocket() {
		const facade = this;
		return class Socket {
			binaryType = "blob";
			onopen: ((event: Event) => void) | null = null;
			onclose: ((event: CloseEvent) => void) | null = null;
			onerror: ((event: Event) => void) | null = null;
			onmessage: ((event: MessageEvent) => void) | null = null;
			private socket: WebSocket | null = null;
			constructor(
				private readonly url: string,
				private readonly protocols?: string[],
				private readonly options?: any,
			) {
				void facade.readyPromise().then(() => {
					this.socket = new facade.instance!.WebSocket(this.url, this.protocols, this.options);
					this.socket.binaryType = this.binaryType;
					this.socket.onopen = event => this.onopen?.(event);
					this.socket.onclose = event => this.onclose?.(event);
					this.socket.onerror = event => this.onerror?.(event);
					this.socket.onmessage = event => this.onmessage?.(event);
				});
			}
			send(data: string | ArrayBufferLike | Blob | ArrayBufferView) {
				if (this.socket) this.socket.send(data);
			}
			close(code?: number, reason?: string) {
				this.socket?.close(code, reason);
			}
		};
	}
}

export const nova = new NovaFacade();
export const net = nova;
export type NovaFacadeType = typeof nova;
