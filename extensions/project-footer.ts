import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext, ReadonlyFooterDataProvider, Theme, ThemeColor } from "@earendil-works/pi-coding-agent";
import type { Component, TUI } from "@earendil-works/pi-tui";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { homedir } from "node:os";
import { basename, resolve } from "node:path";

const ANSI_RESET = "\x1b[0m";
const ANSI_BOLD = "\x1b[1m";
const ANSI_PATTERN = /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g;

const STATUS_LABELS: Record<string, string> = {
	"local-shell": "shell",
	"prompt-queue": "queue",
};

const STATUS_PRIORITY: Record<string, number> = {
	jj: 10,
	"local-shell": 20,
	"prompt-queue": 30,
	rtk: 40,
};

type Rgb = {
	r: number;
	g: number;
	b: number;
};

type PathPalette = {
	hash: number;
	background: Rgb;
	foreground: Rgb;
};

type ProjectChipSegment = {
	label: string;
	palettePath: string;
};

type ProjectIdentity = {
	chipSegments: ProjectChipSegment[];
};

type StatusTone = Extract<ThemeColor, "success" | "warning" | "error" | "dim" | "text">;

type NormalizedStatus = {
	key: string;
	label: string;
	value: string;
	tone: StatusTone;
};

type StatusVisibilityMode = "compact" | "verbose";

type StatusVisibilityConfig = {
	hideEmpty: boolean;
	hiddenKeys: Set<string>;
	mode: StatusVisibilityMode;
	maxCount?: number;
};

type UsageTotals = {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	cost: number;
};

type FooterInstallation = {
	cleanup?: () => void;
	token?: symbol;
	activeToken?: symbol;
};

type SessionEntryForUsage = ReturnType<ExtensionContext["sessionManager"]["getEntries"]>[number];

function fnv1a(text: string): number {
	let hash = 0x811c9dc5;
	for (let index = 0; index < text.length; index++) {
		hash ^= text.charCodeAt(index);
		hash = Math.imul(hash, 0x01000193);
	}
	return hash >>> 0;
}

function hslToRgb(hue: number, saturationPercent: number, lightnessPercent: number): Rgb {
	const normalizedHue = (((hue % 360) + 360) % 360) / 60;
	const saturation = saturationPercent / 100;
	const lightness = lightnessPercent / 100;
	const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
	const x = chroma * (1 - Math.abs((normalizedHue % 2) - 1));
	const match = lightness - chroma / 2;

	let r = 0;
	let g = 0;
	let b = 0;

	if (normalizedHue < 1) {
		r = chroma;
		g = x;
	} else if (normalizedHue < 2) {
		r = x;
		g = chroma;
	} else if (normalizedHue < 3) {
		g = chroma;
		b = x;
	} else if (normalizedHue < 4) {
		g = x;
		b = chroma;
	} else if (normalizedHue < 5) {
		r = x;
		b = chroma;
	} else {
		r = chroma;
		b = x;
	}

	return {
		r: Math.round((r + match) * 255),
		g: Math.round((g + match) * 255),
		b: Math.round((b + match) * 255),
	};
}

function srgbChannelToLinear(channel: number): number {
	const value = channel / 255;
	return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(color: Rgb): number {
	return 0.2126 * srgbChannelToLinear(color.r) + 0.7152 * srgbChannelToLinear(color.g) + 0.0722 * srgbChannelToLinear(color.b);
}

function pathPalette(fullPath: string): PathPalette {
	const hash = fnv1a(resolve(fullPath));
	const hue = hash % 360;
	const saturation = 68 + ((hash >>> 8) % 16);
	const lightness = 36 + ((hash >>> 16) % 10);
	const background = hslToRgb(hue, saturation, lightness);
	const foreground = relativeLuminance(background) > 0.42 ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 };
	return { hash, background, foreground };
}

function sgrFg(color: Rgb): string {
	return `\x1b[38;2;${color.r};${color.g};${color.b}m`;
}

function sgrBg(color: Rgb): string {
	return `\x1b[48;2;${color.r};${color.g};${color.b}m`;
}

function projectChipSegment(fullPath: string, label: string): string {
	const palette = pathPalette(fullPath);
	return `${sgrBg(palette.background)}${sgrFg(palette.foreground)}${ANSI_BOLD} ${label} ${ANSI_RESET}`;
}

function projectChip(segments: ProjectChipSegment[]): string {
	return segments.map((segment) => projectChipSegment(segment.palettePath, segment.label)).join("/");
}

function projectIdentity(filePath: string): ProjectIdentity {
	const resolvedPath = resolve(filePath);
	const pathParts = resolvedPath.split(/[\\/]+/);
	const workspacesIndex = pathParts.lastIndexOf("workspaces");

	if (workspacesIndex >= 0 && workspacesIndex + 2 < pathParts.length) {
		const projectName = pathParts[workspacesIndex + 1];
		const workspaceName = pathParts[workspacesIndex + 2];
		if (projectName && workspaceName) {
			const projectPath = pathParts.slice(0, workspacesIndex + 2).join("/") || resolvedPath;
			const workspacePath = pathParts.slice(0, workspacesIndex + 3).join("/") || resolvedPath;
			return {
				chipSegments: [
					{ label: projectName, palettePath: projectPath },
					{ label: workspaceName, palettePath: workspacePath },
				],
			};
		}
	}

	return {
		chipSegments: [{ label: basename(resolvedPath) || resolvedPath, palettePath: resolvedPath }],
	};
}

function shortPath(filePath: string): string {
	const resolvedPath = resolve(filePath);
	const home = resolve(homedir());
	if (resolvedPath === home) return "~";
	if (resolvedPath.startsWith(`${home}/`)) return `~${resolvedPath.slice(home.length)}`;
	return resolvedPath;
}

function sanitizeStatusText(text: string): string {
	return text
		.replace(ANSI_PATTERN, "")
		.replace(/[\r\n\t]/g, " ")
		.replace(/[\u0000-\u001f\u007f]/g, "")
		.replace(/ +/g, " ")
		.trim();
}

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function statusLabel(key: string): string {
	const label = sanitizeStatusText(STATUS_LABELS[key] ?? key.replace(/^pi-/, "").replace(/-/g, " "));
	return label.length > 0 ? label : "status";
}

function stripStatusLabel(text: string, key: string, label: string): string {
	const candidates = Array.from(new Set([label, key, key.replace(/-/g, " ")])).filter(Boolean);
	for (const candidate of candidates) {
		const stripped = text.replace(new RegExp(`^${escapeRegExp(candidate)}\\s*:?\\s*`, "i"), "").trim();
		if (stripped !== text && stripped.length > 0) return stripped;
	}
	return text;
}

function statusTone(label: string, value: string): StatusTone {
	const normalizedLabel = label.toLowerCase();
	const normalizedValue = value.toLowerCase();

	if (/\b(error|failed|failure|blocked|denied)\b/.test(normalizedValue)) return "error";
	if (/\b(changes|dirty|enter|missing|paused|queued|pending|running)\b/.test(normalizedValue)) return "warning";
	if (/\b(clean|active|ready|done|ok|available|enabled|on)\b/.test(normalizedValue)) return "success";
	if (/\b(empty|none|disabled|off)\b/.test(normalizedValue)) return "dim";
	if (normalizedLabel === "rtk") return "success";
	return "text";
}

function normalizeStatus(key: string, text: string): NormalizedStatus {
	const label = statusLabel(key);
	const sanitized = sanitizeStatusText(text);
	const value = stripStatusLabel(sanitized, key, label);
	return { key, label, value, tone: statusTone(label, value) };
}

function formatTokens(count: number): string {
	if (count < 1000) return count.toString();
	if (count < 10000) return `${(count / 1000).toFixed(1)}k`;
	if (count < 1000000) return `${Math.round(count / 1000)}k`;
	if (count < 10000000) return `${(count / 1000000).toFixed(1)}M`;
	return `${Math.round(count / 1000000)}M`;
}

function styledStatusSegment(status: NormalizedStatus, theme: Theme): string {
	const label = theme.fg("accent", theme.bold(status.label));
	const separator = theme.fg("dim", ": ");
	const value = theme.fg(status.tone, status.value || "none");
	return `${label}${separator}${value}`;
}

function envFlag(name: string, defaultValue: boolean): boolean {
	const value = process.env[name]?.trim().toLowerCase();
	if (value === undefined || value === "") return defaultValue;
	return !["0", "false", "no", "off"].includes(value);
}

function envList(name: string): Set<string> {
	return new Set((process.env[name] ?? "")
		.split(",")
		.map((part) => part.trim().toLowerCase())
		.filter(Boolean));
}

function envPositiveInteger(name: string): number | undefined {
	const parsed = Number.parseInt(process.env[name] ?? "", 10);
	return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function statusVisibilityConfig(): StatusVisibilityConfig {
	const mode = process.env.PI_PROJECT_FOOTER_STATUS_MODE?.trim().toLowerCase() === "verbose" ? "verbose" : "compact";
	return {
		hideEmpty: envFlag("PI_PROJECT_FOOTER_HIDE_EMPTY_STATUSES", mode === "compact"),
		hiddenKeys: envList("PI_PROJECT_FOOTER_HIDE_STATUS_KEYS"),
		mode,
		maxCount: envPositiveInteger("PI_PROJECT_FOOTER_MAX_STATUS_COUNT"),
	};
}

function isEmptyStatus(status: NormalizedStatus): boolean {
	return status.value.trim().length === 0 || /^(?:empty|none|no status|inactive|disabled|off)$/i.test(status.value.trim());
}

function isNoGoalStatus(status: NormalizedStatus): boolean {
	return status.key.toLowerCase() === "goal" && /^(?:empty|none|no goal|inactive|disabled|off)$/i.test(status.value.trim());
}

function shouldShowStatus(status: NormalizedStatus, config: StatusVisibilityConfig): boolean {
	if (config.hiddenKeys.has(status.key.toLowerCase())) return false;
	if (config.mode === "compact" && isNoGoalStatus(status)) return false;
	if (config.hideEmpty && isEmptyStatus(status)) return false;
	return true;
}

function sortedStatuses(footerData: ReadonlyFooterDataProvider, config: StatusVisibilityConfig = statusVisibilityConfig()): NormalizedStatus[] {
	const statuses = Array.from(footerData.getExtensionStatuses().entries())
		.sort(([leftKey], [rightKey]) => {
			const leftPriority = STATUS_PRIORITY[leftKey] ?? 1000;
			const rightPriority = STATUS_PRIORITY[rightKey] ?? 1000;
			return leftPriority === rightPriority ? leftKey.localeCompare(rightKey) : leftPriority - rightPriority;
		})
		.map(([key, text]) => normalizeStatus(key, text))
		.filter((status) => shouldShowStatus(status, config));

	return config.maxCount === undefined ? statuses : statuses.slice(0, config.maxCount);
}

function addNumber(left: number, right: unknown): number {
	return left + (typeof right === "number" && Number.isFinite(right) ? right : 0);
}

function assistantUsageTotalsFromEntries(entries: SessionEntryForUsage[]): UsageTotals {
	let input = 0;
	let output = 0;
	let cacheRead = 0;
	let cacheWrite = 0;
	let cost = 0;

	for (const entry of entries) {
		if (entry.type !== "message" || entry.message.role !== "assistant") continue;
		const usage = (entry.message as AssistantMessage).usage;
		if (!usage) continue;
		input = addNumber(input, usage.input);
		output = addNumber(output, usage.output);
		cacheRead = addNumber(cacheRead, usage.cacheRead);
		cacheWrite = addNumber(cacheWrite, usage.cacheWrite);
		cost = addNumber(cost, usage.cost?.total);
	}

	return { input, output, cacheRead, cacheWrite, cost };
}

function assistantUsageTotals(ctx: ExtensionContext): UsageTotals {
	return assistantUsageTotalsFromEntries(ctx.sessionManager.getEntries());
}

function usageCacheValue(value: unknown): string {
	return typeof value === "number" && Number.isFinite(value) ? String(value) : "0";
}

function assistantUsageSignature(entry: SessionEntryForUsage | undefined): string {
	if (!entry || entry.type !== "message" || entry.message.role !== "assistant") return "";
	const usage = (entry.message as AssistantMessage).usage;
	if (!usage) return "no-usage";
	return [usage.input, usage.output, usage.cacheRead, usage.cacheWrite, usage.cost?.total].map(usageCacheValue).join(",");
}

function assistantUsageCacheKey(ctx: ExtensionContext, entries: SessionEntryForUsage[]): string {
	const lastEntry = entries[entries.length - 1];
	return [ctx.sessionManager.getLeafId(), entries.length, lastEntry?.id ?? "", lastEntry?.timestamp ?? "", assistantUsageSignature(lastEntry)].join("|");
}

class ProjectFooter implements Component {
	private readonly pi: ExtensionAPI;
	private readonly ctx: ExtensionContext;
	private readonly theme: Theme;
	private readonly footerData: ReadonlyFooterDataProvider;
	private readonly cleanup: () => void;
	private usageCache: { key: string; totals: UsageTotals } | undefined;

	constructor(pi: ExtensionAPI, ctx: ExtensionContext, theme: Theme, footerData: ReadonlyFooterDataProvider, cleanup: () => void) {
		this.pi = pi;
		this.ctx = ctx;
		this.theme = theme;
		this.footerData = footerData;
		this.cleanup = cleanup;
	}

	render(width: number): string[] {
		if (width <= 0) return [""];

		const lines = [this.renderProjectLine(width), this.renderStatsLine(width)];
		const statusLine = this.renderStatusLine(width);
		if (statusLine) lines.push(statusLine);
		return lines;
	}

	invalidate(): void {
		this.usageCache = undefined;
	}

	dispose(): void {
		this.cleanup();
	}

	private renderProjectLine(width: number): string {
		const cwd = this.ctx.sessionManager.getCwd() || this.ctx.cwd;
		const identity = projectIdentity(cwd);

		let location = shortPath(cwd);
		const branch = this.footerData.getGitBranch();
		if (branch) location = `${location} (${branch})`;

		const sessionName = this.ctx.sessionManager.getSessionName();
		if (sessionName) location = `${location} • ${sessionName}`;

		const line = `${projectChip(identity.chipSegments)} ${this.theme.fg("muted", location)}`;
		return truncateToWidth(line, width, this.theme.fg("dim", "…"));
	}

	private renderStatsLine(width: number): string {
		const totals = this.getAssistantUsageTotals();
		const statsParts: string[] = [];
		if (totals.input) statsParts.push(`↑${formatTokens(totals.input)}`);
		if (totals.output) statsParts.push(`↓${formatTokens(totals.output)}`);
		if (totals.cacheRead) statsParts.push(`R${formatTokens(totals.cacheRead)}`);
		if (totals.cacheWrite) statsParts.push(`W${formatTokens(totals.cacheWrite)}`);

		const usingSubscription = this.ctx.model ? this.ctx.modelRegistry.isUsingOAuth(this.ctx.model) : false;
		if (totals.cost || usingSubscription) {
			statsParts.push(`$${totals.cost.toFixed(3)}${usingSubscription ? " (sub)" : ""}`);
		}

		const contextUsage = this.ctx.getContextUsage();
		const contextWindow = contextUsage?.contextWindow ?? this.ctx.model?.contextWindow ?? 0;
		const contextPercent = contextUsage?.percent;
		const contextDisplay = contextPercent === null || contextPercent === undefined ? `?/${formatTokens(contextWindow)}` : `${contextPercent.toFixed(1)}%/${formatTokens(contextWindow)}`;
		const contextDisplayWithAuto = `${contextDisplay} (auto)`;
		const contextPart = contextPercent !== null && contextPercent !== undefined && contextPercent > 90
			? this.theme.fg("error", contextDisplayWithAuto)
			: contextPercent !== null && contextPercent !== undefined && contextPercent > 70
				? this.theme.fg("warning", contextDisplayWithAuto)
				: contextDisplayWithAuto;
		statsParts.push(contextPart);

		let statsLeft = statsParts.join(" ");
		let statsLeftWidth = visibleWidth(statsLeft);
		if (statsLeftWidth > width) {
			statsLeft = truncateToWidth(statsLeft, width, "…");
			statsLeftWidth = visibleWidth(statsLeft);
		}

		const modelName = this.ctx.model?.id ?? "no-model";
		let rightSideWithoutProvider = modelName;
		if (this.ctx.model?.reasoning) {
			const thinkingLevel = this.pi.getThinkingLevel() || "off";
			rightSideWithoutProvider = thinkingLevel === "off" ? `${modelName} • thinking off` : `${modelName} • ${thinkingLevel}`;
		}

		let rightSide = rightSideWithoutProvider;
		if (this.footerData.getAvailableProviderCount() > 1 && this.ctx.model) {
			rightSide = `(${this.ctx.model.provider}) ${rightSideWithoutProvider}`;
			if (statsLeftWidth + 2 + visibleWidth(rightSide) > width) rightSide = rightSideWithoutProvider;
		}

		const rightSideWidth = visibleWidth(rightSide);
		const minimumPadding = 2;
		let statsLine: string;
		if (statsLeftWidth + minimumPadding + rightSideWidth <= width) {
			statsLine = `${statsLeft}${" ".repeat(width - statsLeftWidth - rightSideWidth)}${rightSide}`;
		} else {
			const availableForRight = width - statsLeftWidth - minimumPadding;
			if (availableForRight > 0) {
				const truncatedRight = truncateToWidth(rightSide, availableForRight, "");
				statsLine = `${statsLeft}${" ".repeat(Math.max(0, width - statsLeftWidth - visibleWidth(truncatedRight)))}${truncatedRight}`;
			} else {
				statsLine = statsLeft;
			}
		}

		const remainder = statsLine.slice(statsLeft.length);
		return `${this.theme.fg("dim", statsLeft)}${this.theme.fg("dim", remainder)}`;
	}

	private getAssistantUsageTotals(): UsageTotals {
		const entries = this.ctx.sessionManager.getEntries();
		const key = assistantUsageCacheKey(this.ctx, entries);
		if (this.usageCache?.key === key) return this.usageCache.totals;

		const totals = assistantUsageTotalsFromEntries(entries);
		this.usageCache = { key, totals };
		return totals;
	}

	private renderStatusLine(width: number): string | undefined {
		const statuses = sortedStatuses(this.footerData);
		if (statuses.length === 0) return undefined;

		const separator = this.theme.fg("muted", " │ ");
		const line = statuses.map((status) => styledStatusSegment(status, this.theme)).join(separator);
		return truncateToWidth(line, width, this.theme.fg("dim", "…"));
	}
}

function ownsInstalledFooter(installation: FooterInstallation): boolean {
	return installation.cleanup !== undefined && installation.token !== undefined && installation.activeToken === installation.token;
}

function clearInstalledFooter(installation: FooterInstallation) {
	const cleanup = installation.cleanup;
	installation.cleanup = undefined;
	installation.token = undefined;
	installation.activeToken = undefined;
	cleanup?.();
}

function installFooter(pi: ExtensionAPI, ctx: ExtensionContext, installation: FooterInstallation): boolean {
	if (!ctx.hasUI) return false;
	clearInstalledFooter(installation);
	const token = Symbol("project-footer");
	ctx.ui.setFooter((tui: TUI, theme: Theme, footerData: ReadonlyFooterDataProvider) => {
		const unsubscribeBranch = footerData.onBranchChange(() => tui.requestRender());
		let disposed = false;
		const cleanup = () => {
			if (disposed) return;
			disposed = true;
			unsubscribeBranch();
			if (installation.token === token) {
				installation.cleanup = undefined;
				installation.token = undefined;
			}
			if (installation.activeToken === token) installation.activeToken = undefined;
		};
		installation.cleanup = cleanup;
		installation.token = token;
		installation.activeToken = token;
		return new ProjectFooter(pi, ctx, theme, footerData, cleanup);
	});
	return true;
}

export default function projectFooterExtension(pi: ExtensionAPI) {
	let enabled = process.env.PI_PROJECT_FOOTER_DISABLED !== "1";
	const installation: FooterInstallation = {};

	pi.on("session_start", async (_event, ctx) => {
		if (enabled) installFooter(pi, ctx, installation);
	});

	pi.on("session_shutdown", async () => {
		clearInstalledFooter(installation);
	});

	pi.registerCommand("project-footer", {
		description: "Toggle the hashed project-color footer. Args: on|off|status.",
		handler: async (args, ctx) => {
			const command = args.trim().toLowerCase();
			if (command === "" || command === "status") {
				const active = installation.cleanup ? "active" : "not active";
				ctx.ui.notify(`Project footer is ${enabled ? "on" : "off"} (${active}).`, "info");
				return;
			}

			if (["on", "enable", "enabled"].includes(command)) {
				enabled = true;
				if (installation.cleanup) {
					ctx.ui.notify("Project footer is already active.", "info");
					return;
				}
				if (installFooter(pi, ctx, installation)) ctx.ui.notify("Project footer enabled.", "info");
				return;
			}

			if (["off", "disable", "disabled"].includes(command)) {
				enabled = false;
				const wasActive = ownsInstalledFooter(installation);
				if (wasActive) ctx.ui.setFooter(undefined);
				clearInstalledFooter(installation);
				ctx.ui.notify(wasActive ? "Project footer disabled; cleared this extension's active footer." : "Project footer disabled; it was not active.", "info");
				return;
			}

			ctx.ui.notify("Usage: /project-footer [on|off|status]", "warning");
		},
	});
}

export const __test__ = {
	ProjectFooter,
	assistantUsageCacheKey,
	assistantUsageTotals,
	clearInstalledFooter,
	fnv1a,
	formatTokens,
	installFooter,
	ownsInstalledFooter,
	envFlag,
	envList,
	envPositiveInteger,
	isEmptyStatus,
	isNoGoalStatus,
	normalizeStatus,
	pathPalette,
	projectIdentity,
	sanitizeStatusText,
	shortPath,
	shouldShowStatus,
	sortedStatuses,
	statusLabel,
	statusTone,
	statusVisibilityConfig,
	stripStatusLabel,
};
