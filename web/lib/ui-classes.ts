/**
 * Shared Tailwind class strings for repeatedly used visual patterns,
 * so the same element looks identical everywhere in the app.
 */

/** Standard bordered card container (used for panels, tiles, tables). */
export const cardPanel = "rounded-md border border-border bg-card shadow-xs";

/** Metric / stat tile — minimal, developer-tool style. */
export const statTile =
	"rounded-md bg-muted/40 border border-border/60 p-4 space-y-1";

/**
 * Shared wrapper for a table/elevated panel that contains a `<table>`.
 * Use with `w-full overflow-hidden`.
 */
export const tableShell =
	"rounded-md border border-border bg-card overflow-hidden shadow-xs";

/** Banner header (title row with actions on the right) — borderless & light. */
export const headerBanner =
	"flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-border";

/** Primary "Add / Create" trigger button (outline, icon + label). */
export const addTriggerButton = "gap-1.5 shrink-0 cursor-pointer";

/** Section sub-header label. */
export const sectionLabel =
	"text-sm font-semibold uppercase tracking-wider text-muted-foreground";

/** Page-level h1 title — use everywhere for consistent scale. */
export const pageTitle =
	"text-2xl md:text-3xl font-bold tracking-tight text-foreground font-sans";

/** Page-level subtitle / description under the title. */
export const pageDescription =
	"text-sm md:text-base text-muted-foreground leading-relaxed";

/** Section heading (h2/h3) inside a page. */
export const sectionHeader =
	"text-base font-semibold text-foreground tracking-tight flex items-center gap-2";

/** Stat tile inner typography — keep identical on every tile in the app. */
export const statTileLabel =
	"text-xs font-semibold text-muted-foreground uppercase tracking-wider block";
export const statTileValue =
	"text-base font-bold font-mono text-foreground truncate";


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
