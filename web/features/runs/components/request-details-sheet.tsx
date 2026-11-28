"use client"

import { useState, useMemo } from "react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  Clock,
  Copy,
  Check,
  ExternalLink,
  Code,
  Terminal,
  FileText,
  SlidersHorizontal,
  Layers,
  ArrowRight,
  Database,
  Globe,
  Cookie,
  AlertCircle,
} from "lucide-react"
import { toast } from "sonner"
import type { CrawlRequest } from "../types"

interface RequestDetailsSheetProps {
  request: CrawlRequest | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

function getStatusBadgeClass(status: number | null | undefined) {
  if (!status) return "bg-muted text-muted-foreground border-border"
  if (status >= 200 && status < 300) {
    return "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
  }
  if (status >= 300 && status < 400) {
    return "bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20"
  }
  if (status >= 400 && status < 500) {
    return "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
  }
  return "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20"
}

function getMethodBadgeClass(method: string) {
  const m = method.toUpperCase()
  if (m === "GET") return "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20"
  if (m === "POST") return "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
  if (m === "PUT" || m === "PATCH") return "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
  if (m === "DELETE") return "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20"
  return "bg-muted text-muted-foreground border-border"
}

function formatBytes(bytes: number | null | undefined) {
  if (bytes === null || bytes === undefined || isNaN(bytes)) return "-"
  if (bytes === 0) return "0 B"
  const k = 1024
  const sizes = ["B", "KB", "MB", "GB"]
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`
}

export function RequestDetailsSheet({
  request,
  open,
  onOpenChange,
}: RequestDetailsSheetProps) {
  const [activeTab, setActiveTab] = useState<"request" | "response" | "headers" | "curl">("request")
  const [copiedUrl, setCopiedUrl] = useState(false)
  const [copiedCurl, setCopiedCurl] = useState(false)
  const [copiedBody, setCopiedBody] = useState(false)

  // Format response preview if it is valid JSON
  const formattedResponseBody = useMemo(() => {
    if (!request?.responsePreview) return null
    try {
      const parsed = JSON.parse(request.responsePreview)
      return JSON.stringify(parsed, null, 2)
    } catch {
      return request.responsePreview
    }
  }, [request?.responsePreview])

  const handleCopy = (text: string, type: "url" | "curl" | "body") => {
    navigator.clipboard.writeText(text)
    if (type === "url") {
      setCopiedUrl(true)
      setTimeout(() => setCopiedUrl(false), 2000)
    } else if (type === "curl") {
      setCopiedCurl(true)
      setTimeout(() => setCopiedCurl(false), 2000)
    } else if (type === "body") {
      setCopiedBody(true)
      setTimeout(() => setCopiedBody(false), 2000)
    }
    toast.success("Copied to clipboard")
  }

  // Generate cURL command with --compressed support for compressed responses
  const generateCurl = () => {
    if (!request) return ""
    const parts = [`curl -X ${request.method} '${request.url}'`]
    let hasAcceptEncoding = false
    if (request.requestHeaders) {
      for (const [k, v] of Object.entries(request.requestHeaders)) {
        if (k.toLowerCase() === "accept-encoding") {
          hasAcceptEncoding = true
        }
        parts.push(`  -H '${k}: ${v}'`)
      }
    }
    if (hasAcceptEncoding) {
      parts.push(`  --compressed`)
    }
    if (request.requestPayload) {
      parts.push(`  --data-raw '${request.requestPayload.replace(/'/g, "\\'")}'`)
    }
    return parts.join(" \\\n")
  }

  if (!request) return null

  const queryParams = request.requestParams || {}
  const hasQueryParams = Object.keys(queryParams).length > 0
  const reqHeaders = request.requestHeaders || {}
  const hasReqHeaders = Object.keys(reqHeaders).length > 0
  const cookies = request.requestCookies || {}
  const hasCookies = Object.keys(cookies).length > 0
  const resHeaders = request.responseHeaders || {}
  const hasResHeaders = Object.keys(resHeaders).length > 0

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-full sm:max-w-3xl lg:max-w-4xl p-0 flex flex-col bg-background border border-border shadow-2xl z-50 overflow-hidden max-h-[88vh] rounded-lg">
        {/* Header */}
        <DialogHeader className="p-4 sm:p-5 border-b border-border bg-card/60 shrink-0 pr-12 text-left">
          <DialogTitle className="sr-only">Request Details</DialogTitle>
          <div className="flex items-center gap-2 mb-2 flex-wrap">
            <Badge
              variant="outline"
              className={`font-mono text-xs font-semibold px-2 py-0.5 ${getMethodBadgeClass(
                request.method
              )}`}
            >
              {request.method}
            </Badge>

            <Badge
              variant="outline"
              className={`font-mono text-xs font-semibold px-2 py-0.5 ${getStatusBadgeClass(
                request.status
              )}`}
            >
              {request.status ?? "ERR"} {request.statusText ? `· ${request.statusText}` : ""}
            </Badge>

            {request.durationMs !== null && request.durationMs !== undefined && (
              <Badge variant="outline" className="font-mono text-xs text-muted-foreground gap-1 px-2 py-0.5">
                <Clock className="size-3" />
                <span>{request.durationMs} ms</span>
              </Badge>
            )}

            {request.responseSize !== null && request.responseSize !== undefined && (
              <Badge variant="outline" className="font-mono text-xs text-muted-foreground gap-1 px-2 py-0.5">
                <Database className="size-3" />
                <span>{formatBytes(request.responseSize)}</span>
              </Badge>
            )}
          </div>

          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="font-mono text-xs text-foreground font-medium break-all select-all leading-relaxed">
                {request.url}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0 ml-2">
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => handleCopy(request.url, "url")}
                title="Copy full URL"
                className="size-7 text-muted-foreground hover:text-foreground"
              >
                {copiedUrl ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => window.open(request.url, "_blank", "noopener,noreferrer")}
                title="Open URL in new tab"
                className="size-7 text-muted-foreground hover:text-foreground"
              >
                <ExternalLink className="size-3.5" />
              </Button>
            </div>
          </div>

          {request.error && (
            <div className="mt-2.5 p-2.5 rounded-md bg-destructive/10 border border-destructive/20 text-xs text-destructive flex items-start gap-2">
              <AlertCircle className="size-4 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <span className="font-semibold">Request Error: </span>
                <span className="font-mono break-all">{request.error}</span>
              </div>
            </div>
          )}
        </DialogHeader>

        {/* Tab Navigation */}
        <div className="px-4 border-b border-border bg-muted/30 shrink-0">
          <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as any)} className="w-full">
            <TabsList className="bg-transparent h-10 p-0 gap-4 border-none">
              <TabsTrigger
                value="request"
                className="data-[state=active]:bg-transparent data-[state=active]:border-b-2 data-[state=active]:border-primary data-[state=active]:shadow-none rounded-none text-xs gap-1.5 px-1 py-2 font-medium"
              >
                <Globe className="size-3.5" />
                <span>Request</span>
                {hasQueryParams && (
                  <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-muted text-muted-foreground">
                    {Object.keys(queryParams).length}
                  </span>
                )}
              </TabsTrigger>
              <TabsTrigger
                value="response"
                className="data-[state=active]:bg-transparent data-[state=active]:border-b-2 data-[state=active]:border-primary data-[state=active]:shadow-none rounded-none text-xs gap-1.5 px-1 py-2 font-medium"
              >
                <Code className="size-3.5" />
                <span>Response</span>
              </TabsTrigger>
              <TabsTrigger
                value="headers"
                className="data-[state=active]:bg-transparent data-[state=active]:border-b-2 data-[state=active]:border-primary data-[state=active]:shadow-none rounded-none text-xs gap-1.5 px-1 py-2 font-medium"
              >
                <SlidersHorizontal className="size-3.5" />
                <span>Headers</span>
              </TabsTrigger>
              <TabsTrigger
                value="curl"
                className="data-[state=active]:bg-transparent data-[state=active]:border-b-2 data-[state=active]:border-primary data-[state=active]:shadow-none rounded-none text-xs gap-1.5 px-1 py-2 font-medium"
              >
                <Terminal className="size-3.5" />
                <span>cURL</span>
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        {/* Tab Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {/* TAB 1: REQUEST */}
          {activeTab === "request" && (
            <div className="space-y-5">
              {/* Query Parameters Section */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                    <SlidersHorizontal className="size-3.5 text-primary" />
                    <span>Query Parameters</span>
                    <span className="text-muted-foreground font-normal lowercase">
                      ({Object.keys(queryParams).length})
                    </span>
                  </h4>
                </div>

                {hasQueryParams ? (
                  <div className="rounded-md border border-border overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/50 border-b border-border">
                        <tr>
                          <th className="text-left font-medium text-muted-foreground px-3 py-1.5 w-1/3">Key</th>
                          <th className="text-left font-medium text-muted-foreground px-3 py-1.5">Value</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/50 font-mono">
                        {Object.entries(queryParams).map(([k, v]) => (
                          <tr key={k} className="hover:bg-muted/30">
                            <td className="px-3 py-1.5 font-medium text-foreground select-all align-top">{k}</td>
                            <td className="px-3 py-1.5 text-muted-foreground select-all break-all align-top">
                              {typeof v === "object" ? JSON.stringify(v) : String(v)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground italic bg-muted/20 p-2.5 rounded-md border border-dashed border-border">
                    No query parameters in this request URL.
                  </p>
                )}
              </div>

              {/* Request Payload / Body */}
              {request.requestPayload && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                      <Code className="size-3.5 text-primary" />
                      <span>Request Payload / Body</span>
                    </h4>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleCopy(request.requestPayload || "", "body")}
                      className="h-6 text-[11px] gap-1 px-2"
                    >
                      {copiedBody ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
                      <span>Copy Payload</span>
                    </Button>
                  </div>
                  <pre className="p-3 rounded-md bg-muted/60 border border-border font-mono text-xs overflow-x-auto text-foreground whitespace-pre-wrap break-all max-h-60 select-all">
                    {request.requestPayload}
                  </pre>
                </div>
              )}

              {/* Cookies */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                    <Cookie className="size-3.5 text-primary" />
                    <span>Request Cookies</span>
                    <span className="text-muted-foreground font-normal lowercase">
                      ({Object.keys(cookies).length})
                    </span>
                  </h4>
                </div>

                {hasCookies ? (
                  <div className="rounded-md border border-border overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/50 border-b border-border">
                        <tr>
                          <th className="text-left font-medium text-muted-foreground px-3 py-1.5 w-1/3">Cookie Name</th>
                          <th className="text-left font-medium text-muted-foreground px-3 py-1.5">Value</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/50 font-mono">
                        {Object.entries(cookies).map(([k, v]) => (
                          <tr key={k} className="hover:bg-muted/30">
                            <td className="px-3 py-1.5 font-medium text-foreground select-all align-top">{k}</td>
                            <td className="px-3 py-1.5 text-muted-foreground select-all break-all align-top">
                              {String(v)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground italic bg-muted/20 p-2.5 rounded-md border border-dashed border-border">
                    No custom cookies sent with this request.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: RESPONSE */}
          {activeTab === "response" && (
            <div className="space-y-5">
              {/* Response Status & Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <div className="p-3 rounded-md border border-border bg-card">
                  <span className="text-[11px] text-muted-foreground font-medium">Status Code</span>
                  <div className="mt-1 flex items-center gap-1.5">
                    <Badge variant="outline" className={`font-mono text-xs font-semibold ${getStatusBadgeClass(request.status)}`}>
                      {request.status ?? "None"}
                    </Badge>
                    <span className="text-xs text-foreground font-medium">{request.statusText}</span>
                  </div>
                </div>

                <div className="p-3 rounded-md border border-border bg-card">
                  <span className="text-[11px] text-muted-foreground font-medium">Response Size</span>
                  <p className="mt-1 font-mono text-xs font-semibold text-foreground">
                    {formatBytes(request.responseSize)}
                    {request.responseSize ? ` (${request.responseSize.toLocaleString()} B)` : ""}
                  </p>
                </div>

                <div className="p-3 rounded-md border border-border bg-card col-span-2 sm:col-span-1">
                  <span className="text-[11px] text-muted-foreground font-medium">Duration</span>
                  <p className="mt-1 font-mono text-xs font-semibold text-foreground">
                    {request.durationMs !== null && request.durationMs !== undefined ? `${request.durationMs} ms` : "-"}
                  </p>
                </div>
              </div>

              {/* Response Body Preview */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                    <FileText className="size-3.5 text-primary" />
                    <span>Response Body Preview</span>
                  </h4>
                  {request.responsePreview && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleCopy(formattedResponseBody || request.responsePreview || "", "body")}
                      className="h-6 text-[11px] gap-1 px-2"
                    >
                      {copiedBody ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
                      <span>Copy Body</span>
                    </Button>
                  )}
                </div>

                {request.responsePreview ? (
                  <pre className="p-3 rounded-md bg-muted/60 border border-border font-mono text-xs overflow-x-auto text-foreground whitespace-pre-wrap break-all max-h-96 select-all">
                    {formattedResponseBody || request.responsePreview}
                  </pre>
                ) : (
                  <p className="text-xs text-muted-foreground italic bg-muted/20 p-3 rounded-md border border-dashed border-border">
                    {request.responseSize && request.responseSize > 0
                      ? `Binary or large response body (${formatBytes(request.responseSize)}).`
                      : "No response body recorded or response was empty."}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: HEADERS */}
          {activeTab === "headers" && (
            <div className="space-y-5">
              {/* Request Headers */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                  <Globe className="size-3.5 text-primary" />
                  <span>Request Headers</span>
                  <span className="text-muted-foreground font-normal lowercase">({Object.keys(reqHeaders).length})</span>
                </h4>

                {hasReqHeaders ? (
                  <div className="rounded-md border border-border overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/50 border-b border-border">
                        <tr>
                          <th className="text-left font-medium text-muted-foreground px-3 py-1.5 w-1/3">Header</th>
                          <th className="text-left font-medium text-muted-foreground px-3 py-1.5">Value</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/50 font-mono">
                        {Object.entries(reqHeaders).map(([k, v]) => (
                          <tr key={k} className="hover:bg-muted/30">
                            <td className="px-3 py-1.5 font-medium text-foreground select-all align-top">{k}</td>
                            <td className="px-3 py-1.5 text-muted-foreground select-all break-all align-top">{String(v)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground italic bg-muted/20 p-2.5 rounded-md border border-dashed border-border">
                    No explicit request headers recorded.
                  </p>
                )}
              </div>

              {/* Response Headers */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                  <Layers className="size-3.5 text-primary" />
                  <span>Response Headers</span>
                  <span className="text-muted-foreground font-normal lowercase">({Object.keys(resHeaders).length})</span>
                </h4>

                {hasResHeaders ? (
                  <div className="rounded-md border border-border overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/50 border-b border-border">
                        <tr>
                          <th className="text-left font-medium text-muted-foreground px-3 py-1.5 w-1/3">Header</th>
                          <th className="text-left font-medium text-muted-foreground px-3 py-1.5">Value</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/50 font-mono">
                        {Object.entries(resHeaders).map(([k, v]) => (
                          <tr key={k} className="hover:bg-muted/30">
                            <td className="px-3 py-1.5 font-medium text-foreground select-all align-top">{k}</td>
                            <td className="px-3 py-1.5 text-muted-foreground select-all break-all align-top">{String(v)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground italic bg-muted/20 p-2.5 rounded-md border border-dashed border-border">
                    No response headers recorded.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: CURL */}
          {activeTab === "curl" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                  <Terminal className="size-3.5 text-primary" />
                  <span>cURL Command</span>
                </h4>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleCopy(generateCurl(), "curl")}
                  className="h-7 text-xs gap-1.5"
                >
                  {copiedCurl ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
                  <span>Copy cURL</span>
                </Button>
              </div>

              <pre className="p-3.5 rounded-md bg-muted/60 border border-border font-mono text-xs overflow-x-auto text-foreground whitespace-pre-wrap select-all leading-relaxed">
                {generateCurl()}
              </pre>

              <p className="text-[11px] text-muted-foreground">
                Run this command in your terminal to reproduce the exact HTTP request made by this crawler.
              </p>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

export const RequestDetailsDialog = RequestDetailsSheet
