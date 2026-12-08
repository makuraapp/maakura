export type ProxyRotationStrategy = "round_robin" | "random" | "sticky"

export type ProxyProtocol = "http" | "https" | "socks4" | "socks5" | "socks5h"

export type ProxyCategory = "datacenter" | "residential" | "mobile" | "isp" | "other"

export interface ProxyEntry {
  id?: string
  url: string
  protocol?: ProxyProtocol
  country?: string
  proxyType?: ProxyCategory
  label?: string
  enabled?: boolean
}

export interface ProxyProfileRef {
  id: string
  name: string
  isDefault: boolean
}

export interface ProxyRecord extends ProxyEntry {
  id: string
  protocol: ProxyProtocol
  enabled: boolean
  createdAt: string
  updatedAt: string
  profileIds: string[]
  profiles: ProxyProfileRef[]
}

export interface ProxyProfile {
  id: string
  name: string
  description: string | null
  proxies: ProxyEntry[]
  proxyIds?: string[]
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
