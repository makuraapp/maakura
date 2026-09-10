"use client"

import { useState, useEffect, useCallback } from "react"
import QRCode from "qrcode"
import { toast } from "sonner"
import {
  Shield,
  Loader2,
  Copy,
  Check,
  RefreshCw,
  AlertTriangle,
  QrCode,
  Eye,
  EyeOff,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"
import { OTPInput } from "@/components/ui/otp-input"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  getTwoFactorSetup,
  verifyAndEnable2FA,
  disable2FA,
  regenerateBackupCodes,
} from "@/features/users/actions/two-factor-actions"

export function TwoFactorSetup() {
  const [enabled, setEnabled] = useState(false)
  const [backupCodesRemaining, setBackupCodesRemaining] = useState(0)
  const [loading, setLoading] = useState(true)

  const fetchStatus = useCallback(async () => {
    try {
      setLoading(true)
      const res = await getTwoFactorSetup()
      setEnabled(res.enabled)
      if (res.enabled) {
        setBackupCodesRemaining(res.backupCodesRemaining ?? 0)
      }
    } catch {
      toast.error("Failed to load 2FA status")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchStatus()
  }, [fetchStatus])

  if (loading) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center py-8">
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      {enabled ? (
        <EnabledState
          backupCodesRemaining={backupCodesRemaining}
          onRefresh={fetchStatus}
        />
      ) : (
        <SetupState onComplete={fetchStatus} />
      )}
    </Card>
  )
}

function SetupState({ onComplete }: { onComplete: () => void }) {
  const [dialogOpen, setDialogOpen] = useState(false)
  const [step, setStep] = useState<"qr" | "verify" | "backup-codes">("qr")
  const [loading, setLoading] = useState(false)
  const [uri, setUri] = useState<string | null>(null)
  const [secret, setSecret] = useState<string | null>(null)
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null)
  const [token, setToken] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [backupCodes, setBackupCodes] = useState<string[]>([])
  const [copied, setCopied] = useState(false)
  const [codesCopied, setCodesCopied] = useState(false)

  const handleStartSetup = async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await getTwoFactorSetup()
      if (res.enabled) {
        onComplete()
        return
      }
      if (res.uri && res.secret) {
        setUri(res.uri)
        setSecret(res.secret)
        const dataUrl = await QRCode.toDataURL(res.uri, {
          width: 200,
          margin: 2,
          color: { dark: "#000000", light: "#ffffff" },
        })
        setQrDataUrl(dataUrl)
        setStep("qr")
        setDialogOpen(true)
      } else {
        setError("Failed to generate 2FA setup. Please try again.")
      }
    } catch {
      setError("Failed to initialize 2FA setup.")
    } finally {
      setLoading(false)
    }
  }

  const handleVerify = async () => {
    if (token.length !== 6) {
      setError("Please enter a 6-digit code.")
      return
    }

    setLoading(true)
    setError(null)
    try {
      const res = await verifyAndEnable2FA(token)
      if (res.success) {
        if (res.backupCodes) {
          setBackupCodes(res.backupCodes)
          setStep("backup-codes")
        } else {
          toast.success("Two-factor authentication enabled")
          setDialogOpen(false)
          onComplete()
        }
      } else {
        setError(res.error || "Invalid code. Please try again.")
      }
    } catch {
      setError("Verification failed. Please try again.")
    } finally {
      setLoading(false)
    }
  }

  const handleCopySecret = async () => {
    if (!secret) return
    await navigator.clipboard.writeText(secret)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const handleCopyCodes = async () => {
    await navigator.clipboard.writeText(backupCodes.join("\n"))
    setCodesCopied(true)
    setTimeout(() => setCodesCopied(false), 2000)
  }

  const handleClose = () => {
    setDialogOpen(false)
    setStep("qr")
    setToken("")
    setError(null)
    setBackupCodes([])
    setCopied(false)
    setCodesCopied(false)
  }

  return (
    <>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Shield className="size-4 text-primary" />
          Two-Factor Authentication
        </CardTitle>
        <CardDescription className="text-xs">
          Add an extra layer of security to your account using a TOTP authenticator app.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {error && (
          <div className="p-3 text-xs rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
            {error}
          </div>
        )}

        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Once enabled, you'll need to enter a code from your authenticator app each time you sign in.
          </p>
          <Button
            size="sm"
            onClick={handleStartSetup}
            disabled={loading}
            className="gap-1.5 font-medium"
          >
            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <QrCode className="size-3.5" />}
            Enable Two-Factor Authentication
          </Button>
        </div>
      </CardContent>

      <Dialog open={dialogOpen} onOpenChange={(open) => { if (!open) handleClose() }}>
        <DialogContent className="sm:max-w-md">
          {step === "qr" && (
            <>
              <DialogHeader className="space-y-1 pb-1">
                <div className="flex items-center gap-2">
                  <QrCode className="size-4 text-primary shrink-0" />
                  <DialogTitle className="text-base font-semibold">Set Up Authenticator App</DialogTitle>
                </div>
                <DialogDescription className="text-xs">
                  Scan the QR code below with your authenticator app to get started.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 py-2">
                <div className="space-y-2">
                  <p className="text-xs font-medium text-foreground">
                    1. Scan this QR code with your authenticator app
                  </p>
                  <div className="flex justify-center p-4 bg-white rounded-md border border-border">
                    {qrDataUrl ? (
                      <img src={qrDataUrl} alt="2FA QR Code" width={200} height={200} />
                    ) : (
                      <div className="w-[200px] h-[200px] flex items-center justify-center">
                        <Loader2 className="size-5 animate-spin text-muted-foreground" />
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-medium text-foreground">
                    2. Or enter this secret manually
                  </p>
                  <div className="flex gap-1.5">
                    <Input
                      readOnly
                      value={secret ?? ""}
                      className="font-mono text-xs h-9 flex-1"
                    />
                    <Button
                      variant="outline"
                      size="icon-sm"
                      onClick={handleCopySecret}
                      className="shrink-0 cursor-pointer"
                      title="Copy secret"
                    >
                      {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                    </Button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Use this if your authenticator app doesn't support QR codes. Enter it as a "manual entry" key.
                  </p>
                </div>
              </div>

              <DialogFooter className="gap-2.5 sm:gap-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleClose}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  onClick={() => setStep("verify")}
                  className="gap-1.5 font-medium"
                >
                  Next
                </Button>
              </DialogFooter>
            </>
          )}

          {step === "verify" && (
            <>
              <DialogHeader className="space-y-1 pb-1">
                <div className="flex items-center gap-2">
                  <Shield className="size-4 text-primary shrink-0" />
                  <DialogTitle className="text-base font-semibold">Verify Code</DialogTitle>
                </div>
                <DialogDescription className="text-xs">
                  Enter the 6-digit code from your authenticator app to verify and enable 2FA.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 py-2">
                {error && (
                  <div className="p-3 text-xs rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
                    {error}
                  </div>
                )}

                <div className="space-y-2">
                  <Label className="text-xs font-medium text-foreground">
                    Verification Code
                  </Label>
                  <OTPInput
                    length={6}
                    value={token}
                    onChange={setToken}
                    disabled={loading}
                  />
                </div>
              </div>

              <DialogFooter className="gap-2.5 sm:gap-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setStep("qr")}
                  disabled={loading}
                >
                  Back
                </Button>
                <Button
                  size="sm"
                  onClick={handleVerify}
                  disabled={loading || token.length !== 6}
                  className="gap-1.5 font-medium"
                >
                  {loading ? <Loader2 className="size-3.5 animate-spin" /> : <Shield className="size-3.5" />}
                  Verify &amp; Enable
                </Button>
              </DialogFooter>
            </>
          )}

          {step === "backup-codes" && (
            <>
              <DialogHeader className="space-y-1 pb-1">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <DialogTitle className="text-base font-semibold">Save Your Backup Codes</DialogTitle>
                </div>
                <DialogDescription className="text-xs">
                  Store these codes in a safe place. Each code can only be used once.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 py-2">
                <div className="flex items-start gap-2 p-3 rounded-md bg-amber-500/10 border border-amber-500/20">
                  <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                      Important
                    </p>
                    <p className="text-[11px] text-amber-600/80 dark:text-amber-400/80">
                      If you lose access to your authenticator app, you can use one of these codes to sign in. These codes won't be shown again.
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-medium text-foreground">Backup Codes</Label>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      onClick={handleCopyCodes}
                      className="text-muted-foreground hover:text-foreground cursor-pointer"
                      title="Copy all codes"
                    >
                      {codesCopied ? <Check className="size-3" /> : <Copy className="size-3" />}
                    </Button>
                  </div>
                  <div className="p-3 bg-muted/40 rounded-md border border-border font-mono text-xs grid grid-cols-2 gap-y-1.5 gap-x-4 select-all">
                    {backupCodes.map((code, i) => (
                      <span key={i} className="text-foreground">
                        {code}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <DialogFooter className="gap-2.5 sm:gap-3">
                <Button
                  size="sm"
                  onClick={() => {
                    toast.success("Two-factor authentication enabled")
                    handleClose()
                    onComplete()
                  }}
                  className="gap-1.5 font-medium"
                >
                  <Check className="size-3.5" />
                  I've saved my backup codes
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

function EnabledState({
  backupCodesRemaining,
  onRefresh,
}: {
  backupCodesRemaining: number
  onRefresh: () => void
}) {
  const [disableOpen, setDisableOpen] = useState(false)
  const [regenOpen, setRegenOpen] = useState(false)
  const [disablePassword, setDisablePassword] = useState("")
  const [regenPassword, setRegenPassword] = useState("")
  const [disableShowPw, setDisableShowPw] = useState(false)
  const [regenShowPw, setRegenShowPw] = useState(false)
  const [disableLoading, setDisableLoading] = useState(false)
  const [regenLoading, setRegenLoading] = useState(false)
  const [disableError, setDisableError] = useState<string | null>(null)
  const [regenError, setRegenError] = useState<string | null>(null)
  const [newBackupCodes, setNewBackupCodes] = useState<string[]>([])
  const [regenStep, setRegenStep] = useState<"password" | "codes">("password")
  const [codesCopied, setCodesCopied] = useState(false)

  const handleDisable = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!disablePassword) {
      setDisableError("Password is required")
      return
    }
    setDisableLoading(true)
    setDisableError(null)
    try {
      const res = await disable2FA(disablePassword)
      if (res.success) {
        toast.success("Two-factor authentication disabled")
        setDisableOpen(false)
        setDisablePassword("")
        onRefresh()
      } else {
        setDisableError(res.error || "Failed to disable 2FA")
      }
    } catch {
      setDisableError("An unexpected error occurred")
    } finally {
      setDisableLoading(false)
    }
  }

  const handleRegenerate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!regenPassword) {
      setRegenError("Password is required")
      return
    }
    setRegenLoading(true)
    setRegenError(null)
    try {
      const res = await regenerateBackupCodes(regenPassword)
      if (res.success) {
        if (res.backupCodes) {
          setNewBackupCodes(res.backupCodes)
          setRegenStep("codes")
        }
        toast.success("Backup codes regenerated")
      } else {
        setRegenError(res.error || "Failed to regenerate codes")
      }
    } catch {
      setRegenError("An unexpected error occurred")
    } finally {
      setRegenLoading(false)
    }
  }

  const handleCopyNewCodes = async () => {
    await navigator.clipboard.writeText(newBackupCodes.join("\n"))
    setCodesCopied(true)
    setTimeout(() => setCodesCopied(false), 2000)
  }

  const closeDisableDialog = () => {
    setDisableOpen(false)
    setDisablePassword("")
    setDisableError(null)
    setDisableShowPw(false)
  }

  const closeRegenDialog = () => {
    setRegenOpen(false)
    setRegenPassword("")
    setRegenError(null)
    setRegenShowPw(false)
    setRegenStep("password")
    setNewBackupCodes([])
    setCodesCopied(false)
  }

  return (
    <>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Shield className="size-4 text-primary" />
          Two-Factor Authentication
        </CardTitle>
        <CardDescription className="text-xs">
          Your account is protected with two-factor authentication.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="flex items-center justify-between p-3 rounded-md bg-muted/30 border border-border">
          <div className="flex items-center gap-2.5">
            <Shield className="size-4 text-emerald-600 dark:text-emerald-400" />
            <span className="text-xs font-medium text-foreground">Status</span>
          </div>
          <Badge variant="success" className="text-xs">
            Enabled
          </Badge>
        </div>

        <div className="flex items-center justify-between p-3 rounded-md bg-muted/30 border border-border">
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-medium text-foreground">Backup Codes Remaining</span>
          </div>
          <Badge variant={backupCodesRemaining <= 2 ? "warning" : "outline"} className="text-xs font-mono">
            {backupCodesRemaining}
          </Badge>
        </div>

        <div className="flex items-center gap-2 pt-1">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setRegenOpen(true)}
            className="gap-1.5 font-medium cursor-pointer"
          >
            <RefreshCw className="size-3.5" />
            Regenerate Backup Codes
          </Button>
          <Button
            variant="destructive"
            size="sm"
            onClick={() => setDisableOpen(true)}
            className="gap-1.5 font-medium cursor-pointer"
          >
            <AlertTriangle className="size-3.5" />
            Disable Two-Factor
          </Button>
        </div>
      </CardContent>

      {/* Disable 2FA Dialog */}
      <Dialog open={disableOpen} onOpenChange={(open) => { if (!open) closeDisableDialog() }}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleDisable}>
            <DialogHeader className="space-y-1 pb-1">
              <div className="flex items-center gap-2">
                <AlertTriangle className="size-4 text-destructive shrink-0" />
                <DialogTitle className="text-base font-semibold">Disable Two-Factor Authentication</DialogTitle>
              </div>
              <DialogDescription className="text-xs">
                Your account will be less secure without 2FA. You'll only need your password to sign in.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-5 py-4">
              {disableError && (
                <div className="p-3 text-xs rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
                  {disableError}
                </div>
              )}

              <div className="space-y-2">
                <Label className="text-xs font-semibold text-foreground block">
                  Confirm Password <span className="text-destructive">*</span>
                </Label>
                <div className="relative">
                  <Input
                    type={disableShowPw ? "text" : "password"}
                    placeholder="Enter your password"
                    value={disablePassword}
                    onChange={(e) => setDisablePassword(e.target.value)}
                    disabled={disableLoading}
                    className="font-mono h-9 pr-9"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => setDisableShowPw(!disableShowPw)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                    tabIndex={-1}
                  >
                    {disableShowPw ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                  </button>
                </div>
              </div>
            </div>

            <DialogFooter className="gap-2.5 sm:gap-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={closeDisableDialog}
                disabled={disableLoading}
              >
                Cancel
              </Button>
              <Button type="submit" variant="destructive" size="sm" disabled={disableLoading} className="gap-1.5 font-medium">
                {disableLoading && <Loader2 className="size-3.5 animate-spin" />}
                <span>Disable 2FA</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Regenerate Backup Codes Dialog */}
      <Dialog open={regenOpen} onOpenChange={(open) => { if (!open) closeRegenDialog() }}>
        <DialogContent className="sm:max-w-md">
          {regenStep === "password" ? (
            <form onSubmit={handleRegenerate}>
              <DialogHeader className="space-y-1 pb-1">
                <div className="flex items-center gap-2">
                  <RefreshCw className="size-4 text-primary shrink-0" />
                  <DialogTitle className="text-base font-semibold">Regenerate Backup Codes</DialogTitle>
                </div>
                <DialogDescription className="text-xs">
                  Your current backup codes will be invalidated and new ones will be generated.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-5 py-4">
                {regenError && (
                  <div className="p-3 text-xs rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
                    {regenError}
                  </div>
                )}

                <div className="space-y-2">
                  <Label className="text-xs font-semibold text-foreground block">
                    Confirm Password <span className="text-destructive">*</span>
                  </Label>
                  <div className="relative">
                    <Input
                      type={regenShowPw ? "text" : "password"}
                      placeholder="Enter your password"
                      value={regenPassword}
                      onChange={(e) => setRegenPassword(e.target.value)}
                      disabled={regenLoading}
                      className="font-mono h-9 pr-9"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => setRegenShowPw(!regenShowPw)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                      tabIndex={-1}
                    >
                      {regenShowPw ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                    </button>
                  </div>
                </div>
              </div>

              <DialogFooter className="gap-2.5 sm:gap-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={closeRegenDialog}
                  disabled={regenLoading}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={regenLoading} className="gap-1.5 font-medium">
                  {regenLoading && <Loader2 className="size-3.5 animate-spin" />}
                  <span>Regenerate Codes</span>
                </Button>
              </DialogFooter>
            </form>
          ) : (
            <>
              <DialogHeader className="space-y-1 pb-1">
                <div className="flex items-center gap-2">
                  <RefreshCw className="size-4 text-primary shrink-0" />
                  <DialogTitle className="text-base font-semibold">New Backup Codes</DialogTitle>
                </div>
                <DialogDescription className="text-xs">
                  Your old backup codes are no longer valid. Save these new codes in a safe place.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 py-2">
                <div className="flex items-start gap-2 p-3 rounded-md bg-amber-500/10 border border-amber-500/20">
                  <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                  <p className="text-[11px] text-amber-600/80 dark:text-amber-400/80">
                    These codes won't be shown again. Each code can only be used once.
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-medium text-foreground">Backup Codes</Label>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      onClick={handleCopyNewCodes}
                      className="text-muted-foreground hover:text-foreground cursor-pointer"
                      title="Copy all codes"
                    >
                      {codesCopied ? <Check className="size-3" /> : <Copy className="size-3" />}
                    </Button>
                  </div>
                  <div className="p-3 bg-muted/40 rounded-md border border-border font-mono text-xs grid grid-cols-2 gap-y-1.5 gap-x-4 select-all">
                    {newBackupCodes.map((code, i) => (
                      <span key={i} className="text-foreground">
                        {code}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <DialogFooter className="gap-2.5 sm:gap-3">
                <Button
                  size="sm"
                  onClick={closeRegenDialog}
                  className="gap-1.5 font-medium"
                >
                  <Check className="size-3.5" />
                  Done
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
