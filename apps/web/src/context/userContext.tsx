import {
  createContext,
  useContext,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react"

import { useLocalStorage } from "@mantine/hooks"

interface UserContextType {
  debug?: boolean
  navigationCollapsed?: boolean
  theme?: number
  toggleTheme: () => void
  toggleDebug: () => void
  mobileOpen: boolean
  setMobileOpen: Dispatch<SetStateAction<boolean>>
}

export const UserContext = createContext<UserContextType | null>(null)

export const UserContextProvider = ({ children }: { children: ReactNode }) => {
  const [debug, setDebug] = useLocalStorage<boolean>({
    key: "user-debug",
    defaultValue: false,
  })
  // TODO PC29: default 1 (dark), not 0. The shells map a missing stored
  // theme to dark (`theme === "0" ? "light" : "dark"`), but mantine's
  // useLocalStorage writes its defaultValue into storage on mount — and
  // the provider's child effect runs BEFORE the parent route's theme-init
  // effect reads storage. Measured on a fresh profile: storage became "0"
  // and /erp painted light, contradicting the shell's missing->dark
  // mapping. Persisting 1 keeps the stored default and the shell fallback
  // in agreement (toggleTheme still flips 1 -> 0 on first use).
  const [theme, setTheme] = useLocalStorage<number>({
    key: "user-theme",
    defaultValue: 1,
  })

  const [mobileOpen, setMobileOpen] = useState<boolean>(false)

  // const [secondNavigation, setSecondNavigation] = useLocalStorage<boolean>({
  //   key: "user-navigation-second",
  //   defaultValue: false,
  // });

  return (
    <UserContext.Provider
      value={{
        theme,
        debug,
        // Plain value, NOT a function updater: mantine 7.12's useLocalStorage
        // writes to storage INSIDE the updater it hands to setState, and React's
        // dev StrictMode double-invokes updaters with the threaded current value
        // — the second pass flipped the value back (0→1→0), so the stored theme
        // never changed while the class below flipped: the toggle looked live but
        // reload reverted (and the button label stayed stale). The value branch
        // writes storage once, outside the updater.
        toggleTheme: () => {
          const next = theme === 0 ? 1 : 0
          setTheme(next)
          const htmlElement = document.querySelector("html") as HTMLHtmlElement
          htmlElement.classList.remove("light", "dark")
          htmlElement.classList.add(next === 0 ? "light" : "dark")
        },
        // Same mantine function-updater trap as toggleTheme above: with
        // StrictMode the second updater pass re-writes storage with the
        // threaded value, so the stored flag never changes (the Debug button
        // stays dead). Plain value write — see the toggleTheme comment.
        toggleDebug: () => setDebug(!debug),
        mobileOpen,
        setMobileOpen,
      }}
    >
      {children}
    </UserContext.Provider>
  )
}

export function useUserContext(): UserContextType {
  const state = useContext(UserContext)
  if (!state) {
    throw new Error(
      `ERROR: User reached logged-in-only component with null 'user' in context`
    )
  }
  return state
}
