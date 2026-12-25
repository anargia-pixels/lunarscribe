import {
  Download01Icon,
  Loading03Icon,
  RotateRight01Icon,
  Settings01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ThemeRevealOrigin } from "@lunarscribe/components/darkmode-toggle/darkmode-toggle";
import { DarkModeToggle } from "@lunarscribe/components/darkmode-toggle/darkmode-toggle";
import { FluidHighlight } from "@lunarscribe/components/fluid-motion/fluid-motion";
import { Hint, type Keybind } from "@lunarscribe/components/hint/hint";
import { Button } from "@lunarscribe/components/ui/button";
import { DialogTrigger } from "@lunarscribe/components/ui/dialog";
import { SidebarFooter } from "@lunarscribe/components/ui/sidebar";
import { TooltipProvider } from "@lunarscribe/components/ui/tooltip";
import type { ReactNode } from "react";

/** A newer release: `available` to download, `downloading`, then `ready` to restart. */
export type SidebarUpdate = {
  version: string;
  status: "available" | "downloading" | "ready";
  onClick: () => void;
};

function getUpdateLabel({ version, status }: SidebarUpdate) {
  if (status === "available") {
    return `Update to ${version}`;
  }

  return status === "downloading"
    ? `Downloading ${version}`
    : "Restart to update";
}

const UPDATE_ICONS = {
  available: <HugeiconsIcon icon={Download01Icon} strokeWidth={2} />,
  downloading: (
    <HugeiconsIcon
      icon={Loading03Icon}
      strokeWidth={2}
      className="animate-spin"
    />
  ),
  ready: <HugeiconsIcon icon={RotateRight01Icon} strokeWidth={2} />,
} as const;

/** The update button, shown only while a newer release exists. */
function UpdateButton({ update }: { update: SidebarUpdate }) {
  const label = getUpdateLabel(update);

  return (
    <Hint label={label} side="top">
      <Button
        variant="fluid"
        size="icon-sm"
        aria-label={label}
        className="ml-auto"
        disabled={update.status === "downloading"}
        onClick={update.onClick}
      >
        {UPDATE_ICONS[update.status]}
      </Button>
    </Hint>
  );
}

/**
 * The bottom of the sidebar: settings, the dark mode toggle and, at the far end, the update
 * button when `update` is given. The settings button is a dialog trigger, so `renderSettings`
 * wraps it in the app's settings window. With `keybinds`, the app listens for the theme key
 * itself and the hint shows its keys; `null` means unassigned.
 */
export function AppSidebarFooter({
  modKeyLabel,
  renderSettings,
  onToggleTheme,
  update,
  keybinds,
}: {
  modKeyLabel: string;
  renderSettings: (trigger: ReactNode) => ReactNode;
  onToggleTheme: (origin: ThemeRevealOrigin) => void;
  update?: SidebarUpdate | null;
  keybinds?: { theme: Keybind | null };
}) {
  return (
    // Hover waits 800ms; moving to a neighbour within 300ms opens it instantly.
    <TooltipProvider delay={800} timeout={300}>
      <SidebarFooter>
        <div className="relative flex items-center gap-1">
          <FluidHighlight rows="button" className="bg-muted rounded-lg" />
          {renderSettings(
            <Hint label="Settings" side="top">
              <DialogTrigger
                render={
                  <Button
                    variant="fluid"
                    size="icon-sm"
                    aria-label="Settings"
                  />
                }
              >
                <HugeiconsIcon icon={Settings01Icon} strokeWidth={2} />
              </DialogTrigger>
            </Hint>,
          )}
          <DarkModeToggle
            modKeyLabel={modKeyLabel}
            onToggle={onToggleTheme}
            keybind={keybinds?.theme}
          />
          {update && <UpdateButton update={update} />}
        </div>
      </SidebarFooter>
    </TooltipProvider>
  );
}
