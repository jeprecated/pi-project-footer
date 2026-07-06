import test from "node:test";
import assert from "node:assert/strict";

import { __test__ as projectFooter } from "../extensions/project-footer.ts";

function makeTheme() {
	return {
		fg: (color: string, text: string) => `<${color}>${text}</${color}>`,
		bg: (_color: string, text: string) => text,
		bold: (text: string) => `*${text}*`,
	} as any;
}

function makeFooter(options: { percent?: number | null; leafId?: string } = {}) {
	let leafId = options.leafId ?? "leaf-1";
	let getEntriesCalls = 0;
	const entries = [
		{
			type: "message",
			message: {
				role: "assistant",
				usage: { input: 1234, output: 45, cacheRead: 0, cacheWrite: 0, cost: { total: 0 } },
			},
		},
	];
	const ctx = {
		cwd: "/tmp/agents",
		sessionManager: {
			getCwd: () => "/tmp/agents",
			getSessionName: () => undefined,
			getLeafId: () => leafId,
			getEntries: () => {
				getEntriesCalls++;
				return entries;
			},
		},
		modelRegistry: { isUsingOAuth: () => false },
		model: { id: "gpt-test", provider: "test", contextWindow: 100000, reasoning: true },
		getContextUsage: () => ({ tokens: 95000, contextWindow: 100000, percent: options.percent ?? 95 }),
	} as any;
	const footerData = {
		getGitBranch: () => "detached",
		getExtensionStatuses: () => new Map([["pi-\x1b[31mevil-key", "ok"]]),
		getAvailableProviderCount: () => 1,
		onBranchChange: () => () => undefined,
	} as any;
	const pi = { getThinkingLevel: () => "xhigh" } as any;
	const footer = new projectFooter.ProjectFooter(pi, ctx, makeTheme(), footerData, () => undefined);
	return {
		entries,
		footer,
		getEntriesCalls: () => getEntriesCalls,
		setLeafId: (next: string) => {
			leafId = next;
		},
	};
}

function makeInstallHarness(hasUI = true) {
	let currentComponent: { dispose?: () => void } | undefined;
	let setFooterCalls = 0;
	let unsubscribeCalls = 0;
	const footerData = {
		getGitBranch: () => null,
		getExtensionStatuses: () => new Map(),
		getAvailableProviderCount: () => 1,
		onBranchChange: () => () => {
			unsubscribeCalls++;
		},
	} as any;
	const ctx = {
		hasUI,
		cwd: "/tmp/agents",
		ui: {
			setFooter: (factory: any) => {
				setFooterCalls++;
				currentComponent?.dispose?.();
				currentComponent = factory ? factory({ requestRender: () => undefined }, makeTheme(), footerData) : undefined;
			},
		},
		sessionManager: {
			getCwd: () => "/tmp/agents",
			getSessionName: () => undefined,
			getLeafId: () => "leaf-1",
			getEntries: () => [],
		},
		modelRegistry: { isUsingOAuth: () => false },
		model: undefined,
		getContextUsage: () => undefined,
	} as any;
	return {
		ctx,
		getSetFooterCalls: () => setFooterCalls,
		getUnsubscribeCalls: () => unsubscribeCalls,
	};
}

test("project footer hashes the resolved full path into a stable palette", () => {
	const first = projectFooter.pathPalette("/home/jmo/Development/projects/agents");
	const second = projectFooter.pathPalette("/home/jmo/Development/projects/agents");
	const other = projectFooter.pathPalette("/home/jmo/Development/projects/wiki");

	assert.deepEqual(first, second);
	assert.notEqual(first.hash, other.hash);
	assert.notDeepEqual(first.background, other.background);
});

test("project footer identifies project workspaces by separate project and workspace segments", () => {
	assert.deepEqual(projectFooter.projectIdentity("/home/jmo/Development/workspaces/usagent/agm-default-1"), {
		chipSegments: [
			{ label: "usagent", palettePath: "/home/jmo/Development/workspaces/usagent" },
			{ label: "agm-default-1", palettePath: "/home/jmo/Development/workspaces/usagent/agm-default-1" },
		],
	});
	assert.deepEqual(projectFooter.projectIdentity("/home/jmo/Development/workspaces/usagent/agm-default-1/subdir"), {
		chipSegments: [
			{ label: "usagent", palettePath: "/home/jmo/Development/workspaces/usagent" },
			{ label: "agm-default-1", palettePath: "/home/jmo/Development/workspaces/usagent/agm-default-1" },
		],
	});
	assert.deepEqual(projectFooter.projectIdentity("/home/jmo/Development/projects/pi-project-footer").chipSegments, [
		{ label: "pi-project-footer", palettePath: "/home/jmo/Development/projects/pi-project-footer" },
	]);
});

test("project footer normalizes known extension statuses into labeled segments", () => {
	assert.deepEqual(projectFooter.normalizeStatus("jj", "jj: changes"), {
		key: "jj",
		label: "jj",
		value: "changes",
		tone: "warning",
	});
	assert.deepEqual(projectFooter.normalizeStatus("local-shell", "shell: enter devbox"), {
		key: "local-shell",
		label: "shell",
		value: "enter devbox",
		tone: "warning",
	});
	assert.deepEqual(projectFooter.normalizeStatus("prompt-queue", "queue: empty"), {
		key: "prompt-queue",
		label: "queue",
		value: "empty",
		tone: "dim",
	});
	assert.deepEqual(projectFooter.normalizeStatus("rtk", "rtk 0.37.1"), {
		key: "rtk",
		label: "rtk",
		value: "0.37.1",
		tone: "success",
	});
});

test("project footer sanitizes status text and derived status labels before rendering", () => {
	assert.equal(projectFooter.sanitizeStatusText("\x1b[31mjj:\x1b[0m\tchanges\n"), "jj: changes");
	assert.equal(projectFooter.statusLabel("pi-\x1b[31mevil-key"), "evil key");
});

test("project footer helper formatting covers token and label boundaries", () => {
	assert.equal(projectFooter.fnv1a("agents"), projectFooter.fnv1a("agents"));
	assert.notEqual(projectFooter.fnv1a("agents"), projectFooter.fnv1a("wiki"));
	assert.equal(projectFooter.formatTokens(0), "0");
	assert.equal(projectFooter.formatTokens(999), "999");
	assert.equal(projectFooter.formatTokens(1000), "1.0k");
	assert.equal(projectFooter.formatTokens(9999), "10.0k");
	assert.equal(projectFooter.formatTokens(10000), "10k");
	assert.equal(projectFooter.statusLabel("pi-prompt-queue"), "prompt queue");
	assert.equal(projectFooter.stripStatusLabel("Queue: empty", "prompt-queue", "queue"), "empty");
});

test("project footer guards missing assistant usage fields", () => {
	const totals = projectFooter.assistantUsageTotals({
		sessionManager: {
			getEntries: () => [
				{ type: "message", message: { role: "assistant", usage: { input: undefined, output: 1 } } },
				{ type: "message", message: { role: "assistant", usage: undefined } },
			],
		},
	} as any);
	assert.deepEqual(totals, { input: 0, output: 1, cacheRead: 0, cacheWrite: 0, cost: 0 });
});

test("project footer renders colored context auto suffix inside warning/error style", () => {
	const { footer } = makeFooter({ percent: 95 });
	const lines = footer.render(240);
	assert.match(lines[1], /<error>95\.0%\/100k \(auto\)<\/error>/);
});

test("project footer sanitizes status labels during render and refreshes cache keys", () => {
	const { footer, getEntriesCalls, setLeafId } = makeFooter({ percent: 10 });
	const first = footer.render(240);
	const second = footer.render(240);
	assert.equal(getEntriesCalls(), 2);
	assert.doesNotMatch(first[2] ?? "", /\x1b\[31m/);
	assert.match(first[2] ?? "", /evil key/);
	assert.equal(second[1], first[1]);

	setLeafId("leaf-2");
	footer.render(240);
	assert.equal(getEntriesCalls(), 3);
});

test("project footer updates usage totals when assistant usage changes on the same leaf", () => {
	const { entries, footer } = makeFooter({ percent: 10 });
	const first = footer.render(240)[1];
	assert.match(first, /↑1\.2k/);

	entries[0].message.usage.input = 4321;
	const second = footer.render(240)[1];
	assert.match(second, /↑4\.3k/);
	assert.notEqual(second, first);
});

test("project footer install and clear lifecycle is idempotent", () => {
	const installation: any = {};
	const first = makeInstallHarness();
	const pi = { getThinkingLevel: () => "off" } as any;

	assert.equal(projectFooter.installFooter(pi, first.ctx, installation), true);
	assert.equal(projectFooter.ownsInstalledFooter(installation), true);
	assert.equal(first.getUnsubscribeCalls(), 0);

	assert.equal(projectFooter.installFooter(pi, first.ctx, installation), true);
	assert.equal(first.getUnsubscribeCalls(), 1);
	assert.equal(projectFooter.ownsInstalledFooter(installation), true);

	projectFooter.clearInstalledFooter(installation);
	assert.equal(first.getUnsubscribeCalls(), 2);
	assert.equal(projectFooter.ownsInstalledFooter(installation), false);

	projectFooter.clearInstalledFooter(installation);
	assert.equal(first.getUnsubscribeCalls(), 2);
});

test("project footer install is a no-op without UI", () => {
	const installation: any = {};
	const harness = makeInstallHarness(false);
	const pi = { getThinkingLevel: () => "off" } as any;
	assert.equal(projectFooter.installFooter(pi, harness.ctx, installation), false);
	assert.equal(harness.getSetFooterCalls(), 0);
	assert.equal(projectFooter.ownsInstalledFooter(installation), false);
});
