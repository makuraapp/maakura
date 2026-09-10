"use client"

import { useSession, signIn, signOut } from "next-auth/react"
import { LogOut, LogIn, Crown, Shield, User, Eye, Wrench } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { usePermissions } from "@/lib/hooks/use-permissions"

const ROLE_CONFIG: Record<string, { label: string; icon: typeof Crown; variant: "default" | "secondary" | "success" | "warning" | "info" | "outline" }> = {
  super_admin: { label: "Super Admin", icon: Crown, variant: "default" },
  owner: { label: "Super Admin", icon: Crown, variant: "default" },
  admin: { label: "Admin", icon: Shield, variant: "default" },
  developer: { label: "Developer", icon: Wrench, variant: "info" },
  operator: { label: "Operator", icon: Eye, variant: "success" },
  viewer: { label: "Viewer", icon: User, variant: "secondary" },
}

export function UserMenu() {
  const { data: session, status } = useSession()
  const { role } = usePermissions()

  if (status === "loading") {
    return (
      <div className="size-8 rounded-full bg-muted animate-pulse border border-border" />
    )
  }

  if (!session?.user) {
    return (
      <Button
        variant="outline"
        size="sm"
        onClick={() => signIn()}
        className="gap-1.5 cursor-pointer font-medium text-xs h-8"
      >
        <LogIn className="size-3.5" />
        <span>Sign In</span>
      </Button>
    )
  }

  const initials = session.user.name
    ? session.user.name
        .split(" ")
        .map((n) => n[0])
        .join("")
        .toUpperCase()
        .slice(0, 2)
    : "U"

  const roleCfg = ROLE_CONFIG[role] || ROLE_CONFIG.viewer
  const RoleIcon = roleCfg.icon

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            className="flex items-center gap-2 p-1 rounded-full hover:bg-muted/80 transition-colors cursor-pointer outline-none ring-offset-background focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="size-7 rounded-full bg-primary/15 text-primary border border-primary/30 flex items-center justify-center font-bold text-xs">
              {initials}
            </div>
          </button>
        }
      />
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="font-normal p-2">
          <div className="flex flex-col space-y-1.5">
            <p className="text-xs font-semibold leading-none text-foreground">
              {session.user.name || "Developer"}
            </p>
            <p className="text-xs leading-none text-muted-foreground font-mono truncate">
              {session.user.email}
            </p>
            <Badge variant={roleCfg.variant} className="gap-1 w-fit text-[10px] px-1.5 py-0">
              <RoleIcon className="size-2.5" />
              {roleCfg.label}
            </Badge>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => signOut({ callbackUrl: "/login" })}
          className="text-xs text-destructive focus:text-destructive gap-2 cursor-pointer p-2"
        >
          <LogOut className="size-3.5" />
          <span>Sign Out</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
