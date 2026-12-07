export type ProxyRotationStrategy = "round_robin" | "random" | "sticky"

export interface ProxyEntry {
  url: string
  label?: string
  enabled?: boolean
}

export interface ProxyProfile {
  id: string
  name: string
  description: string | null
  proxies: ProxyEntry[]
  rotationStrategy: ProxyRotationStrategy
  bypassDomains: string[]
  rotateOnStatus: number[]
  enabled: boolean
  isDefault: boolean
  createdAt: string
  updatedAt: string
  /** Derived counts for list views */
  totalProxies?: number
  activeProxies?: number
  assignedSpidersCount?: number
}

export interface ProxyProfileSummary {
  id: string
  name: string
  description: string | null
  rotationStrategy: ProxyRotationStrategy
  enabled: boolean
  isDefault: boolean
  totalProxies: number
  activeProxies: number
  sampleProxy: string | null
}

export interface ProxyProfileInput {
  name: string
  description?: string | null
  proxies: ProxyEntry[]
  rotationStrategy?: ProxyRotationStrategy
  bypassDomains?: string[]
  rotateOnStatus?: number[]
  enabled?: boolean
  isDefault?: boolean
}

export interface ResolvedProxyConfig {
  enabled: boolean
  profileId?: string
  profileName?: string
  url?: string
  proxies?: string[]
  rotationStrategy?: ProxyRotationStrategy
  bypassDomains?: string[]
  rotateOnStatus?: number[]
}
