/**
 * Shared Tailwind class strings for repeatedly used visual patterns,
 * so the same element looks identical everywhere in the app.
 */

/** Standard bordered card container (used for panels, tiles, tables). */
export const cardPanel = "rounded-lg border border-border/80 bg-card shadow-xs";

/** Metric / stat tile — modern SaaS card with top label, big value, trend badge, and sparkline/icon. */
export const statTile =
	"rounded-lg border border-border/80 bg-card p-5 shadow-xs flex flex-col justify-between transition-all duration-200 hover:shadow-sm hover:border-border";

/**
 * Shared wrapper for a table/elevated panel that contains a `<table>`.
 * Use with `w-full overflow-hidden`.
 */
export const tableShell =
	"rounded-lg border border-border bg-card overflow-hidden shadow-xs";

/** Banner header (title row with actions on the right) — borderless & light. */
export const headerBanner =
	"flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-border";

/** Primary "Add / Create" trigger button (outline, icon + label). */
export const addTriggerButton = "gap-1.5 shrink-0 cursor-pointer";

/** Section sub-header label. */
export const sectionLabel =
	"text-xs font-semibold uppercase tracking-wider text-muted-foreground";

/** Page-level h1 title — use everywhere for consistent scale. */
export const pageTitle =
	"text-2xl font-semibold tracking-tight text-foreground font-sans";

/** Page-level subtitle / description under the title. */
export const pageDescription =
	"text-sm text-muted-foreground leading-relaxed";

/** Section heading (h2/h3) inside a page. */
export const sectionHeader =
	"text-base font-semibold text-foreground tracking-tight flex items-center gap-2";

/** Stat tile inner typography — keep identical on every tile in the app. */
export const statTileLabel =
	"text-xs font-medium text-muted-foreground truncate max-w-full";
export const statTileValue =
	"text-2xl font-bold font-sans tabular-nums tracking-tight text-foreground truncate max-w-full";


/** Breadcrumb row — use the shared <Breadcrumbs> component instead. */
export const breadcrumbRow =
	"flex items-center gap-2 text-sm text-muted-foreground font-medium";

export type StorageProviderType = "s3" | "filesystem" | "postgres" | string;

/** Icon color for a storage provider, used consistently across the app. */
export function getStorageProviderIconClass(type: StorageProviderType): string {
	switch (type) {
		case "s3":
			return "text-blue-500 dark:text-blue-400";
		case "filesystem":
			return "text-amber-500 dark:text-amber-400";
		default:
			return "text-emerald-500 dark:text-emerald-400";
	}
}
