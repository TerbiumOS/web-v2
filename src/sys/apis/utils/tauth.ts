import { createAuthClient } from "better-auth/client";
import { net as libcurl } from "../../nova";
import { type TAuthReturnType, wispServerUrl } from "../../types";

type TbsRecord = TAuthReturnType["settings"][number];

const userIdentityKeys = new Set(["id", "username", "password", "perm", "pfp", "email", "securityQuestion"]);

function sanitizeSettings(value: unknown): Record<string, unknown> | null {
	if (!value || typeof value !== "object" || Array.isArray(value)) return null;
	return Object.fromEntries(Object.entries(value).filter(([key]) => !userIdentityKeys.has(key)));
}

function normalizeTbsValue(value: unknown): TbsRecord[] | null {
	const records = Array.isArray(value) ? value : value && typeof value === "object" ? [value] : [];
	const normalized = records.flatMap(record => {
		if (!record || typeof record !== "object") return [];
		const candidate = record as Partial<TbsRecord>;
		const settings = sanitizeSettings(candidate.settings);
		if (!settings || !Array.isArray(candidate.davs)) return [];
		const apps = Array.isArray(candidate.apps) ? { repos: [], installed: [] } : candidate.apps;
		if (!apps || typeof apps !== "object") return [];
		return [{ settings, apps, davs: candidate.davs } as TbsRecord];
	});
	return normalized.length > 0 ? normalized : null;
}

function parseTbsValue(value: unknown): unknown {
	if (typeof value !== "string") return value;
	try {
		return JSON.parse(value);
	} catch {
		return null;
	}
}

export const auth = createAuthClient({
	baseURL: "https://auth.terbiumon.top",
	fetchOptions: {
		customFetchImpl: async (input: string | URL | Request, init?: RequestInit | undefined) => {
			if (!window.libcurlLock) {
				window.libcurlLock = true;
				await libcurl.readyPromise();
				libcurl.set_websocket(wispServerUrl);
			}
			const savedCookies = localStorage.getItem("libcurl_cookies") || "";
			const session = new libcurl.HTTPSession({
				enable_cookies: true,
				cookie_jar: savedCookies,
			});
			session.import_cookies();
			try {
				const headers = new Headers(init?.headers);
				if (!headers.has("origin") && !headers.has("referer")) {
					headers.set("origin", window.location.origin);
				}
				const response = await session.fetch(input.toString(), {
					...init,
					headers,
				});
				return response;
			} finally {
				const currentCookies = session.export_cookies();
				localStorage.setItem("libcurl_cookies", currentCookies);
				session.close();
			}
		},
	},
});

export async function getinfo(user?: string | null, pass?: string | null, setting?: string): Promise<TAuthReturnType> {
	if (user && pass) {
		console.log("[TAUTH] Signing in with provided credentials...");
		await auth.signIn.email({
			email: user,
			password: pass,
			rememberMe: true,
		});
	}

	const response = await auth.$fetch("https://auth.terbiumon.top/user/info", {
		credentials: "include",
		method: "GET",
		headers: {
			"Content-Type": "application/json",
		},
	});
	const uinf = !response.error ? response.data : { error: "Failed to fetch user info" };

	const sr = setting
		? await auth.$fetch(`https://auth.terbiumon.top/kv/retrieve/${setting}`, {
				credentials: "include",
				method: "GET",
				headers: {
					"Content-Type": "application/json",
				},
			})
		: null;
	const settings = sr === null || sr.error ? null : normalizeTbsValue(parseTbsValue(sr.data?.value));

	return {
		user: uinf,
		settings: settings
			? settings
			: (() => {
					if (sr !== null && !sr.error) {
						if (window.tb.notification) {
							window.tb.notification.Toast({
								message: "Your session is out of date. Click OK to sign in to Terbium Cloud again",
								application: "System",
								iconSrc: "/fs/apps/system/about.tapp/icon.svg",
								onOk: async () => {
									await window.tb.tauth.reauth();
								},
								time: 6000,
							});
						}
						return null;
					}
					return null;
				})(),
	};
}

export async function setinfo(user?: string | null, pass?: string | null, setting?: string, toset?: any) {
	if (user && pass) {
		console.log("[TAUTH] Signing in with provided credentials...");
		await auth.signIn.email({
			email: user,
			password: pass,
			rememberMe: true,
		});
	}
	if (!setting || !toset) {
		return { error: "No setting or value to set provided" };
	}

	const payload = setting === "tbs" && !Array.isArray(toset) ? [toset] : toset;
	const response = await auth.$fetch(`https://auth.terbiumon.top/kv/set/${setting}`, {
		credentials: "include",
		method: "POST",
		body: JSON.stringify({
			value: JSON.stringify(payload),
		}),
		headers: {
			"Content-Type": "application/json",
		},
	});
	const changer = !response.error ? response.data : { error: "Failed to set info" };
	return changer;
}
