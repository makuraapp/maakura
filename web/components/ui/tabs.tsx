"use client"

import { Tabs as TabsPrimitive } from "@base-ui/react/tabs"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

function Tabs({
  className,
  orientation = "horizontal",
  ...props
}: TabsPrimitive.Root.Props) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-orientation={orientation}
      className={cn(
        "group/tabs flex gap-2 data-horizontal:flex-col",
        className
      )}
      {...props}
    />
  )
}

const tabsListVariants = cva(
  "group/tabs-list inline-flex w-fit items-center justify-center p-1 text-muted-foreground group-data-horizontal/tabs:h-9 group-data-vertical/tabs:h-fit group-data-vertical/tabs:flex-col",
  {
    variants: {
      variant: {
        default: "bg-muted/50 border border-border rounded-md",
        line: "gap-1 bg-transparent",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function TabsList({
  className,
  variant = "default",
  ...props
}: TabsPrimitive.List.Props & VariantProps<typeof tabsListVariants>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(tabsListVariants({ variant }), className)}
      {...props}
    />
  )
}

function TabsTrigger({ className, ...props }: TabsPrimitive.Tab.Props) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={cn(
        "group/tab relative inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-sm px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors",
        "[&:not([data-active]):not([data-state=active])]:hover:text-foreground [&:not([data-active]):not([data-state=active])]:hover:bg-muted/40",
        "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
        "disabled:pointer-events-none disabled:opacity-50 cursor-pointer select-none",
        "border border-transparent",
        "data-active:bg-primary/10 data-[state=active]:bg-primary/10 data-active:text-primary data-[state=active]:text-primary data-active:font-semibold data-[state=active]:font-semibold data-active:border-primary/20 data-[state=active]:border-primary/20 dark:data-active:bg-primary/15 dark:data-[state=active]:bg-primary/15 dark:data-active:border-primary/30 dark:data-[state=active]:border-primary/30",
        "data-active:hover:bg-primary/10 data-[state=active]:hover:bg-primary/10 data-active:hover:text-primary data-[state=active]:hover:text-primary data-active:hover:border-primary/20 data-[state=active]:hover:border-primary/20 dark:data-active:hover:bg-primary/15 dark:data-[state=active]:hover:bg-primary/15 dark:data-active:hover:border-primary/30 dark:data-[state=active]:hover:border-primary/30",
        "[&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:transition-colors [&[data-active]_svg]:text-primary [&[data-state=active]_svg]:text-primary",
        className
      )}
      {...props}
    />
  )
}

function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
  return (
    <TabsPrimitive.Panel
      data-slot="tabs-content"
      className={cn("flex-1 text-sm outline-none", className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent, tabsListVariants }
