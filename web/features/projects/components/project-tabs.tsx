"use client"

import { usePathname, useRouter } from "next/navigation"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { LayoutDashboard, Bug, Clock, HardDrive, Settings, Bell } from "lucide-react"

interface ProjectTabsProps {
  projectId: string
  spidersCount?: number
}

const TABS = [
  { key: "overview", label: "Overview", href: "", icon: LayoutDashboard },
  { key: "spiders", label: "Spiders", href: "/spiders", icon: Bug },
  { key: "schedules", label: "Schedules", href: "/schedules", icon: Clock },
  { key: "storage", label: "Storage", href: "/storage", icon: HardDrive },
  { key: "notifications", label: "Notifications", href: "/notifications", icon: Bell },
  { key: "settings", label: "Settings", href: "/settings", icon: Settings },
] as const

type TabKey = (typeof TABS)[number]["key"]

export function ProjectTabs({
  projectId,
  spidersCount,
}: ProjectTabsProps) {
  const pathname = usePathname()
  const router = useRouter()

  const activeTab: TabKey = (() => {
    if (pathname === `/projects/${projectId}`) return "overview"
    if (pathname.startsWith(`/projects/${projectId}/spiders`)) return "spiders"
    if (pathname.startsWith(`/projects/${projectId}/schedules`)) return "schedules"
    if (pathname.startsWith(`/projects/${projectId}/storage`)) return "storage"
    if (pathname.startsWith(`/projects/${projectId}/notifications`)) return "notifications"
    if (pathname.startsWith(`/projects/${projectId}/settings`)) return "settings"
    return "overview"
  })()

  const handleTabChange = (value: string) => {
    const tab = TABS.find((t) => t.key === value)
    if (tab) {
      router.push(`/projects/${projectId}${tab.href}`)
    }
  }

  return (
    <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-4">
      <TabsList className="bg-muted/50 p-1 border border-border rounded-md h-9">
        {TABS.map((t) => {
          const Icon = t.icon
          const count = t.key === "spiders" && spidersCount !== undefined ? spidersCount : undefined
          return (
            <TabsTrigger
              key={t.key}
              value={t.key}
              className="gap-1.5 cursor-pointer rounded-sm text-xs font-semibold px-3 py-1.5 transition-colors data-active:bg-background data-active:text-foreground data-active:shadow-2xs"
            >
              <Icon className="size-3.5 text-muted-foreground group-data-active:text-foreground" />
              <span>{t.label}</span>
              {count !== undefined && count > 0 && (
                <span className="text-xs px-1.5 py-0.2 rounded-full font-mono bg-muted text-muted-foreground ml-0.5">
                  {count}
                </span>
              )}
            </TabsTrigger>
          )
        })}
      </TabsList>
    </Tabs>
  )
}


