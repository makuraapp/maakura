"use client"

import * as React from "react"
import { Select as SelectPrimitive } from "@base-ui/react/select"

import { cn } from "@/lib/utils"
import { ChevronDownIcon, CheckIcon } from "lucide-react"

// Context to bridge SelectItem labels with SelectValue
interface SelectLabelContextValue {
  labelMap: Map<any, string>
  registerItem: (value: any, label: string) => void
}

const SelectLabelContext = React.createContext<SelectLabelContextValue>({
  labelMap: new Map(),
  registerItem: () => { },
})

// Helper to extract text recursively from React nodes
function getNodeText(node: React.ReactNode): string {
  if (node == null) return ""
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(getNodeText).join("")
  if (React.isValidElement(node) && (node.props as any)) {
    return getNodeText((node.props as any).children)
  }
  return ""
}

// Statically crawl children tree to find all items with value and children
function extractItemLabels(children: React.ReactNode, map: Map<any, string>): void {
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return
    const props = child.props as any
    if (props) {
      if (props.value !== undefined) {
        const text = props.label || getNodeText(props.children)
        if (text) {
          map.set(props.value, text)
          map.set(String(props.value), text)
        }
      }
      if (props.children) {
        extractItemLabels(props.children, map)
      }
    }
  })
}

function Select({
  children,
  itemToStringLabel: customItemToStringLabel,
  ...props
}: SelectPrimitive.Root.Props<any>) {
  const [dynamicMap, setDynamicMap] = React.useState<Map<any, string>>(() => new Map())

  // Initial pass: scan JSX children to map values to labels immediately
  const staticMap = React.useMemo(() => {
    const map = new Map<any, string>()
    extractItemLabels(children, map)
    return map
  }, [children])

  // Merge static + dynamically registered items
  const combinedMap = React.useMemo(() => {
    const combined = new Map<any, string>(staticMap)
    dynamicMap.forEach((v, k) => combined.set(k, v))
    return combined
  }, [staticMap, dynamicMap])

  const registerItem = React.useCallback((val: any, label: string) => {
    if (val === undefined || !label) return
    setDynamicMap((prev) => {
      if (prev.get(val) === label && prev.get(String(val)) === label) return prev
      const next = new Map(prev)
      next.set(val, label)
      next.set(String(val), label)
      return next
    })
  }, [])

  const contextValue = React.useMemo(
    () => ({
      labelMap: combinedMap,
      registerItem,
    }),
    [combinedMap, registerItem]
  )

  const resolveLabel = React.useCallback(
    (val: any) => {
      if (val === null || val === undefined) return ""
      if (customItemToStringLabel) return customItemToStringLabel(val)
      return combinedMap.get(val) ?? combinedMap.get(String(val)) ?? String(val)
    },
    [customItemToStringLabel, combinedMap]
  )

  return (
    <SelectLabelContext.Provider value={contextValue}>
      <SelectPrimitive.Root
        itemToStringLabel={resolveLabel}
        {...props}
      >
        {children}
      </SelectPrimitive.Root>
    </SelectLabelContext.Provider>
  )
}

function SelectGroup({ className, ...props }: SelectPrimitive.Group.Props) {
  return (
    <SelectPrimitive.Group
      data-slot="select-group"
      className={cn("scroll-my-1 p-1", className)}
      {...props}
    />
  )
}

function SelectValue({
  className,
  placeholder,
  children,
  ...props
}: SelectPrimitive.Value.Props) {
  const { labelMap } = React.useContext(SelectLabelContext)

  return (
    <SelectPrimitive.Value
      data-slot="select-value"
      placeholder={placeholder}
      className={cn("flex flex-1 min-w-0 text-left truncate text-xs sm:text-sm font-medium", className)}
      {...props}
    >
      {(val: any) => {
        if (val === null || val === undefined || val === "") {
          return placeholder
        }
        if (typeof children === "function") {
          return children(val)
        }
        if (children) {
          return children
        }
        const label = labelMap.get(val) ?? labelMap.get(String(val))
        return label ?? String(val)
      }}
    </SelectPrimitive.Value>
  )
}

function SelectTrigger({
  className,
  size = "default",
  children,
  ...props
}: SelectPrimitive.Trigger.Props & {
  size?: "sm" | "default"
}) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      data-size={size}
      className={cn(
        "flex h-9 w-full min-w-0 max-w-full items-center justify-between gap-2 rounded-md border border-input bg-card px-3 py-1.5 text-xs text-foreground shadow-2xs transition-colors cursor-pointer outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:border-ring disabled:cursor-not-allowed disabled:opacity-50 data-placeholder:text-muted-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 overflow-hidden",
        size === "sm" && "h-8 px-2.5 text-xs",
        className
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon
        render={
          <ChevronDownIcon className="pointer-events-none size-3.5 text-muted-foreground opacity-70 shrink-0" />
        }
      />
    </SelectPrimitive.Trigger>
  )
}

function SelectContent({
  className,
  children,
  side = "bottom",
  sideOffset = 4,
  align = "start",
  alignOffset = 0,
  ...props
}: SelectPrimitive.Popup.Props &
  Pick<
    SelectPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset" | "alignItemWithTrigger"
  >) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Positioner
        className="isolate z-[100] outline-none w-[var(--anchor-width)] min-w-[var(--anchor-width)] max-w-[var(--anchor-width)]"
        side={side}
        sideOffset={sideOffset}
        align={align}
        alignOffset={alignOffset}
        alignItemWithTrigger={false}
      >
        <SelectPrimitive.Popup
          data-slot="select-content"
          className={cn(
            "z-[100] max-h-64 w-[var(--anchor-width)] min-w-[var(--anchor-width)] max-w-[var(--anchor-width)] overflow-x-hidden overflow-y-auto rounded-md border border-border bg-popover/95 backdrop-blur-sm p-1 text-popover-foreground shadow-xl ring-1 ring-border/50 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
            className
          )}
          {...props}
        >
          <SelectPrimitive.List className="w-full min-w-0 max-w-full overflow-hidden">{children}</SelectPrimitive.List>
        </SelectPrimitive.Popup>
      </SelectPrimitive.Positioner>
    </SelectPrimitive.Portal>
  )
}

function SelectLabel({
  className,
  ...props
}: SelectPrimitive.GroupLabel.Props) {
  return (
    <SelectPrimitive.GroupLabel
      data-slot="select-label"
      className={cn("px-2.5 py-1 text-xs font-semibold text-muted-foreground truncate", className)}
      {...props}
    />
  )
}

function SelectItem({
  className,
  children,
  value,
  label,
  ...props
}: SelectPrimitive.Item.Props) {
  const { registerItem } = React.useContext(SelectLabelContext)

  React.useEffect(() => {
    if (value !== undefined) {
      const text = label || getNodeText(children)
      if (text) {
        registerItem(value, text)
      }
    }
  }, [value, label, children, registerItem])

  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      value={value}
      label={label || (typeof children === "string" ? children : undefined)}
      className={cn(
        "group/select-item relative flex w-full min-w-0 max-w-full cursor-pointer items-center justify-between rounded-sm px-2.5 py-1.5 text-xs text-foreground outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 transition-colors overflow-hidden",
        className
      )}
      {...props}
    >
      <SelectPrimitive.ItemText className="truncate block min-w-0 max-w-[calc(100%-1.5rem)] text-left flex-1">
        {children}
      </SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator
        render={
          <CheckIcon className="size-3.5 text-primary ml-2 shrink-0" />
        }
      />
    </SelectPrimitive.Item>
  )
}

function SelectSeparator({
  className,
  ...props
}: SelectPrimitive.Separator.Props) {
  return (
    <SelectPrimitive.Separator
      data-slot="select-separator"
      className={cn("my-1 h-px bg-border/60", className)}
      {...props}
    />
  )
}

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
}
