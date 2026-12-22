import { colorSchemes, useColorScheme } from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestUseColorScheme() {
  const { colorScheme, setColorScheme } = useColorScheme()

  return (
    <div className="flex w-full max-w-lg flex-col gap-6">
      <TestSection title="Pick a scheme — the hook writes data-color-scheme on <html>">
        <div className="flex flex-wrap gap-2">
          {colorSchemes.map((scheme) => (
            <button
              key={scheme}
              type="button"
              className="rounded-md border px-3 py-1 text-sm hover:bg-accent data-[active=true]:border-primary data-[active=true]:font-medium data-[active=true]:text-primary"
              data-active={colorScheme === scheme}
              onClick={() => setColorScheme(scheme)}
            >
              {scheme}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          colorScheme → {colorScheme} (persisted in the &quot;color-scheme&quot;
          localStorage key; the theme.css variants key off the
          data-color-scheme attribute — the whole page re-tints when the
          attribute changes).
        </p>
      </TestSection>
    </div>
  )
}