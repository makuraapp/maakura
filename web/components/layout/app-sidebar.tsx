"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
	LayoutDashboard,
	FolderGit2,
	Play,
	Users,
	Settings,
	GitPullRequest,
	Cloud,
	Mail,
	Send,
	Crown,
	Shield,
	Eye,
	Wrench,
	Zap,
	Server,
	Key,
} from "lucide-react";
import { McpIcon } from "@/components/icons/mcp-icon";
import { cn } from "@/lib/utils";
import { usePermissions, Permissions } from "@/lib/hooks/use-permissions";
import { Badge } from "@/components/ui/badge";

const ROLE_DISPLAY: Record<string, { label: string; icon: typeof Crown }> = {
	super_admin: { label: "Super Admin", icon: Crown },
	owner: { label: "Super Admin", icon: Crown },
	admin: { label: "Admin", icon: Shield },
	developer: { label: "Developer", icon: Wrench },
	operator: { label: "Operator", icon: Eye },
	viewer: { label: "Viewer", icon: Eye },
};

const MAIN_NAV_ITEMS = [
	{
		title: "Dashboard",
		href: "/",
		icon: LayoutDashboard,
		exact: true,
	},
	{
		title: "Projects",
		href: "/projects",
		icon: FolderGit2,
		exact: false,
	},
	{
		title: "Runs",
		href: "/runs",
		icon: Play,
		exact: false,
	},
	{
		title: "Proxies",
		href: "/proxies",
		icon: Shield,
		exact: false,
	},
	{
		title: "Compute",
		href: "/compute",
		icon: Server,
		exact: false,
	},
	{
		title: "Team & Users",
		href: "/users",
		icon: Users,
		exact: false,
	},
];

const AUTOMATION_ITEMS = [
	{
		title: "Workflows",
		href: "/workflows",
		icon: Zap,
		exact: false,
	},
];

const INTEGRATION_ITEMS = [
	{
		title: "AI Agents (MCP)",
		href: "/integrations/mcp",
		icon: McpIcon,
		exact: false,
	},
	{
		title: "GitHub App",
		href: "/integrations/github",
		icon: GitPullRequest,
		exact: false,
	},
	{
		title: "Zyte Cloud",
		href: "/integrations/zyte",
		icon: Cloud,
		exact: false,
	},
	{
		title: "Email (SMTP)",
		href: "/integrations/email",
		icon: Mail,
		exact: false,
	},
	{
		title: "Telegram",
		href: "/integrations/telegram",
		icon: Send,
		exact: false,
	},
];

export function AppSidebar({ className }: { className?: string }) {
	const pathname = usePathname();
	const { can, role } = usePermissions();

	const isActive = (href: string, exact: boolean) => {
		if (exact) return pathname === href;
		if (href === "/projects") return pathname.startsWith("/projects");
		if (href === "/integrations") return pathname.startsWith("/integrations");
		if (href === "/settings") return pathname.startsWith("/settings");
		return pathname.startsWith(href);
	};

	// Filter nav items based on permissions
	const filteredMainNavItems = MAIN_NAV_ITEMS.filter((item) => {
		if (item.href === "/users") return can(Permissions.MEMBER_VIEW);
		return true;
	});

	const filteredIntegrationItems = INTEGRATION_ITEMS.filter(() => {
		return can(Permissions.INTEGRATION_VIEW);
	});

	const filteredAutomationItems = AUTOMATION_ITEMS.filter(() => {
		return can(Permissions.WORKFLOW_VIEW);
	});

	return (
		<aside
			suppressHydrationWarning
			className={cn(
				"flex flex-col w-64 border-r border-border bg-card/60 backdrop-blur-md shrink-0 h-screen sticky top-0 select-none",
				className,
			)}>
			{/* Brand Header */}
			<div className="flex items-center px-5 h-16 border-b border-border">
				<Image
					src="/logo-for-light-name-side.png"
					alt="MAAKURA"
					width={150}
					height={40}
					className="dark:hidden h-8 w-auto object-contain"
					priority
				/>
				<Image
					src="/logo-for-dark-name-side.png"
					alt="MAAKURA"
					width={150}
					height={40}
					className="hidden dark:block h-8 w-auto object-contain"
					priority
				/>
			</div>

			{/* Navigation */}
			<div className="flex-1 px-3 py-4 space-y-6 overflow-y-auto">
				{/* Main Navigation Section */}
				<div className="space-y-1">
					{filteredMainNavItems.map((item) => {
						const active = isActive(item.href, item.exact);
						const Icon = item.icon;
						return (
							<Link
								key={item.href}
								href={item.href}
								suppressHydrationWarning
								className={cn(
									"flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-md transition-all duration-150 relative",
									active ?
										"bg-secondary text-foreground font-semibold shadow-2xs before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-1 before:rounded-r-full before:bg-primary"
									:	"text-muted-foreground hover:text-foreground hover:bg-muted/60",
								)}>
								<Icon
									className={cn(
										"size-4 shrink-0 transition-colors",
										active ? "text-primary" : "text-muted-foreground",
									)}
								/>
								<span>{item.title}</span>
							</Link>
						);
					})}
				</div>

				{/* Automations Section */}
				{filteredAutomationItems.length > 0 && (
					<div className="space-y-1">
						<div className="px-3 pb-1 pt-1">
							<span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
								Automations
							</span>
						</div>
						{filteredAutomationItems.map((item) => {
							const active = isActive(item.href, item.exact);
							const Icon = item.icon;
							return (
								<Link
									key={item.href}
									href={item.href}
									suppressHydrationWarning
									className={cn(
										"flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-md transition-all duration-150 relative",
										active ?
											"bg-secondary text-foreground font-semibold shadow-2xs before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-1 before:rounded-r-full before:bg-primary"
										:	"text-muted-foreground hover:text-foreground hover:bg-muted/60",
									)}>
									<Icon
										className={cn(
											"size-4 shrink-0 transition-colors",
											active ? "text-primary" : "text-muted-foreground",
										)}
									/>
									<span>{item.title}</span>
								</Link>
							);
						})}
					</div>
				)}

				{/* Integrations Section */}
				{filteredIntegrationItems.length > 0 && (
					<div className="space-y-1">
						<div className="px-3 pb-1 pt-1 flex items-center justify-between">
							<span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
								Integrations
							</span>
						</div>
						{filteredIntegrationItems.map((item) => {
							const active = isActive(item.href, item.exact);
							const Icon = item.icon;
							return (
								<Link
									key={item.href}
									href={item.href}
									suppressHydrationWarning
									className={cn(
										"flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-md transition-all duration-150 relative",
										active ?
											"bg-secondary text-foreground font-semibold shadow-2xs before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-1 before:rounded-r-full before:bg-primary"
										:	"text-muted-foreground hover:text-foreground hover:bg-muted/60",
									)}>
									<Icon
										className={cn(
											"size-4 shrink-0 transition-colors",
											active ? "text-primary" : "text-muted-foreground",
										)}
									/>
									<span>{item.title}</span>
								</Link>
							);
						})}
					</div>
				)}

			</div>

			{/* Bottom Section: API Keys, Settings & Access Summary */}
			<div className="p-3 border-t border-border space-y-1">
				{can(Permissions.SETTINGS_VIEW) && (
					<Link
						href="/api-keys"
						suppressHydrationWarning
						className={cn(
							"flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-md transition-all duration-150 relative",
							pathname.startsWith("/api-keys") ?
								"bg-secondary text-foreground font-semibold shadow-2xs before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-1 before:rounded-r-full before:bg-primary"
							:	"text-muted-foreground hover:text-foreground hover:bg-muted/60",
						)}>
						<Key
							className={cn(
								"size-4 shrink-0 transition-colors",
								pathname.startsWith("/api-keys") ? "text-primary" : "text-muted-foreground",
							)}
						/>
						<span>API Keys</span>
					</Link>
				)}

				{can(Permissions.SETTINGS_VIEW) && (
					<Link
						href="/settings"
						suppressHydrationWarning
						className={cn(
							"flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-md transition-all duration-150 relative",
							pathname === "/settings" ?
								"bg-secondary text-foreground font-semibold shadow-2xs before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-1 before:rounded-r-full before:bg-primary"
							:	"text-muted-foreground hover:text-foreground hover:bg-muted/60",
						)}>
						<Settings
							className={cn(
								"size-4 shrink-0 transition-colors",
								pathname === "/settings" ? "text-primary" : "text-muted-foreground",
							)}
						/>
						<span>Settings</span>
					</Link>
				)}

				<div className="flex items-center gap-2 px-3 pt-1">
					{(() => {
						const cfg = ROLE_DISPLAY[role] || ROLE_DISPLAY.viewer;
						const Icon = cfg.icon;
						return (
							<>
								<Icon className="size-3 text-muted-foreground shrink-0" />
								<span className="text-xs text-muted-foreground truncate">
									{cfg.label} access
								</span>
							</>
						);
					})()}
				</div>
			</div>
		</aside>
	);
}
