import crypto from "crypto";
import { SettingsService, GitHubAppConfig } from "../settings";
import { db } from "../prisma";

function base64UrlEncode(str: string | Buffer): string {
	const buf = typeof str === "string" ? Buffer.from(str) : str;
	return buf
		.toString("base64")
		.replace(/=/g, "")
		.replace(/\+/g, "-")
		.replace(/\//g, "_");
}

/**
 * Generate GitHub App RS256 JWT valid for 10 minutes
 */
export async function generateGitHubAppJwt(app?: {
	appId?: string;
	privateKey?: string;
}): Promise<string> {
	let appId = app?.appId;
	let privateKey = app?.privateKey;

	if (!appId || !privateKey) {
		// If an appId was given, lookup in saved apps
		if (appId) {
			const apps = await SettingsService.getGitHubApps();
			const found = apps.find((a) => a.appId === appId || a.id === appId);
			if (found) {
				appId = found.appId;
				privateKey = found.privateKey;
			}
		}
		// Otherwise fallback to default settings
		if (!appId)
			appId = (await SettingsService.get("GITHUB_APP_ID")) || undefined;
		if (!privateKey)
			privateKey =
				(await SettingsService.get("GITHUB_APP_PRIVATE_KEY")) || undefined;
	}

	if (!appId || !privateKey) {
		throw new Error(
			"GitHub App ID or Private Key is not configured. Please set them in Integrations.",
		);
	}

	// Format private key properly if newlines were escaped
	const formattedKey = privateKey.replace(/\\n/g, "\n").trim();

	const now = Math.floor(Date.now() / 1000);
	const header = {
		alg: "RS256",
		typ: "JWT",
	};
	const payload = {
		iat: now - 60, // 60s in the past to allow for clock drift
		exp: now + 480, // 8 minutes expiration
		iss: appId,
	};

	const encodedHeader = base64UrlEncode(JSON.stringify(header));
	const encodedPayload = base64UrlEncode(JSON.stringify(payload));
	const unsignedToken = `${encodedHeader}.${encodedPayload}`;

	const signer = crypto.createSign("RSA-SHA256");
	signer.update(unsignedToken);
	signer.end();

	const signature = signer.sign(formattedKey);
	const encodedSignature = base64UrlEncode(signature);

	return `${unsignedToken}.${encodedSignature}`;
}

/**
 * Exchange GitHub App JWT for a short-lived Installation Access Token
 */
export async function getInstallationAccessToken(
	installationId: number | string,
	app?: { appId?: string; privateKey?: string },
): Promise<string> {
	const jwt = await generateGitHubAppJwt(app);

	const res = await fetch(
		`https://api.github.com/app/installations/${installationId}/access_tokens`,
		{
			method: "POST",
			headers: {
				Authorization: `Bearer ${jwt}`,
				Accept: "application/vnd.github+json",
				"User-Agent": "Scrapy-Platform-App",
				"X-GitHub-Api-Version": "2022-11-28",
			},
		},
	);

	if (!res.ok) {
		const errText = await res.text();
		throw new Error(
			`Failed to get installation access token for installation ${installationId}: ${errText}`,
		);
	}

	const data = await res.json();
	return data.token;
}

/**
 * Resolve a GitHub access token for a repository, preferring the GitHub App
 * installation token when an installation id is available and falling back to
 * a stored Personal Access Token (GITHUB_PAT / GITHUB_TOKEN) otherwise.
 * This allows repositories created with a PAT (no installation id) to be read.
 */
export async function getGitHubAccessToken(
	installationId?: number | string | null,
): Promise<string> {
	const pat = (
		(await SettingsService.get("GITHUB_PAT")) ||
		(await SettingsService.get("GITHUB_TOKEN")) ||
		""
	).trim()

	if (!installationId) {
		if (pat) return pat
		throw new Error(
			"No GitHub authentication available: missing installation id and Personal Access Token.",
		)
	}

	try {
		return await getInstallationAccessToken(installationId)
	} catch (err) {
		if (pat) return pat
		throw err
	}
}

const GITHUB_API_HEADERS = (token: string) => ({
	Authorization: `Bearer ${token}`,
	Accept: "application/vnd.github+json",
	"User-Agent": "Scrapy-Platform-App",
	"X-GitHub-Api-Version": "2022-11-28",
});

/**
 * List all installations for the authenticated GitHub App (handles the
 * object-wrapped, paginated `{ total_count, installations: [...] }` response).
 */
export async function fetchAllAppInstallations(jwt: string): Promise<any[]> {
	const installations: any[] = [];
	let page = 1;
	while (true) {
		const res = await fetch(
			`https://api.github.com/app/installations?per_page=100&page=${page}`,
			{ headers: GITHUB_API_HEADERS(jwt) },
		);
		if (!res.ok) break;
		const data = await res.json();
		const batch = Array.isArray(data) ? data : data.installations || [];
		installations.push(...batch);
		if (batch.length < 100) break;
		page++;
	}
	return installations;
}

/**
 * List all repositories accessible to an installation (handles the
 * object-wrapped, paginated `{ total_count, repositories: [...] }` response).
 */
export async function fetchAllInstallationRepositories(
	token: string,
): Promise<any[]> {
	const repositories: any[] = [];
	let page = 1;
	while (true) {
		const res = await fetch(
			`https://api.github.com/installation/repositories?per_page=100&page=${page}`,
			{ headers: GITHUB_API_HEADERS(token) },
		);
		if (!res.ok) {
			const err = await res.text();
			throw new Error(`Failed to list installation repositories: ${err}`);
		}
		const data = await res.json();
		const batch = Array.isArray(data) ? data : data.repositories || [];
		repositories.push(...batch);
		if (batch.length < 100) break;
		page++;
	}
	return repositories;
}

/**
 * Sync an installation's repositories, trying the default app first and then
 * every configured app — so the correct app credentials are used when a single
 * webhook payload belongs to an installation managed by any registered app.
 */
export async function syncInstallationRepositoriesForAnyApp(
	installationId: number | string,
	preferredApp?: { appId?: string; privateKey?: string },
) {
	try {
		return await syncInstallationRepositories(installationId, preferredApp);
	} catch {
		const apps = await SettingsService.getGitHubApps();
		for (const app of apps) {
			if (!app.appId || !app.privateKey) continue;
			try {
				return await syncInstallationRepositories(installationId, app);
			} catch {
				// try the next configured app
			}
		}
		throw new Error(
			`Failed to sync repositories for installation ${installationId} with any configured GitHub App`,
		);
	}
}

/**
 * Fetch all repositories for an installation and sync them to PostgreSQL
 */
export async function syncInstallationRepositories(
	installationId: number | string,
	app?: { appId?: string; privateKey?: string },
) {
	const token = await getInstallationAccessToken(installationId, app);

	const repositories = await fetchAllInstallationRepositories(token);

	for (const repo of repositories) {
		const existing = await db.sql<{ id: string }>`
      SELECT id FROM github_repositories WHERE github_id = ${repo.id}::bigint LIMIT 1
    `;

		const repoId = existing.length > 0 ? existing[0].id : crypto.randomUUID();

		await db.sql`
      INSERT INTO github_repositories (
        id,
        github_id,
        owner,
        name,
        full_name,
        default_branch,
        installation_id,
        private,
        html_url,
        created_at,
        updated_at
      ) VALUES (
        ${repoId}::uuid,
        ${repo.id}::bigint,
        ${repo.owner.login},
        ${repo.name},
        ${repo.full_name},
        ${repo.default_branch || "main"},
        ${installationId}::bigint,
        ${Boolean(repo.private)},
        ${repo.html_url},
        NOW(),
        NOW()
      )
      ON CONFLICT (github_id) DO UPDATE SET
        owner = EXCLUDED.owner,
        name = EXCLUDED.name,
        full_name = EXCLUDED.full_name,
        default_branch = EXCLUDED.default_branch,
        installation_id = EXCLUDED.installation_id,
        private = EXCLUDED.private,
        html_url = EXCLUDED.html_url,
        updated_at = NOW()
    `;
	}

	return repositories;
}

/**
 * Sync all installations accessible to configured GitHub Apps
 */
export async function syncAllGitHubInstallations(
	appId?: string,
): Promise<number> {
	try {
		const apps = await SettingsService.getGitHubApps();
		const targetApps =
			appId ? apps.filter((a) => a.id === appId || a.appId === appId) : apps;

		let totalCount = 0;

		// If no multi-apps registered yet, try with default single config
		if (targetApps.length === 0) {
			try {
				const jwt = await generateGitHubAppJwt();
				const installations = await fetchAllAppInstallations(jwt);
				for (const inst of installations) {
					try {
						const repos = await syncInstallationRepositories(inst.id);
						totalCount += repos.length;
					} catch (instErr) {
						console.error(
							`Error syncing repositories for installation ${inst.id}:`,
							instErr,
						);
					}
				}
			} catch {}
			return totalCount;
		}

		for (const app of targetApps) {
			if (!app.appId || !app.privateKey) continue;
			try {
				const jwt = await generateGitHubAppJwt(app);
				const installations = await fetchAllAppInstallations(jwt);

				for (const inst of installations) {
					try {
						const repos = await syncInstallationRepositories(inst.id, app);
						totalCount += repos.length;
					} catch (instErr) {
						console.error(
							`Error syncing repositories for installation ${inst.id} (app ${app.name || app.appId}):`,
							instErr,
						);
					}
				}
			} catch (appErr) {
				console.error(
					`Error syncing installations for app ${app.name || app.appId}:`,
					appErr,
				);
			}
		}

		return totalCount;
	} catch (err) {
		console.error("Error in syncAllGitHubInstallations:", err);
		return 0;
	}
}

/**
 * Get all connected GitHub repositories from PostgreSQL (auto-syncs if empty)
 */
export async function getConnectedRepositories(forceSync = false) {
	let rows = await queryRepositoriesFromDb();

	if (rows.length === 0 || forceSync) {
		const syncedCount = await syncAllGitHubInstallations();
		if (syncedCount > 0) {
			rows = await queryRepositoriesFromDb();
		}
	}

	return rows.map((r) => ({
		id: r.id,
		githubId: r.github_id,
		owner: r.owner,
		name: r.name,
		fullName: r.full_name,
		defaultBranch: r.default_branch,
		installationId: r.installation_id,
		private: r.private,
		htmlUrl: r.html_url,
		createdAt: r.created_at,
		updatedAt: r.updated_at,
		projectsCount: Number(r.projects_count || 0),
	}));
}

export async function createGitHubRepository(options: {
	name: string;
	description?: string;
	isPrivate?: boolean;
	installationId?: string | number;
	personalAccessToken?: string;
}): Promise<{
	id: string;
	githubId: number;
	owner: string;
	name: string;
	fullName: string;
	defaultBranch: string;
	htmlUrl: string;
	cloneUrl: string;
}> {
	let repoName = options.name.trim();
	const isPrivate = options.isPrivate ?? true;
	const description = options.description || "Migrated Scrapy Crawler Project";

	let token: string | null = null;
	let ownerLogin: string | null = null;
	let installationId: string | number | null = options.installationId || null;
	let isOrg = false;
	let orgName: string | null = null;

	// Method A: Personal Access Token (PAT)
	const fallbackPat =
		(await SettingsService.get("GITHUB_PAT")) ||
		(await SettingsService.get("GITHUB_TOKEN"));
	if (options.personalAccessToken && options.personalAccessToken.trim()) {
		token = options.personalAccessToken.trim();
	} else if (fallbackPat && fallbackPat.trim()) {
		token = fallbackPat.trim();
	}

	if (token) {
		// Identify the authenticated user or org
		try {
			const userRes = await fetch("https://api.github.com/user", {
				headers: {
					Authorization: `Bearer ${token}`,
					Accept: "application/vnd.github+json",
					"User-Agent": "Scrapy-Platform-App",
				},
			});
			if (userRes.ok) {
				const userData = await userRes.json();
				ownerLogin = userData.login;
			}
		} catch {}

		// Persist PAT if provided explicitly
		if (options.personalAccessToken && options.personalAccessToken.trim()) {
			try {
				await SettingsService.set("GITHUB_PAT", options.personalAccessToken.trim(), true);
			} catch {}
		}
	} else {
		// Method B: GitHub App Installation Token
		if (!installationId) {
			const repos = await db.sql<{ installation_id: string }>`
				SELECT DISTINCT installation_id FROM github_repositories WHERE installation_id IS NOT NULL LIMIT 1
			`;
			if (repos.length > 0 && repos[0].installation_id) {
				installationId = repos[0].installation_id;
			}
		}

		if (installationId) {
			// Check if installation is on an Organization or User
			try {
				const jwt = await generateGitHubAppJwt();
				const instRes = await fetch(
					`https://api.github.com/app/installations/${installationId}`,
					{
						headers: {
							Authorization: `Bearer ${jwt}`,
							Accept: "application/vnd.github+json",
							"User-Agent": "Scrapy-Platform-App",
						},
					},
				);
				if (instRes.ok) {
					const instData = await instRes.json();
					if (instData.account?.type === "Organization") {
						isOrg = true;
						orgName = instData.account.login;
						ownerLogin = orgName;
					} else {
						ownerLogin = instData.account?.login || "user";
					}
				}
			} catch {}

			if (!isOrg) {
				throw new Error(
					`GitHub Apps cannot create repositories under personal user accounts (${ownerLogin || "user"}). Please provide a GitHub Personal Access Token (PAT) with "repo" scope in the migration form.`,
				);
			}

			token = await getInstallationAccessToken(installationId);
		}
	}

	if (!token) {
		throw new Error(
			"No GitHub authentication available to create repository. Please provide a Personal Access Token (PAT) with 'repo' scope.",
		);
	}

	// Determine endpoint and name if user entered "owner/repo"
	let createUrl = "https://api.github.com/user/repos";
	let actualRepoName = repoName;

	if (repoName.includes("/")) {
		const [prefixOwner, suffixName] = repoName.split("/");
		actualRepoName = suffixName.trim();
		if (prefixOwner.trim().toLowerCase() !== (ownerLogin || "").toLowerCase()) {
			createUrl = `https://api.github.com/orgs/${prefixOwner.trim()}/repos`;
		}
	} else if (isOrg && orgName) {
		createUrl = `https://api.github.com/orgs/${orgName}/repos`;
	}

	// Create repository via GitHub API
	const res = await fetch(createUrl, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${token}`,
			Accept: "application/vnd.github+json",
			"User-Agent": "Scrapy-Platform-App",
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			name: actualRepoName,
			description,
			private: isPrivate,
			auto_init: false, // Don't auto-init so local git push creates the clean initial commit
		}),
	});

	if (!res.ok) {
		const err = await res.json().catch(() => ({}));
		if (res.status === 403 || res.status === 401) {
			throw new Error(
				`GitHub denied repository creation: ${err.message || "Insufficient permissions"}. If using GitHub App, ensure 'Administration: write' is enabled, or provide a Personal Access Token (PAT) with 'repo' scope.`,
			);
		}
		if (res.status === 422) {
			throw new Error(
				`Repository "${actualRepoName}" already exists on GitHub or the name is invalid: ${err.message || "Unprocessable entity"}.`,
			);
		}
		throw new Error(
			`Failed to create GitHub repository "${actualRepoName}": ${err.message || res.statusText}`,
		);
	}

	const repoData = await res.json();
	ownerLogin = repoData.owner?.login || ownerLogin || "unknown";

	// Save or update in github_repositories table
	const dbId = crypto.randomUUID();
	await db.sql`
		INSERT INTO github_repositories (
			id,
			github_id,
			owner,
			name,
			full_name,
			default_branch,
			installation_id,
			private,
			html_url,
			created_at,
			updated_at
		) VALUES (
			${dbId}::uuid,
			${repoData.id}::bigint,
			${ownerLogin},
			${repoData.name},
			${repoData.full_name},
			${repoData.default_branch || "main"},
			${installationId ? String(installationId) : null}::bigint,
			${Boolean(repoData.private)},
			${repoData.html_url},
			NOW(),
			NOW()
		)
		ON CONFLICT (github_id) DO UPDATE SET
			owner = EXCLUDED.owner,
			name = EXCLUDED.name,
			full_name = EXCLUDED.full_name,
			default_branch = EXCLUDED.default_branch,
			installation_id = EXCLUDED.installation_id,
			private = EXCLUDED.private,
			html_url = EXCLUDED.html_url,
			updated_at = NOW()
	`;

	return {
		id: dbId,
		githubId: repoData.id,
		owner: ownerLogin || "unknown",
		name: repoData.name,
		fullName: repoData.full_name,
		defaultBranch: repoData.default_branch || "main",
		htmlUrl: repoData.html_url,
		cloneUrl: repoData.clone_url || repoData.html_url,
	};
}

async function queryRepositoriesFromDb() {
	try {
		return await db.sql<{
			id: string;
			github_id: string;
			owner: string;
			name: string;
			full_name: string;
			default_branch: string;
			installation_id: string;
			private: boolean;
			html_url: string | null;
			created_at: string;
			updated_at: string;
			projects_count: string | number;
		}>`
      SELECT
        r.id,
        r.github_id,
        r.owner,
        r.name,
        r.full_name,
        r.default_branch,
        r.installation_id,
        r.private,
        r.html_url,
        r.created_at,
        r.updated_at,
        COUNT(p.id) as projects_count
      FROM github_repositories r
      LEFT JOIN projects p ON p.github_repository_id = r.id
      GROUP BY r.id, r.github_id, r.owner, r.name, r.full_name, r.default_branch, r.installation_id, r.private, r.html_url, r.created_at, r.updated_at
      ORDER BY r.full_name ASC
    `;
	} catch {
		return [];
	}
}
