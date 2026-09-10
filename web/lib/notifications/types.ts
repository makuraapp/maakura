export type NotificationChannel = "email" | "telegram"

export type NotificationEvent =
  | "deployment_queued"
  | "deployment_started"
  | "deployment_finished"
  | "deployment_failed"
  | "run_started"
  | "run_finished"
  | "run_failed"
  | "run_timeout"
  | "run_cancelled"
  | "qa_passed"
  | "qa_failed"
  | "qa_warning"

export const NOTIFICATION_EVENTS: {
  value: NotificationEvent
  label: string
  description: string
  category: "Deployment" | "Run" | "QA"
}[] = [
    {
      value: "deployment_queued",
      label: "Deployment queued",
      description: "When a deployment build is queued (e.g. by webhook or manual trigger)",
      category: "Deployment",
    },
    {
      value: "deployment_started",
      label: "Deployment started",
      description: "When a build/deploy of a spider image begins",
      category: "Deployment",
    },
    {
      value: "deployment_finished",
      label: "Deployment finished",
      description: "When a build/deploy completes successfully",
      category: "Deployment",
    },
    {
      value: "deployment_failed",
      label: "Deployment failed",
      description: "When a build/deploy fails or validation fails",
      category: "Deployment",
    },
    {
      value: "run_started",
      label: "Run started",
      description: "When a spider run begins execution",
      category: "Run",
    },
    {
      value: "run_finished",
      label: "Run finished",
      description: "When a spider run completes successfully",
      category: "Run",
    },
    {
      value: "run_failed",
      label: "Run failed",
      description: "When a spider run errors out",
      category: "Run",
    },
    {
      value: "run_timeout",
      label: "Run timed out",
      description: "When a spider run exceeds its timeout",
      category: "Run",
    },
    {
      value: "run_cancelled",
      label: "Run cancelled",
      description: "When a spider run is cancelled",
      category: "Run",
    },
    {
      value: "qa_passed",
      label: "QA validation passed",
      description: "When spider output passes all QA validation rules",
      category: "QA",
    },
    {
      value: "qa_failed",
      label: "QA validation failed",
      description: "When spider output fails one or more QA validation rules",
      category: "QA",
    },
    {
      value: "qa_warning",
      label: "QA validation warning",
      description: "When spider output passes validation but has non-critical warnings",
      category: "QA",
    },
  ]

export const NOTIFICATION_CHANNELS: { value: NotificationChannel; label: string }[] = [
  { value: "email", label: "Email (SMTP)" },
  { value: "telegram", label: "Telegram" },
]

export interface SmtpConfig {
  enabled: boolean
  host: string
  port: number
  username: string
  password: string
  fromAddress: string
  defaultRecipient?: string
  useTls: boolean
}

export interface TelegramConfig {
  enabled: boolean
  botToken: string
  chatId?: string
  chatIds?: string[]
  messageThreadId?: string
}

export type NotificationTemplates = Partial<Record<NotificationEvent, string>>

export interface ProjectNotificationSettings {
  enabled: boolean
  channels: NotificationChannel[]
  events: NotificationEvent[]
  spiders: string[]
  spiderEvents: Record<string, NotificationEvent[]>
  emailRecipients?: string[]
  telegramChatIds?: string[]
}

export const DEFAULT_PROJECT_NOTIFICATION_SETTINGS: ProjectNotificationSettings = {
  enabled: false,
  channels: [],
  events: [],
  spiders: [],
  spiderEvents: {},
  emailRecipients: [],
  telegramChatIds: [],
}

