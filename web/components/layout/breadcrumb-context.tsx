"use client"

import React, { createContext, useContext, useState, useCallback, useEffect } from "react"

interface BreadcrumbContextType {
  titles: Record<string, string>
  setTitle: (id: string, title: string) => void
  setTitles: (map: Record<string, string>) => void
}

const BreadcrumbContext = createContext<BreadcrumbContextType>({
  titles: {},
  setTitle: () => { },
  setTitles: () => { },
})

export function BreadcrumbProvider({ children }: { children: React.ReactNode }) {
  const [titles, setTitlesState] = useState<Record<string, string>>({})

  const setTitle = useCallback((id: string, title: string) => {
    if (!id || !title) return
    setTitlesState((prev) => {
      if (prev[id] === title) return prev
      return { ...prev, [id]: title }
    })
  }, [])

  const setTitles = useCallback((map: Record<string, string>) => {
    setTitlesState((prev) => ({ ...prev, ...map }))
  }, [])

  return (
    <BreadcrumbContext.Provider value={{ titles, setTitle, setTitles }}>
      {children}
    </BreadcrumbContext.Provider>
  )
}

export function useBreadcrumbTitle(id?: string, title?: string) {
  const { setTitle } = useContext(BreadcrumbContext)
  useEffect(() => {
    if (id && title) {
      setTitle(id, title)
    }
  }, [id, title, setTitle])
}

export function useBreadcrumbs() {
  return useContext(BreadcrumbContext)
}

