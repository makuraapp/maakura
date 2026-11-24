import type { Metadata } from "next"
import "./globals.css"
import { Providers } from "@/components/providers"

export const metadata: Metadata = {
  title: {
    default: "Maakura - Crawler Control Plane",
    template: "%s - Maakura",
  },
  description: "Self-hosted crawler control plane for Scrapy crawlers and isolated Docker execution",
  icons: {
    icon: [
      {
        url: "/favicon-light.ico",
        media: "(prefers-color-scheme: light)",
      },
      {
        url: "/favicon-dark.ico",
        media: "(prefers-color-scheme: dark)",
      },
    ],
  },
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className="h-full antialiased font-sans"
    >
      <head>
        <meta name="theme-color" content="#FFFFFF" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#111318" media="(prefers-color-scheme: dark)" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var s=localStorage.getItem("theme")||"system";var d=s==="system"?window.matchMedia("(prefers-color-scheme: dark)").matches:s==="dark";var c=d?"dark":"light";document.documentElement.classList.add(c);document.documentElement.style.colorScheme=c;}catch(e){document.documentElement.classList.add("dark");}})();`,
          }}
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){var LIGHT="#FFFFFF",DARK="#111318";function apply(){try{var s=localStorage.getItem("theme")||"system";var d=s==="system"?window.matchMedia("(prefers-color-scheme: dark)").matches:s==="dark";var metas=document.querySelectorAll('meta[name="theme-color"]');metas.forEach(function(m){m.content=d?DARK:LIGHT;});var icons=document.querySelectorAll('link[rel="icon"]');icons.forEach(function(l){l.remove();});var link=document.createElement("link");link.rel="icon";link.href=d?"/favicon-dark.ico":"/favicon-light.ico";link.sizes="any";document.head.appendChild(link);}catch(e){}}apply();window.addEventListener("theme-change",apply);})();`,
          }}
        />
      </head>
      <body
        suppressHydrationWarning
        className="min-h-full bg-background text-foreground flex flex-col font-sans selection:bg-primary/20 selection:text-primary"
      >
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
