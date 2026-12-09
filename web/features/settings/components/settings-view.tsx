"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
	Container,
	CheckCircle2,
	Loader2,
	Save,
	FolderGit2,
	ArrowRight,
	Server,
	Layers,
	Database,
	Trash2,
	Gauge,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	saveRegistrySettingsAction,
	saveConcurrencySettingsAction,
	getRetentionSettingsAction,
	saveRetentionSettingsAction,
	runRetentionCleanupAction,
	pruneDockerImagesAction,
} from "../actions/settings-actions";

interface SettingsViewProps {
	initialSettings: {
		maxConcurrentRuns: number;
		githubAppConfigured: boolean;
		githubAppId: string | null;
		githubAppSlug: string | null;
		githubWebhookSecretConfigured: boolean;
		githubPrivateKeyConfigured: boolean;
		containerRegistry: string;
		containerImageNamespace: string;
		containerRegistryConfigured: boolean;
		containerRegistryUsername: string;
		smtpConfigured: boolean;
		telegramConfigured: boolean;
	};
}

export function SettingsView({ initialSettings }: SettingsViewProps) {
	const router = useRouter();

	// Registry Form State
	const [registry, setRegistry] = useState(
		initialSettings.containerRegistry || "docker.io",
	);
	const [namespace, setNamespace] = useState(
		initialSettings.containerImageNamespace || "",
	);
	const [registryUsername, setRegistryUsername] = useState(
		initialSettings.containerRegistryUsername || "",
	);
	const [registryPassword, setRegistryPassword] = useState("");
	const [savingRegistry, setSavingRegistry] = useState(false);

	// Worker Concurrency State
	const [maxConcurrentRuns, setMaxConcurrentRuns] = useState(
		String(initialSettings.maxConcurrentRuns ?? 2),
	);
	const [savingConcurrency, setSavingConcurrency] = useState(false);

	// Data Retention
	const [logRetention, setLogRetention] = useState("90");
	const [itemRetention, setItemRetention] = useState("90");
	const [loadingRetention, setLoadingRetention] = useState(true);
	const [savingRetention, setSavingRetention] = useState(false);
	const [cleaningUp, setCleaningUp] = useState(false);
	const [pruningImages, setPruningImages] = useState(false);

	useEffect(() => {
		getRetentionSettingsAction()
			.then((res) => {
				if (res.success) {
					setLogRetention(
						res.logRetention === -1 ? "90" : String(res.logRetention ?? 90),
					);
					setItemRetention(
						res.itemRetention === -1 ? "90" : String(res.itemRetention ?? 90),
					);
				}
			})
			.finally(() => setLoadingRetention(false));
	}, []);

	const handleSaveRetention = async () => {
		setSavingRetention(true);
		try {
			const res = await saveRetentionSettingsAction({
				logRetention,
				itemRetention,
			});
			if (res.success) {
				toast.success("Data retention settings saved");
				router.refresh();
			} else {
				toast.error(res.error || "Failed to save retention settings");
			}
		} catch {
			toast.error("Failed to save retention settings");
		} finally {
			setSavingRetention(false);
		}
	};

	const handleRunCleanup = async () => {
		setCleaningUp(true);
		try {
			const res = await runRetentionCleanupAction();
			if (res.success && "logsDeleted" in res) {
				const parts: string[] = [];
				if (res.logsDeleted) parts.push(`${res.logsDeleted} logs`);
				if (res.itemsDeleted) parts.push(`${res.itemsDeleted} items`);
				if (res.imagesPruned) parts.push("pruned unused Docker images");
				toast.success(
					parts.length > 0 ?
						`Cleaned up ${parts.join(" and ")}`
					:	"Nothing to clean up",
				);
			} else {
				toast.error(("error" in res ? res.error : null) || "Cleanup failed");
			}
		} catch {
			toast.error("Failed to run cleanup");
		} finally {
			setCleaningUp(false);
		}
	};

	const handlePruneImages = async () => {
		setPruningImages(true);
		try {
			const res = await pruneDockerImagesAction();
			if (res.success) {
				toast.success("Pruned unused and untagged Docker images");
			} else {
				toast.error(res.error || "Failed to prune images");
			}
		} catch {
			toast.error("Failed to prune Docker images");
		} finally {
			setPruningImages(false);
		}
	};

	const handleSaveConcurrency = async (e: React.FormEvent) => {
		e.preventDefault();
		const parsed = parseInt(maxConcurrentRuns, 10);
		if (!Number.isInteger(parsed) || parsed < 1) {
			toast.error("Max concurrent runs must be a whole number >= 1");
			return;
		}
		setSavingConcurrency(true);
		try {
			const res = await saveConcurrencySettingsAction(parsed);
			if (res.success) {
				toast.success(
					`Worker concurrency updated to ${parsed} concurrent runs`,
				);
				router.refresh();
			} else {
				toast.error(res.error || "Failed to save concurrency settings");
			}
		} catch (err: any) {
			toast.error(err.message || "An error occurred");
		} finally {
			setSavingConcurrency(false);
		}
	};

	const handleSaveRegistry = async (e: React.FormEvent) => {
		e.preventDefault();
		setSavingRegistry(true);
		try {
			const res = await saveRegistrySettingsAction({
				registry: registry.trim(),
				namespace: namespace.trim(),
				username: registryUsername.trim() || undefined,
				password: registryPassword.trim() || undefined,
			});

			if (res.success) {
				toast.success("Container Registry settings saved");
				setRegistryPassword("");
				router.refresh();
			} else {
				toast.error(res.error || "Failed to save registry settings");
			}
		} catch {
			toast.error("Failed to save settings");
		} finally {
			setSavingRegistry(false);
		}
	};

	return (
		<div className="space-y-8 w-full">
			{/* 2. Container Registry Configuration */}
			<Card className="w-full">
				<form onSubmit={handleSaveRegistry}>
					<CardHeader>
						<div className="flex items-start justify-between gap-3">
							<div className="flex items-start gap-2.5">
								<Container className="size-5 text-primary shrink-0 mt-0.5" />
								<div>
									<CardTitle className="text-base">
										Container Registry
									</CardTitle>
									<CardDescription className="mt-0.5">
										Configure destination container registry (Docker Hub, GHCR,
										or custom) for published crawler images.
									</CardDescription>
								</div>
							</div>
							<div>
								{initialSettings.containerRegistryConfigured ?
									<Badge variant="success">
										<CheckCircle2 className="size-3" />
										<span>Configured</span>
									</Badge>
								:	<Badge variant="muted">
										<span>Local Only</span>
									</Badge>
								}
							</div>
						</div>
					</CardHeader>
					<CardContent className="space-y-6">
						<div className="grid grid-cols-1 md:grid-cols-2 gap-5">
							<div className="space-y-2">
								<label className="text-xs font-semibold text-foreground block">
									Registry Host <span className="text-destructive">*</span>
								</label>
								<Input
									value={registry}
									onChange={(e) => setRegistry(e.target.value)}
									placeholder="docker.io or ghcr.io"
									className="h-9"
									required
								/>
							</div>

							<div className="space-y-2">
								<label className="text-xs font-semibold text-foreground block">
									Image Namespace / Organization{" "}
									<span className="text-destructive">*</span>
								</label>
								<Input
									value={namespace}
									onChange={(e) => setNamespace(e.target.value)}
									placeholder="e.g. mydockerhubuser"
									className="h-9"
									required
								/>
							</div>
						</div>

						<div className="grid grid-cols-1 md:grid-cols-2 gap-5">
							<div className="space-y-2">
								<label className="text-xs font-semibold text-foreground block">
									Registry Username
								</label>
								<Input
									value={registryUsername}
									onChange={(e) => setRegistryUsername(e.target.value)}
									placeholder="e.g. docker_user"
									className="h-9"
								/>
							</div>

							<div className="space-y-2">
								<label className="text-xs font-semibold text-foreground block">
									Registry Password / Token
								</label>
								<PasswordInput
									value={registryPassword}
									onChange={(e) => setRegistryPassword(e.target.value)}
									placeholder={
										initialSettings.containerRegistryConfigured ?
											"•••••••••••••••••••••"
										:	"Access Token or Password"
									}
									className="h-9"
								/>
							</div>
						</div>

						<div className="pt-3">
							<Button
								type="submit"
								size="sm"
								disabled={savingRegistry}
								className="gap-2 font-medium cursor-pointer rounded-sm">
								{savingRegistry ?
									<Loader2 className="size-3.5 animate-spin" />
								:	<Save className="size-3.5" />}
								<span>Save Registry Settings</span>
							</Button>
						</div>
					</CardContent>
				</form>
			</Card>

			{/* 2b. Worker Concurrency */}
			<Card className="w-full">
				<CardHeader>
					<div className="flex items-start justify-between gap-4">
						<div className="flex items-start gap-2.5">
							<Gauge className="size-5 text-primary shrink-0 mt-0.5" />
							<div>
								<CardTitle className="text-base">Worker Concurrency</CardTitle>
								<CardDescription className="mt-0.5">
									Control how many crawler runs can execute simultaneously
									across all projects.
								</CardDescription>
							</div>
						</div>
						<Badge variant="outline" className="text-xs font-mono">
							Current: {initialSettings.maxConcurrentRuns}
						</Badge>
					</div>
				</CardHeader>
				<form onSubmit={handleSaveConcurrency}>
					<CardContent className="space-y-4">
						<div className="max-w-xs space-y-2">
							<label
								htmlFor="max-concurrent-runs"
								className="text-xs font-semibold text-foreground block">
								Max Concurrent Runs
							</label>
							<Input
								id="max-concurrent-runs"
								type="number"
								min={1}
								step={1}
								value={maxConcurrentRuns}
								onChange={(e) => setMaxConcurrentRuns(e.target.value)}
								className="h-9 text-xs font-mono"
							/>
							<p className="text-xs text-muted-foreground">
								Takes effect live within ~10 seconds without restarting the
								worker.
							</p>
						</div>

						<div className="pt-1">
							<Button
								type="submit"
								size="sm"
								disabled={savingConcurrency}
								className="gap-2 font-medium cursor-pointer rounded-sm">
								{savingConcurrency ?
									<Loader2 className="size-3.5 animate-spin" />
								:	<Save className="size-3.5" />}
								<span>Save Concurrency Settings</span>
							</Button>
						</div>
					</CardContent>
				</form>
			</Card>

			{/* 3. Data Retention */}
			<Card className="w-full">
				<CardHeader>
					<div className="flex items-start gap-2.5">
						<Database className="size-5 text-primary shrink-0 mt-0.5" />
						<div>
							<CardTitle className="text-base">Data Retention</CardTitle>
							<CardDescription className="mt-0.5">
								Automatically purge crawl logs and scraped items after a set
								period to manage database storage.
							</CardDescription>
						</div>
					</div>
				</CardHeader>
				<CardContent className="space-y-6">
					{loadingRetention ?
						<div className="flex items-center gap-2 text-xs text-muted-foreground">
							<Loader2 className="size-3.5 animate-spin" />
							<span>Loading...</span>
						</div>
					:	<>
							<div className="grid grid-cols-1 md:grid-cols-2 gap-5">
								<div className="space-y-2">
									<label className="text-xs font-semibold text-foreground block">
										Logs Retention
									</label>
									<Select value={logRetention} onValueChange={setLogRetention}>
										<SelectTrigger className="h-9 text-xs">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="always">
												Always (never delete)
											</SelectItem>
											<SelectItem value="30">30 days</SelectItem>
											<SelectItem value="60">60 days</SelectItem>
											<SelectItem value="90">90 days (default)</SelectItem>
											<SelectItem value="180">180 days</SelectItem>
											<SelectItem value="365">1 year</SelectItem>
										</SelectContent>
									</Select>
									<p className="text-xs text-muted-foreground">
										Crawl logs older than this will be automatically deleted.
									</p>
								</div>

								<div className="space-y-2">
									<label className="text-xs font-semibold text-foreground block">
										Items Retention
									</label>
									<Select
										value={itemRetention}
										onValueChange={setItemRetention}>
										<SelectTrigger className="h-9 text-xs">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="always">
												Always (never delete)
											</SelectItem>
											<SelectItem value="30">30 days</SelectItem>
											<SelectItem value="60">60 days</SelectItem>
											<SelectItem value="90">90 days (default)</SelectItem>
											<SelectItem value="180">180 days</SelectItem>
											<SelectItem value="365">1 year</SelectItem>
										</SelectContent>
									</Select>
									<p className="text-xs text-muted-foreground">
										Scraped items older than this will be automatically deleted.
									</p>
								</div>
							</div>

							<div className="flex items-center gap-3 pt-1">
								<Button
									type="button"
									size="sm"
									disabled={savingRetention}
									onClick={handleSaveRetention}
									className="gap-2 font-medium cursor-pointer rounded-sm">
									{savingRetention ?
										<Loader2 className="size-3.5 animate-spin" />
									:	<Save className="size-3.5" />}
									<span>Save Retention Settings</span>
								</Button>
								<Button
									type="button"
									size="sm"
									variant="outline"
									disabled={cleaningUp}
									onClick={handleRunCleanup}
									className="gap-2 cursor-pointer rounded-sm">
									{cleaningUp ?
										<Loader2 className="size-3.5 animate-spin" />
									:	<Database className="size-3.5" />}
									<span>Run Cleanup Now</span>
								</Button>
								<Button
									type="button"
									size="sm"
									variant="outline"
									disabled={pruningImages}
									onClick={handlePruneImages}
									className="gap-2 cursor-pointer rounded-sm">
									{pruningImages ?
										<Loader2 className="size-3.5 animate-spin" />
									:	<Trash2 className="size-3.5" />}
									<span>Prune Docker Images</span>
								</Button>
							</div>
						</>
					}
				</CardContent>
			</Card>
		</div>
	);
}
