"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PlayCircle, Search, Filter, X, ChevronLeft, ChevronRight, MoreHorizontal, Eye, ShieldCheck, RotateCcw, Clock, FolderGit2 } from "lucide-react";
import { StatusBadge } from "@/components/shared/status-badge";
import { QaStatusBadge } from "@/features/qa/components/qa-status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { formatDuration, truncateId } from "@/lib/utils";
import { RelativeTime } from "@/components/shared/relative-time";
import { tableShell } from "@/lib/ui-classes";
import type { CrawlRun } from "../types";

export interface RunTableProjectOption {
	id: string;
	name: string;
}

interface RunTableProps {
	runs: CrawlRun[];
	projects?: RunTableProjectOption[];
	showProjectColumn?: boolean;
	showSpiderColumn?: boolean;
	showProjectFilter?: boolean;
	showTimeFilter?: boolean;
	initialProjectFilter?: string;
	initialTimeFilter?: string;
	emptyMessage?: string;
	defaultPageSize?: number;
	pageSizeOptions?: number[];
	disablePagination?: boolean;
	hideFilters?: boolean;
	validatingRunIds?: Set<string>;
}

export function RunTable({
	runs,
	projects,
	showProjectColumn = true,
	showSpiderColumn = true,
	showProjectFilter = false,
	showTimeFilter = false,
	initialProjectFilter = "ALL",
	initialTimeFilter = "ALL",
	emptyMessage = "No crawl runs found matching criteria",
	defaultPageSize = 10,
	pageSizeOptions,
	disablePagination = false,
	hideFilters = false,
	validatingRunIds: validatingRunIdsProp,
}: RunTableProps) {
	const router = useRouter();
	const [search, setSearch] = useState("");
	const [statusFilter, setStatusFilter] = useState("ALL");
	const [projectFilter, setProjectFilter] = useState(initialProjectFilter || "ALL");
	const [timeFilter, setTimeFilter] = useState(initialTimeFilter || "ALL");
	const [pageSize, setPageSize] = useState(defaultPageSize);
	const [page, setPage] = useState(1);
	const [localValidating, setLocalValidating] = useState<Set<string>>(new Set());
	const [localQaStatus, setLocalQaStatus] = useState<Record<string, string>>({});

	const validatingRunIds = validatingRunIdsProp
		? new Set([...validatingRunIdsProp, ...localValidating])
		: localValidating;

	const availableProjects = useMemo(() => {
		if (projects && projects.length > 0) {
			return projects;
		}
		const map = new Map<string, string>();
		for (const r of runs) {
			if (r.projectId && !map.has(r.projectId)) {
				map.set(r.projectId, r.projectName || truncateId(r.projectId, 8));
			}
		}
		return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
	}, [projects, runs]);

	const filtered = runs.filter((run) => {
		const matchesSearch =
			!search ||
			(showSpiderColumn && run.spiderName.toLowerCase().includes(search.toLowerCase())) ||
			run.id.toLowerCase().includes(search.toLowerCase()) ||
			(showProjectColumn && run.projectName &&
				run.projectName.toLowerCase().includes(search.toLowerCase()));

		const matchesStatus = statusFilter === "ALL" || run.status === statusFilter;

		const matchesProject = projectFilter === "ALL" || run.projectId === projectFilter;

		const matchesTime = (() => {
			if (timeFilter === "ALL") return true;
			const rawDate = run.startedAt || run.createdAt;
			if (!rawDate) return true;
			const time = new Date(rawDate).getTime();
			if (isNaN(time)) return true;
			const now = Date.now();
			if (timeFilter === "24H") return now - time <= 24 * 60 * 60 * 1000;
			if (timeFilter === "7D") return now - time <= 7 * 24 * 60 * 60 * 1000;
			if (timeFilter === "30D") return now - time <= 30 * 24 * 60 * 60 * 1000;
			return true;
		})();

		return matchesSearch && matchesStatus && matchesProject && matchesTime;
	});

	const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
	const safePage = Math.min(page, totalPages);
	const start = (safePage - 1) * pageSize;
	const pagedRuns = disablePagination ? filtered : filtered.slice(start, start + pageSize);

	const isFiltered = Boolean(search.trim()) || statusFilter !== "ALL" || projectFilter !== "ALL" || timeFilter !== "ALL";

	const handleRunQa = async (e: React.MouseEvent, runId: string) => {
		e.stopPropagation();
		setLocalValidating((prev) => new Set([...prev, runId]));
		try {
			const { rerunQaAction } = await import("@/features/qa/actions/qa-actions");
			const res = await rerunQaAction(runId);
			if (res.success) {
				setLocalQaStatus((prev) => ({ ...prev, [runId]: res.data?.status ?? "PENDING" }));
			}
		} finally {
			setLocalValidating((prev) => {
				const next = new Set(prev);
				next.delete(runId);
				return next;
			});
		}
	};

	return (
		<div className="space-y-4 w-full">
			{/* Search & Filter Bar */}
			{!hideFilters && (
				<div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 w-full">
					{/* Search Input on the Left */}
					<div className="relative flex-1 max-w-sm sm:max-w-md">
						<Search className="absolute left-3 top-2.5 size-3.5 text-muted-foreground pointer-events-none" />
						<Input
							type="search"
							placeholder={
								showProjectColumn
									? "Search runs by spider, ID, project..."
									: showSpiderColumn
									? "Search runs by spider or ID..."
									: "Search runs by ID..."
							}
							value={search}
							onChange={(e) => {
								setSearch(e.target.value);
								setPage(1);
							}}
							className="pl-9 pr-8 text-xs h-9 font-mono bg-background border-border placeholder:font-sans placeholder:text-[11px] placeholder:text-muted-foreground"
						/>
						{search && (
							<button
								type="button"
								onClick={() => {
									setSearch("");
									setPage(1);
								}}
								className="absolute right-2 top-2.5 text-muted-foreground hover:text-foreground p-0.5 rounded cursor-pointer"
								title="Clear search"
							>
								<X className="size-3.5" />
							</button>
						)}
					</div>

					{/* Dropdown Filters & Actions on the Right */}
					<div className="flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap">
						{showProjectFilter && availableProjects.length > 0 && (
							<Select
								value={projectFilter}
								onValueChange={(val: string) => {
									setProjectFilter(val || "ALL");
									setPage(1);
								}}>
								<SelectTrigger className="text-xs h-9 w-[150px] sm:w-[160px] shrink-0">
									<FolderGit2 className="size-3.5 text-muted-foreground shrink-0" />
									<SelectValue placeholder="All Projects" />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="ALL">All Projects</SelectItem>
									{availableProjects.map((p) => (
										<SelectItem key={p.id} value={p.id} className="text-xs">
											{p.name}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						)}

						{showTimeFilter && (
							<Select
								value={timeFilter}
								onValueChange={(val: string) => {
									setTimeFilter(val || "ALL");
									setPage(1);
								}}>
								<SelectTrigger className="text-xs h-9 w-[130px] shrink-0">
									<Clock className="size-3.5 text-muted-foreground shrink-0" />
									<SelectValue placeholder="All Time" />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="ALL">All Time</SelectItem>
									<SelectItem value="24H">Past 24 Hours</SelectItem>
									<SelectItem value="7D">Past 7 Days</SelectItem>
									<SelectItem value="30D">Past 30 Days</SelectItem>
								</SelectContent>
							</Select>
						)}

						<Select
							value={statusFilter}
							onValueChange={(val: string) => {
								setStatusFilter(val || "ALL");
								setPage(1);
							}}>
							<SelectTrigger className="text-xs h-9 w-[150px] sm:w-[160px] shrink-0">
								<Filter className="size-3.5 text-muted-foreground shrink-0" />
								<SelectValue placeholder="All Statuses" />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="ALL">All Statuses</SelectItem>
								<SelectItem value="QUEUED">Queued</SelectItem>
								<SelectItem value="STARTING">Starting</SelectItem>
								<SelectItem value="RUNNING">Running</SelectItem>
								<SelectItem value="SUCCEEDED">Succeeded</SelectItem>
								<SelectItem value="FAILED">Failed</SelectItem>
								<SelectItem value="CANCELLED">Cancelled</SelectItem>
								<SelectItem value="TIMEOUT">Timeout</SelectItem>
								<SelectItem value="LOST">Lost</SelectItem>
								<SelectItem value="STARTUP_FAILED">Startup Failed</SelectItem>
							</SelectContent>
						</Select>

						{isFiltered && (
							<Button
								variant="ghost"
								size="xs"
								onClick={() => {
									setSearch("");
									setStatusFilter("ALL");
									setProjectFilter("ALL");
									setTimeFilter("ALL");
									setPage(1);
								}}
								className="h-9 px-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
							>
								Reset
							</Button>
						)}
					</div>
				</div>
			)}

			{filtered.length === 0 ?
				<EmptyState
					icon={PlayCircle}
					title="No crawl runs found"
					description={emptyMessage}
				/>
			:	<div className={`${tableShell} w-full`}>
					<div className="overflow-x-auto w-full">
						<table className="w-full text-xs text-left">
							<thead className="bg-muted/40 text-muted-foreground font-semibold border-b border-border">
								<tr>
									<th className="px-4 py-3 whitespace-nowrap">Status</th>
									<th className="px-4 py-3 whitespace-nowrap">QA</th>
									{showSpiderColumn && <th className="px-4 py-3 whitespace-nowrap">Spider</th>}
									{showProjectColumn && <th className="px-4 py-3 whitespace-nowrap">Project</th>}
									<th className="px-4 py-3 whitespace-nowrap">Deployment</th>
									<th className="px-4 py-3 whitespace-nowrap">Started</th>
									<th className="px-4 py-3 text-center whitespace-nowrap">Duration</th>
									<th className="px-4 py-3 text-center whitespace-nowrap">Items</th>
									<th className="px-4 py-3 w-10"></th>
								</tr>
							</thead>
							<tbody className="divide-y divide-border/60">
								{pagedRuns.map((run) => (
									<tr
										key={run.id}
										className="hover:bg-muted/20 transition-colors group cursor-pointer"
										onClick={() => {
											router.push(`/runs/${run.id}`);
										}}>
										<td className="px-4 py-3">
											<StatusBadge status={run.status} size="sm" />
										</td>
										<td className="px-4 py-3">
											{validatingRunIds?.has(run.id) ? (
												<Badge variant="info" className="text-[10px] px-1.5 py-0">
													Validating
												</Badge>
											) : (
												<QaStatusBadge status={(localQaStatus[run.id] ?? run.qaStatus) as any} size="sm" />
											)}
										</td>
										{showSpiderColumn && (
											<td className="px-4 py-3 font-mono font-medium text-foreground">
												<div className="flex items-center gap-1.5">
													<span className="font-semibold text-foreground group-hover:text-primary transition-colors">
														{run.spiderName}
													</span>
													{run.triggerType === "SCHEDULE" && (
														<Badge
															variant="info"
															className="text-xs px-1 py-0 font-mono"
															title="Triggered by Crawl Schedule">
															Scheduled
														</Badge>
													)}
												</div>
											</td>
										)}
										{showProjectColumn && (
											<td className="px-4 py-3 text-foreground font-medium">
												<Link
													href={`/projects/${run.projectId}`}
													onClick={(e) => e.stopPropagation()}
													className="hover:underline hover:text-primary transition-colors">
													{run.projectName || truncateId(run.projectId, 8)}
												</Link>
											</td>
										)}
										<td className="px-4 py-3 font-mono text-muted-foreground">
											<span
												className="truncate max-w-[160px] inline-block"
												title={run.deploymentImage}>
												{run.deploymentImage || "N/A"}
											</span>
										</td>
										<td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
											<RelativeTime date={run.startedAt} fallback="Pending" />
										</td>
										<td className="px-4 py-3 text-center font-mono text-muted-foreground whitespace-nowrap">
											{formatDuration(run.startedAt, run.finishedAt)}
										</td>
										<td className="px-4 py-3 text-center font-mono font-bold text-foreground">
											{run.itemsCount ?? 0}
										</td>
										<td className="px-2 py-3">
											<DropdownMenu>
												<DropdownMenuTrigger
													render={
														<button
															type="button"
															onClick={(e) => e.stopPropagation()}
															className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
														>
															<MoreHorizontal className="size-4" />
														</button>
													}
												/>
												<DropdownMenuContent align="end" className="min-w-36">
													<DropdownMenuItem
														onClick={(e) => { e.stopPropagation(); router.push(`/runs/${run.id}`) }}
														className="cursor-pointer gap-2"
													>
														<Eye className="size-3.5" />
														<span>View Details</span>
													</DropdownMenuItem>
													{(run.status === "SUCCEEDED" || run.status === "FAILED") && (run.itemsCount ?? 0) > 0 && (
														<DropdownMenuItem
															onClick={(e) => handleRunQa(e, run.id)}
															disabled={localValidating.has(run.id)}
															className="cursor-pointer gap-2"
														>
															<ShieldCheck className="size-3.5" />
															<span>{localValidating.has(run.id) ? "Validating..." : "Run QA"}</span>
														</DropdownMenuItem>
													)}
													<DropdownMenuItem
														onClick={(e) => { e.stopPropagation(); router.push(`/runs/${run.id}`) }}
														className="cursor-pointer gap-2"
													>
														<RotateCcw className="size-3.5" />
														<span>Re-run</span>
													</DropdownMenuItem>
												</DropdownMenuContent>
											</DropdownMenu>
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</div>
			}

			{filtered.length > 0 && !disablePagination && (
				<div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1">
					<div className="flex items-center gap-2 text-xs text-muted-foreground">
						<span>
							Showing {start + 1}-{Math.min(start + pageSize, filtered.length)}{" "}
							of {filtered.length}
						</span>
						{pageSizeOptions && pageSizeOptions.length > 0 && (
							<div className="flex items-center gap-1.5">
								<span className="hidden sm:inline">per page</span>
								<Select
									value={String(pageSize)}
									onValueChange={(val: string) => {
										setPageSize(Number(val));
										setPage(1);
									}}>
									<SelectTrigger className="text-xs h-8 w-20">
										<SelectValue placeholder={String(pageSize)} />
									</SelectTrigger>
									<SelectContent>
										{pageSizeOptions.map((opt) => (
											<SelectItem
												key={opt}
												value={String(opt)}
												className="text-xs">
												{opt}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
						)}
					</div>

					<div className="flex items-center gap-2">
						<Button
							type="button"
							variant="outline"
							size="icon-xs"
							onClick={() => setPage((p) => Math.max(1, p - 1))}
							disabled={safePage <= 1}
							className="cursor-pointer"
							aria-label="Previous page">
							<ChevronLeft className="size-3.5" />
						</Button>
						<span className="text-xs font-semibold text-foreground tabular-nums px-1">
							{safePage} / {totalPages}
						</span>
						<Button
							type="button"
							variant="outline"
							size="icon-xs"
							onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
							disabled={safePage >= totalPages}
							className="cursor-pointer"
							aria-label="Next page">
							<ChevronRight className="size-3.5" />
						</Button>
					</div>
				</div>
			)}
		</div>
	);
}
