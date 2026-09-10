"use client";

import { useState, useEffect } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import {
	Loader2,
	ArrowRight,
	ShieldCheck,
	UserPlus,
	Eye,
	EyeOff,
	RefreshCw,
	KeyRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { OTPInput } from "@/components/ui/otp-input";
import { toast } from "sonner";
import { createInitialSuperAdminAction } from "@/features/users/actions/user-actions";
import { generatePassword } from "@/lib/generate-password";
import { checkTwoFactorStatus, verifyTwoFactorLogin } from "@/features/users/actions/two-factor-actions";

function PasswordInput({
	value,
	onChange,
	placeholder,
	required,
	disabled,
	autoFocus,
	showGenerate,
}: {
	value: string;
	onChange: (v: string) => void;
	placeholder?: string;
	required?: boolean;
	disabled?: boolean;
	autoFocus?: boolean;
	showGenerate?: boolean;
}) {
	const [visible, setVisible] = useState(false);
	return (
		<div className="flex gap-1.5">
			<div className="relative flex-1">
				<Input
					type={visible ? "text" : "password"}
					value={value}
					onChange={(e) => onChange(e.target.value)}
					placeholder={placeholder}
					required={required}
					disabled={disabled}
					autoFocus={autoFocus}
					className="h-11 pr-10 font-mono"
				/>
				<button
					type="button"
					tabIndex={-1}
					onClick={() => setVisible(!visible)}
					className="absolute right-0 top-0 h-11 w-10 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer">
					{visible ?
						<EyeOff className="size-4" />
					:	<Eye className="size-4" />}
				</button>
			</div>
			{showGenerate && (
				<Button
					type="button"
					variant="outline"
					size="icon"
					onClick={() => {
						const pw = generatePassword();
						onChange(pw);
						setVisible(true);
					}}
					disabled={disabled}
					className="shrink-0 cursor-pointer"
					title="Generate password">
					<RefreshCw className="size-3.5" />
				</Button>
			)}
		</div>
	);
}

export default function LoginPage() {
	const router = useRouter();
	const [isInitialSetup, setIsInitialSetup] = useState<boolean | null>(null);
	const [checkingSetup, setCheckingSetup] = useState(true);

	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");

	const [adminName, setAdminName] = useState("");
	const [adminEmail, setAdminEmail] = useState("");
	const [adminPassword, setAdminPassword] = useState("");
	const [confirmPassword, setConfirmPassword] = useState("");

	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);

	// 2FA state
	const [twoFactorPending, setTwoFactorPending] = useState(false);
	const [twoFactorEmail, setTwoFactorEmail] = useState("");
	const [twoFactorCode, setTwoFactorCode] = useState("");
	const [twoFactorLoading, setTwoFactorLoading] = useState(false);
	const [useBackupCode, setUseBackupCode] = useState(false);

	useEffect(() => {
		async function checkUsers() {
			try {
				const res = await fetch("/api/auth/status");
				if (res.ok) {
					const data = await res.json();
					setIsInitialSetup(data.isInitialSetup);
				} else {
					setIsInitialSetup(false);
				}
			} catch {
				setIsInitialSetup(false);
			} finally {
				setCheckingSetup(false);
			}
		}
		checkUsers();
	}, []);

	const handleLogin = async (e: React.FormEvent) => {
		e.preventDefault();
		setError(null);
		setLoading(true);

		try {
			// Check if 2FA is enabled BEFORE signing in
			const status = await checkTwoFactorStatus(email.trim());
			if (status.twoFactorEnabled) {
				setTwoFactorPending(true);
				setTwoFactorEmail(email.trim());
				setTwoFactorCode("");
				setError(null);
				setLoading(false);
				return;
			}

			// No 2FA — sign in directly
			const res = await signIn("credentials", {
				email: email.trim(),
				password,
				redirect: false,
			});

			if (res?.error) {
				setError("Invalid email or password.");
				toast.error("Sign in failed");
			} else {
				toast.success("Signed in successfully");
				router.push("/");
				router.refresh();
			}
		} catch {
			setError("An unexpected error occurred during authentication.");
			toast.error("Sign in failed");
		} finally {
			setLoading(false);
		}
	};

	const handleTwoFactorSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		setError(null);
		setTwoFactorLoading(true);

		try {
			// Verify 2FA code first
			const result = await verifyTwoFactorLogin(twoFactorEmail, twoFactorCode);
			if (!result.success) {
				setError(result.error || "Invalid code. Please try again.");
				toast.error("Verification failed");
				return;
			}

			// 2FA verified — now sign in
			const res = await signIn("credentials", {
				email: twoFactorEmail,
				password,
				redirect: false,
			});

			if (res?.error) {
				setError("Sign in failed after verification.");
				toast.error("Sign in failed");
			} else {
				toast.success("Signed in successfully");
				router.push("/");
				router.refresh();
			}
		} catch {
			setError("An unexpected error occurred.");
			toast.error("Verification failed");
		} finally {
			setTwoFactorLoading(false);
		}
	};

	const handleSuperAdminSetup = async (e: React.FormEvent) => {
		e.preventDefault();
		setError(null);

		if (adminPassword !== confirmPassword) {
			setError("Passwords do not match");
			return;
		}

		setLoading(true);
		try {
			const res = await createInitialSuperAdminAction({
				name: adminName.trim(),
				email: adminEmail.trim(),
				password: adminPassword,
				confirmPassword,
			});

			if (!res.success) {
				setError(res.error || "Failed to create Super Admin account");
				toast.error(res.error || "Setup failed");
			} else {
				toast.success("Super Admin account initialized! Signing in...");
				const loginRes = await signIn("credentials", {
					email: adminEmail.trim(),
					password: adminPassword,
					redirect: false,
				});
				if (!loginRes?.error) {
					router.push("/");
					router.refresh();
				} else {
					setIsInitialSetup(false);
					setEmail(adminEmail);
				}
			}
		} catch (err: any) {
			setError(err.message || "An unexpected error occurred");
			toast.error("Setup failed");
		} finally {
			setLoading(false);
		}
	};

	if (checkingSetup) {
		return (
			<div className="min-h-screen flex items-center justify-center bg-background">
				<Loader2 className="size-5 animate-spin text-muted-foreground" />
			</div>
		);
	}

	return (
		<div className="min-h-screen flex flex-col bg-background relative overflow-hidden">
			{/* Watermark spider */}
			<div className="pointer-events-none absolute inset-0 flex items-center justify-center">
				<Image
					src="/logo-for-light-no-name.png"
					alt=""
					width={700}
					height={700}
					className="dark:hidden opacity-[0.01] select-none m-auto"
					priority
				/>
				<Image
					src="/logo-for-dark-no-name.png"
					alt=""
					width={700}
					height={700}
					className="hidden dark:block opacity-[0.01] select-none m-auto"
					priority
				/>
			</div>

			{/* Logo top-left */}
			<div className="relative z-10 p-8 pb-0">
				<Image
					src="/logo-for-light-name-side.png"
					alt="MAAKURA"
					width={130}
					height={72}
					className="dark:hidden w-40 h-full object-cover"
					priority
				/>
				<Image
					src="/logo-for-dark-name-side.png"
					alt="MAAKURA"
					width={130}
					height={72}
					className="hidden dark:block w-40 h-auto object-contain"
					priority
				/>
			</div>

			{/* Centered form */}
			<div className="relative z-10 flex-1 flex items-center justify-center px-4 py-12">
				<div className="w-full max-w-sm space-y-8">
					{isInitialSetup ?
						/* Super Admin Setup */
						<div className="space-y-6">
							<div className="text-center space-y-2">
								<div className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary px-2.5 py-1 rounded-full bg-primary/10 border border-primary/20">
									<ShieldCheck className="size-3" />
									First-time setup
								</div>
								<h2 className="text-xl font-bold text-foreground tracking-tight">
									Create super admin
								</h2>
								<p className="text-sm text-muted-foreground">
									Set up your master administrator account to get started.
								</p>
							</div>

							<form onSubmit={handleSuperAdminSetup} className="space-y-4">
								{error && (
									<div className="p-3 text-sm rounded-lg bg-destructive/10 text-destructive border border-destructive/20">
										{error}
									</div>
								)}

								<div className="space-y-3">
									<div className="space-y-1.5">
										<label className="text-sm font-medium text-foreground">
											Full name
										</label>
										<Input
											value={adminName}
											onChange={(e) => setAdminName(e.target.value)}
											placeholder="e.g. Alice Admin"
											required
											disabled={loading}
											autoFocus
											className="h-11"
										/>
									</div>

									<div className="space-y-1.5">
										<label className="text-sm font-medium text-foreground">
											Email address
										</label>
										<Input
											type="email"
											value={adminEmail}
											onChange={(e) => setAdminEmail(e.target.value)}
											placeholder="admin@example.com"
											required
											disabled={loading}
											className="h-11 font-mono"
										/>
									</div>

									<div className="space-y-1.5">
										<label className="text-sm font-medium text-foreground">
											Password
										</label>
										<PasswordInput
											value={adminPassword}
											onChange={setAdminPassword}
											placeholder="Min 6 characters"
											required
											disabled={loading}
											showGenerate
										/>
									</div>

									<div className="space-y-1.5">
										<label className="text-sm font-medium text-foreground">
											Confirm password
										</label>
										<PasswordInput
											value={confirmPassword}
											onChange={setConfirmPassword}
											placeholder="Re-enter password"
											required
											disabled={loading}
										/>
									</div>
								</div>

								<Button
									type="submit"
									disabled={loading}
									className="w-full h-11 gap-2 font-semibold cursor-pointer">
									{loading ?
										<Loader2 className="size-4 animate-spin" />
									:	<>
											<UserPlus className="size-4" />
											<span>Create admin account</span>
										</>
									}
								</Button>
							</form>
						</div>
					:	/* Login */
						<div className="space-y-6">
							{twoFactorPending ?
								/* 2FA Verification */
								<>
									<div className="text-center space-y-1">
										<div className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary px-2.5 py-1 rounded-full bg-primary/10 border border-primary/20 mb-2">
											<KeyRound className="size-3" />
											Two-Factor Authentication
										</div>
										<h2 className="text-xl font-bold text-foreground tracking-tight">
											Enter verification code
										</h2>
										<p className="text-sm text-muted-foreground">
											Enter the 6-digit code from your authenticator app, or a backup code.
										</p>
									</div>

									<form onSubmit={handleTwoFactorSubmit} className="space-y-4">
										{error && (
											<div className="p-3 text-sm rounded-lg bg-destructive/10 text-destructive border border-destructive/20">
												{error}
											</div>
										)}

										<div className="space-y-1.5">
											<label className="text-sm font-medium text-foreground">
												{useBackupCode ? "Backup code" : "Verification code"}
											</label>
											{useBackupCode ? (
												<Input
													value={twoFactorCode}
													onChange={(e) => setTwoFactorCode(e.target.value)}
													placeholder="XXXX-XXXX"
													required
													disabled={twoFactorLoading}
													autoFocus
													className="h-11 font-mono text-center text-lg tracking-[0.3em]"
													maxLength={9}
												/>
											) : (
												<OTPInput
													length={6}
													value={twoFactorCode}
													onChange={setTwoFactorCode}
													disabled={twoFactorLoading}
												/>
											)}
										</div>

										<Button
											type="submit"
											disabled={twoFactorLoading || !twoFactorCode}
											className="w-full h-11 gap-2 font-semibold cursor-pointer">
											{twoFactorLoading ?
												<Loader2 className="size-4 animate-spin" />
											:	<>
													<span>Verify</span>
													<ArrowRight className="size-4" />
												</>
											}
										</Button>

										<button
											type="button"
											onClick={() => {
												setUseBackupCode(!useBackupCode);
												setTwoFactorCode("");
												setError(null);
											}}
											className="w-full text-xs text-muted-foreground hover:text-foreground transition-colors cursor-pointer py-1">
											{useBackupCode ? "Use authenticator app instead" : "Use a backup code instead"}
										</button>

										<button
											type="button"
											onClick={() => {
												setTwoFactorPending(false);
												setTwoFactorCode("");
												setError(null);
												setUseBackupCode(false);
											}}
											className="w-full text-xs text-muted-foreground hover:text-foreground transition-colors cursor-pointer py-1">
											Back to login
										</button>
									</form>
								</>
							:	/* Normal Login */
								<>
									<div className="text-center space-y-1">
										<h2 className="text-xl font-bold text-foreground tracking-tight">
											Welcome back
										</h2>
										<p className="text-sm text-muted-foreground">
											Sign in to your account to continue
										</p>
									</div>

									<form onSubmit={handleLogin} className="space-y-4">
										{error && (
											<div className="p-3 text-sm rounded-lg bg-destructive/10 text-destructive border border-destructive/20">
												{error}
											</div>
										)}

										<div className="space-y-3">
											<div className="space-y-1.5">
												<label className="text-sm font-medium text-foreground">
													Email
												</label>
												<Input
													type="email"
													value={email}
													onChange={(e) => setEmail(e.target.value)}
													placeholder="name@company.com"
													required
													disabled={loading}
													autoFocus
													className="h-11 font-mono"
												/>
											</div>

											<div className="space-y-1.5">
												<label className="text-sm font-medium text-foreground">
													Password
												</label>
												<PasswordInput
													value={password}
													onChange={setPassword}
													placeholder="Enter your password"
													required
													disabled={loading}
												/>
											</div>
										</div>

										<Button
											type="submit"
											disabled={loading}
											className="w-full h-11 gap-2 font-semibold cursor-pointer">
											{loading ?
												<Loader2 className="size-4 animate-spin" />
											:	<>
													<span>Sign in</span>
													<ArrowRight className="size-4" />
												</>
											}
										</Button>
									</form>
								</>
							}
						</div>
					}

					<p className="text-center text-xs text-muted-foreground/60">
						MAAKURA &middot; Self-hosted crawler control plane
					</p>
				</div>
			</div>
		</div>
	);
}
