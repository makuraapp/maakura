"use client";

import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { UserMenu } from "@/components/layout/user-menu";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Badge } from "@/components/ui/badge";

export function AppHeader() {
	return (
		<header className="flex items-center justify-between px-6 md:px-8 h-16 border-b border-border bg-background/80 backdrop-blur-md sticky top-0 z-30">
			<Breadcrumbs />
			<div className="flex items-center gap-3">
				<div className="h-4 w-px bg-border hidden sm:block" />
				<ThemeToggle />
				<UserMenu />
			</div>
		</header>
	);
}
