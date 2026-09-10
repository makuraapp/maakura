"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { History, Layers, Settings, LayoutDashboard, ShieldCheck } from "lucide-react"
import type { ReactNode } from "react"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"

interface SpiderTabsProps {
  projectId: string
  spiderId: string
  defaultTab: string
  runsCount: number
  deploymentsCount: number
  overviewContent: ReactNode
  runsContent: ReactNode
  deploymentsContent: ReactNode
  settingsContent: ReactNode
  qaContent: ReactNode
}

const TAB_CONFIGS = [
  { key: "overview", label: "Overview", icon: LayoutDashboard },
  { key: "runs", label: "Runs", icon: History, countKey: "runsCount" as const },
  { key: "deployments", label: "Versions", icon: Layers, countKey: "deploymentsCount" as const },
  { key: "qa", label: "QA", icon: ShieldCheck },
  { key: "settings", label: "Settings", icon: Settings },
] as const

type TabKey = (typeof TAB_CONFIGS)[number]["key"]

export function SpiderTabs({
  projectId,
  spiderId,
  defaultTab,
  runsCount,
  deploymentsCount,
  overviewContent,
  runsContent,
  deploymentsContent,
  settingsContent,
  qaContent,
}: SpiderTabsProps) {
  const router = useRouter()
  const searchParams = useSearchParams()

  const currentTabFromUrl = searchParams.get("tab")
  const activeTab: TabKey = currentTabFromUrl && TAB_CONFIGS.some((t) => t.key === currentTabFromUrl)
    ? (currentTabFromUrl as TabKey)
    : TAB_CONFIGS.some((t) => t.key === defaultTab)
    ? (defaultTab as TabKey)
    : "overview"

  const handleTabChange = (value: string) => {
    const params = new URLSearchParams(searchParams.toString())
    if (value === "overview") {
      params.delete("tab")
    } else {
      params.set("tab", value)
    }
    const qs = params.toString()
    router.push(`/projects/${projectId}/spiders/${spiderId}${qs ? `?${qs}` : ""}`)
  }

  const getCount = (key: TabKey) => {
    if (key === "runs") return runsCount
    if (key === "deployments") return deploymentsCount
    return undefined
  }

  return (
    <div className="space-y-6 w-full">
      {/* Unified Tab Navigation Bar */}
      <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
        <TabsList className="bg-muted/50 p-1 border border-border rounded-md h-9">
          {TAB_CONFIGS.map((tab) => {
            const Icon = tab.icon
            const count = getCount(tab.key)

            return (
              <TabsTrigger
                key={tab.key}
                value={tab.key}
                className="gap-1.5 cursor-pointer rounded-sm text-xs font-semibold px-3 py-1.5 transition-colors data-active:bg-background data-active:text-foreground data-active:shadow-2xs"
              >
                <Icon className="size-3.5 text-muted-foreground group-data-active:text-foreground" />
                <span>{tab.label}</span>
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

      {/* Tab Panels */}
      {activeTab === "overview" && <div className="space-y-6">{overviewContent}</div>}
      {activeTab === "runs" && <div className="space-y-4">{runsContent}</div>}
      {activeTab === "deployments" && <div className="space-y-4">{deploymentsContent}</div>}
      {activeTab === "qa" && <div className="space-y-4">{qaContent}</div>}
      {activeTab === "settings" && <div className="space-y-4">{settingsContent}</div>}
    </div>
  )
}